import { origineAdmise } from "@/lib/admin/garde";
import { codeMailAttendu, sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneBranche } from "@/lib/clone";
import { demandePermise, nouveauCode, sujetDeDemande } from "@/lib/clone-code";
import { jsonBorne } from "@/lib/corps-borne";
import { envoyerCourriel } from "@/lib/courriel-modele";
import { ouvertureDe } from "@/lib/deux-espaces";
import type { Base } from "@/lib/donnees/base";
import { TC } from "@/lib/textes-clone";

// Le code de vérification du courriel d'un clone (C1.4b) : envoyé avant toute naissance. La réponse est la même que le
// courriel ait ou non un compte : elle ne dit rien de qui est inscrit. 5 demandes par heure et par adresse IP, et par courriel.
// Seulement depuis la console : un autre site ne peut pas faire partir de codes au nom d'un visiteur.

const repondre = (statut: number, corps?: unknown) => (corps === undefined ? new Response(null, { status: statut }) : Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } }));

/** L'adresse demandée est-elle celle du compte connecté, qui peut ouvrir son clone (lib/deux-espaces.ts) ? */
async function ouvreSonClone(b: Base, requete: Request, courriel: string): Promise<boolean> {
  const s = await sessionDe(requete);
  if (!s || codeMailAttendu(s)) return false;
  return (await ouvertureDe(b, s.user))?.courriel === courriel;
}

export async function POST(requete: Request): Promise<Response> {
  if (!cloneBranche()) return repondre(503, { erreur: TC.erreurIndisponible });
  if (!origineAdmise(requete)) return repondre(403, { erreur: TC.erreurGenerale });
  const c = (await jsonBorne(requete)) as { courriel?: unknown } | null;
  const courriel = typeof c?.courriel === "string" ? c.courriel.trim().toLowerCase() : "";
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(courriel)) return repondre(400, { erreur: TC.erreurChamps });
  const b = await pret();
  // L'adresse vue par le Worker d'hébergement (x-forwarded-for, écrite par lui seul).
  const ip = requete.headers.get("x-forwarded-for")?.split(",")[0].trim() || "inconnue";
  if (!(await demandePermise(b, ip, sujetDeDemande("inscription", courriel), courriel))) return repondre(429, { erreur: TC.erreurTropDeDemandes });
  const code = await nouveauCode(b, courriel);
  // « Créer votre compte » (c-inscription), en clair, le compte n'existant pas encore ; « Confirmer votre identité » (c-preuve)
  // quand la session connectée ouvre son clone depuis son entreprise, à sa propre adresse. La réponse est la même.
  const depuisSonCompte = await ouvreSonClone(b, requete, courriel).catch(() => false);
  try {
    await envoyerCourriel(courriel, { id: depuisSonCompte ? "c-preuve" : "c-inscription", code });
  } catch (e) {
    console.error("courriel du code :", e instanceof Error ? e.message : "panne");
    return repondre(503, { erreur: TC.erreurGenerale });
  }
  return repondre(204);
}
