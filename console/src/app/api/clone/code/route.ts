import { origineAdmise } from "@/lib/admin/garde";
import { codeMailAttendu, sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneBranche } from "@/lib/clone";
import { COURRIEL_SANS_SESSION, cleDeCode, demandePermise, nouveauCode, sujetDeDemande } from "@/lib/clone-code";
import { jsonBorne } from "@/lib/corps-borne";
import { envoyerCourriel } from "@/lib/courriel-modele";
import { ouvertureDe } from "@/lib/deux-espaces";
import type { Base } from "@/lib/donnees/base";
import { sansMotDePasse } from "@/lib/fournisseurs";
import { TC } from "@/lib/textes-clone";

// Le code de vérification du courriel d'un clone (C1.4b) : envoyé avant toute naissance. La réponse est la même que le
// courriel ait ou non un compte : elle ne dit rien de qui est inscrit. 5 demandes par heure et par adresse IP, et par courriel.
// Seulement depuis la console : un autre site ne peut pas faire partir de codes au nom d'un visiteur. 503 quand la session
// présentée ne se lit pas ou que le courriel ne part pas : aucun code ne vaut alors.

const repondre = (statut: number, corps?: unknown) => (corps === undefined ? new Response(null, { status: statut }) : Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } }));

/** Le compte connecté, s'il peut ouvrir son clone (lib/deux-espaces.ts) et que l'adresse demandée est la sienne ; sinon null. */
async function ouvreSonClone(b: Base, requete: Request, courriel: string): Promise<string | null> {
  const s = await sessionDe(requete);
  if (!s || codeMailAttendu(s)) return null;
  return (await ouvertureDe(b, s.user))?.courriel === courriel ? s.user.id : null;
}

export async function POST(requete: Request): Promise<Response> {
  if (!cloneBranche()) return repondre(503, { erreur: TC.erreurIndisponible });
  if (!origineAdmise(requete)) return repondre(403, { erreur: TC.erreurGenerale });
  const c = (await jsonBorne(requete)) as { courriel?: unknown } | null;
  const courriel = typeof c?.courriel === "string" ? c.courriel.trim().toLowerCase() : "";
  if (!COURRIEL_SANS_SESSION.test(courriel)) return repondre(400, { erreur: TC.erreurChamps });
  const b = await pret();
  // L'adresse vue par le Worker d'hébergement (x-forwarded-for, écrite par lui seul).
  const ip = requete.headers.get("x-forwarded-for")?.split(",")[0].trim() || "inconnue";
  // « Créer votre compte » (c-inscription), en clair, le compte n'existant pas encore ; « Confirmer votre identité » (c-preuve)
  // quand la session connectée ouvre son clone depuis son entreprise, à sa propre adresse. La réponse est la même.
  // Une session qui ne se lit pas : rien ne part. Le code de l'inscription, envoyé à sa place, serait refusé à l'ouverture.
  let depuisSonCompte: string | null;
  try {
    depuisSonCompte = await ouvreSonClone(b, requete, courriel);
  } catch (e) {
    console.error("session du code :", e instanceof Error ? e.message : "panne");
    return repondre(503, { erreur: TC.erreurGenerale });
  }
  // Le compte connecté a son budget et sa clé à lui (ouverture), que l'adresse d'une demande sans session ne peut pas valoir
  // (COURRIEL_SANS_SESSION) : un inconnu qui épuise le budget de cette adresse ou redemande un code ne touche ni l'un ni
  // l'autre. Et ses autres codes sous session gardent leur budget. Seul le plafond par adresse IP est commun à tous.
  const permise = depuisSonCompte ? demandePermise(b, ip, sujetDeDemande("ouverture", depuisSonCompte), null) : demandePermise(b, ip, sujetDeDemande("inscription", courriel), courriel);
  if (!(await permise)) return repondre(429, { erreur: TC.erreurTropDeDemandes });
  const code = await nouveauCode(b, depuisSonCompte ? cleDeCode("ouverture", depuisSonCompte, courriel) : courriel);
  try {
    await envoyerCourriel(courriel, depuisSonCompte ? { id: "c-preuve", code, sansMotDePasse: await sansMotDePasse(b, depuisSonCompte) } : { id: "c-inscription", code });
  } catch (e) {
    console.error("courriel du code :", e instanceof Error ? e.message : "panne");
    return repondre(503, { erreur: TC.erreurGenerale });
  }
  return repondre(204);
}
