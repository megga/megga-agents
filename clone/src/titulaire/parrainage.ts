// Le parrainage côté instance (docs/parrainage.md) : les crédits offerts, la notification et l'e-mail. L'instance seule
// connaît l'adresse du titulaire (chiffrée) : c'est donc elle qui écrit et envoie. Les textes ne nomment jamais l'autre
// personne ; ceux de l'e-mail sont ceux du gabarit commun (p-inscrit, p-filleul, p-parrain, p-plafond).

import type { DonneesCourriel } from "../../commun/courriels";
import { PARRAINAGE } from "../../commun/offres";
import { figerRemboursables } from "./abonnement";
import { envoyerParrainage, lienConsole } from "./courriels";
import type { Magasin } from "./magasin";

/** filleul, parrain, plafond : au paiement du filleul ; inscrit : un filleul vient de s'inscrire avec le lien. */
export type Raison = "filleul" | "parrain" | "plafond" | "inscrit";

/** Ce que la porte a compté des parrainages récompensés du parrain cette année. */
type Compte = { restants?: number; plein?: boolean };

/** Le texte de la notification de l'app, pour chaque raison. */
export function notification(raison: Raison, credits: number, plein = false): string {
  if (raison === "inscrit")
    return `Une personne s'est inscrite avec votre lien de parrainage. ${plein ? "Vos parrainages rapportent de nouveau des crédits dès le 1er janvier." : `Vous recevrez ${PARRAINAGE.creditsParrain} crédits quand elle s'abonnera.`}`;
  if (raison === "filleul") return `Merci pour votre abonnement : ${credits} crédits offerts sont ajoutés à votre compte. Ils ne périment pas.`;
  if (raison === "parrain") return `Votre parrainage vous rapporte ${credits} crédits : la personne que vous avez invitée s'est abonnée.`;
  return `Votre parrainage a bien compté. Le plafond de ${PARRAINAGE.plafondAn} parrainages récompensés de l'année est atteint : il revient le 1er janvier.`;
}

/**
 * Les données de l'e-mail, pour chaque raison. Les crédits du parrain mènent à Forfait et crédits, ceux du filleul au logiciel
 * (aucun écran ne les montre), le reste à Parrainage. `restants` : les parrainages récompensés qui restent cette année après
 * celui-ci ; `plein` : il n'en reste aucun à l'inscription (la porte les compte).
 */
export function courriel(m: Magasin, raison: Raison, credits: number, { restants, plein }: Compte = {}): DonneesCourriel {
  const forfait = lienConsole(m, "forfait");
  const parrainage = lienConsole(m, "parrainage");
  if (raison === "inscrit") return { id: "p-inscrit", credits: PARRAINAGE.creditsParrain, ...(plein ? { plein } : {}), lien: parrainage };
  if (raison === "filleul") return { id: "p-filleul", credits, lien: lienConsole(m, "logiciel"), lienParrainer: parrainage };
  if (raison === "parrain") return { id: "p-parrain", credits, recompenses: PARRAINAGE.plafondAn - Math.max(0, Math.min(PARRAINAGE.plafondAn, restants ?? 0)), plafond: PARRAINAGE.plafondAn, lien: forfait };
  return { id: "p-plafond", plafond: PARRAINAGE.plafondAn, lien: parrainage };
}

/** L'empreinte d'une clé de don : l'identifiant de l'autre titulaire n'est jamais gardé ici. */
async function empreinte(cle: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(cle));
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/**
 * Offrir des crédits (0 pour le plafond ou une inscription : la notification et le courriel seuls), une seule fois par clé.
 * La notification est chiffrée d'abord ; ensuite, sans attente entre elles, la clé, les crédits et la notification sont
 * écrits ensemble. Le courriel part après : un envoi en échec est journalisé et ne reprend rien. Rend faux si la clé était
 * déjà vue.
 */
export async function offrir(m: Magasin, cle: string, credits: number, raison: Raison, extra: Compte = {}): Promise<boolean> {
  m.titulaire;
  if (!Number.isInteger(credits) || credits < 0 || credits > 10_000) throw new Error("crédits invalides");
  const e = await empreinte(cle);
  if (m.compte("SELECT COUNT(*) AS n FROM credits_vus WHERE cle = ?", e)) return false;
  const texte = await m.c(notification(raison, credits, extra.plein), "notifications:texte");
  // Une relivraison simultanée a pu passer pendant le chiffrement : la clé est revue avant d'écrire.
  if (m.compte("SELECT COUNT(*) AS n FROM credits_vus WHERE cle = ?", e)) return false;
  m.sql("INSERT INTO credits_vus (cle, le) VALUES (?, ?)", e, Date.now());
  if (credits) {
    m.periode();
    figerRemboursables(m);
    m.poser("credits_offerts", Number(m.reglage("credits_offerts") ?? 0) + credits);
    m.compter("credits_offerts_recus", credits);
  }
  m.sql("INSERT INTO notifications (texte_c, le) VALUES (?, ?)", texte, Date.now());
  await envoyerParrainage(m, () => courriel(m, raison, credits, extra));
  return true;
}
