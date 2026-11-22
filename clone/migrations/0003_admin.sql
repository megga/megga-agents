-- La console de MEGGA côté Clones (lot C1.6) : des nombres, jamais de contenu.
-- vu_le : le jour (minuit UTC, en ms) de la dernière visite du titulaire, écrit une fois par jour au plus.
-- coupe : 1 si MEGGA a coupé ce clone (mis en pause, sans que le titulaire puisse le relancer).
ALTER TABLE titulaires ADD COLUMN vu_le INTEGER;
ALTER TABLE titulaires ADD COLUMN coupe INTEGER NOT NULL DEFAULT 0;
CREATE INDEX titulaires_vu ON titulaires (vu_le);
