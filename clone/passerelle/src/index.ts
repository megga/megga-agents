// La passerelle des modèles (docs/clone-agent/12-confidentialite.md et 13-architecture-mondiale.md).
//
// Un Worker à part, sans adresse publique : on ne l'atteint que par une liaison de service, depuis l'instance du
// titulaire. Il est le seul à détenir les clés des fournisseurs de modèles : une instance compromise n'a rien pour
// appeler un modèle en direct. Il classe chaque requête, choisit la route, pseudonymise avant toute sortie
// extérieure, contrôle ce qui sort, et ré-identifie au retour. En cas de doute, la requête reste sur les modèles
// maison : il échoue fermé.

import type Anthropic from "@anthropic-ai/sdk";
import { WorkerEntrypoint } from "cloudflare:workers";
import type { Bloc, CaissesDuJour, Classe, Connu, Message, Montee, Palier, ReponseModele, RequeteModele, Route } from "../../commun/modele";
import { classer, contientA } from "./classes";
import { reponseNeutre, taire } from "./identite";
import { cout, coutMaximal, type EnvTresorerie, lirePrix, partRecette, plancher, reglerSur, type Reservation, reserverSur, tresorerie } from "./tresorerie";

export { Tresorerie } from "./tresorerie";
import { appelerExterieur, type EnvExterieur, SEUIL_LONG, type Sortie } from "./exterieur";
import { detecter, MORCEAU } from "./detecteur";
import { appelerMaison, type EnvMaison, vecteursMaison } from "./maison";
import { fuite, nouvelleTable, pseudonymiser, reidentifier, type Table, transformer } from "./pseudonymes";

type Env = EnvExterieur &
  EnvMaison &
  EnvTresorerie & {
    /** « 0 » coupe le détecteur d'entités maison (les règles du sas restent) ; tout autre valeur le garde. */
    DETECTEUR?: string;
    PRIX_MAISON_VECTEURS?: string;
  };

/** Le fil d'une tâche : opaque pour l'instance, qui le garde chiffré. */
interface Fil {
  v: 1;
  route: Route | null;
  classe: Classe;
  table: Table;
  /** Les messages en clair, au format neutre : pour les modèles maison et pour changer de route. */
  neutre: Message[];
  /** Les messages pseudonymisés au format d'Anthropic, ajoutés sans jamais être modifiés. */
  natif: Anthropic.Beta.Messages.BetaMessageParam[];
  /** Ce que le détecteur d'entités a trouvé dans la tâche (lot C3.3), masqué à chaque tour, et les textes déjà lus. */
  detectes?: Connu[];
  lus?: string[];
  /** Le palier extérieur atteint par la tâche (lot C4.4) : elle n'en redescend jamais. */
  palier?: Palier;
}

/** L'empreinte courte d'un texte déjà passé au détecteur : il n'y repasse pas à chaque tour. */
async function empreinte(t: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
  return btoa(String.fromCharCode(...h.slice(0, 12)));
}

const RANG: Record<Classe, number> = { C: 0, B: 1, A: 2 };
const RANG_PALIER: Record<Palier, number> = { leger: 0, standard: 1, difficile: 2 };
const plusHaut = (a: Palier, b: Palier): Palier => (RANG_PALIER[a] >= RANG_PALIER[b] ? a : b);
const textes = (m: Message[]) => m.flatMap((x) => x.blocs.map((b) => (b.type === "texte" ? b.texte : b.type === "resultat" ? b.contenu : JSON.stringify(b.entree))));

