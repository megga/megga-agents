// Les e-mails du service (lot 2 de l'audit, toile « E-mails », 29.11.2026), ceux de l'abonnement (lot 3) : une colonne de
// 520 px, le nom MEGGA, une carte blanche avec son titre, sa phrase, son récapitulatif et son bouton à droite, puis le pied de
// page. Les textes sont ceux de la toile ; l'instance seule connaît l'adresse et le nom du clone, c'est donc elle qui envoie.

import { francais } from "./parrainage";
import type { Magasin } from "./magasin";

export interface Courriel {
  sujet: string;
  titre: string;
  phrase?: string;
  recap?: [string, string][];
  /** Le lien discret, à gauche du bouton (« Continuer à l'usage »). */
  lien?: { texte: string; chemin: string };
  bouton: { texte: string; chemin: string };
}

const echapper = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const POLICE = "Poppins, -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

/** L'adresse de l'espace client, où mène le bouton. */
export const adresseConsole = (m: Magasin) => (m.env.ADRESSE_CONSOLE ?? "https://app.megga.ai").replace(/\/+$/, "");

/** Le gabarit de la toile, en tableaux et styles en ligne (les messageries ne lisent ni grille ni feuille de style). */
export function courrielServiceHtml(c: Courriel, lien: string, lienSecond?: string): string {
  const t = (x: string) => echapper(francais(x));
  const recap = c.recap?.length
    ? `<tr><td style="padding:18px 0 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#F3F6FB" style="background-color:#F3F6FB;border-radius:14px;">${c.recap
        .map(
          ([g, d], i) =>
            `<tr><td style="padding:11px 16px;font-family:${POLICE};font-size:14.5px;line-height:21px;color:#5E636C;${i ? "border-top:1px solid #D9E3F0;" : ""}">${t(g)}</td><td align="right" style="padding:11px 16px;font-family:${POLICE};font-size:14.5px;line-height:21px;font-weight:500;color:#010714;${i ? "border-top:1px solid #D9E3F0;" : ""}">${t(d)}</td></tr>`,
        )
        .join("")}</table></td></tr>`
    : "";
  const phrase = c.phrase ? `<tr><td style="padding:18px 0 0;font-family:${POLICE};font-size:15px;line-height:24px;color:#3A3F48;">${t(c.phrase)}</td></tr>` : "";
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${t(c.sujet)}</title>
</head>
<body bgcolor="#F3F6FB" style="margin:0;padding:0;background-color:#F3F6FB;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#F3F6FB" style="background-color:#F3F6FB;">
<tr><td align="center" style="padding:40px 16px 44px;">
<table role="presentation" width="520" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:520px;">
<tr><td align="center" style="padding:0 0 22px;font-family:${POLICE};font-size:18px;line-height:18px;font-weight:600;letter-spacing:4px;color:#010714;">MEGGA</td></tr>
<tr><td bgcolor="#FFFFFF" style="background-color:#FFFFFF;border-radius:20px;padding:36px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td style="font-family:${POLICE};font-size:24px;line-height:31px;font-weight:500;color:#010714;">${t(c.titre)}</td></tr>
${phrase}
${recap}
<tr><td style="padding:24px 0 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td align="left" style="font-family:${POLICE};font-size:14px;line-height:18px;font-weight:500;">${c.lien && lienSecond ? `<a href="${echapper(lienSecond)}" style="color:#05379A;text-decoration:none;">${t(c.lien.texte)}</a>` : ""}</td>
<td align="right"><a href="${echapper(lien)}" style="display:inline-block;padding:9px 12px;border-radius:40px;background-color:#05379A;color:#FFFFFF;font-family:${POLICE};font-size:14px;line-height:18px;font-weight:500;text-decoration:none;">${t(c.bouton.texte)}</a></td>
</tr></table></td></tr>
</table>
</td></tr>
<tr><td style="padding:22px 4px 0;font-family:${POLICE};font-size:12.5px;line-height:18px;color:#6B717C;">MEGGA Inc., 584 Castro St, Ste 4108, San Francisco, CA 94114<br><a href="mailto:support@megga.ai" style="color:#5E636C;">Aide</a>&nbsp;&nbsp;&nbsp;<a href="https://megga-ai.api-963.workers.dev/confidentialite/" style="color:#5E636C;">Confidentialité</a>&nbsp;&nbsp;&nbsp;<a href="https://megga-ai.api-963.workers.dev/conditions/" style="color:#5E636C;">Conditions</a></td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

/** Le même e-mail en texte seul. */
export function courrielServiceTexte(c: Courriel, lien: string, lienSecond?: string): string {
  return [c.titre, c.phrase, ...(c.recap ?? []).map(([g, d]) => `${g} : ${d}`), `${c.bouton.texte} : ${lien}`, ...(c.lien && lienSecond ? [`${c.lien.texte} : ${lienSecond}`] : []), "", "MEGGA Inc., 584 Castro St, Ste 4108, San Francisco, CA 94114"]
    .filter((x) => x !== undefined)
    .map((x) => francais(x as string))
    .join("\n");
}

/**
 * Envoyer un e-mail du service, par la liaison Email Service, depuis compte@notifications.megga.ai (décision G du lot 3).
 * Sans liaison ou sans expéditeur, rien ne part ; un envoi en échec est journalisé, sans l'adresse ni le texte, et ne casse rien.
 */
export async function envoyerService(m: Magasin, c: Courriel): Promise<boolean> {
  const env = m.env;
  if (!env.COURRIEL || !env.COURRIEL_COMPTE_DE) return false;
  try {
    const a = await m.courriel();
    if (!a) return false;
    const lien = `${adresseConsole(m)}${c.bouton.chemin}`;
    const second = c.lien ? `${adresseConsole(m)}${c.lien.chemin}` : undefined;
    await env.COURRIEL.send({ to: a, from: { email: env.COURRIEL_COMPTE_DE, name: "MEGGA" }, subject: francais(c.sujet), text: courrielServiceTexte(c, lien, second), html: courrielServiceHtml(c, lien, second) });
    m.compter("courriels_compte");
    return true;
  } catch (e) {
    console.log(JSON.stringify({ instance: "courriel-compte-en-echec", genre: String((e as { name?: string })?.name ?? "erreur").slice(0, 60) }));
    return false;
  }
}
