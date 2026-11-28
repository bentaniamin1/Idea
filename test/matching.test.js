import test from 'node:test';
import assert from 'node:assert/strict';
import { distanceMeters, etaMinutes, rankResponders, updateReliability } from '../public/core/matching.js';

const now = Date.now();
const alert = { victimId: 'v', type: 'malaise', lat: 48.8566, lng: 2.3522 };
const at = (id, dMeters, skill = 'citoyen', extra = {}) => ({
  id, skill, available: true, lastSeen: now, reliability: 1, lat: alert.lat + dMeters / 111320, lng: alert.lng, ...extra,
});

test('distanceMeters : ~1 km entre deux points distants de 0,009° de latitude', () => {
  const d = distanceMeters({ lat: 48.8566, lng: 2.3522 }, { lat: 48.8656, lng: 2.3522 });
  assert.ok(Math.abs(d - 1000) < 5, `distance obtenue : ${d}`);
});

test('etaMinutes : à pied en dessous de 1,5 km, en voiture au-delà', () => {
  assert.equal(etaMinutes(800), 10);
  assert.ok(etaMinutes(5000) < etaMinutes(1500) * 2);
});

test('rankResponders exclut la victime, les indisponibles, les positions périmées et hors rayon', () => {
  const users = [
    at('v', 0),
    at('ok', 200),
    at('busy', 100, 'citoyen', { available: false }),
    at('stale', 100, 'citoyen', { lastSeen: now - 60 * 60 * 1000 }),
    at('far', 3000),
  ];
  const ids = rankResponders(alert, users, { radius: 500, now }).map((r) => r.user.id);
  assert.deepEqual(ids, ['ok']);
});

test('un médecin un peu plus loin passe devant un citoyen très proche pour un malaise', () => {
  const users = [at('citoyen', 150, 'citoyen'), at('medecin', 450, 'medecin')];
  const ids = rankResponders(alert, users, { radius: 500, now }).map((r) => r.user.id);
  assert.deepEqual(ids, ['medecin', 'citoyen']);
});

test('la fiabilité reste bornée et pénalise les abandons', () => {
  assert.ok(updateReliability(1, 'abandoned') < 1);
  assert.equal(updateReliability(1.49, 'arrived'), 1.5);
  assert.equal(updateReliability(0.3, 'false_alarm_reporter'), 0.3);
  assert.equal(updateReliability(1, 'ignored'), 1);
});

test('personne n’est alerté au-delà du rayon qu’il a choisi', () => {
  const users = [
    at('proche-seulement', 700, 'medecin', { alertRadius: 500 }),
    at('ok-loin', 700, 'citoyen', { alertRadius: 2000 }),
    at('defaut', 1200, 'citoyen'), // rayon par défaut : 1 km
  ];
  const ids = rankResponders(alert, users, { radius: 5000, now }).map((r) => r.user.id);
  assert.deepEqual(ids, ['ok-loin']);
});
