// L'onboarding de la console (lot 6 de l'audit, contrat du 30.11.2026) : les six réponses, gardées dans le navigateur,
// arrivent en une fois. La porte les relit champ par champ (un secret, ou une valeur hors de la liste, est refusé en nommant
// son champ), garde le clone choisi, puis construit le clone tout de suite, en trois étapes réelles :
//  - les réponses : le travail dans le portrait, l'exemple de message et la façon d'écrire dans le style, les limites dans
//    l'autonomie (envoyer, accepter un rendez-vous) ou en règles écrites, gardées en consignes : « jamais seul » veut dire
//    avec son accord, jamais un refus (le clone les lit ; l'autonomie, prudente, fait proposer) ;
//  - les outils : gardés comme souhaités (le clone les connaît ; seul leur nombre est compté, jamais leurs noms) ;
//  - les missions : une par corvée, proposées, acceptées à « Entrer » ; « avec votre accord » pour ce que son autonomie ne
//    laisse jamais faire seul (envoyer, et engager toujours), d'après son réglage réel.
// Rien d'autre (Q10) : aucune compétence inventée, aucune fréquence. Chaque étape s'écrit d'un bloc avec sa marque « fait » :
// une étape qui échoue (ou une instance relancée au milieu) n'a rien écrit, et « Réessayer » reprend depuis elle, avec les
// réponses gardées chiffrées jusqu'à la fin de la construction.
//
// L'onboarding K (contrat O3 du 20.12.2026) envoie une autre forme, marquée `parcours: "k"` : le métier (écran 3), les outils
// (4), le clone (5, une mascotte peut y recevoir un nom), les limites (6) ; ni corvées ni façon d'écrire. Les trois protections
// y sont toujours remises, les questions passées sont 3, 4 ou 6, et la construction ne propose aucune mission. Sans
// `parcours`, l'ancienne forme reste lue comme avant ; une construction commencée avec elle finit avec elle.
//
// « Continuer » au Portrait (écran 7, lot O5b) : la forme K porte aussi les choix du client (`portrait`), relus contre le
// Portrait gardé par l'instance (portrait/calcul.ts, retenir). La construction K gagne l'étape `agents` (un agent par
// spécialiste coché, par la relecture de agents.creer), puis ses missions : la tâche de chaque spécialiste proposé, confiée à
// son agent, les tâches cochées et « Autre chose » ; le livrable gardé devient un document du clone. La proposition s'efface
// à la fin de la construction.

import { DOMAINES, type Autonomie, type Domaine, type Genre } from "./autonomie";
import type { Magasin } from "./magasin";
import { marquerRepondue } from "./apprentissage";
import { consigneScellee, poserConsigne } from "./regles";
import { contientSecret } from "./secrets";
import { contientA, contientAMetier } from "../../passerelle/src/classes";
import { definition, specialiste } from "../../commun/specialistes";
import * as agents from "./agents";
import * as documents from "./documents";
import { type ChoixPortrait, nomFrancais, type Retenu } from "./portrait/calcul";
import { PRUDENT } from "./portrait/relecture";
import { tropLongAComposer } from "./texte-borne";

export const MASCOTTES = ["Nilo", "Mimo", "Lumo", "Brio", "Kumo", "Tilo", "Ouma", "Zephi"] as const;
export type Mascotte = (typeof MASCOTTES)[number];
/** Le clone d'avant l'onboarding (et d'un compte de l'ancien accueil) : la mascotte par défaut de la toile. */
export const PROFIL_DEFAUT = { nom: "Zephi", mascotte: "Zephi" as Mascotte | null, avatar: false };
export type Profil = typeof PROFIL_DEFAUT;

/** Les corvées de la question 3, avec les mots de la toile, et ce qu'elles font faire au clone (domaine, genre d'action). */
export const CORVEES: Record<string, { texte: string; domaine: Domaine; genre: Genre }> = {
  repondre_mails: { texte: "Répondre aux mails", domaine: "mails", genre: "envoyer" },
  caler_rdv: { texte: "Caler les rendez-vous", domaine: "agenda", genre: "envoyer" },
  envoyer_devis: { texte: "Envoyer les devis", domaine: "mails", genre: "envoyer" },
  relancer_factures: { texte: "Relancer les factures", domaine: "mails", genre: "envoyer" },
  ranger_factures: { texte: "Ranger les factures", domaine: "administratif", genre: "agir" },
  formulaires: { texte: "Remplir des formulaires", domaine: "administratif", genre: "envoyer" },
  suivre_commande: { texte: "Suivre une commande", domaine: "administratif", genre: "lire" },
  resilier_abonnement: { texte: "Résilier un abonnement", domaine: "administratif", genre: "engager" },
  publier_reseaux: { texte: "Publier sur les réseaux", domaine: "administratif", genre: "envoyer" },
  comptes_rendus: { texte: "Rédiger des comptes rendus", domaine: "administratif", genre: "preparer" },
  preparer_reunions: { texte: "Préparer les réunions", domaine: "agenda", genre: "preparer" },
  chercher_info: { texte: "Chercher une information", domaine: "administratif", genre: "lire" },
};
/** Une corvée écrite par le titulaire : de l'administratif ; ce qu'elle fera faire n'est pas connu, l'écran ne promet rien de
 * plus que son autonomie (chaque action, le moment venu, passe par la décision du moteur). */
