// La base d'une instance : tout le modèle de soi d'un titulaire (docs/clone-agent/04), et rien d'autre.
// Une base par titulaire : aucune requête ne peut lire deux titulaires, parce qu'aucune base n'en contient deux.
// Les colonnes « _c » sont chiffrées avec la clé du titulaire.

export const VERSION_SCHEMA = 1;

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS reglages (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL);

-- Le modèle de soi.
CREATE TABLE IF NOT EXISTS faits (
  id INTEGER PRIMARY KEY, attribut_c TEXT NOT NULL, valeur_c TEXT NOT NULL, source TEXT NOT NULL,
  certitude REAL NOT NULL, confirme INTEGER NOT NULL DEFAULT 0, sensible INTEGER NOT NULL DEFAULT 0, cree_le INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS personnes (
  id INTEGER PRIMARY KEY, nom_c TEXT NOT NULL, courriel_c TEXT, lien_c TEXT, tutoiement INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL, confirme INTEGER NOT NULL DEFAULT 0, cree_le INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS regles (
  id INTEGER PRIMARY KEY, texte_c TEXT NOT NULL, domaine TEXT, motif_c TEXT, dure INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1, cree_le INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS missions (
  id INTEGER PRIMARY KEY, description_c TEXT NOT NULL, domaine TEXT NOT NULL, etat TEXT NOT NULL DEFAULT 'proposee', cree_le INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS styles (contexte TEXT PRIMARY KEY, description_c TEXT NOT NULL, maj_le INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS exemples (id INTEGER PRIMARY KEY, contexte TEXT NOT NULL, texte_c TEXT NOT NULL, source TEXT NOT NULL, cree_le INTEGER NOT NULL);

-- Le travail du clone.
CREATE TABLE IF NOT EXISTS taches (
  id TEXT PRIMARY KEY, origine TEXT NOT NULL, gamme TEXT NOT NULL, etat TEXT NOT NULL, fil_c TEXT,
  route TEXT, credits INTEGER NOT NULL DEFAULT 0, cree_le INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS a_valider (
  id INTEGER PRIMARY KEY, tache TEXT NOT NULL, domaine TEXT NOT NULL, genre TEXT NOT NULL, outil TEXT NOT NULL,
  entree_c TEXT NOT NULL, raison TEXT NOT NULL, etat TEXT NOT NULL DEFAULT 'en_attente', cree_le INTEGER NOT NULL, expire_le INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS episodes (
  id INTEGER PRIMARY KEY, tache TEXT, domaine TEXT NOT NULL, genre TEXT NOT NULL, resume_c TEXT NOT NULL,
  resultat TEXT NOT NULL, distance REAL, le INTEGER NOT NULL);
-- La conversation du titulaire avec son clone (app, puis WhatsApp au lot C1.5c) : chaque message, chiffré. fil : 1 si
-- l'échange peut être redonné au clone (sa tâche est partie vers l'extérieur, donc sans donnée de classe A).
CREATE TABLE IF NOT EXISTS echanges (id INTEGER PRIMARY KEY, auteur TEXT NOT NULL, canal TEXT NOT NULL, texte_c TEXT NOT NULL, fil INTEGER NOT NULL DEFAULT 0, le INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS notifications (id INTEGER PRIMARY KEY, texte_c TEXT NOT NULL, lue INTEGER NOT NULL DEFAULT 0, le INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS echeances (id INTEGER PRIMARY KEY, genre TEXT NOT NULL, quand INTEGER NOT NULL, donnees TEXT NOT NULL DEFAULT '{}');

-- Les comptes branchés. Le connecteur « demo » range la boîte mail et l'agenda ici même ; un vrai connecteur
-- (Gmail, Outlook) n'y garderait que ses jetons d'accès, chiffrés.
CREATE TABLE IF NOT EXISTS comptes (fournisseur TEXT PRIMARY KEY, etat TEXT NOT NULL, jetons_c TEXT, ingestion TEXT NOT NULL DEFAULT '{}', cree_le INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mails (
  id INTEGER PRIMARY KEY, sens TEXT NOT NULL, de_c TEXT NOT NULL, a_c TEXT NOT NULL, sujet_c TEXT NOT NULL, corps_c TEXT NOT NULL,
  le INTEGER NOT NULL, lu INTEGER NOT NULL DEFAULT 0, archive INTEGER NOT NULL DEFAULT 0, lu_par_ingestion INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS evenements (id INTEGER PRIMARY KEY, titre_c TEXT NOT NULL, debut TEXT NOT NULL, fin TEXT NOT NULL, avec_c TEXT, cree_le INTEGER NOT NULL);

-- Les compteurs du relevé chiffré : des nombres seulement.
CREATE TABLE IF NOT EXISTS compteurs (nom TEXT PRIMARY KEY, valeur INTEGER NOT NULL DEFAULT 0);

-- Chaque connexion du titulaire (une session ouverte par la console, hors renouvellement), que lui seul peut lire :
-- une session ouverte par quelqu'un d'autre que lui laisse une trace qu'il voit.
CREATE TABLE IF NOT EXISTS connexions (id INTEGER PRIMARY KEY, le INTEGER NOT NULL);

-- Les événements de Stripe déjà appliqués : Stripe relivre un événement, qui ne doit jamais compter deux fois.
CREATE TABLE IF NOT EXISTS stripe_vus (id TEXT PRIMARY KEY, le INTEGER NOT NULL);
`;
