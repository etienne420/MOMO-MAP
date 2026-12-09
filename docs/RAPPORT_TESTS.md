# Rapport de Test — MOMO-MAP (v1.0)

* **Date :** 09/12/2026
* **Auteur :** [Redford S. St-Martin, Alexander Saint-Jean, Michael Matinyan, Étienne Desalniers]
* **Environnement :** Linux, Node.js v24.15.0, npm 11.12.1, Vitest 5.1.2, jsdom 31, React 19.2.8, Express 5.2.1 — branche `main`, commit `9919124`
* **Statut global :** 🟠 GO avec réserves

## 1. Synthèse exécutive

La campagne a couvert l’ensemble des suites de tests automatisés actuellement présentes dans le dépôt : 30 tests répartis dans 6 fichiers (9 tests backend, 21 tests frontend). Tous les tests passent, sans échec ni test bloqué, et le build de production ainsi que l’analyse statique se terminent correctement. La qualité constatée est bonne sur les périmètres couverts (authentification, autorisation, validation, itinéraires et formulaires), mais la couverture reste partielle : plusieurs pages, composants cartographiques, hooks et contrôleurs ne disposent d’aucun test automatisé, et il n’existe ni test E2E ni test d’intégration avec une vraie base MongoDB. La recommandation est donc **GO avec réserves**, sous réserve d’élargir la couverture avant une mise en production.

## 2. Métriques d’exécution

| Statut | Nombre de tests | Pourcentage |
| :--- | :---: | :---: |
| **Réussis (Passed)** | 30 | 100 % |
| **Échoués (Failed)** | 0 | 0 % |
| **Bloqués (Blocked)** | 0 | 0 % |
| **Total exécuté** | **30** | **100 %** |

### Détail par sous-projet

| Sous-projet | Fichiers de test | Tests | Réussis | Échoués | Durée |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Backend** (`node --test`) | 4 | 9 | 9 | 0 | ~1,40 s |
| **Frontend** (`vitest run`) | 2 | 21 | 21 | 0 | ~0,73 s |
| **Total** | **6** | **30** | **30** | **0** | — |

### Contrôles complémentaires

| Contrôle | Commande | Résultat |
| :--- | :--- | :--- |
| Analyse statique | `npm run lint` (frontend) | ✅ 0 erreur, 7 avertissements |
| Build de production | `npm run build` (frontend) | ✅ Build réussi (JS : 793,52 kB / 220,37 kB gzip ; avertissement de taille de chunk) |
| Audit des dépendances | `npm audit --omit=dev` (backend + frontend) | ✅ 0 vulnérabilité signalée |

## 3. Anomalies majeures ouvertes

Aucune anomalie bloquante ni aucun test en échec n’a été détecté. Les constats ci-dessous sont des observations non bloquantes issues de la campagne.

| ID | Description | Sévérité | Statut / Action |
| :--- | :--- | :--- | :--- |
| OBS-01 | Absence de tests sur des zones critiques : `MapCanvas`, pages `ShopPage` / `SettingsPage`, hooks GPS/gyroscope, contrôleurs `themes` / `avatars`, gestionnaire d’erreurs global. | Majeure | Ouverte — ajouter des tests unitaires et d’intégration |
| OBS-02 | Aucun test de bout en bout (E2E) ni test d’intégration avec une base MongoDB réelle ; les tests backend utilisent des modèles simulés. | Majeure | Ouverte — prévoir une suite E2E et une base de test dédiée |
| OBS-03 | 7 avertissements Oxlint : `set-state-in-effect` (`useUserLocationAndGyro.js`, `MapPage.jsx`) et accès aux refs pendant le rendu (`MapCanvas.jsx`). | Mineure | Ouverte — corriger lors d’un prochain passage technique |
| OBS-04 | Le bundle JavaScript principal dépasse le seuil de 500 kB (793,52 kB minifié, 220,37 kB gzip). | Mineure | Ouverte — envisager du code splitting / import dynamique |
| OBS-05 | Aucun outil de mesure de couverture n’est configuré dans les scripts `npm test`. | Mineure | Ouverte — intégrer un rapport de couverture (Vitest coverage) |

