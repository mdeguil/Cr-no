# Instructions pour les assistants IA — Projet Réservations (Sujet 2)

Ce fichier est lu par les agents (Claude Code, Codex, Copilot…). `CLAUDE.md` renvoie ici.

## Stack
- **Back** : Node 24 + TypeScript, Express 5, SQLite intégré (`node:sqlite`, aucune dépendance native), tests Vitest.
- **Front** : React + TypeScript + Vite + Tailwind CSS.
- Monorepo npm workspaces : `server/`, `client/`.

## Architecture du back
- `server/src/domain/rules.ts` : règles métier **pures** (pas de base, pas d'horloge). Toute nouvelle règle commence ici, avec ses tests.
- `server/src/service.ts` : cas d'usage. Chaque écriture passe par `tx()` (`BEGIN IMMEDIATE`) pour sérialiser les demandes concurrentes.
- `server/src/db.ts` : schéma. La table `history` est append-only (triggers `RAISE(ABORT)` sur UPDATE/DELETE).
- `server/src/app.ts` : HTTP uniquement (parsing, codes d'erreur). Aucune règle métier dans les routes.
- L'horloge est injectée (`Service(db, now)`) : les tests ne dépendent jamais de `Date.now()`.

## Conventions
- Instants stockés en **millisecondes UTC**. L'API exige des dates ISO 8601 **avec fuseau** (`Z` ou `+01:00`).
- Créneaux semi-ouverts `[début, fin[` : fin 10h et début 10h ne se chevauchent pas.
- Erreurs métier : `throw new RuleError(code, messageFr, statusHttp)`. Messages en français, codes en anglais.
- Code et identifiants en anglais, commentaires et UI en français.
- Commits : `type(portée): message` (feat, fix, test, docs, refactor, chore), un ticket = un commit.

## Règles pour l'IA
1. Petites étapes : un ticket, un plan, une modification, des tests.
2. Ne jamais modifier un test existant pour le faire passer sans expliquer pourquoi le test était faux.
3. Lancer `npm test` avant de proposer un commit. Ne jamais commiter sans relecture humaine.
4. Aucun secret, mot de passe ou donnée personnelle dans le code, les prompts ou les fixtures.
5. Ne pas ajouter de dépendance sans la justifier (elle sera notée dans `CARNET.md`).
6. Ne jamais supprimer les triggers d'immutabilité de `history`.

## Commandes
- `npm install` à la racine
- `npm test` : tests du back
- `npm run dev:server` (port 3001) et `npm run dev:client` (port 5173)
