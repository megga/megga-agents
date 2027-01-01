// Les modèles des simulations (simulations/README.md) : la passerelle garde son code et ses adresses, et ce qu'elle envoie à
// Claude ou aux modèles maison part chez DeepSeek. Tourne sous Node, à côté des Workers d'essai (vitest.config.ts, SIMULATION).
//
// Des données inventées seulement. La clé : DEEPSEEK_API_KEY, ou celle que pose le mandataire de la session. Le plafond :
// SIMULATION_SOLDE_MIN, le solde (en dollars) sous lequel plus rien ne part ; relu chez DeepSeek au départ puis en route.

import { appendFileSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

const HOTE = "https://api.deepseek.com";
const MODELE = process.env.SIMULATION_MODELE || "deepseek-flash";
const EFFORT = process.env.SIMULATION_EFFORT || "low";
const SOLDE_MIN = Number(process.env.SIMULATION_SOLDE_MIN ?? "NaN");
/** Le solde est relu tous les tant d'appels : une relecture par appel doublerait les requêtes. */
const RELIRE = 40;
const PARALLELE = Number(process.env.SIMULATION_PARALLELE || "24");
const DOSSIER = new URL("../.essai/sim/", import.meta.url);
const JOURNAL = new URL(`modeles-${process.env.SIMULATION_NOM || "sans-nom"}.jsonl`, DOSSIER);

/** Second plafond, compté sur les jetons (le solde affiché peut retarder) : prix volontairement hauts, en dollars le million. */
const PRIX = { entree: 0.3, sortie: 1.2 };
const DEPENSE_MAX = Number(process.env.SIMULATION_DEPENSE_MAX ?? "1");
let depense = 0;

let appels = 0;
let ferme: string | null = null;
let enCours = 0;
const file: (() => void)[] = [];

const entetes = { "content-type": "application/json", authorization: `Bearer ${process.env.DEEPSEEK_API_KEY || "proxy-injected"}` };
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });

async function solde(): Promise<number> {
  const r = await fetch(`${HOTE}/user/balance`, { headers: entetes, signal: AbortSignal.timeout(20_000) });
  const d = (await r.json()) as { balance_infos?: { currency: string; total_balance: string }[] };
  return Number(d.balance_infos?.find((x) => x.currency === "USD")?.total_balance ?? "NaN");
}

/** Échoue fermé : sans plafond lisible, ou sans solde lisible, rien ne part. */
async function plafond(): Promise<void> {
  if (!Number.isFinite(SOLDE_MIN)) ferme = "SIMULATION_SOLDE_MIN absent ou illisible";
  else {
    const s = await solde().catch(() => NaN);
    if (!Number.isFinite(s)) ferme = "solde illisible";
    else if (s <= SOLDE_MIN) ferme = `plafond atteint (solde ${s} $)`;
  }
  if (ferme) console.error(`[simulation] ${ferme} : plus aucun appel ne part`);
}
let depart: Promise<void> | null = null;

const entrer = () => (enCours < PARALLELE ? (enCours++, Promise.resolve()) : new Promise<void>((f) => file.push(f)));
const sortir = () => {
  const f = file.shift();
  if (f) f();
  else enCours--;
};

/** Le corps d'une requête à Claude, tel que DeepSeek le lit : son modèle, ni secours ni cache, un effort qu'il connaît. */
function pourMessages(c: Record<string, any>): Record<string, any> {
  const { betas: _b, fallbacks: _f, output_config: _o, metadata: _m, ...reste } = c;
  const systeme = Array.isArray(c.system) ? c.system.map((s: any) => ({ type: "text", text: s.text })) : c.system;
  return { ...reste, model: MODELE, system: systeme, output_config: { effort: EFFORT } };
}

function pourChat(c: Record<string, any>): Record<string, any> {
  const { chat_template_kwargs: _c, ...reste } = c;
  return { ...reste, model: MODELE, reasoning_effort: EFFORT, stream: false };
}

const textes = (x: any): string => (typeof x === "string" ? x : Array.isArray(x) ? x.map((b) => (typeof b === "string" ? b : (b.text ?? (b.type === "tool_result" ? textes(b.content) : b.type === "tool_use" ? `[outil ${b.name} ${JSON.stringify(b.input)}]` : "")))).join("\n") : "");

