// Vérification des jetons d'identité Firebase (ID tokens), sans dépendance.
// Règles officielles : https://firebase.google.com/docs/auth/admin/verify-id-tokens
//  - en-tête : alg = RS256, kid = une des clés publiques de Google
//  - aud = identifiant du projet, iss = https://securetoken.google.com/<projet>
//  - exp dans le futur, iat et auth_time dans le passé, sub non vide
// Le jeton est accepté quel que soit le fournisseur (Google, Microsoft, Apple, téléphone).

import { createVerify, X509Certificate } from 'node:crypto';

const GOOGLE_CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const CLOCK_SKEW_S = 60;

export class AuthError extends Error {
  constructor(message) { super(message); this.status = 401; }
}

const b64urlJson = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

/** Récupère les certificats publics de Google, mis en cache selon l'en-tête Cache-Control. */
export function googleKeyFetcher(fetchImpl = fetch) {
  let cache = { keys: null, expires: 0 };
  return async () => {
    if (cache.keys && Date.now() < cache.expires) return cache.keys;
    const res = await fetchImpl(GOOGLE_CERTS_URL);
    if (!res.ok) throw new AuthError('Impossible de vérifier la connexion pour le moment');
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1] ?? 3600);
    cache = { keys: await res.json(), expires: Date.now() + maxAge * 1000 };
    return cache.keys;
  };
}

/**
 * @param {{ projectId: string, fetchKeys?: () => Promise<Record<string, string>>, now?: () => number }} options
 *   fetchKeys renvoie { kid: certificat X.509 PEM ou clé publique PEM }.
 */
export function createFirebaseVerifier({ projectId, fetchKeys = googleKeyFetcher(), now = () => Date.now() }) {
  if (!projectId) throw new Error('projectId requis');
  const issuer = `https://securetoken.google.com/${projectId}`;

  return async function verify(token) {
    if (typeof token !== 'string' || token.split('.').length !== 3) throw new AuthError('Connexion requise');
    const [h, p, sig] = token.split('.');
    let header; let payload;
    try { header = b64urlJson(h); payload = b64urlJson(p); } catch { throw new AuthError('Jeton illisible'); }
    if (header.alg !== 'RS256') throw new AuthError('Algorithme de jeton refusé');

    const keys = await fetchKeys();
    const pem = keys[header.kid];
    if (!pem) throw new AuthError('Clé de signature inconnue');
    const publicKey = pem.includes('CERTIFICATE') ? new X509Certificate(pem).publicKey : pem;
    const valid = createVerify('RSA-SHA256').update(`${h}.${p}`).verify(publicKey, Buffer.from(sig, 'base64url'));
    if (!valid) throw new AuthError('Signature du jeton invalide');

    const t = Math.floor(now() / 1000);
    if (payload.aud !== projectId) throw new AuthError('Jeton destiné à un autre projet');
    if (payload.iss !== issuer) throw new AuthError('Émetteur du jeton invalide');
    if (typeof payload.exp !== 'number' || payload.exp + CLOCK_SKEW_S < t) throw new AuthError('Session expirée, reconnectez-vous');
    if (typeof payload.iat !== 'number' || payload.iat - CLOCK_SKEW_S > t) throw new AuthError('Jeton émis dans le futur');
    if (payload.auth_time != null && payload.auth_time - CLOCK_SKEW_S > t) throw new AuthError('Jeton émis dans le futur');
    if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) throw new AuthError('Utilisateur du jeton invalide');

    const signInProvider = payload.firebase?.sign_in_provider ?? '';
    const provider = { 'google.com': 'google', 'microsoft.com': 'microsoft', 'apple.com': 'apple', phone: 'phone' }[signInProvider] ?? signInProvider;
    return { uid: payload.sub, provider, name: payload.name ?? '', email: payload.email ?? '', phone: payload.phone_number ?? '' };
  };
}
