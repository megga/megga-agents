import type { ClientAtelier } from "./atelier";
import { estObjet } from "./champs";
import { santeDe, soucisDe, type ClientReleve, type Sante } from "./releves";
import { texteGenre } from "./suivi";
import { type CarteEntreprise, type EtatCarte, type IconeEtat } from "./entreprises-liste";
import { TE } from "./textes-entreprises";
import { jourZurich, joursZurich } from "./usage";

// L'écran Entreprises (toile Console MEGGA, Entreprises.dc.html, 06.12.2026) : des fonctions pures, pour les pages du serveur
// et les essais ; ce que la liste calcule dans le navigateur est dans entreprises-liste.ts (ce module-ci tire l'accès, qui
// ne doit pas y aller). Les chiffres viennent de l'atelier et du relevé chiffré, jamais d'une conversation ; aucun
// fournisseur de modèle n'est nommé (les postes : Raisonnement, Rapide, Voix, Écoute).

export { PAR_PAGE, filtrerCartes, pageDe, pourChercher, tuilesEtat, type CarteEntreprise, type EtatCarte, type IconeEtat } from "./entreprises-liste";

const fiche = (id: string) => `/admin/entreprises/${encodeURIComponent(id)}`;

/**
 * Une adresse d'avant (/admin/clients/…), sous /admin/entreprises : le dossier et ses onglets gardent leur place ; l'onglet
 * Alertes, fondu dans le Suivi, mène au Suivi ; la période (?jours=), la version ouverte (?v=), « Nouvelle entreprise »
 * (?nouveau=1) et l'issue du parrainage suivent.
 */
export function adresseEntreprises(reste: readonly string[], recherche: Record<string, string | string[] | undefined>): string {
  const garder = ["jours", "v", "nouveau", "parrainage"];
  const q = new URLSearchParams();
  for (const k of garder) {
    const v = recherche[k];
    const x = Array.isArray(v) ? v[0] : v;
    if (typeof x === "string" && x) q.set(k, x);
  }
  const suite = q.size ? `?${q.toString()}` : "";
  if (!reste.length) return `/admin/entreprises${suite}`;
  const [id, onglet] = reste;
  const ONGLETS = ["versions", "acces", "installation", "agent", "applications", "argent"];
  return `${fiche(id)}${onglet && ONGLETS.includes(onglet) ? `/${onglet}` : ""}${suite}`;
}

/** Les deux initiales d'une entreprise (toile) : le premier mot qui compte, et le dernier. */
export function initiales(nom: string): string {
  const mots = nom.trim().split(/\s+/).filter(Boolean);
  const comptent = mots.filter((m) => m.length > 2 || /^[A-ZÀ-Ý]/.test(m));
  const premier = (comptent[0] ?? mots[0] ?? "M").charAt(0);
  const dernier = comptent.length > 1 ? comptent[comptent.length - 1].charAt(0) : "";
  return (premier + dernier).toLocaleUpperCase("fr");
}

const ICONES: Record<EtatCarte, IconeEtat> = { forme: null, panne: "cercleCroix", silence: "commentaireBarre", ecart: "cercleHaut", souci: "lienCoupe" };
const RANGS: Record<EtatCarte, number> = { panne: 0, silence: 1, souci: 2, ecart: 3, forme: 4 };