export class Passerelle extends WorkerEntrypoint<Env> {
  async generer(req: RequeteModele): Promise<ReponseModele> {
    const fil: Fil = req.fil ? (JSON.parse(req.fil) as Fil) : { v: 1, route: null, classe: "C", table: nouvelleTable(), neutre: [], natif: [] };
    fil.neutre.push(...req.nouveaux);

    // 1. La classe : celle des nouveaux messages, jamais plus basse que celle déjà vue dans la tâche.
    const c = classer([req.systeme, req.variable ?? "", ...textes(req.nouveaux)], true, req.sensibles);
    if (RANG[c.classe] > RANG[fil.classe]) fil.classe = c.classe;

    // 2. La route. Une tâche passée par les modèles maison y reste : son fil contient des données en clair.
    let motif: string | undefined;
    if (fil.route === "maison") motif = "tache-maison";
    else if (req.gamme === "simple") motif = "travail-simple";
    else if (req.niveau === "strict") motif = "niveau-strict";
    else if (fil.classe === "A") motif = `classe-A:${c.raisons.join(",") || "deja-vue"}`;

    let masques = 0;
    let route: Route = motif ? "maison" : "exterieur";
    let systemeSortant = "";
    let variableSortant = "";
    let ajouts: Anthropic.Beta.Messages.BetaMessageParam[] = [];
    // Ce que coûte le détecteur d'entités, ajouté au coût de l'appel.
    let coutDetection = 0;
    const PRIX_DETECTION = lirePrix(this.env.PRIX_MAISON_PETIT);

    if (route === "exterieur" && this.env.DETECTEUR !== "0") {
      // 2 bis. Le détecteur d'entités maison, sur tous les textes que la tâche ne lui a pas encore montrés : les consignes
      // (un style ou un fait peut porter un prénom en minuscules), le dossier du tour et les messages. Chaque texte est lu en
      // entier, par morceaux. Trop long, indisponible ou au plafond : la tâche reste sur les modèles maison (le sas échoue
      // fermé).
      fil.detectes ??= [];
      fil.lus ??= [];
      const aLire: string[] = [];
      for (const t of [req.systeme, req.variable ?? "", ...textes(req.nouveaux)]) {
        if (!t.trim()) continue;
        const e = await empreinte(t);
        if (!fil.lus.includes(e)) {
          aLire.push(t);
          fil.lus.push(e);
        }
      }
      if (aLire.length) {
        const texte = aLire.join("\n\n");
        const resa = await reserverSur(this.env, "maison", coutMaximal(PRIX_DETECTION, texte.length, 8_000 * Math.ceil(texte.length / MORCEAU)), req.gratuit === true);
        if (!resa) {
          route = "maison";
          motif = "detecteur-plafond";
        } else {
          try {
            const d = await detecter(this.env, texte);
            coutDetection = cout(PRIX_DETECTION, d.usage);
            for (const x of d.connus) if (!fil.detectes.some((y) => y.valeur.toLowerCase() === x.valeur.toLowerCase())) fil.detectes.push(x);
          } catch {
            route = "maison";
            motif = "detecteur-indisponible";
          }
          await reglerSur(this.env, "maison", resa, coutDetection, req.gratuit === true);
        }
      }
    }
    // Les valeurs connues de l'instance, et celles que le détecteur a trouvées dans la tâche.
    const connus: Connu[] = [...req.connus, ...(fil.detectes ?? [])];

    if (route === "exterieur") {
      // 3. Le sas : le système et les nouveaux messages, pseudonymisés avec la table de la tâche.
      const p = (s: string) => {
        const r = pseudonymiser(s, fil.table, connus);
        masques += r.masques;
        return r.texte;
      };
      // Un résultat d'outil est souvent du JSON : on masque ses valeurs, pas son texte échappé (« \\nJulie »).
      const pJson = (s: string) => {
        try {
          return JSON.stringify(transformer(JSON.parse(s), p));
        } catch {
          return p(s);
        }
      };
      systemeSortant = p(req.systeme);
      variableSortant = req.variable ? p(req.variable) : "";
      ajouts = req.nouveaux.map((m) => ({
        role: "user" as const,
        content: m.blocs.map((b) =>
          b.type === "resultat"
            ? { type: "tool_result" as const, tool_use_id: b.id, content: pJson(b.contenu), is_error: b.erreur ?? false }
            : { type: "text" as const, text: b.type === "texte" ? p(b.texte) : p(JSON.stringify(b.entree)) },
        ),
      }));
      // 4. Le contrôle de sortie : plus aucune valeur connue en clair, plus aucune donnée de classe A.
      const sortant = JSON.stringify({ s: systemeSortant, v: variableSortant, m: ajouts });
      const fuiteTrouvee = fuite(sortant, fil.table, connus);
      if (fuiteTrouvee || contientA(sortant)) {
        route = "maison";
        motif = `fuite-evitee:${fuiteTrouvee ?? "classe-A"}`;
      }
    }

    // 4 bis. Le palier extérieur (lot C4.4) : le modèle léger d'abord ; le standard pour un texte dans le style du titulaire,
    // ou pour une tâche déjà montée ; le difficile seulement sur demande de l'instance. Tous reçoivent le même texte
    // pseudonymisé : monter change de modèle, jamais de route.
    const depart: Montee | undefined = req.gamme === "difficile" ? undefined : req.reflechie ? "difficile" : req.style ? "style" : undefined;
    const demande: Palier = req.gamme === "difficile" ? "difficile" : depart ? "standard" : "leger";
    // Une tâche difficile que l'offre n'ouvre plus ne reste pas au palier difficile.
    let palier: Palier = req.reflechie ? "standard" : plusHaut(fil.palier ?? "leger", demande);
    // Une tâche qui part d'emblée au standard compte comme une montée, au premier tour qui l'y mène.
    let montee: Montee | undefined = depart && RANG_PALIER[fil.palier ?? "leger"] < RANG_PALIER.standard ? depart : undefined;
    const prixDe = (p: Palier, long: boolean) =>
      lirePrix(p === "difficile" ? this.env.PRIX_DIFFICILE : p === "standard" ? this.env.PRIX_STANDARD : long ? this.env.PRIX_LEGER_LONG : this.env.PRIX_LEGER);

    // 4 ter. La trésorerie : l'appel réserve son coût le plus haut. Claude au plafond, la tâche passe aux modèles
    // maison ; les modèles maison au plafond, rien ne part.
    const PRIX_MAISON = lirePrix(req.gamme === "simple" ? this.env.PRIX_MAISON_PETIT : this.env.PRIX_MAISON_GRAND);
    let reserve: Reservation = null;
    const gratuit = req.gratuit === true;
    // Une réponse de 16 000 jetons au plus (un rare pause_turn de plus est réglé au coût réel). Le modèle léger, sur une
    // requête qui peut passer le seuil, est réservé au prix long.
    const caracteres = JSON.stringify([systemeSortant, variableSortant, fil.natif, ajouts, req.outils]).length;
    const maximum = (p: Palier) => coutMaximal(prixDe(p, Math.ceil(caracteres / 2) > SEUIL_LONG), caracteres, 16_000);
    if (route === "exterieur") {
      reserve = await reserverSur(this.env, "anthropic", maximum(palier), gratuit);
      if (!reserve) {
        route = "maison";
        motif = "plafond-fournisseur";
        masques = 0;
        montee = undefined;
      }
    }
    let maisonFermee = false;
    if (route === "maison") {
      reserve = await reserverSur(this.env, "maison", coutMaximal(PRIX_MAISON, JSON.stringify([req.systeme, req.variable ?? "", fil.neutre, req.outils]).length, 8_000), gratuit);
      maisonFermee = !reserve;
      masques = 0;
    }

    let blocs: Bloc[];
    let arret: ReponseModele["arret"];
    let usage: ReponseModele["usage"];
    const appels: { palier: Palier; cout: number }[] = [];
    const appelsUsage: Sortie["usage"][] = [];
    // Un appel interrompu (une réponse illisible, une panne) règle sa réservation avant de remonter : au coût de
    // l'appel s'il a eu lieu, à zéro sinon. `paye` : ce qui reste à régler sur la réservation en cours.
    let paye = 0;
    try {
      if (route === "exterieur") {
        fil.route = "exterieur";
        fil.natif.push(...ajouts);
        const appeler = async (p: Palier): Promise<Sortie> => {
          const s = await appelerExterieur(this.env, p, { stable: systemeSortant, variable: variableSortant }, fil.natif, req.outils);
          paye = cout(prixDe(p, s.long), s.usage);
          appels.push({ palier: p, cout: paye });
          appelsUsage.push(s.usage);
          return s;
        };
        let s = await appeler(palier);
        // La montée d'un palier : le modèle léger a échoué (erreur, refus, réponse vide ou coupée), ou il veut écrire au nom
        // du titulaire. Sa réponse est écartée (jamais ajoutée au fil) et le même tour rejoué au palier standard ; son coût
        // reste compté. Le standard au plafond : la réponse du léger est écartée quand même, et le tour finit en erreur
        // (jamais une écriture du léger au nom du titulaire).
        if (palier === "leger") {
          const ecritures = new Set(req.ecritures ?? []);
          const raison: Montee | null =
            s.arret === "erreur" || s.arret === "refus" || !s.blocs.length
              ? "echec"
              : s.blocs.some((b) => b.type === "outil" && ecritures.has(b.nom))
                ? "ecriture"
                : null;
          if (raison) {
            await reglerSur(this.env, "anthropic", reserve, paye, gratuit);
            reserve = null;
            paye = 0;
            const r = await reserverSur(this.env, "anthropic", maximum("standard"), gratuit);
            if (r) {
              reserve = r;
              palier = "standard";
              montee = raison;
              s = await appeler(palier);
            } else s = { ...s, contenu: [], blocs: [], arret: "erreur" };
          }
        }
        fil.palier = palier;
        if (s.contenu.length) fil.natif.push({ role: "assistant", content: s.contenu as Anthropic.Beta.Messages.BetaContentBlockParam[] });
        // 5. Le retour, ré-identifié.
        const f = (x: string) => reidentifier(x, fil.table);
        blocs = s.blocs.map((b) => transformer(b, f) as Bloc);
        arret = s.arret;
        // Les jetons de tous les appels du tour, montée comprise.
        usage = { entree: 0, sortie: 0, cache: 0, creation: 0 };
        for (const a of appelsUsage) {
          usage.entree += a.entree;
          usage.sortie += a.sortie;
          usage.cache += a.cache;
          usage.creation = (usage.creation ?? 0) + a.creation;
        }
      } else if (maisonFermee) {
        // Les modèles maison aussi au plafond : rien ne part.
        fil.route = "maison";
        motif = "plafond-maison";
        blocs = [];
        arret = "erreur";
        usage = { entree: 0, sortie: 0, cache: 0 };
      } else {
        fil.route = "maison";
        const s = await appelerMaison(this.env, req.gamme, req.variable ? `${req.systeme}\n\n${req.variable}` : req.systeme, fil.neutre, req.outils);
        paye = cout(PRIX_MAISON, s.usage);
        ({ blocs, arret, usage } = s);
      }
    } catch (e) {
      if (reserve || paye) await reglerSur(this.env, route === "exterieur" ? "anthropic" : "maison", reserve, paye, gratuit);
      throw e;
    }
    // 5 bis. Le coût réel de l'appel remplace sa réservation, chez son fournisseur (une montée a déjà réglé le léger).
    if (reserve || paye) await reglerSur(this.env, route === "exterieur" ? "anthropic" : "maison", reserve, paye, gratuit);
    const appel = route === "exterieur" ? appels.reduce((t, a) => t + a.cout, 0) : paye;
    // Le titulaire paie aussi le détecteur (déjà réglé chez les modèles maison).
    const depense = appel + coutDetection;
    // 6. L'identité : aucune technique nommée ne sort, quelle que soit la route. Une extraction, lue par le moteur et
    // jamais montrée ni envoyée, n'est pas contrôlée. Le fil garde la réponse neutre : le modèle la relit ensuite.
    const tu = req.lecture ? { blocs, tu: false } : taire(blocs, req.langue, req.connus);
    if (tu.tu) {
      blocs = tu.blocs;
      arret = "fin";
      const dernier = fil.natif.at(-1);
      if (route === "exterieur" && dernier?.role === "assistant") fil.natif[fil.natif.length - 1] = { role: "assistant", content: [{ type: "text", text: reponseNeutre(req.langue) }] };
    }
    if (blocs.length) fil.neutre.push({ role: "clone", blocs });

    // Le journal de la passerelle : des nombres et des genres, jamais de contenu ni de nom.
    const ext = route === "exterieur" ? { palier, ...(montee ? { montee } : {}), appels } : {};
    console.log(JSON.stringify({ passerelle: "tour", titulaire: req.titulaire, tache: req.tache, classe: fil.classe, route, motif, masques, arret, usage, cout: depense, identite: tu.tu, ...ext }));
    return { route, classe: fil.classe, arret, blocs, fil: JSON.stringify(fil), usage, cout: depense, masques, motif, identite: tu.tu, ...ext };
  }