## 4. Risques résiduels

* **Risque :** Les parcours utilisateur complets (connexion → carte → itinéraire → boutique → paramètres) ne sont pas validés de bout en bout ; une régression d’intégration pourrait passer inaperçue malgré des tests unitaires au vert.
* **Risque :** La couche d’accès aux données est simulée dans les tests backend ; les requêtes Mongoose réelles, les index et les contraintes de la base ne sont pas exercés.

## 5. Inventaire détaillé des tests exécutés

### Backend — `backend/tests/` (4 fichiers, 9 tests)

| Fichier | Test | Ce qui est vérifié | Résultat |
| :--- | :--- | :--- | :---: |
| `auth.test.js` | `auth endpoints match the frontend request and JWT contract` | Inscription (201, token + `accessToken`, claims JWT, rôle forcé à `user`, mot de passe haché, nom en minuscules), doublon (409), courriel non institutionnel (400), connexion par nom (insensible à la casse) et par courriel, mauvais mot de passe (401), prise en compte du rôle admin dans le jeton. | ✅ |
| `authorization.test.js` | `authentication middleware enforces JWT validity and roles` | Requête sans jeton (401), rôle `user` sur route admin (403), admin autorisé (200), jeton expiré (401), rôle inconnu (401). | ✅ |
| `validators.test.js` | `isInstitutionalEmail validates only Cégep Montmorency domains` | Domaines `cmontmorency.qc.ca` et sous-domaines acceptés ; gmail, domaines trompeurs, courriel invalide et `null` rejetés. | ✅ |
| `validators.test.js` | `validateRegister rejects invalid registration payloads and accepts valid ones` | Nom d’utilisateur vide ou trop court, courriel non institutionnel, mot de passe trop court, inscription valide. | ✅ |
| `validators.test.js` | `validateLogin enforces valid username and password fields` | Champs vides rejetés, connexion valide acceptée. | ✅ |
| `validators.test.js` | `validateThemeUpdate and validateAvatarUpdate enforce ObjectId format` | ObjectId invalide, `themeActuel` invalide, valeur valide, valeur `null` pour déséquiper. | ✅ |
| `validators.test.js` | `validatePurchaseItem and validateEquipItem enforce kind and itemId` | Type d’article invalide, `itemId` invalide, achat valide. | ✅ |
| `validators.test.js` | `validateSettingsUpdate enforces object and boolean values` | Paramètres non-objet, valeurs non booléennes, `devMode` non booléen, mise à jour valide. | ✅ |
| `vector-overrides.test.js` | `map vector overrides require admin on write, persist to DB model, and are readable` | Écriture sans jeton (401) et non-admin (403), mise à jour admin, couleur invalide (400), lecture publique, suppression non-admin (403) / admin (200), mise à jour et suppression en masse, conservation des libellés individuels. | ✅ |

### Frontend — `frontend/src/` (2 fichiers, 21 tests)

