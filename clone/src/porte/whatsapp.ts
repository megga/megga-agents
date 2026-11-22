// WhatsApp (lot C1.5c, choix de Julien du 22.11.2026) : un seul numéro MEGGA, dédié aux clones et partagé par tous les
// titulaires. Chacun y relie son propre numéro depuis l'app (un lien ouvre WhatsApp avec un code déjà rempli) ; ensuite,
// chaque message reçu de ce numéro va à son clone, et à lui seul. Un numéro inconnu ne touche aucun clone.
//
// Meta appelle la porte (POST /whatsapp, signé avec le secret de l'app : X-Hub-Signature-256). La porte répond tout de
// suite 200 ; l'instance du titulaire fait la tâche et envoie la réponse elle-même (repondreWhatsapp), pour qu'une tâche
// longue ne soit jamais coupée. Aucun numéro n'est gardé en clair ; une réponse qui contient une donnée de classe A
// n'est jamais écrite sur WhatsApp : elle reste dans l'app.

import { contientA } from "../../passerelle/src/classes";
import type { Env } from "../env";
import { egal, hmac } from "../titulaire/chiffrement";

/** Les textes que MEGGA écrit sur WhatsApp (relus avec les autres textes en fin de lot). */
export const TW = {
  relie: "C'est fait : ce numéro parle maintenant à votre clone.",
  codeInvalide: "Ce code ne vaut plus.",
  inconnu: "Ce numéro n'est relié à aucun clone. https://app.megga.ai/clone",
  texteSeulement: "Je ne lis que le texte.",
  voirApp: "Ma réponse contient une donnée sensible : elle est dans l'app.",
  tropVite: "Trop de messages.",
  panne: "Un souci est survenu.",
} as const;

const VALIDITE_CODE_MS = 10 * 60_000;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 signes, sans 0, O, 1, I
const CODE = /\bMEGGA-([A-HJ-NP-Z2-9]{12})\b/;
const LONGUEUR_MAX = 4000; // un message WhatsApp en compte 4 096

export const whatsappBranche = (env: Env) => !!(env.WHATSAPP_JETON && env.WHATSAPP_SECRET && env.WHATSAPP_NUMERO_ID);
const chiffres = (numero: string) => numero.replace(/\D/g, "");
const empreinteNumero = (env: Env, numero: string) => hmac(env.CLE_ANNUAIRE, `whatsapp:${chiffres(numero)}`);
const empreinteCode = (env: Env, code: string) => hmac(env.CLE_ANNUAIRE, `whatsapp-code:${code}`);

/** Un code de liaison : 12 signes tirés au hasard (60 bits), impossible à deviner pour relier son numéro au clone d'un autre. */
function tirerCode(): string {
  const o = crypto.getRandomValues(new Uint8Array(12));
  return [...o].map((x) => ALPHABET[x % 32]).join("");
}

// ---------- Les gestes de la console (POST /interne/whatsapp/…, avec son jeton) ----------

/** Un code de liaison pour ce titulaire (le précédent ne vaut plus), et le lien qui ouvre WhatsApp avec le code rempli. */
export async function nouveauCode(env: Env, titulaire: string): Promise<{ code: string; lien: string | null }> {
  await env.ANNUAIRE.prepare("DELETE FROM whatsapp_codes WHERE titulaire = ? OR expire_le < ?").bind(titulaire, Date.now()).run();
  const code = `MEGGA-${tirerCode()}`;
  await env.ANNUAIRE.prepare("INSERT INTO whatsapp_codes (empreinte, titulaire, expire_le) VALUES (?, ?, ?)")
    .bind(await empreinteCode(env, code), titulaire, Date.now() + VALIDITE_CODE_MS)
    .run();
  const numero = chiffres(env.WHATSAPP_NUMERO ?? "");
  return { code, lien: numero ? `https://wa.me/${numero}?text=${encodeURIComponent(code)}` : null };
}

