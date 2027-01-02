// L'envoi des photos d'une proposition vers le système de l'agence, après le « oui » du titulaire, jamais avant.
//
// Le « oui » répond aussitôt ; l'état vit dans photos_envois. Une échéance (GENRE) avance d'une étape à la fois, dans la file :
// déposer une photo et garder l'identifiant rendu, ou, toutes déposées, les rattacher en une fois à l'annonce avec l'accord de la
// proposition (validation.identifiantDuOui). Entre deux étapes, les autres demandes passent. L'échéance n'est retirée qu'une fois
// l'étape finie : une instance redémarrée au milieu la reprend, et une photo déjà déposée ne l'est pas deux fois.
//
// La proposition reste « en attente » pendant tout l'envoi (a_valider.etat) : une seule issue la clôt, comme toute autre.

import { issueDuMessage } from "../../commun/mesures";
import { arrete as enAttenteDePaiement } from "./abonnement";
import { agentDeLaTache, repos } from "./agents";
import * as apprendre from "./apprendre";
import * as apprentissage from "./apprentissage";
import { faire } from "./faire";
import type { Magasin } from "./magasin";
import { chiffrerDeposees, type Deposees, deposeesDe, envoiDe, type LigneEnvoi, original, photosDe, valable } from "./photos";
import * as reprise from "./reprise";
import { deposer, estParti, RefusTiers } from "./tiers";
import * as validation from "./validation";
import * as workflows from "./workflows";

export const GENRE = "photos_envoi";
/** Une étape dont l'instance n'est pas revenue est reprise après ce temps : plus que le délai d'un dépôt et d'une écriture. */
const SECOURS = 3 * 60_000;
/** Les reprises d'une même étape sans réponse, espacées ; ensuite l'envoi est coupé. */
const REPRISES = [5_000, 20_000, 60_000] as const;
/** Un envoi coupé ou refusé laisse au titulaire ce temps au moins pour répondre. */
const REPIT = 24 * 3600_000;

type Proposition = { id: number; tache: string; domaine: string; genre: string; outil: string; entree_c: string; etat: string; cree_le: number; expire_le: number; etape: string | null };
const propositionDe = (m: Magasin, id: number) => m.sql<Proposition>("SELECT * FROM a_valider WHERE id = ?", id)[0];

/** L'échéance de l'envoi, une seule par proposition. */
async function planifier(m: Magasin, id: number, quand: number): Promise<void> {
  m.sql("DELETE FROM echeances WHERE genre = ? AND json_extract(donnees, '$.id') = ?", GENRE, id);
  await m.planifier(GENRE, quand, { id });
}

// ---------- Ce que le titulaire décide ----------

/** Les photos gardées par « modifier » : une partie, non vide et sans doublon, de celles de la proposition, dans l'ordre donné ; null sinon. */
export function choisies(l: LigneEnvoi, recues: unknown): string[] | null {
  const ids = photosDe(l);
  if (!Array.isArray(recues) || !recues.length || recues.length > ids.length || new Set(recues).size !== recues.length) return null;
  return recues.every((x): x is string => typeof x === "string" && ids.includes(x)) ? recues : null;
}

/** L'entrée d'une proposition avec ces photos, chiffrée : la carte montre ce qui partira. */
export const entreeAvec = (m: Magasin, entree: Record<string, unknown>, ids: readonly string[]): Promise<string> => m.c(JSON.stringify({ ...entree, photos: ids }), "a_valider:entree");

/**
 * Le « oui », toutes ses gardes passées (instance.ts, trancherUn) : l'envoi est en route, et part à la prochaine alarme. Un second
 * « oui » reprend un envoi refusé ou coupé ; les photos déjà déposées ne repartent pas. Écrit sans attente depuis les gardes.
 */
export async function lancer(m: Magasin, id: number, modifiee?: { ids: string[]; entree_c: string }): Promise<{ etat: "en_route" }> {
  if (modifiee) m.sql("UPDATE a_valider SET entree_c = ? WHERE id = ?", modifiee.entree_c, id);
  m.sql(
    "UPDATE photos_envois SET etat = 'en_route', photos = COALESCE(?, photos), essais = 0, photo = NULL, raison = NULL, resultat = CASE WHEN resultat = 'retouche' THEN resultat ELSE ? END, maj_le = ? WHERE proposition = ?",
    modifiee ? JSON.stringify(modifiee.ids) : null, modifiee ? "retouche" : "valide", Date.now(), id,
  );
  m.compter("photos_envois");
  await planifier(m, id, Date.now());
  return { etat: "en_route" };
}

