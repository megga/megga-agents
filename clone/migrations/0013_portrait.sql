-- Le Portrait de l'onboarding (écran 7) : l'exemple de livrable que l'équipe proposée écrit pour le métier dit. Un livrable
-- coûte un appel de modèle ; il est compté ici, avant l'appel, sous deux plafonds : 2 par compte à vie, et 6 par adresse sur
-- 24 heures glissantes (tous comptes ensemble). Une ligne par livrable réservé ; ni le métier ni le livrable n'y entrent.
--
-- La réservation tient en une seule écriture (INSERT ... SELECT qui compte les deux plafonds et n'insère que si les deux
-- tiennent) : D1 applique ses écritures une à une, deux demandes simultanées ne peuvent pas dépasser un plafond. Un livrable
-- qui n'a rien coûté rend sa ligne (DELETE par son id). id : AUTOINCREMENT, pour qu'un rendu en retard ne retire jamais la
-- ligne d'un autre livrable qui aurait repris le même numéro.
--
-- `compte` : l'empreinte de l'e-mail, celle de titulaires.empreinte_courriel au moment de la réservation (HMAC de CLE_ANNUAIRE
-- sur `courriel:` + l'e-mail, 64 signes hexadécimaux), jamais l'e-mail. Gardée après l'effacement du compte, comme les
-- empreintes de essais (0005_paiement.sql) : un compte effacé puis recréé avec le même e-mail retrouve ses 2 livrables pris.
--
-- `titulaire` : l'identifiant opaque de titulaires.id, lu dans l'annuaire par la réservation elle-même, sans clé étrangère
-- comme dictees et essais. Il sert à l'effacement (le retrouver sans l'empreinte, que l'effacement remplace) et au plafond du
-- compte : un e-mail changé garde les livrables déjà pris sous l'ancien. Il devient NULL quand le titulaire est effacé.
--
-- `adresse` : l'empreinte de l'adresse, jamais l'adresse (src/porte/quota-portrait.ts, empreinteAdressePortrait) : HMAC de
-- CLE_ANNUAIRE sur `portrait:` + cleAdresseDictee(...) (IPv4 entière, IPv6 à son /56), un préfixe à part de celui du débit et de la dictée (`adresse:`). Elle ne
-- sert plus après 24 heures ; la purge du jour la retire après 48 heures (UPDATE ... SET adresse = NULL), et la part du
-- compte reste.
--
-- L'effacement d'un titulaire (aEffacer) défait le lien entre son compte et son adresse sans rien rendre : la part de l'adresse
-- est recopiée dans une ligne sans compte ni titulaire, comptée pour l'adresse jusqu'à sa purge (effacer son compte ne rend pas
-- les livrables de l'adresse) ; la ligne d'origine perd son titulaire et son adresse, et garde le compte. La purge retire la
-- ligne sans compte, qui n'a plus rien à compter après 48 heures.
--
-- le : en ms. Quatre index partiels : le compte (à vie), le titulaire (tant qu'il existe), l'adresse avec le (chaque compte de
-- l'adresse se lit dans l'index seul), et le des seules lignes qui ont encore une adresse (la purge du jour).
CREATE TABLE IF NOT EXISTS portraits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  titulaire TEXT,
  compte TEXT CHECK (compte IS NULL OR (length(compte) = 64 AND compte NOT GLOB '*[^0-9a-f]*')),
  adresse TEXT CHECK (adresse IS NULL OR (length(adresse) = 64 AND adresse NOT GLOB '*[^0-9a-f]*')),
  le INTEGER NOT NULL,
  CHECK (compte IS NOT NULL OR adresse IS NOT NULL)
) STRICT;
CREATE INDEX IF NOT EXISTS portraits_compte ON portraits (compte) WHERE compte IS NOT NULL;
CREATE INDEX IF NOT EXISTS portraits_titulaire ON portraits (titulaire) WHERE titulaire IS NOT NULL;
CREATE INDEX IF NOT EXISTS portraits_adresse ON portraits (adresse, le) WHERE adresse IS NOT NULL;
CREATE INDEX IF NOT EXISTS portraits_purge ON portraits (le) WHERE adresse IS NOT NULL;
