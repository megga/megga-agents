// Les routes d'administration des entreprises (plan 26.E, E1), pour MEGGA seule :
//
//   POST /interne/admin/creer       { entreprise, zone, config }
//   POST /interne/admin/configurer  { entreprise, config }
//   POST /interne/admin/ouvrir      { entreprise }
//   POST /interne/admin/couper      { entreprise }
//   POST /interne/admin/relancer    { entreprise }
//   POST /interne/admin/effacer     { entreprise, listes_videes? }          (src/entreprise/effacement.ts)
//   POST /interne/admin/emettre     { entreprise, sens: "recu", portee } ou { entreprise, sens: "emis" }
//   POST /interne/admin/retirer     { entreprise, sens, portee?, version }
//   POST /interne/admin/empreintes  { entreprise }
//   POST /interne/admin/gestes      { entreprise, role }                    (src/entreprise/gestes.ts)
//   POST /interne/admin/accorder    { entreprise, role, empreinte, lectures }
//   POST /interne/admin/essai       { entreprise, texte, personne? } ou { entreprise, personne, rang? }
//   GET  /interne/admin/effacements
//
// Fermées par défaut : ADMINISTRATION vaut « fermee », ou l'heure où elles se referment seules. Fermées, elles répondent comme une
// route inconnue. Ouvertes, elles demandent la clé d'un opérateur. Chaque geste accepté laisse un acte à son nom ; un effacement,
// un par étape franchie ; la lecture des effacements, aucun. Une clé refusée se compte dans `refus_porte`, sans adresse.
//
// La base de routage et l'instance s'écrivent l'une après l'autre, sans transaction commune : ce qui ouvre s'écrit en dernier, ce
// qui ferme en premier. Chaque route se rejoue, et finit ce qu'un premier passage a laissé à moitié, sauf `emettre` et `essai ecrire` :
// rejoués, l'un émet une version de plus, l'autre écrit le message une seconde fois.

import { egal } from "../../../src/titulaire/chiffrement";
import { ATTENTE_MESSAGES, MESSAGE_MAX, type Rang } from "../entreprise/arrivee";
import { ConfigInvalide, lireConfig, ROLE } from "../entreprise/config";
import { effacements, effacer } from "../entreprise/effacement";
import { type Entreprise, ORPHELINE_MS } from "../entreprise/instance";
import { cleDeZone, VERSIONS_MAX } from "../entreprise/magasin";
import { FIL_SIGNES } from "../entreprise/plafonds";
import type { Env } from "../env";
import { debitAdmin, type Motif } from "./debit";
import { clePresentee, CORPS_ADMIN_DELAI_MS, CORPS_ADMIN_MAX, erreur, introuvable, lireObjet, Refus, reponse, tropVite } from "./http";
import { accorder, acte, type Acte, empreintesDe, instanceDe, type LigneEntreprise, lireEntreprise, type Portee, PORTEES, requeteEntreprise, sha256, tirerCle, tirerSecret } from "./routage";

const RACINE = "/interne/admin/";
export const estAdministration = (chemin: string) => chemin.startsWith(RACINE);

/** L'administration ne s'ouvre pas pour plus longtemps : une heure de fin plus lointaine vaut « fermee ». */
export const OUVERTURE_MAX_MS = 2 * 3_600_000;
/**
 * « ouvrir » refuse toujours en production : aucun message d'une personne réelle n'entre avant que les modèles soient servis en
 * Europe. La PR d'E2b passe cette constante à vrai ; un essai la fige.
 */
export const OUVERTURE_EN_PRODUCTION: boolean = false;
/** Une émission plus lente ne rend pas sa clé. La moitié d'ORPHELINE_MS (instance.ts) : le reste couvre l'écart entre deux horloges. */
const EMISSION_MAX_MS = ORPHELINE_MS / 2;

