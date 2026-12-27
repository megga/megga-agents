// Les mains du clone (lot C4.2, Outlook au lot C4.5) : lire, envoyer, archiver, créer un événement dans la boîte et l'agenda
// du titulaire, chez Google ou chez Microsoft (boite.ts), par le relais, seule sortie. Une action n'est dite faite que
// confirmée par le fournisseur. Un mail part après une courte fenêtre où le
// titulaire peut l'annuler (Gmail n'a pas d'envoi programmé par son API). Sans compte Google branché, faire.ts garde la
// boîte d'exemple, rangée dans l'instance.

import { EXPEDITEUR_MAX } from "../../commun/expediteur";
import type { EvenementLu, Fournisseur, MailLu } from "../../commun/relais";
import * as boite from "./boite";
import { accesBoite, compteBoite, type Domaine, ecritureBoite, estBranche, NOMS, serviceDe, servicesDe } from "./comptes";
import { citer, designe, numero, remplir } from "./entetes";
import type { Magasin } from "./magasin";
import { estTiers } from "./tiers";
import { fichiersPieces } from "./documents";

/** Le nom de la boîte et de son fournisseur, dans ce que le clone lit (jamais le nom d'un modèle). */
const BOITE: Record<Fournisseur, string> = { google: "Gmail", microsoft: "Outlook" };
const CHEZ: Record<Fournisseur, string> = { google: "Google", microsoft: "Microsoft" };

/** La fenêtre d'annulation d'un mail validé (choix de Julien du 23.11.2026). */
export const FENETRE_ENVOI_MS = 20_000;
/** Un envoi en panne est réessayé deux fois, une minute plus tard, puis dit en échec. */
const ESSAIS_ENVOI = 2;

/** La signature discrète, ajoutée à chaque mail envoyé par le clone (question 2 du plan C4, « discrète » par défaut). */
const SIGNATURES: Record<string, string> = { fr: "Rédigé avec mon assistant", en: "Written with my assistant" };

export function signature(m: Magasin): string {
  return SIGNATURES[m.config().langue] ?? SIGNATURES.fr;
}

/** Le texte tel qu'il partira : la signature à la fin, une fois. */
export function signer(corps: string, sig: string): string {
  return corps.trimEnd().endsWith(sig) ? corps : `${corps.trimEnd()}\n\n${sig}`;
}

/**
 * Une boîte existe (Google ou Microsoft, branchée ou à rebrancher) : le clone agit chez son fournisseur, jamais dans la
 * boîte d'exemple. Sans elle seulement, faire.ts garde la boîte d'exemple (un essai sans compte).
 */
export async function boiteConnue(m: Magasin): Promise<boolean> {
  return (await compteBoite(m)) !== null;
}

/** Le fournisseur de la boîte gardée ; null sans boîte. */
export async function fournisseur(m: Magasin): Promise<Fournisseur | null> {
  return (await compteBoite(m))?.fournisseur ?? null;
}

/** Les mails ou l'agenda sont-ils branchés (pour lire) ? */
export const branche = async (m: Magasin, d: Domaine) => {
  const f = await fournisseur(m);
  return !!f && estBranche(m, serviceDe(f, d));
};

/**
 * Un accès aux mails ou à l'agenda : refusé si le compte est à rebrancher, si le service n'est pas branché, ou, pour agir,
 * sans l'autorisation d'agir. Jamais de repli : une action qui ne peut se faire chez le fournisseur ne se fait pas.
 */
async function accesPour(m: Magasin, d: Domaine, ecrire: boolean): Promise<boite.Acces> {
  const g = await compteBoite(m);
  if (!g) throw new Error("compte à rebrancher");
  const nom = CHEZ[g.fournisseur];
  if (g.etat !== "branche") throw new Error(`compte ${nom} à rebrancher`);
  const service = serviceDe(g.fournisseur, d);
  if (!servicesDe(g.jetons).includes(service)) throw new Error(`${NOMS[service]} non branché : le brancher dans Mes comptes`);
  if (ecrire && !(await ecritureBoite(m, d))) throw new Error("actions non autorisées : autoriser les actions dans Mes comptes");
  const a = await accesBoite(m);
  if (!a) throw new Error(`compte ${nom} à rebrancher`);
  return { fournisseur: g.fournisseur, acces: a, courriel: g.jetons.courriel };
}

/** Les sorties créées pendant l'action en cours, rattachées ensuite à sa ligne du journal (lier). */
const neuves = new WeakMap<Magasin, number[]>();
function noter(m: Magasin): void {
  neuves.set(m, [...(neuves.get(m) ?? []), m.dernier()]);
}

/** Un identifiant d'événement choisi par le clone : base32hex (a à v, 0 à 9), qu'acceptent Google et Microsoft. */
const idEvenement = () => Array.from(crypto.getRandomValues(new Uint8Array(26)), (o) => "0123456789abcdefghijklmnopqrstuv"[o % 32]).join("");
const idEvenementValide = (v: unknown): v is string => typeof v === "string" && /^[a-v0-9]{5,1024}$/.test(v);

/** Le texte d'un mail retiré de sa ligne du journal : un mail annulé ou en échec n'est jamais parti. */
async function effacerTexte(m: Magasin, sortie: number): Promise<void> {
  const ep = m.sql<{ id: number; resume_c: string }>(
    "SELECT e.id, e.resume_c FROM episodes e JOIN sorties s ON s.episode = e.id WHERE s.id = ?",
    sortie,
  )[0];
  if (!ep) return;
  const resume = await m.d(ep.resume_c, "episodes:resume").catch(() => "");
  const blanc = resume.indexOf(" ");
  if (blanc < 0) return;
  try {
    const { corps: _c, ...reste } = JSON.parse(resume.slice(blanc + 1)) as Record<string, unknown>;
    m.sql("UPDATE episodes SET resume_c = ? WHERE id = ?", await m.c(`${resume.slice(0, blanc)} ${JSON.stringify(reste)}`, "episodes:resume"), ep.id);
  } catch {
    // Un résumé d'une autre forme : laissé tel quel.
  }
}

