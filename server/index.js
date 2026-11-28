// Serveur Sentinelle : expose le moteur (public/core/engine.js) en HTTP + Server-Sent Events.
// Aucune dépendance. Le même moteur tourne aussi directement dans le navigateur (mode démo Netlify).

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEngine } from '../public/core/engine.js';

const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = Number(process.env.PORT) || 3000;

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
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
  const unsubscribe = engine.subscribe(target, (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.write(': connecté\n\n');
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => { clearInterval(ping); unsubscribe(); });
}

export function createServer() {
  const engine = createEngine();
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/api/events') {
        return openStream(engine, req, res, url.searchParams.get('userId'));
      }
      if (url.pathname.startsWith('/api/')) {
        const body = req.method === 'POST' ? await readBody(req) : {};
        const { status, data } = engine.handle(req.method, url.pathname, body);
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
  createServer().listen(PORT, () => console.log(`Sentinelle démarré sur http://localhost:${PORT}`));
}
