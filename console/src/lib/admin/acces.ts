import { Refus } from "@/lib/agents";
import { DROITS, DROITS_EXTERNE, estDroit, SUPERADMIN, type Droit } from "./droits";
import { TA } from "./textes";
import { TE } from "./textes-entreprises";
import type { EntreeSection, Groupe, Section } from "./sections";

// L'accès d'un membre : ses droits, son périmètre, et ce qu'il peut faire à l'équipe sans escalade.
// Fonctions pures : la garde (garde.ts) les applique à chaque requête, l'écran ne fait que les suivre.

/** L'identifiant d'un client, celui de l'atelier (atelier/app.py, ID). */
export const ID_CLIENT = /^[a-z0-9][a-z0-9-]{1,62}$/;

/** « tous » les clients, ou une liste d'identifiants. */
export type Perimetre = "tous" | readonly string[];

export type Acces = {
  utilisateur: string;
  courriel: string;
  nom: string;
  role: { id: string; nom: string };
  superadmin: boolean;
  externe: boolean;
  perimetre: Perimetre;
  finAcces: string | null;
  droits: ReadonlySet<Droit>; // déjà plafonnés pour un externe
};

/** Les droits d'un rôle tels qu'ils valent : un droit inconnu n'est jamais accordé, un externe n'en garde que trois. */
export function droitsEffectifs(droits: readonly string[], externe: boolean, superadmin: boolean): Set<Droit> {
  const connus: readonly Droit[] = superadmin ? DROITS : droits.filter(estDroit);
  return new Set(externe ? connus.filter((d) => DROITS_EXTERNE.includes(d)) : connus);
}

/** Le titulaire d'un clone n'appartient à aucune entreprise : aucune liste de clients ne le contient. */
const DROITS_DES_CLONES: readonly Droit[] = ["clones.voir", "clones.gerer"];

/** Les droits sur les clones valent sur un périmètre complet seulement ; les autres se bornent client par client (voitClient). */
export function peut(a: Acces, d: Droit): boolean {
  return a.droits.has(d) && (a.perimetre === "tous" || !DROITS_DES_CLONES.includes(d));
}

export function exiger(a: Acces, d: Droit): void {
  if (!peut(a, d)) throw new Refus(403, TA.sansDroit);
}

/** Pour ce qui porte sur tous les clones, ou sur le compte d'un titulaire : refusé à un membre limité à une liste de clients. */
export function exigerPerimetreComplet(a: Acces): void {
  if (a.perimetre !== "tous") throw new Refus(403, TA.sansDroit);
}

/** Un client se voit s'il est bien formé et dans le périmètre ; une adresse tapée à la main ne passe pas autrement. */
export function voitClient(a: Acces, client: string): boolean {
  if (!ID_CLIENT.test(client)) return false;
  return a.perimetre === "tous" || a.perimetre.includes(client);
}

/** Hors du périmètre, un client n'existe pas : 404, comme une adresse inconnue. */
export function exigerClient(a: Acces, client: string): void {
  if (!voitClient(a, client)) throw new Refus(404, TA.introuvable);
}

export function filtrerClients<T extends { id: string }>(a: Acces, liste: readonly T[]): T[] {
  return liste.filter((c) => voitClient(a, c.id));
}

/** Le périmètre tel qu'un corps de requête le donne ; un externe a toujours au moins un client. */
export function lirePerimetre(v: unknown, externe: boolean): Perimetre {
  if (v === "tous") {
    if (externe) throw new Refus(400, TA.externePerimetre);
    return "tous";
  }
  if (!Array.isArray(v) || !v.every((c) => typeof c === "string" && ID_CLIENT.test(c))) throw new Refus(400, TA.perimetreInvalide);
  const liste = [...new Set(v as string[])];
  if (externe && !liste.length) throw new Refus(400, TA.externePerimetre);
  return liste;
}

/** Le périmètre p tient-il dans celui du membre ? */
export function perimetreInclus(a: Acces, p: Perimetre): boolean {
  if (a.perimetre === "tous") return true;
  const sien = a.perimetre;
  return p !== "tous" && p.every((c) => sien.includes(c));
}