/** L'heure de fin, écrite exactement ainsi : une date que JavaScript arrondirait (le 30 février) est refusée. */
function ouverte(reglage: string | undefined, maintenant: number): boolean {
  if (!reglage || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(reglage)) return false;
  const fin = Date.parse(reglage);
  if (!Number.isFinite(fin) || new Date(fin).toISOString() !== reglage.replace("Z", ".000Z")) return false;
  return fin > maintenant && fin - maintenant <= OUVERTURE_MAX_MS;
}

/** L'opérateur de cette clé, ou null. Chaque ligne est comparée, à temps constant : la durée ne dit ni laquelle, ni combien. */
async function operateurDe(env: Env, cle: string): Promise<string | null> {
  if (!cle) return null;
  const presentee = await sha256(cle);
  let trouve: string | null = null;
  for (const ligne of (env.CLES_ADMIN_ENTREPRISES ?? "").split(",")) {
    const m = ligne.trim().match(/^([A-Za-z0-9_-]{1,64}):([0-9a-f]{64})$/);
    if (m && egal(m[2], presentee)) trouve ??= m[1];
  }
  return trouve;
}

interface Demande {
  env: Env;
  corps: Record<string, unknown>;
  entreprise: string;
  operateur: string;
  maintenant: number;
  horloge: () => number;
}

const GESTES: Record<string, { champs: string[]; faire: (d: Demande) => Promise<Record<string, unknown>> }> = {
  creer: { champs: ["zone", "config"], faire: creer },
  configurer: { champs: ["config"], faire: configurer },
  ouvrir: { champs: [], faire: ouvrir },
  couper: { champs: [], faire: couper },
  relancer: { champs: [], faire: relancer },
  effacer: { champs: ["listes_videes"], faire: effacerParEtapes },
  emettre: { champs: ["sens", "portee"], faire: emettre },
  retirer: { champs: ["sens", "portee", "version"], faire: retirer },
  empreintes: { champs: [], faire: empreintes },
  gestes: { champs: ["role"], faire: gestes },
  accorder: { champs: ["role", "empreinte", "lectures"], faire: accorderLaListe },
  essai: { champs: ["texte", "personne", "rang"], faire: essai },
};

export async function administrer(env: Env, r: Request, horloge: () => number = Date.now, compter: (motif: Motif) => void = () => {}): Promise<Response> {
  if (!ouverte(env.ADMINISTRATION, horloge())) return introuvable();
  const debit = await debitAdmin(env, r);
  if (debit === "sans-adresse") return erreur("requête refusée");
  if (debit === "trop") {
    compter("admin_debit");
    return tropVite();
  }
  const operateur = await operateurDe(env, clePresentee(r));
  if (!operateur) {
    compter("admin_cle");
    return erreur("non autorisé", 401);
  }
  const nom = new URL(r.url).pathname.slice(RACINE.length);
  try {
    if (r.method === "GET" && nom === "effacements") return reponse({ effacements: await effacements(env, horloge()) });
    const geste = r.method === "POST" && Object.hasOwn(GESTES, nom) ? GESTES[nom] : null;
    if (!geste) return introuvable();
    const corps = await lireObjet(r, ["entreprise", ...geste.champs], CORPS_ADMIN_MAX, CORPS_ADMIN_DELAI_MS);
    // L'heure du geste est celle d'après la lecture du corps : retenu, il ne passe pas la fermeture et ne vieillit pas le geste.
    const maintenant = horloge();
    if (!ouverte(env.ADMINISTRATION, maintenant)) return introuvable();
    if (typeof corps.entreprise !== "string" || !/^[a-z0-9][a-z0-9-]{1,62}$/.test(corps.entreprise)) throw new Refus("entreprise : identifiant non valable");
    return reponse(await geste.faire({ env, corps, entreprise: corps.entreprise, operateur, maintenant, horloge }));
  } catch (e) {
    if (e instanceof Refus) return erreur(e.message, e.statut, e.plus);
    if (e instanceof ConfigInvalide) return erreur(e.message);
    // La base ou l'instance n'a pas répondu, peut-être au milieu : la route se rejoue. Le message de l'erreur n'est pas répété.
    console.log(JSON.stringify({ porte: "administration-en-panne", route: nom, erreur: (e as Error)?.name ?? "inconnue" }));
    return erreur("interrompu : rejouer la même commande", 503);
  }
}