/** Le numéro relié à ce titulaire : ses deux derniers chiffres seulement, ou null ; et si WhatsApp est branché. */
export async function etat(env: Env, titulaire: string): Promise<{ branche: boolean; relie: string | null }> {
  const l = await env.ANNUAIRE.prepare("SELECT fin FROM whatsapp_numeros WHERE titulaire = ?").bind(titulaire).first<{ fin: string }>();
  return { branche: whatsappBranche(env), relie: l?.fin ?? null };
}

/** Délier le numéro de ce titulaire (et ses codes en cours) : rejouable. Sert aussi à l'effacement. */
export async function delier(env: Env, titulaire: string): Promise<void> {
  await env.ANNUAIRE.batch([
    env.ANNUAIRE.prepare("DELETE FROM whatsapp_numeros WHERE titulaire = ?").bind(titulaire),
    env.ANNUAIRE.prepare("DELETE FROM whatsapp_codes WHERE titulaire = ?").bind(titulaire),
  ]);
}

// ---------- Meta ----------

/** L'abonnement de Meta (GET /whatsapp) : le jeton de vérification choisi à la configuration, puis le défi rendu tel quel. */
export function verification(env: Env, url: URL): Response {
  const jeton = url.searchParams.get("hub.verify_token") ?? "";
  const ok = url.searchParams.get("hub.mode") === "subscribe" && !!env.WHATSAPP_VERIFICATION && jeton.length === env.WHATSAPP_VERIFICATION.length && egal(jeton, env.WHATSAPP_VERIFICATION);
  return ok ? new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 }) : new Response(null, { status: 403 });
}

/** La signature de Meta : « sha256= » suivi du HMAC-SHA256 du corps brut, avec le secret de l'app. */
async function signatureValable(env: Env, brut: string, entete: string | null): Promise<boolean> {
  if (!env.WHATSAPP_SECRET || !entete?.startsWith("sha256=")) return false;
  const attendu = await hmac(env.WHATSAPP_SECRET, brut);
  const recu = entete.slice(7).toLowerCase();
  return recu.length === attendu.length && egal(recu, attendu);
}

type MessageMeta = { from?: string; id?: string; type?: string; text?: { body?: string } };

/** Les messages d'un appel de Meta (les accusés de lecture et autres statuts sont ignorés). */
function messagesDe(corps: unknown): MessageMeta[] {
  const c = corps as { object?: string; entry?: { changes?: { value?: { messages?: MessageMeta[] } }[] }[] };
  if (c?.object !== "whatsapp_business_account") return [];
  return (c.entry ?? []).flatMap((e) => (e.changes ?? []).flatMap((ch) => ch.value?.messages ?? []));
}

