// Moteur Sentinelle : toute la logique métier (utilisateurs, alertes, vagues, simulation),
// indépendante du transport. Le même code tourne :
//  - sur le serveur Node (server/index.js), qui l'expose en HTTP + Server-Sent Events ;
//  - dans le navigateur (mode démo, ex. hébergement statique Netlify), sans aucun serveur.
// Stockage en mémoire : c'est un prototype de démonstration, pas une version de production.

import {
  INCIDENT_TYPES, SKILLS, WAVES, ALERT_RADII, DEFAULT_ALERT_RADIUS,
  distanceMeters, etaMinutes, rankResponders, updateReliability,
} from './matching.js';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const httpError = (status, message) => new HttpError(status, message);

// crypto.randomUUID n'existe que dans un contexte sécurisé (https, localhost) : repli sinon.
const newId = () => globalThis.crypto?.randomUUID?.()
  ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;

const isCoord = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
const ACTIVE = ['open', 'covered'];
const FIRST_NAMES = ['Sarah', 'Karim', 'Léa', 'Youssef', 'Inès', 'Thomas', 'Nadia', 'Hugo', 'Fatou', 'Lucas', 'Amina', 'Julien'];
const SIM_SKILLS = ['citoyen', 'citoyen', 'psc1', 'psc1', 'secouriste', 'infirmier', 'medecin', 'pompier'];

/** Point aléatoire à une distance comprise entre minD et maxD (m) de {lat, lng}. */
function randomAround({ lat, lng }, maxD, minD = 0) {
  const d = minD + Math.sqrt(Math.random()) * (maxD - minD);
  const angle = Math.random() * 2 * Math.PI;
  return {
    lat: lat + (d * Math.cos(angle)) / 111320,
    lng: lng + (d * Math.sin(angle)) / (111320 * Math.cos((lat * Math.PI) / 180)),
  };
}