/**
 * Le périmètre d'un autre (membre ou invitation) tel qu'un membre le voit à l'écran : limité à une liste, il n'en voit
 * que les clients qu'il partage, les autres seulement comptés ; « tous » ne nomme aucun client.
 */
export function perimetreVu(a: Acces, p: Perimetre): "tous" | { clients: string[]; autres: number } {
  if (p === "tous") return "tous";
  const sien = a.perimetre;
  const clients = sien === "tous" ? [...p] : p.filter((c) => sien.includes(c));
  return { clients, autres: p.length - clients.length };
}

const droitsTenus = (a: Acces, droits: readonly Droit[]) => droits.every((d) => a.droits.has(d));

/** Sans être superadmin, on ne donne qu'un rôle dont tous les droits sont déjà les siens, et jamais le rôle superadmin. */
export function peutDonnerRole(a: Acces, role: { id: string; droits: readonly Droit[] }): boolean {
  if (a.superadmin) return true;
  return peut(a, "equipe.gerer") && role.id !== SUPERADMIN && droitsTenus(a, role.droits);
}

/**
 * Ce qu'on aurait pu donner soi-même (un rôle et un périmètre) : la seule écriture de la règle de non-escalade pour
 * inviter, toucher à un membre ou retirer une invitation (membres.ts, invitations.ts) ; l'écran la suit aussi.
 */
export function aPuDonner(a: Acces, role: { id: string; droits: readonly Droit[] } | undefined, p: Perimetre): boolean {
  return a.superadmin || (!!role && peutDonnerRole(a, role) && perimetreInclus(a, p));
}

/**
 * Ces droits ouvrent-ils à un externe l'espace de son entreprise ? Il n'y entre qu'avec tous ceux qu'un externe peut garder
 * (la règle de l'espace, gardeEspace de lib/accueil.ts) ; avec un seul, son compte ne mène nulle part.
 */
export function ouvreEspace(droits: readonly Droit[]): boolean {
  return DROITS_EXTERNE.every((d) => droits.includes(d));
}

/** Les rôles qui valent pour un externe : ceux qui lui ouvrent son espace, jamais Superadmin. */
export function rolesPourExterne<R extends { id: string; droits: readonly Droit[] }>(roles: readonly R[]): R[] {
  return roles.filter((r) => r.id !== SUPERADMIN && ouvreEspace(r.droits));
}

/** Le rôle proposé d'abord à une invitation : le plus étroit (le moins de droits), jamais Superadmin ; à égalité, le premier. */
export function roleLePlusEtroit(roles: readonly { id: string; droits: readonly Droit[] }[]): string | undefined {
  let choisi: { id: string; droits: readonly Droit[] } | undefined;
  for (const r of roles) if (r.id !== SUPERADMIN && (!choisi || r.droits.length < choisi.droits.length)) choisi = r;
  return choisi?.id;
}

/**
 * Créer (roleId null) ou modifier un rôle : avec des droits qu'on a déjà, et jamais le rôle qu'on porte.
 * Un rôle vaut pour tous ses porteurs, quel que soit leur périmètre : limité à une liste de clients, on n'en écrit aucun.
 */
export function peutEcrireRole(a: Acces, droits: readonly Droit[], roleId: string | null): boolean {
  if (a.superadmin) return true;
  if (a.perimetre !== "tous") return false;
  if (roleId !== null && (roleId === a.role.id || roleId === SUPERADMIN)) return false;
  return peut(a, "equipe.gerer") && droitsTenus(a, droits);
}

/**
 * Personne ne touche à sa propre ligne, pas même un superadmin (comme l'écran ; choix de Julien du 28.11.2026) ; sans être
 * superadmin, on ne touche pas non plus à un superadmin.
 */
export function peutToucherMembre(a: Acces, cible: { utilisateur: string; role: string }): boolean {
  if (cible.utilisateur === a.utilisateur) return false;
  if (a.superadmin) return true;
  return peut(a, "equipe.gerer") && cible.role !== SUPERADMIN;
}

/**
 * Suspendre un compte : jamais le sien ni celui d'un superadmin ; celui d'un membre, superadmin seulement. Un compte hors de
 * l'équipe (le titulaire d'un clone) n'est dans aucune liste de clients : il demande un périmètre complet.
 */
