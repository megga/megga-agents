import { origineAdmise } from "@/lib/admin/garde";
import { auth, facteursDe, revoquerAppleDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { aUnePlaceEnCours, cloneDe, delierDuClone, effacerALaPorte, effacerCompte, RefusPorte, themeCourrielDuTitulaire } from "@/lib/clone";
import { envoyerCourriel, momentCourriel } from "@/lib/courriel-modele";
import type { Base } from "@/lib/donnees/base";
import { confirme, refusDeLOptionB } from "@/lib/donnees/recopie";
import { estRaisonDepart, noterDepart, precisionsPropres, type RaisonDepart } from "@/lib/clone-depart";
import { sessionDuCompte } from "@/lib/clone-session";
import type { ThemeCourriel } from "@/lib/clone-theme";
import { forteLe, recente } from "@/lib/preuve";
import { COOKIE_OFFRE } from "@/lib/clone-paiement";
import { jsonBorne } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";
import { unParUn } from "@/lib/un-par-un";

// Supprimer mon compte (lot C1.4c ; parcours de Julien du 27.11.2026). D'abord pourquoi : une raison de la liste, et des
// précisions facultatives, gardées à part sans lien avec le compte (lib/clone-depart.ts). Puis l'identité, au plancher
// (« Supprimer définitivement », décision de Thomas du 26.11.2026) : un compte qui a une clé d'accès ou une application
// d'authentification la donne, une authentification forte de moins de 10 minutes dans cette session (sinon la réponse dit
// preuve: true et l'écran la demande) ; le mot de passe ne suffit pas. Un compte sans clé ni application donne un code reçu
// à l'adresse du compte (api/clone/preuve, décision de Julien du 27.11.2026), de moins de 10 minutes aussi. Ensuite le clone
// à la porte (son instance, sa clé, sa ligne de l'annuaire), puis le compte ici : si la porte ne répond pas, rien n'est
// supprimé. Un clone déjà effacé à la porte (404) laisse supprimer le compte. La réponse ferme la session de ce navigateur.
// Une fois le compte supprimé, et seulement alors, « Votre compte est supprimé » (n-suppression) part à son adresse, lue dans
// la session avant l'effacement, dans le thème lu au clone avant qu'il ne parte ; l'envoi ne retarde pas la réponse.
//
// Un compte qui a une place en cours (admin_membre) ne supprime que son clone (décision de Julien du 22.12.2026 ; une place
// dont l'accès est fini ne retient plus le compte, qui part en entier, elle comprise) : la même preuve,
// la porte d'abord, puis ce que le clone seul portait ici (lib/clone.ts, delierDuClone, qui relit la place). Le compte, ses
// moyens de connexion, sa place et sa session restent ; ni registre d'effacements, ni accès coupé chez Apple. L'e-mail
// dit « Votre clone est supprimé » (n-suppression-clone), une fois, par la demande qui a retiré le lien. Une panne entre la porte et la base laisse le lien : la demande se rejoue.
//
// POST { raison, precisions?, cloneSeul? } ; cloneSeul : l'écran a demandé la suppression du clone, pas celle du compte.
// - 204 : le compte est supprimé, la session fermée ; 200 { suite } : le clone est supprimé, le compte reste connecté ;
// - 409 : l'écran parlait du clone seul, mais le compte n'a plus de place en cours ; le compte n'est pas supprimé, l'écran se relit ;
// - 400, 401, 403 (preuve: true quand l'identité manque), 503 : { erreur }.
// Les gestes d'un même compte passent l'un après l'autre (lib/un-par-un.ts), l'invitation qui lui donne une place comprise.

const refus = (statut: number, erreur: string, plus: Record<string, unknown> = {}) =>
  Response.json({ erreur, ...plus }, { status: statut, headers: { "cache-control": "no-store" } });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  const s = await sessionDuCompte(requete);
  const b = await pret();
  const lien = s ? await cloneDe(b, s.user.id) : undefined;
  if (!s || !lien) return refus(401, TC.erreurGenerale);
  const c = (await jsonBorne(requete)) as { raison?: unknown; precisions?: unknown; cloneSeul?: unknown } | null;
  if (!estRaisonDepart(c?.raison)) return refus(400, TC.erreurChamps);
  const raison = c.raison;
  const precisions = precisionsPropres(c.precisions);

  const facteurs = await facteursDe(b, s.user.id);
  // Sans clé ni application, le code reçu par courriel seul (courrielLe) : jamais un code de secours ni l'inscription (preuveLe).
  const marques = s.session as { forteLe?: unknown; courrielLe?: unknown };
  const prouve = facteurs.cle || facteurs.code ? recente(forteLe(marques.forteLe)) : recente(marques.courrielLe);
  if (!prouve) return refus(403, TC.preuvePlancher, { preuve: true });

  return unParUn(s.user.id, () => supprimer(b, requete, { id: s.user.id, adresse: s.user.email }, lien.titulaire, raison, precisions, c?.cloneSeul === true));
}

