# Sentinelle — Business plan

> **En une phrase :** Sentinelle alerte en quelques secondes les personnes **les plus proches et les plus qualifiées** quand quelqu'un a un accident, en attendant les secours.
> **Le business :** l'application est **gratuite pour les citoyens**. Ce sont les **entreprises, les assureurs et les collectivités** qui paient, parce qu'elle répond à des obligations et des coûts qu'ils ont déjà.

Les chiffres de marché ci-dessous sont des **ordres de grandeur à vérifier** avant toute levée de fonds. Les prix et les projections sont des **hypothèses de travail**.

---

## 1. Le problème

- En cas d'arrêt cardiaque, chaque minute sans massage cardiaque fait baisser les chances de survie d'environ 10 %. En ville, les secours mettent souvent plus de 10 minutes à arriver.
- En France, on compte environ **40 000 morts subites** par an et environ **3 200 morts sur les routes**. Dans beaucoup de cas, **quelqu'un capable d'aider se trouvait à moins de 500 m** sans le savoir.
- Les victimes seules (motard tombé de nuit, travailleur isolé, personne âgée qui chute) **ne peuvent pas appeler**.

## 2. Ton idée, améliorée

Ton idée de départ : *« alerter les gens les plus proches en cas d'accident »*. Elle est bonne, mais en l'état elle bute sur trois problèmes : les gens alertés ne sont pas forcément compétents, il n'y a personne à proximité au lancement, et l'idée peut être copiée. Voici ce qui la rend solide :

| # | Amélioration | Pourquoi c'est important |
|---|---|---|
| 1 | **Matching intelligent** : distance × compétence × fiabilité. Un médecin à 600 m passe devant un passant à 200 m pour un malaise. | On envoie la bonne personne, pas juste la plus proche. |
| 2 | **Alerte par vagues** : 5 personnes à 500 m, puis 10 à 1,5 km, puis 20 à 5 km, et on s'arrête dès qu'il y a assez d'intervenants. | Pas de spam, pas de foule sur place. |
| 2 bis | **Chacun choisit s'il veut être alerté, et jusqu'à quelle distance** (300 m à 5 km). Ceux qui se rendent disponibles pendant une alerte sont prévenus tout de suite. | Volontariat respecté, donc moins de désinscriptions ; on n'alerte que des gens prêts à se déplacer. |
| 3 | **Détection automatique de choc** (accéléromètre) avec 15 s pour annuler. | Fonctionne même si la victime est inconsciente. **C'est l'argument commercial clé pour les motards, les assureurs et les travailleurs isolés.** |
| 4 | **Fiche médicale** (groupe sanguin, allergies, traitements), dévoilée **uniquement** au volontaire qui accepte. | Utile aux secours, et respecte la vie privée. |
| 5 | **Proches prévenus automatiquement** par SMS. | Rassure les familles, et c'est la principale raison d'installer l'appli. |
| 6 | **Score de fiabilité** (arrivé / abandonné / fausse alerte). | Limite les abus sans punir ceux qui ne peuvent pas venir. |
| 7 | **Le 112 reste toujours au premier plan.** Sentinelle complète les secours, elle ne les remplace pas. | Point juridique et éthique non négociable. |
| 8 | **Tableau de bord Pro** pour superviser une équipe, un site ou un événement. | **C'est ce qu'on vend.** |