/**
 * La clé de la cause d'un mail en échec ou incertain (lot J2), d'une liste fermée, lue dans le message de son erreur : jamais
 * le message lui-même (il peut porter une adresse ou le texte d'un fournisseur).
 */
function causeEnvoi(message: string): string {
  if (message.startsWith("incertain")) return "sans_reponse";
  if (message.startsWith("actions non autorisées")) return "actions_non_autorisees";
  if (message.includes("à rebrancher")) return "compte_a_rebrancher";
  if (message.includes("non branché")) return "service_non_branche";
  if (message === "pièce jointe introuvable") return "piece_introuvable";
  if (message === "pièce jointe refusée") return "piece_refusee";
  if (message.startsWith("accès refusé")) return "acces_refuse";
  if (/invalide|refusé|introuvable/.test(message)) return "envoi_refuse";
  return "envoi_en_panne";
}

/** La cause d'un mail qui n'est pas parti (lot J2), chiffrée sur sa ligne du journal (sorties.episode), s'il en a une. */
async function noterCause(m: Magasin, sortie: number, cle: string): Promise<void> {
  const episode = m.sql<{ episode: number | null }>("SELECT episode FROM sorties WHERE id = ?", sortie)[0]?.episode;
  if (episode === null || episode === undefined) return;
  m.sql("UPDATE episodes SET raison_c = ? WHERE id = ?", await m.c(JSON.stringify({ cle }), "episodes:raison"), episode);
}

/**
 * L'entrée d'une proposition, avec l'identifiant chez Gmail de chaque mail désigné par son numéro (figé à la proposition) :
 * au moment d'agir, un numéro repris par un autre mail est refusé.
 */
export async function figer(m: Magasin, outil: string, e0: Record<string, unknown>): Promise<Record<string, unknown>> {
  // Une proposition faite avec un compte Google ne se fait que chez Google : débranché, elle ne retombe jamais sur la boîte
  // d'exemple. Un événement reçoit son identifiant chez Google dès la proposition (un second essai ne le crée pas deux fois).
  // Les clés internes ne viennent jamais du modèle : retirées avant d'être posées ici.
  // La boîte est figée aussi (lot C4.5) : une proposition faite chez Google ne se fait jamais chez Microsoft, ni l'inverse.
  const { avant: _a, google_ev: _g, gmail: _m, gmail_reponse: _r, google: _o, google_id: _i, boite: _b, ...propre } = e0;
  // Un outil tiers ne vise pas la boîte : aucune clé de boîte (lot C4.6a).
  // La réponse à la question d'une entreprise (pont.ts, repondre_question) non plus : elle ne passe par aucune boîte, et une
  // boîte débranchée entre la proposition et le « oui » ne doit pas la retenir.
  const f = estTiers(outil) || outil === "repondre_question" ? null : await fournisseur(m);
  const e: Record<string, unknown> = f ? { ...propre, google: true, boite: f } : { ...propre };
  if (outil === "creer_evenement" && !idEvenementValide(e.google_id)) e.google_id = idEvenement();
  const externe = (v: unknown) => {
    const n = numero(v);
    return n ? (m.sql<{ externe: string | null }>("SELECT externe FROM mails WHERE id = ?", n)[0]?.externe ?? null) : null;
  };
  if (outil === "archiver_mail" || outil === "etiqueter_mail") {
    // Avec Google, un numéro sans mail de Gmail reste sans identifiant (null) : jamais résolu plus tard vers un autre mail.
    const x = externe(e.id);
    return e.google ? { ...e, gmail: x } : x ? { ...e, gmail: x } : e;
  }
  if (outil === "modifier_evenement" || outil === "repondre_invitation") {
    const n = numero(e.id);
    const v = n ? m.sql<{ externe: string | null; titre_c: string; debut: string; fin: string; avec_c: string | null }>("SELECT externe, titre_c, debut, fin, avec_c FROM evenements WHERE id = ?", n)[0] : undefined;
    // L'événement tel qu'il était à la proposition : l'aperçu et le journal disent « avant » et « après » sans se tromper.
    const avant = v
      ? { titre: await m.d(v.titre_c, "evenements:titre"), debut: v.debut, fin: v.fin, avec: v.avec_c ? (JSON.parse(await m.d(v.avec_c, "evenements:avec")) as string[]) : [] }
      : null;
    // Avec Google, un numéro qui ne mène à aucun événement de l'agenda : marqué, jamais résolu plus tard vers un autre.
    return { ...e, google_ev: v?.externe ?? null, avant };
  }
  if (outil === "envoyer_mail" && e.en_reponse_a !== undefined) {
    // Avec Google, une réponse à un numéro sans mail de Gmail est figée à rien : jamais accrochée plus tard au fil d'un autre.
    const x = externe(e.en_reponse_a);
    return e.google ? { ...e, gmail_reponse: x } : x ? { ...e, gmail_reponse: x } : e;
  }
  return e;
}

/**
 * Le mail qu'une action désigne par son numéro, cité (entetes.ts) ; ses en-têtes vidés sont relus dans la boîte et remplis, pour
 * que la validation et le Journal le nomment. `exiger` : l'action va partir ou être proposée ; un mail qui ne peut pas être relu
 * lève alors, et l'action est refusée au modèle, jamais proposée muette. Observée ou refusée par une règle, elle le reste sans
 * cette relecture. Un numéro qui ne mène à aucun mail de la boîte : rien.
 * L'événement de l'agenda au titre vidé, lui, ne se relit pas ici : voir_agenda le remplit (retenirEvenement).
 */
