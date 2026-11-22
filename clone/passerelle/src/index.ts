// La passerelle des modèles (docs/clone-agent/12-confidentialite.md et 13-architecture-mondiale.md).
//
// Un Worker à part, sans adresse publique : on ne l'atteint que par une liaison de service, depuis l'instance du
// titulaire. Il est le seul à détenir les clés des fournisseurs de modèles : une instance compromise n'a rien pour
// appeler un modèle en direct. Il classe chaque requête, choisit la route, pseudonymise avant toute sortie
// extérieure, contrôle ce qui sort, et ré-identifie au retour. En cas de doute, la requête reste sur les modèles
// maison : il échoue fermé.

import type Anthropic from "@anthropic-ai/sdk";
import { WorkerEntrypoint } from "cloudflare:workers";
import type { Bloc, Classe, Message, ReponseModele, RequeteModele, Route } from "../../commun/modele";
import { classer, contientA } from "./classes";
import { reponseNeutre, taire } from "./identite";
import { cout, type EnvTresorerie, lirePrix, plafondMicro, tresorerie } from "./tresorerie";

export { Tresorerie } from "./tresorerie";
import { appelerExterieur, type EnvExterieur } from "./exterieur";
import { appelerMaison, type EnvMaison } from "./maison";
import { fuite, nouvelleTable, pseudonymiser, reidentifier, type Table, transformer } from "./pseudonymes";

type Env = EnvExterieur & EnvMaison & EnvTresorerie;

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
}

const RANG: Record<Classe, number> = { C: 0, B: 1, A: 2 };
const textes = (m: Message[]) => m.flatMap((x) => x.blocs.map((b) => (b.type === "texte" ? b.texte : b.type === "resultat" ? b.contenu : JSON.stringify(b.entree))));

export class Passerelle extends WorkerEntrypoint<Env> {
  async generer(req: RequeteModele): Promise<ReponseModele> {
    const fil: Fil = req.fil ? (JSON.parse(req.fil) as Fil) : { v: 1, route: null, classe: "C", table: nouvelleTable(), neutre: [], natif: [] };
    fil.neutre.push(...req.nouveaux);

    // 1. La classe : celle des nouveaux messages, jamais plus basse que celle déjà vue dans la tâche.
    const c = classer([req.systeme, ...textes(req.nouveaux)], true, req.sensibles);
    if (RANG[c.classe] > RANG[fil.classe]) fil.classe = c.classe;

    // 2. La route. Une tâche passée par les modèles maison y reste : son fil contient des données en clair.
    let motif: string | undefined;
    if (fil.route === "maison") motif = "tache-maison";
    else if (req.gamme === "simple") motif = "travail-simple";
    else if (req.niveau === "strict") motif = "niveau-strict";
    else if (fil.classe === "A") motif = `classe-A:${c.raisons.join(",") || "deja-vue"}`;
    // Le plafond du jour de Claude atteint : la tâche passe aux modèles maison, jamais au-delà du plafond.
    else if (!(await tresorerie(this.env, "anthropic").etat(plafondMicro(this.env.PLAFOND_JOUR_ANTHROPIC))).ouvert) motif = "plafond-fournisseur";

    let masques = 0;
    let route: Route = motif ? "maison" : "exterieur";
    let systemeSortant = "";
    let ajouts: Anthropic.Beta.Messages.BetaMessageParam[] = [];

    if (route === "exterieur") {
      // 3. Le sas : le système et les nouveaux messages, pseudonymisés avec la table de la tâche.
      const p = (s: string) => {
        const r = pseudonymiser(s, fil.table, req.connus);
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
      ajouts = req.nouveaux.map((m) => ({
        role: "user" as const,
        content: m.blocs.map((b) =>
          b.type === "resultat"
            ? { type: "tool_result" as const, tool_use_id: b.id, content: pJson(b.contenu), is_error: b.erreur ?? false }
            : { type: "text" as const, text: b.type === "texte" ? p(b.texte) : p(JSON.stringify(b.entree)) },
        ),
      }));
      // 4. Le contrôle de sortie : plus aucune valeur connue en clair, plus aucune donnée de classe A.
      const sortant = JSON.stringify({ s: systemeSortant, m: ajouts });
      const fuiteTrouvee = fuite(sortant, fil.table, req.connus);
      if (fuiteTrouvee || contientA(sortant)) {
        route = "maison";
        motif = `fuite-evitee:${fuiteTrouvee ?? "classe-A"}`;
      }
    }

    let blocs: Bloc[];
    let arret: ReponseModele["arret"];
    let usage: ReponseModele["usage"];
    if (route === "exterieur") {
      fil.route = "exterieur";
      fil.natif.push(...ajouts);
      const s = await appelerExterieur(this.env, req.gamme, systemeSortant, fil.natif, req.outils);
      if (s.contenu.length) fil.natif.push({ role: "assistant", content: s.contenu as Anthropic.Beta.Messages.BetaContentBlockParam[] });
      // 5. Le retour, ré-identifié.
      const f = (x: string) => reidentifier(x, fil.table);
      blocs = s.blocs.map((b) => transformer(b, f) as Bloc);
      ({ arret, usage } = s);
    } else if (!(await tresorerie(this.env, "maison").etat(plafondMicro(this.env.PLAFOND_JOUR_MAISON))).ouvert) {
      // Les modèles maison aussi au plafond : rien ne part, la tâche attend.
      fil.route = "maison";
      motif = "plafond-maison";
      blocs = [];
      arret = "erreur";
      usage = { entree: 0, sortie: 0, cache: 0 };
    } else {
      fil.route = "maison";
      const s = await appelerMaison(this.env, req.gamme, req.systeme, fil.neutre, req.outils);
      ({ blocs, arret, usage } = s);
    }
    // 5 bis. Le coût de l'appel, compté chez son fournisseur.
    const prix = lirePrix(
      route === "exterieur" ? (req.gamme === "difficile" ? this.env.PRIX_DIFFICILE : this.env.PRIX_STANDARD) : req.gamme === "simple" ? this.env.PRIX_MAISON_PETIT : this.env.PRIX_MAISON_GRAND,
    );
    const depense = cout(prix, usage);
    if (depense) await tresorerie(this.env, route === "exterieur" ? "anthropic" : "maison").ajouter(depense);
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
    console.log(JSON.stringify({ passerelle: "tour", titulaire: req.titulaire, tache: req.tache, classe: fil.classe, route, motif, masques, arret, usage, cout: depense, identite: tu.tu }));
    return { route, classe: fil.classe, arret, blocs, fil: JSON.stringify(fil), usage, cout: depense, masques, motif, identite: tu.tu };
  }
}

export default {
  // Aucune adresse publique : tout appel HTTP direct est refusé.
  fetch: () => new Response("introuvable", { status: 404 }),
};
