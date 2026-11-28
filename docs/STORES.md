# Publier Sentinelle sur Google Play et l'App Store

Tout ce qui peut être préparé l'est déjà dans ce dépôt. Ce qui reste demande **ton** compte développeur : personne d'autre ne peut publier à ta place.

| | Google Play | App Store |
|---|---|---|
| Compte | Google Play Console, **25 $ une fois**, vérification d'identité | Apple Developer Program, **99 $ / an** |
| Machine | Aucune : GitHub compile l'appli pour toi | **Un Mac avec Xcode** (ou un service de compilation macOS) |
| Projet natif | `android/` (prêt) | `ios/` (prêt) |
| Délai | Compte personnel récent : test fermé avec **12 testeurs pendant 14 jours** avant la production | Examen par Apple : en général 1 à 3 jours |

Visuels prêts : `store/google-play/` et `store/app-store/` (icône, bandeau, captures).
Politique de confidentialité : `public/confidentialite.html`. **Complète d'abord le nom de l'éditeur et l'adresse de contact**, puis mets-la en ligne (Netlify) : les deux stores exigent son adresse.

---

## 1. Avant tout : le serveur et la connexion

Sans serveur, l'appli publiée fonctionne en **mode découverte** : tout se passe sur le téléphone, avec des voisins simulés. Pour que de vrais téléphones s'alertent entre eux :

1. Héberge le serveur (Render, Railway, Fly.io… : `npm start`). Variables d'environnement :
   - `FIREBASE_PROJECT_ID` : rend la connexion obligatoire et vérifie chaque jeton.
   - `DASHBOARD_KEY` : clé de la vue entreprise (`dashboard.html?key=…`).
   - `CORS_ORIGINS` : adresse du site Netlify, si l'appli web y est hébergée.
2. Dans `public/config.js` : `API_BASE` = adresse du serveur, `FIREBASE_CONFIG` = configuration web Firebase (voir `docs/CONNEXION.md`).
3. Fond de carte : remplace les tuiles OpenStreetMap par une offre avec clé (MapTiler, Stadia, CARTO) **avant le lancement public**. Les serveurs d'OpenStreetMap n'acceptent pas le trafic d'une appli grand public.

## 2. Google Play

### a. Créer la clé de signature (une seule fois, sur ton ordinateur)
```bash
keytool -genkeypair -v -keystore sentinelle-upload.jks -alias sentinelle -keyalg RSA -keysize 2048 -validity 10000
base64 -i sentinelle-upload.jks | pbcopy     # macOS (Linux : base64 -w0 sentinelle-upload.jks)
```
**Garde ce fichier et ses mots de passe en lieu sûr**, hors du dépôt. Google Play App Signing protège la clé finale, mais celle-ci sert à chaque envoi.

### b. Donner la clé à GitHub
Dépôt GitHub → **Settings → Secrets and variables → Actions → New repository secret** :
- `ANDROID_KEYSTORE_BASE64` (le texte copié ci-dessus)
- `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`sentinelle`), `ANDROID_KEY_PASSWORD`
- `GOOGLE_SERVICES_JSON` (facultatif) : contenu de `google-services.json` téléchargé depuis Firebase, pour la vraie connexion

### c. Récupérer l'appli
À chaque envoi de code, l'onglet **Actions → Android** produit :
- `sentinelle-apk-test` : APK à installer directement sur un téléphone Android, pour essayer ;
- `sentinelle-aab-google-play` : le fichier **.aab** signé à téléverser (dès que les secrets sont en place).

### d. Play Console
1. **Créer une application** : nom « Sentinelle », langue français, Application, Gratuite.
2. **Test fermé** : crée une piste, invite au moins 12 testeurs (adresses Gmail), téléverse le .aab, et laisse-les l'utiliser 14 jours. Ensuite tu peux demander l'accès à la production.
3. **Fiche du Store** : textes ci-dessous, visuels du dossier `store/google-play/`.
4. **Contenu de l'appli** : réponses ci-dessous.

## 3. App Store (sur un Mac)

```bash
npm ci
npx cap sync ios
npx cap open ios          # ouvre Xcode
```
Dans Xcode :
1. **Signing & Capabilities** : choisis ton équipe Apple Developer. Ajoute **Sign in with Apple** et, si la connexion téléphone est activée, **Push Notifications**.
2. Pour la vraie connexion : glisse `GoogleService-Info.plist` (Firebase) dans `App/App`.
3. **Product → Archive**, puis **Distribute App → App Store Connect**.
4. Dans App Store Connect : fiche (textes ci-dessous), captures `store/app-store/` (format 6,7 pouces), politique de confidentialité, puis **Soumettre pour examen**.

Règles Apple prises en compte :
- **4.8 Connexion** : dès qu'on propose Google ou Microsoft, il faut aussi « Se connecter avec Apple ». C'est le cas.
- **5.1.1 Autorisations** : les textes qui expliquent l'usage de la localisation et des capteurs de mouvement sont dans `ios/App/App/Info.plist`.
- **1.4.1 Santé** : la fiche indique clairement que l'appli ne remplace pas les secours.
- **4.2 Fonctionnalités minimales** : l'appli utilise la localisation, la vibration et les capteurs de l'appareil ; ce n'est pas une simple page web.

---

## 4. Textes de la fiche (à copier-coller)

**Nom** (30 caractères max) : `Sentinelle : entraide voisins`

**Description courte** (Google, 80 max) :
`Un malaise, une chute ? Vos voisins les plus proches sont prévenus en secondes.`

**Sous-titre** (Apple, 30 max) : `Vos voisins sont là`

**Description complète** :
```
Quand quelqu'un fait un malaise, chute ou a un accident, les secours mettent souvent plus de dix minutes à arriver. Pourtant, il y a presque toujours quelqu'un capable d'aider à quelques rues.

