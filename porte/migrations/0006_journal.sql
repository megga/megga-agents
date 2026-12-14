-- Le journal central du moteur (06.12.2026) : chaque geste sur la base d'une cellule (src/agent.js, auditer), dont les exports
-- quotidiens automatiques, et chaque envoi refusé par Meta (relevé du conteneur, src/releves.js). Gardé 90 jours (src/journal.js),
-- lu par l'atelier pour l'onglet Moteur du journal de la console. Jamais un contenu, un numéro ni le nom d'une personne servie :
-- qui est l'identifiant du membre de MEGGA qui a agi (vide pour le moteur lui-même), detail un objet JSON de chiffres et de noms
-- permis. ref : la clé d'un événement venu d'ailleurs (l'identifiant d'un envoi refusé au journal du conteneur), pour ne pas
-- le noter deux fois.
CREATE TABLE journal (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quand INTEGER NOT NULL,
  client TEXT NOT NULL,
  genre TEXT NOT NULL,
  action TEXT NOT NULL,
  resultat TEXT NOT NULL,
  raison TEXT,
  qui TEXT,
  detail TEXT,
  ref TEXT
);
CREATE INDEX journal_quand ON journal (quand);
CREATE INDEX journal_client_quand ON journal (client, quand);
CREATE UNIQUE INDEX journal_ref ON journal (client, ref) WHERE ref IS NOT NULL;
