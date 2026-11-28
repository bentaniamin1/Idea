// Connexion : Google, Microsoft, Apple et numéro de téléphone.
//
// Trois implémentations derrière la même interface :
//  - « native »   : application Android / iOS (Capacitor) avec le plugin @capacitor-firebase/authentication.
//                   Obligatoire sur mobile : Google refuse la connexion dans une WebView intégrée.
//  - « firebase » : navigateur, SDK web Firebase (fenêtre de connexion, reCAPTCHA invisible pour le SMS).
//  - « demo »     : aucune configuration → connexion simulée, pour essayer l'application.
//
// Interface : { mode, user, signIn(provider), startPhone(number), getIdToken(), signOut() }
// user = { uid, provider, name, email, phone }

import { FIREBASE_CONFIG } from './config.js';

const FIREBASE_SDK = 'https://www.gstatic.com/firebasejs/12.6.0';
const SESSION_KEY = 'sentinelle:session';

export const PROVIDER_LABELS = { google: 'Google', microsoft: 'Microsoft', apple: 'Apple', phone: 'Téléphone' };

const store = {
  get() { try { return JSON.parse(localStorage.getItem(SESSION_KEY)); } catch { return null; } },
  set(v) { try { v ? localStorage.setItem(SESSION_KEY, JSON.stringify(v)) : localStorage.removeItem(SESSION_KEY); } catch { /* indisponible */ } },
};

/** Numéro saisi → format international E.164 (+33612345678). Renvoie null s'il est invalide. */
export function toE164(countryCode, raw) {
  let digits = String(raw ?? '').replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return /^\+\d{8,15}$/.test(digits) ? digits : null;
  if (digits.startsWith('00')) return toE164('', `+${digits.slice(2)}`);
  digits = digits.replace(/^0/, ''); // 06… → 6…
  const full = `${countryCode}${digits}`;
  return /^\+\d{8,15}$/.test(full) ? full : null;
}

function fromFirebaseUser(u, provider) {
  if (!u) return null;
  const pid = provider ?? ({ 'google.com': 'google', 'microsoft.com': 'microsoft', 'apple.com': 'apple', phone: 'phone' }[u.providerData?.[0]?.providerId] ?? 'google');
  return { uid: u.uid, provider: pid, name: u.displayName ?? '', email: u.email ?? '', phone: u.phoneNumber ?? '' };
}

// ---------- Simulée ----------

function demoAuth() {
  let user = store.get();
  const login = (u) => { user = u; store.set(u); return u; };
  const fakeUid = () => `demo-${Math.random().toString(36).slice(2, 10)}`;
  return {
    mode: 'demo',
    get user() { return user; },
    async signIn(provider) {
      await new Promise((r) => setTimeout(r, 450)); // le temps d'une vraie fenêtre de connexion
      return login({ uid: fakeUid(), provider, name: '', email: '', phone: '' });
    },
    async startPhone(phone) {
      await new Promise((r) => setTimeout(r, 450));
      return {
        demoCode: '123456',
        async confirm(code) {
          if (String(code).trim() !== '123456') throw new Error('Code incorrect. En mode découverte, le code est 123456.');
          return login({ uid: fakeUid(), provider: 'phone', name: '', email: '', phone });
        },
      };
    },
    async getIdToken() { return null; },
    async signOut() { user = null; store.set(null); },
  };
}

// ---------- Firebase (navigateur) ----------

