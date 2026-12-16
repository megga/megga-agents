// Les e-mails que l'instance envoie (abonnement, crédits, parrainage), rendus par le gabarit commun (commun/courriels.ts,
// maquette v55) dans le thème que le titulaire a choisi dans l'app. L'instance seule connaît l'adresse, le prénom et le clone
// choisi : c'est donc elle qui envoie. Les textes sont ceux du gabarit ; ici, seulement les valeurs et les liens.

import { type Agent, type DonneesCourriel, dateFr, type Mascotte, MASCOTTES, rendreCourriel } from "../../commun/courriels";
import type { Magasin } from "./magasin";
import { lireProfil } from "./onboarding";
import { themeCourriel } from "./theme";

/** L'adresse de l'espace client, où mènent les boutons. */
export const adresseConsole = (m: Magasin) => (m.env.ADRESSE_CONSOLE ?? "https://app.megga.ai").replace(/\/+$/, "");

/** Les écrans de la console où mènent les e-mails : Forfait et crédits, Parrainage, le logiciel. */
export const ECRANS = { forfait: "/clone/reglages/forfait", parrainage: "/clone/parrainage", logiciel: "/clone" } as const;

export const lienConsole = (m: Magasin, ecran: keyof typeof ECRANS) => `${adresseConsole(m)}${ECRANS[ecran]}`;

/** Une date comme la maquette, dans le fuseau du titulaire : « 1 déc. 2026 », ou « 4 déc. » sans l'année. */
export const dateCourriel = (m: Magasin, t: number, annee = true) => dateFr(new Date(t), m.config().fuseau, annee);

/**
 * L'agent du titulaire, tel que la console le montre (le clone choisi à l'onboarding, Zephi avant lui) : son prénom et sa
 * mascotte. Un avatar importé n'a pas d'adresse publique (il est gardé chiffré ici) : sans mascotte, le gabarit prend Nilo.
 */
export async function agentCourriel(m: Magasin): Promise<Agent> {
  const p = await lireProfil(m);
  const mascotte = p.mascotte?.toLowerCase();
  return (MASCOTTES as readonly string[]).includes(mascotte ?? "") ? { prenom: p.nom, mascotte: mascotte as Mascotte } : { prenom: p.nom };
}

type Donnees = DonneesCourriel | (() => DonneesCourriel | Promise<DonneesCourriel>);

/**
 * Envoyer un e-mail par la liaison Email Service. Sans liaison, sans expéditeur ou sans adresse, rien ne part. Les données sont
 * lues et l'e-mail rendu dans l'essai : un envoi en échec est journalisé, sans l'adresse ni le texte, et ne casse rien.
 */
async function envoyer(m: Magasin, d: Donnees, de: string | undefined, compteur: string, journal: string): Promise<boolean> {
  const env = m.env;
  if (!env.COURRIEL || !de) return false;
  try {
    const a = await m.courriel();
    if (!a) return false;
    const r = rendreCourriel(typeof d === "function" ? await d() : d, { theme: themeCourriel(m) });
    await env.COURRIEL.send({ to: a, from: { email: de, name: "MEGGA" }, subject: r.sujet, text: r.texte, html: r.html });
    // Parti : un compteur en panne ne le fait pas passer pour un échec (la veille le renverrait).
    try {
      m.compter(compteur);
    } catch {
      /* rien */
    }
    return true;
  } catch (e) {
    console.log(JSON.stringify({ instance: journal, genre: String((e as { name?: string })?.name ?? "erreur").slice(0, 60) }));
    return false;
  }
}

/** Un e-mail du service (abonnement, crédits), depuis compte@notifications.megga.ai (décision G du lot 3). */
export const envoyerService = (m: Magasin, d: Donnees) => envoyer(m, d, m.env.COURRIEL_COMPTE_DE, "courriels_compte", "courriel-compte-en-echec");

/** Un e-mail du parrainage, depuis parrainage@notifications.megga.ai. */
export const envoyerParrainage = (m: Magasin, d: Donnees) => envoyer(m, d, m.env.COURRIEL_DE, "courriels_parrainage", "courriel-en-echec");