### Prochaines améliorations (feuille de route)
- Carte des **défibrillateurs** les plus proches (base nationale Géo'DAE), et choix automatique d'un volontaire qui passe chercher le défibrillateur pendant qu'un autre fait le massage.
- **Connexion aux centres d'appels** (SAMU, SDIS) : transmettre position et fiche médicale à l'opérateur.
- Bouton SOS physique Bluetooth / montre connectée.
- Mode « **marche seule** » : minuteur de trajet qui alerte si l'utilisateur n'est pas arrivé.
- Vérification des diplômes de secourisme (PSC1, PSE, professionnels de santé).

## 3. Concurrence : qui existe déjà, et comment se différencier

| Acteur | Ce qu'il fait | Notre différence |
|---|---|---|
| SAUV Life (France) | Volontaires déclenchés **par le SAMU** pour les arrêts cardiaques | Nous couvrons **tous les accidents**, avec **déclenchement direct et automatique** (choc), et un **modèle B2B** |
| Staying Alive (France) | Carte des défibrillateurs, réseau de « Bons Samaritains » | Pas de détection de choc ni d'offre entreprise |
| GoodSAM (Royaume-Uni), PulsePoint (États-Unis) | Volontaires alertés par les services d'urgence | Peu présents en France, pas centrés sur la route ni le travail isolé |
| Boîtiers DATI / PTI | Alarme pour travailleur isolé, reliée à un centre de télésurveillance | Matériel cher, pas de secours de proximité : **nous, c'est une appli sur un téléphone qu'ils ont déjà, plus des collègues proches** |

**À retenir :** le marché « citoyen sauveteur » gratuit est déjà occupé. **Ne vends pas aux citoyens.** Sers-toi d'eux pour construire le réseau, et **vends à ceux qui ont un problème d'argent ou une obligation légale.**

## 4. Le modèle économique

### Gratuit pour toujours (citoyens)
SOS, alerte des volontaires proches, devenir volontaire. **C'est le réseau, donc c'est l'actif de l'entreprise.** On ne le fait jamais payer.

### 1. Sentinelle Pro — travailleurs isolés (moteur principal)
- **Clients :** BTP, sécurité privée, aide à domicile, agents techniques, énergie, logistique, agriculture.
- **Pourquoi ils paient :** l'employeur a une **obligation de sécurité** envers ses salariés (Code du travail, art. L4121-1). Les boîtiers DATI coûtent cher et ne mobilisent personne à proximité.
- **Offre :** détection de chute ou d'immobilité, SOS, collègues proches alertés en premier, tableau de bord, journal pour les audits.
- **Prix (hypothèse) :** **9 € / utilisateur / mois**, minimum 10 utilisateurs.

### 2. Assureurs et mutuelles (B2B2C)
- **Clients :** assureurs moto, assureurs auto, mutuelles seniors.
- **Pourquoi ils paient :** une prise en charge plus rapide fait baisser la gravité des sinistres, et c'est un argument de fidélisation.
- **Offre :** détection de choc en marque blanche ou co-brandée, données agrégées **anonymes**.
- **Prix (hypothèse) :** **1 à 2 € / assuré actif / mois**, ou licence annuelle.

### 3. Collectivités, campus et événements
- **Clients :** mairies, universités, festivals, stades, courses à pied.
- **Offre :** activation des secouristes bénévoles sur un périmètre, tableau de bord temps réel.
- **Prix (hypothèse) :** **5 000 à 30 000 € / an** selon la taille, ou au forfait par événement.

### 4. Premium particuliers (petit complément)
Proches suivis en temps réel pendant un trajet, détection de choc pour vélo et moto, plusieurs profils familiaux. **3,99 € / mois.** Ce n'est pas le cœur du modèle.

### Ce qu'on ne fera jamais
- **Afficher de la publicité.** Une appli qu'on ouvre pendant une urgence ne doit montrer que l'urgence. C'est aussi un argument de confiance et un « Non » dans la fiche Play Store et App Store.
- **Vendre les données de localisation.** La confiance, c'est le produit. Ça doit être écrit dans les CGU et dit dans le pitch.

## 5. Le vrai défi : avoir du monde à proximité (densité)

Une appli d'alerte de proximité est inutile tant qu'il n'y a personne autour. Il faut donc **lancer de manière concentrée** :

1. **Une seule ville d'abord** (exemple : Lyon, Lille ou Toulouse), quartier par quartier.
2. **Recruter les volontaires là où ils sont déjà :** Croix-Rouge, Protection civile, écoles de secourisme (chaque session PSC1 = 10 volontaires formés), étudiants en santé, pompiers volontaires.
3. **Le B2B apporte la densité :** un client avec 200 agents sur une zone, ce sont 200 volontaires actifs, et payants.
4. **Événements :** un festival de 30 000 personnes avec 50 secouristes, c'est une vitrine.

**Indicateur qui compte :** *pourcentage d'alertes avec au moins un volontaire sur place en moins de 5 minutes.* Objectif : plus de 60 % dans la ville de lancement avant d'en ouvrir une deuxième.

## 6. Juridique et confiance (à traiter dès le départ)

- **Statut de citoyen sauveteur** (loi du 3 juillet 2020) : protège juridiquement la personne qui porte secours. C'est un argument pour rassurer les volontaires.
- **Données de santé** (fiche médicale) : ce sont des données sensibles au sens du RGPD (art. 9). Il faut un consentement explicite et un **hébergeur certifié HDS**.
- **Localisation** : position partagée uniquement quand on est disponible ou en alerte, durée de conservation courte, analyse d'impact (AIPD).
- **Responsabilité** : CGU claires (« ne remplace pas le 112 »), assurance responsabilité civile professionnelle, validation par un avocat spécialisé en santé numérique.
- **Sécurité des volontaires** : pas d'alerte « agression » envoyée à des personnes seules ou non formées. Les consignes passent toujours avant l'héroïsme.

## 7. Feuille de route

| Phase | Durée | Objectif | Livrables |
|---|---|---|---|
| **0. Prototype** | fait | Démontrer le concept | Ce dépôt : matching, vagues, détection de choc, tableau de bord |
| **1. Pilote** | 3–4 mois | 1 client B2B pilote + 1 ville | Applis iOS/Android natives (notifications fiables en arrière-plan), hébergement HDS, base de données, vérification des diplômes |
| **2. Preuve** | 6 mois | 5 à 10 clients Pro, 2 000 volontaires dans une ville | Partenariat avec une association de secourisme, premier assureur en test |
| **3. Croissance** | 12 mois + | 3 villes, 1 assureur partenaire | Connexion SAMU/SDIS, défibrillateurs, montre connectée |

## 8. Projections (hypothèses, à challenger)

| | Année 1 | Année 2 | Année 3 |
|---|---|---|---|
| Utilisateurs Pro payants | 300 | 2 500 | 10 000 |
| Revenu Pro (9 €/mois) | ~32 k€ | ~270 k€ | ~1,08 M€ |
| Assureurs / collectivités | 1 pilote | ~80 k€ | ~400 k€ |
| **Revenu total** | **~35 k€** | **~350 k€** | **~1,5 M€** |
| Équipe | 2–3 | 6 | 12 |

Coûts principaux : développement mobile, hébergement HDS, SMS, commerciaux B2B et assurance.

## 9. Financement

**Choix retenu : des investisseurs, et aucune publicité.** Les revenus viennent ensuite des offres Pro (entreprises, assureurs, collectivités), jamais des données ni de la pub. Pour convaincre des investisseurs, le plus fort reste un pilote payant (voir plus bas) et l'indicateur de densité de la section 5.

Aides et réseaux qui complètent une levée au démarrage :

- **Bpifrance** (Bourse French Tech, prêt d'honneur), **Réseau Entreprendre**, **Initiative France**.
- Concours d'innovation en santé et sécurité routière, fondations d'assureurs.
- Incubateurs santé ou « civic tech » régionaux.
- Pilote payant avec un premier client B2B : **c'est la meilleure preuve pour un investisseur.**

## 10. Pistes étudiées et écartées : les personnes disparues

Idée examinée : la même appli pour les personnes disparues, avec photo, dernière position vue, appel direct de la famille, voire la recherche de criminels pour aider la police ou Interpol.

**Décision : pas comme produit principal, et jamais de recherche de suspects ouverte au public.** Les raisons :
- **Détournement** : une personne qui fuit des violences est souvent déclarée « disparue » par son agresseur. Publier sa photo et sa position, c'est l'aider à la retrouver.
- **Erreurs** : une ressemblance sur une photo suffit à accuser un innocent publiquement. Pousser des civils vers un suspect dangereux les met en danger.
- **Pas de partenaire possible** : police, Interpol et services d'enquête ont leurs propres canaux de signalement et ne s'associent pas à une diffusion publique de positions de suspects.
- **Pas de modèle économique sain** : on ne fait pas payer des familles en détresse.

**Version future acceptable**, en module « Recherche » :
- relayer aux personnes proches les **avis officiels** déjà publics (avis jaunes d'Interpol pour les personnes disparues, Alerte Enlèvement) ;
- un bouton « **Je crois l'avoir vu** » qui transmet photo et position **aux enquêteurs et à la famille, par numéro masqué**, jamais en public ;
- uniquement avec une association ou une autorité partenaire qui valide chaque cas.

## 11. Le pitch en 30 secondes

> « Quand quelqu'un fait un arrêt cardiaque ou un accident, les secours mettent plus de 10 minutes à arriver. Pourtant, il y a presque toujours quelqu'un capable d'aider à moins de 500 mètres. **Sentinelle** le trouve et l'alerte en quelques secondes : le plus proche, mais surtout le plus compétent. Si la victime ne peut pas appeler, le téléphone détecte le choc tout seul. C'est gratuit pour les citoyens. Les entreprises nous paient pour protéger leurs travailleurs isolés, parce que c'est leur obligation légale et qu'on coûte moins cher qu'un boîtier. »

## 12. Prochaines actions concrètes (cette semaine)

1. **Parler à 10 responsables sécurité (QHSE)** d'entreprises du BTP ou de l'aide à domicile : que paient-ils aujourd'hui pour leurs travailleurs isolés ? Qu'est-ce qui ne leur convient pas ?
2. **Contacter une antenne locale** de la Croix-Rouge ou de la Protection civile pour un partenariat de volontaires.
3. **Montrer ce prototype** (deux téléphones, un tableau de bord) : c'est beaucoup plus convaincant qu'une présentation.
4. **Choisir le nom définitif** et vérifier marque (INPI) et nom de domaine.