const CORVEE_AUTRE = { domaine: "administratif" as Domaine, genre: "agir" as Genre };

/** Les trois protections de l'onboarding K : toujours cochées, toujours remises par la porte. */
export const PROTECTIONS = ["envoyer_message", "payer", "supprimer"] as const;
/** Les écrans que l'onboarding K laisse passer : le métier, les outils, les limites (le clone, 5, ne se passe pas). */
const PASSEES_K = [3, 4, 6];

/** Les limites de la question 6. Envoyer et accepter un rendez-vous se règlent dans l'autonomie ; payer et supprimer (engager)
 * restent toujours à valider (le plancher de MEGGA) ; les autres deviennent des règles écrites. */
export const REGLES = ["envoyer_message", "payer", "supprimer", "accepter_rdv", "parler_tarifs", "repondre_week_end"] as const;
const REGLES_ECRITES: Record<string, string> = {
  parler_tarifs: "Ne jamais parler seul de mes tarifs",
  repondre_week_end: "Ne jamais répondre seul le week-end",
};
export const LONGUEURS = { courts: "Des messages courts", detailles: "Des messages détaillés" } as const;
export const ADRESSES = { tu: "Tutoyer les clients", vous: "Vouvoyer les clients", selon: "Tutoyer ou vouvoyer les clients selon la personne" } as const;

