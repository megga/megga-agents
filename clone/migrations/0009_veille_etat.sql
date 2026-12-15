-- La veille d'un compte sans abonnement (E8, deuxième pièce). Les conditions, section 11 : « Après une résiliation, votre
-- compte reste ouvert sans abonnement : après 30 jours sans visite, le clone se met en veille ». `veille_le` porte l'instant
-- où la veille a été posée, et l'avis envoyé (src/porte/veille.ts) ; NULL hors de la veille.
--
-- La veille ne change rien d'autre pour le clone : sans abonnement, il attend déjà (ni crédits, ni tâches, échéances mises
-- de côté, src/titulaire/abonnement.ts). Elle sert à n'écrire qu'une fois, et à savoir qui a été prévenu.
--
-- Elle tombe à la première visite (la même écriture que `vu_le`, src/index.ts), et une veille plus ancienne que la fin
-- d'abonnement en cours (`veille_le < sans_le`) appartient à une résiliation passée : elle ne compte plus.
ALTER TABLE titulaires ADD COLUMN veille_le INTEGER;
