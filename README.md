# Sentinelle

**Alerter en quelques secondes les personnes les plus proches et les plus qualifiées quand quelqu'un a un accident, en attendant les secours.**

- 📄 **Business plan complet :** [docs/BUSINESS_PLAN.md](docs/BUSINESS_PLAN.md) (idée améliorée, modèle économique, concurrence, juridique, feuille de route, pitch)
- 🧪 **Prototype fonctionnel :** application web + serveur temps réel, sans dépendance

## Ce que fait le prototype

| Fonction | Détail |
|---|---|
| **SOS** | Choix du type d'urgence, compte à rebours de 5 s pour éviter les erreurs, bouton 112 toujours visible |
| **Matching intelligent** | Classement par distance × compétence (médecin, infirmier, pompier, secouriste, PSC1, citoyen) × fiabilité |
| **Rayon choisi par chacun** | Chaque volontaire décide s'il veut être alerté, et jusqu'où : 300 m, 500 m, 1 km (par défaut), 2 km ou 5 km. Sa zone s'affiche sur la carte. Il n'est jamais alerté au-delà |
| **Arrivée en cours d'alerte** | Quelqu'un qui se rend disponible, agrandit son rayon ou s'approche pendant une alerte qui manque d'aide est prévenu tout de suite |
| **Escalade par vagues** | 500 m → 1,5 km → 5 km, et arrêt dès qu'il y a assez d'intervenants |
| **Détection de choc** | Accéléromètre au-delà de ~4 g, puis 15 s pour annuler (bouton « Tester » pour la démo) |
| **Vie privée** | Nom et fiche médicale visibles **uniquement** par le volontaire qui accepte |
| **Côté volontaire** | Notification sonore et vibration, « J'y vais », itinéraire, « Je suis sur place » |
| **Côté victime** | Qui arrive, sa compétence, temps d'arrivée estimé, historique |
| **Tableau de bord Pro** | `/dashboard.html` : carte, alertes, délai moyen d'arrivée (l'offre B2B) |
| **Mode démo** | Volontaires simulés qui acceptent et se déplacent sur la carte |

## Tester gratuitement sur Netlify (sans serveur)

Le site fonctionne en **hébergement statique**. Quand il ne trouve pas de serveur, il passe tout seul en **mode démo** : le moteur d'alerte tourne dans le navigateur, avec des volontaires et des urgences simulés.

**Option 1 : glisser-déposer (2 minutes, sans compte GitHub)**
1. Télécharge le dossier `public/` de ce dépôt.
2. Va sur **app.netlify.com/drop** et dépose le dossier `public` dans la page.
3. Netlify te donne une adresse en `https://….netlify.app`. Ouvre-la sur ton téléphone.

**Option 2 : relié à GitHub (mise à jour automatique à chaque modification)**
1. Sur **app.netlify.com** : *Add new site → Import an existing project → GitHub* → dépôt `Idea`.
2. Choisis la branche `claude/fervent-pasteur-p8xqka`. Le fichier `netlify.toml` règle le reste (dossier `public`, pas de build).
3. Clique sur *Deploy*.

**À essayer en mode démo :**
- *Demander de l'aide* : « + 8 volontaires simulés », puis **SOS**. Les volontaires acceptent et se rapprochent sur la carte.
- *Être volontaire* : « Simuler une urgence près de moi ». Tu reçois l'alerte, tu acceptes, tu vois la fiche médicale.
- *Détection de choc* : bouton « Tester », ou case à cocher puis secouer fort le téléphone.
- *Tableau de bord Pro* : s'ouvre dans un autre onglet du même navigateur et se met à jour en direct.

**Limite du mode démo :** tout se passe sur un seul appareil. Pour que de vrais téléphones s'alertent **entre eux**, il faut le serveur Node (voir ci-dessous ; Render ou Railway en gratuit).

## Lancer avec le serveur

Il faut Node.js 20 ou plus récent. Aucune installation n'est nécessaire.
La carte utilise **MapLibre GL JS** avec le fond vectoriel gratuit **OpenFreeMap** (aucune clé API).

```bash
npm start          # http://localhost:3000
npm test           # tests du matching et du parcours complet
```

### Démo en 1 minute
1. Ouvrez `http://localhost:3000` et inscrivez-vous (« Alice »).
2. Cliquez sur **« + 8 volontaires simulés »**, puis sur **SOS**, puis sur **« Envoyer maintenant »**.
3. Regardez les volontaires accepter et se rapprocher sur la carte.
4. Pour jouer le volontaire vous-même : ouvrez un deuxième onglet, inscrivez-vous (« Bob », Secouriste), puis allez dans l'onglet **Volontaire**.
5. Ouvrez **Tableau de bord Pro** pour la vue entreprise.

Pour tester sur téléphone (GPS, vibration, détection de choc), le navigateur exige HTTPS. Le plus simple est un tunnel comme `cloudflared tunnel --url http://localhost:3000`.

## Architecture

```
server/
  index.js      expose le moteur en HTTP + temps réel (Server-Sent Events)
public/
  core/matching.js   matching (distance, ETA, compétence, fiabilité, rayon choisi, vagues), sans I/O
  core/engine.js     toute la logique métier ; tourne sur le serveur OU dans le navigateur (mode démo)
  transport.js       choisit le mode : serveur s'il répond, sinon moteur local
  index.html, app.js, style.css   application (installable comme une appli : PWA)
  map.js                           carte MapLibre GL (fond vectoriel OpenFreeMap, repli OSM raster)
  dashboard.html                   tableau de bord Pro
test/           tests node:test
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
- **Pas d'authentification** : il faut des comptes vérifiés et une vérification des diplômes.
- Les notifications web ne réveillent pas un téléphone verrouillé de façon fiable : il faut des **applis natives** (iOS/Android) avec notifications push et localisation en arrière-plan.
- Les SMS aux proches sont **simulés** (à brancher sur un fournisseur SMS).
- Le seuil de détection de choc est volontairement simple ; il faut le calibrer sur de vraies données (chute, moto, voiture).

⚠️ **Sentinelle ne remplace pas les secours. En cas d'urgence, appelez le 112 (ou le 15, 18, 17, ou le 114 par SMS).**
