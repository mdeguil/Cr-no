# Tester l'application

Ce document sert à vérifier l'application, à la main et automatiquement : comptes de test, remise à zéro,
scénarios par rôle avec le résultat attendu, et appels directs à l'API.

## 1. Comptes de test

> Comptes **fictifs de démonstration**. Ces mots de passe ne protègent rien de réel et ne doivent servir nulle part ailleurs.
> Le serveur ne leur donne un mot de passe que si `SEED_DEMO=1` est écrit dans `server/.env` (voir section 2) :
> jamais par défaut, pour qu'un déploiement mal configuré n'ait pas de mot de passe public.

| Identifiant | Mot de passe | Nom affiché | Rôle | Ce qu'il peut faire |
|---|---|---|---|---|
| `alice` | `Alice-2026!` | Alice (étudiante) | Étudiant·e | Réserver (2 réservations actives au plus), annuler les siennes |
| `bob` | `Bob-2026!` | Bob (étudiant) | Étudiant·e | Idem ; utile pour tester un conflit avec Alice |
| `martin` | `Martin-2026!` | Mme Martin (enseignante) | Enseignant·e | Réserver (5 au plus), y compris la Salle TP Réseau |
| `durand` | `Durand-2026!` | M. Durand (gestionnaire) | Gestionnaire | Valider ou refuser, gérer les ressources et les rôles, historique, export CSV |

L'identifiant ne tient pas compte des majuscules ni des espaces autour (`Durand` fonctionne). Le mot de passe, si.

Ressources de démonstration :

| Ressource | Type | Validation | Accès |
|---|---|---|---|
| Salle A101 | salle | confirmée immédiatement | tous |
| Salle TP Réseau | salle | sur validation | enseignants seulement |
| Amphi 1 | salle | sur validation | tous |
| Vidéoprojecteur | matériel | confirmée immédiatement | tous |

**Base existante.** Si `server/reservations.db` date d'avant l'authentification, ses colonnes sont migrées au démarrage.
Avec `SEED_DEMO=1`, les comptes dont le nom est **exactement** celui de la démo (« Alice (étudiante) »…) reçoivent
leur identifiant **en gardant leur id, leur rôle actuel et leurs réservations**. Sans `SEED_DEMO=1`, aucun identifiant n'est posé.
Un compte qui a déjà un identifiant n'est jamais modifié (son mot de passe n'est pas écrasé). Aucun compte n'est **créé** :
un compte renommé ou supprimé ne revient pas au redémarrage.

## 2. Préparer l'environnement

```powershell
npm install
```

Copier `server/.env.example` en `server/.env`. Ce fichier contient :
- `SEED_DEMO=1` : **indispensable pour se connecter avec les comptes de test**. Sans lui, le serveur démarre en
  prévenant « Aucun compte ne peut se connecter ».
