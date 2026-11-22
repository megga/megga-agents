import { Refus } from "@/lib/agents";
import { accueil, DROIT_ACCUEIL, etatVu, exigerEspace } from "@/lib/accueil";
import { estObjet } from "@/lib/admin/champs";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";

// Corriger d'un geste ce que l'agent d'accueil a noté (lot E4.2) : { sujet, texte } (un texte vide efface la note) ou
// { prenom }, au nom du client ; l'atelier tient les règles des outils de l'agent. Au journal, le sujet, jamais le texte.
type P = { client: string };

function corpsDe(c: unknown): { sujet: string; texte: string } | { prenom: string } {
  if (estObjet(c) && Object.keys(c).length === 2 && typeof c.sujet === "string" && typeof c.texte === "string") return { sujet: c.sujet, texte: c.texte };
  if (estObjet(c) && Object.keys(c).length === 1 && typeof c.prenom === "string") return { prenom: c.prenom };
  throw new Refus(400, TA.corpsObjet);
}

export const PUT = garde(
  {
    droit: DROIT_ACCUEIL,
    client: (p: P) => p.client,
    action: "accueil.regler",
    detail: (c) => ({ sujet: estObjet(c) && typeof c.sujet === "string" ? c.sujet : estObjet(c) && "prenom" in c ? "prenom" : null }),
  },
  async ({ acces, params, corps }) => {
    exigerEspace(acces);
    return etatVu(await accueil.regler(params.client, corpsDe(corps)));
  },
);
