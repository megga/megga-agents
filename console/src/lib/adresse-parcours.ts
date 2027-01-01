import "server-only";
import { auth } from "./auth";
import { actuelleVerifiee, changementDe, commencer, finir, masquer, nouvelleVerifiee, poserNouvelle } from "./clone-adresse";
import { cleDeCode, demandePermise, nouveauCode, sujetDeDemande, verifierCode } from "./clone-code";
import type { ThemeCourriel } from "./clone-theme";
import { envoyerCourriel, momentCourriel } from "./courriel-modele";
import type { DonneesCourriel } from "./courriels-gabarit";
import type { Base } from "./donnees/base";
import { confirme } from "./donnees/recopie";
import { sansMotDePasse } from "./fournisseurs";
import { T } from "./textes";
import { TC } from "./textes-clone";

// Changer l'adresse e-mail d'un compte, geste par geste (docs/clone-agent/24, décisions de Julien et de Thomas du 26.11.2026),
// commun au clone (api/clone/adresse) et à l'équipe (api/admin/compte/courriel) :
// - « actuelle » : la preuve d'identité (prouve, sinon 403 { erreur, preuve: true }), puis un code part à l'adresse actuelle
//   (c-adresse) : 204.
// - « verifier-actuelle » { code } : 204.
// - « nouvelle » { courriel } : un code part à la nouvelle adresse (c-nouvelle) : 204. Qu'elle ait déjà un compte ou non, la
//   réponse est la même : rien ne dit ici si une adresse est inscrite.
// - « verifier-nouvelle » { code } : 200 { actuelle, nouvelle } ; 409 si une autre adresse l'a remplacée entre-temps.
// - « confirmer » : la preuve encore valable ; l'adresse libre ; ce qui la garde ailleurs (ailleurs : l'annuaire d'un clone),
//   puis le compte (si le compte refuse, ailleurs la reprend). Puis les autres sessions se ferment, apres note le geste, un
//   e-mail prévient l'ancienne adresse (s-adresse), un autre la nouvelle (s-nouvelle) : 200 { courriel }.
// Tout se fait dans la même session, en 15 minutes au plus (lib/clone-adresse.ts) : sinon 409, comme pour un changement
// recommencé par une autre session du compte pendant un geste (aucune étape vérifiée ne passe de l'une à l'autre). Les codes suivent les règles
// de celui de l'inscription (lib/clone-code.ts), chacun lié au compte et à son adresse : un mauvais code 400, trop de
// demandes 429, un e-mail qui ne part pas 503.

const COURRIEL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const GESTES = ["actuelle", "verifier-actuelle", "nouvelle", "verifier-nouvelle", "confirmer"] as const;
type Geste = (typeof GESTES)[number];

const repondre = (statut: number, corps?: unknown) =>
  corps === undefined ? new Response(null, { status: statut, headers: { "cache-control": "no-store" } }) : Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });
const refus = (statut: number, erreur: string) => repondre(statut, { erreur });

/** Ce que garde ailleurs l'adresse d'un compte (l'annuaire de la porte d'un clone). */
export type AdresseAilleurs = {
  /** Y poser la nouvelle adresse ; un refus (une Response) arrête le changement. */
  poser: (nouvelle: string) => Promise<Response | null>;
  /** Y reprendre l'ancienne, quand le compte refuse la nouvelle. */
  reprendre: (actuelle: string) => Promise<void>;
};

export type OptionsParcours = {
  b: Base;
  requete: Request;
  session: { user: { id: string; email: string }; session: { id: string } };
  corps: unknown;
  /** La preuve d'identité qu'attendent le premier geste et la confirmation. */
  prouve: () => Promise<boolean>;
  /** Le thème des e-mails du parcours. */
  theme: () => Promise<ThemeCourriel>;
  ailleurs?: AdresseAilleurs;
  /** Le changement fait, avant les e-mails : ce que le compte ferme ou note en plus. */
  apres: (actuelle: string, nouvelle: string) => Promise<void>;
  /** Le bouton de l'e-mail à la nouvelle adresse. */
  lien: string;
};