- `JWT_SECRET` : à remplacer par une clé aléatoire d'au moins 32 caractères, par exemple celle-ci :

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Si la ligne `JWT_SECRET` est absente, le serveur génère une clé au démarrage et l'annonce : tout redémarrage déconnecte alors tout le monde.
Une clé trop courte (dont la valeur d'exemple laissée telle quelle) empêche le serveur de démarrer.

Lancer l'application dans deux terminaux, puis ouvrir http://localhost:5173 :

```powershell
npm run dev:server
```

```powershell
npm run dev:client
```

**Remettre la démo à zéro** : arrêter le serveur, supprimer `server/reservations.db` ainsi que les fichiers
`reservations.db-shm` et `reservations.db-wal` à côté, puis relancer. La base est recréée avec les comptes ci-dessus.

## 3. Tests automatisés

```powershell
npm test
```

145 tests (Vitest), serveur puis client. Ils ne touchent jamais `reservations.db` : chaque test part d'une base en mémoire.

| Fichier | Tests | Ce qui est vérifié |
|---|---|---|
| `server/test/rules.test.ts` | 15 | Règles pures : chevauchement `[début, fin[`, durée, dates avec fuseau, délai d'annulation, quota par rôle (2, 5, 0), droit de réserver (pas le gestionnaire) |
| `server/test/service.test.ts` | 40 | Cas d'usage avec horloge figée : quotas, rôles, validation, annulation, historique immuable, demandes simultanées, motif de refus visible par le demandeur |
| `server/test/api.test.ts` | 13 | Codes HTTP des routes métier (201, 400, 401, 403, 404, 409), export CSV, `GET /api/me` (profil, quota, réservations actives), `GET /api/resources/:id/busy` (créneaux sans l'identité des autres), motif de refus (renvoyé, absent, tronqué à 200 caractères) ; chaque test prépare ses propres données |
| `server/test/auth.test.ts` | 25 | Mots de passe (scrypt, hash corrompu), jetons (expiration à 2 h pile, falsifié, `alg: none`, autre clé), connexion, corps trop gros (413), routes protégées, migration des comptes existants sans en créer |
| `client/test/time.test.ts` | 39 | Heures locales → ISO (dont décalages négatifs et à la demi-heure), lendemain, changement d'heure, mêmes limites que le serveur, formats d'affichage (jour, heure, durée, créneau sur deux jours), date du jour sur horloge simulée (fuseau Europe/Paris) |
| `client/test/resources.test.ts` | 5 | Ressources confirmées sans validation (actives seulement, tri à la française) et liste en français « A, B et C » |
| `client/test/autoRefresh.test.ts` | 8 | Rechargement automatique sur horloge simulée : toutes les 30 s si la page est visible, aucun si elle est cachée, immédiat au retour (visibilité, focus), pas de doublon à moins de 2 s, arrêt complet |

Lancer un seul fichier : `npx vitest run test/auth.test.ts` depuis `server/`.

## 4. Scénarios manuels

Partir de la démo remise à zéro, puis suivre les scénarios **dans l'ordre du document** : certains reprennent ce que
les précédents ont créé (quota d'Alice, demandes en attente pour le gestionnaire). « Demain » désigne n'importe quelle
date à plus de 24 h. Les identifiants (C-1, E-1…) servent à signaler un écart, par exemple dans une issue.

### Connexion et session

| # | Étapes | Résultat attendu |
|---|---|---|
| C-1 | Ouvrir l'application | Écran « Connexion ». Aucune donnée affichée avant de se connecter |
| C-2 | `alice` avec un mauvais mot de passe | « Identifiant ou mot de passe incorrect », le champ mot de passe est vidé |
| C-3 | `personne` / `Alice-2026!` (compte inexistant) | Exactement le même message qu'en C-2 : on ne peut pas savoir quels comptes existent |
| C-4 | `alice` / `Alice-2026!` | Page « Réserver », nom et rôle en haut à droite |
| C-5 | Cliquer « Afficher » dans le champ mot de passe | Le mot de passe apparaît en clair ; « Masquer » le recache |
| C-6 | Connecté, cliquer « Se déconnecter » | Retour à « Connexion », sans message d'erreur |
| C-7 | Connecté, fermer l'onglet puis rouvrir l'adresse | Il faut se reconnecter (jeton gardé dans `sessionStorage`, effacé avec l'onglet) |
| C-8 | Connecté, dans les outils de développement (Application → Session Storage) modifier `reservations.token`, puis recharger | Retour à « Connexion » avec « Votre session a expiré. Reconnectez-vous pour continuer. » |
| C-9 | Rester connecté plus de 2 h, puis agir | Même message qu'en C-8 : le jeton expire après 2 h |

### Étudiant (`alice`, `bob`)

| # | Étapes | Résultat attendu |
|---|---|---|
| E-1 | Alice : lister les ressources | Salle A101, Amphi 1, Vidéoprojecteur. La Salle TP Réseau n'apparaît pas (enseignants seulement) |
| E-2 | Alice : saisir un début et une fin identiques, puis plus de 12 h, puis un créneau dans le passé | À chaque fois un message explicatif et le bouton désactivé ; rien n'est créé |
| E-3 | Alice : Salle A101, demain 09:00 → 10:00, Réserver | Réservation **confirmée** immédiatement ; « Encore 1 réservation possible » |
| E-4 | Alice : Amphi 1, demain 14:00 → 16:00 | Réservation **en attente** de validation ; quota épuisé (2/2) |
| E-5 | Alice : tenter une 3e réservation | Bouton désactivé : « Vous avez déjà 2 réservations en cours, le maximum pour votre rôle… » (l'API répond 409 `quota_exceeded`) |
| E-6 | Bob : Salle A101, demain 09:30 → 10:30 | La réglette montre le créneau d'Alice (hachuré, sans son nom), le conflit est signalé et le bouton est désactivé |
| E-7 | Bob : Salle A101, demain 10:00 → 11:00 | Accepté : un créneau qui commence à la fin d'un autre ne le chevauche pas |
| E-8 | Alice : Mes réservations, annuler la réservation de E-3 | Statut « Annulée », une réservation de nouveau possible (1/2) |
| E-9 | Alice : Vidéoprojecteur, demain 23:00 → 01:00 | Indiqué comme se terminant le lendemain, durée 2 h, accepté (2/2) |
| E-10 | Alice : annuler la réservation de E-9 | Statut « Annulée » (1/2) |
| E-11 | Alice : Salle A101, aujourd'hui dans 2 h, pour 1 h | Accepté (2/2), mais le bouton « Annuler » n'est pas proposé : moins de 24 h avant le début |
| E-12 | Alice : exporter en CSV depuis Mes réservations | Fichier `reservations.csv` avec ses seules réservations |

### Enseignant (`martin`)

| # | Étapes | Résultat attendu |
|---|---|---|
| P-1 | Lister les ressources | La Salle TP Réseau apparaît |
| P-2 | Salle TP Réseau, demain 08:00 → 10:00 | **En attente** de validation |
| P-3 | Enchaîner des réservations | 5 réservations actives au plus |

### Gestionnaire (`durand`)

| # | Étapes | Résultat attendu |
|---|---|---|
| G-1 | Se connecter | Page « À traiter » avec les demandes en attente (après E-4 et P-2 : deux demandes). En dessous : « Les réservations de Salle A101 et Vidéoprojecteur sont confirmées sans validation », avec un lien vers Réservations. Pas d'onglet « Réserver » : le gestionnaire valide, il ne réserve pas |
| G-2 | Valider la demande de Mme Martin | Elle passe « Confirmée » ; côté Martin, après rechargement, aussi |
| G-3 | Refuser la demande d'Alice avec un motif | Elle passe « Refusée » ; le motif figure dans l'Historique, et chez Alice (Mes réservations, après rechargement) sous « Motif du refus ». Sans motif : « Refusée sans motif précisé. » |
| G-4 | Onglet Utilisateurs : passer Bob en Enseignant·e | Bob, **sans se reconnecter**, voit au rechargement suivant son nouveau rôle, un quota de 5 et la Salle TP Réseau (le rôle est relu en base à chaque requête) |
| G-5 | Onglet Utilisateurs : sa propre ligne | Pas de sélecteur : on ne peut pas changer son propre rôle, il reste toujours un gestionnaire |
| G-6 | Onglet Ressources : ajouter « Salle B204 » | Elle apparaît dans la liste et chez les étudiants. Un nom déjà pris est refusé |
| G-7 | Onglet Historique | Chaque demande, validation (y compris automatique, acteur « système »), refus et annulation, dans l'ordre |
| G-8 | Onglet Réservations : Exporter en CSV | Toutes les réservations, de tous les utilisateurs |
| G-9 | Durand connecté sur « À traiter » ; dans un **autre navigateur** (ou une fenêtre privée), Alice demande l'Amphi 1 dans plus de 24 h. Ne pas recharger la page de Durand | La demande apparaît chez Durand en 30 s au plus, ou tout de suite en revenant sur sa fenêtre ; le compteur « À traiter » augmente. Une demande sur Salle A101 ou Vidéoprojecteur n'y apparaît pas (confirmée sans validation) |

## 5. Appels directs à l'API

Exemples en PowerShell (`Invoke-RestMethod`). Toutes les routes, sauf la connexion, exigent l'en-tête
`Authorization: Bearer <jeton>`.

```powershell
$api = 'http://localhost:3001/api'
$r = Invoke-RestMethod -Method Post -Uri "$api/auth/login" -ContentType 'application/json' -Body '{"login":"alice","password":"Alice-2026!"}'
$h = @{ Authorization = "Bearer $($r.token)" }
Invoke-RestMethod -Uri "$api/me" -Headers $h
```

Réponse attendue de `/me` : le profil d'Alice, `quota` 2 et `active` (le nombre de réservations actives).

```powershell
$body = '{"resourceId":1,"start":"2027-01-15T09:00:00+01:00","end":"2027-01-15T10:00:00+01:00"}'
Invoke-RestMethod -Method Post -Uri "$api/reservations" -Headers $h -ContentType 'application/json' -Body $body
```

Les dates doivent porter leur fuseau (`+01:00` ou `Z`) : sans fuseau, la réponse est 400.

| Appel | Code attendu | `error` |
|---|---|---|
| `POST /auth/login` avec un mauvais mot de passe ou un compte inconnu | 401 | `invalid_credentials` |
| `POST /auth/login` sans `login` ou sans `password` | 400 | `invalid_input` |
| N'importe quelle route sans en-tête `Authorization`, ou avec un jeton faux ou expiré | 401 | `unauthenticated` |
| L'ancien en-tête `X-User-Id` seul | 401 | `unauthenticated` |
| `GET /users` ou `GET /history` avec le jeton d'Alice | 403 | `forbidden` |
| `POST /reservations` sur un créneau déjà pris | 409 | `overlap` |
| `POST /reservations` au-delà du quota | 409 | `quota_exceeded` |
| `POST /reservations/:id/cancel` à moins de 24 h | 409 | `too_late` |
| `PUT /users/4/role` avec `{"role":"student"}`, par Durand lui-même (sans rôle valide : 400 `invalid_role`) | 409 | `own_role` |

Avec PowerShell, une réponse d'erreur lève une exception ; le code se lit dans `$_.Exception.Response.StatusCode`.

## 6. Limites connues à garder en tête pendant les tests

- Pas de limitation du nombre de tentatives de connexion : un mot de passe peut être essayé en boucle.
- Le hachage scrypt bloque le serveur quelques dizaines de millisecondes par tentative (non mesuré) : une rafale de connexions le ralentit pour tout le monde.
- Se déconnecter efface le jeton du navigateur, mais le serveur ne garde pas de liste de jetons révoqués :
  un jeton copié ailleurs resterait valable jusqu'à son expiration (2 h).
- Pas de création de compte ni de changement de mot de passe depuis l'interface.
- Pas de temps réel : une demande d'un autre compte apparaît au prochain rechargement automatique (30 s au plus, ou au retour sur la page).
- Les composants React ne sont pas testés automatiquement : les scénarios ci-dessus servent de recette.
