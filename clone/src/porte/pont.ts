// Le pont avec l'agent d'une entreprise, côté porte (docs/pont-agent-clone.md). La porte de l'entreprise y dépose les questions
// que son agent passe à un gestionnaire, et y relève les réponses que ce gestionnaire a validées dans son clone. Sa clé
// (CLE_PONT) n'ouvre que ces routes : jamais celle de la console, qui donne tout pouvoir sur les titulaires.
//
// L'annuaire garde le lien (ponts) et l'index des questions pas encore acquittées (pont_questions), sans aucun texte : la
// question, la réponse et leur état vivent chiffrés dans l'instance du titulaire (src/titulaire/pont.ts). Le lien est allumé
// par le titulaire lui-même ; sans lui, un dépôt est refusé, même pour une adresse qui a un clone.

import type { Env } from "../env";
import { egal, hmac } from "../titulaire/chiffrement";
import { BORNES_PONT, type Depot, type EtatPont } from "../titulaire/pont";
import { instanceDe } from "./instances";

const COURRIEL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
/** Une ligne de l'index du relevé ne vit pas plus longtemps. */
const INDEX_MAX_MS = 10 * 86_400_000;
/**
 * Le titulaire d'un lien : actif, et dont l'adresse est encore celle du lien. Un lien resté dans l'annuaire après un changement
 * d'adresse ne mène plus à personne : ni dépôt, ni interrupteur allumé.
 */
const TITULAIRE_DU_LIEN = "JOIN titulaires t ON t.id = p.titulaire AND t.etat = 'actif' AND t.empreinte_courriel = p.gestionnaire_e";
/** L'identifiant d'une entreprise à l'atelier, et celui d'une question chez elle : des signes sûrs, sans espace. */
const CLIENT = /^[a-z0-9][a-z0-9-]{0,63}$/;
const REF = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,39}$/;

/**
 * La clé du pont, si elle vaut : 32 signes au moins, et jamais celle de la console sous un autre nom, qui donne tout pouvoir sur
 * les titulaires. Null : le pont est fermé.
 */
const cleDuPont = (env: Env): string | null => (env.CLE_PONT && env.CLE_PONT.length >= 32 && env.CLE_PONT !== env.CLE_CONSOLE ? env.CLE_PONT : null);

/** L'appel porte-t-il la clé du pont ? Comparée par son empreinte (comme celle de la console). */
export async function pontAutorise(env: Env, r: Request): Promise<boolean> {
  const cle = cleDuPont(env);
  if (!cle) return false;
  const entete = r.headers.get("authorization") ?? "";
  if (!entete.startsWith("Bearer ")) return false;
  return egal(await hmac(cle, entete.slice(7)), await hmac(cle, cle));
}

export type Issue = { statut: number; corps?: unknown };
const refus = (statut: number, erreur: string): Issue => ({ statut, corps: { erreur } });
const empreinte = (env: Env, courriel: string) => hmac(env.CLE_ANNUAIRE, `courriel:${courriel}`);
const chaine = (v: unknown) => (typeof v === "string" ? v : "");

/**
 * Le lien, posé ou retiré par la console à la demande du titulaire (POST /interne/pont). L'adresse du gestionnaire doit être
 * celle du titulaire : son empreinte est relue dans l'annuaire, la console ne peut pas relier l'adresse d'un autre.
 */
