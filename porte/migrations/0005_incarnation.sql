-- L'incarnation de la cellule d'un client (plan de la base chez Cloudflare, docs/base-cloudflare/README.md, section 5.2) :
-- tirée au premier démarrage de sa cellule sur l'option B, gardée dans son objet et ici, comparée à chaque démarrage.
-- Un client recréé sous le même identifiant ne retrouve jamais l'ancienne recopie. Vide tant que la cellule est sur Neon.
-- À appliquer avant de passer une cellule à l'option B (phase 3), sur l'accord de Julien.
ALTER TABLE clients ADD COLUMN incarnation TEXT;
