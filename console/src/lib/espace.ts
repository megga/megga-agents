import { T } from "./textes";

// L'espace du client (lot E4.1, docs/clone-agent/11-espace-client.md) : son menu, les trois chiffres de son accueil, et
// quand une version se remet en service depuis l'écran Versions. Pur, sans serveur : le menu (dans le navigateur), les pages,
// la route et les essais s'en servent.

/** Les écrans livrés : le menu n'en montre aucun autre (aucune entrée qui ne mène à rien). */
export type Ecran = "accueil" | "conversations" | "alertes" | "reglages" | "applications" | "versions" | "abonnement" | "parrainage" | "cles" | "aide";

const ECRANS: { ecran: Ecran; texte: string }[] = [
  { ecran: "accueil", texte: T.menuAccueil },
  { ecran: "conversations", texte: T.menuConversations },
  { ecran: "alertes", texte: T.menuAlertes },
  { ecran: "reglages", texte: T.menuReglages },
  { ecran: "applications", texte: T.menuApplications },
  { ecran: "versions", texte: T.menuVersions },
  { ecran: "abonnement", texte: T.menuAbonnement },
  { ecran: "parrainage", texte: T.menuParrainage },
  { ecran: "cles", texte: T.menuCles },
  { ecran: "aide", texte: T.aide },
];

/**
 * Les écrans du client seul, absents du menu de l'équipe de MEGGA : ses conversations, ses comptes connectés, son paiement, son
 * parrainage, ses clés, que leurs pages lui ferment aussi ; l'Aide, elle, s'ouvre encore par son adresse.
 */
const AU_CLIENT_SEUL: readonly Ecran[] = ["conversations", "applications", "abonnement", "parrainage", "cles", "aide"];

/** La page où un client de plusieurs entreprises choisit celle dont il ouvre l'espace (app/accueil/page.tsx). */
export const CHOIX_ESPACE = "/accueil";

/** L'adresse d'un écran de l'espace : l'accueil est la conversation avec l'agent d'accueil (/accueil/[client]). */
export function cheminEspace(client: string, ecran: Ecran = "accueil"): string {
  const accueil = `/accueil/${encodeURIComponent(client)}`;
  return ecran === "accueil" ? accueil : `${accueil}/${ecran}`;
}

/** megga : un membre de l'équipe de MEGGA ; les écrans du client seul n'apparaissent pas. */
export function entreesEspace(client: string, megga = false): { ecran: Ecran; href: string; texte: string }[] {
  return ECRANS.filter((e) => !(megga && AU_CLIENT_SEUL.includes(e.ecran))).map((e) => ({ ...e, href: cheminEspace(client, e.ecran) }));
}

/** Au retour de Stripe, l'écran Abonnement du client : l'adresse de l'espace client (APP_URL, sinon BETTER_AUTH_URL), en https seulement. */
export function retourAbonnement(client: string, env: Record<string, string | undefined> = process.env): string | null {
  try {
    const origine = new URL(env.APP_URL || env.BETTER_AUTH_URL || "").origin;
    return origine.startsWith("https://") ? `${origine}/accueil/${encodeURIComponent(client)}/abonnement` : null;
  } catch {
    return null;
  }
}

/** Une adresse de Stripe où le navigateur peut partir : le paiement ou le portail, jamais une autre. */
export function adresseStripe(url: unknown): string | null {
  return typeof url === "string" && /^https:\/\/(checkout|billing)\.stripe\.com\//.test(url) ? url : null;
}

/** Une personne qui a écrit à l'agent : un numéro, ou api:<logiciel>:<identifiant> (noyau/suivi.py, PERSONNE). */
export const PERSONNE = /^(\+?\d{6,20}|api:[a-z0-9][a-z0-9-]{0,19}:(?=[^:]*[A-Za-z])[A-Za-z0-9._-]{1,40})$/;

/** L'entrée active : l'accueil sur sa seule adresse ; une autre aussi sur ses sous-pages. */
export function entreeActive(chemin: string, ecran: Ecran, href: string): boolean {
  return ecran === "accueil" ? chemin === href : chemin === href || chemin.startsWith(href + "/");
}

/** Les trois chiffres de l'accueil ; un chiffre que le suivi ne donne pas reste inconnu (null), jamais 0. */
export type Chiffres = { personnes: number | null; messages: number | null; delai: number | null };

const nombre = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/**
 * L'activité du suivi (GET /atelier/clients/{id}/suivi, noyau/suivi.py) : les personnes servies, les tours (un message
 * répondu chacun) et le temps moyen jusqu'à la réponse, en secondes. Rien d'autre n'en est lu : ni modèles ni coûts.
 */
export function chiffresDe(activite: unknown): Chiffres {
  const a = objet(activite);
  return { personnes: nombre(a.personnes), messages: nombre(a.tours), delai: nombre(objet(objet(a.delais).reponse).moyenne) };
}

/**
 * L'agent en ligne d'après son suivi. Hors Cloudflare, l'atelier le tire du dernier relevé de l'installation (installation) :
 * muette, révoquée ou son agent en panne, elle n'est pas en ligne et ses chiffres sont anciens. Sans installation (les zones
 * de la porte), un suivi lu est celui de l'instant : le conteneur a répondu.
 */
export function enLigneDe(suivi: unknown): boolean {
  const i = objet(objet(suivi).installation);
  return i.silencieuse !== true && i.revoquee == null && objet(i.agent).ok !== false;
}

/** Le genre d'une alerte en mots du client ; un genre inconnu ne montre jamais son code. */
export function alerteClient(genre: string): string {
  return Object.hasOwn(T.alertes, genre) ? T.alertes[genre] : T.autreAlerte;
}

/** Revenir à une version depuis l'espace : une version publiée, autre que celle en service (une est en service). */
export function revenirPossible(v: { version: number; etat: string }, enService: number | null): boolean {
  return enService !== null && v.etat === "publiee" && v.version !== enService;
}

/** Les manques de l'atelier en une phrase du client ; null pour un autre refus. */
export function phraseManques(message: string): string | null {
  const m = /^il manque encore : ([a-z, ]+)$/.exec(message);
  if (!m) return null;
  const ids = m[1].split(",").map((x) => x.trim()).filter(Boolean);
  const liste = ids.map((i) => T.manques[i] ?? i);
  const dite = liste.length > 1 ? `${liste.slice(0, -1).join(", ")} et ${liste.at(-1)}` : liste[0];
  return T.manqueEncore(dite) + (ids.includes("modele") ? ` ${T.modeleDansAccueil}` : "");
}

/**
 * Le clone vu de l'espace d'une entreprise : « ouvert », le compte a le sien ; « a-ouvrir », il peut l'ouvrir depuis ce compte
 * (lib/deux-espaces.ts, ouvertureDuClone) ; null, rien à montrer.
 */
export type CloneDuCompte = "ouvert" | "a-ouvrir" | null;

/**
 * Le lien de Mon compte, dans l'espace : l'administration pour l'équipe de MEGGA ; « Votre clone » pour un client, qui mène à
 * son clone ou à son inscription (docs/clones-et-agents.md, règle 7) ; rien sinon. `administration` : le mot de l'admin, que ce
 * fichier n'importe pas.
 */
export function lienDuCompte(megga: boolean, clone: CloneDuCompte, administration: string): { href: string; texte: string } | undefined {
  if (megga) return { href: "/admin", texte: administration };
  return clone ? { href: clone === "ouvert" ? "/clone" : "/clone/inscription", texte: T.votreClone } : undefined;
}