Sentinelle le prévient en quelques secondes.

DEMANDER DE L'AIDE
• Un bouton : vos voisins les plus proches et les plus qualifiés sont prévenus.
• Vous voyez qui arrive, sa formation et dans combien de temps.
• Vos proches sont prévenus aussi.
• Détection de chute et de choc : si vous ne répondez pas, l'alerte part toute seule.
• Le 112 reste toujours à portée de doigt.

AIDER UN VOISIN
• Vous choisissez si vous voulez être prévenu, et jusqu'à quelle distance (de 300 m à 5 km).
• Une alerte arrive : vous voyez où, et ce qui se passe. Vous acceptez ou non, sans aucune obligation.
• Si vous acceptez, vous recevez l'itinéraire et la fiche santé de la personne (groupe sanguin, allergies) pour aider au mieux.

LES BONNES PERSONNES
Sentinelle ne prévient pas simplement les plus proches : un médecin à 600 m passera avant un passant à 200 m pour un malaise. Les alertes partent par cercles, et s'arrêtent dès que assez de voisins arrivent.

VOS DONNÉES
• Aucune publicité. Aucune donnée vendue.
• Votre position n'est utilisée que lorsque l'appli est ouverte.
• Votre fiche santé n'est montrée qu'au voisin qui vient vous aider.

IMPORTANT : Sentinelle ne remplace pas les secours. En cas d'urgence, appelez le 112.
```

**Mots-clés** (Apple, 100 max) : `secours,urgence,voisins,entraide,premiers secours,malaise,chute,alerte,sauveteur,112`

**Catégorie** : Santé et remise en forme (Google : « Santé et remise en forme » ; Apple : « Santé et forme », secondaire « Style de vie »).

## 5. Questionnaires Google Play (« Contenu de l'appli »)

| Question | Réponse |
|---|---|
| Annonces | **Non, l'appli ne contient pas d'annonces** |
| Accès à l'appli | Toutes les fonctionnalités sont accessibles sans restriction ; le mode découverte permet de tout essayer. Si la connexion est obligatoire, fournis un compte de test. |
| Public cible | 18 ans et plus |
| Classification du contenu | Questionnaire IARC : pas de violence, pas de contenu sensible. Fonctionnalités : partage de position avec d'autres utilisateurs, **oui** ; échanges entre utilisateurs, **non** (pas de messagerie). |
| Appli liée à la santé | Oui : premiers secours entre particuliers. Pas un dispositif médical. |
| Localisation en arrière-plan | **Non** (au premier plan uniquement) |
| Données de localisation (précise) | Collectées, partagées avec d'autres utilisateurs pendant une alerte, nécessaires au fonctionnement, non facultatives |
| Infos personnelles : nom, e-mail, téléphone | Collectées pour le compte, nom partagé avec les autres utilisateurs pendant une alerte |
| Infos de santé | Collectées, **facultatives**, partagées uniquement avec le volontaire qui accepte |
| Chiffrement en transit | Oui (HTTPS) |
| Suppression du compte | Oui, sur demande à l'adresse de contact (indiquée dans la politique de confidentialité) |

Les mêmes informations servent pour les **« étiquettes de confidentialité »** d'App Store Connect.
