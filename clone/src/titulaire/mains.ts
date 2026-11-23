// Les mains Google du clone (lot C4.2) : lire, envoyer, archiver, créer un événement chez Gmail et dans l'agenda, par le
// relais, seule sortie. Une action n'est dite faite que confirmée par Google. Un mail part après une courte fenêtre où le
// titulaire peut l'annuler (Gmail n'a pas d'envoi programmé par son API). Sans compte Google branché, faire.ts garde la
// boîte d'exemple, rangée dans l'instance.

import type { MailLu, ServiceGoogle } from "../../commun/relais";
import { accesGoogle, compteGoogle, ecritureGoogle, estBranche } from "./comptes";
import type { Magasin } from "./magasin";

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

/** Le clone lit-il vraiment ce service chez Google (branché), plutôt que la boîte d'exemple ? */
export const chezGoogle = (m: Magasin, service: ServiceGoogle) => estBranche(m, service);

/** Un jeton d'accès pour agir sur ce service : refusé sans l'autorisation d'agir, ou si le compte est à rebrancher. */
async function accesPour(m: Magasin, service: ServiceGoogle, ecrire: boolean): Promise<string> {
  if (ecrire && !(await ecritureGoogle(m, service))) throw new Error("actions non autorisées : autoriser les actions dans Mes comptes");
  const a = await accesGoogle(m);
  if (!a) throw new Error("compte Google à rebrancher");
  return a;
}

/** Le lien vers un fil chez Gmail, dans le bon compte. */
async function lienFil(m: Magasin, fil: string): Promise<string | null> {
  const compte = (await compteGoogle(m))?.jetons.courriel;
  return compte && /^[A-Za-z0-9_-]{1,64}$/.test(fil) ? `https://mail.google.com/mail/?authuser=${encodeURIComponent(compte)}#all/${fil}` : null;
}

/**
 * Un mail lu chez Gmail, gardé dans l'instance par ses en-têtes seulement (jamais son corps : choix de Julien du 22.11.2026),
 * pour que les outils le désignent par un numéro ; le même mail garde le même numéro.
 */
async function retenir(m: Magasin, x: MailLu): Promise<number> {
  const deja = m.sql<{ id: number }>("SELECT id FROM mails WHERE externe = ?", x.id)[0];
  if (deja) return deja.id;
  m.sql(
    "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu, externe, fil, source) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, 'outil')",
    x.sens,
    await m.c(x.de.slice(0, 300), "mails:de"),
    await m.c(x.a.slice(0, 300), "mails:a"),
    await m.c(x.sujet.slice(0, 300), "mails:sujet"),
    await m.c("", "mails:corps"),
    x.date,
    x.id,
    x.fil,
  );
  return m.dernier();
}

