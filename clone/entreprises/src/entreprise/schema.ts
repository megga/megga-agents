// La base d'une entreprise (plan 26.E, section 6, docs/clone-agent/31-plan-entreprises.md) : une par entreprise, dans son
// instance. Les colonnes « _c » sont chiffrées avec la clé de l'entreprise (magasin.ts), les colonnes « _e » sont des
// empreintes HMAC-SHA256 tirées avec une clé qui lui est propre. Toute autre colonne de texte a une forme ou une liste.
//
// Le schéma est rejoué à chaque réveil. Un changement n'ajoute que : une table, un index, une colonne nullable ou avec une
// valeur par défaut, par VERSION_SCHEMA et une ligne de MIGRATIONS.

export const VERSION_SCHEMA = 2;
/** La clé d'une réponse de l'équipe, qui la reconnaît quand elle revient (main.ts). */
const REJEU = "rejeu TEXT CHECK (rejeu IS NULL OR (length(rejeu) BETWEEN 16 AND 64 AND rejeu NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(rejeu AS BLOB)) = length(rejeu)))";
/** Les migrations, par version : passées d'un bloc, tout ou rien (instance.ts). Une colonne ajoutée ici est aussi dans SCHEMA. */
export const MIGRATIONS: Record<number, string[]> = {
  2: [`ALTER TABLE messages ADD COLUMN ${REJEU}`],
};

