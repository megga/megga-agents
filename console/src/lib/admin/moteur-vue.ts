import type { LigneMoteur } from "./atelier";
import { causeMoteur, type CauseMeta } from "./meta-refus";
import { lignesDetail, quandRelatif } from "./journal-vue";
import { TA } from "./textes";

// Ce que l'onglet Moteur du journal montre d'un événement (toile Console MEGGA, Journal.dc.html, vue Moteur) : son titre, ce
// qu'il touche, son badge (Refusé, Expiré ; rien pour un envoi refusé, que son titre dit déjà), et les champs de son dossier.
// Sans rien du serveur ni de React : la page (journal/moteur.tsx) et les essais le lisent pareil.

export type EtatMoteur = { texte: string; classe: string; icone: "interdit" | "sablier" } | null;

const capitale = (x: string) => (x ? x[0].toLocaleUpperCase("fr") + x.slice(1) : x);
const minuscule = (x: string) => (x ? x[0].toLocaleLowerCase("fr") + x.slice(1) : x);

/** Le titre d'une ligne : « Envoi refusé », « Ordre 14 », l'événement d'une installation sans ordre, le geste sur la base. */
export function libelleMoteur(l: Pick<LigneMoteur, "genre" | "action" | "numero">): string {
  if (l.genre === "envois") return TA.envoiRefuse;
  if (l.genre === "installations") return l.numero != null ? TA.ordreN2(String(l.numero)) : (TA.etatsPilotage[l.action] ?? capitale(l.action));
  return capitale(l.action);
}

/** Le badge d'une ligne et de son dossier ; un envoi refusé n'en a pas dans la liste (son titre le dit). */
export function etatMoteur(resultat: LigneMoteur["resultat"]): EtatMoteur {
  if (resultat === "refuse") return { texte: TA.refuseCourt, classe: "etat-panne", icone: "interdit" };
  if (resultat === "expire") return { texte: TA.expireCourt, classe: "etat-souci", icone: "sablier" };
  return null;
}

/** Ce qu'est l'ordre d'une ligne d'installation : « image 0.3.0 », « configuration 2 ». */
function quoiOrdre(l: Pick<LigneMoteur, "ordre">): string | null {
  const o = l.ordre;
  if (o?.genre === "image" && o.image) return `${minuscule(TA.genresOrdre.image)} ${o.image}`;
  if (o?.genre === "config" && o.version != null) return `${minuscule(TA.genresOrdre.config)} ${o.version}`;
  return null;
}

/** Le nom de ce que touche une ligne : l'entreprise, l'atelier, sinon son identifiant. */
export function nomTouche(client: string, noms: ReadonlyMap<string, string>): string {
  return noms.get(client) ?? (client === ":atelier" ? TA.lAtelier : client);
}

/** La précision à côté du titre : l'entreprise, puis, pour un ordre, ce qu'il porte et où il en est. */
export function sousMoteur(l: Pick<LigneMoteur, "genre" | "action" | "client" | "numero" | "ordre">, noms: ReadonlyMap<string, string>): string {
  const parts = [nomTouche(l.client, noms)];
  if (l.genre === "installations" && l.numero != null) {
    const q = quoiOrdre(l);
    if (q) parts.push(q);
    const e = TA.etatsPilotage[l.action];
    if (e) parts.push(minuscule(e));
  }
  return parts.join(", ");
}

/** La cause d'un envoi refusé par Meta (le code et le message bruts), pour la même explication que la fiche d'une entreprise. */
export function causeEnvoi(l: Pick<LigneMoteur, "genre" | "detail" | "raison">): CauseMeta | null {
  return l.genre === "envois" ? causeMoteur(l.detail, l.raison) : null;
}

/**
 * Les champs du Détail : pour un ordre, sa vie (numéro, ce qu'il porte, déposé quand et par qui, remis) ; puis les champs
 * séparés de l'événement ; une ligne d'avant le 06.12.2026 n'a que sa phrase. Un envoi refusé n'en a pas : sa cause dit tout.
 */
export function detailMoteur(l: LigneMoteur, membres: ReadonlyMap<string, string>, maintenant: Date): { cle: string; valeur: string }[] {
  if (l.genre === "envois") return [];
  const sortie: { cle: string; valeur: string }[] = [];
  const o = l.ordre;
  if (l.genre === "installations" && o) {
    sortie.push({ cle: TA.ordre, valeur: String(o.numero) });
    if (o.genre === "image" && o.image) sortie.push({ cle: TA.genresOrdre.image, valeur: o.image });
    if (o.genre === "config" && o.version != null) sortie.push({ cle: TA.genresOrdre.config, valeur: String(o.version) });
    if (o.depose) {
      const quand = quandRelatif(o.depose, maintenant);
      const role = o.role === "megga" ? TA.parMegga : o.role;
      const par = (o.par ? membres.get(o.par) : null) ?? role;
      sortie.push({ cle: TA.etatsPilotage.depose, valeur: capitale(par ? TA.deposeParA(quand, par) : quand) });
    }
    if (o.remis) sortie.push({ cle: TA.etatsPilotage.remis, valeur: capitale(quandRelatif(o.remis, maintenant)) });
  }
  return [...sortie, ...lignesDetail(l.detail ?? l.texte ?? null)];
}
