import { origineAdmise } from "@/lib/admin/garde";
import { auClone, auCloneFort, RefusPorte } from "@/lib/clone";
import { adresseStripe, estEtat, estOffre, estRythme, usageDe, usageLisible } from "@/lib/clone-paiement";
import { facteursDuTitulaire, preuvePlancher, titulaireDe } from "@/lib/clone-session";
import { lireJson } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";

// Les gestes du paiement (lot 3 de l'audit ; docs/clone-agent/26-paiement.md), au nom du titulaire :
// - commencer : la page de paiement de Stripe (l'essai, ou l'offre tout de suite) ;
// - retour : le retour de cette page, l'abonnement relu tout de suite ;
// - maintenant : « Commencer maintenant », l'essai fini, le mois payé avec la carte enregistrée ;
// - portail : le portail de Stripe (la carte, les factures, changer d'offre, résilier) ;
// - facture : la facture à payer d'un impayé ;
// - credits : acheter des crédits avec la carte de l'abonnement (Q3), sous la clé que l'écran donne à sa fenêtre d'achat (un
//   double clic ou un nouvel essai retombe sur le même achat) ;
// - usage : continuer à l'usage, l'allumer ou l'éteindre, et le plafond du mois (dans la devise ; null : aucun).
// « maintenant », « portail », « credits » et « usage » (l'allumer, relever ou retirer le plafond) demandent une preuve
// d'identité récente (la porte l'exige, Q6 de l'audit) : sans elle, la réponse le dit (preuve: true), avec les facteurs du
// compte, comme au plancher d'À valider. Les adresses rendues ne mènent qu'aux pages de Stripe (lib/clone-paiement.ts,
// adresseStripe).

const GESTES = new Set(["commencer", "retour", "maintenant", "portail", "facture", "credits", "usage"]);
const SANS_CACHE = { "cache-control": "no-store" };
const refus = (statut: number, erreur: string = TC.erreurGenerale, extra: Record<string, unknown> = {}) => Response.json({ erreur, ...extra }, { status: statut, headers: SANS_CACHE });
/** La clé d'un achat : celle que la porte admet (16 à 80 lettres, chiffres, « - » ou « _ »). */
const CLE = /^[\w-]{16,80}$/;
/** Des crédits ou un plafond : un entier positif raisonnable ; la porte dit lesquels valent. */
const positif = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0 && v <= 100_000;

export async function POST(requete: Request, { params }: RouteContext<"/api/clone/paiement/[geste]">): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const { geste } = await params;
  if (!GESTES.has(geste)) return refus(404);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  // « maintenant », « portail » et « facture » partent sans corps ; trop lourd, il est refusé pour tous les gestes.
  const lu = await lireJson(requete);
  if (lu === "trop") return refus(400, TC.erreurChamps);
  const c = (lu?.corps ?? {}) as Record<string, unknown>;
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
    if (geste === "credits") {
      if (!positif(c.credits) || typeof c.cle !== "string" || !CLE.test(c.cle)) return refus(400, TC.erreurChamps);
      await auCloneFort<unknown>(titulaire, await preuvePlancher(t), "/paiement/credits", { credits: c.credits, cle: c.cle, tout_de_suite: c.tout_de_suite === true });
      // L'écran relit l'abonnement (GET /api/clone/paiement) : les crédits achetés y sont.
      return Response.json({ fait: true }, { headers: SANS_CACHE });
    }
    if (geste === "usage") {
      const actif = typeof c.actif === "boolean" ? c.actif : undefined;
      const plafond = c.plafond === null ? null : positif(c.plafond) ? c.plafond : undefined;
      // Un champ donné mais illisible, ou rien à régler : refusé avant la porte.
      if ((c.actif !== undefined && actif === undefined) || (c.plafond !== undefined && plafond === undefined) || (actif === undefined && plafond === undefined)) return refus(400, TC.erreurChamps);
      const corps = { ...(actif !== undefined ? { actif } : {}), ...(plafond !== undefined ? { plafond } : {}) };
      const r = await auCloneFort<{ usage?: unknown }>(titulaire, await preuvePlancher(t), "/paiement/usage", corps, process.env, 20_000, "PUT");
      // Un usage illisible n'est pas relu en « Aucun » : null, et l'écran relit l'abonnement.
      return Response.json({ usage: usageLisible(r.usage) ? usageDe(r.usage) : null }, { headers: SANS_CACHE });
    }
    const r = await auClone<{ url?: unknown }>(titulaire, "/paiement/facture", {});
    const url = adresseStripe(r.url);
    return url ? Response.json({ url }, { headers: SANS_CACHE }) : refus(502);
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    // Une preuve d'identité récente attendue (« maintenant », « portail », « credits », « usage »).
    if (statut === 403 && e instanceof RefusPorte && /preuve/.test(e.message)) {
      const facteurs = await facteursDuTitulaire(t).catch(() => null);
      return refus(403, TC.preuvePlancher, { preuve: true, ...(facteurs ? { facteurs } : {}) });
    }
    // La carte de l'abonnement refusée (un achat de crédits) : rien n'a été pris.
    if (statut === 402) return refus(402, TC.forfait.paiementRefuse);
    // Hors de Suisse et sans essai : la demande de commencer tout de suite manque.
    if (statut === 400 && e instanceof RefusPorte && e.champ === "tout_de_suite") return refus(400, TC.erreurChamps, { champ: "tout_de_suite" });
    if (statut === 400) return refus(400, TC.erreurChamps);
    // Déjà en cours (un autre onglet a payé), aucune facture à payer, plus d'abonnement, paiement fermé : l'écran se relit.
    if (statut === 409 || statut === 404) return refus(409);
    console.error(`paiement du clone, ${geste} :`, statut);
    // Un achat de crédits en panne sans rien de prélevé : l'écran peut repartir avec une autre clé.
    if (statut === 502 && e instanceof RefusPorte && e.rienPreleve) return refus(502, TC.erreurGenerale, { rien_preleve: true });
    return refus(statut === 502 ? 502 : 503);
  }
}
