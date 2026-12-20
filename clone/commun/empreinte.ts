// L'empreinte d'une donnée du catalogue (plan 29, lot S2d) : le SHA-256, en hexadécimal, de son JSON écrit toujours de la
// même façon (clés triées à chaque niveau). Deux tables au contenu égal ont la même empreinte, quel que soit l'ordre de leurs
// clés ; une seule valeur changée la change. Sans import : l'instance, le relais et les essais la lisent tels quels.
//
// Deux usages, décidés par Julien le 14.12.2026 :
// - l'état d'un workflow garde, au lancement, l'empreinte de chaque geste (sa correspondance et le fichier entier de son
//   application) ; une empreinte différente à la reprise, ou au « oui » d'une de ses propositions, le fait échouer
//   (motif `gestes_changes`) ;
// - l'instance envoie au relais l'empreinte de la coupe de réponse qu'elle demande ; le relais refuse l'appel si la sienne
//   diffère (TABLES_CHANGEES), avant tout appel vers l'application.

/** Le JSON d'une valeur, clés triées à chaque niveau ; undefined est refusé (une donnée du catalogue n'en porte pas). */
export function jsonCanonique(v: unknown): string {
  if (v === null || typeof v === "boolean" || typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error("nombre non fini");
    return JSON.stringify(v);
  }
  if (Array.isArray(v)) return `[${v.map(jsonCanonique).join(",")}]`;
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${jsonCanonique(o[k])}`)
      .join(",")}}`;
  }
  throw new Error("valeur hors du JSON");
}

/** Le SHA-256 en hexadécimal du JSON canonique d'une valeur. */
export async function empreinte(v: unknown): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(jsonCanonique(v)));
  return [...new Uint8Array(h)].map((o) => o.toString(16).padStart(2, "0")).join("");
}

/** La forme d'une empreinte reçue : 64 signes hexadécimaux en minuscules. */
export const FORME_EMPREINTE = /^[0-9a-f]{64}$/;

/** Le message de l'erreur du relais quand l'empreinte d'une coupe diffère de la sienne : l'instance le reconnaît. */
export const TABLES_CHANGEES = "tables changées";
