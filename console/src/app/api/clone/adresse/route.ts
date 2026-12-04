import { origineAdmise } from "@/lib/admin/garde";
import { auth, facteursDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { changerCourrielALaPorte, cloneDe, revoquerClone, RefusPorte, themeCourrielDuTitulaire } from "@/lib/clone";
import { contexteDe, noterActivite } from "@/lib/clone-activite";
import { actuelleVerifiee, changementDe, commencer, finir, masquer, nouvelleVerifiee, poserNouvelle } from "@/lib/clone-adresse";
import { cleDeCode, demandePermise, nouveauCode, verifierCode } from "@/lib/clone-code";
import { sessionDuCompte } from "@/lib/clone-session";
import { confirme } from "@/lib/donnees/recopie";
import { envoyerCourriel, lienEspace, momentCourriel } from "@/lib/courriel-modele";
import type { ThemeCourriel } from "@/lib/clone-theme";
import type { DonneesCourriel } from "@/lib/courriels-gabarit";
import { recente } from "@/lib/preuve";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";

// Changer le courriel d'un clone (docs/clone-agent/24, décisions de Julien et de Thomas du 26.11.2026), geste par geste :
// - « actuelle » : un code part à l'adresse actuelle. Un compte qui a une clé d'accès ou l'application donne d'abord sa preuve
//   d'identité (403 avec preuve: true) ; pour un compte sans l'une ni l'autre, ce code est la preuve.
// - « verifier-actuelle » : le code de l'adresse actuelle.
// - « nouvelle » : la nouvelle adresse ; un code y part. Qu'elle ait déjà un compte ou non, la réponse est la même : rien ne
//   dit ici si une adresse est inscrite.
// - « verifier-nouvelle » : le code de la nouvelle adresse.
// - « confirmer » : la porte d'abord (l'annuaire, où l'adresse reste unique, puis l'instance), puis le compte ; si le compte
//   refuse, la porte reprend l'ancienne adresse. Puis les autres sessions se ferment, celles de la porte aussi ; un e-mail
//   prévient l'ancienne adresse (s-adresse), un autre la nouvelle (s-nouvelle).
// Tout se fait dans la même session, en 15 minutes au plus (lib/clone-adresse.ts). Les codes suivent les règles de celui de
// l'inscription (lib/clone-code.ts), chacun lié au compte et à son adresse. Le code perdu à l'ancienne adresse n'a pas de
// remplaçant : sans elle, le changement passe par MEGGA (décision de Thomas du 26.11.2026).

const COURRIEL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const GESTES = ["actuelle", "verifier-actuelle", "nouvelle", "verifier-nouvelle", "confirmer"] as const;
type Geste = (typeof GESTES)[number];

const repondre = (statut: number, corps?: unknown) =>
  corps === undefined ? new Response(null, { status: statut, headers: { "cache-control": "no-store" } }) : Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });
const refus = (statut: number, erreur: string) => repondre(statut, { erreur });

