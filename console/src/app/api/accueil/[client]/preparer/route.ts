import { accueil, DROIT_ACCUEIL, exigerEspace } from "@/lib/accueil";
import { RefusChamps } from "@/lib/admin/atelier";
import { garde } from "@/lib/admin/garde";
import { phraseManques } from "@/lib/espace";

// Le brouillon tiré de ce qui est noté (lot E4.2), au nom du client, par l'outil de l'agent d'accueil : ses manques et ses
// règles ; il s'essaie et se met en service ensuite comme celui de la conversation (routes essai et activer). Un manque de
// l'atelier (« il manque encore : activite, modele ») se dit en mots du client.
type P = { client: string };

export const POST = garde({ droit: DROIT_ACCUEIL, client: (p: P) => p.client, action: "accueil.preparer" }, async ({ acces, params }) => {
  exigerEspace(acces);
  try {
    // Ce que l'écran lit, et rien d'autre (ni les outils branchés de l'atelier).
    const r = await accueil.preparer(params.client);
    return { version: r.version, manques: r.manques ?? [], a_brancher: r.a_brancher ?? [], mise_en_service: r.mise_en_service };
  } catch (e) {
    const phrase = e instanceof RefusChamps && e.statut === 409 ? phraseManques(e.message) : null;
    throw phrase ? new RefusChamps(409, phrase) : e;
  }
});