export const LIMITES = { nom: 40, travail: 2000, autre: 500, exemple: 4000, outils: 100 } as const;
/** Les spécialistes cochés au Portrait au plus (réponse 3 de Julien) : « Ajouter » ne remplit pas la limite des agents d'un coup. */
export const AGENTS_ONBOARDING = 20;
/** La clé d'un Portrait gardé (portrait/calcul.ts, cleDe). */
const CLE_PORTRAIT = /^p2_[0-9a-f]{64}$/;
export const ID_OUTIL = /^[a-z0-9_]{1,60}$/;
/** Le prénom d'un avatar, devenu le nom sous lequel le clone se présente : la règle du prénom du titulaire (index.ts). */
export const PRENOM = /^[\p{L}][\p{L}\p{M}' -]{0,39}$/u;
/** Un prénom tapé sur un téléphone : les lettres composées, l'apostrophe typographique (« N’Golo ») ramenée à la droite. */
export const prenomNormal = (t: string) => t.normalize("NFC").replace(/[’‘ʼ]/g, "'");

export type ReponsesAccueil = {
  /** "k" : l'onboarding K ; absent : l'ancienne forme (et toute construction commencée avant lui). */
  parcours?: "k";
  clone: { mascotte: Mascotte; nom?: string } | { avatar: true; nom: string };
  travail?: string;
  corvees: string[];
  corveeAutre?: string;
  outils: string[];
  ecriture?: { longueur: keyof typeof LONGUEURS; adresse: keyof typeof ADRESSES; exemple?: string };
  regles: string[];
  regleAutre?: string;
  passees: number[];
  /** Les choix du Portrait, tels que la console les envoie (forme K) : des identifiants et des rangs, jamais des textes. */
  portrait?: ChoixPortrait;
  /** Ces choix relus contre le Portrait gardé (instance.ts) : ce que la construction écrit. */
  retenu?: Retenu;
};
/** Un refus, avec le champ en cause : la console y ramène le titulaire. */
export type RefusChamp = { erreur: string; champ: string };

const longueur = (t: string) => [...t].length;
export const SECRET = "texte invalide : un secret n'est jamais retenu";

/** Les réponses relues sans confiance : seulement des valeurs permises, sinon le premier champ refusé. */
export function lireReponsesAccueil(c: Record<string, unknown>): ReponsesAccueil | RefusChamp {
  const refus = (champ: string, erreur = `${champ} invalide`): RefusChamp => ({ erreur, champ });
  /** Un texte facultatif : absent, ou une chaîne bornée, sans secret. */
  const texteLibre = (v: unknown, champ: string, max: number): string | undefined | RefusChamp => {
    if (v === undefined || v === null) return undefined;
    if (typeof v !== "string") return refus(champ);
    const t = v.trim();
    if (!t) return undefined;
    if (longueur(t) > max) return refus(champ, `${champ} trop long`);
    if (contientSecret(t)) return refus(champ, SECRET);
    return t;
  };
  const estRefus = (v: unknown): v is RefusChamp => !!v && typeof v === "object" && "champ" in v;
  const liste = (v: unknown, champ: string, permis: (x: string) => boolean, max: number): string[] | RefusChamp => {
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v) || v.length > max || !v.every((x) => typeof x === "string" && permis(x)) || new Set(v).size !== v.length) return refus(champ);
    return v as string[];
  };

  // La forme : "k" (l'onboarding K), ou absente (l'ancienne).
  if (c.parcours !== undefined && c.parcours !== null && c.parcours !== "k") return refus("parcours");
  const k = c.parcours === "k";

  // Le clone : une des mascottes (en K, avec un nom si le titulaire lui en donne un), ou un avatar et son prénom.
  const cl = c.clone as Record<string, unknown> | undefined;
  /** Le nom du clone : des lettres, des espaces, l'apostrophe et le trait d'union, comme le prénom du titulaire, rien qui
   * forge une ligne dans les consignes du clone (retours à la ligne, caractères invisibles). */
  const nomClone = (v: unknown): string | undefined | RefusChamp => {
    const lu = typeof v === "string" ? v.trim() : v;
    // Borné avant le nettoyage.
    if (typeof lu === "string" && tropLongAComposer(lu, LIMITES.nom)) return refus("clone", "clone trop long");
    const nom = texteLibre(typeof lu === "string" ? prenomNormal(lu) : lu, "clone", LIMITES.nom);
    if (estRefus(nom) || nom === undefined) return nom;
    return PRENOM.test(nom) ? nom : refus("clone");
  };
  let clone: ReponsesAccueil["clone"];
  if (cl && typeof cl === "object" && (MASCOTTES as readonly unknown[]).includes(cl.mascotte)) {
    const nom = k ? nomClone(cl.nom) : undefined;
    if (estRefus(nom)) return nom;
    clone = { mascotte: cl.mascotte as Mascotte, ...(nom ? { nom } : {}) };
  } else if (cl && typeof cl === "object" && cl.avatar === true) {
    const nom = nomClone(cl.nom);
    if (estRefus(nom)) return nom;
    if (!nom) return refus("clone");
    clone = { avatar: true, nom };
  } else return refus("clone");

  const travail = texteLibre(c.travail, "travail", LIMITES.travail);
  if (estRefus(travail)) return travail;
  // En K, ni corvées ni façon d'écrire : ce qui en arrive est ignoré.
  const corvees = k ? [] : liste(c.corvees, "corvees", (x) => Object.hasOwn(CORVEES, x), Object.keys(CORVEES).length);
  if (estRefus(corvees)) return corvees;
  const corveeAutre = k ? undefined : texteLibre(c.corveeAutre, "corveeAutre", LIMITES.autre);
  if (estRefus(corveeAutre)) return corveeAutre;
  const outils = liste(c.outils, "outils", (x) => ID_OUTIL.test(x), LIMITES.outils);
  if (estRefus(outils)) return outils;

  let ecriture: ReponsesAccueil["ecriture"];
  if (!k && c.ecriture !== undefined && c.ecriture !== null) {
    const e = c.ecriture as Record<string, unknown>;
    // La question 5 : son premier champ est la longueur (la console y ramène).
    if (typeof e !== "object" || Array.isArray(e)) return refus("longueur");
    if (typeof e.longueur !== "string" || !Object.hasOwn(LONGUEURS, e.longueur)) return refus("longueur");
    if (typeof e.adresse !== "string" || !Object.hasOwn(ADRESSES, e.adresse)) return refus("adresse");
    const exemple = texteLibre(e.exemple, "exemple", LIMITES.exemple);
    if (estRefus(exemple)) return exemple;
    ecriture = { longueur: e.longueur as keyof typeof LONGUEURS, adresse: e.adresse as keyof typeof ADRESSES, ...(exemple ? { exemple } : {}) };
  }

  const donnees = liste(c.regles, "regles", (x) => (REGLES as readonly string[]).includes(x), REGLES.length);
  if (estRefus(donnees)) return donnees;
  // En K, les trois protections sont toujours là, quoi que la console envoie.
  const regles = k ? REGLES.filter((x) => donnees.includes(x) || (PROTECTIONS as readonly string[]).includes(x)) : donnees;
  const regleAutre = texteLibre(c.regleAutre, "regleAutre", LIMITES.autre);
  if (estRefus(regleAutre)) return regleAutre;
  const p = c.passees ?? [];
  const passable = (n: unknown) => Number.isInteger(n) && (k ? PASSEES_K.includes(n as number) : (n as number) >= 2 && (n as number) <= 6);
  if (!Array.isArray(p) || !p.every(passable) || new Set(p).size !== p.length) return refus("passees");

  // Les choix du Portrait (forme K seulement) : la clé, des spécialistes du catalogue, des rangs, « Autre chose », le livrable.
  let portrait: ChoixPortrait | undefined;
  if (k && c.portrait !== undefined && c.portrait !== null) {
    const x = c.portrait as Record<string, unknown>;
    if (typeof x !== "object" || Array.isArray(x) || typeof x.cle !== "string" || !CLE_PORTRAIT.test(x.cle)) return refus("portrait");
    const d = definition();
    const sp = liste(x.specialistes, "portrait", (id) => !!specialiste(d, id), AGENTS_ONBOARDING);
    if (estRefus(sp)) return sp;
    const t = x.taches ?? [];
    if (!Array.isArray(t) || t.length > 10 || !t.every((n) => Number.isInteger(n) && (n as number) >= 0 && (n as number) < 10) || new Set(t).size !== t.length) return refus("portrait");
    const autre = texteLibre(x.autre, "portrait", LIMITES.autre);
    if (estRefus(autre)) return autre;
    if (x.livrable !== undefined && typeof x.livrable !== "boolean") return refus("portrait");
    portrait = { cle: x.cle, specialistes: sp, taches: t as number[], ...(autre ? { autre } : {}), livrable: x.livrable === true };
  }

  return {
    ...(k ? { parcours: "k" as const } : {}),
    clone,
    ...(travail ? { travail } : {}),
    corvees,
    ...(corveeAutre ? { corveeAutre } : {}),
    outils,
    ...(ecriture ? { ecriture } : {}),
    regles,
    ...(regleAutre ? { regleAutre } : {}),
    passees: p as number[],
    ...(portrait ? { portrait } : {}),
  };
}