// ---------- Ce que les gestes partagent ----------

const noter = (d: Demande, nom: Acte, portee?: string) => acte(d.env, { entreprise: d.entreprise, acte: nom, operateur: d.operateur, portee, le: d.maintenant });

async function connue(d: Demande): Promise<LigneEntreprise> {
  const l = await lireEntreprise(d.env, d.entreprise);
  if (!l) throw new Refus("entreprise inconnue", 404);
  return l;
}

async function vivante(d: Demande): Promise<LigneEntreprise> {
  const l = await connue(d);
  if (l.etat === "efface") throw new Refus("entreprise effacée", 409);
  return l;
}

/** L'instance d'accord avec la base de routage, et l'état relu ; un effacement croisé l'emporte sur le geste. */
async function accordee(d: Demande, zone: string): Promise<LigneEntreprise> {
  const l = await accorder(d.env, d.entreprise, zone);
  if (l.etat === "efface") throw new Refus("entreprise effacée", 409);
  return l;
}

const aFinir = () => new Refus("création à finir : rejouer « creer »", 409);

// ---------- Les gestes ----------

async function creer(d: Demande) {
  const { env, entreprise } = d;
  const zone = typeof d.corps.zone === "string" ? d.corps.zone : "";
  if (!cleDeZone(env, zone)) throw new Refus("zone : non servie");
  // Tout ce qui peut être refusé l'est avant la première écriture.
  const config = lireConfig(d.corps.config, zone);
  const i = await instanceDe(env, entreprise, zone);
  const memeZone = async (l: LigneEntreprise) => {
    if (l.zone !== zone) throw new Refus("entreprise déjà créée dans une autre zone", 409);
    if (l.etat === "efface") {
      // Née après son vidage, l'instance n'aurait plus d'étape pour partir. Pendant la garde, la sienne reste à venir.
      if (l.efface_etape !== "garde") await i.effacer();
      throw new Refus("entreprise effacée : son identifiant ne ressert pas", 409);
    }
    return l;
  };
  const naissance = async (l: LigneEntreprise) => {
    const n = await i.creer({ entreprise, zone, epoque: l.epoque, config, maintenant: d.maintenant });
    if ("refus" in n) throw new Refus(n.refus === "autre_configuration" ? "entreprise déjà créée avec une autre configuration : « configurer » la remplace" : "instance refusée", 409);
  };

  const avant = await lireEntreprise(env, entreprise);
  if (avant) {
    // Rejouée : la ligne est là, l'instance finit ou confirme, et l'acte ne s'écrit que si elle accepte.
    if ((await memeZone(avant)).etat === "coupe" && (await i.etat()).prete) {
      await i.couper();
      throw new Refus("entreprise coupée", 409);
    }
    await naissance(avant);
    await noter(d, "creer").run();
  } else {
    const [, , lue] = await env.ROUTAGE.batch([
      env.ROUTAGE.prepare("INSERT INTO entreprises (id, zone, cree_le) VALUES (?, ?, ?) ON CONFLICT (id) DO NOTHING").bind(entreprise, zone, d.maintenant),
      noter(d, "creer"),
      requeteEntreprise(env, entreprise),
    ]);
    // Relue dans le lot : une création croisée, dans une autre zone, a pu passer la première.
    await naissance(await memeZone((lue.results as unknown as LigneEntreprise[])[0]));
  }
  // L'instance naît coupée : la marque suit l'état relu, une coupure ou un effacement ayant pu passer entre-temps. Ouverte, l'entreprise
  // a déjà eu sa marque levée : rejouer la création ne lève pas une coupure à moitié faite.
  let l = await connue(d);
  if (l.etat !== "ouvert") l = await memeZone(await accorder(env, entreprise, zone));
  return { entreprise, zone, etat: l.etat };
}

