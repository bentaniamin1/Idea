# Sentinelle

**Quand ça arrive, vos voisins sont là.** Un malaise, une chute, un accident : les personnes les plus proches et les plus qualifiées sont prévenues en quelques secondes, en attendant les secours.

- 📄 **Business plan :** [docs/BUSINESS_PLAN.md](docs/BUSINESS_PLAN.md) (modèle économique sans publicité, concurrence, juridique, feuille de route, pitch)
- 📱 **Publier sur Google Play et l'App Store :** [docs/STORES.md](docs/STORES.md) (étapes, textes de la fiche, questionnaires) · visuels dans [`store/`](store/)
- 🔐 **Activer la vraie connexion :** [docs/CONNEXION.md](docs/CONNEXION.md) (Google, Apple, Microsoft, téléphone)
- 🧪 **Application** web, Android et iOS, avec serveur temps réel

## Ce que fait le prototype

| Fonction | Détail |
|---|---|
| **Connexion** | Google, Apple, Microsoft ou numéro de téléphone (Firebase). Connexion simulée tant que Firebase n'est pas configuré (code SMS : `123456`) |
| **Prévenir mes voisins** | Choix du type d'urgence, compte à rebours de 5 s pour éviter les erreurs, bouton 112 toujours visible |
| **Matching intelligent** | Classement par distance × compétence (médecin, infirmier, pompier, secouriste, PSC1, citoyen) × fiabilité |
| **Rayon choisi par chacun** | Chaque volontaire décide s'il veut être alerté, et jusqu'où : 300 m, 500 m, 1 km (par défaut), 2 km ou 5 km. Sa zone s'affiche sur la carte. Il n'est jamais alerté au-delà |
| **Arrivée en cours d'alerte** | Quelqu'un qui se rend disponible, agrandit son rayon ou s'approche pendant une alerte qui manque d'aide est prévenu tout de suite |
| **Escalade par vagues** | 500 m → 1,5 km → 5 km, et arrêt dès qu'il y a assez d'intervenants |
| **Détection de choc** | Accéléromètre au-delà de ~4 g, puis 15 s pour annuler (bouton « Tester » pour la démo) |
| **Vie privée** | Nom et fiche médicale visibles **uniquement** par le volontaire qui accepte |
| **Côté volontaire** | Notification sonore et vibration, « J'y vais », itinéraire, « Je suis sur place » |
| **Côté victime** | Qui arrive, sa compétence, temps d'arrivée estimé, historique |
| **Tableau de bord Pro** | `/dashboard.html` : carte, alertes, délai moyen d'arrivée (l'offre B2B) |
| **Mode découverte** | Voisins simulés qui acceptent et se déplacent sur la carte ; fonctionne sans serveur et hors ligne |
| **Carte** | Leaflet embarqué (aucun CDN), tuiles OpenStreetMap adoucies en clair, version nuit en sombre |
| **Design** | Direction « Solidarité » : logo cœur et ondes, corail et bleu canard sur fond sable, thème sombre, accessible au clavier |

## Tester gratuitement sur Netlify (sans serveur)

Le site fonctionne en **hébergement statique**. Quand il ne trouve pas de serveur, il passe tout seul en **mode découverte** : le moteur d'alerte tourne dans le navigateur, avec des volontaires et des urgences simulés.

**Option 1 : glisser-déposer (2 minutes, sans compte GitHub)**
1. Télécharge le dossier `public/` de ce dépôt.
2. Va sur **app.netlify.com/drop** et dépose le dossier `public` dans la page.
3. Netlify te donne une adresse en `https://….netlify.app`. Ouvre-la sur ton téléphone.

**Option 2 : relié à GitHub (mise à jour automatique à chaque modification)**
1. Sur **app.netlify.com** : *Add new site → Import an existing project → GitHub* → dépôt `Idea`.
2. Choisis la branche `claude/fervent-pasteur-p8xqka`. Le fichier `netlify.toml` règle le reste (dossier `public`, pas de build).
3. Clique sur *Deploy*.

**À essayer :**
- *J'ai besoin d'aide* : **Mode découverte → Ajouter 8 voisins**, puis **Prévenir mes voisins**. Les voisins acceptent et se rapprochent sur la carte.
- *Je peux aider* : **Simuler une urgence près de moi**. Tu reçois l'alerte, tu acceptes, tu vois la fiche santé.
- *Détection de chute et de choc* : bouton **Essayer**, ou case à cocher puis secouer fort le téléphone.
- *Vue entreprise* : s'ouvre dans un autre onglet du même navigateur et se met à jour en direct.

**Limite du mode découverte :** tout se passe sur un seul appareil. Pour que de vrais téléphones s'alertent **entre eux**, il faut le serveur Node (voir ci-dessous ; Render ou Railway en gratuit).

