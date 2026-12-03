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
- `server/src/app.ts` : HTTP uniquement (parsing, codes d'erreur, contrôle du jeton). Aucune règle métier dans les routes.
- `server/src/auth.ts` : mots de passe (scrypt) et jetons JWT (`jose`). Le jeton ne porte que l'id ; les droits se décident dans le service à partir du rôle **en base**. Ne jamais mettre le rôle dans le jeton, ni lire `password_hash` dans une requête qui alimente l'API.
- L'horloge est injectée (`Service(db, now)`) : les tests ne dépendent jamais de `Date.now()`.

## Front
- `client/src/time.ts` : heures locales vers ISO avec fuseau, et règles de forme du créneau reprises du serveur pour prévenir avant l'envoi. Le serveur reste l'arbitre.
- Toute logique pure du front va dans `time.ts` (ou un fichier pur équivalent) et se teste dans `client/test/`, fuseau Europe/Paris.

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
4. Aucun secret, mot de passe ou donnée personnelle dans le code, les prompts ou les fixtures. Seule exception : les comptes de démonstration fictifs de `db.ts`, documentés dans `TESTS.md`, posés uniquement avec `SEED_DEMO=1` (jamais par défaut, jamais en production). La clé `JWT_SECRET` va dans `server/.env`, jamais dans le dépôt.
5. Ne pas ajouter de dépendance sans la justifier (elle sera notée dans `CARNET.md`).
6. Ne jamais supprimer les triggers d'immutabilité de `history`.

## Outils IA du dépôt (`.claude/`)
- **Skill `commit`** (`.claude/skills/commit/SKILL.md`, commande `/commit T-xx`) : périmètre d'un seul ticket, tests, relecture par le sous-agent, message au format imposé, validation humaine, puis commit. `git add` et `git commit` ne sont pas pré-autorisés : Claude Code demande toujours la permission.
- **Sous-agent `code-reviewer`** (`.claude/agents/code-reviewer.md`) : relecteur dans un contexte vierge, sur le modèle Sonnet, pour avoir un avis externe. L'agent principal doit donc être un autre modèle (Opus) pour que l'avis soit vraiment indépendant ; l'alias `sonnet` suit la dernière version de Sonnet. Il n'a ni Edit ni Write, mais il a Bash : il est en **lecture seule par consigne**, pas par contrainte technique. Il relit `git diff --cached`, lance les tests et rend un verdict OK / À CORRIGER / BLOQUANT. Un verdict BLOQUANT doit arrêter le commit : c'est une consigne du skill, pas un blocage technique (un `git commit` lancé à la main passerait).
- **Skill `unit-tests`** (`.claude/skills/unit-tests/SKILL.md`, commande `/unit-tests <fichier> [objet]`) : écrit ou complète les tests d'un objet dans le fichier de test de son module, regroupés dans un `describe` à son nom, puis prouve leur fiabilité : couverture du fichier source (`--coverage`), mutations tuées, ordre aléatoire à graine fixe (`--sequence.shuffle.tests --sequence.seed=n`), déterminisme. Retrouver les tests d'un objet : `npx vitest list -t "<objet>"`. Il ne commite pas : ensuite `/commit`.
- `.claude/launch.json` : lancement de l'API et du front.

## Commandes
- `npm install` à la racine
- `npm test` : tests du serveur (`server/test`) puis du client (`client/test`)
- Comptes de test et scénarios de recette : `TESTS.md`
- `npm run dev:server` (port 3001) et `npm run dev:client` (port 5173)
