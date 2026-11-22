import { Refus } from "@/lib/agents";
import { accueil, DROIT_ACCUEIL, exigerEspace } from "@/lib/accueil";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";

// Un extrait d'une voix que l'accueil propose (lot E3), lu au nom du client : l'atelier le dit avec son prénom et son
// entreprise, jamais un texte venu d'ici. Un POST, que garde vérifie comme un geste (origine, droits) : un extrait coûte.
// L'écran le joue dans la carte des voix, depuis un blob.
type P = { client: string; voix: string };

export const POST = garde({ droit: DROIT_ACCUEIL, client: (p: P) => p.client }, async ({ acces, params }) => {
  exigerEspace(acces);
  if (!/^[A-Za-z0-9]{10,40}$/.test(params.voix)) throw new Refus(404, TA.introuvable);
  const audio = await accueil.extrait(params.client, params.voix);
  return new Response(audio, { headers: { "content-type": "audio/mpeg", "cache-control": "no-store" } });
});