/** La configuration entière, à la place de celle qui sert. Jugée comme à la création, pour la zone de l'entreprise, qui ne change pas. */
async function configurer(d: Demande) {
  const { env, entreprise } = d;
  const l = await vivante(d);
  const config = lireConfig(d.corps.config, l.zone);
  const c = await (await instanceDe(env, entreprise, l.zone)).configurer({ config, maintenant: d.maintenant });
  // Un effacement a pu passer pendant ce temps : il l'emporte, et le geste ne laisse pas d'acte.
  await vivante(d);
  if ("refus" in c) throw aFinir();
  await noter(d, "configurer").run();
  return { entreprise, version: c.version, changee: c.changee };
}

async function ouvrir(d: Demande) {
  const { env, entreprise } = d;
  if (env.MODE !== "essai" && !OUVERTURE_EN_PRODUCTION) throw new Refus("ouverture fermée en production", 403);
  const l = await vivante(d);
  if (l.etat === "coupe") throw new Refus("entreprise coupée", 409);
  const i = await (await instanceDe(env, entreprise, l.zone)).etat();
  if (!i.prete) throw aFinir();
  if (i.coupee) throw new Refus("instance coupée : rejouer « couper » ou « relancer »", 409);
  const [, , lue] = await env.ROUTAGE.batch([
    env.ROUTAGE.prepare("UPDATE entreprises SET etat = 'ouvert' WHERE id = ? AND etat = 'essai'").bind(entreprise),
    noter(d, "ouvrir"),
    requeteEntreprise(env, entreprise),
  ]);
  // L'état lu dans le lot : une coupure croisée l'emporte.
  return { entreprise, etat: (lue.results as unknown as LigneEntreprise[])[0].etat };
}

async function couper(d: Demande) {
  const { env, entreprise } = d;
  const l = await vivante(d);
  const i = await instanceDe(env, entreprise, l.zone);
  // Une instance pas encore prête refuse déjà tout : la base de routage suffit, et la création la finira coupée.
  await i.couper();
  await env.ROUTAGE.batch([
    env.ROUTAGE.prepare("UPDATE entreprises SET avant = etat, etat = 'coupe' WHERE id = ? AND etat IN ('essai', 'ouvert')").bind(entreprise),
    noter(d, "couper"),
  ]);
  // Une relance croisée a pu passer entre les deux écritures, ou après : la réponse dit l'état relu.
  return { entreprise, etat: (await accordee(d, l.zone)).etat };
}

async function relancer(d: Demande) {
  const { env, entreprise } = d;
  const l = await vivante(d);
  const i = await instanceDe(env, entreprise, l.zone);
  if (!(await i.etat()).prete) throw aFinir();
  await env.ROUTAGE.batch([env.ROUTAGE.prepare("UPDATE entreprises SET etat = avant, avant = NULL WHERE id = ? AND etat = 'coupe'").bind(entreprise), noter(d, "relancer")]);
  return { entreprise, etat: (await accordee(d, l.zone)).etat };
}

async function effacerParEtapes(d: Demande) {
  const v = d.corps.listes_videes;
  if (v !== undefined && typeof v !== "boolean") throw new Refus("listes_videes : vrai ou faux");
  const issue = await effacer(d.env, { entreprise: d.entreprise, operateur: d.operateur, listesVidees: v === true, maintenant: d.maintenant });
  if ("refus" in issue) throw issue.refus === "inconnue" ? new Refus("entreprise inconnue", 404) : new Refus("couper l'entreprise d'abord", 409);
  return { entreprise: d.entreprise, fini: issue.etape === null, ...issue };
}

/** Le sens et la portée demandés : une portée de la liste pour le sens reçu, aucune pour le sens émis. */
function sensDe(d: Demande): { sens: "recu"; portee: Portee } | { sens: "emis"; portee: "" } {
  const { sens, portee } = d.corps;
  if (sens === "emis") {
    if (portee !== undefined) throw new Refus("portee : aucune pour le sens émis");
    return { sens, portee: "" };
  }
  if (sens !== "recu") throw new Refus("sens : recu ou emis");
  if (!(PORTEES as readonly unknown[]).includes(portee)) throw new Refus(`portee : ${PORTEES.join(", ")}`);
  return { sens, portee: portee as Portee };
}

