# Réservations de salles et de matériel (Sujet 2)

Application de réservation par créneaux avec trois rôles (étudiant, enseignant, gestionnaire), validation, quotas et historique non modifiable.

## Prérequis
- Node.js **24** ou plus (utilise le module intégré `node:sqlite`, aucune base à installer).

## Installation
1. Installer les dépendances :
   ```powershell
   npm install
   ```
2. Créer le fichier de configuration local (jamais commité) :
   ```powershell
   Copy-Item server/.env.example server/.env
   ```
3. Dans `server/.env`, remplacer `JWT_SECRET=a-remplacer` par une clé aléatoire d'au moins 32 caractères.
   Tant que la valeur d'exemple reste, le serveur refuse de démarrer. Pour générer une clé :
   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
   ```

`server/.env` contient aussi `SEED_DEMO=1`, **indispensable pour se connecter avec les comptes de démonstration** :
sans lui, ces comptes n'ont pas de mot de passe et le serveur prévient au démarrage « Aucun compte ne peut se connecter ».
Ne jamais l'activer en production.

## Lancement
Dans deux terminaux :
```powershell
npm run dev:server
```
```powershell
npm run dev:client
```
Ouvrir http://localhost:5173. L'API écoute sur http://localhost:3001 (le front y accède via le proxy Vite).

La base `server/reservations.db` est créée au premier lancement avec des données de démonstration (quatre comptes,
quatre ressources). Pour remettre la démo à zéro : arrêter le serveur, supprimer `server/reservations.db`,
`reservations.db-shm` et `reservations.db-wal`, puis relancer. Variables facultatives : `PORT` (3001), `DB_PATH`.

## Comptes de démonstration
| Identifiant | Nom | Rôle |
|---|---|---|
| `alice` | Alice (étudiante) | Étudiant·e : 2 réservations actives au plus |
| `bob` | Bob (étudiant) | Étudiant·e |
| `martin` | Mme Martin (enseignante) | Enseignant·e : 5 réservations actives, salles de TP |
| `durand` | M. Durand (gestionnaire) | Gestionnaire : valide, gère ressources et rôles, ne réserve pas |

**Les mots de passe (fictifs), les scénarios de recette et les appels à l'API sont dans [TESTS.md](TESTS.md).**

## Authentification
- Connexion par identifiant et mot de passe (`POST /api/auth/login`), qui renvoie un **jeton JWT** signé HS256 (bibliothèque `jose`), valable 2 h.
- Toutes les autres routes exigent `Authorization: Bearer <jeton>` ; sinon 401.
- Le jeton ne contient que l'identifiant de l'utilisateur. Le **rôle est relu en base à chaque requête** : un changement de rôle s'applique tout de suite, sans reconnexion.
- Mots de passe hachés avec scrypt (`node:crypto`), un sel par compte, comparaison en temps constant. Même message d'erreur pour un compte inconnu et un mauvais mot de passe.
- Les comptes et rôles déjà présents en base sont conservés : la table `users` est migrée en place (ajout de `login` et `password_hash`).
- Côté navigateur, le jeton est gardé en `sessionStorage` (effacé à la fermeture de l'onglet) ; un 401 ramène à l'écran de connexion.

## API
Toutes les routes sauf la connexion exigent `Authorization: Bearer <jeton>`. Dates en ISO 8601 **avec fuseau**.
Les erreurs renvoient `{ "error": "<code>", "message": "<texte en français>" }`.

| Méthode et route | Qui | Rôle |
|---|---|---|
| `POST /api/auth/login` | public | `{ login, password }` → `{ token, user, expiresIn }` |
| `GET /api/me` | tous | Profil, quota et nombre de réservations actives |
| `GET /api/resources` | tous | Liste des ressources |
| `GET /api/resources/:id/busy?from=&to=` | tous | Créneaux occupés (8 jours au plus), sans l'identité des autres |
| `POST /api/resources` | gestionnaire | Créer une ressource |
| `GET /api/reservations` | tous | Ses réservations ; toutes pour le gestionnaire |
| `POST /api/reservations` | étudiant, enseignant | `{ resourceId, start, end }` → réservation confirmée ou en attente |
| `POST /api/reservations/:id/approve` | gestionnaire | Valider une demande en attente |
| `POST /api/reservations/:id/reject` | gestionnaire | Refuser, `{ reason }` facultatif (200 caractères), visible par le demandeur |
| `POST /api/reservations/:id/cancel` | demandeur | Annuler jusqu'à 24 h avant le début |
| `GET /api/reservations/export.csv` | tous | Export CSV (mêmes réservations que la liste) |
| `GET /api/history` | gestionnaire | Historique complet, non modifiable |
| `GET /api/users` | gestionnaire | Liste des comptes (jamais le hash du mot de passe) |
| `PUT /api/users/:id/role` | gestionnaire | `{ role }`, sauf sur son propre compte |

## Tests
```powershell
npm test
```
145 tests (Vitest), lancés pour le serveur puis pour le client :
- serveur (93) : règles pures (`rules.test.ts`), cas d'usage avec base en mémoire et horloge figée (`service.test.ts`), API HTTP (`api.test.ts`), authentification et migration des comptes (`auth.test.ts`) ;
- client (52, fuseau Europe/Paris) : `time.test.ts` (39) pour heure locale vers ISO, lendemain, changement d'heure, règles de forme du créneau, limites identiques à celles du serveur, et formats d'affichage (jours, heures, durées) ; `resources.test.ts` (5) pour la liste des ressources confirmées sans validation ; `autoRefresh.test.ts` (8, horloge simulée) pour le rechargement automatique.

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
- Les données se rechargent seules : toutes les 30 s tant que la page est visible, au retour sur la page ou la fenêtre, et à chaque changement d'onglet. Une demande d'Alice apparaît donc chez le gestionnaire sans recharger la page.
- Le gestionnaire arrive sur ses **demandes à traiter**, avec motif de refus saisi dans la page. Le demandeur voit ce motif dans « Mes réservations ».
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
client/src/resources.ts      ressources confirmées sans validation, liste en français
client/src/autoRefresh.ts    rechargement automatique (30 s, retour sur la page)
client/src/ui.tsx            boutons, statuts, messages, confirmation
```
## Limites connues
- Pas de limitation des tentatives de connexion, et le hachage scrypt est synchrone : une rafale de connexions ralentit le serveur.
- Pas de révocation côté serveur : se déconnecter efface le jeton du navigateur, un jeton copié reste valable jusqu'à son expiration (2 h).
- Pas de création de compte ni de changement de mot de passe depuis l'interface.
- Les composants React ne sont pas testés automatiquement ; les scénarios de `TESTS.md` servent de recette.
- `node:sqlite` est encore expérimental dans Node 24 (avertissement au lancement).

