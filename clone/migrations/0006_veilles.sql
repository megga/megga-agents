-- La veille des boîtes (lot 7) : retrouver l'instance d'un titulaire quand Google ou Microsoft signale un mail arrivé, sans
-- adresse en clair. La clé est une empreinte (HMAC avec CLE_ANNUAIRE) : de l'adresse de la boîte Gmail (« veille:google:… »),
-- ou de l'identifiant de l'abonnement Microsoft (« veille:microsoft:… »). La ligne s'efface au débranchement et à l'effacement.
CREATE TABLE veilles (
  cle TEXT PRIMARY KEY,
  titulaire TEXT NOT NULL,
  cree_le INTEGER NOT NULL
);
CREATE INDEX veilles_titulaire ON veilles (titulaire);