/** Un terme de recherche Gmail : sans guillemets ni parenthèses, qui changeraient la recherche. */
const terme = (v: unknown) => String(v ?? "").replace(/["()\r\n{}]/g, " ").trim().slice(0, 100);

export async function chercherMails(m: Magasin, e: Record<string, unknown>): Promise<string> {
  const q = ["-in:chats", "-in:drafts"];
  if (terme(e.de)) q.push(`from:(${terme(e.de)})`);
  if (terme(e.requete)) q.push(terme(e.requete));
  if (e.non_lus) q.push("is:unread", "in:inbox");
  const r = await m.env.RELAIS.lotGmail({ acces: await accesPour(m, "gmail", false), recherche: q.join(" "), nombre: 20, corps: false });
  const l = [];
  for (const x of r.mails) l.push({ id: await retenir(m, x), sens: x.sens, de: x.de, a: x.a, sujet: x.sujet, date: new Date(x.date).toISOString() });
  return JSON.stringify(l);
}

/** Un mail relu chez Gmail, avec son corps (rendu au modèle, jamais gardé). null s'il n'est pas un mail de Gmail. */
export async function lireMail(m: Magasin, id: number): Promise<string | null> {
  const x = m.sql<{ externe: string | null }>("SELECT externe FROM mails WHERE id = ?", id)[0];
  if (!x?.externe) return null;
  const lu = await m.env.RELAIS.mailGmail({ acces: await accesPour(m, "gmail", false), id: x.externe });
  if (!lu) throw new Error("no such email");
  return JSON.stringify({ id, de: lu.de, a: lu.a, sujet: lu.sujet, date: new Date(lu.date).toISOString(), corps: lu.corps });
}

/**
 * Un mail à envoyer : gardé dans sa fenêtre d'annulation, puis envoyé par l'alarme (partir). La réponse à un mail lu chez
 * Gmail reste dans son fil.
 */
export async function prevoirEnvoi(m: Magasin, e: Record<string, unknown>): Promise<string> {
  await accesPour(m, "gmail", true);
  const enReponse = Number.isInteger(e.en_reponse_a) ? m.sql<{ externe: string | null }>("SELECT externe FROM mails WHERE id = ?", e.en_reponse_a as number)[0]?.externe : null;
  const mail = { a: String(e.a ?? ""), sujet: String(e.sujet ?? "").slice(0, 500), corps: signer(String(e.corps ?? "").slice(0, 20000), signature(m)), ...(enReponse ? { enReponseA: enReponse } : {}) };
  const part = Date.now() + FENETRE_ENVOI_MS;
  m.sql(
    "INSERT INTO sorties (genre, entree_c, part_le, etat, cree_le) VALUES ('mail', ?, ?, 'en_attente', ?)",
    await m.c(JSON.stringify(mail), "sorties:entree"),
    part,
    Date.now(),
  );
  await m.planifier("envoi", part, { id: m.dernier() });
  return `Scheduled: it leaves in ${FENETRE_ENVOI_MS / 1000} seconds, unless the user cancels it. Tell the user it is about to be sent, not that it was sent.`;
}

async function notifier(m: Magasin, texte: string): Promise<void> {
  m.sql("INSERT INTO notifications (texte_c, le) VALUES (?, ?)", await m.c(texte, "notifications:texte"), Date.now());
}

/**
 * L'alarme d'un mail : envoyé chez Gmail, puis dit parti. Annulé si le clone est en pause ou coupé ; réessayé deux fois sur
 * une panne ; sinon en échec, et le titulaire en est prévenu.
 */
export async function partir(m: Magasin, id: number): Promise<void> {
  const s = m.sql<{ etat: string; entree_c: string | null; essais: number }>("SELECT etat, entree_c, essais FROM sorties WHERE id = ? AND genre = 'mail'", id)[0];
  if (!s || s.etat !== "en_attente" || !s.entree_c) return;
  if (m.reglage("coupe_megga") === "1" || m.reglage("pause") === "1") {
    m.sql("UPDATE sorties SET etat = 'annule', entree_c = NULL WHERE id = ?", id);
    await notifier(m, "Un mail n'est pas parti : votre clone est en pause.");
    return;
  }
  const mail = JSON.parse(await m.d(s.entree_c, "sorties:entree")) as { a: string; sujet: string; corps: string; enReponseA?: string };
  try {
    const r = await m.env.RELAIS.envoyerGmail({ acces: await accesPour(m, "gmail", true), ...mail });
    m.sql("UPDATE sorties SET etat = 'parti', entree_c = NULL, externe = ?, fil = ?, lien = ? WHERE id = ?", r.id, r.fil, await lienFil(m, r.fil), id);
    // Le mail parti, dans la boîte du clone : ses en-têtes seulement, comme ceux qu'il lit.
    await retenir(m, { id: r.id, fil: r.fil, sens: "envoye", de: await m.courriel(), a: mail.a, sujet: mail.sujet, date: Date.now(), corps: "" });
    m.compter("mails_partis");
  } catch (x) {
    const definitif = /non autorisées|rebrancher|invalide/.test((x as Error).message);
    if (!definitif && s.essais < ESSAIS_ENVOI) {
      const part = Date.now() + 60_000;
      m.sql("UPDATE sorties SET essais = essais + 1, part_le = ? WHERE id = ?", part, id);
      await m.planifier("envoi", part, { id });
      return;
    }
    m.sql("UPDATE sorties SET etat = 'echec', entree_c = NULL WHERE id = ?", id);
    m.compter("mails_en_echec");
    await notifier(m, `Un mail n'est pas parti : ${mail.sujet.slice(0, 120)}`);
  }
}

/** Annuler un mail encore dans sa fenêtre, par sa ligne du journal. Vrai s'il ne partira pas. */
export function annuler(m: Magasin, episode: number): boolean {
  const s = m.sql<{ id: number }>("SELECT id FROM sorties WHERE episode = ? AND genre = 'mail' AND etat = 'en_attente'", episode)[0];
  if (!s) return false;
  m.sql("UPDATE sorties SET etat = 'annule', entree_c = NULL WHERE id = ?", s.id);
  m.compter("mails_annules");
  return true;
}

/** Les sorties faites pendant une action, rattachées à sa ligne du journal (écrite juste après). */
export function lier(m: Magasin, episode: number): void {
  m.sql("UPDATE sorties SET episode = ? WHERE episode IS NULL", episode);
}

export async function archiver(m: Magasin, id: number): Promise<string | null> {
  const x = m.sql<{ externe: string | null; fil: string | null }>("SELECT externe, fil FROM mails WHERE id = ?", id)[0];
  if (!x?.externe) return null;
  const ok = await m.env.RELAIS.archiverGmail({ acces: await accesPour(m, "gmail", true), id: x.externe });
  if (!ok) throw new Error("Gmail did not confirm: the email may no longer exist");
  m.sql("UPDATE mails SET archive = 1 WHERE id = ?", id);
  m.sql(
    "INSERT INTO sorties (genre, part_le, etat, externe, fil, lien, cree_le) VALUES ('archive', ?, 'parti', ?, ?, ?, ?)",
    Date.now(),
    x.externe,
    x.fil,
    x.fil ? await lienFil(m, x.fil) : null,
    Date.now(),
  );
  return "Archived (confirmed by Gmail).";
}

export async function creerEvenement(m: Magasin, e: Record<string, unknown>): Promise<string> {
  const avec = Array.isArray(e.avec) ? e.avec.map(String) : [];
  const r = await m.env.RELAIS.creerEvenementGoogle({
    acces: await accesPour(m, "google_agenda", true),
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
  m.sql("INSERT INTO sorties (genre, part_le, etat, externe, lien, cree_le) VALUES ('evenement', ?, 'parti', ?, ?, ?)", Date.now(), r.id, r.lien, Date.now());
  return avec.length ? "Created in the calendar (confirmed by Google); the guests receive the invitation." : "Created in the calendar (confirmed by Google).";
}

export async function voirAgenda(m: Magasin, e: Record<string, unknown>): Promise<string> {
  const r = await m.env.RELAIS.lotAgenda({ acces: await accesPour(m, "google_agenda", false), depuis: String(e.du ?? ""), jusqua: String(e.au ?? "") });
  return JSON.stringify(r.evenements.map((v) => ({ titre: v.titre, debut: v.debut, fin: v.fin, avec: v.avec })));
}
