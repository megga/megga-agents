-- L'effacement à douze mois (E9, deuxième pièce ; src/porte/effacement-douze.ts). Les conditions, section 11 : « au bout de
-- 12 mois sans retour, tout est effacé. »
--
-- Un compte effacé par ce passage garde une ligne dans l'annuaire : `etat = 'efface'` (valeur déjà prévue par 0001),
-- `efface_le` l'instant de la décision. Cette ligne est la marque qui empêche un second passage de refaire l'effacement, et
-- celle qui permet de finir un effacement interrompu (Stripe, puis l'instance). Une fois tout fait, l'empreinte du courriel
-- devient `efface:<id>` (l'adresse peut servir à un nouveau compte), le client de Stripe et les dates sont retirés. Restent le pays, la zone, l'offre et la date de naissance du compte, rien qui désigne la personne. La table
-- `essais` garde son empreinte, comme après l'effacement demandé par le titulaire (0005).
--
-- L'effacement demandé par le titulaire lui-même ne passe pas par ici : il retire la ligne entière, comme avant.
--
-- `efface_etape` dit où en est la décision : « a-relire » juste après la fermeture, tant que l'instance n'a pas été relue une
-- seconde fois (un passage interrompu là relit, puis confirme ou rouvre) ; « decidee » ensuite (un passage interrompu là finit
-- sans relire). NULL pour toute autre ligne : rien d'autre n'est jamais rouvert ni fini par ce passage.
ALTER TABLE titulaires ADD COLUMN efface_le INTEGER;
ALTER TABLE titulaires ADD COLUMN efface_etape TEXT;