const HEURE = new Intl.DateTimeFormat("fr-CH", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Zurich" });
const JOUR = new Intl.DateTimeFormat("fr-CH", { day: "2-digit", month: "2-digit", timeZone: "Europe/Zurich" });

/** L'heure d'une panne d'aujourd'hui, sinon son jour (14:02, 03.12). quand : en millisecondes, comme le relevé de la porte. */
export function depuisQuand(ms: number, maintenant: Date): string {
  const d = new Date(ms);
  return jourZurich(d) === jourZurich(maintenant) ? HEURE.format(d) : JOUR.format(d);
}

/**
 * La carte d'une entreprise : son état d'après le relevé du jour (le pire d'abord, comme la vue d'ensemble), ou d'après
 * l'atelier quand le relevé manque (un conteneur arrêté, une version prête). La cause d'un souci se lit dans son badge.
 */
export function carteDe(c: ClientAtelier, r: ClientReleve | null, maintenant: Date, arrete = false): CarteEntreprise {
  const nom = c.entreprise || c.id;
  const prete = c.derniere_version != null && (c.version_en_service == null || c.derniere_version > c.version_en_service);
  const sante: Sante | null = r ? santeDe(r) : null;
  let etat: EtatCarte = "forme";
  let badge: string = TE.enForme;
  // La plus ancienne des pannes en cours, comme Santé (lib/admin/sante.ts).
  const debuts = (r?.etat?.pannes_en_cours ?? []).map((p) => p.quand).filter(Number.isFinite);
  const panne = debuts.length ? { quand: Math.min(...debuts) } : null;
  if (arrete || sante === "panne") {
    etat = "panne";
    badge = panne ? TE.enPanneDepuis(depuisQuand(panne.quand, maintenant)) : TE.enPanne;
  } else if (sante === "silencieux") {
    etat = "silence";
    const jours = r?.releve_le != null ? Math.floor((maintenant.getTime() / 1000 - r.releve_le) / 86_400) : 0;
    badge = jours >= 1 ? TE.silencieuseDepuis(jours) : TE.silencieuse;
  } else if (sante === "soucis" && r) {
    etat = "souci";
    badge = texteGenre(soucisDe(r)[0]?.genre ?? "");
  } else if (prete && c.derniere_version != null) {
    etat = "ecart";
    badge = TE.versionNPrete(c.derniere_version);
  } else if (sante === "ecart" || (sante === null && c.ecart === true)) {
    etat = "ecart";
    badge = TE.versionPrete;
  }
  return { id: c.id, nom, ini: initiales(nom), agent: c.nom_agent ?? "", pays: c.pays ?? null, etat, badge, icone: ICONES[etat], prete, rang: RANGS[etat] };
}

/** Les cartes dans l'ordre de la liste : les soucis d'abord, puis par nom. */
export const trierCartes = (l: CarteEntreprise[]) => [...l].sort((x, y) => x.rang - y.rang || x.nom.localeCompare(y.nom, "fr"));

// ---------- Le Suivi d'une entreprise, d'après son relevé de 30 jours ----------

export type OutilAgrege = { nom: string; appels: number; echecs: number; duree: number | null };
export type Barre = { jour: string; tours: number; hauteur: number };
export type SuiviEntreprise = {
  tours: number;
  personnesParJour: number;
  echecs: number;
  secours: number;
  /** La réponse moyenne et le cas lent (95 % plus rapides), en secondes ; null sans mesure. */
  reponse: number | null;
  lents: number | null;
  barres: Barre[];
  outils: OutilAgrege[];
  entendus: number;
  dits: number;
  caracteres: number;
};

/**
 * Le nom d'un outil tel que l'écran le montre : le nom que l'agent lui donne, sans le préfixe du service des connecteurs
 * (jamais nommé à l'écran) ; un nom vide après coup garde le nom d'origine moins ce préfixe.
 */
export function nomOutil(nom: string): string {
  const net = nom.replace(/composio[_\-.]*/gi, "").replace(/^[_\-.]+/, "");
  return net || TE.outil;
}

/**
 * Le Suivi d'une entreprise sur les 30 jours de Zurich jusqu'à aujourd'hui : les jours sans relevé comptent zéro. La
 * réponse moyenne pèse chaque jour par son nombre de réponses ; le cas lent est le pire p95 des jours.
 */
export function suiviDe(r: ClientReleve | null, maintenant: Date): SuiviEntreprise {
  const jours = joursZurich(30, maintenant);
  const de = (j: string) => r?.jours[j];
  let tours = 0, personnes = 0, echecs = 0, secours = 0, nRep = 0, sommeRep = 0, entendus = 0, dits = 0, caracteres = 0;
  let lents: number | null = null;
  const outils = new Map<string, { appels: number; echecs: number; duree: number; mesures: number }>();
  for (const j of jours) {
    const x = de(j);
    if (!x) continue;
    tours += x.tours;
    personnes += x.personnes;
    echecs += x.tours_en_echec;
    secours += x.secours;
    const rep = x.delais?.reponse;
    if (rep && rep.nombre > 0 && rep.moyenne != null) {
      nRep += rep.nombre;
      sommeRep += rep.moyenne * rep.nombre;
    }
    if (rep?.p95 != null) lents = Math.max(lents ?? 0, rep.p95);
    entendus += x.journal?.vocal_entendu?.nombre ?? 0;
    dits += x.journal?.voix_caracteres?.nombre ?? 0; // un par vocal dit (noyau/autour.py)
    caracteres += x.journal?.voix_caracteres?.quantite ?? 0;
    for (const [brut, o] of Object.entries(x.outils ?? {})) {
      const nom = nomOutil(brut);
      const e = outils.get(nom) ?? { appels: 0, echecs: 0, duree: 0, mesures: 0 };
      e.appels += o.appels;
      e.echecs += o.echecs;
      e.duree += o.duree;
      e.mesures += o.mesures;
      outils.set(nom, e);
    }
  }
  const max = Math.max(1, ...jours.map((j) => de(j)?.tours ?? 0));
  return {
    tours,
    personnesParJour: Math.round(personnes / jours.length),
    echecs,
    secours,
    reponse: nRep ? sommeRep / nRep : null,
    lents,
    barres: jours.map((j) => {
      const n = de(j)?.tours ?? 0;
      return { jour: j, tours: n, hauteur: n ? Math.max(3, Math.round((n / max) * 100)) : 0 };
    }),
    outils: [...outils.entries()]
      .map(([nom, o]) => ({ nom, appels: o.appels, echecs: o.echecs, duree: o.mesures ? o.duree / o.mesures : null }))
      .sort((x, y) => y.appels - x.appels || x.nom.localeCompare(y.nom)),
    entendus,
    dits,
    caracteres,
  };
}

const JOUR_LONG = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** Le jour d'une barre, en toutes lettres, avec sa capitale (« Jeudi 4 décembre »). */
export function jourEnLettres(jour: string): string {
  const t = JOUR_LONG.format(new Date(`${jour}T12:00:00Z`));
  return t.charAt(0).toLocaleUpperCase("fr") + t.slice(1);
}

// ---------- Le coût par poste ----------

export type Poste = "raisonnement" | "rapide" | "voix" | "ecoute";

/**
 * Les postes du relevé (un modèle, la voix, l'écoute) rangés comme la toile, sans nommer un modèle : le principal et son
 * secours raisonnent ; tout autre modèle (l'oral, le fil, le juge des photos) est le rapide. Le plus cher d'abord.
 */
export function postesDe(postes: Record<string, number>, config: Record<string, unknown> | null): { poste: Poste; cout: number }[] {
  const m = estObjet(config?.modeles) ? config.modeles : {};
  // Sans principal réglé (celui du noyau par défaut), le modèle le plus cher tient sa place.
  const modeles = Object.entries(postes).filter(([nom]) => nom !== "voix" && nom !== "ecoute").sort((x, y) => y[1] - x[1]);
  const principal = typeof m.principal === "string" ? m.principal : (modeles[0]?.[0] ?? "");
  const raisonnent = new Set([principal, typeof m.secours === "string" ? m.secours : ""]);
  const somme = new Map<Poste, number>();
  for (const [nom, cout] of Object.entries(postes)) {
    const p: Poste = nom === "voix" ? "voix" : nom === "ecoute" ? "ecoute" : raisonnent.has(nom) ? "raisonnement" : "rapide";
    somme.set(p, (somme.get(p) ?? 0) + cout);
  }
  return [...somme.entries()].map(([poste, cout]) => ({ poste, cout })).sort((x, y) => y.cout - x.cout);
}

/** Les postes d'une entreprise sur ses jours de relevé depuis un jour donné (AAAA-MM-JJ), additionnés. */
export function postesBruts(r: ClientReleve | null, depuis: string): Record<string, number> {
  const s: Record<string, number> = {};
  for (const [j, x] of Object.entries(r?.jours ?? {})) {
    if (j < depuis) continue;
    for (const [p, v] of Object.entries(x.postes ?? {})) s[p] = (s[p] ?? 0) + v;
  }
  return s;
}

// ---------- L'agent, en lecture : la configuration de la version en service ----------

export type GroupeReglages = { cle: keyof typeof TE.groupes; titre: string; lignes: { cle: string; valeur: string }[] };

const lire = (o: unknown, chemin: string): unknown => chemin.split(".").reduce<unknown>((x, k) => (estObjet(x) ? x[k] : undefined), o);
const ouiNon = (v: unknown, defaut: boolean) => ((typeof v === "boolean" ? v : defaut) ? TE.oui : TE.non);
const texte = (v: unknown, vide: string) => (typeof v === "string" && v.trim() ? v : typeof v === "number" ? v.toLocaleString("fr-CH") : vide);
const nombre = (v: unknown, defaut: number) => (typeof v === "number" ? v : defaut);
const compte = (v: unknown) => String(Array.isArray(v) ? v.length : estObjet(v) ? Object.keys(v).length : 0);

/**
 * Les réglages de l'agent, groupés comme la toile, lus dans la configuration (noyau/config.py) : un champ absent prend la
 * valeur par défaut du noyau ; un groupe sans objet (la voix sans voix réglée, la gestion d'un site sans site) n'apparaît pas.
 * Les modèles ne sont jamais nommés : seuls leur réflexion, leur longueur et la créativité de l'oral se lisent.
 */
export function reglagesAgent(config: Record<string, unknown>): GroupeReglages[] {
  const v = (chemin: string) => lire(config, chemin);
  const C = TE.champs;
  const effort = v("modeles.effort");
  const reflexion = typeof effort === "string" ? (TE.niveaux[effort] ?? effort) : v("modeles.reflexion") === true ? null : TE.niveaux.non;
  const groupes: GroupeReglages[] = [
    { cle: "reglages", titre: TE.groupes.reglages, lignes: [
      { cle: C.prenom, valeur: texte(v("nom_agent"), TE.aucun) },
      { cle: C.zone, valeur: TE.zones[String(v("zone"))] ?? texte(v("zone"), TE.aucune) },
      { cle: C.langue, valeur: TE.langues[String(v("langue") ?? "fr")] ?? String(v("langue")) },
      { cle: C.fuseau, valeur: String(v("fuseau") ?? "Europe/Zurich").split("/").pop()!.replace(/_/g, " ") },
      ...(v("whatsapp.numero_id") ? [{ cle: C.numero, valeur: String(v("whatsapp.numero_id")) }] : []),
      { cle: C.applications, valeur: ouiNon(Array.isArray(v("outils")) && (v("outils") as unknown[]).includes("connecteurs"), false) },
    ] },
    { cle: "conduite", titre: TE.groupes.conduite, lignes: [
      { cle: C.bonjour, valeur: texte(v("bonjour"), TE.aucun) },
      { cle: C.reactions, valeur: ouiNon(v("reactions"), true) },
      { cle: C.humeur, valeur: TE.humeurs[String(v("humeur") ?? "aucune")] ?? String(v("humeur")) },
      { cle: C.pieces, valeur: ouiNon(v("pieces_au_modele"), false) },
      { cle: C.coupees, valeur: ouiNon(v("reprendre_coupees"), false) },
      { cle: C.remplacements, valeur: compte(v("remplacements")) },
    ] },
    { cle: "photos", titre: TE.groupes.photos, lignes: [
      { cle: C.photos, valeur: String(nombre(v("photos.max"), 5)) },
      { cle: C.decrire, valeur: ouiNon(v("photos.decrire"), false) },
      { cle: C.consigne, valeur: typeof v("photos.consigne") === "string" && String(v("photos.consigne")).trim() ? TE.reglee : TE.aucune },
      { cle: C.rappelHeure, valeur: texte(v("rappels.heure"), "00:00") },
      { cle: C.rappelContexte, valeur: ouiNon(v("rappels.contexte"), false) },
    ] },
    { cle: "modeles", titre: TE.groupes.modeles, lignes: [
      ...(reflexion ? [{ cle: C.reflexion, valeur: reflexion }] : []),
      { cle: C.jetons, valeur: nombre(v("modeles.jetons"), 4096).toLocaleString("fr-CH") },
      { cle: C.creativite, valeur: typeof v("modeles.temperature_oral") === "number" ? (v("modeles.temperature_oral") as number).toLocaleString("fr-CH") : TE.automatique },
    ] },
    { cle: "memoire", titre: TE.groupes.memoire, lignes: [
      { cle: C.historique, valeur: TE.tours(nombre(v("historique.tours"), 12)) },
      { cle: C.oubli, valeur: typeof v("historique.inactivite") === "number" ? TE.heures(v("historique.inactivite") as number) : TE.jamais },
      { cle: C.souvenirs, valeur: ouiNon(v("memoire.outils"), false) },
      { cle: C.souvenirsRelus, valeur: String(nombre(v("memoire.montres"), 40)) },
      { cle: C.fil, valeur: ouiNon(v("fil"), false) },
    ] },
  ];
  if (typeof v("voix.voix") === "string") {
    const balises = v("voix.balises");
    groupes.push({ cle: "voix", titre: TE.groupes.voix, lignes: [
      { cle: C.voix, valeur: String(v("voix.voix")) },
      { cle: C.vitesse, valeur: nombre(v("voix.vitesse"), 1).toLocaleString("fr-CH") },
      { cle: C.stabilite, valeur: nombre(v("voix.stabilite"), 0.5).toLocaleString("fr-CH") },
      { cle: C.parLangue, valeur: compte(v("voix.par_langue")) },
      { cle: C.imposer, valeur: ouiNon(v("voix.imposer_langue"), true) },
      { cle: C.balises, valeur: Array.isArray(balises) && balises.length ? balises.join(", ") : TE.aucune },
      { cle: C.references, valeur: texte(v("oral.references"), TE.aucune) },
    ] });
  }
  if (estObjet(v("gestion"))) {
    const liste = (x: unknown) => (Array.isArray(x) && x.length ? x.join(", ") : TE.aucun);
    groupes.push({ cle: "gestion", titre: TE.groupes.gestion, lignes: [
      { cle: C.adresse, valeur: texte(v("gestion.url"), TE.aucune) },
      { cle: C.sites, valeur: compte(v("gestion.sites")) },
      { cle: C.publics, valeur: liste(v("gestion.publics")) },
      { cle: C.courtier, valeur: texte(v("gestion.courtier"), TE.aucun) },
      { cle: C.relais, valeur: texte(v("gestion.relais"), TE.aucun) },
      { cle: C.tutoiement, valeur: ouiNon(v("gestion.tutoiement"), false) },
      { cle: C.fiche, valeur: texte(v("gestion.fiche"), TE.aucune) },
      { cle: C.formulaire, valeur: texte(v("gestion.formulaire_annonce"), TE.aucun) },
      { cle: C.interdits, valeur: liste(v("gestion.noms_interdits")) },
    ] });
  }
  return groupes;
}

/** Une date de l'atelier (AAAA-MM-JJ…) comme la toile l'écrit, JJ.MM.AAAA ; sans date lisible, null. */
export function dateCourte(iso: string | null | undefined): string | null {
  const m = typeof iso === "string" ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
  return m ? `${m[3]}.${m[2]}.${m[1]}` : null;
}

/**
 * La prochaine facture d'un abonné (AAAA-MM-JJ) : au mensuel, un mois après le début de son mois en cours ; à l'annuel, le
 * premier anniversaire de son début après aujourd'hui. Le jour qui manque à un mois court tombe sur son dernier jour.
 */
export function prochaineFacture(rythme: "mensuel" | "annuel", debut: string, debutMois: string, aujourdhui: string): string | null {
  const lire = (x: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(x);
    return m ? { a: Number(m[1]), m: Number(m[2]) - 1, j: Number(m[3]) } : null;
  };
  const iso = (a: number, m: number, j: number) => {
    const dernier = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
    return new Date(Date.UTC(a, m, Math.min(j, dernier))).toISOString().slice(0, 10);
  };
  if (rythme === "mensuel") {
    const d = lire(debutMois);
    return d ? iso(d.a, d.m + 1, d.j) : null;
  }
  const d = lire(debut);
  if (!d) return null;
  let a = d.a + 1;
  while (iso(a, d.m, d.j) <= aujourdhui) a++;
  return iso(a, d.m, d.j);
}