/** Ce que la passerelle demande à un modèle, rendu par DeepSeek. Toute panne passagère est réessayée trois fois. */
export async function modele(requete: Request): Promise<Response> {
  const url = new URL(requete.url);
  const brut = (await requete.json()) as Record<string, any>;
  depart ??= plafond();
  await depart;
  if (++appels % RELIRE === 0) await plafond();
  if (ferme) return json({ error: { type: "plafond", message: ferme } }, 402);
  const claude = url.pathname === "/v1/messages";
  const corps = claude ? pourMessages(brut) : pourChat(brut);
  await entrer();
  const debut = Date.now();
  try {
    let statut = 0;
    let texte = "";
    let panne: string | undefined;
    for (let essai = 0; essai < 4; essai++) {
      if (essai) await new Promise((f) => setTimeout(f, 1500 * 2 ** essai));
      try {
        const r = await fetch(claude ? `${HOTE}/anthropic/v1/messages` : `${HOTE}/chat/completions`, {
          method: "POST",
          headers: { ...entetes, ...(claude ? { "anthropic-version": "2023-06-01" } : {}) },
          body: JSON.stringify(corps),
          signal: AbortSignal.timeout(180_000),
        });
        statut = r.status;
        texte = await r.text();
        panne = undefined;
      } catch (e) {
        // Le détail reste dans le relevé ; la réponse ne dit que la panne.
        statut = 599;
        panne = String(e);
        texte = JSON.stringify({ error: { message: "modèle injoignable" } });
      }
      if (statut < 500 && statut !== 429) break;
    }
    const d = JSON.parse(texte || "{}") as Record<string, any>;
    const usage = d.usage ?? {};
    depense += ((usage.input_tokens ?? usage.prompt_tokens ?? 0) * PRIX.entree + (usage.output_tokens ?? usage.completion_tokens ?? 0) * PRIX.sortie) / 1e6;
    if (!(depense < DEPENSE_MAX)) ferme ??= `plafond de cette partie atteint (${depense.toFixed(2)} $ estimés)`;
    mkdirSync(DOSSIER, { recursive: true });
    appendFileSync(
      JOURNAL,
      JSON.stringify({
        le: debut, ms: Date.now() - debut, voie: claude ? "exterieur" : "maison", modele: brut.model, statut, panne,
        entree: usage.input_tokens ?? usage.prompt_tokens, sortie: usage.output_tokens ?? usage.completion_tokens,
        systeme: claude ? textes(brut.system) : textes(brut.messages?.find((m: any) => m.role === "system")?.content),
        demande: (brut.messages ?? []).filter((m: any) => m.role !== "system").map((m: any) => `${m.role}: ${textes(m.content)}`).join("\n---\n"),
        reponse: claude ? textes((d.content ?? []).filter((b: any) => b.type !== "thinking")) : (d.choices?.[0]?.message?.content ?? JSON.stringify(d.choices?.[0]?.message?.tool_calls ?? d.error ?? null)),
      }) + "\n",
    );
    return new Response(texte, { status: statut === 599 ? 503 : statut, headers: { "content-type": "application/json" } });
  } finally {
    sortir();
  }
}

/** Une demande directe des simulations (jouer une personne, écrire un faux mail, relire un message), hors de la passerelle. */
export async function direct(requete: Request): Promise<Response> {
  const d = (await requete.json()) as { systeme?: string; demande: string; json?: boolean; max?: number };
  return modele(
    new Request("https://simulation/chat/completions", {
      method: "POST",
      body: JSON.stringify({
        model: "simulation",
        max_tokens: d.max ?? 8000,
        messages: [...(d.systeme ? [{ role: "system", content: d.systeme }] : []), { role: "user", content: d.demande }],
        ...(d.json ? { response_format: { type: "json_object" } } : {}),
      }),
    }),
  );
}

/** Une ligne du relevé, écrite dans .essai/sim/ (hors du dépôt). */
export async function relever(requete: Request): Promise<Response> {
  mkdirSync(DOSSIER, { recursive: true });
  appendFileSync(new URL(`releve-${process.env.SIMULATION_NOM || "sans-nom"}.jsonl`, DOSSIER), `${JSON.stringify(await requete.json())}\n`);
  return json({ ok: true });
}

/**
 * Les cas de l'évaluation des entreprises (entreprises/evaluation/README.md), en texte : la liaison `EVALUATION` des essais, qui ne
 * lisent pas le disque. `EVALUATION_DOSSIER` nomme un autre dossier, au même format, gardé hors de tout dépôt.
 * Un fichier qui porte des `vitrines` attend un serveur de gestes, que ce lanceur n'a pas : il est laissé, pour ne pas payer pour rien.
 */
export function evaluation(): string {
  const dehors = process.env.EVALUATION_DOSSIER;
  if (dehors && !isAbsolute(dehors)) throw new Error("EVALUATION_DOSSIER : un chemin entier");
  const dossier = dehors || fileURLToPath(new URL("../entreprises/evaluation/", import.meta.url));
  const lire = (f: string) => JSON.parse(readFileSync(join(dossier, f), "utf8"));
  const cas = readdirSync(dossier)
    .filter((f) => f.endsWith(".json") && f !== "configs.json")
    .sort()
    .filter((f) => !lire(f).vitrines)
    .flatMap((f) => (lire(f).cas as Record<string, unknown>[]).map((c) => ({ ...c, fichier: f.replace(/\.json$/, "") })));
  return JSON.stringify({ configs: lire("configs.json").configs, cas, passages: Number(process.env.EVALUATION_PASSAGES || "3"), seul: process.env.EVALUATION_FICHIER || null, modele: MODELE });
}
