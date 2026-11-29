-- Le parrainage des titulaires (docs/parrainage.md) : qui a parrainé qui, l'état, les dates. Des identifiants opaques
-- seulement, jamais un nom ni un courriel.
CREATE TABLE parrainage_codes (
  code TEXT PRIMARY KEY,
  titulaire TEXT NOT NULL,
  actif INTEGER NOT NULL DEFAULT 1,     -- 0 : changé par le titulaire ou suspendu par MEGGA
  suspendu INTEGER NOT NULL DEFAULT 0,  -- 1 : suspendu par MEGGA (le titulaire ne peut pas en créer un autre)
  cree_le INTEGER NOT NULL
);
CREATE INDEX parrainage_codes_titulaire ON parrainage_codes (titulaire, actif);
CREATE TABLE parrainages (
  filleul TEXT PRIMARY KEY,             -- un filleul, un parrain
  parrain TEXT,                         -- NULL : parrain effacé depuis
  code TEXT NOT NULL,
  etat TEXT NOT NULL DEFAULT 'inscrit', -- inscrit, recompense, plafond, refuse
  motif TEXT,                           -- meme_client, megga
  cree_le INTEGER NOT NULL,
  paye_le INTEGER,
  verse_filleul INTEGER NOT NULL DEFAULT 0,
  verse_parrain INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX parrainages_parrain ON parrainages (parrain, etat, paye_le);