export async function parcoursAdresse(o: OptionsParcours): Promise<Response> {
  const { b, requete, session: s } = o;
  const c = (o.corps && typeof o.corps === "object" ? o.corps : null) as { geste?: unknown; code?: unknown; courriel?: unknown } | null;
  const geste = GESTES.find((g) => g === c?.geste) as Geste | undefined;
  if (!geste) return refus(400, TC.erreurChamps);
  const utilisateur = s.user.id;
  const actuelle = s.user.email.toLowerCase();
  const ip = requete.headers.get("x-forwarded-for")?.split(",")[0].trim() || "inconnue";
  const preuveAttendue = () => repondre(403, { erreur: T.preuveAttendue, preuve: true });

  if (geste === "actuelle") {
    if (!(await o.prouve())) return preuveAttendue();
    if (!(await demandePermise(b, ip, sujetDeDemande("actuelle", utilisateur), null))) return refus(429, TC.erreurTropDeDemandes);
    await commencer(b, utilisateur, s.session.id);
    const code = await nouveauCode(b, cleDeCode("actuelle", utilisateur, actuelle));
    return (await envoyerSansBruit(actuelle, { id: "c-adresse", code, sansMotDePasse: await sansMotDePasse(b, utilisateur) }, await o.theme())) ? repondre(204) : refus(503, TC.erreurGenerale);
  }

  const changement = await changementDe(b, utilisateur, s.session.id);
  if (!changement) return refus(409, TC.adresseExpiree);
  const code = typeof c?.code === "string" ? c.code : "";

  if (geste === "verifier-actuelle") {
    if (!(await verifierCode(b, cleDeCode("actuelle", utilisateur, actuelle), code))) return refus(400, TC.erreurCode);
    // Le changement recommencé pendant la vérification (une autre session du compte) : ce code ne vaut pas pour lui.
    if (!(await actuelleVerifiee(b, utilisateur, s.session.id))) return refus(409, TC.adresseExpiree);
    return repondre(204);
  }

  if (!changement.actuelle) return refus(409, TC.adresseExpiree);

  if (geste === "nouvelle") {
    const nouvelle = typeof c?.courriel === "string" ? c.courriel.trim().toLowerCase() : "";
    if (!COURRIEL.test(nouvelle)) return refus(400, TC.erreurChamps);
    if (nouvelle === actuelle) return refus(400, TC.adresseIdentique);
    if (!(await demandePermise(b, ip, sujetDeDemande("nouvelle", utilisateur), nouvelle))) return refus(429, TC.erreurTropDeDemandes);
    if (!(await poserNouvelle(b, utilisateur, s.session.id, nouvelle))) return refus(409, TC.adresseExpiree);
    const n = await nouveauCode(b, cleDeCode("nouvelle", utilisateur, nouvelle));
    return (await envoyerSansBruit(nouvelle, { id: "c-nouvelle", code: n }, await o.theme())) ? repondre(204) : refus(503, TC.erreurGenerale);
  }

  if (!changement.nouvelle) return refus(409, TC.adresseExpiree);
  const nouvelle = changement.nouvelle;

  if (geste === "verifier-nouvelle") {
    if (!(await verifierCode(b, cleDeCode("nouvelle", utilisateur, nouvelle), code))) return refus(400, TC.erreurCode);
    // Une autre adresse posée pendant la vérification (une requête « nouvelle » en même temps) : celle-ci ne vaut plus.
    if (!(await nouvelleVerifiee(b, utilisateur, s.session.id, nouvelle))) return refus(409, TC.adresseExpiree);
    return repondre(200, { actuelle, nouvelle });
  }

  // Confirmer : les deux adresses vérifiées, et la preuve encore valable (elle a pu passer ses 10 minutes en chemin).
  if (!changement.nouvelleVerifiee) return refus(409, TC.adresseExpiree);
  if (!(await o.prouve())) return preuveAttendue();
  // Lu pendant le changement : les deux e-mails de la fin ne l'attendent pas.
  const themeFin = o.theme();
  const contexte = await auth().$context;
  const pris = await contexte.internalAdapter.findUserByEmail(nouvelle).catch(() => null);
  if (pris && pris.user.id !== utilisateur) return refus(409, TC.adresseIndisponible);
  if (o.ailleurs) {
    const r = await o.ailleurs.poser(nouvelle);
    if (r) return r;
  }
  try {
    await contexte.internalAdapter.updateUser(utilisateur, { email: nouvelle, emailVerified: true });
  } catch {
    // Le compte refuse (l'adresse prise entre-temps) : ailleurs reprend l'ancienne.
    await o.ailleurs?.reprendre(actuelle);
    return refus(409, TC.adresseIndisponible);
  }
  await finir(b, utilisateur);
  // Les autres sessions se ferment, comme après un changement de mot de passe.
  for (const autre of await contexte.internalAdapter.listSessions(utilisateur)) if (autre.id !== s.session.id) await contexte.internalAdapter.deleteSession(autre.token);
  await o.apres(actuelle, nouvelle);
  // « Votre e-mail a changé » à l'ancienne adresse, « Cet e-mail est celui de votre compte » à la nouvelle, ensemble.
  const quand = momentCourriel();
  const t = await themeFin;
  await Promise.all([
    envoyerSansBruit(actuelle, { id: "s-adresse", adresse: masquer(nouvelle), ...quand }, t),
    envoyerSansBruit(nouvelle, { id: "s-nouvelle", ...quand, lien: o.lien }, t),
  ]);
  // D3 (phase 6 de la base, lot 4) : la nouvelle adresse et les sessions fermées ne sont acquittées que recopiées, en
  // dernier ; les e-mails partent dans tous les cas (le changement est fait ici).
  if (!(await confirme())) return refus(503, TC.erreurGenerale);
  return repondre(200, { courriel: nouvelle });
}

/** Un e-mail envoyé ; false sur une panne, consignée sans l'adresse. */
async function envoyerSansBruit(a: string, donnees: DonneesCourriel, theme: ThemeCourriel): Promise<boolean> {
  try {
    await envoyerCourriel(a, donnees, theme);
    return true;
  } catch (e) {
    console.error("courriel du changement d'adresse :", e instanceof Error ? e.message : "panne");
    return false;
  }
}
