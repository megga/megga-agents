import { rendreCourriel, type DonneesCourriel, GESTES } from "@/lib/courriels-gabarit";

// Les e-mails attendus des essais : le sujet que le gabarit (lib/courriels-gabarit.ts) donne à chaque e-mail. Le moment et
// les liens ne changent pas le sujet ; le geste de « Compte modifié », si.

const MOMENT = { date: "1er décembre 2026", heure: "22:41" };
const LIEN = "https://app.megga.ai";

/** Le sujet de l'e-mail `id` ; pour « Compte modifié », celui du geste. */
export function sujetDe(id: DonneesCourriel["id"], geste: (typeof GESTES)[number] = GESTES[0]): string {
  const d = {
    "c-inscription": { id: "c-inscription", code: "000000" },
    "c-oubli": { id: "c-oubli", code: "000000" },
    "c-adresse": { id: "c-adresse", code: "000000", sansMotDePasse: false },
    "c-nouvelle": { id: "c-nouvelle", code: "000000" },
    "c-preuve": { id: "c-preuve", code: "000000", sansMotDePasse: false },
    "c-equipe": { id: "c-equipe", code: "000000" },
    "s-connexion": { id: "s-connexion", appareil: "x", ...MOMENT, lien: LIEN },
    "s-modif": { id: "s-modif", geste, ...MOMENT, lien: LIEN },
    "s-pasmoi": { id: "s-pasmoi", appareil: "x", ...MOMENT, lien: LIEN },
    "s-mdp": { id: "s-mdp", ...MOMENT },
    "s-adresse": { id: "s-adresse", adresse: "x", ...MOMENT },
    "s-nouvelle": { id: "s-nouvelle", ...MOMENT, lien: LIEN },
    "n-suppression": { id: "n-suppression", ...MOMENT },
    "n-suppression-clone": { id: "n-suppression-clone", ...MOMENT },
  } as Partial<Record<DonneesCourriel["id"], DonneesCourriel>>;
  const donnees = d[id];
  if (!donnees) throw new Error(`e-mail sans exemple dans les essais : ${id}`);
  return rendreCourriel(donnees).sujet;
}

/** Le thème d'un e-mail rendu, lu dans `supported-color-schemes` (`color-scheme` est le même dans tous). */
export const themeDe = (html: string) => {
  const schema = html.match(/<meta name="supported-color-schemes" content="([^"]*)">/)?.[1];
  return schema === "dark only" ? "sombre" : schema === "light only" ? "clair" : schema === "light dark" ? "systeme" : null;
};

/** Un e-mail « Compte modifié » (s-modif), quel que soit son geste. */
export const estModif = (sujet: string) => GESTES.some((g) => sujetDe("s-modif", g) === sujet);

/** Un code à six chiffres tel que la carte l'affiche : d'un seul tenant, lu chiffre par chiffre (lot 2, 20.12.2026). */
export const codeAffiche = (code: string) => `aria-label="${code.split("").join(" ")}">${code}</span>`;
