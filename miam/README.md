# Miam · le match des restos autour de toi

Un « site de rencontre » pour restaurants : on swipe les restos proches, à droite j'aime, à gauche je passe, en haut coup de cœur (itinéraire direct).

- **Position** : géolocalisation du navigateur (HTTPS obligatoire, sauf en local).
- **Données** : OpenStreetMap via l'API Overpass, gratuite et sans clé. Si le réseau ne répond pas ou si la position est refusée, l'appli passe en mode démo (restos fictifs à Paris).
- **Filtres** : distance (300 m à 5 km), type (restaurant, fast-food, café), 15 cuisines, ouvert maintenant, végétarien, vegan, halal, à emporter, terrasse, accessible.
- **Matchs** : gardés dans le navigateur (localStorage), avec bouton « Y aller » (itinéraire à pied) et appel.
- Clavier : ← je passe, → j'aime, ↑ coup de cœur, Retour arrière pour annuler.

Un seul fichier, aucune dépendance : ouvrir `index.html`, ou le déposer sur Netlify Drop.
