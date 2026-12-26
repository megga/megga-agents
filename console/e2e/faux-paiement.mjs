// Le paiement en mode test, simulé pour les parcours de bout en bout (onboarding K, lot O6) : un relais entre la console et la
// porte locale du clone (clone/e2e, 127.0.0.1:8787), qui laisse tout passer tel quel, sauf le paiement des titulaires désignés
// par le parcours (POST /__paiement/testeur avec leur adresse, avant l'inscription). Pour eux seuls : GET /paiement rend le
// paiement de test ouvert, sans abonnement ; POST /paiement/commencer rend une page de paiement de Stripe que le navigateur du
// parcours intercepte (jamais chargée) ; POST /paiement/retour ouvre l'essai. Aucun appel à Stripe, aucune clé : la porte garde
// son paiement coupé, rien n'en sort de cette machine, rien n'est gardé après l'essai.
import { request as envoyer, createServer } from "node:http";

const PORT = Number(process.env.FAUX_PAIEMENT_PORT || 8786);
const PORTE = new URL(process.env.FAUX_PAIEMENT_PORTE || "http://127.0.0.1:8787");
const JOUR = 86_400_000;
const FIN_ESSAI = Date.UTC(2031, 2, 15, 12);

/** Les adresses désignées par le parcours ; leurs titulaires (lus à la naissance) ; les sessions de la porte de ces titulaires. */
const testeurs = new Set();
const titulaires = new Map();
const jetons = new Map();

const lire = (flux) =>
  new Promise((ok, ko) => {
    const morceaux = [];
    flux.on("data", (m) => morceaux.push(m));
    flux.on("end", () => ok(Buffer.concat(morceaux)));
    flux.on("error", ko);
  });
const json = (reponse, statut, corps) => {
  reponse.writeHead(statut, { "content-type": "application/json", "cache-control": "no-store" });
  reponse.end(JSON.stringify(corps));
};
const objet = (b) => {
  try {
    const x = JSON.parse(b.toString() || "{}");
    return x && typeof x === "object" ? x : {};
  } catch {
    return {};
  }
};

/** Ce que la porte rendrait (GET /paiement, contrat du lot 3) pour un titulaire du paiement de test. */
function paiement(t) {
  const essai = t.etat === "essai";
  return {
    paiement: "test",
    etat: t.etat,
    offre: essai ? t.offre : null,
    rythme: essai ? t.rythme : null,
    devise: "eur",
    essaiPossible: !essai,
    renonciation: true,
    prix: { plus: { mois: 2000, an: 19900 }, pro: { mois: 10000, an: 99000 }, ultra: { mois: 20000, an: 199000 } },
    // Les dates de l'essai, que la porte calcule : ici un jour fixe, loin de l'horloge du navigateur, pour que l'essai de bout
    // en bout voie l'écran les prendre de la porte (le 15.03.2031 à midi, le rappel 3 jours avant).
    essai: { jours: 14, credits: 50, ...(essai ? {} : { fin: FIN_ESSAI, rappel: FIN_ESSAI - 3 * JOUR }) },
    finEssai: essai ? t.depuis + 14 * JOUR : null,
    fin: null,
    arret: null,
    impayeLe: null,
    attente: essai ? null : "abonnement",
    credits: essai ? { inclus: 50, reste: 50 } : { inclus: 0, reste: 0 },
    usage: { actif: false, plafond: null, credits: 0, montant: 0 },
    achetes: 0,
    prixCredit: null,
    paquets: [],
    plafonds: [],
    periodeFin: essai ? t.depuis + 14 * JOUR : null,
  };
}

