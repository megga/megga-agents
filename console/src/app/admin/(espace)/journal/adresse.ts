// L'adresse du journal (toile Console MEGGA, Journal.dc.html) : tout ce que l'écran choisit y passe, pour qu'un retour ou un lien
// partagé rouvre le même état. q : le texte cherché ; membre : la pilule Qui ; res : Réussi (ok), Refusé (refuse) ; per : la
// période en jours (1, 7, 30) ; cli : les clients choisis (un identifiant de client, ou le titulaire t_… d'un clone) ; p : la
// page ; g : le geste ouvert. Ce qui vaut sa valeur de départ ne s'écrit pas. Sans rien du serveur : la liste et ses outils
// (côté navigateur) la lisent et l'écrivent pareil.

export type Resultat = "ok" | "refuse";
export const PERIODES = [1, 7, 30] as const;
export type Periode = (typeof PERIODES)[number];

export type ParamsJournal = {
  q: string;
  membre: string | null;
  res: Resultat[];
  per: Periode | null;
  cli: string[];
  p: number;
  g: number | null;
};

/** Au-delà, une adresse fabriquée ne fait pas une requête démesurée. */
const CLIENTS_MAX = 100;
const PAGE_MAX = 100_000;

type Brut = Record<string, string | string[] | undefined> | URLSearchParams;

function tous(p: Brut, cle: string): string[] {
  if (p instanceof URLSearchParams) return p.getAll(cle);
  const v = p[cle];
  return v === undefined ? [] : Array.isArray(v) ? v : [v];
}

const un = (p: Brut, cle: string) => tous(p, cle)[0]?.trim() || null;

export function lireParams(p: Brut): ParamsJournal {
  const page = Number(un(p, "p"));
  const g = Number(un(p, "g"));
  const per = Number(un(p, "per"));
  const res = [...new Set(tous(p, "res"))].filter((r): r is Resultat => r === "ok" || r === "refuse");
  const cli = [...new Set(tous(p, "cli").map((c) => c.trim()).filter((c) => c && c.length <= 100))].slice(0, CLIENTS_MAX);
  return {
    q: (un(p, "q") ?? "").slice(0, 100),
    membre: un(p, "membre"),
    res,
    per: (PERIODES as readonly number[]).includes(per) ? (per as Periode) : null,
    cli,
    p: Number.isSafeInteger(page) && page >= 1 ? Math.min(page, PAGE_MAX) : 1,
    g: Number.isSafeInteger(g) && g >= 1 ? g : null,
  };
}

export function adresseJournal(p: ParamsJournal): string {
  const q = new URLSearchParams();
  if (p.q) q.set("q", p.q);
  if (p.membre) q.set("membre", p.membre);
  for (const r of p.res) q.append("res", r);
  if (p.per) q.set("per", String(p.per));
  for (const c of p.cli) q.append("cli", c);
  if (p.p > 1) q.set("p", String(p.p));
  if (p.g) q.set("g", String(p.g));
  const s = q.toString();
  return "/admin/journal" + (s ? "?" + s : "");
}

/** Le nombre de filtres actifs, sur le bouton Filtres : chaque résultat, la période, chaque client. */
export const nombreDeFiltres = (p: Pick<ParamsJournal, "res" | "per" | "cli">) => p.res.length + (p.per ? 1 : 0) + p.cli.length;

/** Les initiales d'un nom (toile, Journal : ini) : la première lettre du premier et du dernier mot de plus de deux lettres. */
export function initiales(nom: string): string {
  const mots = nom.split(/\s+/).filter((x) => x.length > 2);
  const premier = [...(mots[0] ?? nom.trim())][0] ?? "";
  const dernier = mots.length > 1 ? ([...mots[mots.length - 1]][0] ?? "") : "";
  return (premier + dernier).toUpperCase();
}
