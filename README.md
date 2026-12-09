<p align="center">
  <img src="./frontend/public/app-banner.png" alt="Bannière MOMO-MAP" width="100%" />
</p>

# MOMO-MAP

Système de cartographie interactive et de navigation intérieure conçu pour le **Collège Montmorency** (Laval, QC).

## Équipe

- **Tigran Michael Matinyan**
- **Étienne Desaulniers**
- **Alexander Saint-Jean**
- **Redford S. St-Martin**

---

## À propos du projet

**MOMO-MAP** est une application web full-stack qui facilite l'orientation des étudiants, du personnel et des visiteurs à travers le campus et l'intérieur du Collège Montmorency. Elle combine un plan vectoriel multi-niveaux fluide, le calcul de plus courts chemins dans les couloirs, la géolocalisation avec boussole/gyroscope en temps réel et un espace personnel personnalisable (thèmes, avatars et paramètres).

---

## Fonctionnalités

- **Carte interactive multi-niveaux** : Navigation 2D fluide (panoramique, zoom progressif à la molette, au pavé tactile ou au pincement) avec affichage progressif par niveaux de zoom (vue générale du campus, plan détaillé du bâtiment, locaux et portes).
- **Rotation libre sur mobile** : Geste à deux doigts permettant de zoomer et pivoter l'orientation de la carte en simultané, accompagné d'un bouton boussole pour réinitialiser l'orientation.
- **Position en direct, gyroscope et prédiction de mouvement** : Une fois connecté, la position de l'utilisateur et un cône directionnel calibré sur le Nord vrai indiquent où pointe le téléphone. Le système prédit les déplacements entre les mises à jour GPS (dead reckoning) et recale automatiquement le point sur la position réelle en cas d'écart. Le bouton **Ma position** permet un rafraîchissement instantané.
- **Calcul d'itinéraires intérieurs** : Calcul du plus court chemin (Dijkstra) sur le réseau de couloirs entre deux locaux ou depuis la position actuelle, avec sélection directe sur la carte, inversion rapide départ/destination et cadrage automatique de la caméra du point de départ vers la direction à suivre.
- **Recherche de locaux et commodités** : Recherche rapide par numéro de local (avec mise en évidence) et filtres visuels pour les commodités (toilettes, escaliers, services, etc.).
- **Authentification institutionnelle** : Inscription et connexion sécurisées par JWT avec validation de compte (`@cmontmorency.qc.ca`).
- **Boutique, thèmes et avatars** : Boutique intégrée permettant de débloquer et d'appliquer des thèmes de carte/interface ainsi que des avatars personnalisés depuis l'inventaire et les paramètres.
- **Mode Développeur (Admin)** : Panneau de contrôle réservé aux administrateurs permettant d'afficher les couches techniques (couloirs, portes, noms des locaux) et de modifier dynamiquement le nom ou la couleur des vecteurs.
- **Interface adaptative (Desktop & Mobile)** : Mise en page dédiée sur ordinateur (barre latérale flottante) et sur mobile (barre d'outils tactile, tiroir de commodités rétractable et blocage du zoom navigateur).

---

## Technologies

### Frontend
- **React 19** & **React Router 7**
- **Vite 8**
- **Oxlint**

### Backend
- **Node.js** & **Express 5**
- **MongoDB** & **Mongoose 9**
- **JSON Web Tokens (JWT)** & **bcrypt**
- **Helmet**, **CORS**, **Express Rate Limit** & **Express Validator**
- **Multer**, **Sharp** & **Cloudinary** (gestion des avatars)

---

## Structure du projet

```text
MOMO-MAP/
├── backend/                   # API REST Express & base de données MongoDB
│   ├── controllers/           # Logique métier (utilisateurs, thèmes, avatars)
│   ├── handler/               # Gestionnaires d'erreurs globaux
│   ├── middleware/            # Authentification JWT & validation
│   ├── models/                # Modèles Mongoose
│   ├── routes/                # Définition des routes /api/users, /api/themes, /api/avatars
│   ├── scripts/               # Scripts utilitaires (seed-shop.mjs)
│   ├── utils/                 # Connexion DB, Cloudinary, erreurs HTTP
│   ├── app.js                 # Point d'entrée de l'API
│   └── package.json
│
├── frontend/                  # Application React & Vite
│   ├── public/                # Bannière, icônes, favicon et manifeste PWA
│   ├── src/
│   │   ├── assets/map/        # Plans vectoriels SVG et données des locaux
│   │   ├── components/        # Composants UI (MapCanvas, RoutePanel, MobileToolbar, etc.)
│   │   ├── hooks/             # Hooks personnalisés (GPS/gyroscope, media query, zoom lock)
│   │   ├── pages/             # LoginPage, SignUpPage, MapPage, ShopPage, SettingsPage
│   │   ├── services/          # Appels API (auth, boutique, profil)
│   │   ├── utils/             # Routage Dijkstra, calibration GPS/Nord, thèmes, overrides
│   │   ├── App.jsx            # Routeur principal
│   │   └── main.jsx
│   ├── package.json
│   └── vite.config.js
│
├── docs/                      # Documentation et user/dev stories
├── package.json               # Scripts raccourcis à la racine
└── README.md
```

---

## Prérequis

- **Node.js** (version 20 ou supérieure recommandée)
- **npm** (inclus avec Node.js)
- **MongoDB** (instance locale ou cluster MongoDB Atlas)
- *(Optionnel)* Un compte **Cloudinary** pour le téléversement d'avatars personnalisés

---

## Installation et démarrage

### 1. Cloner le dépôt
```bash
git clone https://github.com/etienne420/MOMO-MAP.git
cd MOMO-MAP
```

### 2. Configurer et lancer le Backend
```bash
cd backend
npm install
```

Créer un fichier `.env` dans `backend/` :
```env
PORT=5000
MONGODB_URI=mongodb://localhost:27017/momo-map
JWT_SECRET=votre_cle_secrete_jwt
CLIENT_URL=http://localhost:5173

# Optionnel (téléversement d'avatars via Cloudinary)
CLOUDINARY_CLOUD_NAME=votre_cloud_name
CLOUDINARY_API_KEY=votre_api_key
CLOUDINARY_API_SECRET=votre_api_secret
```

*(Optionnel)* Peupler la boutique (thèmes et avatars par défaut) :
```bash
npm run seed:shop
```

Démarrer l'API :
```bash
npm run dev
```
L'API est accessible par défaut sur `http://localhost:5000`.

### 3. Configurer et lancer le Frontend
Dans un second terminal :
```bash
cd frontend
npm install
```

Créer un fichier `.env` dans `frontend/` :
```env
VITE_API_BASE_URL=http://localhost:5000
```

Démarrer le serveur de développement :
```bash
npm run dev
```
L'application est accessible par défaut sur `http://localhost:5173`.

> **Astuce mobile (GPS & gyroscope)** : Sur iOS et Android, l'accès au GPS et au gyroscope nécessite un contexte sécurisé (**HTTPS**). Pour tester sur un téléphone en local, utilisez un tunnel HTTPS (ex. `cloudflared` ou `ngrok`) pointant vers le serveur Vite.

---

## Scripts

### Racine (`MOMO-MAP/`)
- `npm start` / `npm run dev` : Lance le serveur de développement frontend (`frontend`).
- `npm run build` : Génère le build de production du frontend.
- `npm run lint` : Lance l'analyseur Oxlint sur le frontend.

### Frontend (`frontend/`)
- `npm run dev` : Démarre le serveur de développement Vite.
- `npm run build` : Génère le build de production dans `frontend/dist/`.
- `npm run lint` : Analyse le code source avec Oxlint.
- `npm test` : Exécute la suite de tests unitaires (Vitest + Testing Library).
- `npm run preview` : Prévisualise localement le build de production.

### Backend (`backend/`)
- `npm run dev` : Démarre l'API avec rechargement automatique via Nodemon.
- `npm start` : Démarre l'API en mode production (`node app.js`).
- `npm test` : Exécute la suite de tests unitaires Node (`node --test`).
- `npm run seed:shop` : Initialise les thèmes et avatars de la boutique dans MongoDB.
