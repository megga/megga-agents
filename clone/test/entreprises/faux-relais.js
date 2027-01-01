// Le faux relais des entreprises : l'adresse, la liste des gestes et les réponses que l'essai lui a dites, entreprise par entreprise
// (l'empreinte `relais:`). Il garde ce qu'il reçoit, octets compris.
//
//   POST /regler  { entreprise, adresse?, gestes?, reponses?, remises? }   l'adresse et la liste restent ; les réponses partent dans l'ordre
//   POST /ouvrir  { porte }                                      laisse partir ce qui est retenu derrière cette porte
//   POST /regler  { entreprise, vrai }                          le vrai relais répond, à la place de cette empreinte de sa liste
//   GET  /recus?entreprise=…                                     les appels reçus : { quoi, enveloppe, signature, cle, corps }
//
// `adresse` : une chaîne, ou null pour une entreprise hors de la liste. `gestes` : la liste, ou ce que rend une réponse ci-dessous.
// Une réponse : { contenu, erreur? }, { refus }, avec `leve` pour une exception, `porte` pour la retenir. Un signal est remis, sauf ce
// que disent les `remises` : des réponses de la même forme, dans l'ordre, ou une seule qui vaut pour toutes. `muets` : les rangs des
// signaux qui restent toujours sans réponse.
import { WorkerEntrypoint } from "cloudflare:workers";

const regles = new Map();
const recus = [];
const ouvertes = new Set();
const de = (entreprise) => regles.get(entreprise) ?? {};

async function rendre({ leve, porte, ...reste }) {
  for (let n = 0; porte && !ouvertes.has(porte) && n < 1000; n++) await scheduler.wait(10);
  if (leve) throw Object.assign(new Error("Le mot de passe est dans ce message."), { name: leve });
  return reste;
}
const noter = (quoi, { entreprise, cle, enveloppe, signature, corps }) =>
  recus.push({ quoi, entreprise, cle, enveloppe, signature, corps: corps && new TextDecoder().decode(corps) });

export class RelaisEntreprises extends WorkerEntrypoint {
  async destination(d) {
    noter("destination", d);
    const { adresse, vrai } = de(d.entreprise);
    if (vrai) return this.env.VRAI.destination({ ...d, entreprise: vrai });
    return adresse ? { adresse } : { refus: "liste" };
  }
  async listerGestes(d) {
    noter("liste", d);
    const { gestes = [], vrai } = de(d.entreprise);
    if (vrai) return this.env.VRAI.listerGestes({ ...d, entreprise: vrai });
    return Array.isArray(gestes) ? { gestes } : rendre(gestes);
  }
  async appelerGeste(d) {
    noter("geste", d);
    const { vrai } = de(d.entreprise);
    if (vrai) return this.env.VRAI.appelerGeste({ ...d, entreprise: vrai });
    return rendre(de(d.entreprise).reponses?.shift() ?? { refus: "injoignable" }).then((r) => ("refus" in r ? r : { erreur: false, ...r }));
  }
  async remettreSignal(d) {
    noter("signal", d);
    const { vrai, remises, muets = [] } = de(d.entreprise);
    if (vrai) return this.env.VRAI.remettreSignal({ ...d, entreprise: vrai });
    if (muets.includes(JSON.parse(new TextDecoder().decode(d.corps)).rang.numero)) return { refus: "delai" };
    return rendre((Array.isArray(remises) ? remises.shift() : remises) ?? { remis: true });
  }
}

export default {
  async fetch(requete) {
    const u = new URL(requete.url);
    if (u.pathname === "/recus") return Response.json(recus.filter((r) => r.entreprise === u.searchParams.get("entreprise")));
    const corps = await requete.json();
    if (u.pathname === "/ouvrir") ouvertes.add(corps.porte);
    else if (u.pathname === "/regler") {
      const { entreprise, reponses = [], ...reste } = corps;
      const avant = de(entreprise);
      regles.set(entreprise, { ...avant, ...reste, reponses: [...(avant.reponses ?? []), ...reponses] });
    } else return new Response(null, { status: 404 });
    return Response.json({});
  },
};