/** Passer d'une version à une autre. À jouer entre SCHEMA et INDEX : un index peut porter sur une colonne ajoutée ici. */
export function migrer(sql: SqlStorage, depuis: number, jusqua = VERSION_SCHEMA, migrations = MIGRATIONS): void {
  for (let n = depuis + 1; n <= jusqua; n++)
    for (const q of migrations[n] ?? []) {
      // Une table née après cette version a déjà toutes ses colonnes, par SCHEMA : l'ajout est passé, jamais une instance bloquée.
      const ajout = q.match(/^ALTER TABLE (\w+) ADD COLUMN (\w+)/);
      if (ajout && sql.exec("SELECT 1 FROM pragma_table_info(?) WHERE name = ?", ajout[1], ajout[2]).toArray().length) continue;
      sql.exec(q);
    }
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS reglages (
  cle TEXT PRIMARY KEY CHECK (length(cle) BETWEEN 1 AND 40 AND cle NOT GLOB '*[^a-z_]*' AND length(CAST(cle AS BLOB)) = length(cle)),
  valeur TEXT NOT NULL CHECK (length(valeur) BETWEEN 1 AND 4000 AND valeur NOT GLOB '*[^!-~]*' AND length(CAST(valeur AS BLOB)) = length(valeur))
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS config (
  version INTEGER PRIMARY KEY CHECK (version >= 1),
  contenu_c TEXT NOT NULL,
  posee_le INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS cles_echange (
  sens TEXT NOT NULL CHECK (sens IN ('recu', 'emis')),
  portee TEXT NOT NULL DEFAULT '' CHECK (length(portee) <= 20 AND portee NOT GLOB '*[^a-z_]*' AND length(CAST(portee AS BLOB)) = length(portee)),
  version INTEGER NOT NULL CHECK (version >= 1),
  secret_c TEXT NOT NULL,
  cle_c TEXT,
  cree_le INTEGER NOT NULL,
  PRIMARY KEY (sens, portee, version),
  CHECK ((sens = 'emis') = (portee = '')),
  CHECK ((sens = 'emis') = (cle_c IS NOT NULL))
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS comptes_canal (
  canal TEXT NOT NULL CHECK (length(canal) BETWEEN 1 AND 20 AND canal NOT GLOB '*[^a-z_]*' AND length(CAST(canal AS BLOB)) = length(canal)),
  compte TEXT NOT NULL CHECK (length(compte) BETWEEN 1 AND 64 AND compte NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(compte AS BLOB)) = length(compte)),
  jeton_c TEXT NOT NULL,
  jeton_expire_le INTEGER,
  etat TEXT CHECK (etat IS NULL OR (length(etat) BETWEEN 1 AND 40 AND etat NOT GLOB '*[^a-z_]*' AND length(CAST(etat AS BLOB)) = length(etat))),
  lu_le INTEGER,
  cree_le INTEGER NOT NULL,
  PRIMARY KEY (canal, compte),
  CHECK ((etat IS NULL) = (lu_le IS NULL))
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS modeles_canal (
  canal TEXT NOT NULL CHECK (length(canal) BETWEEN 1 AND 20 AND canal NOT GLOB '*[^a-z_]*' AND length(CAST(canal AS BLOB)) = length(canal)),
  compte TEXT NOT NULL CHECK (length(compte) BETWEEN 1 AND 64 AND compte NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(compte AS BLOB)) = length(compte)),
  nom TEXT NOT NULL CHECK (length(nom) BETWEEN 1 AND 512 AND nom NOT GLOB '*[^a-z0-9_]*' AND length(CAST(nom AS BLOB)) = length(nom)),
  langue TEXT NOT NULL CHECK (length(langue) BETWEEN 2 AND 15 AND langue NOT GLOB '*[^A-Za-z_-]*' AND length(CAST(langue AS BLOB)) = length(langue)),
  categorie TEXT NOT NULL CHECK (length(categorie) BETWEEN 1 AND 40 AND categorie NOT GLOB '*[^a-z_]*' AND length(CAST(categorie AS BLOB)) = length(categorie)),
  etat TEXT NOT NULL CHECK (length(etat) BETWEEN 1 AND 40 AND etat NOT GLOB '*[^a-z_]*' AND length(CAST(etat AS BLOB)) = length(etat)),
  lu_le INTEGER NOT NULL,
  PRIMARY KEY (canal, compte, nom, langue)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS serveurs (
  role TEXT PRIMARY KEY CHECK (length(role) BETWEEN 1 AND 40 AND role NOT GLOB '*[^a-z]*' AND length(CAST(role AS BLOB)) = length(role)),
  etat TEXT NOT NULL DEFAULT 'actif' CHECK (etat IN ('actif', 'pause')),
  empreinte TEXT NOT NULL CHECK (length(empreinte) = 64 AND empreinte NOT GLOB '*[^0-9a-f]*' AND length(CAST(empreinte AS BLOB)) = 64),
  attente TEXT CHECK (attente IS NULL OR (length(attente) = 64 AND attente NOT GLOB '*[^0-9a-f]*' AND length(CAST(attente AS BLOB)) = 64)),
  ajouts INTEGER NOT NULL DEFAULT 0 CHECK (ajouts IN (0, 1)),
  echecs INTEGER NOT NULL DEFAULT 0 CHECK (echecs >= 0),
  repos_jusqu_a INTEGER,
  cree_le INTEGER NOT NULL,
  maj_le INTEGER NOT NULL,
  CHECK (ajouts = 0 OR (attente IS NOT NULL AND etat = 'actif')),
  CHECK (etat = 'actif' OR attente IS NOT NULL)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS serveur_outils (
  role TEXT NOT NULL CHECK (length(role) BETWEEN 1 AND 40 AND role NOT GLOB '*[^a-z]*' AND length(CAST(role AS BLOB)) = length(role)),
  liste TEXT NOT NULL CHECK (liste IN ('gardee', 'attente')),
  geste TEXT NOT NULL CHECK (length(geste) BETWEEN 1 AND 64 AND geste NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(geste AS BLOB)) = length(geste)),
  outil_c TEXT NOT NULL,
  lecture INTEGER NOT NULL DEFAULT 0 CHECK (lecture IN (0, 1)),
  PRIMARY KEY (role, liste, geste),
  CHECK (length(role) + length(geste) <= 60),
  CHECK (lecture = 0 OR liste = 'gardee')
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS personnes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  canal TEXT NOT NULL CHECK (length(canal) BETWEEN 1 AND 20 AND canal NOT GLOB '*[^a-z_]*' AND length(CAST(canal AS BLOB)) = length(canal)),
  identifiant_e TEXT NOT NULL CHECK (length(identifiant_e) = 64 AND identifiant_e NOT GLOB '*[^0-9a-f]*' AND length(CAST(identifiant_e AS BLOB)) = 64),
  identifiant_c TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'visiteur' CHECK (length(role) BETWEEN 1 AND 40 AND role NOT GLOB '*[^a-z_]*' AND length(CAST(role AS BLOB)) = length(role)),
  nom_c TEXT,
  langue TEXT CHECK (langue IS NULL OR (length(langue) BETWEEN 2 AND 15 AND langue NOT GLOB '*[^A-Za-z_-]*' AND length(CAST(langue AS BLOB)) = length(langue))),
  lu_rang INTEGER NOT NULL DEFAULT 0 CHECK (lu_rang >= 0),
  cree_le INTEGER NOT NULL,
  vu_le INTEGER,
  CHECK (role IN ('visiteur', 'bloque') OR canal = 'whatsapp')
) STRICT;

CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  personne INTEGER NOT NULL,
  compte TEXT NOT NULL DEFAULT '' CHECK (length(compte) <= 64 AND compte NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(compte AS BLOB)) = length(compte)),
  etat TEXT NOT NULL DEFAULT 'agent' CHECK (etat IN ('agent', 'a_repondre', 'humain', 'close')),
  main_raison TEXT CHECK (main_raison IS NULL OR (length(main_raison) BETWEEN 1 AND 40 AND main_raison NOT GLOB '*[^a-z_]*' AND length(CAST(main_raison AS BLOB)) = length(main_raison))),
  main_par TEXT CHECK (main_par IS NULL OR (length(main_par) BETWEEN 1 AND 64 AND main_par NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(main_par AS BLOB)) = length(main_par))),
  main_le INTEGER,
  reprise_le INTEGER,
  mention_due INTEGER NOT NULL DEFAULT 1 CHECK (mention_due IN (0, 1)),
  ouverte_le INTEGER NOT NULL,
  entrant_le INTEGER,
  dernier_le INTEGER NOT NULL,
  close_le INTEGER,
  detectes_c TEXT,
  CHECK ((etat IN ('a_repondre', 'humain')) = (main_raison IS NOT NULL)),
  CHECK ((etat IN ('a_repondre', 'humain')) = (main_le IS NOT NULL)),
  CHECK (main_par IS NULL OR etat = 'humain'),
  CHECK (reprise_le IS NULL OR etat = 'humain'),
  CHECK ((etat = 'close') = (close_le IS NOT NULL)),
  CHECK (detectes_c IS NULL OR etat <> 'close')
) STRICT;

CREATE TABLE IF NOT EXISTS passages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation INTEGER NOT NULL,
  de TEXT NOT NULL CHECK (de IN ('agent', 'a_repondre', 'humain', 'close')),
  vers TEXT NOT NULL CHECK (vers IN ('agent', 'a_repondre', 'humain', 'close')),
  raison TEXT NOT NULL CHECK (length(raison) BETWEEN 1 AND 40 AND raison NOT GLOB '*[^a-z_]*' AND length(CAST(raison AS BLOB)) = length(raison)),
  par TEXT CHECK (par IS NULL OR (length(par) BETWEEN 1 AND 64 AND par NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(par AS BLOB)) = length(par))),
  le INTEGER NOT NULL,
  CHECK (de <> vers)
) STRICT;

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation INTEGER NOT NULL,
  personne INTEGER NOT NULL,
  canal TEXT NOT NULL CHECK (length(canal) BETWEEN 1 AND 20 AND canal NOT GLOB '*[^a-z_]*' AND length(CAST(canal AS BLOB)) = length(canal)),
  sens TEXT NOT NULL CHECK (sens IN ('entrant', 'sortant')),
  auteur TEXT NOT NULL CHECK (auteur IN ('personne', 'agent', 'regle', 'humain', 'programme')),
  auteur_ref TEXT CHECK (auteur_ref IS NULL OR (length(auteur_ref) BETWEEN 1 AND 64 AND auteur_ref NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(auteur_ref AS BLOB)) = length(auteur_ref))),
  regle TEXT CHECK (regle IS NULL OR (length(regle) BETWEEN 1 AND 40 AND regle NOT GLOB '*[^a-z_]*' AND length(CAST(regle AS BLOB)) = length(regle))),
  genre TEXT NOT NULL DEFAULT 'texte' CHECK (length(genre) BETWEEN 1 AND 40 AND genre NOT GLOB '*[^a-z_]*' AND length(CAST(genre AS BLOB)) = length(genre)),
  externe TEXT CHECK (externe IS NULL OR (length(externe) BETWEEN 1 AND 512 AND externe NOT GLOB '*[^!-~]*' AND length(CAST(externe AS BLOB)) = length(externe))),
  texte_c TEXT,
  etat TEXT NOT NULL CHECK (etat IN ('recu', 'retenu', 'a_envoyer', 'en_cours', 'envoye', 'remis', 'lu', 'refuse', 'incertain')),
  motif TEXT CHECK (motif IS NULL OR (length(motif) BETWEEN 1 AND 40 AND motif NOT GLOB '*[^a-z_]*' AND length(CAST(motif AS BLOB)) = length(motif))),
  marque TEXT CHECK (marque IS NULL OR (length(marque) BETWEEN 1 AND 40 AND marque NOT GLOB '*[^a-z_]*' AND length(CAST(marque AS BLOB)) = length(marque))),
  tour INTEGER,
  le INTEGER NOT NULL,
  canal_le INTEGER,
  maj_le INTEGER,
  ${REJEU},
  CHECK ((sens = 'entrant') = (auteur = 'personne')),
  CHECK ((sens = 'entrant') = (etat = 'recu')),
  CHECK (sens = 'sortant' OR (externe IS NOT NULL AND canal_le IS NOT NULL)),
  CHECK ((genre = 'texte') = (texte_c IS NOT NULL)),
  CHECK ((auteur = 'regle') = (regle IS NOT NULL)),
  CHECK (auteur_ref IS NULL OR auteur = 'humain'),
  CHECK (marque IS NULL OR (sens = 'entrant' AND tour IS NULL)),
  CHECK ((etat IN ('retenu', 'refuse', 'incertain')) = (motif IS NOT NULL))
) STRICT;