export function peutSuspendre(a: Acces, cible: { id: string; membre: { role: string } | null }): boolean {
  if (!peut(a, "comptes.gerer") || cible.id === a.utilisateur) return false;
  if (!cible.membre) return a.perimetre === "tous";
  return a.superadmin && cible.membre.role !== SUPERADMIN;
}

/**
 * Retirer la double authentification d'un compte : comme la suspension, et un superadmin le peut aussi pour un autre
 * superadmin (qui a perdu son application et ses codes de secours resterait sinon bloqué). Jamais pour soi-même.
 */
export function peutRetirerDoubleAuthentification(a: Acces, cible: { id: string; membre: { role: string } | null }): boolean {
  if (peutSuspendre(a, cible)) return true;
  return peut(a, "comptes.gerer") && a.superadmin && cible.id !== a.utilisateur;
}

/** Un membre limité à une liste ne crée pas de client : il naîtrait hors de son périmètre. */
export function peutCreerClient(a: Acces): boolean {
  return peut(a, "clients.creer") && a.perimetre === "tous";
}

/** Les règles et les destinations des alertes valent pour tous les clients : seul un périmètre complet les lit. */
export function voitReglesAlertes(a: Acces): boolean {
  return peut(a, "clients.voir") && a.perimetre === "tous";
}

/** Les alertes se règlent pour tous les clients à la fois : un membre limité à une liste ne les règle pas. */
export function peutReglerAlertes(a: Acces): boolean {
  return peut(a, "alertes.regler") && a.perimetre === "tous";
}

/** Les voix et les applications proposées valent pour tous les clients : seul un périmètre complet les lit. */
export function voitPropositions(a: Acces): boolean {
  return peut(a, "clients.voir") && a.perimetre === "tous";
}

/** Ce que MEGGA propose à tous finit dans l'agent en service d'un client : le droit de mettre en service, sur un périmètre complet. */
export function peutReglerPropositions(a: Acces): boolean {
  return peut(a, "clients.piloter") && a.perimetre === "tous";
}

/** La grille des tarifs vaut pour tous les clients : un membre limité à une liste ne la règle pas (il ne voit pas tous les modèles). */
export function peutReglerTarifs(a: Acces): boolean {
  return peut(a, "tarifs.regler") && a.perimetre === "tous";
}

/**
 * Saisir une recharge Google (Santé, bloc Soldes) : la toile retire le « + » au seul rôle Lecture. Aucun droit à lui seul ne
 * dessine cette ligne (Finance règle les tarifs, Exploitation les alertes) : l'un ou l'autre ouvre la saisie, Lecture ne l'a
 * pas. La recharge vaut pour toute la plateforme : un membre limité à une liste de clients ne la saisit pas.
 */
export function peutSaisirRecharge(a: Acces): boolean {
  return (peut(a, "alertes.regler") || peut(a, "tarifs.regler")) && a.perimetre === "tous";
}

/** Le catalogue des forfaits vaut pour tous les clients : un membre limité à une liste ne le règle pas. */
export function peutReglerForfaits(a: Acces): boolean {
  return peut(a, "tarifs.regler") && a.perimetre === "tous";
}

/**
 * La barre de la console (toile Console MEGGA, K-Rail, 06.12.2026) : « Clients » (Entreprises, Clones), « MEGGA » (Vue
 * d'ensemble, Santé, Argent, Journal, Équipe), les Réglages en bas (le compte).
 * pret : false tant que la page de la section n'existe pas ; la section n'est pas dans la barre.
 */
