-- La dictée de l'onboarding (« Que faites-vous dans la vie ? », ouverte sans abonnement) : POST /dictee/jeton donne un jeton
-- à usage unique pour la transcription en direct, et le navigateur parle ensuite seul au service. La porte ne voit donc
-- jamais ce qui a servi : chaque jeton réserve sa durée maximale entière (10 à 300 s) au moment où il est donné, sans rendu.
-- Une ligne par jeton donné ; le jeton lui-même n'est jamais gardé.
--
-- Deux plafonds sur 24 heures glissantes : 300 s par titulaire et 900 s par adresse. La réservation tient en une seule
-- écriture (INSERT ... SELECT qui somme les deux fenêtres et n'insère que si le reste accordé atteint 10 s) : D1 applique
-- ses écritures une à une, deux demandes simultanées ne peuvent pas dépasser un plafond.
--
-- `adresse` : l'empreinte de l'adresse, jamais l'adresse. La même que le débit (src/porte/debit.ts) : HMAC de CLE_ANNUAIRE
-- sur `adresse:` + cleAdresse(...), 64 signes hexadécimaux ; IPv4 entière, IPv6 réduite à son /64 (un client en change à
-- chaque requête).
--
-- `titulaire` : l'identifiant opaque de titulaires.id, sans clé étrangère, comme essais et parrainages : l'effacement est
-- écrit à la main avec celui de la ligne. Il devient NULL quand le titulaire est effacé (son lien disparaît, la ligne reste
-- comptée pour l'adresse jusqu'à sa purge : effacer son compte ne rend pas les secondes de l'adresse).
--
-- Une ligne ne sert plus après 24 heures : la purge du jour (DELETE ... WHERE le < maintenant - 24 h) les retire. le : en ms.
-- Les deux index portent les secondes : chaque somme se lit dans l'index seul, sans toucher la table.
CREATE TABLE IF NOT EXISTS dictees (
  id INTEGER PRIMARY KEY,
  titulaire TEXT,
  adresse TEXT NOT NULL CHECK (length(adresse) = 64 AND adresse NOT GLOB '*[^0-9a-f]*'),
  le INTEGER NOT NULL,
  secondes INTEGER NOT NULL CHECK (secondes BETWEEN 10 AND 300)
) STRICT;
CREATE INDEX IF NOT EXISTS dictees_titulaire ON dictees (titulaire, le, secondes) WHERE titulaire IS NOT NULL;
CREATE INDEX IF NOT EXISTS dictees_adresse ON dictees (adresse, le, secondes);
