# Carnet de bord IA

Une ligne par ticket. Verdict : accepté / corrigé / rejeté, toujours avec la raison.
Les lignes T-01 à T-06 décrivent la génération initiale par Claude Code : **le verdict et le temps réel sont à remplir par l'équipe après relecture**.

| Ticket | Outil, modèle, effort | Ce que j'ai demandé | Verdict et raison | Temps estimé / réel | Commit |
|---|---|---|---|---|---|
| T-01 | Claude Code, Sonnet 5.5 puis Opus 5.5, effort bas | Initialiser le monorepo (npm workspaces, Express 5, `node:sqlite`, Vitest) et `AGENTS.md` | À remplir. Point à vérifier : `node:sqlite` est « experimental » dans Node 24 (avertissement au lancement) | 20 min / ? | 6a84ff1 |
| T-02 | idem | Règles métier pures (chevauchement, créneau, annulation 24 h, dates avec fuseau) + tests | À remplir | 30 min / ? | d7ee78a |
| T-03 | idem | Service + schéma SQLite, historique append-only, quotas, rôles, transactions | À remplir. Erreur de l'IA : son propre test « changement d'heure » avait des calculs UTC faux (attendait un chevauchement inexistant). Le code était juste, le test a été réécrit. Puis un script de correction mal écrit a dupliqué la fin du fichier de test, réparé ensuite | 45 min / ? | 7831cdb |
| T-04 | idem | API HTTP Express + tests (codes 400/401/403/409) | À remplir. Le nom d'un test annonçait 401 alors qu'il vérifiait 400 : corrigé | 25 min / ? | 6589d71 |
| T-05 | idem | Front React + Tailwind (sélection d'utilisateur, demande, liste, validation, ressources, rôles, historique) | À remplir. Vérifié à la main : demande à cheval sur minuit, chevauchement refusé avec message, validation gestionnaire. Pas de tests automatisés du front | 45 min / ? | 7d008ac |
| T-06 | idem | Export CSV (bonus) avec neutralisation des formules `=`, `+`, `-`, `@` | À remplir | 15 min / ? | bae0f20 |
| T-07 | idem | README, carnet, note d'état | À remplir | 20 min / ? | 2c7ffd0 |
| T-08 | Claude Code, Opus 5.5, effort bas | Skill `commit` et sous-agent `code-reviewer` dans `.claude/` | Corrigé (à confirmer par l'équipe) : la 1re relecture de T-08 par le relecteur lui-même a rendu « À CORRIGER » : `git add` pré-autorisé contredisait la règle « pas de .env », « lecture seule » affirmé alors que l'agent a Bash, pas de nouvelle relecture imposée après correction, ligne du carnet incohérente. Corrigé puis relu à nouveau. Avant cela, l'agent testé sur T-02 à T-06 avait trouvé 3 anomalies réelles (dont un défaut de règle métier : plus aucun gestionnaire possible), corrigées en T-09 | 20 min / ? | 0a8597a |
| T-09 | Claude Code, Opus 5.5, effort bas | Corriger 3 remarques du relecteur : un gestionnaire pouvait se rétrograder (plus aucun gestionnaire), tout échec SQL devenait « nom déjà utilisé », une demande déjà commencée pouvait être validée | À remplir. Tests écrits d'abord et vus en échec (4/4), puis corrigés. La validation du rôle a quitté la route pour le service | 30 min / ? | 277e0e6 |
| T-10 | Claude Code, Opus 5.5, effort bas | Renforcer le test « erreur SQL non UNIQUE » signalé trop faible par le relecteur de T-09 (il passait même si rien n'était levé) | À remplir. Vérifié par mutation : en remettant l'ancien `catch {}`, le nouveau test échoue ; l'ancien ne le garantissait pas | 10 min / ? | a4ca891 |
| T-11 | Claude Code, Opus 5.5, effort bas | Deux lectures pour l'interface : `GET /api/me` (quota réel) et `GET /api/resources/:id/busy` (créneaux occupés sans identité des autres) | À remplir. Le calcul du quota a été extrait dans `activeCount()` pour ne pas être dupliqué | 25 min / ? | |

## Choix des outils
- Claude Code : agent capable de lancer les tests et l'application lui-même, ce qui permet de vérifier chaque étape.
- `node:sqlite` plutôt que `better-sqlite3` : aucune compilation native sous Windows, une dépendance de moins.
- Outil de secours si quota épuisé : à compléter par l'équipe.