export async function lier(env: Env, c: Record<string, unknown>): Promise<Issue> {
  const titulaire = chaine(c.titulaire);
  const client = chaine(c.client);
  const gestionnaire = chaine(c.gestionnaire).trim().toLowerCase();
  if (!titulaire || titulaire.length > 64 || typeof c.actif !== "boolean") return refus(400, "champs invalides");
  // Éteindre ne demande ni l'entreprise ni l'adresse : un gestionnaire parti, ou entré dans une seconde entreprise, le peut aussi.
  if (c.actif && (!CLIENT.test(client) || !COURRIEL.test(gestionnaire))) return refus(400, "champs invalides");
  // Le pont fermé, un lien allumé ne recevrait rien. Éteindre reste possible.
  if (c.actif && !cleDuPont(env)) return refus(503, "pont fermé");
  const ligne = await env.ANNUAIRE.prepare("SELECT id, zone, empreinte_courriel FROM titulaires WHERE id = ? AND etat = 'actif'").bind(titulaire).first<{ id: string; zone: string; empreinte_courriel: string }>();
  if (!ligne) return refus(404, "titulaire introuvable");
  const stub = await instanceDe(env, ligne.id, ligne.zone);
  if (c.actif) {
    const e = await empreinte(env, gestionnaire);
    if (!egal(e, ligne.empreinte_courriel)) return refus(409, "adresse d'un autre compte");
    // Un gestionnaire d'une entreprise mène à un seul titulaire : le lien d'un autre titulaire n'est jamais remplacé d'ici,
    // tant que cette adresse est encore la sienne. Un lien resté après un changement d'adresse (son extinction a échoué) ne
    // vaut plus rien : celui qui tient l'adresse aujourd'hui le remplace.
    const deja = await env.ANNUAIRE.prepare(`SELECT p.titulaire FROM ponts p ${TITULAIRE_DU_LIEN} WHERE p.client = ? AND p.gestionnaire_e = ?`).bind(client, e).first<{ titulaire: string }>();
    if (deja && deja.titulaire !== ligne.id) return refus(409, "lien déjà pris");
    // Un seul lien à la fois : celui d'une autre entreprise s'éteint. L'instance d'abord : un lien dans l'annuaire sans
    // l'accord rangé chez le titulaire ne déposerait rien (sans-lien).
    await stub.poserPont(client, true);
    await env.ANNUAIRE.prepare("DELETE FROM ponts WHERE titulaire = ? AND client <> ?").bind(ligne.id, client).run();
    await env.ANNUAIRE.prepare(
      "INSERT INTO ponts (client, gestionnaire_e, titulaire, zone, cree_le) VALUES (?, ?, ?, ?, ?) ON CONFLICT (client, gestionnaire_e) DO UPDATE SET titulaire = excluded.titulaire, zone = excluded.zone, cree_le = excluded.cree_le",
    )
      .bind(client, e, ligne.id, ligne.zone, Date.now())
      .run();
  } else {
    // Tous ses liens. L'annuaire d'abord : plus aucun dépôt n'arrive. Puis l'instance, qui ferme ce qui attendait.
    await env.ANNUAIRE.prepare("DELETE FROM ponts WHERE titulaire = ?").bind(ligne.id).run();
    await stub.eteindrePonts();
  }
  return { statut: 200, corps: { actif: c.actif } };
}

/**
 * Ce titulaire a-t-il un lien allumé, avec quelque entreprise que ce soit ? Pour l'interrupteur de la console : les deux verrous,
 * l'annuaire et l'accord rangé dans l'instance. Un seul des deux (un geste arrêté au milieu) n'est pas allumé : rien ne se dépose.
 * Le pont fermé (sans CLE_PONT), un lien éteint ne se dit pas : la console ne montre alors aucun interrupteur. Un lien resté
 * allumé se dit, pour que le titulaire puisse l'éteindre.
 */
export async function etatDuLien(env: Env, c: Record<string, unknown>): Promise<Issue> {
  const titulaire = chaine(c.titulaire);
  if (!titulaire) return refus(400, "champs invalides");
  const { results } = await env.ANNUAIRE.prepare(`SELECT p.client, p.zone FROM ponts p ${TITULAIRE_DU_LIEN} WHERE p.titulaire = ?`).bind(titulaire).all<{ client: string; zone: string }>();
  let actif = false;
  for (const l of results) actif ||= await (await instanceDe(env, titulaire, l.zone)).pontActif(l.client);
  if (!actif && !cleDuPont(env)) return refus(503, "pont fermé");
  return { statut: 200, corps: { actif } };
}