/**
 * Retirer la photo que le service a refusée : rien ne part, la carte redevient celle d'avant le « oui » avec les autres. Ce qui
 * est déjà déposé est gardé. Il en reste toujours une : seule, c'est un « non ».
 */
export async function retirerRefusee(m: Magasin, id: number, entree: Record<string, unknown>, photo: unknown): Promise<{ etat: "en_attente" }> {
  const l = envoiDe(m, id);
  const ids = l ? photosDe(l).filter((x) => x !== photo) : [];
  if (!l || l.etat !== "refusee" || l.photo !== photo || !ids.length) throw new Error("photos invalides");
  const entree_c = await entreeAvec(m, entree, ids);
  m.sql("UPDATE a_valider SET entree_c = ? WHERE id = ?", entree_c, id);
  m.sql("UPDATE photos_envois SET etat = NULL, photos = ?, essais = 0, photo = NULL, raison = NULL, resultat = 'retouche', maj_le = ? WHERE proposition = ?", JSON.stringify(ids), Date.now(), id);
  return { etat: "en_attente" };
}

// ---------- Avancer ----------

/** L'envoi s'arrête, la proposition attend de nouveau le titulaire : un jour de plus au moins. */
async function arreter(m: Magasin, v: Proposition, etat: "refusee" | "coupee", photo?: string, raison?: string): Promise<void> {
  const fin = Math.max(v.expire_le, Date.now() + REPIT);
  m.sql("UPDATE photos_envois SET etat = ?, essais = 0, photo = ?, raison = ?, maj_le = ? WHERE proposition = ?", etat, photo ?? null, raison ?? null, Date.now(), v.id);
  m.sql("UPDATE a_valider SET expire_le = ? WHERE id = ?", fin, v.id);
  // La demande que cette proposition retient attend aussi longtemps qu'elle.
  reprise.prolonger(m, v.tache, fin);
  m.sql("DELETE FROM echeances WHERE genre = ? AND json_extract(donnees, '$.id') = ?", GENRE, v.id);
  m.compter(etat === "refusee" ? "photos_envois_refuses" : "photos_envois_coupes");
  if (fin > v.expire_le) await m.planifier("expiration", fin, { id: v.id });
}

/** Sans réponse, ou le service occupé : la même étape, un peu plus tard ; après la dernière reprise, l'envoi est coupé. */
async function reprendre(m: Magasin, v: Proposition, l: LigneEnvoi): Promise<void> {
  if (l.essais >= REPRISES.length) return arreter(m, v, "coupee");
  m.sql("UPDATE photos_envois SET essais = essais + 1, maj_le = ? WHERE proposition = ?", Date.now(), v.id);
  await planifier(m, v.id, Date.now() + REPRISES[l.essais]);
}

/** Ce qui arrête tout envoi, relu sans attente juste avant chaque appel. */
const empeche = (m: Magasin, v: Proposition): boolean =>
  m.reglage("coupe_megga") === "1" || enAttenteDePaiement(m) || m.reglage("pause") === "1" || !!repos(m, agentDeLaTache(m, v.tache));

/** Une erreur passagère : le service n'a pas répondu, ou pas pu. Toute autre arrête l'envoi. */
const passagere = (x: unknown): boolean => /injoignable|échec de l'appel|^incertain/.test((x as Error)?.message ?? "");

/** Le motif d'un refus du service, lu dans le texte de l'intégration (applications/sources/agence/src/client.ts) ; undefined sans motif. */
const motifDe = (x: RefusTiers): string | undefined => x.contenu.match(/Reason: ([a-z_]{1,60})/)?.[1];

/**
 * Une étape de l'envoi d'une proposition. `arretee` : la tâche est celle d'un workflow arrêté ou clos (instance.ts). Les gardes du
 * « oui » sont relues à chaque étape : la coupure par MEGGA, l'abonnement, la pause, l'archive, les règles et les droits.
 */
