-- La base de routage des entreprises (plan 26.E, section 6, docs/clone-agent/31-plan-entreprises.md) : qui peut entrer, par
-- quel canal ou quelle clé, et ce que MEGGA compte et note. Aucun texte, aucune donnée d'un client d'une entreprise.
-- Les heures sont en millisecondes ; un jour est son minuit UTC. Rejouable : chaque CREATE porte IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS entreprises (
  id TEXT PRIMARY KEY CHECK (length(id) BETWEEN 2 AND 63 AND id GLOB '[a-z0-9]*' AND id NOT GLOB '*[^a-z0-9-]*' AND length(CAST(id AS BLOB)) = length(id)),
  zone TEXT NOT NULL CHECK (length(zone) BETWEEN 1 AND 20 AND zone NOT GLOB '*[^a-z-]*' AND length(CAST(zone AS BLOB)) = length(zone)),
  etat TEXT NOT NULL DEFAULT 'essai' CHECK (etat IN ('essai', 'ouvert', 'coupe', 'efface')),
  avant TEXT CHECK (avant IN ('essai', 'ouvert')),
  epoque INTEGER NOT NULL DEFAULT 1 CHECK (epoque >= 1),
  cree_le INTEGER NOT NULL,
  efface_le INTEGER,
  efface_etape TEXT CHECK (efface_etape IS NULL OR (length(efface_etape) BETWEEN 1 AND 40 AND efface_etape NOT GLOB '*[^a-z_]*' AND length(CAST(efface_etape AS BLOB)) = length(efface_etape))),
  CHECK ((etat = 'coupe') = (avant IS NOT NULL)),
  CHECK ((etat = 'efface') = (efface_le IS NOT NULL)),
  CHECK (efface_etape IS NULL OR etat = 'efface')
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS canaux (
  canal TEXT NOT NULL CHECK (length(canal) BETWEEN 1 AND 20 AND canal NOT GLOB '*[^a-z_]*' AND length(CAST(canal AS BLOB)) = length(canal)),
  identifiant TEXT NOT NULL CHECK (length(identifiant) BETWEEN 1 AND 64 AND identifiant NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(identifiant AS BLOB)) = length(identifiant)),
  entreprise TEXT NOT NULL REFERENCES entreprises (id),
  cree_le INTEGER NOT NULL,
  PRIMARY KEY (canal, identifiant)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS canaux_entreprise ON canaux (entreprise);

CREATE TABLE IF NOT EXISTS cles (
  empreinte TEXT PRIMARY KEY CHECK (length(empreinte) = 64 AND empreinte NOT GLOB '*[^0-9a-f]*' AND length(CAST(empreinte AS BLOB)) = 64),
  entreprise TEXT NOT NULL REFERENCES entreprises (id),
  portee TEXT NOT NULL CHECK (length(portee) BETWEEN 1 AND 20 AND portee NOT GLOB '*[^a-z_]*' AND length(CAST(portee AS BLOB)) = length(portee)),
  version INTEGER NOT NULL CHECK (version >= 1),
  cree_le INTEGER NOT NULL,
  retiree_le INTEGER
) STRICT, WITHOUT ROWID;
CREATE UNIQUE INDEX IF NOT EXISTS cles_version ON cles (entreprise, portee, version);

CREATE TABLE IF NOT EXISTS mesures (
  jour INTEGER NOT NULL CHECK (jour >= 0 AND jour % 86400000 = 0),
  entreprise TEXT NOT NULL REFERENCES entreprises (id),
  canal TEXT NOT NULL DEFAULT '' CHECK (length(canal) <= 20 AND canal NOT GLOB '*[^a-z_]*' AND length(CAST(canal AS BLOB)) = length(canal)),
  issue TEXT NOT NULL CHECK (length(issue) BETWEEN 1 AND 40 AND issue NOT GLOB '*[^a-z_]*' AND length(CAST(issue AS BLOB)) = length(issue)),
  n INTEGER NOT NULL CHECK (n >= 0),
  PRIMARY KEY (jour, entreprise, canal, issue)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS refus_porte (
  jour INTEGER NOT NULL CHECK (jour >= 0 AND jour % 86400000 = 0),
  motif TEXT NOT NULL CHECK (length(motif) BETWEEN 1 AND 40 AND motif NOT GLOB '*[^a-z_]*' AND length(CAST(motif AS BLOB)) = length(motif)),
  n INTEGER NOT NULL CHECK (n >= 0),
  PRIMARY KEY (jour, motif)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS actes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entreprise TEXT NOT NULL REFERENCES entreprises (id),
  acte TEXT NOT NULL CHECK (length(acte) BETWEEN 1 AND 40 AND acte NOT GLOB '*[^a-z_]*' AND length(CAST(acte AS BLOB)) = length(acte)),
  operateur TEXT NOT NULL CHECK (length(operateur) BETWEEN 1 AND 64 AND operateur NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(operateur AS BLOB)) = length(operateur)),
  portee TEXT CHECK (portee IS NULL OR (length(portee) BETWEEN 1 AND 20 AND portee NOT GLOB '*[^a-z_]*' AND length(CAST(portee AS BLOB)) = length(portee))),
  le INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS actes_entreprise ON actes (entreprise);