/**
 * Les entreprises qui ont quelque chose à faire au pont (GET /pont/liens), pour que leur porte ne réveille aucun agent pour
 * rien : `liees`, un lien allumé au moins ; `aRelever`, une question pas encore acquittée. Des identifiants seulement.
 */
export async function entreprises(env: Env): Promise<Issue> {
  const liees = (await env.ANNUAIRE.prepare(`SELECT DISTINCT p.client FROM ponts p ${TITULAIRE_DU_LIEN} ORDER BY p.client`).all<{ client: string }>()).results;
  const aRelever = (await env.ANNUAIRE.prepare("SELECT DISTINCT client FROM pont_questions ORDER BY client").all<{ client: string }>()).results;
  return { statut: 200, corps: { liees: liees.map((x) => x.client), aRelever: aRelever.map((x) => x.client) } };
}

/**
 * Parmi ces gestionnaires, ceux qui ont allumé le pont avec cette entreprise (POST /pont/liens) : demandé avant tout dépôt,
 * pour que la question d'un visiteur ne voyage jamais vers quelqu'un qui n'a rien allumé. Les deux verrous, comme au dépôt.
 * Les autres ne sont pas dits : avoir un clone sans lien ne se lit pas ici.
 */
export async function lies(env: Env, c: Record<string, unknown>): Promise<Issue> {
  const client = chaine(c.client);
  const l = Array.isArray(c.gestionnaires) ? c.gestionnaires : null;
  if (!CLIENT.test(client) || !l || !l.length || l.length > BORNES_PONT.releve || !l.every((x) => typeof x === "string" && x.length <= 256)) return refus(400, "champs invalides");
  const rendus: string[] = [];
  let muets = 0;
  for (const g of new Set((l as string[]).map((x) => x.trim().toLowerCase()))) {
    if (!COURRIEL.test(g)) continue;
    const lien = await env.ANNUAIRE.prepare(`SELECT p.titulaire, p.zone FROM ponts p ${TITULAIRE_DU_LIEN} WHERE p.client = ? AND p.gestionnaire_e = ?`)
      .bind(client, await empreinte(env, g))
      .first<{ titulaire: string; zone: string }>();
    if (!lien) continue;
    // Une instance injoignable : rien ne part vers elle à ce passage. `muets` le dit, pour que la porte redemande plus tard.
    const actif = await instanceDe(env, lien.titulaire, lien.zone)
      .then((i) => i.pontActif(client))
      .catch(() => null);
    if (actif) rendus.push(g);
    else if (actif === null) muets++;
  }
  return { statut: 200, corps: { lies: rendus, muets } };
}

