---
name: unit-tests
description: Écrit ou complète les tests unitaires d'un objet du projet (fonction, classe, méthode) dans le fichier de test de son module, en couvrant tous ses comportements et cas limites, puis prouve que ces tests sont fiables (couverture mesurée, mutations tuées, indépendance de l'ordre, déterminisme). Sert aussi à retrouver tous les tests existants d'un objet. À utiliser pour « teste X », « ajoute des tests sur Y », « ces tests sont-ils fiables ? », « où sont les tests de Z ? », ou /unit-tests.
argument-hint: "<fichier source> [objet]   ex. : server/src/domain/rules.ts canCancel"
allowed-tools: Bash(npx vitest*) Bash(npm test*) Bash(git status*) Bash(git diff*)
---

# Tests unitaires fiables (règle : un test qu'on n'a jamais vu échouer ne prouve rien)

Arguments reçus : `$ARGUMENTS` (fichier source, puis éventuellement l'objet : fonction, classe ou `Classe.méthode`).
Sans objet : traiter chaque export du fichier, l'un après l'autre.

> Pré-autorisées : uniquement les commandes qui lancent les tests et lisent l'état Git.
> Les mutations (étape 5) modifient le code source : Claude Code demande la permission à chaque édition.
> Ce skill n'indexe et ne commite rien : le commit passe ensuite par `/commit`.

Suis les étapes dans l'ordre. Les commandes `npx vitest` se lancent **depuis le workspace** du fichier (`server/` ou `client/`).

## 1. Situer l'objet et son fichier de test

Un module source a **un** fichier de test, au même nom, dans le dossier `test/` de son workspace :

| Source | Fichier de test |
|---|---|
| `server/src/domain/rules.ts` | `server/test/rules.test.ts` |
| `server/src/service.ts` | `server/test/service.test.ts` |
| `server/src/auth.ts` | `server/test/auth.test.ts` |
| `server/src/app.ts` (routes HTTP) | `server/test/api.test.ts` (connexion et jetons : `auth.test.ts`) |
| `client/src/time.ts` | `client/test/time.test.ts` |
| `<workspace>/src/**/<nom>.ts` (nouveau) | `<workspace>/test/<nom>.test.ts` |

Dans ce fichier, **tous les tests d'un objet sont dans un seul bloc `describe` qui porte exactement son nom**
(`describe('canCancel')`, `describe('Service.request')`). On retrouve alors tous ses tests par ce nom.
Si le fichier range ses tests par thème (c'est le cas de `service.test.ts`), ne le réorganise pas sans l'accord de
l'utilisateur : ajoute le bloc de l'objet et signale la dispersion dans le rapport.

## 2. Retrouver tous les tests existants de l'objet

```powershell
npx vitest list -t "<objet>"
```
Sans fichier en argument, la recherche porte sur tous les fichiers de test du workspace, mais seulement sur les
**titres** : un test qui exerce l'objet sans le nommer n'apparaît pas. Pour les tests indirects, cherche aussi :
- le nom de l'objet dans `test/` (outil Grep) ;
- les objets qui l'appellent (outil Grep dans `src/`), puis leurs tests. Exemple : `canCancel` n'est nommé que dans
  `rules.test.ts`, mais il est aussi vérifié à travers `Service.cancel`, dans `service.test.ts > annulation` :
  `npx vitest list -t "canCancel|annulation"` affiche les deux.

Montre la liste obtenue avant d'écrire quoi que ce soit : c'est la carte des tests de l'objet.

## 3. Inventorier les comportements à couvrir

Lis l'objet en entier, puis dresse un tableau **comportement → test existant ou « manquant »**. Pour chaque objet :
- chaque branche (`if`, `?:`, `??`, `||`, `&&`, `catch`) et chaque erreur levée, **avec son code** (`RuleError`) ;
- les **bornes** de chaque limite, des deux côtés : la valeur exacte, juste avant, juste après
  (24 h pile, 12 h pile, `[début, fin[` avec fin = début de l'autre, quota atteint / quota moins un, 7199 s / 7200 s) ;
- les entrées invalides : vide, mauvais type, trop long, date sans fuseau, id inexistant ;
- les cas limites du projet (voir `AGENTS.md` et `README.md`) : minuit, changement d'heure, rôle changé,
  demandes simultanées, droits par rôle ;
- les effets de bord : ligne d'historique écrite, statut changé, rien écrit en cas d'erreur.

## 4. Écrire les tests manquants

Conventions du projet :
- Titre en français qui énonce la règle vérifiée (« possible à 24 h pile, impossible 1 ms après »), pas « test 1 ».
- Une règle par test ; préparation, action, vérification lisibles dans cet ordre.
- Vérifications précises : `toBe`, `toEqual`, le **code** d'erreur (`code(() => …)` dans `service.test.ts`),
  jamais seulement `toThrow()` ou `toBeTruthy()`. Pas d'instantané (`toMatchSnapshot`).
- **Aucune dépendance au monde réel** : horloge injectée (`new Service(db, () => NOW)`, `AuthConfig.now`),
  jamais `Date.now()`, `new Date()` sans argument ni `Math.random()` dans un test ; base `openDb()` en mémoire ;
  côté client, `process.env.TZ = 'Europe/Paris'` en tête de fichier, avant tout import.
- **Chaque test prépare ses propres données** : il ne compte jamais sur ce qu'un autre test a créé.
- Ne jamais modifier un test existant pour le faire passer sans expliquer pourquoi il était faux (`AGENTS.md`, règle 2).
- Si un test révèle un bug du code : ne corrige pas le code dans ce skill. Garde le test, montre-le en échec et
  propose la correction comme ticket à part.

## 5. Prouver la fiabilité

### a. Couverture du fichier source
```powershell
npx vitest run test/<nom>.test.ts --coverage --coverage.include=src/<chemin>.ts --coverage.reporter=text
```
Mesure d'abord avec **le seul fichier de test du module** (couverture unitaire), puis avec toute la suite
(`npx vitest run --coverage --coverage.include=src/<chemin>.ts --coverage.reporter=text`) pour savoir ce qui n'est
couvert qu'indirectement. Objectif : 100 % des lignes et des branches **de l'objet**. Toute ligne non couverte qui
reste est justifiée dans le rapport (code inatteignable, cas d'infrastructure), sinon elle mérite un test.
La couverture dit ce qui a été **exécuté**, pas ce qui a été **vérifié** : elle ne suffit pas, d'où l'étape b.

### b. Mutations : chaque test doit pouvoir échouer
Pour chaque comportement du tableau, introduis **une** erreur plausible dans le code source, lance les tests de
l'objet, puis remets le code exactement comme avant :
```powershell
npx vitest run test/<nom>.test.ts -t "<objet>"
```
Mutations types : `<` ↔ `<=`, `>` ↔ `>=`, condition supprimée ou inversée, constante changée (24 h → 23 h),
`return` anticipé, `catch` qui avale l'erreur, ligne d'historique non écrite, mauvais code d'erreur.
- Mutation **tuée** (au moins un test échoue) : le comportement est réellement vérifié.
- Mutation **survivante** dans le fichier de l'objet : avant de conclure, relance-la sur **toute la suite**
  (`npx vitest run`), car un autre fichier peut la détecter (un test du service qui passe par une règle).
  Tuée ailleurs : le comportement est vérifié, mais seulement indirectement ; note-le et ajoute un test unitaire
  dans le bloc de l'objet. Survivante partout : test manquant ou trop faible ; ajoute-le ou renforce-le, puis
  rejoue la mutation. Seule exception : une mutation équivalente (même comportement observable), à expliquer.

Sécurité des mutations :
- Avant la première mutation, conserve la sortie **complète** de `git diff -- <fichier source>` (vide si le fichier
  n'a pas de modification non commitée). Après chaque remise en état, relance-la : elle doit être **identique au
  caractère près**. Le diff complet montre chaque caractère changé, y compris les modifications non commitées déjà
  présentes ; `git diff --stat` ne suffit pas, il ne compte que les lignes. Fichier pas encore suivi par Git :
  garde à la place son texte entier (outil Read) et compare-le de la même façon.
- Remets le code par une édition inverse. **Jamais** `git checkout` ni `git restore` : ces commandes effaceraient
  aussi les modifications non commitées de l'utilisateur.
- Une seule mutation à la fois, jamais laissée en place à la fin du skill.

### c. Indépendance de l'ordre
```powershell
npx vitest run test/<nom>.test.ts --sequence.shuffle.tests --sequence.seed=1
```
Relance avec les graines 1 à 10. Un échec avec une graine se reproduit avec la même graine : c'est un test qui dépend
d'un autre. Signale la graine et le test ; corrige-le s'il fait partie des tests écrits par ce skill, sinon propose
la correction (sans toucher aux tests existants sans accord).

### d. Déterminisme
- Lance trois fois de suite `npx vitest run test/<nom>.test.ts` : même résultat à chaque fois.
- Cherche dans les tests écrits : `Date.now`, `new Date()` sans argument, `Math.random`, `setTimeout`, un port fixe,
  le fichier `reservations.db`. Chaque occurrence doit être justifiée.

### e. Suite complète
`npm test` depuis la racine : tout doit passer.

## 6. Rapport

Rends, en français et en une fois :
1. **Carte des tests de l'objet** : la sortie de `vitest list -t "<objet>"` après ajout (fichier > bloc > test).
2. **Tableau des comportements** : comportement · test qui le vérifie · mutation appliquée · tuée ou survivante.
3. **Couverture du fichier source**, avant et après : lignes et branches, en unitaire puis avec toute la suite,
   et lignes non couvertes restantes avec leur justification.
4. **Fiabilité** : graines essayées pour l'ordre, résultat des trois exécutions, occurrences de dépendance au temps
   ou au hasard.
5. **Ce qui reste** : bugs découverts (tests en échec, à corriger dans un ticket à part), tests existants fragiles,
   tests dispersés hors du bloc de l'objet.

Puis rappelle que le commit se fait avec `/commit T-xx`, et qu'une ligne est à ajouter dans `CARNET.md`.
