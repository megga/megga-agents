// La liste fermée des entreprises (plan 26.E, E3), et les refus de forme d'une adresse, communs aux deux entrées du relais. La liste
// est un secret du Worker, ENTREPRISES_RELAIS, en JSON : un tableau, un élément par entreprise :
//
//   [{ "empreintes": ["<empreinte relais:>"], "adresse": "https://…", "whatsapp": ["<compte>"], "instagram": ["<compte>"] }]
//
// Pendant une rotation de CLE_EMPREINTES_ENTREPRISES, l'ancienne empreinte et la nouvelle sont dans le même élément : l'adresse et les
// comptes ne s'écrivent qu'une fois, donc deux éléments n'ont jamais rien en commun.
//
// Ce fichier n'importe rien : la commande qui contrôle la liste avant de la poser (outils/liste-relais.mjs) le lit sous Node.

/**
 * L'adresse d'un serveur : en HTTPS, un nom de domaine (jamais une adresse IP), sans identifiants ni port inhabituel,
 * jamais une machine du réseau local. Une adresse qui ne passe pas est refusée avant tout appel.
 */
export function formeAdresse(brut: string): URL {
  let u: URL;
  try {
    u = new URL(brut);
  } catch {
    throw new Error("adresse du serveur invalide");
  }
  const hote = u.hostname.toLowerCase();
  const interdit =
    u.protocol !== "https:" ||
    !!u.username ||
    !!u.password ||
    (u.port !== "" && u.port !== "443") ||
    !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(hote) ||
    /(^|\.)(localhost|local|internal|intranet|lan|home|corp)$/.test(hote) ||
    brut.length > 500;
  if (interdit) throw new Error("adresse du serveur invalide");
  u.hash = "";
  return u;
}

export interface EntrepriseListee {
  empreintes: string[];
  adresse: string;
  whatsapp: string[];
  instagram: string[];
}

/** Ce qui s'ajoute à l'adresse d'une entreprise pour lui remettre un signal ; rien d'autre ne s'y ajoute. */
export const ROUTE_SIGNAUX = "/signaux";

/** Les domaines de MEGGA, et l'adresse workers.dev de son compte : une entreprise n'y est jamais. */
const DOMAINES_MEGGA = ["megga.ai", "megga.ch", "megga.dev", "megga.sh", "api-963.workers.dev"];
const CHAMPS = ["empreintes", "adresse", "whatsapp", "instagram"];

/** Une adresse n'a qu'une écriture, pour que deux textes différents soient deux adresses : un chemin simple, sans barre finale. */
function adresseBonne(v: unknown): v is string {
  if (typeof v !== "string" || !/^https:\/\/[^/]+(\/[A-Za-z0-9._~-]+)+$/.test(v)) return false;
  try {
    const u = formeAdresse(v);
    return u.href === v && !DOMAINES_MEGGA.some((d) => u.hostname === d || u.hostname.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

const textes = (v: unknown, forme: RegExp): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string" && forme.test(x));

/** La liste lue, ou sa première faute, dite sans répéter une adresse, un compte ni une empreinte. Une faute condamne la liste entière. */
export function lireListe(brut: string): { entreprises: EntrepriseListee[] } | { faute: string } {
  let l: unknown;
  try {
    l = JSON.parse(brut);
  } catch {
    return { faute: "la liste n'est pas du JSON" };
  }
  if (!Array.isArray(l)) return { faute: "la liste n'est pas un tableau" };
  const vues = new Set<string>();
  /** Vrai si l'une de ces valeurs est déjà dans la liste ; sinon, elles y entrent. */
  const deja = (valeurs: string[]) => valeurs.some((v) => vues.size === vues.add(v).size);
  for (const [i, e] of (l as EntrepriseListee[]).entries()) {
    const faute = (f: string) => ({ faute: `entreprise ${i + 1} : ${f}` });
    if (!e || typeof e !== "object" || Array.isArray(e) || Object.keys(e).length !== CHAMPS.length || !CHAMPS.every((c) => Object.hasOwn(e, c))) return faute(`les champs attendus sont ${CHAMPS.join(", ")}`);
    if (!textes(e.empreintes, /^[0-9a-f]{64}$/) || e.empreintes.length < 1 || e.empreintes.length > 2) return faute("il faut une ou deux empreintes de 64 signes");
    if (deja(e.empreintes)) return faute("une empreinte est déjà dans la liste");
    if (!adresseBonne(e.adresse)) return faute("son adresse est refusée");
    // La route des signaux compte aussi : elle serait sinon l'adresse des gestes d'une autre.
    if (deja([e.adresse, e.adresse + ROUTE_SIGNAUX])) return faute("son adresse est déjà dans la liste");
    if (!textes(e.whatsapp, /^[1-9]\d{4,24}$/) || !textes(e.instagram, /^[1-9]\d{4,24}$/)) return faute("un compte n'est pas une suite de chiffres");
    if (deja([...e.whatsapp, ...e.instagram])) return faute("un compte est déjà dans la liste");
  }
  // JSON.parse garde sans rien dire le second de deux champs du même nom. Aucune valeur admise ne contient d'espace ni d'échappement :
  // la liste réécrite doit être celle reçue.
  if (JSON.stringify(l) !== brut.replace(/\s/g, "")) return { faute: "un champ est écrit deux fois, ou avec des échappements" };
  return { entreprises: l as EntrepriseListee[] };
}