// ---------- Le clone choisi ----------

/** Le clone choisi, gardé chiffré ; le nom du clone devient aussi celui sous lequel il se présente. */
export async function poserProfil(m: Magasin, clone: ReponsesAccueil["clone"]): Promise<void> {
  m.poser("profil", await m.c(JSON.stringify(clone), "reglages:profil"));
  // Une mascotte choisie : une image importée avant, puis abandonnée, ne reste pas.
  if ("mascotte" in clone) m.sql("DELETE FROM avatar");
  const nom = "mascotte" in clone ? (clone.nom ?? clone.mascotte) : clone.nom;
  try {
    m.poserConfig({ ...m.config(), nom_agent: nom });
  } catch {
    // Un nom que la configuration refuse : le clone garde son nom d'avant, l'écran montre celui choisi.
  }
}

export async function lireProfil(m: Magasin): Promise<Profil> {
  const p = m.reglage("profil");
  if (!p) return PROFIL_DEFAUT;
  const c = JSON.parse(await m.d(p, "reglages:profil")) as ReponsesAccueil["clone"];
  return "mascotte" in c ? { nom: c.nom ?? c.mascotte, mascotte: c.mascotte, avatar: false } : { nom: c.nom, mascotte: null, avatar: true };
}

// ---------- La construction ----------

export const CLES = ["reponses", "outils", "missions"] as const;
/** La construction K : les agents des spécialistes cochés au Portrait avant les missions (une mission peut leur être confiée). */
export const CLES_K = ["reponses", "outils", "agents", "missions"] as const;
export type EtatEtape = "attente" | "en_cours" | "fait" | "echec";
export type EtapeConstruction = { cle: (typeof CLES_K)[number]; etat: EtatEtape; nombre?: number; sur?: number };
/**
 * L'état gardé (sans aucun contenu du titulaire) : les étapes, la fin, les missions qu'elle a écrites, et les agents (un par
 * spécialiste retenu, dans son ordre ; 0 pour un agent que la limite n'a pas laissé créer).
 */
export type Construction = { etapes: EtapeConstruction[]; finie: boolean; missions: number[]; agents?: number[] };

