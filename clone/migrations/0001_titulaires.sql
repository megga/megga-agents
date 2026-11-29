-- L'annuaire des titulaires : de quoi router, compter et facturer, sans aucune donnée personnelle lisible.
CREATE TABLE titulaires (
  id TEXT PRIMARY KEY,                       -- identifiant opaque, tiré au hasard
  empreinte_courriel TEXT NOT NULL UNIQUE,   -- HMAC du courriel (clé de MEGGA) : retrouver un compte sans le lire
  pays TEXT NOT NULL,                        -- code ISO à deux lettres
  zone TEXT NOT NULL,                        -- europe, etats-unis
  offre TEXT NOT NULL DEFAULT 'free',
  etat TEXT NOT NULL DEFAULT 'actif',        -- actif, efface
  stripe_client TEXT,
  cree_le INTEGER NOT NULL
);
CREATE INDEX titulaires_offre ON titulaires (offre, cree_le);
