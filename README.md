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
Supprimer ce fichier remet la démo à zéro. Variables facultatives : `PORT`, `DB_PATH`.

L'authentification est hors périmètre : on choisit l'utilisateur dans la liste en haut à droite (l'API reçoit l'en-tête `X-User-Id`).

## Tests
```powershell
npm test
```
41 tests (Vitest) : règles pures (`rules.test.ts`), cas d'usage avec base en mémoire et horloge figée (`service.test.ts`), API HTTP (`api.test.ts`).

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

## Structure
```
server/src/domain/rules.ts   règles pures
server/src/service.ts        cas d'usage + transactions
server/src/db.ts             schéma SQLite et données de démo
server/src/app.ts            routes Express
client/src/App.tsx           interface React + Tailwind
```
Voir aussi `AGENTS.md` (instructions IA), `CARNET.md` (carnet de bord), `NOTE.md` (état du projet).
