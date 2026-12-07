import { TA } from "./textes";

// Un envoi refusé par Meta (toile Console MEGGA, Meta-Refus.dc.html) : le code et le message de Meta se lisent dans le détail
// de l'alerte ou de la ligne du moteur (« 131047 Re-engagement message ») ; la table de TA.codesMeta dit ce qu'il veut dire
// et ce qu'on fait. Un code absent de la table montre le message de Meta tel quel. Le Suivi d'une entreprise et le Journal
// (Moteur, Envois) lisent tous deux ce module : une seule table.

export type CauseMeta = { code: string | null; brut: string };

/** Le code (des chiffres en tête) et le message de Meta d'un détail ; sans code, tout le détail est le message. */
export function causeMeta(detail: string | null | undefined): CauseMeta {
  const d = (detail ?? "").trim();
  const m = /^(\d{1,8})(?:\s*[:,.-]\s*|\s+|$)([\s\S]*)$/.exec(d);
  return m ? { code: m[1], brut: m[2].trim() } : { code: null, brut: d };
}

/** Le code et le message d'une ligne du moteur : ses champs (code, message, titre), sinon sa phrase. */
export function causeMoteur(detail: Record<string, unknown> | null, texte: string | null): CauseMeta {
  const code = detail?.code;
  if (typeof code === "number" || (typeof code === "string" && /^\d{1,8}$/.test(code.trim()))) {
    const brut = [detail?.message, detail?.titre, detail?.erreur].find((v) => typeof v === "string" && v.trim());
    return { code: String(code).trim(), brut: typeof brut === "string" ? brut.trim() : "" };
  }
  return causeMeta(texte);
}

/** Les lignes sous le code : la raison et ce qu'on fait, ou le message de Meta quand le code n'est pas dans la table. */
export function lignesMeta(c: CauseMeta): { lib: string; txt: string }[] {
  const t = c.code !== null && Object.hasOwn(TA.codesMeta, c.code) ? TA.codesMeta[c.code] : null;
  return t
    ? [
        { lib: TA.raison, txt: t[0] },
        { lib: TA.aFaire, txt: t[1] },
      ]
    : [{ lib: TA.messageDeMeta, txt: c.brut || TA.aucunMessage }];
}