Liste complète et reste à faire : [NOTE.md](NOTE.md).

## Démarche avec l'IA
Le projet est développé avec Claude Code, par petits tickets (un ticket, un plan, une modification, des tests, un commit).
- [AGENTS.md](AGENTS.md) : consignes données aux assistants (architecture, conventions, règles). `CLAUDE.md` y renvoie.
- Skill `/commit` (`.claude/skills/commit/SKILL.md`) : périmètre d'un seul ticket, tests, relecture externe, message au format imposé, puis commit **seulement après un « oui » humain**.
- Skill `/unit-tests <fichier> [objet]` (`.claude/skills/unit-tests/SKILL.md`) : écrit les tests d'un objet, tous regroupés sous son nom, et prouve qu'ils sont fiables (couverture mesurée, mutations tuées, ordre aléatoire, déterminisme).
- Sous-agent `code-reviewer` (`.claude/agents/code-reviewer.md`) : relit le diff indexé dans un contexte vierge, sur un autre modèle que l'auteur, et rend OK / À CORRIGER / BLOQUANT.
- [CARNET.md](CARNET.md) : une ligne par ticket (outil et modèle, demande, verdict et raison, temps, commit), y compris les erreurs de l'IA et ce que la relecture a fait corriger.

Voir aussi [TESTS.md](TESTS.md) (comptes et scénarios de test), [NOTE.md](NOTE.md) (état du projet) et [BILAN.md](BILAN.md) (bilan critique).
