---
name: commit
description: Crée un commit propre pour un ticket du projet (T-xx). Vérifie le périmètre, lance les tests, fait relire le diff par le sous-agent code-reviewer, puis demande la validation humaine avant de commiter. À utiliser dès qu'il faut commiter, ou quand l'utilisateur tape /commit.
argument-hint: "[T-xx] [message facultatif]"
allowed-tools: Bash(git status*) Bash(git diff*) Bash(git log*) Bash(npm test*) Bash(npm run build*)
---

# Création de commit (règle : aucun commit sans relecture ni test)

> Pré-autorisées : uniquement les commandes qui lisent (`git status/diff/log`) et les tests/build.
> `git add` et `git commit` ne le sont pas : Claude Code demande la permission à chaque fois, ce qui laisse
> l'humain voir exactement ce qui est indexé puis commité.
> Limite connue : ce déroulé est une consigne. Seul un hook `PreToolUse` sur `git commit` le rendrait obligatoire.

Arguments reçus : `$ARGUMENTS` (numéro de ticket `T-xx`, et éventuellement un message).

Suis ces étapes dans l'ordre. **Arrête-toi** dès qu'une étape échoue : n'essaie pas de contourner.

## 1. Périmètre
- Lance `git status --short` et `git diff --stat` (ainsi que `git diff --cached --stat` s'il y a déjà des fichiers indexés).
- Si aucun numéro de ticket n'est fourni, demande-le à l'utilisateur. Un commit = un ticket.
- Si les modifications couvrent plusieurs tickets, propose un découpage en plusieurs commits au lieu d'un seul.
- Refuse d'indexer : `.env`, `*.db`, `node_modules/`, `dist/`, tout fichier contenant une clé, un mot de passe ou une donnée personnelle.
- Indexe uniquement les fichiers du ticket, nommés un par un : `git add <fichier> <fichier>`. Jamais `git add -A`, `git add .` ni de joker.
- Si l'arbre de travail contient aussi les modifications d'un autre ticket, signale-le : les tests de l'étape 2 tourneront sur l'arbre complet, pas seulement sur ce qui est indexé.

## 2. Tests
- `npm test` (tests du serveur puis du client). Si un fichier de `client/` est modifié, lance aussi `npm run build`.
- Si un test échoue ou si le build casse : stop, montre l'erreur, ne commite pas.

## 3. Relecture externe
- Lance le sous-agent **code-reviewer** (outil Agent, `subagent_type: "code-reviewer"`) avec :
  le numéro du ticket, ce que le ticket devait faire, et la consigne de relire `git diff --cached`.
- Si son verdict est **BLOQUANT** : stop. Montre ses remarques à l'utilisateur et propose les corrections. Ne commite pas.
- Si le verdict est **À CORRIGER** : montre les remarques et demande à l'utilisateur s'il corrige d'abord ou s'il commite quand même (en notant la raison dans le carnet).
- Si le verdict est **OK** : continue.
- **Après toute correction, reprends à l'étape 1** : réindexer, relancer les tests et relancer le relecteur sur le nouveau diff. Une relecture ne vaut que pour le diff qu'elle a lu.

## 4. Message de commit
Format imposé par `AGENTS.md` :

```
type(portée): résumé à l'impératif, en français, 72 caractères max

T-xx : ce qui change et pourquoi (2 à 4 lignes).

Co-Authored-By: <modèle IA utilisé> <noreply@anthropic.com>
```

- `type` parmi : `feat`, `fix`, `test`, `docs`, `refactor`, `chore`.
- La ligne `Co-Authored-By` dès que l'IA a écrit une partie du contenu commité (code, tests, configuration ou documentation).

## 5. Validation humaine
Montre à l'utilisateur, en une fois :
- la liste des fichiers indexés,
- le résultat des tests,
- le verdict du relecteur avec ses remarques principales,
- le message de commit proposé.

Puis **attends son accord explicite**. Sans « oui », pas de commit.

## 6. Commit et carnet
- `git commit` avec le message validé, puis `git log --oneline -1` pour donner le hash.
- Rappelle de mettre à jour la ligne du ticket dans `CARNET.md` : outil et modèle, verdict (accepté / corrigé / rejeté) avec sa raison, temps réel, hash.
- Ne pousse jamais (`git push`) sans demande explicite.
