import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../server/index.js';

test('parcours complet : SOS → volontaire alerté → accepte → sur place → clôture', async (t) => {
  const server = createServer().listen(0);
  t.after(() => { server.closeAllConnections(); server.close(); });
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${server.address().port}`;
  const post = async (path, body) => {
    const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };

  const victim = (await post('/api/users', { name: 'Alice', lat: 48.8566, lng: 2.3522, medical: { bloodType: 'O+' } })).body;
  const helper = (await post('/api/users', { name: 'Bob', skill: 'secouriste', lat: 48.8586, lng: 2.3522, available: true })).body;

  // Le volontaire écoute son flux temps réel
  const ctrl = new AbortController();
  t.after(() => ctrl.abort());
  const stream = await fetch(`${base}/api/events?userId=${helper.id}`, { signal: ctrl.signal });
  const reader = stream.body.getReader();
  const received = (async () => {
    let buf = '';
    while (!buf.includes('event: alert:new')) buf += new TextDecoder().decode((await reader.read()).value);
    return buf;
  })();

  const created = await post('/api/alerts', { userId: victim.id, type: 'chute', lat: 48.8566, lng: 2.3522 });
  assert.equal(created.status, 201);
  assert.equal(created.body.notifiedCount, 1);
  assert.match(await received, /Personne en détresse/); // identité masquée avant acceptation

  const accepted = await post(`/api/alerts/${created.body.id}/respond`, { userId: helper.id, action: 'accept' });
  assert.equal(accepted.body.victimName, 'Alice');
  assert.equal(accepted.body.medical.bloodType, 'O+');
  assert.equal(accepted.body.status, 'covered'); // une chute ne demande qu'1 intervenant

  const arrived = await post(`/api/alerts/${created.body.id}/respond`, { userId: helper.id, action: 'arrived' });
  assert.equal(arrived.body.myStatus, 'arrived');

  const forbidden = await post(`/api/alerts/${created.body.id}/close`, { userId: helper.id, outcome: 'resolved' });
  assert.equal(forbidden.status, 403);

  const closed = await post(`/api/alerts/${created.body.id}/close`, { userId: victim.id, outcome: 'resolved' });
  assert.equal(closed.body.status, 'resolved');

  const dash = await (await fetch(`${base}/api/dashboard`)).json();
  assert.equal(dash.stats.totalAlerts, 1);
  assert.ok(dash.stats.avgFirstArrivalSec >= 0);
});

test('les fichiers hors du dossier public ne sont pas servis', async (t) => {
  const server = createServer().listen(0);
  t.after(() => server.close());
  await new Promise((r) => server.once('listening', r));
  const res = await fetch(`http://localhost:${server.address().port}/../server/index.js`);
  assert.notEqual(res.status, 200);
});

test('rayon personnel respecté, et un volontaire qui devient disponible pendant l’alerte est prévenu', async (t) => {
  const server = createServer().listen(0);
  t.after(() => { server.closeAllConnections(); server.close(); });
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${server.address().port}`;
  const post = async (path, body) => {
    const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  // Ailleurs que le test précédent (Lyon) : le stockage en mémoire est partagé entre les tests
  const lat = 45.764; const lng = 4.8357; const m = (d) => lat + d / 111320;

  assert.equal((await post('/api/users', { name: 'X', alertRadius: 750 })).status, 400); // valeur hors liste

  const victim = (await post('/api/users', { name: 'Alice', lat, lng })).body;
  // À 400 m mais ne veut être alerté qu'à moins de 300 m
  const tooFar = (await post('/api/users', { name: 'Zoé', lat: m(400), lng, available: true, alertRadius: 300 })).body;
  // À 200 m, pas encore disponible
  const late = (await post('/api/users', { name: 'Paul', lat: m(200), lng, available: false, alertRadius: 500 })).body;

  const created = await post('/api/alerts', { userId: victim.id, type: 'malaise', lat, lng });
  assert.equal(created.body.notifiedCount, 0);

  // Zoé agrandit son rayon : elle est maintenant alertée
  const z = await post(`/api/users/${tooFar.id}/availability`, { alertRadius: 500 });
  assert.equal(z.body.alertRadius, 500);
  // Paul se rend disponible : il est alerté aussitôt, sans attendre la vague suivante
  await post(`/api/users/${late.id}/availability`, { available: true });

  const dash = await (await fetch(`${base}/api/dashboard`)).json();
  assert.equal(dash.alerts[0].notifiedCount, 2);
  const accepted = await post(`/api/alerts/${created.body.id}/respond`, { userId: late.id, action: 'accept' });
  assert.equal(accepted.status, 200);
  await post(`/api/alerts/${created.body.id}/close`, { userId: victim.id, outcome: 'resolved' });
});
