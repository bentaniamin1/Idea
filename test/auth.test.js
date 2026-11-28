import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createSign } from 'node:crypto';
import { createFirebaseVerifier } from '../server/firebase-auth.js';
import { createServer } from '../server/index.js';

// Une paire de clés jouant le rôle de Google : on signe nos propres jetons, le vérificateur reçoit la clé publique.
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const KID = 'cle-test';
const PROJECT = 'sentinelle-test';
const fetchKeys = async () => ({ [KID]: publicKey.export({ type: 'spki', format: 'pem' }) });
const now = Math.floor(Date.now() / 1000);

function makeToken(overrides = {}, { kid = KID, alg = 'RS256', key = privateKey } = {}) {
  const header = Buffer.from(JSON.stringify({ alg, kid, typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`, sub: 'uid-alice', iat: now - 10, exp: now + 3600,
    auth_time: now - 10, firebase: { sign_in_provider: 'google.com' }, ...overrides,
  })).toString('base64url');
  const sig = createSign('RSA-SHA256').update(`${header}.${payload}`).sign(key).toString('base64url');
  return `${header}.${payload}.${sig}`;
}

const verify = createFirebaseVerifier({ projectId: PROJECT, fetchKeys });

test('jeton valide : identifiant et fournisseur extraits', async () => {
  const who = await verify(makeToken());
  assert.equal(who.uid, 'uid-alice');
  assert.equal(who.provider, 'google');
  assert.equal((await verify(makeToken({ firebase: { sign_in_provider: 'phone' } }))).provider, 'phone');
  assert.equal((await verify(makeToken({ firebase: { sign_in_provider: 'microsoft.com' } }))).provider, 'microsoft');
});

test('jetons refusés : expiré, autre projet, faux émetteur, signature falsifiée, mauvaise clé, alg none', async () => {
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  const cases = {
    expiré: makeToken({ exp: now - 3600 }),
    'autre projet': makeToken({ aud: 'un-autre-projet' }),
    'faux émetteur': makeToken({ iss: 'https://pirate.example' }),
    'sub vide': makeToken({ sub: '' }),
    'clé inconnue': makeToken({}, { kid: 'inconnue' }),
    'signé par un autre': makeToken({}, { key: other }),
    'alg none': makeToken({}, { alg: 'none' }),
    'charge modifiée': (() => { const [h, , s] = makeToken().split('.'); const p = Buffer.from(JSON.stringify({ sub: 'uid-mallory', aud: PROJECT })).toString('base64url'); return `${h}.${p}.${s}`; })(),
    'n’importe quoi': 'abc',
  };
  for (const [name, token] of Object.entries(cases)) {
    await assert.rejects(verify(token), (err) => err.status === 401, `doit refuser : ${name}`);
  }
});

test('serveur avec connexion obligatoire : chacun n’agit qu’en son nom, pas de doublon à la reconnexion', async (t) => {
  const server = createServer({ verifyToken: verify, dashboardKey: 'cle-pro' }).listen(0);
  t.after(() => { server.closeAllConnections(); server.close(); });
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${server.address().port}`;
  const post = async (path, body, token) => {
    const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const alice = makeToken({ sub: 'uid-alice' });
  const bob = makeToken({ sub: 'uid-bob', firebase: { sign_in_provider: 'phone' } });

  assert.equal((await post('/api/users', { name: 'Sans compte' })).status, 401);
  assert.equal((await post('/api/users', { name: 'Faux' }, 'jeton.bidon.ici')).status, 401);

  const a1 = (await post('/api/users', { name: 'Alice', lat: 48.85, lng: 2.35 }, alice)).body;
  const a2 = (await post('/api/users', { name: 'Alice B.', lat: 48.85, lng: 2.35 }, alice)).body;
  assert.equal(a2.id, a1.id, 'même compte → même utilisateur');
  assert.equal(a2.name, 'Alice B.');

  const b = (await post('/api/users', { name: 'Bob', lat: 48.851, lng: 2.35, available: true }, bob)).body;
  // Bob ne peut pas lancer une alerte au nom d'Alice
  assert.equal((await post('/api/alerts', { userId: a1.id, type: 'chute', lat: 48.85, lng: 2.35 }, bob)).status, 403);
  // ni changer sa disponibilité
  assert.equal((await post(`/api/users/${a1.id}/availability`, { available: true }, bob)).status, 403);
  // Alice, oui
  const alert = await post('/api/alerts', { userId: a1.id, type: 'chute', lat: 48.85, lng: 2.35 }, alice);
  assert.equal(alert.status, 201);
  assert.equal(alert.body.notifiedCount, 1);
  // Bob accepte en son nom
  assert.equal((await post(`/api/alerts/${alert.body.id}/respond`, { userId: b.id, action: 'accept' }, bob)).status, 200);

  // Simulation désactivée, vue entreprise protégée par clé, flux réservé à son propriétaire
  assert.equal((await post('/api/demo/seed', { lat: 48.85, lng: 2.35 }, alice)).status, 403);
  assert.equal((await fetch(`${base}/api/dashboard`)).status, 403);
  assert.equal((await fetch(`${base}/api/dashboard?key=cle-pro`)).status, 200);
  assert.equal((await fetch(`${base}/api/events?userId=${a1.id}&token=${bob}`)).status, 403);
  await post(`/api/alerts/${alert.body.id}/close`, { userId: a1.id, outcome: 'resolved' }, alice);
});
