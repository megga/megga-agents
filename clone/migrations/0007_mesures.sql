-- Les mesures consolidées (plan 29, lot S9) : chaque instance pousse ses jours clos, la nuit, depuis ses tables mesures_workflows
-- et mesures_gestes (src/titulaire/schema.ts), en les ajoutant ligne à ligne (INSERT ... ON CONFLICT DO UPDATE SET n = n +
-- excluded.n, ...). Aucun titulaire : la zone et les dimensions de l'instance, des identifiants du catalogue et des issues ou
-- motifs d'une liste fermée, la même garde que dans l'instance (minuscules, chiffres, « . _ : - », 120 signes au plus). jour :
-- minuit UTC, en ms. Un motif absent est '', jamais NULL, pour que la clé primaire tienne. Sans fin, jamais rembobinées par un
-- retour à un instant donné. Sans rowid : la clé primaire est la table. Rejouable : une application reprise ne bute sur rien.
CREATE TABLE IF NOT EXISTS mesures_workflows (
  jour INTEGER NOT NULL,
  zone TEXT NOT NULL CHECK (length(zone) BETWEEN 1 AND 120 AND zone NOT GLOB '*[^a-z0-9._:-]*'),
  workflow TEXT NOT NULL CHECK (length(workflow) BETWEEN 1 AND 120 AND workflow NOT GLOB '*[^a-z0-9._:-]*'),
  specialiste TEXT NOT NULL DEFAULT '' CHECK (length(specialiste) <= 120 AND specialiste NOT GLOB '*[^a-z0-9._:-]*'),
  lanceur TEXT NOT NULL CHECK (length(lanceur) BETWEEN 1 AND 120 AND lanceur NOT GLOB '*[^a-z0-9._:-]*'),
  issue TEXT NOT NULL CHECK (length(issue) BETWEEN 1 AND 120 AND issue NOT GLOB '*[^a-z0-9._:-]*'),
  motif TEXT NOT NULL DEFAULT '' CHECK (length(motif) <= 120 AND motif NOT GLOB '*[^a-z0-9._:-]*'),
  n INTEGER NOT NULL DEFAULT 0,
  credits INTEGER NOT NULL DEFAULT 0,
  cout INTEGER NOT NULL DEFAULT 0,      -- en millionièmes de dollar
  duree_ms INTEGER NOT NULL DEFAULT 0,  -- une somme : avec n, la durée moyenne
  PRIMARY KEY (jour, zone, workflow, specialiste, lanceur, issue, motif)
) STRICT, WITHOUT ROWID;
-- L'application vient juste après la zone : le total du jour par application d'une zone, que lit l'alerte, suit la clé sans tri.
CREATE TABLE IF NOT EXISTS mesures_gestes (
  jour INTEGER NOT NULL,
  zone TEXT NOT NULL CHECK (length(zone) BETWEEN 1 AND 120 AND zone NOT GLOB '*[^a-z0-9._:-]*'),
  application TEXT NOT NULL CHECK (length(application) BETWEEN 1 AND 120 AND application NOT GLOB '*[^a-z0-9._:-]*'),
  geste TEXT NOT NULL CHECK (length(geste) BETWEEN 1 AND 120 AND geste NOT GLOB '*[^a-z0-9._:-]*'),
  version INTEGER NOT NULL CHECK (version >= 0),
  issue TEXT NOT NULL CHECK (length(issue) BETWEEN 1 AND 120 AND issue NOT GLOB '*[^a-z0-9._:-]*'),
  motif TEXT NOT NULL DEFAULT '' CHECK (length(motif) <= 120 AND motif NOT GLOB '*[^a-z0-9._:-]*'),
  n INTEGER NOT NULL DEFAULT 0,
  duree_ms INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (jour, zone, application, geste, version, issue, motif)
) STRICT, WITHOUT ROWID;
-- Les alertes envoyées à MEGGA (jamais au titulaire) : une par jour, zone et application au plus. La première instance qui
-- franchit le seuil pose la ligne (INSERT ... ON CONFLICT DO NOTHING RETURNING) et elle seule écrit la ligne de journal et
-- l'e-mail ; les autres trouvent la ligne et se taisent. appels, echecs : les totaux lus au moment de l'alerte ; le : en ms.
CREATE TABLE IF NOT EXISTS alertes_envoyees (
  jour INTEGER NOT NULL,
  zone TEXT NOT NULL CHECK (length(zone) BETWEEN 1 AND 120 AND zone NOT GLOB '*[^a-z0-9._:-]*'),
  application TEXT NOT NULL CHECK (length(application) BETWEEN 1 AND 120 AND application NOT GLOB '*[^a-z0-9._:-]*'),
  appels INTEGER NOT NULL,
  echecs INTEGER NOT NULL,
  le INTEGER NOT NULL,
  PRIMARY KEY (jour, zone, application)
) STRICT, WITHOUT ROWID;
