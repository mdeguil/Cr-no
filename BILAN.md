# Bilan critique

Bilan de la démarche avec l'IA (Claude Code, Sonnet 5.5 puis Opus 5.5) sur les 23 tickets du [carnet](CARNET.md).
L'état du projet, demandé par le sujet 2, est dans [NOTE.md](NOTE.md).

## 1. Qu'est-ce que l'IA a le mieux fait, et pourquoi ?

**Les tests, et surtout la preuve que les tests servent à quelque chose.** L'IA ne s'est pas contentée d'écrire
des tests qui passent : elle a modifié le code exprès (mutation) pour vérifier qu'un test échouait bien.
C'est ce qui a montré des tests trop faibles que nous n'aurions pas vus :
- T-10 : le test « erreur SQL » passait même quand aucune erreur n'était levée ;
- T-20 : le quota 0 du gestionnaire n'était vérifié par aucun test (passer le quota à 1 laissait les 79 autres tests au vert) ;
- T-22 : sur `time.ts`, la couverture des fonctions passe de 43,8 % à 100 %, et les 34 mutations tentées sont toutes détectées.

**L'architecture qui rend ces tests possibles.** Les règles métier sont des fonctions pures et l'horloge est
injectée (T-02, T-03). Les cas limites (minuit, changement d'heure, annulation à 24 h pile) se testent donc sans
attendre ni dépendre de l'heure réelle.

**Pourquoi ça a marché :** nous lui demandions un ticket à la fois, avec des consignes écrites une fois pour toutes
dans [AGENTS.md](AGENTS.md) (règles pures d'abord, tests obligatoires, ne jamais modifier un test pour le faire
passer). Sur certains tickets (T-09, T-23), nous lui avons demandé d'écrire les tests d'abord et de les voir échouer
avant de corriger. Enfin, le skill `unit-tests` (T-18) a rendu la vérification systématique : couverture, mutations,
ordre aléatoire.

## 2. Quelles ont été ses deux erreurs les plus instructives ? Comment les avez-vous détectées ?

**Erreur 1 : une règle métier oubliée dans le code initial (corrigée en T-09).** Un gestionnaire pouvait se
retirer son propre rôle, et l'application pouvait se retrouver sans aucun gestionnaire. Dans le même code, toute
erreur SQL était traduite en « nom déjà utilisé ».
- *Détection :* le sous-agent `code-reviewer`, testé sur T-02 à T-06 après sa création en T-08. Ce code était
  pourtant testé et passait tous ses tests.
- *Ce que nous en avons appris :* des tests verts ne prouvent que ce qu'ils vérifient. L'IA teste les règles
  qu'on lui donne, pas celles qu'on a oublié de lui donner. Une relecture par un autre modèle, qui doute du code
  au lieu de le confirmer, trouve ce genre de trou.

**Erreur 2 : un bug de changement d'heure dans l'interface (T-12).** Le 29 mars (passage à l'heure d'été), un
créneau 02:30 → 03:00 donnait une durée de −30 min, et le bouton d'envoi restait actif. Le serveur était
correct et testé, mais la logique d'heures du front (`time.ts`) n'avait aucun test.
- *Détection :* la relecture externe a rendu « À CORRIGER », puis nous avons reproduit le bug.
- *Ce que nous en avons appris :* l'IA avait traité et testé le changement d'heure côté serveur (T-03),
  mais pas côté front, où la même règle était reprise. Une règle dupliquée (front et serveur) doit être
  testée des deux côtés. Depuis, la logique pure du front est dans `time.ts` et testée dans `client/test/`.

## 3. Qu'avez-vous décidé de ne jamais lui confier ?

Ces décisions sont écrites dans [AGENTS.md](AGENTS.md) et dans le skill `commit`, pour que l'IA les respecte à
chaque session :
- **Le commit.** Jamais sans tests, relecture externe et un « oui » humain. `git add` et `git commit` ne sont pas
  pré-autorisés : Claude Code nous demande la permission à chaque fois, et nous voyons ce qui part.
- **La décision finale.** Le relecteur IA conseille (OK / À CORRIGER / BLOQUANT), c'est nous qui tranchons.
  Pour T-08, la relecture a aussi fait corriger le skill `commit` lui-même.
- **Les secrets.** `JWT_SECRET` reste dans `server/.env`, jamais dans un prompt ni dans le dépôt. Les seuls mots
  de passe du dépôt sont ceux, fictifs, des comptes de démonstration, posés uniquement avec `SEED_DEMO=1` (T-14).
- **La modification d'un test pour le faire passer,** sans expliquer pourquoi le test était faux. Sinon, l'IA
  peut « réparer » un test qui avait raison.
- **Les garanties de la base.** Elle ne doit jamais supprimer les triggers qui rendent l'historique non modifiable.
- **Les dépendances.** Chacune doit être justifiée et notée dans le carnet (`jose`, `@vitest/coverage-v8`, polices).

## 4. Quel écart y a-t-il eu entre le temps estimé et le temps réel ?

Les temps estimés ont été **proposés par l'IA** en créant chaque ticket, comme le temps qu'il aurait pris à un
développeur sans IA. Les temps réels, avec l'IA, ont été **relevés par nous**. Sur les 23 tickets, l'estimation
totale est de **660 min** ; le carnet en relève **274**, soit **42 %**. Aucun ticket n'a dépassé son estimation.

| Tickets | Estimé | Réel | Réel / estimé |
|---|---|---|---|
| T-01 à T-07 (génération initiale) | 200 min | 60 min | 30 % |
| T-08 à T-23 (tickets suivants) | 460 min | 214 min | 47 % |
| dont relecture externe « À CORRIGER » (T-08, T-12, T-14, T-15, T-16, T-19) | 260 min | 120 min | 46 % |
| dont les autres | 200 min | 94 min | 47 % |
| **Total** | **660 min** | **274 min** | **42 %** |

**L'IA a toujours surestimé la durée.** Le gain est le plus fort quand l'IA écrit seule
un code dont la forme est attendue : T-20 (tests de deux règles pures, 15 → 2 min, 13 %) et T-05 (premier front,
45 → 10 min, 22 %).

**L'écart se réduit dès que nous vérifions.** De T-01 à T-07, nous mesurions surtout la génération : relecture,
verdicts et tests de fiabilité n'existaient pas encore (leurs verdicts n'ont été remplis qu'à la fin).
À partir de T-08, les tests et notre validation sont faits à chaque ticket, et une relecture externe s'y ajoute
souvent (le carnet en note le verdict pour T-08, T-12, T-14 à T-16, T-18, T-19 et T-21) : le rapport monte de 30 %
à 47 %. Parmi les tickets les plus proches de leur estimation, on trouve ceux où il fallait vérifier dans le
navigateur ou prouver la fiabilité des tests : T-12 (refonte UX vérifiée dans le navigateur, 56 %), T-18
(skill de tests : couverture, mutations, ordre aléatoire, 67 %) et T-23 (navigateur et mutations, 67 %).

**Une relecture « À CORRIGER » n'a pas coûté plus cher que prévu.** Les six tickets concernés sont au même
rapport (46 %) que les autres (47 %). Ce que la relecture a fait corriger (gestionnaire qui pouvait disparaître,
jeton effacé par une ancienne session, comptes de démo posés par défaut) aurait coûté beaucoup plus cher trouvé
après la livraison.

**Limites de ces chiffres.** Les estimations viennent de l'IA, pas d'une estimation de l'équipe avant le ticket :
nous les avons acceptées sans les discuter. Les temps réels ont été notés après coup, en minutes arrondies, et ne comptent pas
la rédaction du carnet ni de ce bilan. Le temps gagné à la génération n'est donc pas entièrement du temps gagné :
une partie est repassée dans la vérification, et c'est elle qu'il faudrait mieux mesurer la prochaine fois
(temps de génération et temps de vérification séparés, notés pendant le ticket).

## 5. Que changeriez-vous dans votre façon de lui demander les choses ?

- **Mettre en place la vérification dès le premier ticket.** La relecture externe n'existe que depuis T-08, et
  elle a trouvé des défauts dans le code de T-02 à T-06. La fiabilité des tests (mutations, ordre aléatoire) n'a
  été vérifiée qu'à partir de T-18, et a encore trouvé un test qui dépendait de l'ordre d'exécution (T-19).
- **Donner les cas limites dans la demande** au lieu de les découvrir à la relecture : changement d'heure côté
  front (T-12), réponse tardive d'une ancienne session qui déconnecte le compte suivant (T-15), comptes de démo
  créés par défaut (T-14).
- **Découper davantage.** T-12 (90 min estimées) mélangeait audit, navigation, formulaire et réglette horaire :
  c'est le ticket le plus long, et la relecture y a trouvé un vrai bug (section 2).
- **Estimer nous-mêmes avant de lancer l'IA,** et noter séparément le temps de génération et le temps de
  vérification (voir la section 4).
- **Remplir le carnet au fil de l'eau.** Les verdicts « accepté / corrigé / rejeté » n'ont été remplis qu'à la
  fin, pour presque tous les tickets : écrits sur le moment, ils auraient été plus justes que reconstruits après coup.

## 6. Y a-t-il des parties de votre dépôt que vous ne savez pas expliquer ? Lesquelles ?

Oui. Le code a été écrit par l'IA et relu par nous, mais relire n'est pas savoir réécrire. Ces parties
techniques sont celles que nous expliquons le moins bien sans les relire :
- **Les demandes simultanées** ([service.ts:43](server/src/service.ts:43)). Nous savons que `BEGIN IMMEDIATE`
  fait passer les écritures l'une après l'autre, et qu'un test le vérifie avec deux connexions. Le détail des
  verrous SQLite nous est moins clair.
- **La cryptographie** ([auth.ts:22](server/src/auth.ts:22)). Nous savons pourquoi on hache avec un sel et pourquoi
  la comparaison doit prendre toujours le même temps, mais pas expliquer scrypt en détail. Le temps constant
  n'est d'ailleurs pas testé automatiquement (T-14).
- **Les calculs de décalage horaire** de [time.ts](client/src/time.ts) les jours de changement d'heure. Ils sont
  testés à 100 %, mais la façon dont le décalage du jour est calculé reste la partie la plus subtile du front.
- **La sous-requête qui relit le motif de refus dans l'historique** ([service.ts:34](server/src/service.ts:34)).

Deux autres parties techniques, nous savons les expliquer :
- les triggers qui refusent toute modification ou suppression dans `history` ([db.ts](server/src/db.ts)), vérifiés
  par les tests « historique immuable » ;
- la garde contre le 401 tardif ([api.ts:52](client/src/api.ts:52)) : une réponse ne déconnecte que si elle
  concerne le jeton encore en cours. Nous l'avons fait corriger après la relecture de T-15, puis vérifiée dans le
  navigateur.