export function lireConstruction(m: Magasin): Construction | null {
  const c = m.reglage("construction");
  return c ? (JSON.parse(c) as Construction) : null;
}
const garder = (m: Magasin, c: Construction) => m.poser("construction", JSON.stringify(c));

/** Une construction neuve : les réponses gardées chiffrées le temps de la construire, les étapes en attente. */
export async function commencer(m: Magasin, r: ReponsesAccueil): Promise<Construction> {
  m.poser("construction_reponses", await m.c(JSON.stringify(r), "reglages:construction"));
  const c: Construction = { etapes: (r.parcours === "k" ? CLES_K : CLES).map((cle) => ({ cle, etat: "attente" as const })), finie: false, missions: [] };
  garder(m, c);
  return c;
}

/**
 * Construire depuis la première étape pas encore faite (la première fois, après un échec, ou après une instance relancée au
 * milieu). Chaque étape est préparée (tout chiffré), puis écrite d'un bloc avec sa marque « fait » (et, pour la dernière,
 * la fin et l'oubli des réponses gardées) : rien n'est jamais écrit deux fois, et l'état gardé ne dit « fait » que de ce
 * qui l'est. Une étape qui échoue s'arrête là, en échec.
 */
export async function construire(m: Magasin): Promise<Construction> {
  const lue = lireConstruction(m);
  if (!lue || lue.finie) return lue ?? { etapes: [], finie: false, missions: [] };
  let c: Construction = lue;
  const suivante = (x: Construction) => x.etapes.findIndex((e) => e.etat !== "fait");
  try {
    const brut = m.reglage("construction_reponses");
    const r = brut ? ((await m.d(brut, "reglages:construction").then((t) => JSON.parse(t) as ReponsesAccueil).catch(() => null)) ?? null) : null;
    if (!r) throw new ReponsesPerdues();
    for (let i = suivante(c); i >= 0; i = suivante(c)) {
      const cle = c.etapes[i].cle;
      const enCours: Construction = structuredClone(c);
      enCours.etapes[i].etat = "en_cours";
      garder(m, enCours);
      const pret =
        cle === "reponses" ? await preparerReponses(m, r) : cle === "outils" ? await preparerOutils(m, r) : cle === "agents" ? await preparerAgents(m, r) : await preparerMissions(m, r, c);
      // L'état d'après, sur une copie : il ne devient celui de la construction qu'une fois le bloc écrit.
      const apres: Construction = structuredClone(c);
      let ensuite: (() => Promise<void>) | undefined;
      m.ctx.storage.transactionSync(() => {
        const fin = pret();
        Object.assign(apres.etapes[i], fin.etape, { etat: "fait" });
        if (fin.missions) apres.missions = fin.missions;
        if (fin.agents) apres.agents = fin.agents;
        ensuite = fin.ensuite;
        if (suivante(apres) < 0) {
          apres.finie = true;
          // Les réponses gardées, et la proposition du Portrait : seuls les agents et les missions choisis restent.
          m.sql("DELETE FROM reglages WHERE cle IN ('construction_reponses', 'portrait_c')");
          m.sql("DELETE FROM echeances WHERE genre = 'portrait'");
        }
        garder(m, apres);
      });
      c = apres;
      // Ce qui suit une étape écrite sans en faire partie (les vecteurs du livrable gardé) : une panne n'y défait rien.
      if (ensuite) await ensuite().catch(() => undefined);
    }
  } catch (x) {
    console.log(JSON.stringify({ construction: "echec", etape: c.etapes[suivante(c)]?.cle, genre: x instanceof Error ? x.constructor.name : "inconnue" }));
    // Des réponses perdues ou illisibles, et rien d'écrit : la construction s'efface, la console renvoie les réponses que le
    // navigateur garde encore (jamais un titulaire enfermé devant l'écran 7).
    if (x instanceof ReponsesPerdues && !c.etapes.some((e) => e.etat === "fait")) {
      m.sql("DELETE FROM reglages WHERE cle IN ('construction', 'construction_reponses')");
      return { etapes: [], finie: false, missions: [] };
    }
    const echec: Construction = structuredClone(c);
    const i = suivante(echec);
    if (i >= 0) echec.etapes[i].etat = "echec";
    garder(m, echec);
    return echec;
  }
  return c;
}

/** Les réponses gardées le temps de la construction, perdues ou illisibles. */
class ReponsesPerdues extends Error {}

/** Une étape prête : ses écritures, synchrones, faites d'un seul bloc ; et ce qui la suit, hors du bloc. */
type Prete = () => { etape: Partial<EtapeConstruction>; missions?: number[]; agents?: number[]; ensuite?: () => Promise<void> };

