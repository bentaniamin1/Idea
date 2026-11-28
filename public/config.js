// Configuration publique de l'application.
//
// CONNEXION (Google, Microsoft, Apple, numéro de téléphone) via Firebase Authentication.
// Tant que FIREBASE_CONFIG vaut null, l'application utilise une connexion simulée (mode découverte).
// Pour activer la vraie connexion : console.firebase.google.com → votre projet → Paramètres du projet
// → « Vos applications » → Web, puis collez l'objet de configuration ci-dessous.
// Ces valeurs ne sont pas secrètes : elles identifient le projet, la sécurité est assurée côté Firebase.
// Guide complet : docs/CONNEXION.md
export const FIREBASE_CONFIG = null;
// Exemple :
// export const FIREBASE_CONFIG = {
//   apiKey: 'AIza…',
//   authDomain: 'sentinelle-xxxx.firebaseapp.com',
//   projectId: 'sentinelle-xxxx',
//   appId: '1:123:web:abc',
// };

/**
 * Adresse du serveur Sentinelle (ex. 'https://sentinelle.onrender.com').
 * Vide = même adresse que la page (serveur Node local, ou mode découverte si aucun serveur ne répond).
 * Dans les applications Android / iOS, mettez ici l'adresse de votre serveur : sans elle, l'appli
 * fonctionne en mode découverte (tout sur le téléphone, avec des voisins simulés).
 */
export const API_BASE = '';

/**
 * Fond de carte (tuiles raster pour Leaflet). Par défaut : CARTO « Voyager » (clair) et « Dark Matter » (sombre),
 * données OpenStreetMap. Gratuit pour démarrer ; pour un usage commercial à grande échelle, prenez une offre
 * auprès de CARTO, MapTiler ou Stadia Maps et remplacez les adresses ci-dessous (avec votre clé si besoin).
 */
export const MAP_TILES = {
  light: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
  dark: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
  subdomains: 'abcd',
  attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · © <a href="https://carto.com/attributions">CARTO</a>',
};

/** Fournisseurs proposés à l'écran de connexion, dans cet ordre. */
export const AUTH_PROVIDERS = ['google', 'apple', 'microsoft', 'phone'];
