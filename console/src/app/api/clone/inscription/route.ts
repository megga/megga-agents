import { auth } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneBranche, effacerALaPorte, ENTETE_CLONE, jetonInscriptionClone, lier, naitre, RefusPorte } from "@/lib/clone";
import { estPays } from "@/lib/pays-clone";
import { TC } from "@/lib/textes-clone";

// L'inscription d'un clone (lot C1.4b), sur l'espace client : le compte (Better Auth, mot de passe), puis le clone (la porte).
// Dans cet ordre, sans orphelin : la porte d'abord (sa naissance se rejoue sans dommage), puis le compte ; si le compte ne se
// crée pas, le titulaire est effacé. La double authentification se pose ensuite, avant tout accès au clone (/clone/securite).

const refus = (statut: number, erreur: string) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });

export async function POST(requete: Request): Promise<Response> {
  if (!cloneBranche()) return refus(503, TC.erreurIndisponible);
  const c = (await requete.json().catch(() => null)) as Record<string, unknown> | null;
  if (!c || typeof c !== "object") return refus(400, TC.erreurChamps);
  const prenom = typeof c.prenom === "string" ? c.prenom.trim() : "";
  const courriel = typeof c.courriel === "string" ? c.courriel.trim().toLowerCase() : "";
  const motDePasse = typeof c.motDePasse === "string" ? c.motDePasse : "";
  if (!/^[\p{L}][\p{L}' -]{0,39}$/u.test(prenom) || !/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(courriel) || !estPays(c.pays)) return refus(400, TC.erreurChamps);
  if (motDePasse.length < 8 || motDePasse.length > 128) return refus(400, TC.erreurMotDePasseCourt);
  if (c.majeur !== true) return refus(400, TC.erreurMajeur);
  if (c.accordTraitement !== true || c.accordComptes !== true) return refus(400, TC.erreurAccords);

  const b = await pret();
  if (await b.un('SELECT id FROM "user" WHERE lower(email) = ?', courriel)) return refus(409, TC.erreurDejaInscrit);

  let lien;
  try {
    lien = await naitre({ courriel, prenom, pays: c.pays, accordUe: c.accordUe === true });
  } catch (e) {
    console.error("naissance du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(e instanceof RefusPorte && e.statut === 429 ? 429 : 503, TC.erreurGenerale);
  }
  if ("attente" in lien) return Response.json({ attente: true }, { status: 202, headers: { "cache-control": "no-store" } });

  const entetes = new Headers({ [ENTETE_CLONE]: jetonInscriptionClone() ?? "" });
  for (const k of ["x-forwarded-for", "user-agent", "origin"]) {
    const v = requete.headers.get(k);
    if (v) entetes.set(k, v);
  }
  const r = await auth().api.signUpEmail({ body: { name: prenom, email: courriel, password: motDePasse }, headers: entetes, asResponse: true });
  const compte = (await r.clone().json().catch(() => null)) as { user?: { id?: string } } | null;
  if (!r.ok || !compte?.user?.id) {
    await effacerALaPorte(lien.titulaire).catch(() => console.error("titulaire à effacer :", lien.titulaire));
    return refus(r.status === 422 ? 409 : 400, r.status === 422 ? TC.erreurDejaInscrit : TC.erreurGenerale);
  }
  await lier(b, compte.user.id, lien);
  // La session de Better Auth (ses cookies) suit la réponse ; la page enchaîne sur la double authentification.
  const sortie = Response.json({ suite: "/clone/securite" }, { status: 201, headers: { "cache-control": "no-store" } });
  for (const cookie of r.headers.getSetCookie()) sortie.headers.append("set-cookie", cookie);
  return sortie;
}