## Lancer avec le serveur

Il faut Node.js 20 ou plus récent. Le serveur n'a aucune dépendance.

```bash
npm start          # http://localhost:3000
npm test           # 17 tests unitaires et d'intégration (matching, moteur, API, connexion)
npm run test:e2e   # parcours complet dans un vrai navigateur (Playwright)
```

Variables d'environnement du serveur : `FIREBASE_PROJECT_ID` (connexion obligatoire et vérifiée), `DASHBOARD_KEY` (vue entreprise), `CORS_ORIGINS`, `PORT`.

### Applis Android et iOS
Projets Capacitor dans `android/` et `ios/`. À chaque envoi sur GitHub, **Actions → Android** compile un APK de test (et l'AAB signé pour Google Play une fois les secrets configurés). Pour iOS, il faut un Mac avec Xcode : `npm run ios`. Tout est détaillé dans [docs/STORES.md](docs/STORES.md).

### Démo en 1 minute
1. Ouvrez `http://localhost:3000`, **Continuer avec Google**, puis votre prénom (« Alice »).
2. Ouvrez **Mode découverte → Ajouter 8 voisins**, puis **Prévenir mes voisins → Envoyer tout de suite**.
3. Regardez les voisins accepter et se rapprocher sur la carte.
4. Pour jouer le volontaire vous-même : un deuxième onglet, connexion par téléphone (code `123456`), « Bob », Secouriste, puis l'onglet **Je peux aider**.
5. **Mode découverte → Vue entreprise** pour l'offre Pro.

Pour tester sur téléphone (GPS, vibration, détection de choc), le navigateur exige HTTPS. Le plus simple est un tunnel comme `cloudflared tunnel --url http://localhost:3000`.

## Architecture

```
server/
  index.js           expose le moteur en HTTP + temps réel (Server-Sent Events), CORS
  firebase-auth.js   vérification des jetons de connexion Firebase (RS256, sans dépendance)
public/
  core/matching.js   matching (distance, ETA, compétence, fiabilité, rayon choisi, vagues), sans I/O
  core/engine.js     toute la logique métier ; tourne sur le serveur OU dans le navigateur (mode découverte)
  transport.js       choisit le mode : serveur s'il répond, sinon moteur local
  auth.js, config.js connexion (Firebase web, plugin natif, ou simulée) et réglages
  index.html, app.js, style.css   application (installable : manifeste + service worker)
  map.js, vendor/leaflet/          carte Leaflet embarquée
  dashboard.html                   vue entreprise
  confidentialite.html             politique de confidentialité (exigée par les stores)
android/, ios/   projets natifs Capacitor
store/           icônes, bandeau et captures des fiches Google Play et App Store
test/            tests node:test · e2e/ parcours dans le navigateur
```

### API
| Méthode | Route | Rôle |
|---|---|---|
| `POST` | `/api/users` | Inscription (nom, compétence, fiche médicale, proches) |
| `POST` | `/api/users/:id/location` | Mise à jour de la position |
| `POST` | `/api/users/:id/availability` | Préférences : `available` (oui/non) et `alertRadius` (300, 500, 1000, 2000 ou 5000 m) |
| `GET` | `/api/events?userId=…` | Flux temps réel (SSE) |
| `POST` | `/api/alerts` | Déclencher une alerte |
| `POST` | `/api/alerts/:id/respond` | `accept`, `decline`, `arrived`, `abandon` |
| `POST` | `/api/alerts/:id/close` | `resolved`, `cancelled`, `false_alarm` |
| `GET` | `/api/dashboard` | Données du tableau de bord |
| `POST` | `/api/demo/seed` · `/api/demo/incident` | Démo : volontaires simulés · urgence simulée près d'un point |

## Limites du prototype (à faire avant la production)

- Stockage **en mémoire** : à remplacer par PostgreSQL + PostGIS, avec un hébergeur certifié **HDS** pour les données de santé.
- **Connexion** prête mais à brancher sur ton projet Firebase ; la **vérification des diplômes** de secourisme reste à faire.
- **Notifications push** : à ajouter aux applis natives pour réveiller un téléphone verrouillé (Firebase Cloud Messaging / APNs).
- **Fond de carte** : les tuiles OpenStreetMap conviennent pour tester ; prendre une offre avec clé avant le lancement public (voir `public/config.js`).
- Les SMS aux proches sont **simulés** (à brancher sur un fournisseur SMS).
- Le seuil de détection de choc est volontairement simple ; il faut le calibrer sur de vraies données (chute, moto, voiture).

⚠️ **Sentinelle ne remplace pas les secours. En cas d'urgence, appelez le 112 (ou le 15, 18, 17, ou le 114 par SMS).**
