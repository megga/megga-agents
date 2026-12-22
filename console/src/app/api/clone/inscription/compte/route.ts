import { origineAdmise } from "@/lib/admin/garde";
import { noter } from "@/lib/admin/journal";
import { sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneBranche, cloneDe } from "@/lib/clone";
import { cleDeCode } from "@/lib/clone-code";
import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";
import { clientDEntreprise } from "@/lib/deux-espaces";
import { TC } from "@/lib/textes-clone";
import { finirInscription } from "../finir";

// Ouvrir son clone depuis le compte d'une entreprise (docs/clones-et-agents.md, règle 7 : un compte, deux espaces). Le compte
// existe déjà : la personne est connectée, cliente d'une entreprise (un externe en cours), sans clone. Elle donne son prénom,
// son pays et les deux accords, comme toute inscription, puis le code reçu à l'adresse du compte, TOUJOURS : ouvrir un clone
// est un geste d'identité, et une session ouverte ne prouve pas que la personne tient encore la boîte où son clone naîtra.
// Ce code est lié au compte (cleDeCode « ouverture », demandé par code/route.ts) : celui de l'inscription d'une adresse, que
// n'importe qui peut demander, ne vaut pas ici. La naissance, le lien et les accords sont ceux de « Presque fini » (finir.ts).
//
// Qui ne passe pas ici : l'équipe de MEGGA (un compte de l'administration n'est pas un compte de titulaire), un compte né d'un
// fournisseur et pas fini (sa route, fournisseur/route.ts), un compte sans place dans une entreprise, un accès terminé.
// Il n'y a pas de DELETE : rien n'efface jamais le compte d'une entreprise depuis l'inscription.

const repondre = (statut: number, corps: unknown) => Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });
const refus = (statut: number, erreur: string) => repondre(statut, { erreur });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  if (!cloneBranche()) return refus(503, TC.erreurIndisponible);
  const s = await sessionDe(requete);
  const b = await pret();
  // Le geste vient de l'onglet de ce compte (ENTETE_COMPTE), comme pour « Presque fini ».
  if (!s || requete.headers.get(ENTETE_COMPTE) !== s.user.id) return refus(401, TC.erreurGenerale);
  if (await cloneDe(b, s.user.id)) return repondre(200, { suite: "/clone" });
  if (!(await clientDEntreprise(b, s.user))) return refus(409, TC.erreurGenerale);
  // La porte refuse (409) une adresse dont le titulaire ne se rouvre pas : ce n'est pas « déjà un compte », la personne y est.
  const r = await finirInscription(requete, s, b, { garantie: false, cle: cleDeCode("ouverture", s.user.id, s.user.email.toLowerCase()) }, TC.erreurGenerale);
  // Au journal de l'administration : un membre d'une entreprise a désormais un clone. Une panne du journal ne change rien.
  if (r.status === 201)
    await noter(b, { qui: s.user.id, courriel: s.user.email, action: "compte.cloneOuvert", cible: null, resultat: "ok", detail: null }).catch(() => console.error("journal : clone ouvert non noté"));
  return r;
}