const SECTIONS: readonly {
  section: Section;
  groupe: Groupe;
  texte: string;
  pages: readonly { href: string; texte: string; droit: Droit | null }[];
  pret?: false;
}[] = [
  // Entreprises (toile, Entreprises.dc.html) : Comptes et Installations y sont fondus, dans le dossier d'une entreprise (lot D5).
  { section: "entreprises", groupe: "clients", texte: TA.entreprises, pages: [{ href: "/admin/entreprises", texte: TA.entreprises, droit: "clients.voir" }] },
  { section: "clones", groupe: "clients", texte: TA.clones, pages: [{ href: "/admin/clones", texte: TA.clones, droit: "clones.voir" }] },
  { section: "vue", groupe: "megga", texte: TA.vueEnsemble, pages: [{ href: "/admin", texte: TA.vueEnsemble, droit: null }] },
  // Santé (06.12.2026) : les liens des e-mails d'alerte y mènent (atelier/alertes.py).
  { section: "sante", groupe: "megga", texte: TA.sante, pages: [{ href: "/admin/sante", texte: TA.sante, droit: "clients.voir" }] },
  // Argent (toile Argent.dc.html) : couts.voir l'ouvre sur le mois ; clones.voir seul, sur le parrainage des clones.
  { section: "argent", groupe: "megga", texte: TA.argent, pages: [
    { href: "/admin/argent", texte: TA.argent, droit: "couts.voir" },
    { href: "/admin/argent/parrainage", texte: TA.argent, droit: "clones.voir" },
  ] },
  { section: "journal", groupe: "megga", texte: TA.journal, pages: [{ href: "/admin/journal", texte: TA.journal, droit: "journal.voir" }] },
  { section: "equipe", groupe: "megga", texte: TA.equipe, pages: [{ href: "/admin/equipe", texte: TA.equipe, droit: "equipe.gerer" }] },
  // Les Réglages (lot D5), ouverts à tout membre : le compte en bas de la barre y mène.
  { section: "reglages", groupe: null, texte: TA.reglages, pages: [{ href: "/admin/reglages", texte: TA.reglages, droit: null }] },
];

/** Les sections de la barre que les droits du membre ouvrent, chacune vers sa première page ouverte ; une section sans page n'y est pas. */
export function sectionsRail(a: Acces): EntreeSection[] {
  return SECTIONS.flatMap((s) => {
    if (s.pret === false) return [];
    const pages = s.pages.filter((p) => p.droit === null || peut(a, p.droit)).map(({ href, texte }) => ({ href, texte }));
    if (!pages.length) return [];
    return [{ section: s.section, groupe: s.groupe, href: pages[0].href, texte: s.texte, pages }];
  });
}

/**
 * L'onglet Accès d'une entreprise (lot D5), dans son dossier que clients.voir ouvre (entreprises/[id]/layout.tsx) : ses comptes
 * (comptes.voir), ses jetons et ses clés (acces.gerer). Son pays est en tête du dossier (clients.creer pour le changer).
 */
export function voitAccesClient(a: Acces): boolean {
  return peut(a, "clients.voir") && (peut(a, "comptes.voir") || peut(a, "acces.gerer"));
}

/**
 * Les onglets du dossier d'une entreprise que les droits du membre ouvrent, dans l'ordre de la toile (Entreprises.dc.html) :
 * Suivi (ses alertes comprises), Identité, Agent, Versions, Accès, Applications, Argent (couts.voir : jamais pour le rôle Lecture),
 * Installation (seulement hors Cloudflare : la zone de sa configuration n'est pas servie par la porte). periode : l'onglet
 * garde la période de l'adresse (avecPeriode) ; aucun n'en a plus, le Suivi porte ses 30 jours.
 */
export function ongletsClient(a: Acces, id: string, horsCloudflare: boolean): { href: string; texte: string; periode: boolean }[] {
  const fiche = `/admin/entreprises/${encodeURIComponent(id)}`;
  const voir = peut(a, "clients.voir");
  const onglets = [
    { href: fiche, texte: TA.suivi, periode: false, ouvert: voir },
    { href: `${fiche}/identite`, texte: TE.identite, periode: false, ouvert: voir },
    { href: `${fiche}/agent`, texte: TE.agent, periode: false, ouvert: voir },
    { href: `${fiche}/versions`, texte: TA.versions, periode: false, ouvert: voir },
    { href: `${fiche}/acces`, texte: TA.acces, periode: false, ouvert: voitAccesClient(a) },
    { href: `${fiche}/applications`, texte: TE.applications, periode: false, ouvert: voir },
    { href: `${fiche}/argent`, texte: TA.argent, periode: false, ouvert: voir && peut(a, "couts.voir") },
    { href: `${fiche}/installation`, texte: TA.installation, periode: false, ouvert: horsCloudflare && voir },
  ];
  return onglets.filter((o) => o.ouvert).map(({ href, texte, periode }) => ({ href, texte, periode }));
}
