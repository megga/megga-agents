import { filtrerClients, voitClient, type Acces } from "./acces";
import type { AlertesEnvoyees, ClientAtelier, EtatAlerte, RegleAlerte } from "./atelier";
import { santeDe, soucisDe, type ClientReleve, type Releves } from "./releves";
import { adresses } from "./sections";
import { texteGenre } from "./suivi";
import { TA } from "./textes";
import { duree, TV } from "./textes-vue";

// Santé (toile Console MEGGA, Sante.dc.html, 06.12.2026) en fonctions pures : les points à regarder, rangés par brique, et la
// fiche de chacun (ce qui se passe et son seuil, ce qui est déjà fait, ce qui vient ensuite). Les briques que la console sait
// lire : les entreprises (le relevé chiffré du jour, les clients de l'atelier et l'état des alertes envoyées), l'atelier
// (GET /sante) et les sauvegardes de la base de la console (l'écart de recopie de Litestream). La porte, les clones,
// l'historique de 7 jours, la disponibilité et la prochaine évaluation ne sont relevés nulle part : ils n'y sont pas.

export type Gravite = "panne" | "silence" | "ecart" | "souci";
export type NomBrique = "atelier" | "entreprises" | "sauvegardes";
/** Le pire d'abord (toile, rang). */
export const RANG: Record<Gravite, number> = { panne: 0, silence: 1, ecart: 2, souci: 3 };

export type LigneFiche = { quand: string; texte: string };
export type PointSante = {
  cle: string;
  brique: NomBrique;
  nom: string;
  type: keyof typeof TV.types;
  gravite: Gravite;
  /** La cause, avec depuis quand quand on le sait (« Pannes du conteneur depuis 14:05 »). */
  cause: string;
  /** L'instant d'où le point date, en secondes depuis 1970 ; null s'il n'est pas su. */
  depuis: number | null;
  quoi: string;
  fait: LigneFiche[];
  ensuite: LigneFiche[];
  lien: { href: string; texte: string } | null;
  /** La règle d'alerte qui suit ce point : on peut la mettre en pause. */
  regle: { id: string; nom: string; enPause: boolean } | null;
};

const ZURICH = new Intl.DateTimeFormat("fr-CH", { timeZone: "Europe/Zurich", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });

