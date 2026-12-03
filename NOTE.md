# Note d'état du projet

## Ce qui fonctionne (couvert par des tests automatisés)
- Demande de réservation par un étudiant ou un enseignant, confirmation automatique ou mise en attente selon la ressource.
- Refus des chevauchements sur une même ressource ; créneaux bout à bout acceptés.
- Quotas de réservations actives : 2 (étudiant), 5 (enseignant). Annulation, refus et réservations terminées libèrent le quota.
- Salles de TP réservées aux enseignants.
- Validation et refus (avec motif) par le gestionnaire, uniquement sur les demandes en attente.
- Annulation par le demandeur jusqu'à 24 h avant le début.
- Historique non modifiable, garanti par la base (triggers), y compris les validations automatiques (acteur « système »).
- Cas limites : durée nulle ou négative, créneau à cheval sur minuit, changement d'heure, deux demandes simultanées, changement de rôle.
- Il reste toujours au moins un gestionnaire : personne ne peut modifier son propre rôle.
- Une demande dont le créneau a commencé ne peut plus être validée (elle peut être refusée).
- Export CSV.
- Persistance dans un fichier SQLite.

## Ce qui fonctionne mais n'est vérifié qu'à la main
- L'interface React (refonte T-12) : parcours vérifiés dans le navigateur, en largeur mobile : demande à cheval sur minuit, quota mis à jour, conflit affiché avant envoi (bouton désactivé), file « À traiter », refus avec motif, historique lisible. La logique d'heures du front (`time.ts`) est testée (16 tests) ; les composants React ne le sont pas.

## Ce qui ne fonctionne pas ou est limité
- Pas d'authentification : n'importe qui peut choisir un utilisateur (hors périmètre de l'énoncé).
- Pas de suppression ni de désactivation de ressource depuis l'interface (la colonne `active` existe en base).
- Le changement de rôle d'un utilisateur n'est pas inscrit dans l'historique (l'historique ne trace que les réservations).
- Un utilisateur rétrogradé garde des réservations au-delà de son nouveau quota ou sur des salles de TP (choix assumé, à discuter).
- Pas de motif de refus visible côté étudiant (seulement dans l'historique du gestionnaire).
- `node:sqlite` est encore expérimental dans Node 24.

## Ce qui reste à faire
- Tests du front (Vitest + Testing Library) et test de bout en bout.
- Désactivation des ressources et vue « calendrier hebdomadaire ».
- Afficher les créneaux déjà pris lors de la saisie d'une demande.
- Tracer les changements de rôle.