CREATE TABLE IF NOT EXISTS tours (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL CHECK (length(ref) BETWEEN 16 AND 64 AND ref NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(ref AS BLOB)) = length(ref)),
  conversation INTEGER NOT NULL,
  personne INTEGER NOT NULL,
  vu INTEGER NOT NULL CHECK (vu >= 0),
  ouvert_le INTEGER NOT NULL,
  clos_le INTEGER,
  issue TEXT CHECK (issue IS NULL OR (length(issue) BETWEEN 1 AND 40 AND issue NOT GLOB '*[^a-z_]*' AND length(CAST(issue AS BLOB)) = length(issue))),
  route TEXT CHECK (route IS NULL OR (length(route) BETWEEN 1 AND 40 AND route NOT GLOB '*[^a-z_]*' AND length(CAST(route AS BLOB)) = length(route))),
  cout INTEGER NOT NULL DEFAULT 0 CHECK (cout >= 0),
  reprises INTEGER NOT NULL DEFAULT 0 CHECK (reprises >= 0),
  CHECK ((clos_le IS NULL) = (issue IS NULL))
) STRICT;

CREATE TABLE IF NOT EXISTS appels_gestes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tour INTEGER NOT NULL,
  geste TEXT NOT NULL CHECK (length(geste) BETWEEN 1 AND 64 AND geste NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(geste AS BLOB)) = length(geste)),
  le INTEGER NOT NULL,
  duree_ms INTEGER NOT NULL CHECK (duree_ms >= 0),
  issue TEXT NOT NULL CHECK (length(issue) BETWEEN 1 AND 40 AND issue NOT GLOB '*[^a-z_]*' AND length(CAST(issue AS BLOB)) = length(issue))
) STRICT;