export function createEngine() {
  const users = new Map(); // id -> utilisateur
  const alerts = new Map(); // id -> alerte
  const listeners = new Map(); // userId | 'dashboard' -> Set<(event, data) => void>
  const timers = new Set();

  // ---------- Temps réel ----------

  const emit = (target, event, data) => { for (const fn of listeners.get(target) ?? []) fn(event, data); };
  const notifyUser = (userId, event, data) => emit(userId, event, data);
  const notifyDashboards = () => { if (listeners.get('dashboard')?.size) emit('dashboard', 'snapshot', dashboardSnapshot()); };

  function subscribe(target, fn) {
    if (target !== 'dashboard') getUser(target);
    if (!listeners.has(target)) listeners.set(target, new Set());
    listeners.get(target).add(fn);
    if (target === 'dashboard') fn('snapshot', dashboardSnapshot());
    return () => listeners.get(target)?.delete(fn);
  }

  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };
  const every = (fn, ms) => { const t = setInterval(fn, ms); timers.add(t); return t; };
  const stop = (t) => { clearTimeout(t); clearInterval(t); timers.delete(t); };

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
      coming: acceptedCount(alert),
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
      notifiedCount: Object.keys(alert.responders).length, helpers, timeline: [...alert.timeline],
      contactsNotified: alert.contactsNotified,
    };
  }

  function dashboardSnapshot() {
    const list = [...alerts.values()].sort((a, b) => b.createdAt - a.createdAt);
    const closed = list.filter((a) => a.firstArrivalMs != null);
    return {
      stats: {
        responders: [...users.values()].filter((u) => u.available).length,
        activeAlerts: list.filter((a) => ACTIVE.includes(a.status)).length,
        totalAlerts: list.length,
        avgFirstArrivalSec: closed.length ? Math.round(closed.reduce((s, a) => s + a.firstArrivalMs, 0) / closed.length / 1000) : null,
      },
      users: [...users.values()].map(publicUser),
      alerts: list.slice(0, 50).map((a) => ({ ...alertForVictim(a), createdAt: a.createdAt })),
    };
  }

  // ---------- Logique métier ----------

  const log = (alert, text) => alert.timeline.push({ t: Date.now(), text });
  const acceptedCount = (alert) => Object.values(alert.responders).filter((r) => r.status === 'accepted' || r.status === 'arrived').length;

  function pushAlertUpdates(alert) {
    notifyUser(alert.victimId, 'alert:update', alertForVictim(alert));
    for (const rid of Object.keys(alert.responders)) notifyUser(rid, 'alert:responder', alertForResponder(alert, rid));
    notifyDashboards();
  }

  /** Lance la vague n : notifie les meilleurs intervenants pas encore contactés. */
  function runWave(alert, n) {
    if (!ACTIVE.includes(alert.status)) return;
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
    const chosen = rankResponders(alert, users.values(), { radius: wave.radius, exclude }).slice(0, wave.maxNotified);
    for (const { user } of chosen) notifyResponder(alert, user);
    log(alert, `Vague ${n + 1} : ${chosen.length} volontaire(s) alerté(s) dans un rayon de ${wave.radius >= 1000 ? wave.radius / 1000 + ' km' : wave.radius + ' m'}.`);
    pushAlertUpdates(alert);

    stop(alert.timer);
    alert.timer = later(() => {
      if (acceptedCount(alert) < INCIDENT_TYPES[alert.type].needed) runWave(alert, n + 1);
    }, wave.timeoutMs);
  }

  function notifyResponder(alert, user) {
    alert.responders[user.id] = { status: 'notified', at: Date.now() };
    notifyUser(user.id, 'alert:new', alertForResponder(alert, user.id));
    if (user.simulated) simulateResponder(user, alert);
  }

  function createAlert({ userId, type, lat, lng, note = '', auto = false }) {
    const victim = getUser(userId);
    if (!INCIDENT_TYPES[type]) throw httpError(400, 'Type d’incident invalide');
    if (!isCoord(lat, lng)) throw httpError(400, 'Coordonnées invalides');
    const alert = {
      id: newId(), victimId: userId, type, lat, lng, note: String(note).slice(0, 280), auto: !!auto,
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
    if (!ACTIVE.includes(alert.status)) throw httpError(409, 'Alerte terminée');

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
      if (acceptedCount(alert) < INCIDENT_TYPES[alert.type].needed) {
        if (alert.status === 'covered') alert.status = 'open';
        runWave(alert, Math.min(alert.wave + 1, WAVES.length));
      }
    } else if (action === 'arrived' && r.status === 'accepted') {
      r.status = 'arrived';
      u.reliability = updateReliability(u.reliability, 'arrived');
      if (alert.firstArrivalMs == null) alert.firstArrivalMs = Date.now() - alert.createdAt;
      log(alert, `${u.name} est sur place.`);
      // Victime simulée (démo) : elle clôture l'alerte un peu après l'arrivée des secours.
      if (users.get(alert.victimId)?.simulated) later(() => { if (ACTIVE.includes(alert.status)) closeAlert(alert, alert.victimId, 'resolved'); }, 20000);
    } else {
      throw httpError(409, 'Action impossible dans l’état actuel');
    }
    if (alert.status === 'open' && acceptedCount(alert) >= INCIDENT_TYPES[alert.type].needed) {
      alert.status = 'covered';
      stop(alert.timer);
      log(alert, 'Nombre d’intervenants suffisant : les autres volontaires sont libérés.');
    }
    pushAlertUpdates(alert);
  }

  function closeAlert(alert, userId, outcome) {
    if (alert.victimId !== userId) throw httpError(403, 'Seule la personne ayant lancé l’alerte peut la clôturer');
    if (!['resolved', 'cancelled', 'false_alarm'].includes(outcome)) throw httpError(400, 'Issue invalide');
    alert.status = outcome;
    stop(alert.timer);
    if (outcome === 'false_alarm') {
      const v = users.get(userId);
      v.reliability = updateReliability(v.reliability, 'false_alarm_reporter');
    }
    log(alert, { resolved: 'Situation prise en charge. Merci aux volontaires !', cancelled: 'Alerte annulée.', false_alarm: 'Fausse alerte signalée.' }[outcome]);
    pushAlertUpdates(alert);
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
      log(alert, `${user.name} vient de se rendre disponible à proximité et a été alerté.`);
      notifyResponder(alert, user);
      pushAlertUpdates(alert);
    }
  }

  // ---------- Simulation (démo) ----------

  /** Volontaires fictifs autour d'un point : ils répondent et se déplacent tout seuls. */
  function seedResponders({ lat, lng, count = 8, radius = 2000 }) {
    const created = [];
    for (let i = 0; i < Math.min(count, 50); i++) {
      const u = makeUser({
        name: `${FIRST_NAMES[i % FIRST_NAMES.length]} (démo)`,
        skill: SIM_SKILLS[Math.floor(Math.random() * SIM_SKILLS.length)],
        ...randomAround({ lat, lng }, radius),
        available: true,
        alertRadius: [1000, 2000, 5000][Math.floor(Math.random() * 3)],
      });
      u.simulated = true;
      created.push(u);
    }
    notifyDashboards();
    return created;
  }

  /** Une personne fictive fait un malaise près d'un point : pour tester le rôle de volontaire seul. */
  function simulateIncident({ lat, lng }) {
    const types = ['malaise', 'chute', 'accident_route'];
    const victim = makeUser({
      name: `${FIRST_NAMES[Math.floor(Math.random() * FIRST_NAMES.length)]} (démo)`,
      ...randomAround({ lat, lng }, 400, 150),
      medical: { bloodType: ['O+', 'A+', 'B-', 'AB+'][Math.floor(Math.random() * 4)], allergies: 'Pénicilline', conditions: 'Asthme' },
    });
    victim.simulated = true;
    return createAlert({
      userId: victim.id, type: types[Math.floor(Math.random() * types.length)],
      lat: victim.lat, lng: victim.lng, note: 'Alerte de démonstration',
    });
  }

  function simulateResponder(user, alert) {
    const willAccept = Math.random() < 0.6;
    later(() => {
      const r = alert.responders[user.id];
      if (!r || r.status !== 'notified' || !ACTIVE.includes(alert.status)) return;
      if (alert.status === 'covered' || !willAccept) return respondSafe(alert, user.id, 'decline');
      respondSafe(alert, user.id, 'accept');
      const step = ((distanceMeters(alert, user) <= 1500 ? 80 : 500) / 60) * 8; // m par seconde, démo accélérée ×8
      const tick = every(() => {
        if (alert.responders[user.id]?.status !== 'accepted' || !ACTIVE.includes(alert.status)) return stop(tick);
        const dist = distanceMeters(alert, user);
        if (dist <= step + 15) {
          Object.assign(user, { lat: alert.lat, lng: alert.lng });
          stop(tick);
          return respondSafe(alert, user.id, 'arrived');
        }
        const f = step / dist;
        user.lat += (alert.lat - user.lat) * f;
        user.lng += (alert.lng - user.lng) * f;
        user.lastSeen = Date.now();
        pushAlertUpdates(alert);
      }, 1000);
    }, 2000 + Math.random() * 6000);
  }

  function respondSafe(alert, userId, action) {
    try { respond(alert, userId, action); } catch { /* état changé entre-temps : on ignore */ }
  }

  // ---------- Utilisateurs ----------

  function parseRadius(r) {
    if (r == null) return DEFAULT_ALERT_RADIUS;
    if (!ALERT_RADII.includes(Number(r))) throw httpError(400, 'Rayon d’alerte invalide');
    return Number(r);
  }

  function makeUser({ name, skill = 'citoyen', lat = null, lng = null, available = false, alertRadius, medical = null, contacts = [] }) {
    if (!name || typeof name !== 'string') throw httpError(400, 'Nom requis');
    if (!SKILLS[skill]) throw httpError(400, 'Compétence invalide');
    const u = {
      id: newId(), name: name.slice(0, 40), skill, lat, lng, available: !!available, reliability: 1,
      alertRadius: parseRadius(alertRadius), lastSeen: Date.now(),
      medical: medical ? {
        bloodType: String(medical.bloodType ?? '').slice(0, 5), allergies: String(medical.allergies ?? '').slice(0, 200),
        conditions: String(medical.conditions ?? '').slice(0, 200),
      } : null,
      contacts: Array.isArray(contacts) ? contacts.slice(0, 5).map((c) => String(c).slice(0, 30)) : [],
    };
    users.set(u.id, u);
    return u;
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

  // ---------- Routeur (indépendant du transport) ----------

  /** Traite une requête d'API. Renvoie { status, data } ou lève une HttpError. */
  function handle(method, path, body = {}) {
    let m;
    if (method === 'GET' && path === '/api/meta') {
      return { status: 200, data: { incidentTypes: INCIDENT_TYPES, skills: SKILLS, waves: WAVES, alertRadii: ALERT_RADII, defaultAlertRadius: DEFAULT_ALERT_RADIUS } };
    }
    if (method === 'GET' && path === '/api/dashboard') return { status: 200, data: dashboardSnapshot() };

    if (method === 'POST' && path === '/api/users') {
      const u = makeUser(body);
      offerOpenAlerts(u);
      notifyDashboards();
      return { status: 201, data: publicUser(u) };
    }
    if (method === 'POST' && (m = path.match(/^\/api\/users\/([\w-]+)\/location$/))) {
      const u = getUser(m[1]);
      if (!isCoord(body.lat, body.lng)) throw httpError(400, 'Coordonnées invalides');
      Object.assign(u, { lat: body.lat, lng: body.lng, lastSeen: Date.now() });
      offerOpenAlerts(u);
      for (const a of alerts.values()) if (a.responders[u.id] && ACTIVE.includes(a.status)) pushAlertUpdates(a);
      notifyDashboards();
      return { status: 200, data: publicUser(u) };
    }
    if (method === 'POST' && (m = path.match(/^\/api\/users\/([\w-]+)\/availability$/))) {
      const u = getUser(m[1]);
      if (body.available !== undefined) u.available = !!body.available;
      if (body.alertRadius !== undefined) u.alertRadius = parseRadius(body.alertRadius);
      u.lastSeen = Date.now();
      offerOpenAlerts(u);
      notifyDashboards();
      return { status: 200, data: publicUser(u) };
    }
    if (method === 'POST' && path === '/api/alerts') {
      return { status: 201, data: alertForVictim(createAlert(body)) };
    }
    if (method === 'POST' && (m = path.match(/^\/api\/alerts\/([\w-]+)\/respond$/))) {
      const alert = getAlert(m[1]);
      respond(alert, body.userId, body.action);
      return { status: 200, data: alertForResponder(alert, body.userId) };
    }
    if (method === 'POST' && (m = path.match(/^\/api\/alerts\/([\w-]+)\/close$/))) {
      const alert = getAlert(m[1]);
      closeAlert(alert, body.userId, body.outcome);
      return { status: 200, data: alertForVictim(alert) };
    }
    if (method === 'POST' && path === '/api/demo/seed') {
      if (!isCoord(body.lat, body.lng)) throw httpError(400, 'Coordonnées invalides');
      return { status: 201, data: seedResponders(body).map(publicUser) };
    }
    if (method === 'POST' && path === '/api/demo/incident') {
      if (!isCoord(body.lat, body.lng)) throw httpError(400, 'Coordonnées invalides');
      const alert = simulateIncident(body);
      return { status: 201, data: { id: alert.id, lat: alert.lat, lng: alert.lng } };
    }
    throw httpError(404, 'Route inconnue');
  }

  /** Arrête tous les minuteurs (tests, fermeture du serveur). */
  function dispose() {
    for (const t of timers) { clearTimeout(t); clearInterval(t); }
    timers.clear();
    listeners.clear();
  }

  return { handle, subscribe, dispose };
}