/** Une question déposée (POST /pont/questions). */
export async function deposer(env: Env, c: Record<string, unknown>): Promise<Issue> {
  const client = chaine(c.client);
  const ref = chaine(c.ref);
  const gestionnaire = chaine(c.gestionnaire).trim().toLowerCase();
  const question = chaine(c.question);
  if (!CLIENT.test(client) || !REF.test(ref) || !COURRIEL.test(gestionnaire) || !question.trim() || [...question].length > BORNES_PONT.question) return refus(400, "champs invalides");
  for (const [k, max] of [["nom", BORNES_PONT.nom], ["sujet", BORNES_PONT.sujet]] as const)
    if (c[k] !== undefined && (typeof c[k] !== "string" || [...(c[k] as string)].length > max)) return refus(400, "champs invalides");
  const lien = await env.ANNUAIRE.prepare(`SELECT p.titulaire, p.zone FROM ponts p ${TITULAIRE_DU_LIEN} WHERE p.client = ? AND p.gestionnaire_e = ?`)
    .bind(client, await empreinte(env, gestionnaire))
    .first<{ titulaire: string; zone: string }>();
  if (!lien) return refus(404, "aucun lien");
  const depot: Depot = { client, ref, question, ...(typeof c.nom === "string" ? { nom: c.nom } : {}), ...(typeof c.sujet === "string" ? { sujet: c.sujet } : {}), ...(typeof c.langue === "string" ? { langue: c.langue } : {}) };
  // L'index d'abord : une question rangée chez le titulaire sans y être, l'effacement de son visiteur ne la trouverait pas.
  const posee = (await env.ANNUAIRE.prepare("INSERT INTO pont_questions (client, ref, titulaire, zone, cree_le) VALUES (?, ?, ?, ?, ?) ON CONFLICT (client, ref) DO NOTHING").bind(client, ref, lien.titulaire, lien.zone, Date.now()).run()).meta.changes > 0;
  const r = await (await instanceDe(env, lien.titulaire, lien.zone)).deposerPont(depot);
  // Rien de rangé, ou un état dont l'entreprise a déjà accusé réception : la ligne posée ici ne partirait plus jamais. Celle
  // d'un dépôt d'avant reste.
  if (posee && (typeof r === "string" || r.remise)) await env.ANNUAIRE.prepare("DELETE FROM pont_questions WHERE client = ? AND ref = ?").bind(client, ref).run();
  if (r === "invalide") return refus(400, "champs invalides");
  // L'annuaire dit le lien, l'instance dit l'accord : éteint chez elle, le dépôt est refusé comme sans lien.
  if (r === "sans-lien") return refus(404, "aucun lien");
  if (r === "plafond") return refus(429, "plafond du jour");
  return { statut: r.nouvelle ? 202 : 200, corps: { etat: r.etat } };
}

type Index = { ref: string; titulaire: string; zone: string };
const indexDe = (env: Env, client: string, ref: string) =>
  env.ANNUAIRE.prepare("SELECT ref, titulaire, zone FROM pont_questions WHERE client = ? AND ref = ?").bind(client, ref).first<Index>();

/** La question a eu sa réponse ailleurs (POST /pont/questions/fermer) : 204, même inconnue ou déjà finale. */
export async function fermer(env: Env, c: Record<string, unknown>): Promise<Issue> {
  const client = chaine(c.client);
  const ref = chaine(c.ref);
  if (!CLIENT.test(client) || !REF.test(ref)) return refus(400, "champs invalides");
  const i = await indexDe(env, client, ref);
  if (i) await (await instanceDe(env, i.titulaire, i.zone)).fermerPont(client, ref);
  return { statut: 204 };
}

/**
 * Le relevé (GET /pont/reponses?client=) : les questions de cette entreprise arrivées à un état final et pas encore
 * acquittées, lues dans les instances que l'index nomme. L'état, et la réponse validée seulement.
 */
export async function relever(env: Env, client: string): Promise<Issue> {
  if (!CLIENT.test(client)) return refus(400, "champs invalides");
  // Une ligne d'index vieille de dix jours ne sert plus : sa question a fini depuis longtemps (une carte échoit à 48 heures),
  // et sa ligne dans l'instance a pu être purgée. Sans ce ménage, son instance serait réveillée à chaque relevé, sans fin.
  await env.ANNUAIRE.prepare("DELETE FROM pont_questions WHERE client = ? AND cree_le < ?").bind(client, Date.now() - INDEX_MAX_MS).run();
  const { results } = await env.ANNUAIRE.prepare("SELECT DISTINCT titulaire, zone FROM pont_questions WHERE client = ? ORDER BY cree_le LIMIT ?").bind(client, BORNES_PONT.releve).all<{ titulaire: string; zone: string }>();
  const reponses: { ref: string; etat: EtatPont; reponse?: string }[] = [];
  for (const t of results) {
    if (reponses.length >= BORNES_PONT.releve) break;
    // Une instance injoignable ne bloque pas le relevé des autres : ses questions viendront au passage suivant.
    const l = await (await instanceDe(env, t.titulaire, t.zone)).releverPont(client).catch(() => []);
    reponses.push(...l.slice(0, BORNES_PONT.releve - reponses.length));
  }
  return { statut: 200, corps: { reponses } };
}