export async function viser(m: Magasin, outil: string, e: Record<string, unknown>, exiger: boolean): Promise<void> {
  if (exiger && (outil === "modifier_evenement" || outil === "repondre_invitation")) {
    if (m.sql("SELECT 1 FROM evenements WHERE id = ? AND externe IS NOT NULL AND titre_c = ''", numero(e.id)).length)
      throw new Error("this event's details were cleared: list the calendar again with voir_agenda, then retry");
    return;
  }
  const n = designe(outil, e)?.id;
  const x = n ? m.sql<{ externe: string | null; de_c: string; sujet_c: string }>("SELECT externe, de_c, sujet_c FROM mails WHERE id = ?", n)[0] : undefined;
  if (!n || !x?.externe) return;
  if (x.de_c === "" || x.sujet_c === "")
    try {
      const lu = await boite.mail(m, await accesPour(m, "mail", false), x.externe).catch(() => null);
      if (!lu) throw new Error("mail introuvable : il n'a pas pu être relu dans la boîte");
      await remplir(m, n, lu);
    } catch (panne) {
      if (exiger) throw panne;
    }
  citer(m, n);
}

/** L'identifiant chez Gmail d'un mail désigné par son numéro, vérifié contre celui figé à la proposition. L'action part : cité. */
function gmailDe(m: Magasin, v: unknown, fige: unknown): { externe: string; fil: string | null } | null {
  const n = numero(v);
  const x = n ? m.sql<{ externe: string | null; fil: string | null }>("SELECT externe, fil FROM mails WHERE id = ?", n)[0] : undefined;
  // Figé à rien (null) : la proposition ne visait aucun mail de Gmail.
  if (fige === null) throw new Error("mail introuvable : il n'est pas dans la boîte");
  if (typeof fige === "string" && x?.externe !== fige) throw new Error("mail introuvable : il n'est plus dans la boîte");
  if (!n || !x?.externe) return null;
  citer(m, n);
  return { externe: x.externe, fil: x.fil };
}

/** Le lien vers un fil, dans le bon compte (chez Gmail seulement). */
async function lienFil(m: Magasin, fil: string): Promise<string | null> {
  const g = await compteBoite(m);
  return g ? boite.lienFil({ fournisseur: g.fournisseur, courriel: g.jetons.courriel }, fil) : null;
}

/**
 * Un mail lu chez Gmail, gardé dans l'instance par ses en-têtes seulement (jamais son corps : choix de Julien du 22.11.2026),
 * pour que les outils le désignent par un numéro ; le même mail garde le même numéro, et retrouve ses en-têtes s'ils avaient
 * été vidés (entetes.ts). Retrouvé, il n'est pas cité : l'action qui le vise le citera (viser).
 */
async function retenir(m: Magasin, x: MailLu): Promise<number> {
  const deja = m.sql<{ id: number }>("SELECT id FROM mails WHERE externe = ?", x.id)[0];
  if (deja) {
    await remplir(m, deja.id, x);
    return deja.id;
  }
  m.sql(
    "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu, externe, fil, source) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, 'outil')",
    x.sens,
    await m.c(x.de.slice(0, EXPEDITEUR_MAX), "mails:de"),
    await m.c(x.a.slice(0, 300), "mails:a"),
    await m.c(x.sujet.slice(0, 300), "mails:sujet"),
    await m.c("", "mails:corps"),
    x.date,
    x.id,
    x.fil,
  );
  return m.dernier();
}

