# Note d'état du projet

## Ce qui fonctionne (couvert par des tests automatisés)
- Demande de réservation par un étudiant ou un enseignant, confirmation automatique ou mise en attente selon la ressource.
- Refus des chevauchements sur une même ressource ; créneaux bout à bout acceptés.
- Quotas de réservations actives : 2 (étudiant), 5 (enseignant). Annulation, refus et réservations terminées libèrent le quota.
- Salles de TP réservées aux enseignants.
- Validation et refus (avec motif) par le gestionnaire, uniquement sur les demandes en attente. Le demandeur voit le motif du refus (lu dans l'historique).
- Annulation par le demandeur jusqu'à 24 h avant le début.
- Historique non modifiable, garanti par la base (triggers), y compris les validations automatiques (acteur « système »).
- Cas limites : durée nulle ou négative, créneau à cheval sur minuit, changement d'heure, deux demandes simultanées, changement de rôle.
- Il reste toujours au moins un gestionnaire : personne ne peut modifier son propre rôle.
- Une demande dont le créneau a commencé ne peut plus être validée (elle peut être refusée).
- Export CSV.
- Persistance dans un fichier SQLite.
- Authentification par identifiant et mot de passe (scrypt) et jeton JWT de 2 h ; toutes les routes sauf la connexion sont protégées ; rôle relu en base à chaque requête ; comptes et rôles existants conservés par la migration.

## Ce qui fonctionne mais n'est vérifié qu'à la main
- L'écran de connexion (T-15) : erreur générique, retour à la connexion quand le jeton est refusé, déconnexion, vérifiés dans le navigateur. Scénarios de recette dans `TESTS.md`.
- L'interface React (refonte T-12) : parcours vérifiés dans le navigateur, en largeur mobile : demande à cheval sur minuit, quota mis à jour, conflit affiché avant envoi (bouton désactivé), file « À traiter », refus avec motif, historique lisible. La logique d'heures et les formats d'affichage du front (`time.ts`, 39 tests) et la liste des ressources confirmées sans validation (`resources.ts`, 5 tests) sont testés ; les composants React ne le sont pas.

## Ce qui ne fonctionne pas ou est limité
- Pas de limitation des tentatives de connexion (un mot de passe peut être essayé en boucle). Le hachage scrypt est synchrone : une rafale de connexions ralentit tout le serveur.
- Pas de révocation côté serveur : se déconnecter efface le jeton du navigateur, mais un jeton copié reste valable jusqu'à son expiration (2 h).
- Pas de création de compte ni de changement de mot de passe : seuls les comptes de démonstration ont un mot de passe.
- Pas de temps réel : l'interface se recharge toutes les 30 s et au retour sur la page (T-25). Une demande peut donc mettre jusqu'à 30 s à apparaître chez le gestionnaire.
- Jeton lisible par le JavaScript de la page (`sessionStorage`) : une faille XSS permettrait de le voler. React échappe le texte affiché, mais un cookie `HttpOnly` serait plus sûr.
- Pas de suppression ni de désactivation de ressource depuis l'interface (la colonne `active` existe en base).
- Le changement de rôle d'un utilisateur n'est pas inscrit dans l'historique (l'historique ne trace que les réservations).
- Un utilisateur rétrogradé garde des réservations au-delà de son nouveau quota ou sur des salles de TP (choix assumé, à discuter).
- `node:sqlite` est encore expérimental dans Node 24.

## Ce qui reste à faire
- Tests du front (Vitest + Testing Library) et test de bout en bout.
- Désactivation des ressources et vue « calendrier hebdomadaire ».
- Tracer les changements de rôle.
- Limiter les tentatives de connexion, permettre de changer son mot de passe, créer des comptes depuis l'interface.
