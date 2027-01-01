import { fournisseurDe, SERVICES } from "@/lib/clone-accueil";
import { applicationDe } from "@/lib/clone-cle";
import { ID_OUTIL, logoAdmis, type ServeurOutils, slugComposio } from "@/lib/clone-outils";
import { piecesDe } from "@/lib/clone-pieces";

export { sansExtension } from "@/lib/clone-pieces";
import { TC } from "@/lib/textes-clone";

// La recherche du logiciel (toile « Logiciel du clone », planche Recherche) : ce qui se calcule sans écran, recopié du script de
// la planche. Sans accents ni majuscules, chaque mot cherché doit commencer un mot du texte (« marc » trouve Marc Rossi, pas
// « démarchage ») ; les mots trouvés sont mis en gras ; les cinq dernières recherches restent sur l'appareil
// (« clone-recherches », comme la planche).

/** Le texte sans accents ni majuscules, lettre pour lettre (les positions restent celles du texte d'origine). */
export function plat(x: unknown): string {
  const t = String(x ?? "").normalize("NFC");
  let o = "";
  for (const c0 of t) {
    const c = c0 === "’" || c0 === "‘" || c0 === "ʼ" ? "'" : c0;
    const d = c.normalize("NFD").replace(/[̀-ͯ]/g, "");
    // Une lettre pour une lettre : une ligature qui s'écrirait en deux garde sa place.
    o += (d || c).toLowerCase()[0] ?? c;
  }
  return o;
}

