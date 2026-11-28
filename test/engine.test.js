import test from 'node:test';
import assert from 'node:assert/strict';
import { createEngine } from '../public/core/engine.js';

// Le moteur seul, sans HTTP : c'est exactement ce qui tourne dans le navigateur en mode démo (Netlify).
test('mode démo : le moteur fonctionne sans serveur et pousse les événements aux abonnés', async (t) => {
  const engine = createEngine();
  t.after(() => engine.dispose());
  const call = (path, body) => engine.handle('POST', path, body).data;

  const me = call('/api/users', { name: 'Amin', lat: 48.8566, lng: 2.3522, available: true, alertRadius: 1000 });
  const received = [];
  engine.subscribe(me.id, (event, data) => received.push({ event, data }));
  const snapshots = [];
  engine.subscribe('dashboard', (event, data) => snapshots.push(data));

  // Une personne fictive fait un malaise à 150–400 m : je suis alerté
  const incident = call('/api/demo/incident', { lat: 48.8566, lng: 2.3522 });
  const alertNew = received.find((e) => e.event === 'alert:new');
  assert.ok(alertNew, 'le volontaire doit être alerté');
  assert.equal(alertNew.data.id, incident.id);
  assert.equal(alertNew.data.medical, null); // pas d'infos médicales avant d'accepter

  const accepted = call(`/api/alerts/${incident.id}/respond`, { userId: me.id, action: 'accept' });
  assert.equal(accepted.medical.allergies, 'Pénicilline');
  assert.ok(snapshots.at(-1).stats.totalAlerts >= 1);

  assert.throws(() => engine.handle('POST', '/api/users', { name: 'X', alertRadius: 42 }), /Rayon/);
});
