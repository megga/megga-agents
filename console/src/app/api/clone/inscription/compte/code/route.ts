import { origineAdmise } from "@/lib/admin/garde";
import { sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneBranche, cloneDe } from "@/lib/clone";
import { cleDeCode, demandePermise, nouveauCode } from "@/lib/clone-code";
import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";
import { envoyerCourriel } from "@/lib/courriel-modele";
import { clientDEntreprise } from "@/lib/deux-espaces";
import { TC } from "@/lib/textes-clone";

// Le code qui ouvre le clone d'un compte d'entreprise (api/clone/inscription/compte) : demandé par ce compte seul, connecté,
// envoyé à l'adresse du compte et à elle seule (jamais une adresse du corps), avec les mots d'une preuve d'identité
// (c-preuve : le compte existe déjà). Sa clé porte le compte (cleDeCode « ouverture ») : personne d'autre ne peut le
// remplacer ni en user les essais, comme il le pourrait d'un code d'inscription. 5 demandes par heure et par adresse IP, et par
// adresse e-mail, comme les autres codes.

const repondre = (statut: number, corps?: unknown) =>
  corps === undefined ? new Response(null, { status: statut, headers: { "cache-control": "no-store" } }) : Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return repondre(403, { erreur: TC.erreurGenerale });
  if (!cloneBranche()) return repondre(503, { erreur: TC.erreurIndisponible });
  const s = await sessionDe(requete);
  const b = await pret();
  if (!s || requete.headers.get(ENTETE_COMPTE) !== s.user.id) return repondre(401, { erreur: TC.erreurGenerale });
  // Les mêmes qui peuvent ouvrir : un client d'une entreprise, sans clone.
  if ((await cloneDe(b, s.user.id)) || !(await clientDEntreprise(b, s.user))) return repondre(409, { erreur: TC.erreurGenerale });
  const courriel = s.user.email.toLowerCase();
  // L'adresse vue par le Worker d'hébergement (x-forwarded-for, écrite par lui seul).
  const ip = requete.headers.get("x-forwarded-for")?.split(",")[0].trim() || "inconnue";
  if (!(await demandePermise(b, ip, courriel))) return repondre(429, { erreur: TC.erreurTropDeDemandes });
  const code = await nouveauCode(b, cleDeCode("ouverture", s.user.id, courriel));
  try {
    await envoyerCourriel(courriel, { id: "c-preuve", code });
  } catch (e) {
    console.error("courriel du code d'ouverture :", e instanceof Error ? e.message : "panne");
    return repondre(503, { erreur: TC.erreurGenerale });
  }
  return repondre(204);
}
