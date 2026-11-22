-- WhatsApp (lot C1.5c) : un seul numéro MEGGA pour tous les clones ; chaque titulaire y relie son numéro.
-- Le numéro n'est jamais gardé en clair : seule son empreinte (HMAC, clé de l'annuaire) sert à trouver le titulaire.
CREATE TABLE whatsapp_numeros (
  empreinte TEXT PRIMARY KEY,        -- HMAC du numéro (chiffres seuls)
  titulaire TEXT NOT NULL UNIQUE,    -- un numéro par titulaire
  fin TEXT NOT NULL,                 -- les deux derniers chiffres, pour que le titulaire reconnaisse son numéro
  lie_le INTEGER NOT NULL
);
-- Les codes de liaison, demandés depuis l'app : 60 bits, valables 10 minutes, gardés en empreinte.
CREATE TABLE whatsapp_codes (
  empreinte TEXT PRIMARY KEY,
  titulaire TEXT NOT NULL,
  expire_le INTEGER NOT NULL
);
-- Les messages de Meta déjà traités (Meta peut renvoyer le même) : gardés deux jours.
CREATE TABLE whatsapp_vus (id TEXT PRIMARY KEY, le INTEGER NOT NULL);
CREATE INDEX whatsapp_vus_le ON whatsapp_vus (le);