function morceaux(ms: number) {
  const p = Object.fromEntries(ZURICH.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { jour: `${p.year}-${p.month}-${p.day}`, court: `${p.day}.${p.month}`, heure: `${p.hour}:${p.minute}` };
}

/**
 * Un instant à l'heure de Zurich, comme la toile : « 14:05 » le jour même, « Hier » (ou « Hier 16:40 » avec l'heure), sinon
 * « 03.12 » (ou « 03.12 14:05 »).
 */
export function instantCourt(secondes: number, maintenant: number, avecHeure = false): string {
  const m = morceaux(secondes * 1000);
  const ici = morceaux(maintenant);
  if (m.jour === ici.jour) return m.heure;
  const veille = morceaux(maintenant - 86_400_000).jour;
  if (m.jour === veille) return avecHeure ? `${TV.hier} ${m.heure}` : TV.hier;
  return avecHeure ? `${m.court} ${m.heure}` : m.court;
}

const pire = (a: Gravite, b: Gravite) => (RANG[b] < RANG[a] ? b : a);

/** Ce que le relevé dit d'un client : sa gravité, sa cause, depuis quand, sa phrase ; null s'il va bien. */
function pointReleve(c: ClientReleve, client: ClientAtelier | undefined, maintenant: number) {
  const s = santeDe(c);
  if (s === "ok" || s === "installation") return null;
  if (s === "panne") {
    const pannes = c.etat?.pannes_en_cours ?? [];
    const quand = Math.min(...pannes.map((p) => p.quand)) / 1000;
    return { gravite: "panne" as const, cause: TV.pannesDuConteneur, depuis: Number.isFinite(quand) ? quand : null, quoi: TV.pannesEnCours(pannes.length) };
  }
  if (s === "silencieux") {
    const quand = c.releve_le;
    return {
      gravite: "silence" as const,
      cause: TV.aucunReleve,
      depuis: quand,
      quoi: quand ? TV.aucunReleveDepuis(duree(maintenant / 1000 - quand)) : TV.aucunReleve + ".",
    };
  }
  if (s === "ecart") {
    const cause = client ? TV.ecartVersions(client.annuaire?.version ?? null, client.version_en_service) : TA.genres.ecart;
    return { gravite: "ecart" as const, cause, depuis: null, quoi: cause + "." };
  }
  const soucis = soucisDe(c);
  return {
    gravite: "souci" as const,
    cause: texteGenre(soucis[0].genre),
    depuis: null,
    quoi: soucis.map((x) => `${texteGenre(x.genre)} : ${TA.nombre(x.nombre)}`).join(", ") + ".",
  };
}

/** Un client en service que le relevé ne porte pas (completer, releves.ts) : une installation, ou un client absent de l'annuaire. */
function pointHorsReleve(c: ClientAtelier) {
  const i = c.installation;
  const g: { gravite: Gravite; genre: string } | null = !i
    ? { gravite: "ecart", genre: "ecart" }
    : i.revoquee != null
      ? { gravite: "panne", genre: "installation_revoquee" }
      : i.silencieuse
        ? { gravite: "silence", genre: "installation_silencieuse" }
        : i.ecart === true
          ? { gravite: "ecart", genre: "ecart" }
          : null;
  if (!g) return null;
  const cause = g.genre === "ecart" ? TV.ecartVersions(c.annuaire?.version ?? null, c.version_en_service) : texteGenre(g.genre);
  return { gravite: g.gravite, cause, depuis: null, quoi: cause + "." };
}

const GRAVITE_ETAT: Record<Exclude<EtatAlerte["etat"], "ok">, number> = { alerte: 0, avertissement: 1, sans_donnees: 2 };
/** La mesure des règles d'alerte (atelier/alertes.py, MESURES) qui suit ce que le relevé dit d'un client. */
const MESURE_DU_RELEVE: Partial<Record<Gravite, string>> = { panne: "pannes_en_cours", silence: "silencieux", ecart: "ecart" };

/** Une valeur ou un seuil d'une mesure, avec son unité comme l'atelier l'écrit (atelier/alertes.py, nombre). */
function valeurMesure(v: number | null, unite: string): string {
  if (v == null) return TV.sansDonnees;
  if (unite === "oui ou non") return v ? "oui" : "non";
  const n = TA.nombre(Math.round(v * 100) / 100);
  return unite === "%" || unite === "s" ?`${n} ${unite}` : n;
}

/** La fiche d'un point suivi par une règle d'alerte : la règle, ses envois, ses rappels, le message « Rétabli ». */
function ficheRegle(e: EtatAlerte, r: RegleAlerte, envoi: AlertesEnvoyees, maintenant: number) {
  const mesure = envoi.mesures[r.mesure] ?? { libelle: r.nom, unite: "" };
  const avertissement = e.etat === "avertissement";
  const seuil = e.etat === "alerte" ? r.alerte : avertissement ? r.avertissement : null;
  const seuilLu = seuil != null && mesure.unite !== "oui ou non" ? `${r.comparaison} ${valeurMesure(seuil, mesure.unite)}` : null;
  const quoi = TV.detailRegle(mesure.libelle, valeurMesure(e.valeur, mesure.unite), seuilLu);
  const fait: LigneFiche[] = [{ quand: instantCourt(e.depuis, maintenant, true), texte: TV.regleFranchie }];
  const genres = r.destinations.map((id) => envoi.destinations.find((d) => d.id === id)?.genre).filter((g): g is "courriel" | "slack" | "web" => !!g);
  const moyens = [...new Set(genres)].map((g) => TV.moyens[g]).filter(Boolean);
  if (e.envoye_le) fait.push({ quand: instantCourt(e.envoye_le, maintenant, true), texte: TV.envoye(avertissement, moyens) });
  const ensuite: LigneFiche[] = [];
  // Le rappel compte depuis le dernier envoi, sinon depuis le changement d'état (atelier/alertes.py, comme l'atelier) ;
  // sans destination, il ne part nulle part.
  if (!r.en_pause && r.rappel_heures > 0 && r.destinations.length) {
    ensuite.push({ quand: instantCourt((e.envoye_le ?? e.depuis) + r.rappel_heures * 3600, maintenant, true), texte: TV.rappelSiRien });
  }
  if (avertissement) ensuite.push({ quand: TV.aSeuil(valeurMesure(r.alerte, mesure.unite)), texte: TV.avertissementDevientAlerte });
  if (!r.en_pause && r.destinations.length) ensuite.push({ quand: TV.auRetour, texte: TV.messageRetabli });
  return { quoi, fait, ensuite };
}

export type EntreesEntreprises = {
  /** Le relevé chiffré du jour ; null s'il ne se lit pas. */
  releve: Releves | null;
  /** Les clients de l'atelier ; null si la liste ne se lit pas. */
  clients: readonly ClientAtelier[] | null;
  /** Les alertes envoyées (règles, destinations, états) ; null pour un périmètre partiel ou si elles ne se lisent pas. */
  alertes: AlertesEnvoyees | null;
  maintenant: number;
};

/** Les clients en service du périmètre (ceux du relevé, et ceux qu'il ne porte pas), avec leurs points à regarder. */
export function santeEntreprises(a: Acces, e: EntreesEntreprises): { enService: number; points: PointSante[] } {
  const parId = new Map((e.clients ?? []).map((c) => [c.id, c]));
  const vus = new Map<string, { nom: string; brut: { gravite: Gravite; cause: string; depuis: number | null; quoi: string } | null }>();
  const actifs = e.releve ? filtrerClients(a, e.releve.clients).filter((c) => c.actif) : [];
  for (const c of actifs) vus.set(c.id, { nom: c.entreprise || parId.get(c.id)?.entreprise || c.id, brut: pointReleve(c, parId.get(c.id), e.maintenant) });
  if (e.releve && e.clients) {
    for (const c of filtrerClients(a, e.clients)) {
      if (c.version_en_service == null || vus.has(c.id)) continue;
      vus.set(c.id, { nom: c.entreprise || c.id, brut: pointHorsReleve(c) });
    }
  }
  // Les règles franchies, client par client : celle qui mesure ce que le relevé dit déjà (une panne, un silence, un écart),
  // sinon la plus grave (alerte, puis avertissement, puis sans données) ; la fiche parle ainsi de la cause affichée.
  const regles = new Map((e.alertes?.regles ?? []).map((r) => [r.id, r]));
  const parRegle = new Map<string, { etat: EtatAlerte; regle: RegleAlerte }>();
  const rang = (x: EtatAlerte, r: RegleAlerte) => {
    const g = vus.get(x.client)?.brut?.gravite;
    return (g && MESURE_DU_RELEVE[g] === r.mesure ? 0 : 10) + GRAVITE_ETAT[x.etat as keyof typeof GRAVITE_ETAT];
  };
  for (const x of e.alertes?.etats ?? []) {
    const r = regles.get(x.regle);
    if (!r || x.etat === "ok" || !vus.has(x.client) || !voitClient(a, x.client)) continue;
    const avant = parRegle.get(x.client);
    if (!avant || rang(x, r) < rang(avant.etat, avant.regle)) parRegle.set(x.client, { etat: x, regle: r });
  }
  const points: PointSante[] = [];
  for (const [id, v] of vus) {
    const suivi = parRegle.get(id);
    if (!v.brut && !suivi) continue;
    const graviteRegle: Gravite | null = suivi ? (suivi.etat.etat === "sans_donnees" ? "silence" : "souci") : null;
    const gravite = v.brut && graviteRegle ? pire(v.brut.gravite, graviteRegle) : (v.brut?.gravite ?? graviteRegle!);
    // La cause et depuis quand : celles du relevé quand il dit le pire, sinon celles de la règle.
    const parReleve = !!v.brut && v.brut.gravite === gravite;
    const cause = parReleve ? v.brut!.cause : suivi!.regle.nom;
    const depuis = parReleve ? v.brut!.depuis : suivi!.etat.depuis;
    const fiche = suivi && e.alertes ? ficheRegle(suivi.etat, suivi.regle, e.alertes, e.maintenant) : { quoi: v.brut!.quoi, fait: [], ensuite: [] };
    points.push({
      cle: `entreprise:${id}`,
      brique: "entreprises",
      nom: v.nom,
      type: "entreprise",
      gravite,
      cause: depuis != null ? TV.depuis(cause, instantCourt(depuis, e.maintenant)) : cause,
      depuis,
      ...fiche,
      lien: { href: adresses.entreprise(id), texte: TV.ouvrirDossier },
      regle: suivi ? { id: suivi.regle.id, nom: suivi.regle.nom, enPause: suivi.regle.en_pause } : null,
    });
  }
  return { enService: vus.size, points: trierPoints(points) };
}

export function trierPoints(l: PointSante[]): PointSante[] {
  return [...l].sort((x, y) => RANG[x.gravite] - RANG[y.gravite] || (x.depuis ?? Infinity) - (y.depuis ?? Infinity) || x.nom.localeCompare(y.nom, "fr"));
}

/** L'atelier (GET /sante à sa racine) : un point s'il ne répond pas. journal : le lien vers le Journal (journal.voir). */
export function santeAtelier(repond: boolean, journal: boolean): PointSante[] {
  if (repond) return [];
  return [{
    cle: "brique:atelier",
    brique: "atelier",
    nom: TV.briques.atelier,
    type: "brique",
    gravite: "panne",
    cause: TV.neRepondPlus,
    depuis: null,
    quoi: TV.atelierNeRepondPlus,
    fait: [],
    ensuite: [],
    lien: journal ? { href: "/admin/journal", texte: TV.voirJournal } : null,
    regle: null,
  }];
}

/** L'écart de recopie de la base de la console (Litestream), en secondes ; null s'il ne se mesure pas ; erreur s'il ne se lit pas. */
export type Recopie = { ecart_s: number | null } | { erreur: string };

/** Les sauvegardes de la base de la console : un point au-delà du seuil (en secondes), ou si la recopie ne se lit pas. */
export function santeSauvegardes(r: Recopie, seuil: number, maintenant: number): PointSante[] {
  const base = { cle: "sauvegarde:console", brique: "sauvegardes" as const, nom: TV.console, type: "sauvegarde" as const, depuis: null, lien: null, regle: null, ensuite: [] };
  if ("erreur" in r || r.ecart_s == null) {
    return [{ ...base, gravite: "souci", cause: TV.recopieIllisible, quoi: TV.recopieIllisible + ".", fait: [] }];
  }
  if (r.ecart_s <= seuil) return [];
  return [{
    ...base,
    gravite: "souci",
    cause: TV.recopieEnRetard(duree(r.ecart_s)),
    quoi: TV.ecartRecopie(duree(r.ecart_s), duree(seuil)),
    fait: [{ quand: instantCourt(maintenant / 1000, maintenant, true), texte: TV.ecartReleve }],
  }];
}

export type BriqueSante = { nom: NomBrique; gravite: Gravite | null; points: PointSante[] };

/** Les briques dans l'ordre de la toile, chacune avec ses points et son pire état (null : elle fonctionne). */
export function briques(entrees: Partial<Record<NomBrique, PointSante[]>>): BriqueSante[] {
  const ordre: NomBrique[] = ["atelier", "entreprises", "sauvegardes"];
  return ordre.flatMap((nom) => {
    const points = entrees[nom];
    if (!points) return [];
    const gravite = points.reduce<Gravite | null>((g, p) => (g ? pire(g, p.gravite) : p.gravite), null);
    return [{ nom, gravite, points: trierPoints(points) }];
  });
}

/** La brique ouverte d'abord : la plus mal en point, sinon la première (toile, premier). */
export function briqueOuverte(l: readonly BriqueSante[]): NomBrique | null {
  const touchees = l.filter((b) => b.gravite).sort((x, y) => RANG[x.gravite!] - RANG[y.gravite!]);
  return (touchees[0] ?? l[0])?.nom ?? null;
}