  /** Les vecteurs de quelques textes, sur le modèle d'embedding maison : rien ne sort. Au plafond, rien n'est calculé. */
  async vecteurs(d: { titulaire: string; textes: string[]; gratuit?: boolean }): Promise<{ vecteurs: number[][]; cout: number }> {
    if (!Array.isArray(d.textes) || !d.textes.length || d.textes.length > 100 || d.textes.some((t) => typeof t !== "string")) throw new Error("demande invalide");
    const textes = d.textes.map((t) => t.slice(0, 4000) || " ");
    const prix = lirePrix(this.env.PRIX_MAISON_VECTEURS ?? "0.0118,0,0");
    const resa = await reserverSur(this.env, "maison", coutMaximal(prix, textes.join("").length, 0), d.gratuit === true);
    if (!resa) throw new Error("plafond des modèles maison atteint");
    let reel = 0;
    try {
      const r = await vecteursMaison(this.env, textes);
      reel = cout(prix, { entree: r.entree, sortie: 0, cache: 0 });
      console.log(JSON.stringify({ passerelle: "vecteurs", titulaire: d.titulaire, nombre: textes.length, cout: reel }));
      return { vecteurs: r.vecteurs, cout: reel };
    } finally {
      await reglerSur(this.env, "maison", resa, reel, d.gratuit === true);
    }
  }

