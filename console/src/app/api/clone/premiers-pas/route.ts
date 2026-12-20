import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { avatarValide, choixPourLaPorte, etapeDuChamp, lireChoixPortrait, lireConstruction, lireMissions, lireReponses, pourLaPorte } from "@/lib/clone-premiers-pas";
import { specialiste } from "@/lib/clone-specialistes";
import { titulaireDuCompte } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";
import { connection } from "next/server";

// L'onboarding du clone (lot 6) et la porte : « Créer mon clone » envoie les réponses gardées dans le navigateur, en une fois
// (POST /accueil/reponses, et l'avatar avant elles), puis l'écran 7 suit la construction (GET /accueil). Contrat écrit pour
// Thomas le 30.11.2026 ; tout ce qui revient de la porte est relu champ par champ avant d'aller au navigateur.

const SANS_CACHE = { "cache-control": "no-store" };
/** Les réponses et l'avatar (400 Ko au plus, en base64) : un envoi plus lourd n'est pas lu. */
const POIDS_MAX = 600_000;
const refus = (statut: number, erreur: string = TC.erreurGenerale, etape?: string) =>
  Response.json(etape ? { erreur, etape } : { erreur }, { status: statut, headers: SANS_CACHE });

export type EtatPremiersPas = { termine: boolean; construction: ReturnType<typeof lireConstruction>; missions: ReturnType<typeof lireMissions> };

/** Où en est la construction du clone, telle que l'écran 7 la montre. */
async function etat(titulaire: string): Promise<EtatPremiersPas> {
  const a = await auClone<Record<string, unknown>>(titulaire, "/accueil");
  return { termine: a.termine === true, construction: lireConstruction(a.construction), missions: lireMissions(a.missions) };
}

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDuCompte(requete);
  if (!t) return refus(401);
  try {
    return Response.json(await etat(t.lien.titulaire), { headers: SANS_CACHE });
  } catch (e) {
    console.error("construction du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  // Les réponses d'un onglet ouvert pour un autre compte (déconnecté, puis un autre connecté ailleurs) ne vont jamais à ce clone.
  const t = await titulaireDuCompte(requete, true);
  if (!t) return refus(401);
  if (Number(requete.headers.get("content-length") ?? 0) > POIDS_MAX) return refus(413, TC.erreurChamps);
  const texte = await requete.text().catch(() => "");
  if (texte.length > POIDS_MAX) return refus(413, TC.erreurChamps);
  const c = (() => {
    try {
      return JSON.parse(texte) as { reponses?: unknown; avatar?: unknown; portrait?: unknown } | null;
    } catch {
      return null;
    }
  })();
  if (!c || !c.reponses || typeof c.reponses !== "object") return refus(400, TC.erreurChamps);
  // Les réponses relues comme le navigateur les relit : seulement des valeurs permises.
  const r = lireReponses(JSON.stringify(c.reponses));
  // Sans clone choisi, ou avec un prénom que la porte refuserait : rien ne part, l'écran du clone (ou de l'avatar) reprend.
  const porte = pourLaPorte(r);
  const avecAvatar = !!r.clone && "avatar" in r.clone;
  if (!porte) return refus(400, TC.erreurChamps, avecAvatar ? "avatar" : "clone");
  if (avecAvatar && !avatarValide(c.avatar)) return refus(400, TC.premiersPas.formatRefuse, "avatar");
  // Les choix du Portrait (lot O5b), relus : des rangs et des spécialistes du catalogue, jamais le texte d'une tâche. Illisibles,
  // ils ne partent pas ; la porte n'a alors rien à vérifier.
  const choix = c.portrait === undefined ? null : lireChoixPortrait(c.portrait, (id) => !!specialiste(id));
  // pris : ces réponses-ci sont parties au clone. Sinon, un autre onglet ou un autre appareil l'a construit avant : l'écran
  // montre le clone de la porte, pas le choix de ce navigateur.
  let pris = false;
  let enCause: "etat" | "avatar" | "reponses" = "etat";
  try {
    // Déjà construit (un deuxième onglet, un autre appareil) : rien ne repart, ni l'avatar ni les réponses.
    const avant = await etat(t.lien.titulaire);
    if (avant.construction || avant.termine) return Response.json({ ...avant, pris }, { headers: SANS_CACHE });
    if (avecAvatar) {
      enCause = "avatar";
      const [entete, base64] = (c.avatar as string).split(",");
      await auClone(t.lien.titulaire, "/profil/avatar", { image: base64, type: entete.slice(5, entete.indexOf(";")) }, process.env, 20_000, "PUT");
    }
    enCause = "reponses";
    // La forme K (contrat O3) : ni corvées ni écriture, quoi que le navigateur envoie.
    await auClone(t.lien.titulaire, "/accueil/reponses", choix ? { ...porte, portrait: choixPourLaPorte(choix) } : porte);
    pris = true;
  } catch (e) {
    // Le Portrait n'est plus celui que la porte garde (une autre clé), ou ses choix n'y sont plus (un rang, un spécialiste) :
    // rien n'est parti, l'écran 7 relance le calcul.
    if (enCause === "reponses" && e instanceof RefusPorte && ((e.statut === 409 && e.code === "portrait_perime") || (e.statut === 400 && e.champ === "portrait")))
      return Response.json({ erreur: TC.erreurGenerale, code: "portrait_perime" }, { status: 409, headers: SANS_CACHE });
    // Déjà envoyées (un deuxième clic, un autre onglet) : la construction suit son cours, l'écran la relit.
    if (!(e instanceof RefusPorte && e.statut === 409)) {
      console.error("réponses de l'onboarding :", e instanceof RefusPorte ? e.statut : "panne");
      if (!(e instanceof RefusPorte && e.statut === 400) || enCause === "etat") return refus(503);
      // Un refus : la question en cause, pour y revenir (l'image, ou le champ que la porte nomme ; le clone d'un avatar, à
      // son écran, où sont l'image et le prénom).
      if (enCause === "avatar") return refus(400, TC.premiersPas.formatRefuse, "avatar");
      const etape = etapeDuChamp(e.champ);
      return refus(400, /secret/.test(e.message) ? TC.erreurSecret : TC.erreurChamps, etape === "clone" && avecAvatar ? "avatar" : etape);
    }
  }
  try {
    return Response.json({ ...(await etat(t.lien.titulaire)), pris }, { headers: SANS_CACHE });
  } catch {
    return refus(503);
  }
}
