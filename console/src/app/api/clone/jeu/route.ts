import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { etatJeu, tourJeu } from "@/lib/clone-accueil";
import { titulaireDe } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";
import { connection } from "next/server";

// Le jeu « Qui a écrit ça ? » (lot C3.5) : commencer une partie, préparer le tour suivant, dire laquelle est la sienne, puis,
// la sienne reconnue, ce qui cloche dans l'autre. Il se joue dans l'écran Apprendre.

const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });
const RAISONS = ["compte", "aucun", "panne", "pause", "plafond", "limite"];
const raison = (r: unknown) => (RAISONS.includes(String(r)) ? { raison: String(r) } : {});

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    return Response.json(etatJeu(await auClone<unknown>(t.lien.titulaire, "/jeu")), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("jeu du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = (await jsonBorne(requete)) as { geste?: unknown; tour?: unknown; choix?: unknown; remarque?: unknown } | null;
  const ok = (corps: unknown) => Response.json(corps, { headers: { "cache-control": "no-store" } });
  try {
    if (c?.geste === "commencer") {
      // Jusqu'à vingt fils relus chez Gmail : jusqu'à 80 secondes, sous la limite des relais devant la console.
      const r = await auClone<{ tours?: unknown; raison?: unknown }>(t.lien.titulaire, "/jeu", {}, process.env, 80_000);
      return ok({ tours: Number(r.tours) || 0, ...raison(r.raison) });
    }
    if (c?.geste === "tour") {
      // Une réponse écrite par le clone : jusqu'à 80 secondes. Une seconde demande attend la première, à la porte, et
      // reçoit le même tour.
      const r = await auClone<{ tour?: unknown; raison?: unknown }>(t.lien.titulaire, "/jeu/tour", {}, process.env, 80_000);
      return ok({ tour: tourJeu(r.tour), ...raison(r.raison) });
    }
    if (c?.geste === "remarque") {
      // Ce qui cloche dans l'autre, dit après le verdict d'un tour reconnu (l'écran Apprendre) : une fois par tour.
      const id = Number(c.tour);
      const remarque = typeof c.remarque === "string" ? c.remarque.trim().slice(0, 300) : "";
      if (!Number.isInteger(id) || id <= 0 || !remarque) return refus(400, TC.erreurChamps);
      const r = await auClone<{ retenue?: unknown }>(t.lien.titulaire, "/jeu/remarque", { tour: id, remarque });
      return ok({ retenue: r.retenue === true });
    }
    const tour = Number(c?.tour);
    if (c?.geste !== "repondre" || !Number.isInteger(tour) || tour <= 0 || (c.choix !== "a" && c.choix !== "b")) return refus(400, TC.erreurChamps);
    const remarque = typeof c.remarque === "string" && c.remarque.trim() ? { remarque: c.remarque.trim().slice(0, 300) } : {};
    const r = await auClone<{ juste?: unknown; vrai?: unknown; finie?: unknown }>(t.lien.titulaire, "/jeu/repondre", { tour, choix: c.choix, ...remarque });
    return ok({ juste: r.juste === true, vrai: r.vrai === "b" ? "b" : "a", finie: r.finie === true });
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    if (statut === 400 && e instanceof RefusPorte && /secret/.test(e.message)) return refus(400, TC.erreurSecret);
    // Un tour déjà répondu (une réponse perdue en route, un autre onglet) : l'écran relit et passe au suivant.
    if (statut === 400 && e instanceof RefusPorte && /tour introuvable/.test(e.message)) return refus(409);
    return refus(statut === 400 ? 400 : 503);
  }
}