/** Les réponses : le travail, la façon d'écrire et l'exemple, les limites. */
async function preparerReponses(m: Magasin, r: ReponsesAccueil): Promise<Prete> {
  const maintenant = Date.now();
  // Le métier dit n'est pas sensible pour ses noms de métier (« Je suis médecin ») : seulement pour une donnée de classe A
  // au-delà (« infirmière, en arrêt pour un cancer »), jugée comme la passerelle juge la ligne « - métier: » des consignes.
  const fait = r.travail ? { attribut: await m.c("métier", "faits:attribut"), valeur: await m.c(r.travail, "faits:valeur"), sensible: contientAMetier(r.travail) ? 1 : 0 } : null;
  // Un exemple qui touche un sujet sensible (classe A) n'est pas gardé, comme à l'extraction et au jeu : il ferait passer tout le
  // clone sur les modèles maison.
  const exemple = r.ecriture?.exemple && !contientA(r.ecriture.exemple) ? await m.c(r.ecriture.exemple, "exemples:texte") : null;
  // La façon d'écrire : des préférences dites par le titulaire (dure 0), qui entrent dans son style.
  const preferences = r.ecriture ? [await m.c(LONGUEURS[r.ecriture.longueur], "regles:texte"), await m.c(ADRESSES[r.ecriture.adresse], "regles:texte")] : [];
  // Les limites sans réglage d'autonomie, et la règle écrite : des règles du titulaire, nées consignes (« jamais seul »).
  const ecrites = [...r.regles.flatMap((x) => (REGLES_ECRITES[x] ? [REGLES_ECRITES[x]] : [])), ...(r.regleAutre ? [r.regleAutre] : [])];
  const dures = await Promise.all(ecrites.map((t) => m.c(t, "regles:texte")));
  const consigne = dures.length ? await consigneScellee(m) : "";
  return () => {
    if (fait) {
      m.sql("INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, sensible, cree_le) VALUES (?, ?, 'accueil', 1, 1, ?, ?)", fait.attribut, fait.valeur, fait.sensible, maintenant);
      // La séance ne redemande pas le métier tout de suite (question c1) : il se redemande à son rappel, et s'y remplace.
      marquerRepondue(m, "c1", m.dernier());
    }
    if (exemple) m.sql("INSERT INTO exemples (contexte, texte_c, source, cree_le, qualite) VALUES ('mail', ?, 'accueil', ?, 1)", exemple, maintenant);
    // Les préférences d'écriture des mails, là où l'apprentissage les compare (une préférence apprise contraire s'y voit).
    for (const p of preferences) m.sql("INSERT INTO regles (texte_c, domaine, dure, cree_le) VALUES (?, 'mails', 0, ?)", p, maintenant);
    for (const d of dures) {
      m.sql("INSERT INTO regles (texte_c, domaine, dure, cree_le) VALUES (?, NULL, 1, ?)", d, maintenant);
      poserConsigne(m, m.dernier(), consigne);
    }
    // Les limites réglées dans l'autonomie : seulement plus prudentes, jamais moins (le départ est déjà prudent).
    const c = m.config();
    const a: Autonomie = structuredClone(c.clone.autonomie);
    const prudent = (d: Domaine, g: Genre) => {
      if (a[d][g] === "agir") a[d][g] = "proposer";
    };
    if (r.regles.includes("envoyer_message")) for (const d of DOMAINES) prudent(d, "envoyer");
    if (r.regles.includes("accepter_rdv")) for (const g of ["envoyer", "engager"] as Genre[]) prudent("agenda", g);
    m.poserConfig({ ...c, clone: { ...c.clone, autonomie: a } });
    // L'onboarding K pose trois questions passables (3, 4, 6) ; l'ancien en posait six.
    const sur = r.parcours === "k" ? 3 : 6;
    return { etape: { nombre: sur - r.passees.length, sur } };
  };
}

/** Les outils souhaités : gardés chiffrés pour le clone ; seul leur nombre est compté pour MEGGA, jamais leurs noms. */
async function preparerOutils(m: Magasin, r: ReponsesAccueil): Promise<Prete> {
  const outils = await m.c(JSON.stringify(r.outils), "reglages:outils");
  return () => {
    m.poser("outils_souhaites", outils);
    if (r.outils.length) {
      m.compter("outils_souhaites", r.outils.length);
      // La séance ne redemande pas les outils tout de suite (question c6).
      marquerRepondue(m, "c6");
    }
    return { etape: { nombre: r.outils.length } };
  };
}

