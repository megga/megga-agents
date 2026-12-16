-- L'effacement à douze mois (E9, deuxième pièce ; src/porte/effacement-douze.ts). Les conditions, section 11 : « au bout de
-- 12 mois sans retour, tout est effacé. »
--
-- Un compte effacé par ce passage garde une ligne dans l'annuaire, sans rien de personnel : `etat = 'efface'` (valeur déjà
-- prévue par 0001), `efface_le` l'instant de la décision. Cette ligne est la marque qui empêche un second passage de refaire
-- l'effacement, et celle qui permet de finir un effacement interrompu (Stripe, puis l'instance). Une fois tout fait,
-- l'empreinte du courriel devient `efface:<id>` (l'adresse peut servir à un nouveau compte) et `stripe_client` est retiré.
--
-- L'effacement demandé par le titulaire lui-même ne passe pas par ici : il retire la ligne entière, comme avant.
ALTER TABLE titulaires ADD COLUMN efface_le INTEGER;
