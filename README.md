# Réservations de salles et de matériel (Sujet 2)

Application de réservation par créneaux avec trois rôles (étudiant, enseignant, gestionnaire), validation, quotas et historique non modifiable.

## Prérequis
- Node.js **24** ou plus (utilise le module intégré `node:sqlite`, aucune base à installer).

## Installation
```powershell
npm install
```

## Lancement
Dans deux terminaux :
```powershell
npm run dev:server
```
```powershell
npm run dev:client
```
Ouvrir http://localhost:5173. L'API écoute sur http://localhost:3001 (le front y accède via le proxy Vite).

La base `server/reservations.db` est créée au premier lancement avec des données de démonstration :
Alice et Bob (étudiants), Mme Martin (enseignante), M. Durand (gestionnaire), et quatre ressources.
Supprimer ce fichier remet la démo à zéro. Variables facultatives : `PORT`, `DB_PATH`, et dans `server/.env` (copie de `server/.env.example`) `JWT_SECRET` et `SEED_DEMO=1`, sans lequel les comptes de démonstration n'ont pas de mot de passe.

**Comptes de test, scénarios de recette et appels à l'API : voir [TESTS.md](TESTS.md).**

## Authentification
- Connexion par identifiant et mot de passe (`POST /api/auth/login`), qui renvoie un **jeton JWT** signé HS256 (bibliothèque `jose`), valable 2 h.
- Toutes les autres routes exigent `Authorization: Bearer <jeton>` ; sinon 401.
- Le jeton ne contient que l'identifiant de l'utilisateur. Le **rôle est relu en base à chaque requête** : un changement de rôle s'applique tout de suite, sans reconnexion.
- Mots de passe hachés avec scrypt (`node:crypto`), un sel par compte, comparaison en temps constant. Même message d'erreur pour un compte inconnu et un mauvais mot de passe.
- Les comptes et rôles déjà présents en base sont conservés : la table `users` est migrée en place (ajout de `login` et `password_hash`).
- Côté navigateur, le jeton est gardé en `sessionStorage` (effacé à la fermeture de l'onglet) ; un 401 ramène à l'écran de connexion.

## Tests
```powershell
npm test
```
91 tests (Vitest), lancés pour le serveur puis pour le client :
- serveur (75) : règles pures (`rules.test.ts`), cas d'usage avec base en mémoire et horloge figée (`service.test.ts`), API HTTP (`api.test.ts`), authentification et migration des comptes (`auth.test.ts`) ;
- client (16, `client/test/time.test.ts`, fuseau Europe/Paris) : heure locale vers ISO, lendemain, changement d'heure, règles de forme du créneau, et limites identiques à celles du serveur.

## Règles métier implémentées
| Règle | Où | Tests |
|---|---|---|
| Pas de chevauchement, `[début, fin[` (fin 10h / début 10h OK) | `rules.ts` `overlaps`, `service.ts` `request` | `chevauchement` |
| Validation gestionnaire ou acceptation automatique selon la ressource | `resources.requires_validation` | `historique immuable` |
| Quota actif : 2 étudiant, 5 enseignant (en attente + confirmées non terminées) | `QUOTAS` | `quotas` |
| Salles de TP réservées aux enseignants | `resources.teacher_only` | `rôles et ressources` |
| Annulation jusqu'à 24 h avant le début (24 h pile incluses) | `canCancel` | `annulation` |
| Historique append-only | triggers SQLite `history_no_update/delete` | `historique immuable` |
| Export CSV (bonus), protégé contre l'injection de formules | `exportCsv` | `export CSV` |

## Choix sur les cas limites
- **Durée nulle ou négative** : refusée (`invalid_slot`). Durée max 12 h, début obligatoirement dans le futur.
- **À cheval sur minuit** : accepté ; les instants sont absolus, la date ne joue aucun rôle.
- **Changement d'heure** : l'API refuse toute date sans fuseau. Le front envoie l'heure locale avec son décalage du jour (`+01:00` l'hiver, `+02:00` l'été). Les durées sont calculées en temps réel écoulé.
- **Demandes simultanées** : chaque écriture est une transaction `BEGIN IMMEDIATE` ; la seconde demande voit la première et reçoit `overlap`. Testé avec deux connexions sur le même fichier.
- **Changement de rôle** : les réservations existantes sont conservées ; quota et droits sont recalculés sur le rôle **courant** à la prochaine demande.
- **Gestionnaire** : il valide, il ne réserve pas (choix : le rôle n'a pas « demander » dans l'énoncé).

## Interface
Pensée pour être comprise sans explication :
- **Réserver** en trois étapes (quoi, quand, vérifier). Une réglette 0 h–24 h montre les créneaux déjà pris (hachurés, sans le nom des autres) et surligne en jaune le créneau demandé, en rouge s'il chevauche. Le conflit est signalé **avant** l'envoi ; le serveur reste l'arbitre.
- Une fin avant le début signifie « le lendemain » (créneau à cheval sur minuit), et la durée est toujours affichée.
- Le quota restant est visible ; « Annuler » n'apparaît que tant que c'est possible, avec l'échéance exacte.
- Le gestionnaire arrive sur ses **demandes à traiter**, avec motif de refus saisi dans la page.
- Police Atkinson Hyperlegible (conçue pour la lisibilité), servie localement : aucune requête vers un service tiers.

## Structure
```
server/src/domain/rules.ts   règles pures
server/src/service.ts        cas d'usage + transactions
server/src/db.ts             schéma SQLite, migration, données et comptes de démo
server/src/auth.ts           mots de passe (scrypt) et jetons JWT
server/src/app.ts            routes Express, connexion, contrôle du jeton
client/src/api.ts            appels à l'API, jeton de session
client/src/App.tsx           enveloppe : connexion, navigation par rôle
client/src/pages/            Réserver, Mes réservations, À traiter, pages gestionnaire
client/src/Timeline.tsx      réglette horaire des créneaux occupés
client/src/time.ts           heures locales → ISO avec fuseau, formats
client/src/ui.tsx            boutons, statuts, messages, confirmation
```
Voir aussi `TESTS.md` (comptes et scénarios de test), `AGENTS.md` (instructions IA), `CARNET.md` (carnet de bord), `NOTE.md` (état du projet).