/** Écrire sur WhatsApp, depuis le numéro de MEGGA. Une panne est consignée (le statut seul), jamais levée. */
export async function ecrire(env: Env, a: string, texte: string): Promise<void> {
  if (!whatsappBranche(env)) return;
  try {
    const r = await fetch(`https://graph.facebook.com/v23.0/${env.WHATSAPP_NUMERO_ID}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.WHATSAPP_JETON}`, "content-type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: chiffres(a), type: "text", text: { body: texte.slice(0, LONGUEUR_MAX) } }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) console.log(JSON.stringify({ whatsapp: "envoi-refuse", statut: r.status }));
  } catch (e) {
    console.log(JSON.stringify({ whatsapp: "envoi-impossible", genre: e instanceof Error ? e.name : "inconnue" }));
  }
}

/** La réponse du clone telle qu'elle part sur WhatsApp : jamais une donnée de classe A (elle reste dans l'app). */
export function pourWhatsapp(reponse: string): string {
  return contientA(reponse) ? TW.voirApp : reponse;
}

/**
 * Un appel de Meta. Refusé (401) sans signature valable ; sinon 200 tout de suite, et chaque message traité à part
 * (attendre : la file des tâches à garder en vie, ctx.waitUntil).
 */
export async function recevoir(
  env: Env,
  r: Request,
  attendre: (p: Promise<unknown>) => void,
  versClone: (titulaire: string, numero: string, texte: string) => Promise<void>,
): Promise<Response> {
  if (!whatsappBranche(env)) return new Response(null, { status: 404 });
  const brut = await r.text();
  if (!(await signatureValable(env, brut, r.headers.get("x-hub-signature-256")))) return new Response(null, { status: 401 });
  let corps: unknown;
  try {
    corps = JSON.parse(brut);
  } catch {
    return new Response(null, { status: 400 });
  }
  const maintenant = Date.now();
  attendre(env.ANNUAIRE.prepare("DELETE FROM whatsapp_vus WHERE le < ?").bind(maintenant - 2 * 86_400_000).run());
  for (const m of messagesDe(corps)) attendre(traiter(env, m, maintenant, versClone).catch(() => console.log(JSON.stringify({ whatsapp: "erreur" }))));
  return new Response(null, { status: 200 });
}

async function traiter(env: Env, m: MessageMeta, maintenant: number, versClone: (titulaire: string, numero: string, texte: string) => Promise<void>): Promise<void> {
  if (!m.from || !m.id) return;
  // Un message déjà vu (Meta renvoie quand il n'a pas eu sa réponse à temps) : rien de plus.
  const vu = await env.ANNUAIRE.prepare("INSERT OR IGNORE INTO whatsapp_vus (id, le) VALUES (?, ?)").bind(m.id.slice(0, 200), maintenant).run();
  if (!vu.meta.changes) return;
  const empreinte = await empreinteNumero(env, m.from);
  // Un numéro inconnu, ou qui envoie trop : compté avant tout le reste, par son empreinte.
  if (!(await env.DEBIT_ADRESSE.limit({ key: `whatsapp:${empreinte}` })).success) return;
  const texte = m.type === "text" ? (m.text?.body ?? "").trim() : "";
  const code = texte.match(CODE);
  if (code) return lier(env, m.from, empreinte, `MEGGA-${code[1]}`);
  const lien = await env.ANNUAIRE.prepare(
    "SELECT w.titulaire FROM whatsapp_numeros w JOIN titulaires t ON t.id = w.titulaire AND t.etat = 'actif' WHERE w.empreinte = ?",
  )
    .bind(empreinte)
    .first<{ titulaire: string }>();
  if (!lien) return ecrire(env, m.from, TW.inconnu);
  if (!texte) return ecrire(env, m.from, TW.texteSeulement);
  await versClone(lien.titulaire, m.from, texte.slice(0, 4000));
}

/** Relier le numéro qui envoie un code valable au titulaire qui l'a demandé ; le numéro d'avant de ce titulaire est délié. */
async function lier(env: Env, numero: string, empreinte: string, code: string): Promise<void> {
  const c = await env.ANNUAIRE.prepare("SELECT titulaire, expire_le FROM whatsapp_codes WHERE empreinte = ?").bind(await empreinteCode(env, code)).first<{ titulaire: string; expire_le: number }>();
  if (!c || c.expire_le < Date.now()) return ecrire(env, numero, TW.codeInvalide);
  await env.ANNUAIRE.batch([
    env.ANNUAIRE.prepare("DELETE FROM whatsapp_codes WHERE titulaire = ?").bind(c.titulaire),
    env.ANNUAIRE.prepare("DELETE FROM whatsapp_numeros WHERE titulaire = ? OR empreinte = ?").bind(c.titulaire, empreinte),
    env.ANNUAIRE.prepare("INSERT INTO whatsapp_numeros (empreinte, titulaire, fin, lie_le) VALUES (?, ?, ?, ?)").bind(empreinte, c.titulaire, chiffres(numero).slice(-2), Date.now()),
  ]);
  await ecrire(env, numero, TW.relie);
}
