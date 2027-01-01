// La fausse passerelle des entreprises : elle répond ce que l'essai lui a dit, titulaire par titulaire, et garde ce qu'elle reçoit.
// Elle transmet à la vraie passerelle (.essai/passerelle) quand l'essai le demande.
//
//   POST /reponses  { titulaire, reponses: [...] }   les réponses à venir, dans l'ordre ; ensuite, une réponse ordinaire
//   POST /ouvrir    { porte }                        laisse partir les réponses retenues derrière cette porte
//   GET  /recues?titulaire=…                         les requêtes reçues
//
// Une réponse : les champs de ReponseModele à changer, `texte` pour un bloc de texte, `porte` pour la retenir, `leve` pour que
// l'appel échoue, `vraie` pour transmettre.
import { WorkerEntrypoint } from "cloudflare:workers";

const recues = [];
const prevues = new Map();
const ouvertes = new Set();
const ORDINAIRE = { texte: "Nous sommes ouverts du mardi au samedi." };

export class Passerelle extends WorkerEntrypoint {
  async generer(requete) {
    recues.push(requete);
    const { texte, porte, leve, vraie, ...plus } = prevues.get(requete.titulaire)?.shift() ?? ORDINAIRE;
    // Une requête n'attend pas la promesse d'une autre (le moteur l'interdit) : elle regarde si la porte s'est ouverte.
    for (let n = 0; porte && !ouvertes.has(porte) && n < 1000; n++) await scheduler.wait(10);
    if (leve) throw Object.assign(new Error("Le mot de passe est dans ce message."), { name: leve });
    if (vraie) return this.env.VRAIE.generer(requete);
    return { route: "maison", classe: "C", arret: "fin", blocs: texte === undefined ? [] : [{ type: "texte", texte }], fil: "", usage: { entree: 100, sortie: 20, cache: 0 }, cout: 500, masques: 0, ...plus };
  }
}

export default {
  async fetch(requete) {
    const u = new URL(requete.url);
    if (u.pathname === "/recues") return Response.json(recues.filter((r) => r.titulaire === u.searchParams.get("titulaire")));
    const corps = await requete.json();
    if (u.pathname === "/reponses") prevues.set(corps.titulaire, [...(prevues.get(corps.titulaire) ?? []), ...corps.reponses]);
    else if (u.pathname === "/ouvrir") ouvertes.add(corps.porte);
    else return new Response(null, { status: 404 });
    return Response.json({});
  },
};
