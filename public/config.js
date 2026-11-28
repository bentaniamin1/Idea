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
 * Fond de carte (tuiles raster pour Leaflet).
 * Par défaut : tuiles OpenStreetMap officielles, gratuites et sans clé. Elles sont adoucies en clair et
 * passées en version nuit en sombre par un filtre (voir .map-tiles dans style.css).
 * Leur politique d'usage interdit un trafic important : avant le lancement public, prenez une offre
 * MapTiler, Stadia Maps ou CARTO (toutes demandent une clé) et remplacez `light` / `dark` ci-dessous.
 * Exemple MapTiler : 'https://api.maptiler.com/maps/streets-v2/{z}/{x}/{y}.png?key=VOTRE_CLE'
 * Mettre `filter: false` pour un fournisseur qui a déjà ses propres styles clair et sombre.
 */
export const MAP_TILES = {
  light: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  dark: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  subdomains: '',
  maxZoom: 19,
  filter: true,
  attribution: '© <a href="https://www.openstreetmap.org/copyright">contributeurs OpenStreetMap</a>',
};

/** Fournisseurs proposés à l'écran de connexion, dans cet ordre. */
export const AUTH_PROVIDERS = ['google', 'apple', 'microsoft', 'phone'];