/**
 * Avec l'accord du titulaire, ou seul ? Ce que son autonomie laisse faire seul (« agir ») se fait seul, une fois la première
 * proposée ; engager attend toujours son accord (le plancher de MEGGA), comme ce que son autonomie fait proposer.
 */
function niveauMission(m: Magasin, domaine: Domaine, genre: Genre): "agir" | "proposer" {
  return genre !== "engager" && m.config().clone.autonomie[domaine][genre] === "agir" ? "agir" : "proposer";
}

/**
 * Le nom du document que devient le livrable gardé (réponse 12 de Julien). [à fournir] par Julien : le nom montré au titulaire.
 * En attendant, un nom de fichier valide et neutre.
 */
export const NOM_LIVRABLE = "portrait.txt";

/**
 * Les prénoms de repli des trois spécialistes dont le nom français ne passe pas la règle du prénom (parenthèses, chiffres).
 * [à fournir] par Julien, qui les renomme (réponse 3) ; en attendant, un mot du nom qui passe la règle et se lit seul.
 */
export const PRENOMS_DE_REPLI: Readonly<Record<string, string>> = {
  "marketing-twitter-engager": "X", // « X (Twitter) »
  "gis-3d-scene-developer": "Scènes", // « Scènes 3D »
  "macos-spatial-metal-engineer": "Mac", // « 3D sur Mac »
};

/**
 * Le prénom d'un agent créé au Portrait : le nom français du spécialiste (réponse 3 de Julien), ou son prénom de repli. Un
 * nom qui ne passerait pas la règle sans repli prévu (un catalogue changé) garde ses mots permis : la construction n'échoue
 * jamais sur un prénom.
 */
