// Serveur Sentinelle — API REST + flux temps réel (Server-Sent Events), sans dépendance.
// Stockage en mémoire : c'est un prototype de démonstration, pas une version de production.

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import {
  INCIDENT_TYPES, SKILLS, WAVES, ALERT_RADII, DEFAULT_ALERT_RADIUS, distanceMeters, etaMinutes, rankResponders, updateReliability,
} from './matching.js';

const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = Number(process.env.PORT) || 3000;

const users = new Map(); // id -> utilisateur
const alerts = new Map(); // id -> alerte
const streams = new Map(); // userId -> Set<res>
const dashboards = new Set(); // flux du tableau de bord B2B

// ---------- Temps réel ----------

function send(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
function notifyUser(userId, event, data) {
  for (const res of streams.get(userId) ?? []) send(res, event, data);
}
function notifyDashboards() {
  const snapshot = dashboardSnapshot();
  for (const res of dashboards) send(res, 'snapshot', snapshot);
}

// ---------- Vues publiques (on ne divulgue que le nécessaire) ----------

function publicUser(u) {
  return { id: u.id, name: u.name, skill: u.skill, skillLabel: SKILLS[u.skill]?.label, available: u.available,
    alertRadius: u.alertRadius, lat: u.lat, lng: u.lng, reliability: Number(u.reliability.toFixed(2)), simulated: !!u.simulated };
}

/** Ce que voit un intervenant. Les infos médicales ne sont visibles qu'après acceptation. */
function alertForResponder(alert, responderId) {
  const r = alert.responders[responderId];
  const victim = users.get(alert.victimId);
  const accepted = r?.status === 'accepted' || r?.status === 'arrived';
  const distance = Math.round(distanceMeters(alert, users.get(responderId)));
  return {
    id: alert.id, type: alert.type, typeLabel: INCIDENT_TYPES[alert.type].label, auto: alert.auto,
    note: alert.note, lat: alert.lat, lng: alert.lng, status: alert.status, createdAt: alert.createdAt,
    distance, eta: Math.ceil(etaMinutes(distance)), myStatus: r?.status ?? null,
    victimName: accepted ? victim?.name : 'Personne en détresse',
    medical: accepted ? victim?.medical ?? null : null,
    coming: Object.values(alert.responders).filter((x) => x.status === 'accepted' || x.status === 'arrived').length,
    needed: INCIDENT_TYPES[alert.type].needed,
  };
}

/** Ce que voit la victime : qui arrive, d'où, et en combien de temps. */
function alertForVictim(alert) {
  const helpers = Object.entries(alert.responders)
    .filter(([, r]) => r.status === 'accepted' || r.status === 'arrived')
    .map(([id, r]) => {
      const u = users.get(id);
      const distance = Math.round(distanceMeters(alert, u));
      return { id, name: u.name, skillLabel: SKILLS[u.skill]?.label, status: r.status, lat: u.lat, lng: u.lng,
        distance, eta: r.status === 'arrived' ? 0 : Math.ceil(etaMinutes(distance)) };
    });
  return {
    id: alert.id, type: alert.type, typeLabel: INCIDENT_TYPES[alert.type].label, status: alert.status,
    lat: alert.lat, lng: alert.lng, wave: alert.wave + 1, totalWaves: WAVES.length,
    notifiedCount: Object.keys(alert.responders).length, helpers, timeline: alert.timeline,
    contactsNotified: alert.contactsNotified,
  };
}

function dashboardSnapshot() {
  const list = [...alerts.values()].sort((a, b) => b.createdAt - a.createdAt);
  const closed = list.filter((a) => a.firstArrivalMs != null);
  return {
    stats: {
      responders: [...users.values()].filter((u) => u.available).length,
      activeAlerts: list.filter((a) => ['open', 'covered'].includes(a.status)).length,
      totalAlerts: list.length,
      avgFirstArrivalSec: closed.length ? Math.round(closed.reduce((s, a) => s + a.firstArrivalMs, 0) / closed.length / 1000) : null,
    },
    users: [...users.values()].map(publicUser),
    alerts: list.slice(0, 50).map((a) => ({ ...alertForVictim(a), createdAt: a.createdAt })),
  };
}

// ---------- Logique métier ----------

function log(alert, text) {
  alert.timeline.push({ t: Date.now(), text });
}

function pushAlertUpdates(alert) {
  notifyUser(alert.victimId, 'alert:update', alertForVictim(alert));
  for (const rid of Object.keys(alert.responders)) notifyUser(rid, 'alert:responder', alertForResponder(alert, rid));
  notifyDashboards();
}

/** Lance la vague n : notifie les meilleurs intervenants pas encore contactés. */
function runWave(alert, n) {
  if (!['open', 'covered'].includes(alert.status)) return;
  const wave = WAVES[n];
  if (!wave) {
    if (acceptedCount(alert) === 0) {
      log(alert, 'Aucun volontaire disponible à proximité : appelez le 112 si ce n’est pas déjà fait.');
      notifyUser(alert.victimId, 'alert:no_responder', { id: alert.id });
    }
    pushAlertUpdates(alert);
    return;
  }
  alert.wave = n;
  const exclude = new Set(Object.keys(alert.responders));
  const ranked = rankResponders(alert, users.values(), { radius: wave.radius }).filter((r) => !exclude.has(r.user.id));
  const chosen = ranked.slice(0, wave.maxNotified);
  for (const { user } of chosen) {
    alert.responders[user.id] = { status: 'notified', at: Date.now() };
    notifyUser(user.id, 'alert:new', alertForResponder(alert, user.id));
    if (user.simulated) simulateResponder(user, alert);
  }
  log(alert, `Vague ${n + 1} : ${chosen.length} volontaire(s) alerté(s) dans un rayon de ${wave.radius >= 1000 ? wave.radius / 1000 + ' km' : wave.radius + ' m'}.`);
  pushAlertUpdates(alert);

  clearTimeout(alert.timer);
  alert.timer = setTimeout(() => {
    if (acceptedCount(alert) < INCIDENT_TYPES[alert.type].needed) runWave(alert, n + 1);
  }, wave.timeoutMs);
}

function acceptedCount(alert) {
  return Object.values(alert.responders).filter((r) => r.status === 'accepted' || r.status === 'arrived').length;
}

function createAlert({ userId, type, lat, lng, note = '', auto = false }) {
  const victim = users.get(userId);
  if (!victim) throw httpError(404, 'Utilisateur inconnu');
  if (!INCIDENT_TYPES[type]) throw httpError(400, 'Type d’incident invalide');
  if (!isCoord(lat, lng)) throw httpError(400, 'Coordonnées invalides');
  const alert = {
    id: randomUUID(), victimId: userId, type, lat, lng, note: String(note).slice(0, 280), auto: !!auto,
    status: 'open', wave: 0, responders: {}, timeline: [], createdAt: Date.now(), firstArrivalMs: null,
    contactsNotified: (victim.contacts ?? []).length,
  };
  alerts.set(alert.id, alert);
  log(alert, auto ? 'Alerte déclenchée automatiquement (choc détecté).' : 'Alerte SOS déclenchée.');
  if (alert.contactsNotified) log(alert, `${alert.contactsNotified} proche(s) de confiance prévenu(s) par SMS (simulé).`);
  runWave(alert, 0);
  return alert;
}

function respond(alert, userId, action) {
  const r = alert.responders[userId];
  const u = users.get(userId);
  if (!r || !u) throw httpError(403, 'Vous n’avez pas été sollicité pour cette alerte');
  if (!['open', 'covered'].includes(alert.status)) throw httpError(409, 'Alerte terminée');

  if (action === 'accept' && r.status === 'notified') {
    r.status = 'accepted';
    u.reliability = updateReliability(u.reliability, 'accepted');
    log(alert, `${u.name} (${SKILLS[u.skill].label}) arrive — ~${Math.ceil(etaMinutes(distanceMeters(alert, u)))} min.`);
  } else if (action === 'decline' && r.status === 'notified') {
    r.status = 'declined';
  } else if (action === 'abandon' && r.status === 'accepted') {
    r.status = 'abandoned';
    u.reliability = updateReliability(u.reliability, 'abandoned');
    log(alert, `${u.name} ne peut finalement pas venir. Recherche d’un autre volontaire…`);
    if (acceptedCount(alert) < INCIDENT_TYPES[alert.type].needed) runWave(alert, Math.min(alert.wave + 1, WAVES.length));
  } else if (action === 'arrived' && r.status === 'accepted') {
    r.status = 'arrived';
    u.reliability = updateReliability(u.reliability, 'arrived');
    if (alert.firstArrivalMs == null) alert.firstArrivalMs = Date.now() - alert.createdAt;
    log(alert, `${u.name} est sur place.`);
  } else {
    throw httpError(409, 'Action impossible dans l’état actuel');
  }
  if (alert.status === 'open' && acceptedCount(alert) >= INCIDENT_TYPES[alert.type].needed) {
    alert.status = 'covered';
    clearTimeout(alert.timer);
    log(alert, 'Nombre d’intervenants suffisant : les autres volontaires sont libérés.');
  }
  pushAlertUpdates(alert);
}

function closeAlert(alert, userId, outcome) {
  if (alert.victimId !== userId) throw httpError(403, 'Seule la personne ayant lancé l’alerte peut la clôturer');
  if (!['resolved', 'cancelled', 'false_alarm'].includes(outcome)) throw httpError(400, 'Issue invalide');
  alert.status = outcome;
  clearTimeout(alert.timer);
  if (outcome === 'false_alarm') {
    const v = users.get(userId);
    v.reliability = updateReliability(v.reliability, 'false_alarm_reporter');
  }
  log(alert, { resolved: 'Situation prise en charge. Merci aux volontaires !', cancelled: 'Alerte annulée.', false_alarm: 'Fausse alerte signalée.' }[outcome]);
  pushAlertUpdates(alert);
}

// ---------- Simulation (démo) : faux volontaires qui répondent et se déplacent ----------

const FIRST_NAMES = ['Sarah', 'Karim', 'Léa', 'Youssef', 'Inès', 'Thomas', 'Nadia', 'Hugo', 'Fatou', 'Lucas', 'Amina', 'Julien'];
const SIM_SKILLS = ['citoyen', 'citoyen', 'psc1', 'psc1', 'secouriste', 'infirmier', 'medecin', 'pompier'];

function seedResponders({ lat, lng, count = 8, radius = 2000 }) {
  const created = [];
  for (let i = 0; i < Math.min(count, 50); i++) {
    const d = Math.sqrt(Math.random()) * radius;
    const angle = Math.random() * 2 * Math.PI;
    const u = makeUser({
      name: `${FIRST_NAMES[i % FIRST_NAMES.length]} (démo)`,
      skill: SIM_SKILLS[Math.floor(Math.random() * SIM_SKILLS.length)],
      lat: lat + (d * Math.cos(angle)) / 111320,
      lng: lng + (d * Math.sin(angle)) / (111320 * Math.cos((lat * Math.PI) / 180)),
      available: true,
      alertRadius: [1000, 2000, 5000][Math.floor(Math.random() * 3)],
    });
    u.simulated = true;
    created.push(u);
  }
  notifyDashboards();
  return created;
}

function simulateResponder(user, alert) {
  const willAccept = Math.random() < 0.6;
  setTimeout(() => {
    const r = alert.responders[user.id];
    if (!r || r.status !== 'notified' || !['open', 'covered'].includes(alert.status)) return;
    if (alert.status === 'covered' || !willAccept) return respondSafe(alert, user.id, 'decline');
    respondSafe(alert, user.id, 'accept');
    const speedMs = (distanceMeters(alert, user) <= 1500 ? 80 : 500) / 60 * 8; // démo accélérée ×8
    const tick = setInterval(() => {
      const st = alert.responders[user.id]?.status;
      if (st !== 'accepted' || !['open', 'covered'].includes(alert.status)) return clearInterval(tick);
      const dist = distanceMeters(alert, user);
      const step = speedMs * 1; // 1 seconde par tick
      if (dist <= step + 15) {
        user.lat = alert.lat; user.lng = alert.lng;
        clearInterval(tick);
        respondSafe(alert, user.id, 'arrived');
        return;
      }
      const f = step / dist;
      user.lat += (alert.lat - user.lat) * f;
      user.lng += (alert.lng - user.lng) * f;
      user.lastSeen = Date.now();
      pushAlertUpdates(alert);
    }, 1000);
  }, 2000 + Math.random() * 6000);
}

/**
 * Quelqu'un vient de se rendre disponible, de changer son rayon ou de se déplacer :
 * s'il se trouve près d'une alerte qui manque encore d'aide, on le prévient tout de suite
 * (sans attendre la vague suivante), dans la limite de son rayon et de la vague en cours.
 */
function offerOpenAlerts(user) {
  for (const alert of alerts.values()) {
    if (alert.status !== 'open' || alert.responders[user.id]) continue;
    const radius = WAVES[Math.min(alert.wave, WAVES.length - 1)].radius;
    if (!rankResponders(alert, [user], { radius }).length) continue;
    alert.responders[user.id] = { status: 'notified', at: Date.now() };
    log(alert, `${user.name} vient de se rendre disponible à proximité et a été alerté.`);
    notifyUser(user.id, 'alert:new', alertForResponder(alert, user.id));
    pushAlertUpdates(alert);
  }
}

function respondSafe(alert, userId, action) {
  try { respond(alert, userId, action); } catch { /* état changé entre-temps : on ignore */ }
}

// ---------- Utilitaires HTTP ----------

function parseRadius(r) {
  if (r == null) return DEFAULT_ALERT_RADIUS;
  if (!ALERT_RADII.includes(Number(r))) throw httpError(400, 'Rayon d’alerte invalide');
  return Number(r);
}

function makeUser({ name, skill = 'citoyen', lat = null, lng = null, available = false, alertRadius, medical = null, contacts = [] }) {
  if (!name || typeof name !== 'string') throw httpError(400, 'Nom requis');
  if (!SKILLS[skill]) throw httpError(400, 'Compétence invalide');
  const u = {
    id: randomUUID(), name: name.slice(0, 40), skill, lat, lng, available: !!available, reliability: 1,
    alertRadius: parseRadius(alertRadius),
    lastSeen: Date.now(),
    medical: medical ? {
      bloodType: String(medical.bloodType ?? '').slice(0, 5), allergies: String(medical.allergies ?? '').slice(0, 200),
      conditions: String(medical.conditions ?? '').slice(0, 200),
    } : null,
    contacts: Array.isArray(contacts) ? contacts.slice(0, 5).map((c) => String(c).slice(0, 30)) : [],
  };
  users.set(u.id, u);
  return u;
}

function isCoord(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 1e5) throw httpError(413, 'Requête trop volumineuse');
  }
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw httpError(400, 'JSON invalide'); }
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

