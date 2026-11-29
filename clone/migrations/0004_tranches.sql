-- Les tranches de dépassement à prélever (docs/clone-agent/22) : l'instance d'un titulaire y demande sa tranche suivante, la
-- console les lit (GET /interne/tranches), les prélève d'avance chez Stripe, et la porte retire la ligne au paiement ou au
-- refus. Un identifiant opaque, un montant, une date : rien d'autre.
CREATE TABLE tranches (
  titulaire TEXT PRIMARY KEY,
  montant INTEGER NOT NULL,       -- en unités de la devise du titulaire
  demandee_le INTEGER NOT NULL    -- en millisecondes
);