/** L'accusé de réception (POST /pont/reponses/acquitter) : ces états ne sont plus relevés, leurs textes et leurs lignes d'index partent. */
export const acquitter = (env: Env, c: Record<string, unknown>) => parInstance(env, c, (stub, client, refs) => stub.acquitterPont(client, refs));

/**
 * Le visiteur effacé chez l'entreprise (POST /pont/questions/effacer) : ses questions se ferment et leurs textes partent. 204,
 * même pour une question inconnue. Une instance qui ne répond pas lève : la porte de l'entreprise redemande jusqu'au 204.
 * Une question absente de l'index a déjà perdu ses textes (acquittée, ou rangée depuis plus de neuf jours).
 */
export const effacer = (env: Env, c: Record<string, unknown>) => parInstance(env, c, (stub, client, refs) => stub.effacerPont(client, refs));

type Instance = Awaited<ReturnType<typeof instanceDe>>;
/** Un geste sur des questions, porté à l'instance de chacune ; les `ref` qu'elle rend quittent l'index. */
async function parInstance(env: Env, c: Record<string, unknown>, geste: (stub: Instance, client: string, refs: string[]) => Promise<string[]>): Promise<Issue> {
  const client = chaine(c.client);
  const refs = Array.isArray(c.refs) ? c.refs : null;
  if (!CLIENT.test(client) || !refs || !refs.length || refs.length > BORNES_PONT.releve || !refs.every((x) => typeof x === "string" && REF.test(x))) return refus(400, "champs invalides");
  const parTitulaire = new Map<string, { zone: string; refs: string[] }>();
  for (const ref of new Set(refs as string[])) {
    const i = await indexDe(env, client, ref);
    if (!i) continue;
    const g = parTitulaire.get(i.titulaire) ?? { zone: i.zone, refs: [] };
    g.refs.push(ref);
    parTitulaire.set(i.titulaire, g);
  }
  for (const [titulaire, g] of parTitulaire) {
    // Quittent l'index : les questions arrivées à leur fin, et celles que l'instance ne connaît plus. Pas celles qui attendent.
    const aRetirer = await geste(await instanceDe(env, titulaire, g.zone), client, g.refs);
    for (const ref of aRetirer) await env.ANNUAIRE.prepare("DELETE FROM pont_questions WHERE client = ? AND ref = ?").bind(client, ref).run();
  }
  return { statut: 204 };
}

/** Le titulaire effacé : ses liens et l'index de ses questions quittent l'annuaire avec lui (le lot de l'effacement). */
export const aEffacer = (env: Env, titulaire: string): D1PreparedStatement[] => [
  env.ANNUAIRE.prepare("DELETE FROM ponts WHERE titulaire = ?").bind(titulaire),
  env.ANNUAIRE.prepare("DELETE FROM pont_questions WHERE titulaire = ?").bind(titulaire),
];

/**
 * L'adresse du titulaire a changé : ses liens s'éteignent. Le lien se fait par l'adresse, égale au « compte » du gestionnaire
 * chez l'entreprise, qui porte encore l'ancienne : gardé, il resterait allumé à l'écran sans que rien n'arrive plus. Le
 * titulaire le rallume s'il le veut. Une panne ici ne défait pas le changement d'adresse : un lien resté dans l'annuaire porte
 * l'ancienne empreinte, qui n'est plus celle du titulaire, et ne dépose donc plus rien (TITULAIRE_DU_LIEN).
 */
export async function eteindreApresChangement(env: Env, titulaire: string, zone: string): Promise<void> {
  const { meta } = await env.ANNUAIRE.prepare("DELETE FROM ponts WHERE titulaire = ?").bind(titulaire).run();
  if (meta.changes > 0) await (await instanceDe(env, titulaire, zone)).eteindrePonts();
}
