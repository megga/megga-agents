import { origineAdmise } from "@/lib/admin/garde";
import { auClone, auCloneFort, RefusPorte } from "@/lib/clone";
import { carte, type CarteLue, estLancement } from "@/lib/clone-validation";
import { idPhoto, idsPhotos } from "@/lib/clone-photos";
import { facteursDuTitulaire, preuvePlancher, titulaireDe } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { estRefusSansPreuve } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { connection } from "next/server";

// La file « À valider » (lot C4.1) : la lire, et répondre à une proposition (oui, modifier, retirer, non), ou valider en lot un genre
// d'action déjà sûr, pour les cartes que le titulaire a vues. Ses gestes partent au clic, à l'écran ; un engagement hors du
// plancher s'y confirme d'abord. Au plancher (payer, signer, supprimer... : auPlancherModele de la porte, que la carte dit),
// la porte exige une preuve de moins de 10 minutes (preuvePlancher : la clé d'accès ou le code de l'application ; pour un
// compte qui n'a ni l'une ni l'autre, le code reçu à son courriel) : la réponse le dit (preuve: true) avec les facteurs lus
// à l'instant, l'écran la demande, puis le geste repart.

const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });
const entier = (v: unknown) => (Number.isInteger(v) && (v as number) > 0 ? (v as number) : null);

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    return Response.json((await auClone<CarteLue[]>(t.lien.titulaire, "/a-valider")).map(carte), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("file à valider du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = (await jsonBorne(requete)) as { geste?: unknown; id?: unknown; corps?: unknown; photos?: unknown; photo?: unknown; domaine?: unknown; genre?: unknown; ids?: unknown; lancement?: unknown } | null;
  const groupee = c?.geste === "lot" || c?.geste === "lancement";
  try {
    if (c?.geste === "lot") {
      const ids = Array.isArray(c.ids) ? c.ids.map(entier) : [];
      const nom = (v: unknown) => typeof v === "string" && /^[a-z_]{1,40}$/.test(v);
      // La réponse à un visiteur (docs/pont-agent-clone.md) se lit avant de partir : jamais en lot.
      if (c.domaine === "entreprise" || !nom(c.domaine) || !nom(c.genre) || !ids.length || ids.length > 200 || ids.some((x) => x === null)) return refus(400, TC.erreurChamps);
      // Un lot attend derrière la tâche en cours du clone, puis fait chaque action : jusqu'à 80 secondes.
      const r = await auClone<{ valides?: unknown; ecartes?: unknown }>(t.lien.titulaire, "/a-valider/lot", { domaine: String(c.domaine), genre: String(c.genre), ids }, process.env, 80_000);
      const n = (v: unknown) => (Array.isArray(v) ? v.length : 0);
      return Response.json({ valides: n(r.valides), ecartes: n(r.ecartes) }, { headers: { "cache-control": "no-store" } });
    }
    // Les cartes d'un même lancement, vues : la porte revoit chacune et laisse en attente celles qui demandent un « oui » seul.
    if (c?.geste === "lancement") {
      const ids = Array.isArray(c.ids) ? c.ids.map(entier) : [];
      if (!estLancement(c.lancement) || !ids.length || ids.length > 200 || ids.some((x) => x === null)) return refus(400, TC.erreurChamps);
      const r = await auClone<{ valides?: unknown; ecartes?: unknown }>(t.lien.titulaire, "/a-valider/workflow", { workflow: c.lancement, ids }, process.env, 80_000);
      const n = (v: unknown) => (Array.isArray(v) ? v.length : 0);
      return Response.json({ valides: n(r.valides), ecartes: n(r.ecartes) }, { headers: { "cache-control": "no-store" } });
    }
    const id = entier(c?.id);
    if (!c || !id || (c.geste !== "oui" && c.geste !== "non" && c.geste !== "modifier" && c.geste !== "retirer")) return refus(400, TC.erreurChamps);
    // Des photos pour une annonce (lib/clone-photos.ts) : « oui » dit celles que le titulaire a vues, dans leur ordre ;
    // « modifier » garde celles-ci, dans cet ordre ; « retirer » ôte celle que le système de l'agence a refusée, sans rien envoyer.
    const photos = (c.geste === "oui" || c.geste === "modifier") && c.photos !== undefined ? idsPhotos(c.photos) : undefined;
    const photo = c.geste === "retirer" ? idPhoto(c.photo) : undefined;
    if (photos === null || photo === null) return refus(400, TC.erreurChamps);
    if (c.geste === "modifier" && !photos && (typeof c.corps !== "string" || !c.corps.trim())) return refus(400, TC.erreurChamps);
    const corps = photos ? { photos } : photo ? { photo } : c.geste === "modifier" ? { corps: String(c.corps).slice(0, 20000) } : {};
    const r = await auCloneFort<{ etat?: unknown; envoi?: unknown; part?: unknown }>(t.lien.titulaire, await preuvePlancher(t), `/a-valider/${id}`, { decision: c.geste, ...corps }, process.env, 60_000);
    // envoi (lot C4.2) : la ligne du journal d'un mail dans sa fenêtre d'annulation, pour l'annuler d'ici.
    const part = typeof r.part === "string" && !Number.isNaN(Date.parse(r.part)) ? { part: new Date(r.part).toISOString() } : {};
    const envoi = Number.isInteger(r.envoi) && (r.envoi as number) > 0 ? { envoi: r.envoi as number, ...part } : {};
    return Response.json({ etat: String(r.etat ?? ""), ...envoi }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    // Le lancement n'existe plus chez le clone.
    if (statut === 404 && c?.geste === "lancement") return refus(409, TC.dejaTraitee);
    // Le plancher : une preuve d'identité récente attendue (avant les autres refus).
    if (statut === 400 && e instanceof RefusPorte && !groupee && estRefusSansPreuve(e.message)) {
      const facteurs = await facteursDuTitulaire(t).catch(() => null);
      return Response.json({ erreur: TC.preuvePlancher, preuve: true, ...(facteurs ? { facteurs } : {}) }, { status: 403, headers: { "cache-control": "no-store" } });
    }
    // Un outil tiers (lots C4.6a et C4.6b du clone) : avant les refus des comptes, dont les mots se ressemblent.
    if (statut === 429 && e instanceof RefusPorte && /plafond d'outils/.test(e.message)) return refus(409, TC.plafondOutils);
    if (statut === 400 && e instanceof RefusPorte && /serveur d'outils : à rebrancher/.test(e.message)) return refus(409, TC.outilARebrancher);
    if (statut === 400 && e instanceof RefusPorte && /outil tiers en pause/.test(e.message)) return refus(409, TC.outilEnAttente);
    if (statut === 400 && e instanceof RefusPorte && /serveur d'outils : accès interdit/.test(e.message)) return refus(409, TC.outilInterdit);
    if (statut === 400 && e instanceof RefusPorte && /niveau strict/.test(e.message)) return refus(409, TC.outilsStrict);
    if (statut === 400 && e instanceof RefusPorte && /incertain : le serveur d'outils|serveur d'outils (: pas de réponse|injoignable|indisponible)/.test(e.message)) return refus(409, TC.outilSansReponse);
    if (statut === 400 && e instanceof RefusPorte && /outil tiers inconnu/.test(e.message)) return refus(409, TC.outilDisparu);
    // La réponse à un visiteur : répondue sur WhatsApp entre-temps, ou le lien éteint ; trop longue.
    if (statut === 400 && e instanceof RefusPorte && /^(question déjà close|pont éteint)/.test(e.message)) return refus(409, TC.dejaTraitee);
    if (statut === 400 && e instanceof RefusPorte && /^réponse trop longue/.test(e.message)) return refus(409, TC.reponseLongue);
    if (statut === 400 && e instanceof RefusPorte && /secret/.test(e.message)) return refus(400, TC.erreurSecret);
    if (statut === 400 && e instanceof RefusPorte && /expirée/.test(e.message)) return refus(409, TC.expiree);
    if (statut === 400 && e instanceof RefusPorte && /coupé par MEGGA/.test(e.message)) return refus(409, TC.cloneCoupe);
    // Le clone qui attend (lot 3 de l'audit, 3.5 ; « clone en attente : rien ne part ») : l'écran se relit, « Valider » éteint.
    if (statut === 400 && e instanceof RefusPorte && /clone en attente/.test(e.message)) return Response.json({ erreur: TC.erreurGenerale, attente: true }, { status: 409, headers: { "cache-control": "no-store" } });
    if (statut === 400 && e instanceof RefusPorte && /interdit par une règle/.test(e.message)) return refus(409, TC.regleInterdit);
    if (statut === 400 && e instanceof RefusPorte && /non autorisées/.test(e.message)) return refus(409, TC.actionsNonAutorisees);
    if (statut === 400 && e instanceof RefusPorte && /à rebrancher/.test(e.message)) return refus(409, TC.aRebrancher);
    if (statut === 400 && e instanceof RefusPorte && /^mail introuvable/.test(e.message)) return refus(409, TC.mailIntrouvable);
    // Une pièce du mail supprimée depuis, ou qui ne part plus (clone/src/titulaire/documents.ts, verifierPieces) : la proposition reste.
    if (statut === 400 && e instanceof RefusPorte && /^pièce jointe (introuvable|refusée)$/.test(e.message)) return refus(409, e.message.endsWith("introuvable") ? TC.pieces.disparues(1) : TC.pieces.refusee);
    if (statut === 400 && e instanceof RefusPorte && /en pause/.test(e.message)) return refus(409, TC.enPause);
    if (statut === 400 && e instanceof RefusPorte && /débranché/.test(e.message)) return refus(409, TC.compteDebranche);
    if (statut === 400 && e instanceof RefusPorte && /incertain|délai/.test(e.message)) return refus(409, TC.reponsePerdue);
    if (statut === 400 && e instanceof RefusPorte && !groupee && /déjà traitée|introuvable/.test(e.message)) return refus(409, TC.dejaTraitee);
    // L'envoi des photos avance déjà (un autre appareil, un second clic) : la carte relue le montre.
    if (statut === 409 && e instanceof RefusPorte && /^envoi en route/.test(e.message)) return refus(409, TC.envoiEnCours);
    // Les photos de la carte ont changé ailleurs depuis l'affichage : rien n'est parti, l'écran relit la file (`changees`).
    if (statut === 409 && e instanceof RefusPorte && /^photos changées/.test(e.message)) return Response.json({ erreur: TC.erreurGenerale, changees: true }, { status: 409, headers: { "cache-control": "no-store" } });
    // Un agent en pause ou archivé (lot M1 de la barre) : la proposition reste en attente ; `repos` dit lequel à l'écran.
    if (statut === 409 && e instanceof RefusPorte && /^agent (en pause|archivé) : rien ne part$/.test(e.message))
      return Response.json({ erreur: TC.erreurGenerale, repos: e.message.startsWith("agent en pause") ? "pause" : "archive" }, { status: 409, headers: { "cache-control": "no-store" } });
    return refus(statut === 400 ? 409 : 503);
  }
}