export async function avancer(m: Magasin, id: number, arretee: (tache: string) => boolean): Promise<void> {
  const l = envoiDe(m, id);
  const v = propositionDe(m, id);
  const oublier = () => m.sql("DELETE FROM echeances WHERE genre = ? AND json_extract(donnees, '$.id') = ?", GENRE, id);
  if (l?.etat !== "en_route" || v?.etat !== "en_attente") return void oublier();
  if (arretee(v.tache)) {
    oublier();
    return void (await validation.expirer(m, id));
  }
  if (empeche(m, v)) return arreter(m, v, "coupee");
  // Une entrée qui ne se lit plus : rien ne part.
  const entree = JSON.parse(await m.d(v.entree_c, "a_valider:entree").catch(() => "null")) as Record<string, unknown> | null;
  if (!entree) return arreter(m, v, "coupee");
  const change = (await workflows.gestesChanges(m, v.tache)) ?? (await workflows.droitsAuOui(m, v.tache, v.outil, entree, v.genre));
  if (change) {
    await workflows.echouerGestesChanges(m, v.tache, change);
    oublier();
    return void (await validation.expirer(m, id));
  }
  if ((await validation.revoir(m, v.tache, v.domaine, v.genre, v.outil, entree)).decision === "refuser") return arreter(m, v, "coupee");

  const ids = photosDe(l);
  const deposees = await deposeesDe(m, l);
  // Une liste déjà partie au rattachement, sans réponse : la même est redemandée, même si l'heure de ses dépôts est passée.
  const suivante = l.liste_c === null ? ids.find((x) => !valable(deposees, x)) : undefined;
  if (suivante !== undefined) return deposerUne(m, v, l, deposees, suivante);
  return rattacher(m, v, l, entree, deposees, ids);
}

async function deposerUne(m: Magasin, v: Proposition, l: LigneEnvoi, deposees: Deposees, photo: string): Promise<void> {
  const o = await original(m, photo, l.agent).catch(() => null);
  if (!o) return arreter(m, v, "refusee", photo, "illisible");
  if (empeche(m, v)) return arreter(m, v, "coupee");
  let r: Awaited<ReturnType<typeof deposer>>;
  try {
    r = await deposer(m, v.outil, o);
  } catch (x) {
    return passagere(x) ? reprendre(m, v, l) : arreter(m, v, "coupee");
  }
  if ("refus" in r) return arreter(m, v, "refusee", photo, r.refus);
  const c = await chiffrerDeposees(m, { ...deposees, [photo]: { fichier: r.fichier, le: Date.now() } });
  m.sql("UPDATE photos_envois SET deposees_c = ?, essais = 0, maj_le = ? WHERE proposition = ?", c, Date.now(), v.id);
  await planifier(m, v.id, Date.now());
}

const LISTE = "photos_envois:liste";

async function rattacher(m: Magasin, v: Proposition, l: LigneEnvoi, entree: Record<string, unknown>, deposees: Deposees, ids: string[]): Promise<void> {
  const liste = l.liste_c !== null ? (JSON.parse(await m.d(l.liste_c, LISTE)) as string[]) : ids.map((x) => deposees[x].fichier);
  const liste_c = l.liste_c ?? (await m.c(JSON.stringify(liste), LISTE));
  const oui = await validation.identifiantDuOui(m, v.id, v.cree_le);
  if (empeche(m, v)) return arreter(m, v, "coupee");
  // Gardée avant de partir : sans réponse, ou l'instance redémarrée, la même liste est redemandée avec le même accord, et le
  // service rend sa première réponse.
  m.sql("UPDATE photos_envois SET liste_c = ?, maj_le = ? WHERE proposition = ?", liste_c, Date.now(), v.id);
  // La liste n'est pas partie cette fois. Partie une fois d'avant, elle reste à redemander.
  const pasPartie = () => m.sql("UPDATE photos_envois SET liste_c = ? WHERE proposition = ?", l.liste_c, v.id);
  try {
    await faire(m, v.outil, { ...entree, photos: liste }, { agent: validation.agentDeTache(m, v.tache), oui });
  } catch (x) {
    // Le service a dit non : rien n'est fait, et l'accord n'a pas servi.
    if (x instanceof RefusTiers) {
      const motif = motifDe(x);
      // Sans motif, il n'a rien dit de cet accord : occupé cette fois, la liste n'est pas partie.
      if (motif === undefined) {
        pasPartie();
        return reprendre(m, v, l);
      }
      // Un fichier qu'il n'a plus : toutes les photos se redéposeront.
      m.sql("UPDATE photos_envois SET liste_c = NULL, deposees_c = CASE WHEN ? THEN NULL ELSE deposees_c END WHERE proposition = ?", motif === "introuvable" ? 1 : 0, v.id);
      await noter(m, v, "echec", "erreur_application");
      return arreter(m, v, "coupee");
    }
    // L'appel est parti et sa réponse n'est pas revenue, quelle que soit la panne : il a pu se faire.
    if (estParti(x) && issueDuMessage((x as Error).message) !== "refus") return reprendre(m, v, l);
    pasPartie();
    return passagere(x) ? reprendre(m, v, l) : arreter(m, v, "coupee");
  }
  await finir(m, v, l);
}

