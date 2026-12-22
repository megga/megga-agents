-- Le pont avec l'agent d'une entreprise (docs/pont-agent-clone.md) : quand cet agent passe la main à un gestionnaire qui a un
-- clone, la question arrive dans « À valider » de ce clone. L'annuaire en garde deux choses, sans aucun texte.
--
-- `ponts` : le lien, allumé par le titulaire lui-même depuis les Réglages de son clone (la console le pose par
-- POST /interne/pont). `client` : l'identifiant de l'entreprise à l'atelier. `gestionnaire_e` : l'empreinte de l'adresse du
-- gestionnaire, la même que titulaires.empreinte_courriel (HMAC de CLE_ANNUAIRE sur `courriel:` + l'adresse), jamais
-- l'adresse. Une ligne par couple : un gestionnaire d'une entreprise mène à un seul titulaire. Sans ligne, un dépôt est
-- refusé, même pour une adresse qui a un clone.
CREATE TABLE IF NOT EXISTS ponts (
  client TEXT NOT NULL, gestionnaire_e TEXT NOT NULL, titulaire TEXT NOT NULL, zone TEXT NOT NULL, cree_le INTEGER NOT NULL,
  PRIMARY KEY (client, gestionnaire_e));
CREATE INDEX IF NOT EXISTS ponts_titulaire ON ponts (titulaire);

-- `pont_questions` : l'index des questions déposées et pas encore acquittées par l'entreprise, pour que son relevé sache
-- quelles instances réveiller. `ref` : la question chez l'entreprise. Ni la question, ni la réponse, ni leur état : tout cela
-- vit chiffré dans l'instance du titulaire (src/titulaire/pont.ts). La ligne part à l'accusé de réception.
CREATE TABLE IF NOT EXISTS pont_questions (
  client TEXT NOT NULL, ref TEXT NOT NULL, titulaire TEXT NOT NULL, zone TEXT NOT NULL, cree_le INTEGER NOT NULL,
  PRIMARY KEY (client, ref));
CREATE INDEX IF NOT EXISTS pont_questions_titulaire ON pont_questions (titulaire);