async function serveStatic(req, res, pathname) {
  const rel = normalize(pathname === '/' ? '/index.html' : pathname).replace(/^(\.\.[/\\])+/, '');
  const file = join(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR)) return json(res, 403, { error: 'Interdit' });
  try {
    const content = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(content);
  } catch {
    json(res, 404, { error: 'Introuvable' });
  }
}

function getUser(id) {
  const u = users.get(id);
  if (!u) throw httpError(404, 'Utilisateur inconnu');
  return u;
}
function getAlert(id) {
  const a = alerts.get(id);
  if (!a) throw httpError(404, 'Alerte inconnue');
  return a;
}

// ---------- Routes ----------

async function route(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  const m = (re) => p.match(re);
  let match;

  if (req.method === 'GET' && p === '/api/meta') {
    return json(res, 200, { incidentTypes: INCIDENT_TYPES, skills: SKILLS, waves: WAVES, alertRadii: ALERT_RADII, defaultAlertRadius: DEFAULT_ALERT_RADIUS });
  }

  if (req.method === 'GET' && p === '/api/events') {
    const userId = url.searchParams.get('userId');
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(': connecté\n\n');
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    if (userId === 'dashboard') {
      dashboards.add(res);
      send(res, 'snapshot', dashboardSnapshot());
    } else {
      getUser(userId);
      if (!streams.has(userId)) streams.set(userId, new Set());
      streams.get(userId).add(res);
    }
    req.on('close', () => { clearInterval(ping); dashboards.delete(res); streams.get(userId)?.delete(res); });
    return;
  }

  if (req.method === 'POST' && p === '/api/users') {
    const body = await readBody(req);
    const u = makeUser(body);
    offerOpenAlerts(u);
    notifyDashboards();
    return json(res, 201, publicUser(u));
  }

  if (req.method === 'POST' && (match = m(/^\/api\/users\/([\w-]+)\/location$/))) {
    const u = getUser(match[1]);
    const { lat, lng } = await readBody(req);
    if (!isCoord(lat, lng)) throw httpError(400, 'Coordonnées invalides');
    Object.assign(u, { lat, lng, lastSeen: Date.now() });
    offerOpenAlerts(u);
    for (const a of alerts.values()) if (a.responders[u.id] && ['open', 'covered'].includes(a.status)) pushAlertUpdates(a);
    notifyDashboards();
    return json(res, 200, publicUser(u));
  }

  if (req.method === 'POST' && (match = m(/^\/api\/users\/([\w-]+)\/availability$/))) {
    const u = getUser(match[1]);
    const { available, alertRadius } = await readBody(req);
    if (available !== undefined) u.available = !!available;
    if (alertRadius !== undefined) u.alertRadius = parseRadius(alertRadius);
    u.lastSeen = Date.now();
    offerOpenAlerts(u);
    notifyDashboards();
    return json(res, 200, publicUser(u));
  }

  if (req.method === 'POST' && p === '/api/alerts') {
    const alert = createAlert(await readBody(req));
    return json(res, 201, alertForVictim(alert));
  }

  if (req.method === 'POST' && (match = m(/^\/api\/alerts\/([\w-]+)\/respond$/))) {
    const alert = getAlert(match[1]);
    const { userId, action } = await readBody(req);
    respond(alert, userId, action);
    return json(res, 200, alertForResponder(alert, userId));
  }

  if (req.method === 'POST' && (match = m(/^\/api\/alerts\/([\w-]+)\/close$/))) {
    const alert = getAlert(match[1]);
    const { userId, outcome } = await readBody(req);
    closeAlert(alert, userId, outcome);
    return json(res, 200, alertForVictim(alert));
  }

  if (req.method === 'POST' && p === '/api/demo/seed') {
    const { lat, lng, count, radius } = await readBody(req);
    if (!isCoord(lat, lng)) throw httpError(400, 'Coordonnées invalides');
    return json(res, 201, seedResponders({ lat, lng, count, radius }).map(publicUser));
  }

  if (req.method === 'GET' && p === '/api/dashboard') return json(res, 200, dashboardSnapshot());

  if (req.method === 'GET' && !p.startsWith('/api/')) return serveStatic(req, res, p);

  throw httpError(404, 'Route inconnue');
}

export function createServer() {
  return http.createServer(async (req, res) => {
    try {
      await route(req, res);
    } catch (err) {
      if (!res.headersSent) json(res, err.status ?? 500, { error: err.status ? err.message : 'Erreur serveur' });
      if (!err.status) console.error(err);
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createServer().listen(PORT, () => console.log(`Sentinelle démarré sur http://localhost:${PORT}`));
}