export function prenomAgent(id: string): string {
  const nom = nomFrancais(id) ?? "";
  if (PRENOM.test(nom)) return nom;
  if (Object.hasOwn(PRENOMS_DE_REPLI, id)) return PRENOMS_DE_REPLI[id];
  const mots = nom.split(/\s+/).filter((x) => PRENOM.test(x)).join(" ");
  if (PRENOM.test(mots)) return mots;
  return nom.replace(/[^\p{L}\p{M}' -]/gu, "").replace(/\s+/g, " ").trim().replace(/^[^\p{L}]+/u, "") || id.replace(/[^a-z]/g, " ").trim();
}

/**
 * Les agents des spécialistes cochés au Portrait (forme K), par la relecture de agents.creer, écrits d'un bloc. Hors K, ou
 * sans Portrait retenu, l'étape se fait vide. La limite des agents tient pour tout le bloc : un agent au-delà n'est pas créé
 * (0 dans la liste), et la construction ne s'arrête pas pour lui.
 */
async function preparerAgents(m: Magasin, r: ReponsesAccueil): Promise<Prete> {
  const retenus = r.retenu?.agents ?? [];
  const prets: ({ ecrire: () => number } | null)[] = [];
  let place = agents.AGENTS_MAX - m.compte("SELECT COUNT(*) AS n FROM agents");
  for (const a of retenus) {
    if (place <= 0) {
      prets.push(null);
      continue;
    }
    const p = await agents.preparer(m, { prenom: prenomAgent(a.specialiste), specialite: { catalogue: a.specialiste } });
    if ("ecrire" in p) {
      prets.push(p);
      place -= 1;
    } else {
      console.log(JSON.stringify({ construction: "agent-refuse", champ: p.champ }));
      prets.push(null);
    }
  }
  return () => {
    const ids = prets.map((p) => (p ? p.ecrire() : 0));
    return { etape: { nombre: ids.filter(Boolean).length, sur: retenus.length }, agents: ids };
  };
}

/**
 * Les missions, proposées, avec le niveau qu'elles auront (avec votre accord, ou seul). Hors K : une par corvée. En K : la
 * tâche de chaque spécialiste retenu, confiée à son agent ; les tâches cochées et « Autre chose », au clone ; le livrable
 * gardé devient un document du clone (réponse 12 de Julien).
 */
async function preparerMissions(m: Magasin, r: ReponsesAccueil, c: Construction): Promise<Prete> {
  const maintenant = Date.now();
  type Ligne = { texte: string; domaine: Domaine; genre: Genre; agent?: number };
  let liste: Ligne[];
  let doc: documents.DocumentPret | undefined;
  if (r.parcours === "k") {
    const retenu = r.retenu;
    const ids = c.agents ?? [];
    liste = [
      // Une tâche de spécialiste n'a ni domaine ni genre du modèle : la prudence (relecture.ts, PRUDENT).
      ...(retenu?.agents ?? []).flatMap((a, i) => (a.tache && ids[i] ? [{ texte: a.tache, ...PRUDENT, agent: ids[i] }] : [])),
      ...(retenu?.missions ?? []).map((t) => ({ texte: t.texte, domaine: t.domaine, genre: t.genre })),
      ...(r.portrait?.autre ? [{ texte: r.portrait.autre, ...CORVEE_AUTRE }] : []),
    ];
    if (retenu?.livrable) {
      const octets = new TextEncoder().encode(retenu.livrable.texte);
      doc = await documents.preparer(m, 1, documents.prochainDocument(m), { nom: NOM_LIVRABLE, type: "text/plain", octets, decoupe: documents.decouper(retenu.livrable.texte) });
    }
  } else {
    liste = [
      ...r.corvees.map((x) => ({ texte: CORVEES[x].texte, domaine: CORVEES[x].domaine, genre: CORVEES[x].genre })),
      ...(r.corveeAutre ? [{ texte: r.corveeAutre, ...CORVEE_AUTRE }] : []),
    ];
  }
  const chiffrees = await Promise.all(liste.map(async (x) => ({ ...x, description: await m.c(x.texte, "missions:description"), corvee: await m.c(x.texte, "missions:corvee") })));
  return () => {
    const ids: number[] = [];
    for (const x of chiffrees) {
      m.sql(
        "INSERT INTO missions (description_c, corvee_c, domaine, etat, autonomie, agent, cree_le) VALUES (?, ?, ?, 'proposee', ?, ?, ?)",
        x.description,
        x.corvee,
        x.domaine,
        niveauMission(m, x.domaine, x.genre),
        x.agent ?? null,
        maintenant,
      );
      ids.push(m.dernier());
    }
    if (doc) documents.ecrire(m, [doc], maintenant);
    const pret = doc;
    return { etape: { nombre: ids.length }, missions: ids, ...(pret ? { ensuite: () => documents.planifierVecteurs(m, [pret], maintenant) } : {}) };
  };
}

/**
 * Une construction pas finie sans construction active (une instance relancée au milieu, ou arrêtée entre deux étapes) : sa
 * première étape pas faite se dit en échec, pour que « Réessayer » la reprenne.
 */
export function vue(c: Construction, active: boolean): { etapes: EtapeConstruction[]; finie: boolean } {
  if (active || c.finie) return { etapes: c.etapes, finie: c.finie };
  const i = c.etapes.findIndex((e) => e.etat !== "fait");
  return { etapes: c.etapes.map((e, j) => (j === i ? { ...e, etat: "echec" } : e)), finie: false };
}

/** Les missions de la construction encore là (le titulaire peut en retirer), telles qu'il les verra à l'écran 8. */
export async function missionsPretes(m: Magasin, c: Construction | null): Promise<{ id: number; description: string; avecAccord: boolean }[]> {
  if (!c?.missions.length) return [];
  const lignes = m.sql<{ id: number; description_c: string; autonomie: string | null }>(
    `SELECT id, description_c, autonomie FROM missions WHERE id IN (${c.missions.map(() => "?").join(", ")}) AND etat != 'refusee' ORDER BY id`,
    ...c.missions,
  );
  const missions = [];
  for (const x of lignes) missions.push({ id: x.id, description: await m.d(x.description_c, "missions:description"), avecAccord: (x.autonomie ?? "proposer") !== "agir" });
  return missions;
}

// ---------- L'avatar ----------

export const TYPES_AVATAR = ["image/webp", "image/png", "image/jpeg"] as const;
/** 400 Ko au plus (la console envoie 300 Ko au plus, déjà réduits). */
export const AVATAR_MAX = 400_000;

/** Les octets annoncent-ils bien leur type ? (PNG, JPEG, WebP : leur signature, jamais l'extension ou le type annoncé seul.) */
export function signatureValide(octets: Uint8Array, type: string): boolean {
  const debut = (...b: number[]) => b.every((x, i) => octets[i] === x);
  if (type === "image/png") return debut(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  if (type === "image/jpeg") return debut(0xff, 0xd8, 0xff);
  if (type === "image/webp") return debut(0x52, 0x49, 0x46, 0x46) && octets[8] === 0x57 && octets[9] === 0x45 && octets[10] === 0x42 && octets[11] === 0x50;
  return false;
}

export function decoderBase64(b: string): Uint8Array | null {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b)) return null;
  try {
    return Uint8Array.from(atob(b), (x) => x.charCodeAt(0));
  } catch {
    return null;
  }
}
