-- Le paiement du clone (lot 3 de l'audit) : l'abonnement de chaque titulaire, pour la console de MEGGA et pour retrouver un
-- titulaire depuis Stripe ; les essais déjà pris, gardés après l'effacement (une empreinte, jamais une adresse ni une carte).
ALTER TABLE titulaires ADD COLUMN abonnement TEXT;  -- l'abonnement chez Stripe (sub_…)
ALTER TABLE titulaires ADD COLUMN statut TEXT;      -- sans, essai, actif, impaye, pause, offert ; NULL : né avant le paiement
ALTER TABLE titulaires ADD COLUMN stripe_mode TEXT; -- test, reel : le mode de Stripe du client et de l'abonnement (un id de test ne vaut rien en réel)
CREATE INDEX titulaires_stripe_client ON titulaires (stripe_client);
CREATE INDEX titulaires_statut ON titulaires (statut);
-- Un essai par personne : l'empreinte de l'adresse (HMAC, la même que l'annuaire) et celle de la carte (HMAC de l'empreinte
-- donnée par Stripe). Une ligne n'est jamais effacée : c'est ce qui empêche un second essai après un effacement.
CREATE TABLE essais (
  empreinte TEXT NOT NULL,
  genre TEXT NOT NULL,                -- courriel, carte
  titulaire TEXT NOT NULL,            -- l'identifiant opaque de celui qui l'a pris (un autre titulaire n'a plus d'essai)
  mode TEXT NOT NULL,                 -- test, reel : un essai pris en test n'empêche pas un vrai essai
  le INTEGER NOT NULL,
  PRIMARY KEY (empreinte, mode)
);
CREATE INDEX essais_mois ON essais (mode, genre, le);