/** Le relais tel quel vers la porte ; avec `corps` (déjà lu), la réponse est rendue lue pour être regardée (demandée sans compression). */
function relayer(requete, reponse, corps) {
  return new Promise((ok) => {
    const sortie = envoyer(
      { hostname: PORTE.hostname, port: PORTE.port, path: requete.url, method: requete.method, headers: { ...requete.headers, host: PORTE.host, ...(corps === undefined ? {} : { "accept-encoding": "identity" }) } },
      async (r) => {
        if (corps === undefined) {
          reponse.writeHead(r.statusCode ?? 502, r.headers);
          r.pipe(reponse);
          r.on("end", () => ok(null));
          return;
        }
        const b = await lire(r);
        reponse.writeHead(r.statusCode ?? 502, r.headers);
        reponse.end(b);
        ok({ statut: r.statusCode ?? 502, corps: objet(b) });
      },
    );
    sortie.on("error", () => {
      if (!reponse.headersSent) json(reponse, 502, { erreur: "porte injoignable" });
      else reponse.destroy();
      ok(null);
    });
    if (corps === undefined) requete.pipe(sortie);
    else sortie.end(corps);
  });
}

createServer(async (requete, reponse) => {
  const url = new URL(requete.url ?? "/", `http://127.0.0.1:${PORT}`);
  const chemin = url.pathname;
  if (chemin === "/__paiement/sante") return json(reponse, 200, { ok: true });
  if (requete.method === "POST" && chemin === "/__paiement/testeur") {
    const c = objet(await lire(requete));
    if (typeof c.courriel !== "string") return json(reponse, 400, { erreur: "courriel attendu" });
    testeurs.add(c.courriel.toLowerCase());
    return json(reponse, 200, { ok: true });
  }
  if (requete.method === "GET" && chemin === "/__paiement/etat") {
    const courriel = (url.searchParams.get("courriel") ?? "").toLowerCase();
    const t = [...titulaires.values()].find((x) => x.courriel === courriel);
    return json(reponse, 200, { etat: t?.etat ?? null, retours: t?.retours ?? 0 });
  }
  // La naissance : le titulaire d'une adresse désignée.
  if (requete.method === "POST" && chemin === "/interne/titulaires") {
    const b = await lire(requete);
    const courriel = String(objet(b).courriel ?? "").toLowerCase();
    const r = await relayer(requete, reponse, b);
    if (r && r.statut < 300 && typeof r.corps.titulaire === "string" && testeurs.has(courriel) && !titulaires.has(r.corps.titulaire))
      titulaires.set(r.corps.titulaire, { courriel, etat: "sans", offre: null, rythme: null, voulue: null, depuis: 0, retours: 0 });
    return;
  }
  // Une session de la porte (simple ou prouvée) : celle d'un titulaire désigné est reconnue ensuite.
  if (requete.method === "POST" && chemin === "/interne/session") {
    const b = await lire(requete);
    const titulaire = objet(b).titulaire;
    const r = await relayer(requete, reponse, b);
    if (r && r.statut < 300 && typeof r.corps.jeton === "string" && titulaires.has(titulaire)) jetons.set(r.corps.jeton, titulaire);
    return;
  }
  const jeton = (requete.headers.authorization ?? "").replace(/^Bearer /, "");
  const t = titulaires.get(jetons.get(jeton));
  if (t && requete.method === "GET" && chemin === "/paiement") return json(reponse, 200, paiement(t));
  if (t && requete.method === "POST" && chemin === "/paiement/commencer") {
    const c = objet(await lire(requete));
    if (t.etat !== "sans") return json(reponse, 409, { erreur: "abonnement déjà en cours" });
    t.voulue = { offre: c.offre, rythme: c.rythme };
    return json(reponse, 200, { url: `https://checkout.stripe.com/c/pay/cs_test_e2e_${Date.now()}`, essai: true });
  }
  if (t && requete.method === "POST" && chemin === "/paiement/retour") {
    const c = objet(await lire(requete));
    t.retours++;
    if (typeof c.session === "string" && c.session.startsWith("cs_test_e2e_") && t.voulue) {
      Object.assign(t, { etat: "essai", offre: t.voulue.offre, rythme: t.voulue.rythme, depuis: Date.now() });
    }
    return json(reponse, 200, { etat: t.etat });
  }
  await relayer(requete, reponse);
}).listen(PORT, "127.0.0.1");
