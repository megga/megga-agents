import type { LigneJournal } from "./journal";
import { estPays, nomPays } from "./pays";
import { TA } from "./textes";

// Le journal tel que l'écran Dossiers le montre (toile Console MEGGA, C-Journal, lot D4) : des fonctions pures, sans rien du
// serveur. Les gestes rangés par jour de Zurich (Aujourd'hui, Hier, « Mardi 25.11 »), leur heure, leur résultat, ce sur quoi
// ils portent, et leur détail en lignes « clé, valeur » (le journal ne garde que l'après : l'avant viendra dans un autre lot).

const PARTIES = new Intl.DateTimeFormat("fr-CH", {
  timeZone: "Europe/Zurich",
  weekday: "long",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

type Moment = { jour: string; semaine: string; jj: string; mm: string; heure: string };

/** Le jour (AAAA-MM-JJ), le jour de la semaine, et l'heure HH:MM d'un instant, à Zurich. */
function moment(iso: string): Moment | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const p = Object.fromEntries(PARTIES.formatToParts(d).map((x) => [x.type, x.value]));
  return { jour: `${p.year}-${p.month}-${p.day}`, semaine: p.weekday, jj: p.day, mm: p.month, heure: `${p.hour}:${p.minute}` };
}

const veille = (jour: string) => new Date(Date.parse(`${jour}T12:00:00Z`) - 24 * 3600 * 1000).toISOString().slice(0, 10);
const majuscule = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Le titre du groupe d'un geste : « Aujourd'hui », « Hier », sinon « Mardi 25.11 ». */
export function titreJour(iso: string, maintenant: Date): string {
  const m = moment(iso);
  const ici = moment(maintenant.toISOString());
  if (!m || !ici) return iso;
  if (m.jour === ici.jour) return TA.aujourdhui;
  if (m.jour === veille(ici.jour)) return TA.hier;
  return `${majuscule(m.semaine)} ${m.jj}.${m.mm}`;
}

/** L'heure d'un geste, HH:MM à Zurich. */
export function heure(iso: string): string {
  return moment(iso)?.heure ?? "";
}

/** Quand, dans la tête du dossier : « aujourd'hui à 10:42 », « hier à 17:48 », « le 25.11.2026 à 18:30 ». */
export function quandRelatif(iso: string, maintenant: Date): string {
  const m = moment(iso);
  const ici = moment(maintenant.toISOString());
  if (!m || !ici) return iso;
  if (m.jour === ici.jour) return TA.aujourdhuiA(m.heure);
  if (m.jour === veille(ici.jour)) return TA.hierA(m.heure);
  return TA.leA(TA.jour(m.jour), m.heure);
}

/** Les gestes rangés par jour, dans l'ordre où ils viennent (le plus récent d'abord). */
export function parJour<T extends { quand: string }>(lignes: readonly T[], maintenant: Date): { jour: string; lignes: T[] }[] {
  const jours: { jour: string; lignes: T[] }[] = [];
  for (const l of lignes) {
    const j = titreJour(l.quand, maintenant);
    const dernier = jours.at(-1);
    if (dernier?.jour === j) dernier.lignes.push(l);
    else jours.push({ jour: j, lignes: [l] });
  }
  return jours;
}

export type Issue = { genre: "ok" | "refuse" | "erreur"; texte: string; raison: string | null };

/** « ok », « refuse 403 » ou « erreur » : le mot, et pour un refus sa raison (le code seul quand il n'a pas de phrase). */
export function issue(resultat: string): Issue {
  if (resultat === "ok") return { genre: "ok", texte: TA.reussi, raison: null };
  if (resultat.startsWith("refuse ")) {
    const statut = resultat.slice(7);
    return { genre: "refuse", texte: TA.refuseCourt, raison: TA.raisons[statut] ?? TA.codeRefus(statut) };
  }
  return { genre: "erreur", texte: TA.erreur, raison: null };
}

/** Les noms que l'écran connaît, pour nommer une cible : clients (entreprise), rôles, membres et comptes. */
export type Noms = { clients: Map<string, string>; roles: Map<string, string>; membres: Map<string, string>; comptes: Map<string, string> };

/** Ce sur quoi porte un geste, en mots : le client par son nom (et la version s'il y en a une), un rôle, un membre, un compte. */
export function surQuoi(l: Pick<LigneJournal, "cible" | "detail">, noms: Noms): string {
  const d = l.detail && typeof l.detail === "object" && !Array.isArray(l.detail) ? (l.detail as Record<string, unknown>) : {};
  const version = typeof d.version === "number" || (typeof d.version === "string" && /^\d+$/.test(d.version)) ? String(d.version) : null;
  if (!l.cible) return typeof d.courriel === "string" ? d.courriel : "";
  const i = l.cible.indexOf(":");
  const genre = i < 0 ? "" : l.cible.slice(0, i);
  const valeur = i < 0 ? l.cible : l.cible.slice(i + 1);
  if (genre === "client") {
    const nom = noms.clients.get(valeur) ?? valeur;
    return version ? `${nom}, ${TA.versionN(version)}` : nom;
  }
  if (genre === "role") return noms.roles.get(valeur) ?? valeur;
  if (genre === "membre") return noms.membres.get(valeur) ?? valeur;
  if (genre === "compte") return noms.comptes.get(valeur) ?? valeur;
  return valeur;
}

/** Une valeur du détail, lisible : oui ou non, une liste, un objet en « clé : valeur », un nombre à la suisse. */
function valeurLisible(v: unknown): string {
  if (v === null || v === undefined || v === "") return "-";
  if (typeof v === "boolean") return v ? TA.oui : TA.non;
  if (typeof v === "number") return new Intl.NumberFormat("fr-CH").format(v);
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.length ? v.map(valeurLisible).join(", ") : "-";
  if (typeof v === "object") return Object.entries(v).map(([k, x]) => `${cleLisible(k)} : ${valeurLisible(x)}`).join(", ");
  return String(v);
}

/** Les clés du détail que les gestes de l'admin écrivent le plus, en mots. */
const CLES: Record<string, string> = {
  version: "Version", forfait: "Forfait", rythme: "Rythme", statut: "Statut", conversations: "Conversations", prix: "Prix",
  pays: "Pays", gere_par_megga: "Tenu par MEGGA", role: "Rôle", perimetre: "Périmètre", finAcces: "Fin d'accès",
  courriel: "E-mail", externe: "Externe", droits: "Droits", nom: "Nom", description: "Description", forcer: "Forcé",
  image: "Image", id: "Identifiant", entreprise: "Entreprise", agent: "Agent", nom_agent: "Agent",
  devise: "Devise", modeles: "Modèles", voix: "Voix", ecoute: "Écoute", forfaits: "Forfaits", genre: "Genre", mesure: "Mesure",
  zone: "Zone", gabarit: "Modèle de départ", base: "Version de départ", changements: "Changements", logiciel: "Logiciel",
  par_minute: "Par minute", motif: "Motif", outil: "Outil", quoi: "Quoi", type: "Type", taille: "Taille", jeton: "Jeton",
};

/** Une clé du détail, en mots : celles de CLES ; les autres, « une_cle » ou « uneCle » devient « Une cle ». */
function cleLisible(k: string): string {
  if (CLES[k]) return CLES[k];
  const mots = k.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_.]+/g, " ").trim().toLowerCase();
  return majuscule(mots || k);
}

/** Le détail d'un geste en lignes « clé, valeur ». Un détail coupé (texte) tient en une ligne ; rien, aucune ligne. */
export function lignesDetail(detail: unknown): { cle: string; valeur: string }[] {
  if (detail === null || detail === undefined) return [];
  if (typeof detail === "object" && !Array.isArray(detail)) {
    return Object.entries(detail as Record<string, unknown>).map(([k, v]) => ({
      cle: cleLisible(k),
      // Des droits cochés : leurs noms, comme l'écran des rôles les écrit ; un pays, son nom en français.
      valeur: k === "droits" && Array.isArray(v)
        ? valeurLisible(v.map((d) => (typeof d === "string" && d in TA.nomsDroits ? TA.nomsDroits[d as keyof typeof TA.nomsDroits] : d)))
        : k === "pays" && estPays(v) ? nomPays(v) : valeurLisible(v),
    }));
  }
  return [{ cle: TA.detail, valeur: valeurLisible(detail) }];
}