/** Les mots de la recherche, sans la ponctuation. */
export const motsDe = (q: string): string[] => plat(q).split(/[\s,;:.!?«»"()/]+/).filter(Boolean);

/** Moins de deux lettres en tout : seul le début des titres compte. */
export const estCourte = (mots: string[]): boolean => mots.join("").length < 2;

/** Une lettre, son signe combinant ou un chiffre, de tout alphabet (œ, ø, ß comptent dans le mot). */
const DANS_MOT = /[\p{L}\p{M}\p{N}]/u;

/** Le mot m commence-t-il un mot de t (t et m déjà à plat) ? */
export function debutMot(t: string, m: string): boolean {
  let i = t.indexOf(m);
  while (i >= 0) {
    if (i === 0 || !DANS_MOT.test(t[i - 1]!)) return true;
    i = t.indexOf(m, i + 1);
  }
  return false;
}

/**
 * La note d'un résultat (la planche) : 3 quand le titre commence par la recherche, 2 quand chaque mot commence un mot du titre,
 * 0 quand ils se trouvent dans le reste, -1 quand il manque un mot.
 */
export function noter(mots: string[], titre: string, reste: string): number {
  if (!mots.length) return -1;
  const t = plat(titre);
  if (estCourte(mots)) return debutMot(t, mots[0]!) ? (t.startsWith(mots[0]!) ? 3 : 2) : -1;
  const r = `${t} ${plat(reste)}`;
  if (!mots.every((m) => debutMot(r, m))) return -1;
  if (t.startsWith(mots[0]!)) return 3;
  if (mots.every((m) => debutMot(t, m))) return 2;
  return 0;
}

export type Morceau = { t: string; m: boolean };

/**
 * Le texte découpé, les mots trouvés marqués (m) ; un long texte commence un peu avant le premier mot trouvé quand `avant` est
 * donné (la planche : 54 signes sur ordinateur, 26 sur téléphone).
 */
export function morceaux(mots: string[], texte: string, avant = 0): Morceau[] {
  const t = String(texte ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
  const p = plat(t);
  const zones: [number, number][] = [];
  for (const m of mots) {
    let i = p.indexOf(m);
    while (i >= 0) {
      if (i === 0 || !DANS_MOT.test(p[i - 1]!)) zones.push([i, i + m.length]);
      i = p.indexOf(m, i + 1);
    }
  }
  zones.sort((a, b) => a[0] - b[0]);
  const z: [number, number][] = [];
  for (const x of zones) {
    const d = z[z.length - 1];
    if (d && x[0] <= d[1]) d[1] = Math.max(d[1], x[1]);
    else z.push([x[0], x[1]]);
  }
  // `plat` rend une lettre par lettre de code : les positions se comptent en lettres, pas en unités UTF-16.
  const L = [...t];
  const out: Morceau[] = [];
  let deb = 0;
  if (avant && z.length && z[0]![0] > avant) {
    const k = L.lastIndexOf(" ", z[0]![0] - Math.round(avant / 2));
    deb = k > 0 ? k + 1 : z[0]![0];
    out.push({ t: "… ", m: false });
  }
  let i = deb;
  for (const [a0, b] of z) {
    if (b <= deb) continue;
    const a = Math.max(a0, deb);
    if (a > i) out.push({ t: L.slice(i, a).join(""), m: false });
    out.push({ t: L.slice(a, b).join(""), m: true });
    i = b;
  }
  if (i < L.length) out.push({ t: L.slice(i).join(""), m: false });
  return out.length ? out : [{ t, m: false }];
}

/** Les résultats d'une section : ceux qui ont une note, les mieux notés d'abord, l'ordre d'origine ensuite. */
export function ranger<T extends { note: number }>(items: T[]): T[] {
  return items
    .map((x, rang) => ({ x, rang }))
    .filter(({ x }) => x.note >= 0)
    .sort((a, b) => b.x.note - a.x.note || a.rang - b.rang)
    .map(({ x }) => x);
}

/** Ce que montre une section : `max` lignes, toutes (jusqu'au plafond) une fois « Voir les … » choisi. */
export function vueSection(n: number, max: number, plafond: number, ouverte: boolean): { vus: number; voir: number | "plus" | null } {
  const vus = Math.min(n, ouverte ? plafond : max);
  if (ouverte || vus >= n) return { vus, voir: null };
  return { vus, voir: n <= plafond ? n : "plus" };
}

// ---------- les recherches récentes, sur l'appareil ----------

// Rangées sous le compte (« clone-recherches:<compte> ») : celles d'un autre compte connecté avant sur ce navigateur sont
// effacées à l'arrivée dans la coquille, et toutes le sont à la déconnexion et à la suppression du compte (oublierSaisie).
const PREFIXE = "clone-recherches";
export const cleRecentes = (compte: string): string => `${PREFIXE}:${compte}`;
const MAX_RECENTES = 5;
/** Une recherche gardée ne dépasse pas cette longueur (rien de la planche ; le champ n'a pas de limite). */
const LONGUEUR_RECENTE = 200;

type Stockage = Pick<Storage, "getItem" | "setItem">;

export function lireRecentes(s: Stockage | null, cle: string): string[] {
  try {
    const l: unknown = JSON.parse(s?.getItem(cle) ?? "[]");
    if (!Array.isArray(l)) return [];
    const vus = new Set<string>();
    const out: string[] = [];
    for (const x of l) {
      if (typeof x !== "string") continue;
      const t = x.trim().slice(0, LONGUEUR_RECENTE);
      if (!t || vus.has(t)) continue;
      vus.add(t);
      out.push(t);
      if (out.length === MAX_RECENTES) break;
    }
    return out;
  } catch {
    return [];
  }
}

/** Garder une recherche en tête : la même, sans accents ni majuscules, ne se répète pas. */
export function garderRecente(s: Stockage | null, cle: string, q: string): void {
  const t = q.trim().slice(0, LONGUEUR_RECENTE);
  if (!t || !s) return;
  const l = [t, ...lireRecentes(s, cle).filter((x) => plat(x) !== plat(t))].slice(0, MAX_RECENTES);
  try {
    s.setItem(cle, JSON.stringify(l));
  } catch {
    // le stockage refusé : rien n'est gardé
  }
}

export function retirerRecente(s: Stockage | null, cle: string, r: string): void {
  if (!s) return;
  try {
    s.setItem(cle, JSON.stringify(lireRecentes(s, cle).filter((x) => x !== r)));
  } catch {
    // le stockage refusé
  }
}

/** Effacer les recherches gardées de tous les comptes, sauf celles de la clé donnée. */
export function oublierRecentes(s: Pick<Storage, "length" | "key" | "removeItem"> | null, sauf?: string): void {
  if (!s) return;
  try {
    const cles: string[] = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k !== null && (k === PREFIXE || k.startsWith(`${PREFIXE}:`)) && k !== sauf) cles.push(k);
    }
    for (const k of cles) s.removeItem(k);
  } catch {
    // le stockage refusé : rien n'y est gardé
  }
}

// ---------- les Réglages ----------

/**
 * Où mène une ligne des Réglages (la planche, `IX.reglages`) : la section, sa page s'il y en a une, et la ligne qui ressort une
 * fois la section posée (son texte, « @compte » pour la ligne du compte de Général ; rien : la section seule). La planche
 * range « Clés d’accès » ou « Mot de passe » chacun dans sa page ; la console les a tous dans Compte et sécurité, et ses pages
 * ne sont que l'activité et l'e-mail : les lignes vont à la section, et leur carte y ressort (« Nom et coordonnées », sans
 * carte de ce nom, ouvre la section seule). Laissées, faute de
 * place dans les Réglages de la console : la photo, l'accent, les aperçus des documents, la langue, le fuseau, l'import de
 * mémoire, Point du jour, le parrainage, et les règles d'Autonomie de la planche (la console règle l'autonomie par domaine).
 * « repli » : ce qui ressort quand la ligne n'est pas montrée (les crédits épuisés d'un abonné : leur groupe, s'il est là).
 */
export type LigneReglages = { cle: string; titre: string; mots: string; section: string; page: string; ligne: string; repli: string };

const OU_REGLAGES: [cle: keyof typeof TC.recherche.reglages, section: string, page: string, ligne: string, repli?: string][] = [
  ["theme", "general", "", "titre"],
  ["bulles", "general", "", "titre"],
  ["orthographe", "general", "", "titre"],
  ["deconnexion", "general", "", "@compte"],
  ["pause", "general", "", TC.pause.ligne],
  ["portrait", "portrait", "", ""],
  ["autonomie", "autonomie", "", ""],
  ["applications", "applications", "", ""],
  ["garder", "confidentialite", "", "titre"],
  ["donnees", "confidentialite", "", "titre"],
  ["supprimer", "confidentialite", "", "titre"],
  ["coordonnees", "compte", "", ""],
  ["cles", "compte", "", "titre"],
  ["motDePasse", "compte", "", "titre"],
  ["doubleAuthentification", "compte", "", "titre"],
  ["appareils", "compte", "activite", ""],
  ["activite", "compte", "activite", ""],
  ["utilisation", "utilisation", "", ""],
  ["forfait", "forfait", "", ""],
  ["abonnement", "forfait", "", "titre"],
  ["factures", "forfait", "", TC.recherche.reglages.abonnement[0]],
  ["acheter", "forfait", "", "titre", TC.forfait.creditsEpuises],
  ["usage", "forfait", "", "titre", TC.forfait.creditsEpuises],
  ["plafond", "forfait", "", "titre", TC.forfait.creditsEpuises],
];

/**
 * Les lignes des Réglages qu'on peut chercher, dans l'ordre de la planche ; Forfait et crédits seulement quand la section est
 * au menu (paiement ouvert, abonnement lu), sinon son adresse est introuvable. `cloneSeul` : le compte a une place en cours
 * dans une entreprise, la ligne de la suppression parle du clone, comme celle des Réglages.
 */
export function lignesReglages(forfait: boolean, cloneSeul = false): LigneReglages[] {
  return OU_REGLAGES.filter(([, section]) => forfait || section !== "forfait").map(([cle, section, page, ligne, repli = ""]) => {
    const [titre, mots] = TC.recherche.reglages[cloneSeul && cle === "supprimer" ? "supprimerClone" : cle];
    return { cle, titre, mots, section, page, ligne: ligne === "titre" ? titre : ligne, repli };
  });
}

/** L'adresse d'une ligne des Réglages. */
export const cheminReglages = (l: Pick<LigneReglages, "section" | "page">): string => `/clone/reglages/${l.section}${l.page ? `/${l.page}` : ""}`;

/**
 * Ce que le clone sait du titulaire, qu'on cherche dans les Réglages (la planche, `IX.portrait`) : les lignes de la section
 * Portrait, avec le texte qu'elle leur donne, pour que la ligne trouvée soit celle qui ressort. Seulement les faits, les
 * proches et les règles actives : les missions (ce que le clone propose de faire, pas ce qu'il sait) n'y sont pas, ni un fait
 * sensible, qui ne s'affiche pas dans une fenêtre ouverte au-dessus de n'importe quel écran (seul un fait qui se dit non
 * sensible, `sensible: false`, y entre). « cible » : la ligne à faire ressortir (`data-portrait`). Une ligne dont la forme
 * est inattendue est laissée.
 */
export type LignePortrait = { cle: string; titre: string; groupe: string; cible: string };

type PortraitLu = {
  faits?: unknown;
  personnes?: unknown;
  regles?: unknown;
};

const tableau = (x: unknown): Record<string, unknown>[] =>
  Array.isArray(x) ? x.filter((y): y is Record<string, unknown> => !!y && typeof y === "object") : [];
const texte = (x: unknown): string => (typeof x === "string" ? x : "");
const ident = (x: unknown): number | null => (Number.isSafeInteger(x) && (x as number) > 0 ? (x as number) : null);

export function lignesPortrait(p: PortraitLu | null): LignePortrait[] {
  if (!p) return [];
  const out: LignePortrait[] = [];
  const ajouter = (genre: string, id: number | null, titre: string, groupe: string) => {
    if (id === null || !titre.trim()) return;
    out.push({ cle: `${genre}-${id}`, titre, groupe, cible: `${genre}-${id}` });
  };
  for (const f of tableau(p.faits)) if (f.sensible === false) ajouter("fait", ident(f.id), texte(f.attribut) && texte(f.valeur) ? `${texte(f.attribut)} : ${texte(f.valeur)}` : "", TC.sections.faits);
  for (const x of tableau(p.personnes)) {
    const nom = texte(x.nom);
    ajouter("personne", ident(x.id), nom && texte(x.lien) ? `${nom}, ${texte(x.lien)}` : nom, TC.sections.personnes);
  }
  for (const r of tableau(p.regles)) if (r.active === true) ajouter("regle", ident(r.id), texte(r.texte), TC.sections.regles);
  return out;
}

// ---------- les Applications ----------

/**
 * Une application qu'on cherche (la planche, `IX.apps`) : seulement celles que la section Applications des Réglages montre, là où
 * la ligne mène ; la planche cherche tout un catalogue, que la console n'a pas à cet endroit (celui des premiers pas ne fait que
 * demander quels outils on utilise). D'abord les boîtes mail et les agendas, comme l'écran Applications (`EcranApplications`) : une boîte branchée ne laisse
 * que les services de son fournisseur ; ensuite les outils tiers de `GET /outils`, comme ce même écran. « connectee » : la
 * ligne dit « Connectée » et passe devant à note égale (la planche, `lie`). Le logo : la copie sur notre domaine
 * (`public/logos/`), sinon l'initiale.
 */
/** « slug » : le nom court qui la trouve aussi, comme la planche (`googlecalendar` pour l'agenda de Google). */
export type LigneApplication = { cle: string; nom: string; slug: string; logo: string | null; connectee: boolean };

/** Les outils tiers lus au plus (une liste énorme ne fige pas la fenêtre). */
const MAX_SERVEURS = 500;

/** Le logo de chaque boîte mail et de chaque agenda (l'agenda d'Outlook n'a que celui d'Outlook). */
const LOGO_SERVICE: Record<string, string> = { gmail: "gmail", google_agenda: "googlecalendar", outlook: "outlook", outlook_agenda: "outlook" };

/** Le logo d'un serveur d'outils, par son identifiant : une application à clé (« k-… ») ou du catalogue de connexions (« c-… »), ou son nom seul. */
const slugServeur = (id: string): string => applicationDe(id) ?? slugComposio(id) ?? id;

export function lignesApplications(comptes: readonly { service?: unknown; etat?: unknown }[] | null, serveurs: readonly ServeurOutils[] | null): LigneApplication[] {
  const out: LigneApplication[] = [];
  if (comptes) {
    const est = (s: string): s is (typeof SERVICES)[number] => (SERVICES as readonly string[]).includes(s);
    const branches = comptes.filter((c) => typeof c.service === "string" && est(c.service) && (c.etat === "branche" || c.etat === "a_rebrancher"));
    const fournisseur = branches.length ? fournisseurDe(branches[0]!.service as string) : null;
    for (const s of SERVICES) {
      const c = branches.find((x) => x.service === s);
      if (!c && fournisseur && fournisseurDe(s) !== fournisseur) continue;
      out.push({ cle: `service-${s}`, nom: TC.services[s] ?? s, slug: LOGO_SERVICE[s] ?? s, logo: logoAdmis(`/logos/${LOGO_SERVICE[s]}.svg`), connectee: c?.etat === "branche" });
    }
  }
  // Connectée : un outil actif seulement ; en pause (sa liste a changé), le clone ne s'en sert pas tant qu'elle n'est pas acceptée.
  const vus = new Set<string>();
  for (const s of (serveurs ?? []).slice(0, MAX_SERVEURS)) {
    if (!ID_OUTIL.test(s.id) || !s.nom.trim() || vus.has(s.id)) continue;
    vus.add(s.id);
    out.push({ cle: `outil-${s.id}`, nom: s.nom, slug: slugServeur(s.id), logo: logoAdmis(`/logos/${slugServeur(s.id)}.svg`), connectee: s.etat === "actif" });
  }
  return out;
}

/** La note d'une application (la planche) : celle de son nom et de son nom court, et une demi de plus connectée, pour passer devant à note égale. */
export function noteApplication(mots: string[], a: Pick<LigneApplication, "nom" | "slug" | "connectee">): number {
  const note = noter(mots, a.nom, a.slug);
  return note >= 0 && a.connectee ? note + 0.5 : note;
}

// ---------- les messages et les documents ----------

/**
 * Un message de la conversation avec le clone qu'on cherche (la planche, `IX.messages`), et une pièce jointe d'un message du
 * titulaire (la planche, `IX.documents`). Seulement ce que l'écran de la conversation montre à son arrivée : la dernière page
 * que la porte rend (`GET /conversation`, ses 50 derniers messages), relue par la route de la console comme pour l'écran ; un
 * message plus ancien n'est pas cherché, il ne serait pas à l'écran pour ressortir. « cible » : le `data-cible` de la bulle à
 * faire ressortir dans la conversation. Un échange dont la forme est inattendue est laissé.
 */
export type LigneMessage = { cle: string; texte: string; moi: boolean; le: string | null; cible: string };
export type LigneDocument = { cle: string; nom: string; le: string | null; cible: string };

/** Le `data-cible` d'une bulle de la conversation : celle d'un message, celle de la n-ième pièce d'un message du titulaire. */
export const cibleMessage = (id: number): string => `msg-${id}`;
export const cibleDocument = (id: number, n: number): string => `doc-${id}-${n}`;

export function lignesConversation(echanges: unknown): { messages: LigneMessage[]; documents: LigneDocument[] } {
  const messages: LigneMessage[] = [];
  const documents: LigneDocument[] = [];
  for (const e of tableau(echanges)) {
    // Les identifiants de la porte seulement : un entier positif.
    const id = ident(e.id);
    const moi = e.auteur === "titulaire";
    if (id === null || (!moi && e.auteur !== "clone")) continue;
    const le = typeof e.le === "string" ? e.le : null;
    const pieces = moi ? piecesDe(e.pieces) : [];
    pieces.forEach((p, n) => documents.push({ cle: cibleDocument(id, n), nom: p.nom, le, cible: cibleDocument(id, n) }));
    const t = texte(e.texte);
    if (t.trim()) messages.push({ cle: cibleMessage(id), texte: t, moi, le, cible: cibleMessage(id) });
  }
  return { messages, documents };
}
