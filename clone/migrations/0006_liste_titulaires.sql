-- La grille des clones de la console de MEGGA (décision de Julien du 06.12.2026, docs/clone-agent/10-console.md) : une page
-- de 9 titulaires, du plus récent au plus ancien, filtrée par état, offre et date d'inscription. L'index donne l'ordre
-- (cree_le, id) sans tri, et compte les inscrits d'une période sans lire la table.
CREATE INDEX titulaires_etat_cree ON titulaires (etat, cree_le, id);
