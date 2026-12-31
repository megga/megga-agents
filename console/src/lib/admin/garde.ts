import "server-only";
import { notFound, redirect } from "next/navigation";
import { after, connection } from "next/server";
import { cache } from "react";
import { Refus } from "@/lib/agents";
import { codeMailAttendu, PAGE_CODE_MAIL, session, sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { type Delais, lireJson } from "@/lib/corps-borne";
import { avecPlace } from "@/lib/corps-en-vol";
import type { Base } from "@/lib/donnees/base";
import { exiger, exigerClient, peut, voitClient, type Acces } from "./acces";
import { cheminEspace, CHOIX_ESPACE } from "@/lib/espace";
import { atelierBranche, RefusChamps } from "./atelier";
import type { Droit } from "./droits";
import { noter } from "./journal";
import { prechauffer } from "./prechauffage";
import { accesDe, adresseAProuver } from "./membres";
import { TA } from "./textes";
import { CODE_RECOPIE } from "@/lib/recopie-confirmee";
import { entetes, surApp, versApp } from "@/lib/hotes";

// Le seul point de contrôle de l'admin : chaque route de /api/admin est exportée par garde, gardeMembre ou gardeSession,
// chaque page appelle gardePage. Rien n'est décidé par l'écran seul ; un droit retiré vaut à la requête suivante.

/** La marque d'une route gardée (tests/admin/routes.test.ts vérifie que chaque route la porte). */
export const GARDE = Symbol("garde");

/**
 * detail : ce que le journal garde du geste (puis nettoyé et coupé), au lieu du corps entier ; pour un corps qui porte ce
 * qu'un autre membre ne doit pas lire au journal (les tarifs d'achat, réservés à couts.voir).
 * corpsMax : la limite du corps, en octets, pour un geste qui en envoie plus de 64 Kio (CORPS_MAX, lib/corps-borne.ts), et la
 * phrase de son refus (413) ; sans phrase, TA.corpsObjet. Un tel corps tient une place du membre (la réserve admin de
 * lib/corps-en-vol.ts, ADMIN_MAX octets au plus) jusqu'à la fin du geste.
 */
export type Regle<P> = {
  droit: Droit;
  client?: (p: P) => string;
  action?: string;
  cible?: (p: P, corps: unknown) => string | null;
  detail?: (corps: unknown, params: P) => unknown;
  corpsMax?: { octets: number; refus?: string };
};
/**
 * preciser : ce que le journal garde de ce geste, quand le traitement le sait mieux que la règle (la base réellement envoyée
 * à l'atelier) ; appelé, il remplace regle.detail pour l'issue du geste, réussie ou refusée ensuite. Nettoyé et coupé comme lui.
 */
export type Contexte<P> = { acces: Acces; params: P; corps: unknown; requete: Request; db: Base; preciser: (detail: unknown) => void };
export type Gestionnaire<P> = ((requete: Request, ctx: { params: Promise<P> }) => Promise<Response>) & { [GARDE]: true };

type Compte = { id: string; email: string; name: string };

/** Une écriture ne vient que de la console : l'origine de la requête, ou celle de BETTER_AUTH_URL (derrière un relais). */
export function origineAdmise(requete: Request, env: Record<string, string | undefined> = process.env): boolean {
  const origine = requete.headers.get("origin");
  if (!origine) return false;
  const admises = [new URL(requete.url).origin];
  // L'admin (BETTER_AUTH_URL) et l'espace client (APP_URL, lib/hotes.ts) : les deux adresses de la même console.
  for (const url of [env.BETTER_AUTH_URL, env.APP_URL]) {
    try {
      if (url) admises.push(new URL(url).origin);
    } catch {
      // une adresse illisible n'admet rien de plus
    }
  }
  return admises.includes(origine);
}

const lecture = (requete: Request) => requete.method === "GET" || requete.method === "HEAD";

/** Le corps d'une écriture : null s'il est illisible ou n'a pas été lu ; borner lève alors son refus, juste avant traiter. */
type Lu = { corps: unknown; borner: () => void };

/** Le corps, lu jusqu'à sa limite ; trop lourd, il est null aussi pour le journal, et son refus est un 413. */
async function lireCorps(requete: Request, max?: number, refus: string = TA.corpsObjet, delais?: Delais): Promise<Lu> {
  const lu = lecture(requete) ? null : await lireJson(requete, max, delais);
  return {
    corps: lu && lu !== "trop" ? lu.corps : null,
    borner: () => {
      if (lu === "trop") throw new Refus(413, refus);
    },
  };
}

/** Un gros corps sans place : pas lu, null pour le journal ; le refus d'une panne passagère. */
const SANS_PLACE: Lu = {
  corps: null,
  borner: () => {
    throw new Refus(503, TA.erreurInterne);
  },
};

/** Un refus en JSON : sa phrase, et pour un refus de l'atelier, ses messages champ par champ (ErreursChamps). */
function reponseRefus(e: Refus): Response {
  const champs = e instanceof RefusChamps && e.champs.length ? { champs: e.champs } : {};
  return Response.json({ erreur: e.message, ...champs }, { status: e.statut });
}

/**
 * traiter rend une Response (rendue telle quelle), une valeur (en JSON) ou rien (204, comme un retrait) ;
 * un Refus, son statut ; le reste, 500 sans détail.
 */
async function issue(faire: () => Promise<unknown>, noterIssue: (resultat: string) => Promise<void>): Promise<Response> {
  try {
    const r = await faire();
    const reponse = r instanceof Response ? r : r === undefined ? new Response(null, { status: 204 }) : Response.json(r);
    await noterIssue(reponse.ok ? "ok" : `refuse ${reponse.status}`);
    return reponse;
  } catch (e) {
    // Un geste de Better Auth que la recopie n'a pas confirmé (lib/recopie-confirmee.ts) : 503, comme exigerRecopie.
    const recopie = (e as { body?: { code?: unknown } } | null)?.body?.code === CODE_RECOPIE;
    const r = e instanceof Refus ? e : recopie ? new Refus(503, TA.erreurInterne) : null;
    if (r) {
      await noterIssue(`refuse ${r.statut}`);
      return reponseRefus(r);
    }
    console.error("admin :", e);
    await noterIssue("erreur");
    return Response.json({ erreur: TA.erreurInterne }, { status: 500 });
  }
}

/** Note une issue ; une panne du journal part à console.error et ne change jamais la réponse du geste. */
function journaliste(db: Base, compte: Compte, action: string | undefined, cible: string | null, detail: () => unknown) {
  return async (resultat: string): Promise<void> => {
    if (!action) return;
    try {
      await noter(db, { qui: compte.id, courriel: compte.email, action, cible, resultat, detail: detail() });
    } catch (e) {
      console.error("journal de l'admin :", e);
    }
  };
}

function cibleDe<P>(regle: Pick<Regle<P>, "cible" | "client">, params: P, corps: unknown): string | null {
  try {
    if (regle.cible) return regle.cible(params, corps);
    return regle.client ? `client:${regle.client(params)}` : null;
  } catch {
    return null;
  }
}

const marquer = <P>(f: (requete: Request, ctx: { params: Promise<P> }) => Promise<Response>): Gestionnaire<P> =>
  Object.assign(f, { [GARDE]: true as const });

/**
 * Ordre : session (401), membre en cours (404), hors GET l'origine (403), le droit (403), le client (404), le corps trop lourd
 * (413) ou sans place (503), puis traiter. Le corps se lit avant l'origine, le droit et le client : le journal garde aussi ce
 * que demandait un geste refusé (cible, detail). Avec corpsMax, il ne se lit que pour un membre : un autre ne laisse rien au
 * journal.
 */
export function garde<P extends Record<string, string>>(regle: Regle<P>, traiter: (c: Contexte<P>) => Promise<unknown>): Gestionnaire<P> {
  return gardeDe(regle, traiter);
}

/**
 * Pour les gestes d'un membre sur son propre compte (Mon compte) : le même ordre que garde (session 401, membre en cours 404
 * sans rien au journal, hors GET l'origine 403), sans exiger de droit ni de client.
 */
export function gardeMembre<P extends Record<string, string>>(
  regle: Omit<Regle<P>, "droit" | "client">,
  traiter: (c: Contexte<P>) => Promise<unknown>,
): Gestionnaire<P> {
  return gardeDe(regle, traiter);
}

/** garde et gardeMembre : le droit et le client ne sont vérifiés que si la règle les nomme. */
function gardeDe<P extends Record<string, string>>(
  regle: Omit<Regle<P>, "droit"> & { droit?: Droit },
  traiter: (c: Contexte<P>) => Promise<unknown>,
): Gestionnaire<P> {
  return marquer<P>(async (requete, ctx) => {
    await connection(); // à la requête seulement, jamais pré-rendue à la construction
    const s = await sessionDe(requete);
    if (!s) return Response.json({ erreur: TA.connectezVous }, { status: 401 });
    // Entré par son mot de passe seul, un membre n'agit qu'après le code reçu par e-mail.
    if (codeMailAttendu(s)) return Response.json({ erreur: TA.codeMailAttendu }, { status: 401 });
    const db = await pret();
    // Un membre qui n'a pas prouvé son adresse, même si sa session ne porte pas la marque : la table fait foi.
    if (await adresseAProuver(db, s.user.id)) return Response.json({ erreur: TA.codeMailAttendu }, { status: 401 });
    const params = await ctx.params;
    const geste = ({ corps, borner }: Lu) => {
      let membre = false; // un non-membre (404) ne laisse rien au journal : l'inscription est ouverte, le journal ne doit pas grossir de ses appels
      let precis: { detail: unknown } | null = null;
      const detail = () => (precis ? precis.detail : regle.detail ? regle.detail(corps, params) : corps);
      const noterMembre = journaliste(db, s.user, regle.action, cibleDe(regle, params, corps), detail);
      const noterIssue = async (resultat: string) => {
        if (membre) await noterMembre(resultat);
      };
      return issue(async () => {
        const acces = await accesDe(db, s.user);
        if (!acces) throw new Refus(404, TA.introuvable);
        membre = true;
        if (!lecture(requete) && !origineAdmise(requete)) throw new Refus(403, TA.origineRefusee);
        if (regle.droit) exiger(acces, regle.droit);
        if (regle.client) exigerClient(acces, regle.client(params));
        borner();
        const preciser = (d: unknown) => {
          precis = { detail: d };
        };
        return traiter({ acces, params, corps, requete, db, preciser });
      }, noterIssue);
    };
    const { corpsMax } = regle;
    if (!corpsMax) return geste(await lireCorps(requete));
    // L'accès est relu après la lecture (geste) : retiré pendant que le corps arrivait, il ne vaut plus.
    const membreDAbord = async () => {
      if (!(await accesDe(db, s.user))) throw new Refus(404, TA.introuvable);
      const reponse = await avecPlace("admin", s.user.id, requete, async ({ max, delais }) =>
        geste(await lireCorps(requete, Math.min(max, corpsMax.octets), corpsMax.refus, delais)));
      return reponse ?? geste(SANS_PLACE);
    };
    return issue(membreDAbord, async () => {});
  });
}

/**
 * Pour qui n'est pas encore membre (rejoindre par une invitation) : une session et la bonne origine suffisent.
 * Ouverte à tout compte : le journal ne note du corps que ce que regle.detail en garde, jamais le corps entier.
 */
export function gardeSession<P extends Record<string, string>>(
  regle: { action: string; detail: (corps: unknown) => unknown },
  traiter: (c: { compte: Compte; params: P; corps: unknown; db: Base }) => Promise<unknown>,
): Gestionnaire<P> {
  return marquer<P>(async (requete, ctx) => {
    await connection(); // à la requête seulement, jamais pré-rendue à la construction
    const s = await sessionDe(requete);
    if (!s) return Response.json({ erreur: TA.connectezVous }, { status: 401 });
    const db = await pret();
    const params = await ctx.params;
    const { corps, borner } = await lireCorps(requete);
    const compte = { id: s.user.id, email: s.user.email, name: s.user.name };
    return issue(async () => {
      if (!lecture(requete) && !origineAdmise(requete)) throw new Refus(403, TA.origineRefusee);
      borner();
      return traiter({ compte, params, corps, db });
    }, journaliste(db, compte, regle.action, null, () => regle.detail(corps)));
  });
}

/**
 * L'accès du compte, relu dans la base à chaque requête comme avant, mais une seule fois par rendu : la coquille de l'admin
 * et sa page le demandent chacune (cache de React, vidé à la requête suivante).
 */
const accesDuRendu = cache(async (id: string, email: string, name: string) => accesDe(await pret(), { id, email, name }));

/**
 * Pour une page : sans session, la connexion puis retour à /admin ; sinon 404 pour qui n'a pas le droit ou le client.
 * connection() d'abord : une page de l'admin ne se rend qu'à la requête, jamais dans un préchargement (la fin d'accès
 * se compare à l'heure du moment, et un droit retiré doit valoir tout de suite).
 */
export async function gardePage(droit?: Droit, client?: string): Promise<Acces> {
  const a = await gardeMembrePage(droit, client);
  // Un client n'a rien dans l'admin : chaque page le renvoie à son espace (ou au choix de l'entreprise), avant d'en rien calculer.
  const espace = arriveeDuClient(a);
  if (espace) redirect(versApp(espace, await entetes()));
  // Une fois la réponse partie, les lectures de l'atelier que les sections du membre feront sont relancées si elles manquent
  // (prechauffage.ts) : à l'ouverture comme à chaque clic, le clic suivant les trouve gardées. Une lecture déjà gardée, ou en
  // cours, est laissée : la coquille et la page qui le demandent ensemble ne doublent aucun appel. Hors d'une requête (les
  // essais), after lève : rien ne part.
  try {
    after(() => prechauffer(a));
  } catch {}
  return a;
}

/** Le membre d'une page, sans le renvoi d'un client vers son espace : pour l'espace lui-même (gardeEspace). */
export async function gardeMembrePage(droit?: Droit, client?: string): Promise<Acces> {
  await connection();
  const s = await session();
  // Sur l'espace client, la connexion des clients ramène à « / », qui mène à l'espace ; sur l'admin, l'entrée de l'équipe
  // mène à /admin.
  if (!s) redirect(surApp(await entetes()) ? "/connexion" : "/admin/connexion");
  // Entré par son mot de passe seul : le code reçu par e-mail d'abord.
  if (codeMailAttendu(s) || (await adresseAProuver(await pret(), s.user.id))) redirect(PAGE_CODE_MAIL);
  const a = await accesDuRendu(s.user.id, s.user.email, s.user.name);
  if (!a || (droit && !peut(a, droit)) || (client !== undefined && !voitClient(a, client))) notFound();
  return a;
}

/** Le droit de l'espace du client, en plus de clients.voir : préparer ses versions (DROIT_ACCUEIL de lib/accueil.ts). */
export const DROIT_ESPACE = "versions.preparer" as const;

/** Les entreprises dont la règle de l'espace ouvre l'espace à un client : externe, clients.voir, versions.preparer, l'atelier branché. */
export function espacesDuClient(a: Acces): string[] {
  if (!a.externe || a.perimetre === "tous" || !peut(a, "clients.voir") || !peut(a, DROIT_ESPACE) || !atelierBranche()) return [];
  return a.perimetre.filter((c) => voitClient(a, c));
}

/**
 * L'espace d'un client d'une seule entreprise, si la règle de l'espace la lui ouvre ; sinon null. Un client de plusieurs
 * entreprises n'a pas d'espace à lui seul : arriveeDuClient le mène au choix.
 */
export function espaceDArrivee(a: Acces): string | null {
  const siens = espacesDuClient(a);
  return a.perimetre.length === 1 && siens.length === 1 ? cheminEspace(siens[0]) : null;
}

/**
 * Où arrive un client après sa connexion ou son invitation : l'espace de son entreprise ; s'il en a plusieurs, la page où il
 * choisit (app/accueil/page.tsx). Null pour les autres : l'admin, comme avant, plutôt qu'une page introuvable.
 */
export function arriveeDuClient(a: Acces): string | null {
  return espacesDuClient(a).length > 1 ? CHOIX_ESPACE : espaceDArrivee(a);
}