CREATE TABLE IF NOT EXISTS stops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  canal TEXT NOT NULL CHECK (length(canal) BETWEEN 1 AND 20 AND canal NOT GLOB '*[^a-z_]*' AND length(CAST(canal AS BLOB)) = length(canal)),
  identifiant_e TEXT NOT NULL CHECK (length(identifiant_e) = 64 AND identifiant_e NOT GLOB '*[^0-9a-f]*' AND length(CAST(identifiant_e AS BLOB)) = 64),
  source TEXT NOT NULL CHECK (length(source) BETWEEN 1 AND 40 AND source NOT GLOB '*[^a-z_]*' AND length(CAST(source AS BLOB)) = length(source)),
  le INTEGER NOT NULL,
  leve_le INTEGER,
  leve_par TEXT CHECK (leve_par IS NULL OR (length(leve_par) BETWEEN 1 AND 64 AND leve_par NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(leve_par AS BLOB)) = length(leve_par))),
  CHECK (leve_par IS NULL OR leve_le IS NOT NULL)
) STRICT;

CREATE TABLE IF NOT EXISTS effacements (
  canal TEXT NOT NULL CHECK (length(canal) BETWEEN 1 AND 20 AND canal NOT GLOB '*[^a-z_]*' AND length(CAST(canal AS BLOB)) = length(canal)),
  identifiant_e TEXT NOT NULL CHECK (length(identifiant_e) = 64 AND identifiant_e NOT GLOB '*[^0-9a-f]*' AND length(CAST(identifiant_e AS BLOB)) = 64),
  le INTEGER NOT NULL,
  PRIMARY KEY (canal, identifiant_e)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS envois_programmes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cle TEXT NOT NULL CHECK (length(cle) BETWEEN 8 AND 120 AND cle NOT GLOB '*[^A-Za-z0-9._:-]*' AND length(CAST(cle AS BLOB)) = length(cle)),
  empreinte TEXT NOT NULL CHECK (length(empreinte) = 64 AND empreinte NOT GLOB '*[^0-9a-f]*' AND length(CAST(empreinte AS BLOB)) = 64),
  personne INTEGER NOT NULL,
  compte TEXT NOT NULL CHECK (length(compte) BETWEEN 1 AND 64 AND compte NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(compte AS BLOB)) = length(compte)),
  modele TEXT NOT NULL CHECK (length(modele) BETWEEN 1 AND 512 AND modele NOT GLOB '*[^a-z0-9_]*' AND length(CAST(modele AS BLOB)) = length(modele)),
  langue TEXT NOT NULL CHECK (length(langue) BETWEEN 2 AND 15 AND langue NOT GLOB '*[^A-Za-z_-]*' AND length(CAST(langue AS BLOB)) = length(langue)),
  variables_c TEXT NOT NULL,
  quand INTEGER NOT NULL,
  jusqu_a INTEGER NOT NULL,
  etat TEXT NOT NULL DEFAULT 'attend' CHECK (etat IN ('attend', 'en_cours', 'parti', 'refuse', 'annule', 'incertain')),
  motif TEXT CHECK (motif IS NULL OR (length(motif) BETWEEN 1 AND 40 AND motif NOT GLOB '*[^a-z_]*' AND length(CAST(motif AS BLOB)) = length(motif))),
  message INTEGER,
  essais INTEGER NOT NULL DEFAULT 0 CHECK (essais >= 0),
  recu_le INTEGER NOT NULL,
  essai_le INTEGER,
  clos_le INTEGER,
  CHECK (jusqu_a >= quand),
  CHECK ((etat IN ('attend', 'en_cours')) = (clos_le IS NULL)),
  CHECK (etat <> 'en_cours' OR essai_le IS NOT NULL),
  CHECK (etat <> 'refuse' OR motif IS NOT NULL)
) STRICT;

