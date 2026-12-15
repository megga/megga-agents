-- Depuis quand un compte est sans abonnement (lot de la veille et de l'effacement, E8 et E9). Les conditions, section 11 :
-- « Après une résiliation, votre compte reste ouvert sans abonnement : après 30 jours sans visite, le clone se met en
-- veille ; au bout de 11 mois, nous vous écrivons ; au bout de 12 mois sans retour, tout est effacé. » Les onze et douze
-- mois se comptent donc depuis la FIN D'UN ABONNEMENT, et non depuis la naissance du compte : un compte créé en mode
-- payant naît `statut = 'sans'` sans avoir jamais été abonné, et rien dans les conditions ne prévoit de l'effacer.
--
-- D'où l'invariant que le code tient : `sans_le` porte l'instant où un abonnement a pris fin, et rien d'autre. Il est
-- NULL pour un compte abonné, NULL pour un compte qui n'a jamais été abonné, et remis à NULL dès qu'un abonnement
-- reprend. En millisecondes, comme `cree_le` et `vu_le`.
--
-- Aucune reprise pour les comptes déjà sans abonnement : leur date de résiliation n'a jamais été mesurée, et personne ne
-- doit être effacé sur une durée qu'on ne connaît pas. Ils restent donc hors du moteur tant que leur date n'est pas
-- retrouvée ailleurs : Stripe la connaît, par l'abonnement que `titulaires.abonnement` garde.
ALTER TABLE titulaires ADD COLUMN sans_le INTEGER;
CREATE INDEX titulaires_sans_le ON titulaires (sans_le) WHERE sans_le IS NOT NULL;