async function webFirebaseAuth(config) {
  const { initializeApp } = await import(`${FIREBASE_SDK}/firebase-app.js`);
  const fa = await import(`${FIREBASE_SDK}/firebase-auth.js`);
  const auth = fa.getAuth(initializeApp(config));
  auth.languageCode = 'fr';
  await auth.authStateReady();
  const providers = {
    google: () => new fa.GoogleAuthProvider(),
    microsoft: () => { const p = new fa.OAuthProvider('microsoft.com'); p.setCustomParameters({ prompt: 'select_account' }); return p; },
    apple: () => { const p = new fa.OAuthProvider('apple.com'); p.addScope('name'); p.addScope('email'); return p; },
  };
  let recaptcha = null;
  return {
    mode: 'firebase',
    get user() { return fromFirebaseUser(auth.currentUser); },
    async signIn(provider) {
      const { user } = await fa.signInWithPopup(auth, providers[provider]());
      return fromFirebaseUser(user, provider);
    },
    async startPhone(phone, { recaptchaContainer } = {}) {
      recaptcha ??= new fa.RecaptchaVerifier(auth, recaptchaContainer, { size: 'invisible' });
      const confirmation = await fa.signInWithPhoneNumber(auth, phone, recaptcha);
      return { async confirm(code) { return fromFirebaseUser((await confirmation.confirm(code)).user, 'phone'); } };
    },
    async getIdToken() { return auth.currentUser ? auth.currentUser.getIdToken() : null; },
    async signOut() { await fa.signOut(auth); },
  };
}

// ---------- Firebase (application native Capacitor) ----------

function nativeFirebaseAuth(plugin) {
  let user = null;
  const methods = { google: 'signInWithGoogle', microsoft: 'signInWithMicrosoft', apple: 'signInWithApple' };
  const adopt = (res, provider) => (user = fromFirebaseUser(res?.user, provider));
  return {
    mode: 'native',
    get user() { return user; },
    async init() { adopt(await plugin.getCurrentUser().catch(() => null)); },
    async signIn(provider) { return adopt(await plugin[methods[provider]](), provider); },
    async startPhone(phone) {
      // Le plugin envoie le SMS puis notifie l'identifiant de vérification par un événement.
      const handles = [];
      const verificationId = await new Promise((resolve, reject) => {
        Promise.all([
          plugin.addListener('phoneCodeSent', (e) => resolve(e.verificationId)),
          plugin.addListener('phoneVerificationFailed', (e) => reject(Object.assign(new Error(e.message), { code: e.code }))),
        ]).then((h) => { handles.push(...h); return plugin.signInWithPhoneNumber({ phoneNumber: phone }); }).catch(reject);
      }).finally(() => handles.forEach((h) => h.remove?.()));
      return {
        async confirm(code) { return adopt(await plugin.confirmVerificationCode({ verificationId, verificationCode: code }), 'phone'); },
      };
    },
    async getIdToken() { return user ? (await plugin.getIdToken()).token : null; },
    async signOut() { await plugin.signOut(); user = null; },
  };
}

export async function createAuth() {
  // Sur téléphone, le plugin natif n'est utilisable qu'une fois Firebase configuré (google-services.json /
  // GoogleService-Info.plist) : sans configuration, on reste en connexion simulée plutôt que de planter.
  const native = FIREBASE_CONFIG && window.Capacitor?.isNativePlatform?.() && window.Capacitor.Plugins?.FirebaseAuthentication;
  if (native) {
    const auth = nativeFirebaseAuth(native);
    await auth.init();
    return auth;
  }
  if (FIREBASE_CONFIG) {
    try { return await webFirebaseAuth(FIREBASE_CONFIG); } catch (err) { console.error('Firebase indisponible, connexion simulée', err); }
  }
  return demoAuth();
}

/** Messages d'erreur Firebase compréhensibles. */
export function authErrorMessage(err) {
  const code = err?.code ?? '';
  return {
    'auth/popup-closed-by-user': 'Connexion annulée.',
    'auth/cancelled-popup-request': 'Connexion annulée.',
    'auth/popup-blocked': 'Le navigateur a bloqué la fenêtre de connexion. Autorisez les fenêtres pour ce site.',
    'auth/invalid-phone-number': 'Ce numéro n’est pas valide. Vérifiez l’indicatif et le numéro.',
    'auth/invalid-verification-code': 'Code incorrect. Vérifiez le SMS reçu.',
    'auth/code-expired': 'Ce code a expiré. Demandez-en un nouveau.',
    'auth/too-many-requests': 'Trop de tentatives. Réessayez dans quelques minutes.',
    'auth/account-exists-with-different-credential': 'Un compte existe déjà avec cette adresse, via un autre service. Utilisez celui-là.',
    'auth/network-request-failed': 'Pas de connexion internet.',
  }[code] ?? err?.message ?? 'La connexion a échoué.';
}