const cookieOffreEfface = `${COOKIE_OFFRE}=; path=/; max-age=0; samesite=lax`;

/** L'e-mail de la suppression, sans retarder la réponse ; une panne se dit au journal, sans l'adresse. */
const prevenir = (id: "n-suppression" | "n-suppression-clone", adresse: string, theme: ThemeCourriel): void =>
  void envoyerCourriel(adresse, { id, ...momentCourriel() }, theme).catch((e) => console.error("e-mail de la suppression :", e instanceof Error ? e.message : "panne"));

async function supprimer(
  b: Base,
  requete: Request,
  compte: { id: string; adresse: string },
  titulaire: string,
  raison: RaisonDepart,
  precisions: string | null,
  cloneSeul: boolean,
): Promise<Response> {
  // La personne n'a confirmé que la suppression de son clone : sans place en cours, ce geste supprimerait son compte.
  if (cloneSeul && !(await aUnePlaceEnCours(b, compte.id))) return refus(409, TC.erreurGenerale);

  // Le thème, tant que le clone existe (2 secondes au plus, clair sinon) ; l'adresse, tant que le compte existe.
  const theme = await themeCourrielDuTitulaire(titulaire);
  try {
    await effacerALaPorte(titulaire);
  } catch (e) {
    // Seule la porte qui dit ne plus connaître ce titulaire laisse supprimer le compte : un autre 404 (une adresse mal posée)
    // laisserait le clone orphelin.
    if (!(e instanceof RefusPorte && e.statut === 404 && e.message === "titulaire introuvable")) {
      console.error("effacement du clone :", e instanceof RefusPorte ? e.statut : "panne");
      return refus(503, TC.erreurGenerale);
    }
  }
  // Un compte qui a une place en cours : son clone seul, la place relue au moment d'écrire.
  const issue = await delierDuClone(b, compte.id, titulaire, { placeEnCours: true });
  if (issue !== "sans-place") {
    if (issue === "delie") {
      // Le clone n'est plus, quoi qu'il arrive ici : une recopie en retard se dit au journal.
      await confirme().catch(() => console.error("clone supprimé : recopie en panne"));
      prevenir("n-suppression-clone", compte.adresse, theme);
      await noterDepart(b, raison, precisions).catch(() => console.error("raison du départ non notée"));
    }
    // « / » mène à l'espace de son entreprise (app/page.tsx), avec la session en cours.
    return Response.json({ suite: "/" }, { headers: { "cache-control": "no-store", "set-cookie": cookieOffreEfface } });
  }
  if (cloneSeul) return refus(409, TC.erreurGenerale);
  // Lié à Apple : l'accès de MEGGA chez Apple est coupé (le jeton gardé, révoqué) ; une panne ne retient pas la suppression.
  await revoquerAppleDe(b, compte.id);
  // Tout le compte, lien compris, en une transaction : une panne laisse le compte entier, et un nouvel essai le retrouve.
  // Sous l'option B, le registre d'effacements d'abord, puis la recopie confirmée (lib/clone.ts) : sinon, 503.
  let lignes: number;
  try {
    lignes = await effacerCompte(b, compte.id);
  } catch (e) {
    if (!refusDeLOptionB(e)) throw e;
    console.error("suppression du compte :", e instanceof Error ? e.name : "panne");
    return refus(503, TC.erreurGenerale);
  }
  // Le compte n'est plus : l'e-mail part une fois, à l'adresse gardée ; une panne se dit au journal, sans l'adresse. Deux
  // demandes en même temps (double clic, deux onglets) passent toutes deux la preuve : seule celle qui a effacé des lignes
  // envoie l'e-mail.
  if (lignes > 0) prevenir("n-suppression", compte.adresse, theme);
  // Puis pourquoi, à part, une fois comme l'e-mail : une panne ici ne retient pas la suppression.
  if (lignes > 0) await noterDepart(b, raison, precisions).catch(() => console.error("raison du départ non notée"));
  // Puis les cookies de ce navigateur : la session n'existe déjà plus (rien à révoquer à la porte).
  const sortie = await auth().api.signOut({ headers: requete.headers, asResponse: true }).catch(() => null);
  const r = new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  for (const cookie of sortie?.headers.getSetCookie() ?? []) r.headers.append("set-cookie", cookie);
  // L'offre venue du site, gardée pour « Votre essai », part avec le compte.
  r.headers.append("set-cookie", cookieOffreEfface);
  return r;
}