/** Toutes les versions d'une portée, retirées comprises : un numéro ne ressert pas. */
async function versionsRecues(d: Demande, portee: string) {
  const { results } = await d.env.ROUTAGE.prepare("SELECT version, retiree_le FROM cles WHERE entreprise = ? AND portee = ? ORDER BY version").bind(d.entreprise, portee).all<{ version: number; retiree_le: number | null }>();
  return { toutes: results.map((x) => x.version), actives: results.filter((x) => x.retiree_le === null).map((x) => x.version) };
}

const complet = (actives: number[]) => new Refus(`deux versions actives (${actives.join(", ")}) : en retirer une d'abord`, 409, { actives });

async function emettre(d: Demande) {
  const { env, entreprise, maintenant } = d;
  const { sens, portee } = sensDe(d);
  const i = await instanceDe(env, entreprise, (await vivante(d)).zone);
  const cle = tirerCle();
  const secret = tirerSecret();

  if (sens === "emis") {
    const e = await i.emettreEmis({ secret, cle, maintenant });
    if ("refus" in e) throw e.refus === "limite" ? complet(e.versions) : aFinir();
    await vivante(d);
    await noter(d, "emettre").run();
    return { version: e.version, cle, secret };
  }

  const { toutes, actives } = await versionsRecues(d, portee);
  if (actives.length >= VERSIONS_MAX) throw complet(actives);
  const e = await i.emettreRecu({ portee, secret, plancher: Math.max(0, ...toutes), actives, maintenant });
  if ("refus" in e) {
    if (e.refus === "pas_prete") throw aFinir();
    // L'instance en tient deux, la base de routage moins : une émission est en route, ou s'est cassée il y a peu.
    throw new Refus("une autre émission est peut-être en route : réessayer dans une minute", 409, { actives });
  }
  const empreinte = await sha256(cle);
  const [ecrite] = await env.ROUTAGE.batch([
    env.ROUTAGE.prepare(
      `INSERT INTO cles (empreinte, entreprise, portee, version, cree_le) SELECT ?1, ?2, ?3, ?4, ?5
       WHERE (SELECT COUNT(*) FROM cles WHERE entreprise = ?2 AND portee = ?3 AND retiree_le IS NULL) < ${VERSIONS_MAX}
         AND (SELECT etat FROM entreprises WHERE id = ?2) <> 'efface' ON CONFLICT DO NOTHING`,
    ).bind(empreinte, entreprise, portee, e.version, maintenant),
    // L'acte suit la clé : sans elle, il n'y en a pas.
    env.ROUTAGE.prepare("INSERT INTO actes (entreprise, acte, operateur, portee, le) SELECT entreprise, 'emettre', ?2, portee, ?3 FROM cles WHERE empreinte = ?1").bind(empreinte, d.operateur, maintenant),
  ]);
  if (!ecrite.meta.changes) {
    await vivante(d);
    // L'instance tient déjà la limite : la base de routage ne refuse que si les deux ont divergé. La clé n'ouvrirait rien.
    throw new Error("empreinte non écrite");
  }
  // L'empreinte écrite trop tard, une autre émission a pu, ou peut encore, prendre ce secret pour orphelin et l'effacer.
  if (d.horloge() - maintenant > EMISSION_MAX_MS) {
    await retirerRecue(d, portee, e.version);
    await i.retirer({ sens, portee, version: e.version });
    throw new Refus("émission trop lente, version retirée : recommencer", 409);
  }
  return { version: e.version, cle, secret };
}

/** La porte refuse d'abord la clé ; l'instance efface son secret ensuite. */
const retirerRecue = (d: Demande, portee: Portee, version: number) =>
  d.env.ROUTAGE.batch([
    d.env.ROUTAGE.prepare("UPDATE cles SET retiree_le = ? WHERE entreprise = ? AND portee = ? AND version = ? AND retiree_le IS NULL").bind(d.maintenant, d.entreprise, portee, version),
    noter(d, "retirer", portee),
  ]);