| Fichier | Test | Ce qui est vérifié | Résultat |
| :--- | :--- | :--- | :---: |
| `components/auth/LoginForm/LoginForm.test.jsx` | Formulaire vide | Messages de validation affichés, aucun appel serveur. | ✅ |
| `components/auth/LoginForm/LoginForm.test.jsx` | Mot de passe trop court (connexion) | Refus sous 3 caractères, aucun appel serveur. | ✅ |
| `components/auth/LoginForm/LoginForm.test.jsx` | Effacement de l’erreur | L’erreur disparaît dès la modification du champ. | ✅ |
| `components/auth/LoginForm/LoginForm.test.jsx` | Connexion valide | Nom d’utilisateur nettoyé des espaces, mot de passe transmis, message de succès, callback appelé. | ✅ |
| `components/auth/LoginForm/LoginForm.test.jsx` | Erreur serveur (connexion) | Message d’erreur du serveur affiché, pas de callback de succès. | ✅ |
| `components/auth/LoginForm/LoginForm.test.jsx` | Affichage du mot de passe | Bascule `password` ↔ `text` via les boutons Afficher / Masquer. | ✅ |
| `components/auth/LoginForm/LoginForm.test.jsx` | Lien « S’inscrire » | Passage au mode inscription. | ✅ |
| `components/auth/LoginForm/LoginForm.test.jsx` | Courriel d’inscription | Seul le domaine `cmontmorency.qc.ca` est accepté, aucun appel serveur sinon. | ✅ |
| `components/auth/LoginForm/LoginForm.test.jsx` | Données d’inscription invalides | Nom d’utilisateur et mot de passe trop courts rejetés, aucun appel serveur. | ✅ |
| `components/auth/LoginForm/LoginForm.test.jsx` | Inscription valide | Données nettoyées, `signUp` appelé, message de succès, callback avec les données du compte. | ✅ |
| `components/auth/LoginForm/LoginForm.test.jsx` | Lien « Se connecter » | Retour au mode connexion. | ✅ |
| `components/map/RoutePanel/RoutePanel.test.jsx` | Affichage initial | Champs départ/destination présents et bouton d’inversion disponible. | ✅ |
| `components/map/RoutePanel/RoutePanel.test.jsx` | Inversion | Départ et destination échangés. | ✅ |
| `components/map/RoutePanel/RoutePanel.test.jsx` | Calcul d’itinéraire | Calcul au clavier (Entrée), `fromId` / `toId`, points et longueur, résumé affiché. | ✅ |
| `components/map/RoutePanel/RoutePanel.test.jsx` | Normalisation des locaux | Saisie `a3133` / ` b-3300 ` normalisée en `A-3133` / `B-3300`. | ✅ |
| `components/map/RoutePanel/RoutePanel.test.jsx` | Local introuvable | Message d’erreur et remise à `null` de l’itinéraire. | ✅ |
| `components/map/RoutePanel/RoutePanel.test.jsx` | Départ = destination | Message d’erreur « même local ». | ✅ |
| `components/map/RoutePanel/RoutePanel.test.jsx` | Effacement de l’erreur | L’erreur disparaît à la modification d’un champ. | ✅ |
| `components/map/RoutePanel/RoutePanel.test.jsx` | Un seul champ rempli | Centrage de la carte via `onSelectRoom`, pas de calcul d’itinéraire. | ✅ |
| `components/map/RoutePanel/RoutePanel.test.jsx` | Bouton Effacer | Itinéraire remis à `null` et résumé supprimé. | ✅ |
| `components/map/RoutePanel/RoutePanel.test.jsx` | Inversion après calcul | Itinéraire recalculé dans le sens inverse. | ✅ |

## 6. Périmètre non couvert

Les éléments suivants n’ont fait l’objet d’aucun test automatisé lors de cette campagne :

* **Frontend :** `MapCanvas`, `AmenitiesPanel`, `MobileToolbar`, `DevControlModal`, pages `MapPage`, `ShopPage`, `SettingsPage`, `SignUpPage`, `LoginPage`, hooks `useMediaQuery`, `usePageZoomLock`, `useUserLocationAndGyro`, utilitaires `geoCalibration`, `locationFilter`, `displaySettings`, `theme`, `vectorOverrides`, `validation`.
* **Backend :** contrôleurs `themes` et `avatars`, modèles Mongoose, routes (testées uniquement de façon ciblée via des applications Express isolées), `error-handler`, connexion MongoDB, intégration Cloudinary.
* **Non fonctionnel :** tests de charge, tests de sécurité approfondis, accessibilité, compatibilité navigateurs, tests sur appareil mobile réel (GPS, gyroscope, gestes tactiles).
* **Base de données :** aucune instance MongoDB locale n’était disponible pendant la campagne ; les tests backend s’appuient sur des modèles simulés.

## 7. Conclusion

Les 30 tests automatisés disponibles passent intégralement, le build de production est fonctionnel et l’analyse statique ne remonte aucune erreur. Ces résultats valident le bon fonctionnement des briques les plus critiques déjà testées, notamment l’authentification, les validations et le calcul d’itinéraires. La prudence reste néanmoins de mise en raison d’une couverture partielle et de l’absence de tests E2E et d’intégration avec une base réelle. Le statut retenu est donc **🟠 GO avec réserves**, avec pour condition d’élargir la couverture avant une mise en production complète.
