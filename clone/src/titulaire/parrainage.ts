// Le parrainage côté instance (docs/parrainage.md) : les crédits offerts, la notification et le courriel. L'instance seule
// connaît l'adresse et le prénom du titulaire (chiffrés) : c'est donc elle qui écrit et envoie. Les textes ne nomment
// jamais l'autre personne.

import { PARRAINAGE } from "../../commun/offres";
import type { Magasin } from "./magasin";

/** filleul, parrain, plafond : au paiement du filleul ; inscrit : un filleul vient de s'inscrire avec le lien. */
export type Raison = "filleul" | "parrain" | "plafond" | "inscrit";

const SIGNATURE = "L'équipe MEGGA";

/** Le sujet, le texte du courriel et celui de la notification, pour chaque raison. */
export function message(raison: Raison, prenom: string, credits: number, restants?: number): { sujet: string; texte: string; notification: string } {
  const bonjour = prenom ? `Bonjour ${prenom},` : "Bonjour,";
  if (raison === "inscrit")
    return {
      sujet: "Quelqu'un a rejoint MEGGA grâce à vous",
      texte: [bonjour, "Une personne s'est inscrite avec votre lien de parrainage.", `Vous recevrez ${PARRAINAGE.creditsParrain} crédits quand elle s'abonnera.`, SIGNATURE].join("\n"),
      notification: `Une personne s'est inscrite avec votre lien de parrainage. Vous recevrez ${PARRAINAGE.creditsParrain} crédits quand elle s'abonnera.`,
    };
  if (raison === "filleul")
    return {
      sujet: `${credits} crédits offerts pour votre premier abonnement`,
      texte: [
        bonjour,
        "Merci pour votre abonnement.",
        `${credits} crédits sont ajoutés à votre compte. Ils ne périment pas : ils servent après les crédits du mois et vos recharges.`,
        "Vous aussi, parrainez : votre lien est dans Parrainage, dans le menu de votre clone.",
        SIGNATURE,
      ].join("\n"),
      notification: `Merci pour votre abonnement : ${credits} crédits offerts sont ajoutés à votre compte. Ils ne périment pas.`,
    };
  if (raison === "parrain") {
    const reste = restants === undefined ? "" : restants > 1 ? `Il vous reste ${restants} parrainages récompensés cette année.` : restants === 1 ? "Il vous reste 1 parrainage récompensé cette année." : "C'était votre dernier parrainage récompensé de l'année.";
    return {
      sujet: `Votre parrainage vous rapporte ${credits} crédits`,
      texte: [bonjour, "La personne que vous avez invitée s'est abonnée.", `${credits} crédits sont ajoutés à votre compte. Ils ne périment pas.`, reste, SIGNATURE].filter(Boolean).join("\n"),
      notification: `Votre parrainage vous rapporte ${credits} crédits : la personne que vous avez invitée s'est abonnée.`,
    };
  }
  return {
    sujet: "Votre parrainage a bien compté",
    texte: [
      bonjour,
      "Merci : la personne que vous avez invitée s'est abonnée.",
      `Vous avez atteint le plafond de ${PARRAINAGE.plafondAn} parrainages récompensés cette année. Il revient le 1er janvier.`,
      SIGNATURE,
    ].join("\n"),
    notification: `Votre parrainage a bien compté. Le plafond de ${PARRAINAGE.plafondAn} parrainages récompensés de l'année est atteint : il revient le 1er janvier.`,
  };
}

const echapper = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const IMAGES = "https://megga.ch/images/email/";
const POLICE = "'Inter Tight', Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const TEXTE = "color:#c4c4cc;font-size:16px;line-height:1.6;";

/** La typographie française : une espace insécable devant : ; ! ? et à l'intérieur des guillemets. */
export const francais = (t: string) => t.replace(/[  ]*([:;!?»])/g, " $1").replace(/«[  ]*/g, "« ").replace(/^ /, "");

/** Le gabarit des courriels de MEGGA (le même que porte/src/alertes.js), sans bouton : le logo, le titre, le texte, le pied. */
export function courrielHtml(sujet: string, texte: string): string {
  const ligne = (padding: string, style: string, contenu: string) =>
    `<tr><td bgcolor="#03030f" style="background-color:#03030f;padding:${padding};font-family:${POLICE};${style}">${contenu}</td></tr>`;
  const titre = francais(sujet.trim());
  const lignes = texte
    .split("\n")
    .map((l) => francais(l.trim()))
    .filter(Boolean)
    .map((l, i) => ligne(`${i ? 8 : 24}px 40px 0`, TEXTE, echapper(l)))
    .join("\n");
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${echapper(sujet)}</title>
</head>
<body bgcolor="#ffffff" style="margin:0;padding:0;background-color:#ffffff;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background-color:#ffffff;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#03030f" style="width:100%;max-width:600px;background-color:#03030f;border-radius:24px;overflow:hidden;">
${ligne("40px 40px 0", "", `<img src="${IMAGES}megga-logo-blanc.png" width="110" alt="MEGGA" style="display:block;width:110px;height:auto;border:0;">`)}
${ligne("40px 40px 0", "color:#ffffff;font-size:24px;line-height:1.25;font-weight:600;letter-spacing:-0.01em;", echapper(titre))}
${lignes}
<tr><td bgcolor="#03030f" style="background-color:#03030f;padding:32px 0 0;font-size:0;line-height:0;"><img src="${IMAGES}pied.jpg" width="600" alt="" style="display:block;width:100%;height:auto;border:0;"></td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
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
export async function offrir(m: Magasin, cle: string, credits: number, raison: Raison, extra: { restants?: number } = {}): Promise<boolean> {
  m.titulaire;
  if (!Number.isInteger(credits) || credits < 0 || credits > 10_000) throw new Error("crédits invalides");
  const e = await empreinte(cle);
  if (m.compte("SELECT COUNT(*) AS n FROM credits_vus WHERE cle = ?", e)) return false;
  const prenom = await m.prenom();
  const msg = message(raison, prenom, credits, extra.restants);
  const notification = await m.c(msg.notification, "notifications:texte");
  // Une relivraison simultanée a pu passer pendant le chiffrement : la clé est revue avant d'écrire.
  if (m.compte("SELECT COUNT(*) AS n FROM credits_vus WHERE cle = ?", e)) return false;
  m.sql("INSERT INTO credits_vus (cle, le) VALUES (?, ?)", e, Date.now());
  if (credits) {
    m.periode();
    m.poser("credits_offerts", Number(m.reglage("credits_offerts") ?? 0) + credits);
    m.compter("credits_offerts_recus", credits);
  }
  m.sql("INSERT INTO notifications (texte_c, le) VALUES (?, ?)", notification, Date.now());
  await envoyer(m, msg.sujet, msg.texte);
  return true;
}

/** Le courriel, par la liaison Email Service : sans liaison (les essais sans faux envoi), rien ne part et rien ne casse. */
async function envoyer(m: Magasin, sujet: string, texte: string): Promise<void> {
  const env = m.env;
  if (!env.COURRIEL || !env.COURRIEL_DE) return;
  try {
    const a = await m.courriel();
    if (!a) return;
    await env.COURRIEL.send({ to: a, from: { email: env.COURRIEL_DE, name: "MEGGA" }, subject: sujet, text: texte.split("\n").map(francais).join("\n"), html: courrielHtml(sujet, texte) });
    m.compter("courriels_parrainage");
  } catch (e) {
    // Ni l'adresse ni le texte ne sont journalisés.
    console.log(JSON.stringify({ instance: "courriel-en-echec", genre: String((e as { name?: string })?.name ?? "erreur").slice(0, 60) }));
  }
}