  /**
   * La dépense du jour, caisse par caisse (docs/clone-agent/22) : des nombres seulement, en millionièmes de dollar. La
   * porte la compare à la recette du jour des payants, chaque heure.
   */
  async caisses(): Promise<CaissesDuJour> {
    const lire = async (f: "anthropic" | "maison") => {
      const [tout, gratuit] = await Promise.all([tresorerie(this.env, f).etat(plancher(this.env, f), partRecette(this.env, f)), tresorerie(this.env, `${f}:gratuit`).etat()]);
      return { depense: tout.depense, reserve: tout.reserve, plafond: tout.plafond, gratuits: gratuit.depense };
    };
    const [anthropic, maison] = await Promise.all([lire("anthropic"), lire("maison")]);
    return { anthropic, maison };
  }

  /** La recette du jour des payants, posée par la porte chaque heure : le plafond de chaque fournisseur en suit une part. */
  async poserRecette(micro: number): Promise<void> {
    if (!Number.isFinite(micro) || micro < 0) throw new Error("recette invalide");
    await Promise.all(["anthropic", "maison"].map((f) => tresorerie(this.env, f).poserRecette(micro)));
  }
}

export default {
  // Aucune adresse publique : tout appel HTTP direct est refusé.
  fetch: () => new Response("introuvable", { status: 404 }),
};