/** Une ligne du Journal pour cet envoi : l'outil seul, ni la fiche, ni les photos. */
async function noter(m: Magasin, v: Proposition, resultat: string, cause?: string): Promise<void> {
  const resume = await m.c(`${v.outil} {}`, "episodes:resume");
  const raison = cause ? await m.c(JSON.stringify({ cle: cause }), "episodes:raison") : null;
  m.sql(
    "INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, distance, le, raison_c, etape) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    v.tache, v.domaine, v.genre, resume, resultat, cause ? null : 0, Date.now(), raison, v.etape,
  );
}

/** Les photos sont sur l'annonce : la proposition est close et écrite au journal comme tout « oui », les originaux s'effacent. */
async function finir(m: Magasin, v: Proposition, l: LigneEnvoi): Promise<void> {
  const resultat = l.resultat ?? "valide";
  const resume = await m.c(`${v.outil} {}`, "episodes:resume");
  m.ctx.storage.transactionSync(() => {
    m.sql("UPDATE photos_envois SET etat = 'ajoutees' WHERE proposition = ?", v.id);
    validation.clore(m, v.id, resultat);
    m.sql("DELETE FROM echeances WHERE genre = ? AND json_extract(donnees, '$.id') = ?", GENRE, v.id);
    m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, distance, le, etape) VALUES (?, ?, ?, ?, ?, 0, ?, ?)", v.tache, v.domaine, v.genre, resume, resultat, Date.now(), v.etape);
  });
  const episode = m.dernier();
  const lecon = await apprendre.noterLecon(m, { domaine: v.domaine, genre: v.genre, outil: v.outil, resultat, entree: {} });
  m.sql("UPDATE lecons SET episode = ? WHERE id = ?", episode, lecon);
  m.compter(`validations_${resultat}`);
  m.compter("photos_ajoutees", photosDe(l).length);
  apprentissage.noter(m, resultat === "retouche" ? "retouche" : "validation");
  await reprise.apresDecision(m, v.tache);
}

// ---------- L'alarme ----------

/** L'échéance d'une proposition ne la ferme pas tant que ses photos sont en route, ni pendant le temps qu'un arrêt lui a rendu. */
export function attendEncore(m: Magasin, id: number): boolean {
  const l = envoiDe(m, id);
  return !!l && (l.etat === "en_route" || (propositionDe(m, id)?.expire_le ?? 0) > Date.now());
}

/** L'échéance prise par l'alarme : repoussée, jamais retirée avant que l'étape ne soit finie (un redémarrage la retrouve). */
export const prendre = (m: Magasin, echeance: number): void => void m.sql("UPDATE echeances SET quand = ? WHERE id = ?", Date.now() + SECOURS, echeance);

/** Une panne imprévue de l'étape : reprise comme une absence de réponse. */
export async function enPanne(m: Magasin, id: number): Promise<void> {
  m.compter("photos_envois_en_panne");
  const l = envoiDe(m, id);
  const v = propositionDe(m, id);
  if (l?.etat === "en_route" && v?.etat === "en_attente") await reprendre(m, v, l);
}

/** Les envois en route dont l'échéance s'est perdue. */
export async function relancerPerdus(m: Magasin): Promise<void> {
  for (const { proposition } of m.sql<{ proposition: number }>(
    "SELECT proposition FROM photos_envois WHERE etat = 'en_route' AND NOT EXISTS (SELECT 1 FROM echeances WHERE genre = ? AND json_extract(donnees, '$.id') = proposition)", GENRE,
  ))
    await planifier(m, proposition, Date.now());
}
