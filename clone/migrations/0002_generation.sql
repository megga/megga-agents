-- La génération des sessions d'un titulaire : chaque session de la porte la porte ; l'augmenter (/interne/revoquer, à la
-- déconnexion, au changement de mot de passe ou de double authentification dans la console) révoque d'un coup toutes
-- celles déjà données.
ALTER TABLE titulaires ADD COLUMN generation INTEGER NOT NULL DEFAULT 0;
