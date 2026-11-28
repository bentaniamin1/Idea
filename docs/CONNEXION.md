# Activer la vraie connexion (Google, Apple, Microsoft, téléphone)

Tant que rien n'est configuré, Sentinelle utilise une **connexion simulée** : les boutons fonctionnent, et le code SMS est toujours `123456`. Pour de vrais comptes, tout passe par **Firebase Authentication** (gratuit au départ ; les SMS sont facturés à l'usage au-delà d'un quota).

## 1. Créer le projet Firebase
1. [console.firebase.google.com](https://console.firebase.google.com) → **Ajouter un projet** → « sentinelle ».
2. **Authentication → Commencer → Méthode de connexion**, active :
   - **Google** : rien d'autre à faire.
   - **Téléphone** : ajoute des numéros de test (ex. `+33 6 00 00 00 00` / `123456`) pour essayer sans SMS réel.
   - **Microsoft** : crée une application dans le [portail Azure](https://portal.azure.com) (Inscriptions d'applications), recopie l'ID et le secret dans Firebase, et colle l'URL de redirection fournie par Firebase dans Azure.
   - **Apple** : nécessite le compte Apple Developer (Services ID, clé « Sign in with Apple »). Suis l'assistant Firebase.
3. **Authentication → Paramètres → Domaines autorisés** : ajoute ton domaine Netlify.

## 2. Brancher l'appli web
**Paramètres du projet → Vos applications → Web** : copie l'objet de configuration dans `public/config.js` :
```js
export const FIREBASE_CONFIG = {
  apiKey: 'AIza…', authDomain: 'sentinelle-xxxx.firebaseapp.com', projectId: 'sentinelle-xxxx', appId: '1:…:web:…',
};
```
Ces valeurs ne sont pas secrètes : elles identifient le projet.

## 3. Brancher les applis Android et iOS
- **Android** : ajoute une appli Android (package `app.sentinelle.entraide`), renseigne l'empreinte SHA-1 et SHA-256 de ta clé de signature (`keytool -list -v -keystore sentinelle-upload.jks`), puis celles de Google Play App Signing (Play Console → Intégrité de l'appli). Télécharge `google-services.json` et mets son contenu dans le secret GitHub `GOOGLE_SERVICES_JSON`.
- **iOS** : ajoute une appli iOS (bundle `app.sentinelle.entraide`), télécharge `GoogleService-Info.plist` et place-le dans `ios/App/App` (via Xcode).

Dans les applis natives, la connexion passe par le plugin `@capacitor-firebase/authentication` (déjà installé) : Google refuse la connexion dans une vue web intégrée.

## 4. Rendre la connexion obligatoire côté serveur
Lance le serveur avec `FIREBASE_PROJECT_ID=sentinelle-xxxx`. Le serveur vérifie alors chaque jeton (signature RS256 avec les clés publiques de Google, projet, émetteur, expiration) et refuse :
- toute requête sans connexion ;
- toute action au nom d'un autre utilisateur ;
- les fonctions de simulation.