async function retirer(d: Demande) {
  const { env, entreprise } = d;
  const { sens, portee } = sensDe(d);
  const { version } = d.corps;
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) throw new Refus("version : un entier");
  const i = await instanceDe(env, entreprise, (await vivante(d)).zone);
  const jamais = () => new Refus("version jamais émise", 404);

  if (sens === "emis") {
    const e = await i.emise(version);
    if ("refus" in e) throw aFinir();
    if (!e.emise) throw jamais();
    await noter(d, "retirer").run();
  } else {
    if (!(await versionsRecues(d, portee)).toutes.includes(version)) throw jamais();
    await retirerRecue(d, portee, version);
  }
  if ("refus" in (await i.retirer({ sens, portee, version }))) throw aFinir();
  return { entreprise, sens, ...(portee ? { portee } : {}), version, retiree: true };
}

/** Les deux empreintes des listes de MEGGA ; rendues aussi d'une entreprise effacée, qu'il faut retirer de ces listes. */
async function empreintes(d: Demande) {
  await connue(d);
  await noter(d, "empreintes").run();
  return empreintesDe(d.env, d.entreprise);
}

const roleDuCorps = (d: Demande): string => {
  if (typeof d.corps.role !== "string" || !ROLE.test(d.corps.role)) throw new Refus("role : un rôle de la configuration");
  return d.corps.role;
};

/**
 * Relire, chez l'entreprise, la liste des gestes d'un rôle : ce qu'elle annonce, et l'empreinte à rendre avec l'accord. Rien ne sert
 * avant l'accord. Une entreprise coupée n'appelle personne : la relancer d'abord.
 */
async function gestes(d: Demande) {
  const role = roleDuCorps(d);
  const l = await vivante(d);
  // Le type d'un appel à distance ne sait pas dire un schéma : c'est du JSON, il passe tel quel.
  const r = (await (await instanceDe(d.env, d.entreprise, l.zone)).releverGestes(role)) as unknown as Awaited<ReturnType<Entreprise["releverGestes"]>>;
  if ("refus" in r) {
    if (r.refus === "pas_prete") throw aFinir();
    if (r.refus === "role_inconnu") throw new Refus("aucun geste pour ce rôle dans la configuration", 404);
    if (r.refus === "coupee") throw new Refus("entreprise coupée", 409);
    if (r.refus === "sans_cle") throw new Refus("aucune clé émise vers l'entreprise : « emettre … emis » d'abord", 409);
    if (r.refus === "changee") throw new Refus("la liste vient de changer : la relire", 409);
    throw new Refus(`liste non lue : ${r.refus}`, 502, { cause: r.refus });
  }
  await noter(d, "gestes", role).run();
  return { entreprise: d.entreprise, role, ...r };
}

const REFUS_ACCORD = {
  rien_en_attente: "aucune liste en attente pour ce rôle",
  empreinte_depassee: "la liste a changé depuis : la relire",
  liste_vide: "la liste en attente n'a aucun geste",
  geste_absent: "lectures : un geste n'est pas dans la liste en attente",
  pas_une_lecture: "lectures : un geste n'est pas une simple lecture",
} as const;
/** L'accord de MEGGA sur la liste lue : elle devient la liste gardée, et seules les lectures nommées ici s'offrent à l'agent. */
async function accorderLaListe(d: Demande) {
  const role = roleDuCorps(d);
  const { empreinte, lectures } = d.corps;
  if (typeof empreinte !== "string" || !/^[0-9a-f]{64}$/.test(empreinte)) throw new Refus("empreinte : celle que rend « gestes »");
  if (!Array.isArray(lectures) || !lectures.every((g) => typeof g === "string") || new Set(lectures).size !== lectures.length) throw new Refus("lectures : la liste des gestes nommés, chacun une fois");
  const l = await vivante(d);
  const r = await (await instanceDe(d.env, d.entreprise, l.zone)).accorderGestes({ role, empreinte, lectures, maintenant: d.maintenant });
  if ("refus" in r) {
    if (r.refus === "pas_prete") throw aFinir();
    throw new Refus(REFUS_ACCORD[r.refus], 409, "geste" in r && r.geste ? { geste: r.geste } : undefined);
  }
  // Après l'accord, qui se rejoue : interrompue ici, la même commande le refait à l'identique et le note.
  await noter(d, "accorder", role).run();
  return { entreprise: d.entreprise, role, ...r };
}

