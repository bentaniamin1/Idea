// Choix automatique du mode de fonctionnement :
//  - « serveur » : un serveur Sentinelle répond sur /api → plusieurs téléphones peuvent s'alerter entre eux ;
//  - « démo »    : pas de serveur (hébergement statique, ex. Netlify) → le moteur tourne dans le navigateur.
// L'application utilise la même interface dans les deux cas : api(), subscribe(), meta, mode.

import { API_BASE } from './config.js';

const DEMO_CHANNEL = 'sentinelle-demo';
const base = API_BASE.replace(/\/$/, '');

async function detectServer() {
  try {
    const res = await fetch(`${base}/api/meta`, { headers: { Accept: 'application/json' } });
    if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) return await res.json();
  } catch { /* pas de serveur */ }
  return null;
}

function remoteTransport(meta, getToken) {
  return {
    mode: 'server',
    meta,
    async api(path, body) {
      const token = await getToken();
      const headers = { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) };
      const res = await fetch(base + path, body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur');
      return data;
    },
    subscribe(target, handlers, { onOpen, onError } = {}) {
      // EventSource ne permet pas d'en-tête : le jeton (s'il y en a un) passe dans l'adresse.
      let es = null;
      let closed = false;
      getToken().then((token) => {
        if (closed) return;
        const q = new URLSearchParams({ userId: target, ...(token ? { token } : {}) });
        es = new EventSource(`${base}/api/events?${q}`);
        for (const [event, fn] of Object.entries(handlers)) es.addEventListener(event, (e) => fn(JSON.parse(e.data)));
        if (onOpen) es.onopen = onOpen;
        if (onError) es.onerror = onError;
      });
      return () => { closed = true; es?.close(); };
    },
  };
}

async function localTransport() {
  const { createEngine } = await import('./core/engine.js');
  const engine = createEngine();
  const clone = (x) => JSON.parse(JSON.stringify(x)); // comme si les données passaient par le réseau
  const call = (method, path, body) => {
    try {
      return clone(engine.handle(method, path, body ? clone(body) : {}).data);
    } catch (err) {
      throw new Error(err.message || 'Erreur');
    }
  };

  // Le tableau de bord ouvert dans un autre onglet reçoit l'état via BroadcastChannel.
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel(DEMO_CHANNEL) : null;
  if (channel) engine.subscribe('dashboard', (event, data) => channel.postMessage({ event, data: clone(data) }));

  return {
    mode: 'demo',
    meta: call('GET', '/api/meta'),
    async api(path, body) { return call(body ? 'POST' : 'GET', path, body); },
    subscribe(target, handlers, { onOpen } = {}) {
      const unsubscribe = engine.subscribe(target, (event, data) => {
        const payload = clone(data);
        // Asynchrone, comme un vrai flux réseau : les réponses d'API arrivent avant les événements.
        setTimeout(() => handlers[event]?.(payload), 0);
      });
      if (onOpen) setTimeout(onOpen, 0);
      return unsubscribe;
    },
  };
}

/** Pour le tableau de bord en mode démo : écoute l'onglet de l'application. */
export function listenDemoDashboard(onSnapshot) {
  if (!('BroadcastChannel' in window)) return () => {};
  const ch = new BroadcastChannel(DEMO_CHANNEL);
  ch.onmessage = (e) => { if (e.data?.event === 'snapshot') onSnapshot(e.data.data); };
  return () => ch.close();
}

export async function createTransport({ getToken = async () => null } = {}) {
  const meta = await detectServer();
  return meta ? remoteTransport(meta, getToken) : localTransport();
}

export { detectServer };
