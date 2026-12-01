import { origineAdmise } from "@/lib/admin/garde";
import { auClone, auCloneFort, RefusPorte } from "@/lib/clone";
import { adresseStripe, estEtat, estOffre, estRythme } from "@/lib/clone-paiement";
import { facteursDuTitulaire, preuvePlancher, titulaireDe } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";

// Les gestes du paiement (lot 3 de l'audit ; docs/clone-agent/26-paiement.md), au nom du titulaire :
// - commencer : la page de paiement de Stripe (l'essai, ou l'offre tout de suite) ;
// - retour : le retour de cette page, l'abonnement relu tout de suite ;
// - maintenant : « Commencer maintenant », l'essai fini, le mois payé avec la carte enregistrée ;
// - portail : le portail de Stripe (la carte, les factures, changer d'offre, résilier) ;
// - facture : la facture à payer d'un impayé.
// « maintenant » et « portail » demandent une preuve d'identité récente (la porte l'exige, Q6 de l'audit) : sans elle, la
// réponse le dit (preuve: true), avec les facteurs du compte, comme au plancher d'À valider. Les adresses rendues ne mènent
// qu'aux pages de Stripe (lib/clone-paiement.ts, adresseStripe).

const GESTES = new Set(["commencer", "retour", "maintenant", "portail", "facture"]);
const SANS_CACHE = { "cache-control": "no-store" };
const refus = (statut: number, erreur: string = TC.erreurGenerale, extra: Record<string, unknown> = {}) => Response.json({ erreur, ...extra }, { status: statut, headers: SANS_CACHE });

export async function POST(requete: Request, { params }: RouteContext<"/api/clone/paiement/[geste]">): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const { geste } = await params;
  if (!GESTES.has(geste)) return refus(404);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = ((await requete.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const titulaire = t.lien.titulaire;
  try {
    if (geste === "commencer") {
      if (!estOffre(c.offre) || !estRythme(c.rythme)) return refus(400, TC.erreurChamps);
      const r = await auClone<{ url?: unknown; essai?: unknown }>(titulaire, "/paiement/commencer", { offre: c.offre, rythme: c.rythme, tout_de_suite: c.tout_de_suite === true, depuis: c.depuis === "forfait" ? "forfait" : "essai" });
      const url = adresseStripe(r.url);
      // L'essai que la porte a vraiment ouvert : l'écran le compare à ce qu'il promettait (une place partie entre-temps).
      return url ? Response.json({ url, essai: r.essai === true }, { headers: SANS_CACHE }) : refus(502);
    }
    if (geste === "retour") {
      if (typeof c.session !== "string" || !/^cs_\w{1,200}$/.test(c.session)) return refus(400, TC.erreurChamps);
      const r = await auClone<{ etat?: unknown }>(titulaire, "/paiement/retour", { session: c.session });
      return Response.json({ etat: estEtat(r.etat) ? r.etat : "sans" }, { headers: SANS_CACHE });
    }
    if (geste === "maintenant") {
      const r = await auCloneFort<{ etat?: unknown }>(titulaire, await preuvePlancher(t), "/paiement/maintenant", {});
      return Response.json({ etat: estEtat(r.etat) ? r.etat : null }, { headers: SANS_CACHE });
    }
    if (geste === "portail") {
      const flux = c.flux === "carte" || c.flux === "resilier" || c.flux === "changer" ? c.flux : undefined;
      if (flux === "changer" && (!estOffre(c.offre) || !estRythme(c.rythme))) return refus(400, TC.erreurChamps);
      const r = await auCloneFort<{ url?: unknown }>(titulaire, await preuvePlancher(t), "/paiement/portail", flux ? { flux, ...(flux === "changer" ? { offre: c.offre, rythme: c.rythme } : {}) } : {});
      const url = adresseStripe(r.url);
      return url ? Response.json({ url }, { headers: SANS_CACHE }) : refus(502);
    }
    const r = await auClone<{ url?: unknown }>(titulaire, "/paiement/facture", {});
    const url = adresseStripe(r.url);
    return url ? Response.json({ url }, { headers: SANS_CACHE }) : refus(502);
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    // Une preuve d'identité récente attendue (« maintenant », « portail »).
    if (statut === 403 && e instanceof RefusPorte && /preuve/.test(e.message)) {
      const facteurs = await facteursDuTitulaire(t).catch(() => null);
      return refus(403, TC.preuvePlancher, { preuve: true, ...(facteurs ? { facteurs } : {}) });
    }
    // Hors de Suisse et sans essai : la demande de commencer tout de suite manque.
    if (statut === 400 && e instanceof RefusPorte && e.champ === "tout_de_suite") return refus(400, TC.erreurChamps, { champ: "tout_de_suite" });
    if (statut === 400) return refus(400, TC.erreurChamps);
    // Déjà en cours (un autre onglet a payé), aucune facture à payer, paiement fermé : l'écran se relit.
    if (statut === 409 || statut === 404) return refus(409);
    console.error(`paiement du clone, ${geste} :`, statut);
    return refus(statut === 502 ? 502 : 503);
  }
}
