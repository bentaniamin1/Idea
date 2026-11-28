// Serveur Sentinelle : expose le moteur (public/core/engine.js) en HTTP + Server-Sent Events.
// Aucune dépendance. Le même moteur tourne aussi directement dans le navigateur (mode démo Netlify).

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEngine } from '../public/core/engine.js';
import { createFirebaseVerifier } from './firebase-auth.js';

const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = Number(process.env.PORT) || 3000;

// Origines autorisées à appeler l'API depuis une autre adresse : les applications Android / iOS (Capacitor)
// et, si besoin, un site statique (ex. Netlify) listé dans CORS_ORIGINS (séparées par des virgules).
const CORS_ORIGINS = new Set(['capacitor://localhost', 'https://localhost', 'http://localhost',
  ...(process.env.CORS_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean)]);

const MIME = { '.png': 'image/png', '.txt': 'text/plain; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 1e5) throw Object.assign(new Error('Requête trop volumineuse'), { status: 413 });
  }
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw Object.assign(new Error('JSON invalide'), { status: 400 }); }
}

async function serveStatic(res, pathname) {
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

/** Flux temps réel : chaque événement du moteur devient un message SSE. */
function openStream(engine, req, res, target) {
  if (!target) throw Object.assign(new Error('Destinataire manquant'), { status: 400 });
  const unsubscribe = engine.subscribe(target, (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.write(': connecté\n\n');
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => { clearInterval(ping); unsubscribe(); });
}

/**
 * Options :
 *  - verifyToken(token) → { uid, provider } : rend la connexion obligatoire (jeton Firebase vérifié).
 *    Par défaut, activé si la variable d'environnement FIREBASE_PROJECT_ID est définie.
 *  - dashboardKey : clé exigée pour la vue entreprise quand la connexion est obligatoire (DASHBOARD_KEY).
 */
export function createServer({
  verifyToken = process.env.FIREBASE_PROJECT_ID ? createFirebaseVerifier({ projectId: process.env.FIREBASE_PROJECT_ID }) : null,
  dashboardKey = process.env.DASHBOARD_KEY ?? null,
} = {}) {
  const engine = createEngine();
  const enforce = typeof verifyToken === 'function';

  /** Contexte d'authentification de la requête (vide si la connexion n'est pas obligatoire). */
  async function authContext(token) {
    if (!enforce) return {};
    if (!token) return { enforce, uid: null };
    const who = await verifyToken(token);
    return { enforce, uid: who.uid, provider: who.provider };
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const origin = req.headers.origin;
      if (origin && CORS_ORIGINS.has(origin) && url.pathname.startsWith('/api/')) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
      }
      if (req.method === 'GET' && url.pathname === '/api/events') {
        const target = url.searchParams.get('userId');
        if (enforce) {
          if (target === 'dashboard') {
            if (!dashboardKey || url.searchParams.get('key') !== dashboardKey) return json(res, 403, { error: 'Clé de la vue entreprise requise' });
          } else {
            const ctx = await authContext(url.searchParams.get('token'));
            if (!ctx.uid || engine.ownerOf(target) !== ctx.uid) return json(res, 403, { error: 'Flux réservé à son propriétaire' });
          }
        }
        return openStream(engine, req, res, target);
      }
      if (url.pathname.startsWith('/api/')) {
        if (enforce && url.pathname === '/api/dashboard' && (!dashboardKey || url.searchParams.get('key') !== dashboardKey)) {
          return json(res, 403, { error: 'Clé de la vue entreprise requise' });
        }
        const body = req.method === 'POST' ? await readBody(req) : {};
        const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
        const ctx = await authContext(bearer);
        const { status, data } = engine.handle(req.method, url.pathname, body, ctx);
        return json(res, status, data);
      }
      if (req.method === 'GET') return serveStatic(res, url.pathname);
      json(res, 405, { error: 'Méthode non autorisée' });
    } catch (err) {
      if (!res.headersSent) json(res, err.status ?? 500, { error: err.status ? err.message : 'Erreur serveur' });
      if (!err.status) console.error(err);
    }
  });
  server.on('close', () => engine.dispose());
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createServer().listen(PORT, () => {
    console.log(`Sentinelle démarré sur http://localhost:${PORT}`);
    console.log(process.env.FIREBASE_PROJECT_ID
      ? `Connexion obligatoire (projet Firebase ${process.env.FIREBASE_PROJECT_ID}).`
      : 'Connexion non vérifiée (définissez FIREBASE_PROJECT_ID pour l’exiger).');
  });
}