CREATE TABLE IF NOT EXISTS signaux (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  genre TEXT NOT NULL CHECK (length(genre) BETWEEN 1 AND 40 AND genre NOT GLOB '*[^a-z_]*' AND length(CAST(genre AS BLOB)) = length(genre)),
  personne INTEGER,
  conversation INTEGER,
  message INTEGER,
  donnees_c TEXT,
  etat TEXT NOT NULL DEFAULT 'a_remettre' CHECK (etat IN ('a_remettre', 'remis', 'lu', 'abandonne')),
  essais INTEGER NOT NULL DEFAULT 0 CHECK (essais >= 0),
  prochain_le INTEGER,
  alerte_le INTEGER,
  cree_le INTEGER NOT NULL,
  clos_le INTEGER,
  CHECK ((etat = 'a_remettre') = (prochain_le IS NOT NULL)),
  CHECK ((etat = 'a_remettre') = (clos_le IS NULL)),
  CHECK (etat <> 'abandonne' OR genre <> 'main_a_prendre'),
  CHECK (conversation IS NULL OR personne IS NOT NULL),
  CHECK (message IS NULL OR conversation IS NOT NULL),
  CHECK (alerte_le IS NULL OR genre = 'main_a_prendre')
) STRICT;

CREATE TABLE IF NOT EXISTS appels_vus (
  id TEXT PRIMARY KEY CHECK (length(id) BETWEEN 16 AND 64 AND id NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(id AS BLOB)) = length(id)),
  le INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS echeances (
  conversation INTEGER NOT NULL DEFAULT 0 CHECK (conversation >= 0),
  genre TEXT NOT NULL CHECK (length(genre) BETWEEN 1 AND 40 AND genre NOT GLOB '*[^a-z_]*' AND length(CAST(genre AS BLOB)) = length(genre)),
  quand INTEGER NOT NULL,
  depuis INTEGER NOT NULL,
  essais INTEGER NOT NULL DEFAULT 0 CHECK (essais >= 0),
  PRIMARY KEY (conversation, genre)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS compteurs (
  jour INTEGER NOT NULL CHECK (jour >= 0 AND jour % 86400000 = 0),
  issue TEXT NOT NULL CHECK (length(issue) BETWEEN 1 AND 40 AND issue NOT GLOB '*[^a-z_]*' AND length(CAST(issue AS BLOB)) = length(issue)),
  canal TEXT NOT NULL DEFAULT '' CHECK (length(canal) <= 20 AND canal NOT GLOB '*[^a-z_]*' AND length(CAST(canal AS BLOB)) = length(canal)),
  n INTEGER NOT NULL CHECK (n >= 0),
  PRIMARY KEY (jour, issue, canal)
) STRICT, WITHOUT ROWID;
`;

export const INDEX = `
CREATE UNIQUE INDEX IF NOT EXISTS personnes_identifiant ON personnes (canal, identifiant_e);
CREATE UNIQUE INDEX IF NOT EXISTS conversations_ouverte ON conversations (personne, compte) WHERE etat <> 'close';
CREATE INDEX IF NOT EXISTS conversations_personne ON conversations (personne);
CREATE INDEX IF NOT EXISTS conversations_file ON conversations (etat, dernier_le);
CREATE INDEX IF NOT EXISTS conversations_reprise ON conversations (reprise_le) WHERE reprise_le IS NOT NULL;
CREATE INDEX IF NOT EXISTS conversations_closes ON conversations (close_le) WHERE close_le IS NOT NULL;
CREATE INDEX IF NOT EXISTS passages_conversation ON passages (conversation);
CREATE INDEX IF NOT EXISTS messages_fil ON messages (conversation);
CREATE UNIQUE INDEX IF NOT EXISTS messages_externe ON messages (canal, externe, personne) WHERE externe IS NOT NULL;
CREATE INDEX IF NOT EXISTS messages_attente ON messages (conversation) WHERE etat = 'recu' AND tour IS NULL AND marque IS NULL;
CREATE INDEX IF NOT EXISTS messages_a_envoyer ON messages (conversation) WHERE etat = 'a_envoyer';
CREATE UNIQUE INDEX IF NOT EXISTS messages_en_cours ON messages (conversation) WHERE etat = 'en_cours';
CREATE UNIQUE INDEX IF NOT EXISTS messages_rejeu ON messages (conversation, rejeu) WHERE rejeu IS NOT NULL;
CREATE INDEX IF NOT EXISTS messages_supprimes ON messages (conversation, maj_le) WHERE genre = 'supprime';
CREATE UNIQUE INDEX IF NOT EXISTS tours_ouvert ON tours (conversation) WHERE clos_le IS NULL;
CREATE INDEX IF NOT EXISTS tours_personne ON tours (personne, ouvert_le);
CREATE INDEX IF NOT EXISTS appels_gestes_tour ON appels_gestes (tour);
CREATE UNIQUE INDEX IF NOT EXISTS stops_actif ON stops (canal, identifiant_e) WHERE leve_le IS NULL;
CREATE INDEX IF NOT EXISTS effacements_age ON effacements (canal, le);
CREATE UNIQUE INDEX IF NOT EXISTS envois_cle ON envois_programmes (cle);
CREATE INDEX IF NOT EXISTS envois_dus ON envois_programmes (quand) WHERE etat = 'attend';
CREATE INDEX IF NOT EXISTS envois_en_cours ON envois_programmes (essai_le) WHERE etat = 'en_cours';
CREATE INDEX IF NOT EXISTS envois_clos ON envois_programmes (clos_le) WHERE clos_le IS NOT NULL;
CREATE INDEX IF NOT EXISTS envois_personne ON envois_programmes (personne);
CREATE UNIQUE INDEX IF NOT EXISTS envois_message ON envois_programmes (message) WHERE message IS NOT NULL;
CREATE INDEX IF NOT EXISTS signaux_dus ON signaux (prochain_le) WHERE etat = 'a_remettre';
CREATE UNIQUE INDEX IF NOT EXISTS signaux_attente ON signaux (conversation) WHERE genre = 'message_recu' AND etat = 'a_remettre';
CREATE INDEX IF NOT EXISTS signaux_clos ON signaux (clos_le) WHERE clos_le IS NOT NULL;
CREATE INDEX IF NOT EXISTS signaux_personne ON signaux (personne) WHERE personne IS NOT NULL;
CREATE INDEX IF NOT EXISTS appels_vus_age ON appels_vus (le);
CREATE INDEX IF NOT EXISTS echeances_dues ON echeances (quand);
`;