/** Un terme de recherche : sans guillemets ni parenthèses, qui changeraient la recherche. */
const terme = (v: unknown) => String(v ?? "").replace(/["()\r\n{}]/g, " ").trim().slice(0, 100);

/** Le corps du premier mail trouvé, rendu à une étape de workflow (lot du corps, choix de Julien du 14.12.2026) : 4 000 signes. */
export const CORPS_PREMIER_MAX = 4000;

/**
 * Les mails trouvés, par leurs en-têtes. `corpsPremier` (lot du corps, choix de Julien du 14.12.2026) : posé par l'interprète
 * des workflows seul (workflows.ts, simpleSuivi, par executerOutil et faire), jamais par une clé de l'entrée ni du schéma de
 * l'outil ; le premier mail porte alors son corps, coupé à CORPS_PREMIER_MAX. Il est relu à part (boite.mail, la lecture de
 * lire_mail) plutôt que par un lot avec corps : chez Gmail, un lot avec corps lirait les vingt mails en entier ; chez
 * Microsoft, il ferait venir les vingt corps dans la même réponse. Une lecture de plus, d'un seul mail. Le corps n'est
 * jamais gardé (retenir n'écrit que les en-têtes). Le mail disparu entre la recherche et sa lecture, ou la relecture en panne :
 * rendu sans corps, et l'étape qui l'a déclaré échoue (workflows.ts, simpleSuivi, `corps_absent`).
 */
export async function chercherMails(m: Magasin, e: Record<string, unknown>, corpsPremier = false): Promise<string> {
  const acces = await accesPour(m, "mail", false);
  const r = await boite.lot(
    m,
    acces,
    { dossier: e.non_lus ? "reception" : "tous", ...(terme(e.de) ? { de: terme(e.de) } : {}), ...(terme(e.requete) ? { mots: terme(e.requete) } : {}), ...(e.non_lus ? { nonLus: true } : {}) },
    { nombre: 20, corps: false },
  );
  const l: Record<string, unknown>[] = [];
  for (const x of r.mails) l.push({ id: await retenir(m, x), sens: x.sens, de: x.de, a: x.a, sujet: x.sujet, date: new Date(x.date).toISOString() });
  if (corpsPremier && r.mails.length) {
    const lu = await boite.mail(m, acces, r.mails[0].id).catch(() => null);
    if (lu) l[0].corps = lu.corps.slice(0, CORPS_PREMIER_MAX);
  }
  return JSON.stringify(l);
}

/** Un mail relu dans la boîte, avec son corps (rendu au modèle, jamais gardé) ; ses en-têtes vidés se remplissent. */
export async function lireMail(m: Magasin, id: number): Promise<string> {
  const x = m.sql<{ externe: string | null }>("SELECT externe FROM mails WHERE id = ?", id)[0];
  if (!x?.externe) throw new Error("no such email in the mailbox");
  const lu = await boite.mail(m, await accesPour(m, "mail", false), x.externe);
  if (!lu) throw new Error("no such email");
  await remplir(m, id, lu);
  return JSON.stringify({ id, de: lu.de, a: lu.a, sujet: lu.sujet, date: new Date(lu.date).toISOString(), corps: lu.corps });
}

/** Le domaine des identifiants de message des mails du clone. */
const DOMAINE_MESSAGE = "clone.megga.ai";

/** Un mail parti du clone, reconnu à son identifiant de message (« <…@clone.megga.ai> »). */
export function duClone(messageId: string | undefined): boolean {
  return !!messageId && messageId.replace(/[<>]/g, "").trim().toLowerCase().endsWith(`@${DOMAINE_MESSAGE}`);
}

/**
 * Un mail à envoyer : gardé dans sa fenêtre d'annulation, puis envoyé par l'alarme (partir). La réponse à un mail lu chez
 * Gmail reste dans son fil. Ses pièces jointes (sous-lot W4), déjà vérifiées au « oui » (faire.ts), y sont gardées par leur
 * numéro et leur agent, jamais leurs octets : elles sont relues et recousues au départ (partir).
 */
export async function prevoirEnvoi(m: Magasin, e: Record<string, unknown>, jointes?: { pieces: number[]; agent: number }): Promise<string> {
  await accesPour(m, "mail", true);
  const enReponse = e.en_reponse_a !== undefined ? gmailDe(m, e.en_reponse_a, e.gmail_reponse)?.externe : null;
  // Un identifiant de message propre à cet envoi : un nouvel essai vérifie d'abord chez Gmail qu'il n'est pas déjà parti.
  const messageId = `<${crypto.randomUUID()}@${DOMAINE_MESSAGE}>`;
  // tente : faux jusqu'à la première vraie tentative d'envoi (partir) ; une panne de lecture avant elle n'en est pas une.
  const mail = {
    tente: false,
    a: String(e.a ?? ""),
    sujet: String(e.sujet ?? "").slice(0, 500),
    corps: signer(String(e.corps ?? "").slice(0, 20000), signature(m)),
    messageId,
    ...(enReponse ? { enReponseA: enReponse } : {}),
    ...(jointes?.pieces.length ? { pieces: jointes.pieces, agent: jointes.agent } : {}),
  };
  const part = Date.now() + FENETRE_ENVOI_MS;
  m.sql(
    "INSERT INTO sorties (genre, entree_c, part_le, etat, cree_le, signature) VALUES ('mail', ?, ?, 'en_attente', ?, ?)",
    await m.c(JSON.stringify(mail), "sorties:entree"),
    part,
    Date.now(),
    signature(m),
  );
  const id = m.dernier();
  noter(m);
  await m.planifier("envoi", part, { id });
  return `Scheduled: it leaves in ${FENETRE_ENVOI_MS / 1000} seconds, unless the user cancels it. Tell the user it is about to be sent, not that it was sent.`;
}

async function notifier(m: Magasin, texte: string): Promise<void> {
  m.sql("INSERT INTO notifications (texte_c, le) VALUES (?, ?)", await m.c(texte, "notifications:texte"), Date.now());
}

/** Les mails que partir est en train d'envoyer, par instance : hors de la file (un arrêt, lot G), annuler ne les touche pas. */
const enVol = new WeakMap<Magasin, Set<number>>();

/**
 * L'alarme d'un mail : envoyé chez Gmail, puis dit parti. Annulé si le clone est en pause ou coupé. Une panne passagère est
 * réessayée deux fois, après avoir vérifié chez Gmail que le mail n'est pas déjà parti (son identifiant de message) ; un
 * refus de Google est définitif. Dans tous les autres cas : en échec, et le titulaire en est prévenu. Jamais « parti » sans
 * la confirmation de Gmail, jamais « en échec » après elle.
 */
export async function partir(m: Magasin, id: number): Promise<void> {
  const s = m.sql<{ etat: string; entree_c: string | null; essais: number; cree_le: number; part_le: number; reste: number | null }>(
    "SELECT etat, entree_c, essais, cree_le, part_le, reste FROM sorties WHERE id = ? AND genre = 'mail'",
    id,
  )[0];
  if (!s || s.etat !== "en_attente") return;
  // Tenu le temps de la confirmation de son annulation (lot J2, tenir) : rien ne part avant son heure, une échéance d'avant la
  // tenue ne fait rien. Son heure venue, la tenue est finie.
  if (s.reste !== null && s.part_le > Date.now()) return;
  if (s.reste !== null) m.sql("UPDATE sorties SET reste = NULL WHERE id = ?", id);
  // En route, sans attente depuis la lecture : plus rien ne l'annule (annuler), il part ou échoue ici.
  const vol = enVol.get(m) ?? new Set<number>();
  enVol.set(m, vol.add(id));
  try {
    await partirSeul(m, id, s);
  } finally {
    vol.delete(id);
  }
}

async function partirSeul(m: Magasin, id: number, s: { entree_c: string | null; essais: number; cree_le: number }): Promise<void> {
  const echouer = async (sujet: string, cle: string) => {
    m.sql("UPDATE sorties SET etat = 'echec', entree_c = NULL, reste = NULL WHERE id = ?", id);
    await noterCause(m, id, cle);
    await effacerTexte(m, id);
    m.compter("mails_en_echec");
    await notifier(m, sujet ? `Un mail n'est pas parti : ${sujet.slice(0, 120)}` : "Un mail n'est pas parti.");
  };
  // lectures : les nouveaux essais d'avant toute tentative d'envoi (une pièce illisible, un accès en panne). Ils sont comptés
  // dans l'entrée, jamais dans « essais » : un mail jamais tenté reste annulable (annuler, annulerNeuves).
  let mail: { a: string; sujet: string; corps: string; messageId: string; enReponseA?: string; pieces?: number[]; agent?: number; tente?: boolean; lectures?: number };
  try {
    if (!s.entree_c) throw new Error("entrée vide");
    mail = JSON.parse(await m.d(s.entree_c, "sorties:entree"));
  } catch {
    await echouer("", "entree_illisible");
    return;
  }
  if (m.reglage("coupe_megga") === "1" || m.reglage("pause") === "1") {
    m.sql("UPDATE sorties SET etat = 'annule', entree_c = NULL, reste = NULL WHERE id = ?", id);
    await effacerTexte(m, id);
    await notifier(m, m.reglage("coupe_megga") === "1" ? "Un mail n'est pas parti : votre clone est arrêté par MEGGA." : "Un mail n'est pas parti : votre clone est en pause.");
    return;
  }
  // Une vraie tentative d'envoi a déjà eu lieu : notée dans la sortie juste avant l'appel au fournisseur. Une sortie écrite
  // avant cette note (sans « tente ») suit l'ancienne règle : tout essai d'avant compte.
  const tente = typeof mail.tente === "boolean" ? mail.tente : s.essais > 0;
  // Envoyé seul par une tâche d'un agent en pause ou archivé (lot M1 de la barre), jamais tenté : annulé comme à sa mise au
  // repos (arret.ts, annulerEnvoisDe), sans notification (le texte de la pause dit le clone). Un mail d'un « Oui » part.
  if (
    !tente &&
    m.sql(
      "SELECT 1 FROM sorties s JOIN episodes e ON e.id = s.episode JOIN taches t ON t.id = e.tache JOIN agents a ON a.id = t.agent WHERE s.id = ? AND e.resultat = 'fait' AND t.agent <> 1 AND (a.pause = 1 OR a.archive_le IS NOT NULL)",
      id,
    ).length
  ) {
    m.sql("UPDATE sorties SET etat = 'annule', entree_c = NULL, reste = NULL WHERE id = ?", id);
    await effacerTexte(m, id);
    m.compter("mails_annules");
    m.compter("arrets_envois_annules");
    return;
  }
  let r: { id: string; fil: string } | null = null;
  try {
    const acces = await accesPour(m, "mail", true);
    // Un nouvel essai après une vraie tentative : le mail est peut-être parti (une réponse perdue). La boîte le dit, avant de
    // relire les pièces : parti, il l'est avec elles, même si un document a changé depuis.
    if (tente) r = await dejaParti(m, acces, mail, s.cree_le);
    if (!r) {
      // Les pièces jointes (sous-lot W4) : leurs règles relues et leurs fichiers recousus au départ. Un document supprimé,
      // passé sensible ou trop lourd depuis le « oui » : le mail ne part pas, sans nouvel essai. Une lecture en panne est
      // réessayée, sans compter comme une tentative d'envoi.
      let pieces: { nom: string; type: string; octets: Uint8Array }[] = [];
      if (mail.pieces?.length) {
        const f = typeof mail.agent === "number" ? await fichiersPieces(m, mail.agent, mail.pieces) : ({ refus: "introuvable" } as const);
        if ("refus" in f) {
          m.compter("pieces_refusees");
          throw new Error(f.refus === "introuvable" ? "pièce jointe introuvable" : "pièce jointe refusée");
        }
        pieces = f.fichiers;
      }
      // La tentative notée avant l'appel : une instance redémarrée pendant l'envoi vérifie aussi au nouvel essai.
      if (mail.tente !== true) {
        mail.tente = true;
        m.sql("UPDATE sorties SET entree_c = ? WHERE id = ?", await m.c(JSON.stringify(mail), "sorties:entree"), id);
      }
      const { pieces: _p, agent: _a, tente: _t, lectures: _l, ...envoi } = mail;
      r = await boite.envoyer(m, acces, pieces.length ? { ...envoi, pieces } : envoi);
    }
  } catch (x) {
    const message = (x as Error).message;
    const definitif = /non autorisées|rebrancher|non branché|invalide|refusé|introuvable/.test(message);
    const lectures = typeof mail.lectures === "number" ? mail.lectures : 0;
    if (!definitif && s.essais + lectures < ESSAIS_ENVOI) {
      const part = Date.now() + 60_000;
      // Jamais tenté (tente faux) : le mail n'est certainement pas parti, l'essai est compté dans l'entrée. Une sortie sans
      // « tente » (écrite avant cette note), ou déjà tentée : l'ancienne règle, « essais ».
      if (mail.tente === false) {
        mail.lectures = lectures + 1;
        m.sql("UPDATE sorties SET entree_c = ?, part_le = ? WHERE id = ?", await m.c(JSON.stringify(mail), "sorties:entree"), part, id);
      } else m.sql("UPDATE sorties SET essais = essais + 1, part_le = ? WHERE id = ?", part, id);
      await m.planifier("envoi", part, { id });
      return;
    }
    // Les essais épuisés, le dernier sans réponse de Gmail (délai) : le mail a pu partir. Jamais « échec » à tort.
    if (message.startsWith("incertain")) {
      m.sql("UPDATE sorties SET etat = 'incertain', entree_c = NULL, reste = NULL WHERE id = ?", id);
      await noterCause(m, id, causeEnvoi(message));
      m.compter("mails_incertains");
      await notifier(m, `Un mail est peut-être parti, à vérifier dans ${BOITE[(await fournisseur(m)) ?? "google"]} : ${mail.sujet.slice(0, 120)}`);
      return;
    }
    await echouer(mail.sujet, causeEnvoi(message));
    return;
  }
  // Confirmé par Gmail : parti, quoi qu'il arrive ensuite (le lien et la boîte du clone ne sont qu'un plus).
  m.sql("UPDATE sorties SET etat = 'parti', entree_c = NULL, reste = NULL, externe = ?, fil = ? WHERE id = ?", r.id, r.fil, id);
  m.compter("mails_partis");
  try {
    const lien = await lienFil(m, r.fil);
    if (lien) m.sql("UPDATE sorties SET lien = ? WHERE id = ?", await m.c(lien, "sorties:lien"), id);
    await retenir(m, { id: r.id, fil: r.fil, sens: "envoye", de: await m.courriel(), a: mail.a, sujet: mail.sujet, date: Date.now(), corps: "" });
  } catch {
    // Rien : le mail est parti.
  }
}

/**
 * Le mail est-il déjà parti (un essai d'avant dont la réponse s'est perdue) ? Par son identifiant de message d'abord ; Gmail
 * pouvant le remplacer, aussi par le destinataire et le sujet, parmi les envoyés depuis sa création.
 */
async function dejaParti(m: Magasin, acces: boite.Acces, mail: { a: string; sujet: string; messageId: string }, depuis: number): Promise<{ id: string; fil: string } | null> {
  const parId = await boite.lot(m, acces, { dossier: "envoyes", messageId: mail.messageId }, { nombre: 1, corps: false });
  if (parId.mails[0]) return { id: parId.mails[0].id, fil: parId.mails[0].fil };
  const a = (mail.a.match(/<([^>]+)>/)?.[1] ?? mail.a).trim().toLowerCase();
  const recents = await boite.lot(m, acces, { dossier: "envoyes", a, depuis: depuis - 60_000 }, { nombre: 20, corps: false });
  // Le sujet comparé tel qu'il est parti et relu : sans retour à la ligne, sans blancs au bord (relais/src/index.ts,
  // « entete »), coupé à 300 signes à la lecture ; les blancs comptés une fois (Gmail et Outlook les replient parfois).
  const forme = (t: string) => t.replace(/[\r\n\u2028\u2029]+/g, " ").trim().slice(0, 300).replace(/\s+/g, " ").trim();
  const sujet = forme(mail.sujet);
  // Un mail déjà dit parti par une autre sortie (une première relance au même client, au même sujet) n'est jamais celui-ci.
  const autre = (externe: string) => m.sql("SELECT 1 FROM sorties WHERE genre = 'mail' AND externe = ?", externe).length > 0;
  const x = recents.mails.find((y) => forme(y.sujet) === sujet && y.a.toLowerCase().includes(a) && y.date >= depuis - 60_000 && !autre(y.id));
  return x ? { id: x.id, fil: x.fil } : null;
}

/** Un envoi resté en attente au-delà de sa fenêtre (une instance redémarrée pendant l'appel) : rejoué, en vérifiant d'abord. */
export async function relancerPerdus(m: Magasin): Promise<void> {
  for (const { id } of m.sql<{ id: number }>("SELECT id FROM sorties WHERE etat = 'en_attente' AND genre = 'mail' AND part_le < ?", Date.now() - 120_000)) {
    m.sql("UPDATE sorties SET essais = MAX(essais, 1), part_le = ? WHERE id = ?", Date.now(), id);
    await m.planifier("envoi", Date.now(), { id });
  }
}

/**
 * Annuler un mail encore dans sa fenêtre, par sa ligne du journal. Vrai s'il ne partira pas. Jamais après un premier essai
 * d'envoi (essais > 0 : une réponse perdue, une instance redémarrée) : il a pu partir, il suit son cours (vérifié, puis
 * envoyé ou dit incertain). Un nouvel essai d'avant toute tentative (une pièce illisible) n'est pas compté dans « essais »
 * (partirSeul, « lectures ») : ce mail-là reste annulable.
 */
export function annuler(m: Magasin, episode: number): boolean {
  const s = m.sql<{ id: number }>("SELECT id FROM sorties WHERE episode = ? AND genre = 'mail' AND etat = 'en_attente' AND essais = 0", episode)[0];
  if (!s || enVol.get(m)?.has(s.id)) return false;
  m.sql("UPDATE sorties SET etat = 'annule', entree_c = NULL, reste = NULL WHERE id = ?", s.id);
  m.compter("mails_annules");
  return true;
}

/** Une tenue dure une minute sans nouvel appel (lot J2), jamais au-delà de dix minutes après la création du mail. */
const TENUE_MS = 60_000;
const TENUE_MAX_MS = 10 * 60_000;

/**
 * Tenir l'envoi d'un mail pendant que la confirmation de son annulation est ouverte (lot J2), par sa ligne du journal : aux
 * conditions d'annuler (en attente, jamais tenté, pas en vol). Au premier appel, ce qui restait de sa fenêtre est gardé
 * (reste). Chaque appel le tient une minute de plus. Ses échéances d'avant sont retirées : seule reste celle de la tenue,
 * qui le fait partir si plus rien ne la rappelle (la page fermée). Hors de la file : la tenue vaut tout de suite. Rend sa
 * nouvelle heure de départ ; null s'il n'est pas tenu.
 */
export async function tenir(m: Magasin, episode: number): Promise<number | null> {
  const s = m.sql<{ id: number; part_le: number; cree_le: number; reste: number | null }>(
    "SELECT id, part_le, cree_le, reste FROM sorties WHERE episode = ? AND genre = 'mail' AND etat = 'en_attente' AND essais = 0",
    episode,
  )[0];
  if (!s || enVol.get(m)?.has(s.id)) return null;
  const maintenant = Date.now();
  const part = Math.min(maintenant + TENUE_MS, s.cree_le + TENUE_MAX_MS);
  if (part <= maintenant) return null;
  // Tenu, son reste est gardé ; lâché (reste < 0) ou jamais tenu, il se lit dans part_le.
  const reste = s.reste !== null && s.reste >= 0 ? s.reste : Math.max(0, s.part_le - maintenant);
  m.sql("UPDATE sorties SET reste = ?, part_le = ? WHERE id = ?", reste, part, s.id);
  m.sql("DELETE FROM echeances WHERE genre = 'envoi' AND json_extract(donnees, '$.id') = ?", s.id);
  await m.planifier("envoi", part, { id: s.id });
  return part;
}

/**
 * « Laisser partir » (lot J2) : un mail tenu reprend, depuis maintenant, ce qui restait de sa fenêtre. Un mail en attente qui
 * n'est pas tenu ne change pas. Rend son heure de départ ; null s'il n'est plus en attente.
 */
export async function lacher(m: Magasin, episode: number): Promise<number | null> {
  const s = m.sql<{ id: number; part_le: number; reste: number | null }>(
    "SELECT id, part_le, reste FROM sorties WHERE episode = ? AND genre = 'mail' AND etat = 'en_attente' AND essais = 0",
    episode,
  )[0];
  if (!s || enVol.get(m)?.has(s.id)) return null;
  if (s.reste === null || s.reste < 0) return s.part_le;
  const part = Date.now() + s.reste;
  // reste = -1 : lâché. partir respecte encore part_le, même pour une échéance de la tenue restée dans la file.
  m.sql("UPDATE sorties SET part_le = ?, reste = -1 WHERE id = ?", part, s.id);
  m.sql("DELETE FROM echeances WHERE genre = 'envoi' AND json_extract(donnees, '$.id') = ?", s.id);
  await m.planifier("envoi", part, { id: s.id });
  return part;
}

/** Débrancher la boîte : chaque mail encore dans sa fenêtre est annulé, son texte retiré du journal. Rend leur nombre. */
export async function annulerTout(m: Magasin): Promise<number> {
  const l = m.sql<{ id: number }>("SELECT id FROM sorties WHERE etat = 'en_attente'");
  for (const { id } of l) {
    m.sql("UPDATE sorties SET etat = 'annule', entree_c = NULL, reste = NULL WHERE id = ?", id);
    await effacerTexte(m, id);
  }
  return l.length;
}

/**
 * Après un retour à un instant donné (plan 29, lot S9, instance.apresRestauration) : chaque mail encore dans sa fenêtre
 * d'annulation et jamais tenté est annulé, son texte retiré du journal. Un mail déjà tenté (essais) reste tel quel : il a pu
 * partir. Rend leur nombre.
 */
export async function annulerAvantEnvoi(m: Magasin): Promise<number> {
  let n = 0;
  for (const { id } of m.sql<{ id: number }>("SELECT id FROM sorties WHERE genre = 'mail' AND etat = 'en_attente' AND essais = 0")) {
    if (enVol.get(m)?.has(id)) continue;
    m.sql("UPDATE sorties SET etat = 'annule', entree_c = NULL, reste = NULL WHERE id = ?", id);
    await effacerTexte(m, id);
    n++;
  }
  if (n) m.compter("mails_annules", n);
  return n;
}

/** Le texte d'un mail annulé, retiré de sa ligne du journal (après annuler). */
export const oublierTexte = (m: Magasin, episode: number) => {
  const s = m.sql<{ id: number }>("SELECT id FROM sorties WHERE episode = ? AND genre = 'mail' AND etat = 'annule'", episode)[0];
  return s ? effacerTexte(m, s.id) : Promise.resolve();
};

/** Les sorties faites pendant cette action, et elles seules, rattachées à sa ligne du journal (écrite juste après). */
export function lier(m: Magasin, episode: number): void {
  for (const id of neuves.get(m) ?? []) m.sql("UPDATE sorties SET episode = ? WHERE id = ? AND episode IS NULL", episode, id);
  neuves.delete(m);
}

/**
 * Le « oui » qui n'a plus lieu d'être (la proposition échue ou close, son workflow arrêté pendant qu'il se faisait) : les
 * mails que l'action vient de prévoir, encore dans leur fenêtre et jamais tentés, sont annulés. Vrai si l'action n'a rien
 * laissé d'autre (rien d'autre n'est parti) ; faux sinon, et rien n'est annulé : ce qui est fait reste fait.
 */
export function annulerNeuves(m: Magasin): boolean {
  const ids = neuves.get(m) ?? [];
  if (!ids.length) return false;
  for (const id of ids) {
    const s = m.sql<{ genre: string; etat: string; essais: number }>("SELECT genre, etat, essais FROM sorties WHERE id = ?", id)[0];
    if (!s || s.genre !== "mail" || s.etat !== "en_attente" || s.essais > 0 || enVol.get(m)?.has(id)) return false;
  }
  for (const id of ids) m.sql("UPDATE sorties SET etat = 'annule', entree_c = NULL, reste = NULL WHERE id = ?", id);
  neuves.delete(m);
  m.compter("mails_annules_echus", ids.length);
  return true;
}

/** Avant une action : aucune sortie d'une action d'avant (qui aurait échoué en route) ne se rattache à elle. */
export function oublierNeuves(m: Magasin): void {
  neuves.delete(m);
}

export async function archiver(m: Magasin, e: Record<string, unknown>): Promise<string> {
  const x = gmailDe(m, e.id, e.gmail);
  if (!x) throw new Error("mail introuvable : il n'est pas dans la boîte");
  const a = await accesPour(m, "mail", true);
  const ok = await boite.archiver(m, a, x.externe);
  if (!ok) throw new Error(`${BOITE[a.fournisseur]} n'a pas confirmé : le mail n'est peut-être plus dans la boîte`);
  m.sql("UPDATE mails SET archive = 1 WHERE externe = ?", x.externe);
  const lien = x.fil ? await lienFil(m, x.fil) : null;
  m.sql(
    "INSERT INTO sorties (genre, part_le, etat, externe, fil, lien, cree_le) VALUES ('archive', ?, 'parti', ?, ?, ?, ?)",
    Date.now(),
    x.externe,
    x.fil,
    lien ? await m.c(lien, "sorties:lien") : null,
    Date.now(),
  );
  noter(m);
  return `Archived (confirmed by ${BOITE[a.fournisseur]}).`;
}

export async function creerEvenement(m: Magasin, e: Record<string, unknown>): Promise<string> {
  const avec = Array.isArray(e.avec) ? e.avec.map(String) : [];
  const a = await accesPour(m, "agenda", true);
  const r = await boite.creerEvenement(m, a, {
    id: idEvenementValide(e.google_id) ? e.google_id : idEvenement(),
    titre: String(e.titre ?? "").slice(0, 300),
    debut: String(e.debut ?? ""),
    fin: String(e.fin ?? ""),
    avec,
    fuseau: m.config().fuseau,
  });
  m.sql(
    "INSERT INTO evenements (titre_c, debut, fin, avec_c, cree_le, externe, source) VALUES (?, ?, ?, ?, ?, ?, 'outil')",
    await m.c(String(e.titre ?? ""), "evenements:titre"),
    String(e.debut ?? ""),
    String(e.fin ?? ""),
    avec.length ? await m.c(JSON.stringify(avec), "evenements:avec") : null,
    Date.now(),
    r.id,
  );
  m.sql("INSERT INTO sorties (genre, part_le, etat, externe, lien, cree_le) VALUES ('evenement', ?, 'parti', ?, ?, ?)", Date.now(), r.id, r.lien ? await m.c(r.lien, "sorties:lien") : null, Date.now());
  noter(m);
  return avec.length ? `Created in the calendar (confirmed by ${CHEZ[a.fournisseur]}); the guests receive the invitation.` : `Created in the calendar (confirmed by ${CHEZ[a.fournisseur]}).`;
}

/** Un événement lu dans l'agenda, gardé sous un numéro (le même événement garde le même numéro), pour que les outils le désignent. */
async function retenirEvenement(m: Magasin, v: EvenementLu): Promise<number> {
  const deja = m.sql<{ id: number }>("SELECT id FROM evenements WHERE externe = ?", v.id)[0];
  if (deja) {
    // Tel que l'agenda le dit aujourd'hui : l'heure, le titre et les invités ont pu changer.
    m.sql(
      "UPDATE evenements SET titre_c = ?, debut = ?, fin = ?, avec_c = ? WHERE id = ?",
      await m.c(v.titre, "evenements:titre"),
      v.debut,
      v.fin,
      v.avec.length ? await m.c(JSON.stringify(v.avec), "evenements:avec") : null,
      deja.id,
    );
    return deja.id;
  }
  m.sql(
    "INSERT INTO evenements (titre_c, debut, fin, avec_c, cree_le, externe, source) VALUES (?, ?, ?, ?, ?, ?, 'outil')",
    await m.c(v.titre, "evenements:titre"),
    v.debut,
    v.fin,
    v.avec.length ? await m.c(JSON.stringify(v.avec), "evenements:avec") : null,
    Date.now(),
    v.id,
  );
  return m.dernier();
}

export async function voirAgenda(m: Magasin, e: Record<string, unknown>): Promise<string> {
  const r = await boite.agenda(m, await accesPour(m, "agenda", false), { depuis: String(e.du ?? ""), jusqua: String(e.au ?? "") });
  const l = [];
  for (const v of r.evenements)
    l.push({ id: await retenirEvenement(m, v), titre: v.titre, debut: v.debut, fin: v.fin, avec: v.avec, ...(v.reponse ? { invitation: v.reponse } : {}) });
  return JSON.stringify(l);
}

/** L'identifiant chez Google d'un événement désigné par son numéro, vérifié contre celui figé à la proposition. */
function evenementDe(m: Magasin, v: unknown, fige: unknown): string {
  if (fige === null) throw new Error("événement introuvable : il n'est pas dans l'agenda");
  const n = numero(v);
  const x = n ? m.sql<{ externe: string | null }>("SELECT externe FROM evenements WHERE id = ?", n)[0] : undefined;
  if (typeof fige === "string" && x?.externe !== fige) throw new Error("événement introuvable : il n'est plus dans l'agenda");
  if (!x?.externe) throw new Error("événement introuvable : il n'est pas dans l'agenda");
  return x.externe;
}

async function sortie(m: Magasin, genre: string, externe: string, lien: string | null, fil: string | null = null): Promise<void> {
  m.sql("INSERT INTO sorties (genre, part_le, etat, externe, fil, lien, cree_le) VALUES (?, ?, 'parti', ?, ?, ?, ?)", genre, Date.now(), externe, fil, lien ? await m.c(lien, "sorties:lien") : null, Date.now());
  noter(m);
}

export async function etiqueter(m: Magasin, e: Record<string, unknown>): Promise<string> {
  const x = gmailDe(m, e.id, e.gmail);
  if (!x) throw new Error("mail introuvable : il n'est pas dans la boîte");
  const a = await accesPour(m, "mail", true);
  const ok = await boite.etiqueter(m, a, x.externe, String(e.etiquette ?? "").slice(0, 100));
  if (!ok) throw new Error(`${BOITE[a.fournisseur]} n'a pas confirmé : le mail n'est peut-être plus dans la boîte`);
  await sortie(m, "etiquette", x.externe, x.fil ? await lienFil(m, x.fil) : null, x.fil);
  return `Labelled (confirmed by ${BOITE[a.fournisseur]}).`;
}

export async function modifierEvenement(m: Magasin, e: Record<string, unknown>): Promise<string> {
  const id = evenementDe(m, e.id, e.google_ev);
  const champ = (k: string) => (typeof e[k] === "string" && (e[k] as string).trim() ? { [k]: (e[k] as string).trim() } : {});
  const a = await accesPour(m, "agenda", true);
  const r = await boite.modifierEvenement(m, a, { id, ...champ("titre"), ...champ("debut"), ...champ("fin"), fuseau: m.config().fuseau });
  if (typeof e.titre === "string" && e.titre.trim()) m.sql("UPDATE evenements SET titre_c = ? WHERE externe = ?", await m.c(e.titre.trim(), "evenements:titre"), id);
  if (typeof e.debut === "string" && e.debut.trim()) m.sql("UPDATE evenements SET debut = ? WHERE externe = ?", e.debut.trim(), id);
  if (typeof e.fin === "string" && e.fin.trim()) m.sql("UPDATE evenements SET fin = ? WHERE externe = ?", e.fin.trim(), id);
  await sortie(m, "modification", id, r.lien);
  return `Changed in the calendar (confirmed by ${CHEZ[a.fournisseur]}); the guests are told.`;
}

export async function repondreInvitation(m: Magasin, e: Record<string, unknown>): Promise<string> {
  const id = evenementDe(m, e.id, e.google_ev);
  const reponse = String(e.reponse ?? "") as "accepted" | "declined" | "tentative";
  const a = await accesPour(m, "agenda", true);
  const r = await boite.repondreInvitation(m, a, { id, reponse });
  await sortie(m, "invitation", id, r.lien);
  return `Answered (confirmed by ${CHEZ[a.fournisseur]}); the organizer is told.`;
}