/** Un identifiant que la plateforme a tiré (tirerSecret) : 32 octets. Toute autre forme est refusée sans joindre l'instance. */
const PERSONNE = /^[A-Za-z0-9_-]{43}$/;

function rangDe(v: unknown): Rang | null {
  if (v === undefined) return null;
  const r = v as Partial<Rang> | null;
  const entier = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  if (!r || typeof r !== "object" || Array.isArray(r) || Object.keys(r).some((k) => k !== "epoque" && k !== "numero") || !entier(r.epoque) || !entier(r.numero)) throw new Refus("rang : { epoque, numero }, deux entiers");
  return { epoque: r.epoque, numero: r.numero };
}

/**
 * Écrire à l'agent d'une entreprise à l'essai comme le ferait une personne, puis lire ses réponses depuis un rang. Le canal est
 * toujours `essai`, et la personne est tirée par la plateforme : l'opérateur ne choisit pas sous quel identifiant l'agent travaille.
 * Une entreprise ouverte n'a pas cette route ; son essai passe par une seconde entreprise. L'acte ne garde ni texte ni personne.
 */
async function essai(d: Demande) {
  const { env, entreprise } = d;
  const aLEssai = async () => {
    const l = await lireEntreprise(env, entreprise);
    if (l?.etat !== "essai") throw new Refus("aucune entreprise à l'essai sous cet identifiant", 404);
    return l;
  };
  const { texte, personne } = d.corps;
  const { zone } = await aLEssai();
  if (personne !== undefined && (typeof personne !== "string" || !PERSONNE.test(personne))) throw new Refus("personne : l'identifiant rendu au premier message");
  const i = await instanceDe(env, entreprise, zone);
  const inconnue = () => new Refus("personne inconnue", 404);

  if (texte !== undefined) {
    if (d.corps.rang !== undefined) throw new Refus("texte ou rang, pas les deux");
    if (typeof texte !== "string") throw new Refus(`texte : de 1 à ${MESSAGE_MAX} signes`);
    const e = await i.essaiEcrire({ texte, personne: personne ?? null });
    if ("refus" in e) {
      if (e.refus === "config_incomplete") throw new Refus(`configuration incomplète pour un tour : ${e.champs.join(", ")}`, 409, { champs: e.champs });
      if (e.refus === "texte") throw new Refus(`texte : de 1 à ${MESSAGE_MAX} signes`);
      if (e.refus === "trop_de_messages") throw new Refus(`trop de messages en attente dans cette conversation (${ATTENTE_MESSAGES} messages ou ${FIL_SIGNES} signes) : lire, puis écrire de nouveau`, 429);
      if (e.refus === "personne_bloquee") throw new Refus("personne bloquée", 409);
      throw e.refus === "pas_prete" ? aFinir() : inconnue();
    }
    // Le message est gardé : l'acte s'écrit d'abord, quoi que rende la suite.
    await noter(d, "essai_ecrire").run();
    // Ouverte pendant l'écriture, l'entreprise n'a plus cette route.
    await aLEssai();
    return { entreprise, personne: e.personne, rang: e.rang };
  }
  if (personne === undefined) throw new Refus("texte, ou personne pour lire");
  const l = await i.essaiLire({ personne, rang: rangDe(d.corps.rang) });
  if ("refus" in l) throw l.refus === "pas_prete" ? aFinir() : inconnue();
  // Ouverte pendant la lecture, l'entreprise n'a plus cette route.
  await aLEssai();
  await noter(d, "essai_lire").run();
  return { entreprise, messages: l.messages, rang: l.rang, en_cours: l.en_cours };
}