type Session = { user: { id: string; email: string }; session: { id: string; token: string; preuveLe?: unknown; forteLe?: unknown } };

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  const s = (await sessionDuCompte(requete)) as Session | null;
  const b = await pret();
  const lien = s ? await cloneDe(b, s.user.id) : undefined;
  if (!s || !lien) return refus(401, TC.erreurGenerale);
  const c = (await requete.json().catch(() => null)) as { geste?: unknown; code?: unknown; courriel?: unknown } | null;
  const geste = GESTES.find((g) => g === c?.geste) as Geste | undefined;
  if (!geste) return refus(400, TC.erreurChamps);
  const utilisateur = s.user.id;
  const actuelle = s.user.email.toLowerCase();
  const ip = requete.headers.get("x-forwarded-for")?.split(",")[0].trim() || "inconnue";
  // Le thème des e-mails du compte (2 secondes au plus, clair sinon).
  const theme = () => themeCourrielDuTitulaire(lien.titulaire);

  // La preuve d'identité de moins de 10 minutes, pour un compte qui a une clé d'accès ou l'application (lib/preuve.ts).
  const prouve = async () => {
    const f = await facteursDe(b, utilisateur);
    return (!f.cle && !f.code) || recente(s.session.preuveLe) || recente(s.session.forteLe);
  };
  const preuveAttendue = () => repondre(403, { erreur: T.preuveAttendue, preuve: true });

  if (geste === "actuelle") {
    if (!(await prouve())) return preuveAttendue();
    if (!(await demandePermise(b, ip, actuelle))) return refus(429, TC.erreurTropDeDemandes);
    await commencer(b, utilisateur, s.session.id);
    const code = await nouveauCode(b, cleDeCode("actuelle", utilisateur, actuelle));
    return (await envoyerSansBruit(actuelle, { id: "c-adresse", code }, await theme())) ? repondre(204) : refus(503, TC.erreurGenerale);
  }

  const changement = await changementDe(b, utilisateur, s.session.id);
  if (!changement) return refus(409, TC.adresseExpiree);
  const code = typeof c?.code === "string" ? c.code : "";

  if (geste === "verifier-actuelle") {
    if (!(await verifierCode(b, cleDeCode("actuelle", utilisateur, actuelle), code))) return refus(400, TC.erreurCode);
    await actuelleVerifiee(b, utilisateur);
    return repondre(204);
  }

  if (!changement.actuelle) return refus(409, TC.adresseExpiree);

  if (geste === "nouvelle") {
    const nouvelle = typeof c?.courriel === "string" ? c.courriel.trim().toLowerCase() : "";
    if (!COURRIEL.test(nouvelle)) return refus(400, TC.erreurChamps);
    if (nouvelle === actuelle) return refus(400, TC.adresseIdentique);
    if (!(await demandePermise(b, ip, nouvelle))) return refus(429, TC.erreurTropDeDemandes);
    await poserNouvelle(b, utilisateur, nouvelle);
    const n = await nouveauCode(b, cleDeCode("nouvelle", utilisateur, nouvelle));
    return (await envoyerSansBruit(nouvelle, { id: "c-nouvelle", code: n }, await theme())) ? repondre(204) : refus(503, TC.erreurGenerale);
  }

  if (!changement.nouvelle) return refus(409, TC.adresseExpiree);
  const nouvelle = changement.nouvelle;

  if (geste === "verifier-nouvelle") {
    if (!(await verifierCode(b, cleDeCode("nouvelle", utilisateur, nouvelle), code))) return refus(400, TC.erreurCode);
    await nouvelleVerifiee(b, utilisateur);
    return repondre(200, { actuelle, nouvelle });
  }

  // Confirmer : les deux adresses vérifiées, et la preuve encore valable (elle a pu passer ses 10 minutes en chemin).
  if (!changement.nouvelleVerifiee) return refus(409, TC.adresseExpiree);
  if (!(await prouve())) return preuveAttendue();
  // Lu pendant le changement : les deux e-mails de la fin ne l'attendent pas.
  const themeFin = theme();
  const contexte = await auth().$context;
  const pris = await contexte.internalAdapter.findUserByEmail(nouvelle).catch(() => null);
  if (pris && pris.user.id !== utilisateur) return refus(409, TC.adresseIndisponible);
  try {
    await changerCourrielALaPorte(lien.titulaire, nouvelle);
  } catch (e) {
    if (e instanceof RefusPorte && e.statut === 409) return refus(409, TC.adresseIndisponible);
    console.error("changement d'adresse à la porte :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503, TC.erreurGenerale);
  }
  try {
    await contexte.internalAdapter.updateUser(utilisateur, { email: nouvelle, emailVerified: true });
  } catch {
    // Le compte refuse (l'adresse prise entre-temps) : la porte reprend l'ancienne. Si elle ne répond pas, c'est à reprendre
    // à la main : le journal le dit.
    await changerCourrielALaPorte(lien.titulaire, actuelle).catch(() => console.error("adresse à reprendre à la porte :", lien.titulaire));
    return refus(409, TC.adresseIndisponible);
  }
  await finir(b, utilisateur);
  // Les autres sessions se ferment, comme après un changement de mot de passe ; celles de la porte aussi.
  for (const autre of await contexte.internalAdapter.listSessions(utilisateur)) if (autre.id !== s.session.id) await contexte.internalAdapter.deleteSession(autre.token);
  await revoquerClone(b, utilisateur);
  await noterActivite(b, utilisateur, "courriel", contexteDe(requete.headers));
  // « Votre e-mail a changé » à l'ancienne adresse, « Cet e-mail est celui de votre compte » à la nouvelle, ensemble.
  const quand = momentCourriel();
  const t = await themeFin;
  await Promise.all([
    envoyerSansBruit(actuelle, { id: "s-adresse", adresse: masquer(nouvelle), ...quand }, t),
    envoyerSansBruit(nouvelle, { id: "s-nouvelle", ...quand, lien: lienEspace("/clone") }, t),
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
