// Moteur de matching : qui alerter, dans quel ordre, et quand élargir le rayon.
// Module pur (sans I/O) pour être testable facilement.

const EARTH_RADIUS_M = 6371000;

/** Distance en mètres entre deux points {lat, lng} (formule de Haversine). */
export function distanceMeters(a, b) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/** Types d'incident gérés, avec le nombre d'intervenants souhaités. */
export const INCIDENT_TYPES = {
  accident_route: { label: 'Accident de la route', needed: 2 },
  malaise: { label: 'Malaise / arrêt cardiaque', needed: 2 },
  chute: { label: 'Chute / blessure', needed: 1 },
  incendie: { label: 'Incendie', needed: 2 },
  agression: { label: 'Agression / danger', needed: 2 },
  autre: { label: 'Autre urgence', needed: 1 },
};

/**
 * Poids des compétences. Un médecin à 600 m peut être plus utile qu'un
 * citoyen sans formation à 300 m : on pondère, on ne trie pas seulement
 * par distance.
 */
export const SKILLS = {
  medecin: { label: 'Médecin', weight: 3 },
  infirmier: { label: 'Infirmier·e', weight: 2.5 },
  pompier: { label: 'Sapeur-pompier', weight: 2.5 },
  secouriste: { label: 'Secouriste (PSE1/PSE2)', weight: 2 },
  psc1: { label: 'Formé PSC1 / gestes qui sauvent', weight: 1.5 },
  citoyen: { label: 'Citoyen volontaire', weight: 1 },
};

/** Bonus de compétence selon le type d'incident. */
const INCIDENT_SKILL_BONUS = {
  malaise: { medecin: 1.5, infirmier: 1.3, secouriste: 1.2 },
  accident_route: { pompier: 1.4, secouriste: 1.3, medecin: 1.2 },
  incendie: { pompier: 2 },
};

/** Vagues d'escalade : rayon (m), nombre max de personnes notifiées, délai avant vague suivante (ms). */
export const WAVES = [
  { radius: 500, maxNotified: 5, timeoutMs: 20000 },
  { radius: 1500, maxNotified: 10, timeoutMs: 25000 },
  { radius: 5000, maxNotified: 20, timeoutMs: 30000 },
];

/**
 * Rayons d'alerte que chaque personne peut choisir : « prévenez-moi seulement
 * si c'est à moins de X ». Personne n'est alerté au-delà de son choix.
 */
export const ALERT_RADII = [300, 500, 1000, 2000, 5000];
export const DEFAULT_ALERT_RADIUS = 1000;

const WALK_M_PER_MIN = 80; // ~4,8 km/h
const DRIVE_M_PER_MIN = 500; // ~30 km/h en ville

/** Temps d'arrivée estimé en minutes : à pied jusqu'à 1,5 km, en voiture au-delà. */
export function etaMinutes(distance) {
  return distance <= 1500 ? distance / WALK_M_PER_MIN : 3 + distance / DRIVE_M_PER_MIN;
}

export function skillWeight(skill, incidentType) {
  const base = SKILLS[skill]?.weight ?? 1;
  const bonus = INCIDENT_SKILL_BONUS[incidentType]?.[skill] ?? 1;
  return base * bonus;
}

/**
 * Classe les intervenants éligibles pour une alerte.
 * - doit être disponible, localisé récemment, et pas la victime
 * - doit être dans le rayon de la vague ET dans le rayon choisi par la personne
 * - score = compétence × fiabilité / (1 + ETA)
 */
export function rankResponders(alert, users, { radius, exclude = new Set(), now = Date.now(), maxAgeMs = 10 * 60 * 1000 }) {
  const ranked = [];
  for (const u of users) {
    if (u.id === alert.victimId || exclude.has(u.id)) continue;
    if (!u.available || u.lat == null || u.lng == null) continue;
    if (now - (u.lastSeen ?? 0) > maxAgeMs) continue;
    const distance = distanceMeters(alert, u);
    if (distance > radius || distance > (u.alertRadius ?? DEFAULT_ALERT_RADIUS)) continue;
    const eta = etaMinutes(distance);
    const reliability = u.reliability ?? 1;
    const score = (skillWeight(u.skill, alert.type) * reliability) / (1 + eta);
    ranked.push({ user: u, distance, eta, score });
  }
  return ranked.sort((a, b) => b.score - a.score);
}

/**
 * Met à jour la fiabilité d'un intervenant (0.3 – 1.5).
 * Accepter puis arriver fait monter le score ; accepter puis abandonner le fait baisser.
 * Ignorer une alerte ne pénalise pas : personne n'est obligé d'être un héros.
 */
export function updateReliability(current, event) {
  const delta = { arrived: 0.05, accepted: 0.01, abandoned: -0.1, false_alarm_reporter: -0.2 }[event] ?? 0;
  return Math.min(1.5, Math.max(0.3, (current ?? 1) + delta));
}
