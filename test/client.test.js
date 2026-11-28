import test from 'node:test';
import assert from 'node:assert/strict';
import { toE164 } from '../public/auth.js';
import { createEngine } from '../public/core/engine.js';

test('numéros de téléphone : conversion au format international', () => {
  assert.equal(toE164('+33', '06 12 34 56 78'), '+33612345678');
  assert.equal(toE164('+33', '6.12.34.56.78'), '+33612345678');
  assert.equal(toE164('+32', '0470 12 34 56'), '+32470123456');
  assert.equal(toE164('+33', '+212 6 12 34 56 78'), '+212612345678'); // indicatif tapé à la main : il gagne
  assert.equal(toE164('+33', '0033 6 12 34 56 78'), '+33612345678');
  assert.equal(toE164('+33', '12'), null);
  assert.equal(toE164('+33', ''), null);
  assert.equal(toE164('+33', 'bonjour'), null);
});

test('un voisin qui se désiste rouvre la recherche d’une alerte déjà couverte', (t) => {
  const engine = createEngine();
  t.after(() => engine.dispose());
  const call = (path, body) => engine.handle('POST', path, body).data;
  const victim = call('/api/users', { name: 'Alice', lat: 48.8566, lng: 2.3522 });
  const bob = call('/api/users', { name: 'Bob', lat: 48.8576, lng: 2.3522, available: true });
  const alert = call('/api/alerts', { userId: victim.id, type: 'chute', lat: 48.8566, lng: 2.3522 });
  assert.equal(call(`/api/alerts/${alert.id}/respond`, { userId: bob.id, action: 'accept' }).status, 'covered');
  // Léa devient disponible : l'alerte est couverte, elle n'est pas dérangée
  const lea = call('/api/users', { name: 'Léa', lat: 48.8570, lng: 2.3522, available: true });
  assert.equal(engine.handle('GET', '/api/dashboard').data.alerts[0].notifiedCount, 1);
  // Bob se désiste : la recherche reprend et Léa est prévenue
  const after = call(`/api/alerts/${alert.id}/respond`, { userId: bob.id, action: 'abandon' });
  assert.equal(after.myStatus, 'abandoned');
  const snap = engine.handle('GET', '/api/dashboard').data.alerts[0];
  assert.equal(snap.status, 'open');
  assert.equal(snap.notifiedCount, 2);
  assert.ok(snap.timeline.some((x) => /ne peut finalement pas venir/.test(x.text)));
  assert.ok(lea.id);
});

test('reconnexion avec le même compte : même utilisateur, fiabilité conservée', (t) => {
  const engine = createEngine();
  t.after(() => engine.dispose());
  const ctx = { uid: 'compte-1', provider: 'google' };
  const first = engine.handle('POST', '/api/users', { name: 'Amin' }, ctx).data;
  const again = engine.handle('POST', '/api/users', { name: 'Amin B', skill: 'psc1' }, ctx).data;
  assert.equal(again.id, first.id);
  assert.equal(again.skillLabel, 'Formé PSC1 / gestes qui sauvent');
  const other = engine.handle('POST', '/api/users', { name: 'Autre' }, { uid: 'compte-2' }).data;
  assert.notEqual(other.id, first.id);
});

test('entrées invalides refusées proprement', (t) => {
  const engine = createEngine();
  t.after(() => engine.dispose());
  const bad = (path, body, re) => assert.throws(() => engine.handle('POST', path, body), re);
  bad('/api/users', { name: '   ' }, /Prénom requis/);
  bad('/api/users', { name: 'X', skill: 'astronaute' }, /Compétence/);
  bad('/api/users', { name: 'X', lat: 200, lng: 0 }, /Coordonnées/);
  const u = engine.handle('POST', '/api/users', { name: 'X' }).data;
  bad('/api/alerts', { userId: u.id, type: 'tsunami', lat: 1, lng: 1 }, /Type/);
  bad('/api/alerts', { userId: 'inconnu', type: 'chute', lat: 1, lng: 1 }, /Utilisateur inconnu/);
  assert.throws(() => engine.handle('POST', '/api/users', null), /Prénom requis/);
});
