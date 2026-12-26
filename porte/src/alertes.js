// Les alertes envoyées (20.11.2026). Toutes les 5 minutes, le déclencheur de la porte demande à l'atelier d'évaluer
// les règles (POST /atelier/alertes/evaluer) ; l'atelier envoie lui-même vers Slack et les adresses web, et confie les
// courriels à la porte (POST /admin/courriel), qui les envoie par Cloudflare Email Service (liaison COURRIEL).
// Un courriel ne porte que des chiffres et le nom d'une entreprise : jamais une conversation.
//
// Depuis le 02.12.2026, la porte rend les e-mails de l'atelier avec le gabarit commun de MEGGA Agent
// (clone/commun/courriels.ts, d'après la toile) : l'atelier envoie les valeurs ({ a, donnees, theme }), jamais du HTML.
// L'ancienne forme ({ a, sujet, texte }) reste acceptée, en texte seul : l'essai d'une destination, et un atelier pas
// encore redéployé.
import { rendreCourriel } from "../../clone/commun/courriels.ts";

const ADRESSE = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(\.[A-Za-z0-9-]{1,63})+$/;
const SUJET_MAX = 200;
const TEXTE_MAX = 4000;

// Les e-mails que l'atelier peut demander, et leurs champs : des nombres bornés, des lignes courtes, un lien vers l'espace
// des clients ou la console de MEGGA, rien d'autre. Un champ en trop, absent ou hors de ses bornes : refusé.
const LIGNE = (max) => (v) => typeof v === "string" && v.trim() !== "" && v.length <= max && !/[\u0000-\u001f\u007f\u2028\u2029]/.test(v);
const ENTIER = (max) => (v) => Number.isInteger(v) && v >= 0 && v <= max;
// Un chemin sans « // » ni segment « . » ou « .. » : le navigateur les ramènerait à une adresse qui sort du domaine.
const LIEN = (v) =>
  typeof v === "string" && v.length <= 300 && /^https:\/\/(app|console)\.megga\.ai(\/[A-Za-z0-9._~\/-]*)?$/.test(v) &&
  !/^https:\/\/[^/]+(\/.*)?(\/\/|\/\.{1,2}(\/|$))/.test(v);
const CODE = (v) => typeof v === "string" && /^[A-Z0-9-]{4,20}$/.test(v);
const ETATS_REGLE = new Set(["Alerte", "Avertissement", "Sans données", "Rétabli", "Rappel"]);
const CONVERSATIONS = ENTIER(100_000); // atelier/parrainage.py, Reglage
const PARRAINAGES = ENTIER(1000);
const CHAMPS = {
  "e-inscrit": { conversations: CONVERSATIONS, plein: (v) => v === true, lien: LIEN },
  "e-filleul": { conversations: CONVERSATIONS, code: CODE, lien: LIEN },
  "e-parrain": { conversations: CONVERSATIONS, recompenses: PARRAINAGES, plafond: PARRAINAGES, lien: LIEN },
  "e-plafond": { plafond: PARRAINAGES, lien: LIEN },
  "i-regle": {
    etat: (v) => ETATS_REGLE.has(v), regle: LIGNE(80), entreprise: LIGNE(80), mesure: LIGNE(80), valeur: LIGNE(40),
    seuil: LIGNE(60), periode: LIGNE(40), apercu: LIGNE(200), lien: LIEN,
  },
};
const FACULTATIFS = { "i-regle": new Set(["seuil"]), "e-inscrit": new Set(["plein"]) };
const THEMES = new Set(["clair", "sombre"]);

/** Les données d'un e-mail de l'atelier, vérifiées champ par champ ; null sinon. */
export function donneesValides(d) {
  if (!d || typeof d !== "object" || Array.isArray(d) || typeof d.id !== "string" || !Object.hasOwn(CHAMPS, d.id)) return null;
  const champs = CHAMPS[d.id];
  if (Object.keys(d).some((k) => k !== "id" && !Object.hasOwn(champs, k))) return null;
  const sortie = { id: d.id };
  for (const [k, valide] of Object.entries(champs)) {
    if (d[k] === undefined && FACULTATIFS[d.id]?.has(k)) continue;
    if (!valide(d[k])) return null;
    sortie[k] = d[k];
  }
  return sortie;
}

/**
 * Le corps d'un courriel de l'atelier, vérifié : { a, donnees, theme } (rendu par le gabarit), ou l'ancienne forme
 * { a, sujet, texte } (texte seul). Rend null sinon.
 */
export function courrielValide(corps) {
  const c = corps && typeof corps === "object" && !Array.isArray(corps) ? corps : {};
  const { a, sujet, texte } = c;
  if (typeof a !== "string" || !ADRESSE.test(a)) return null;
  if (c.donnees !== undefined) {
    if (Object.keys(c).some((k) => !["a", "donnees", "theme"].includes(k))) return null;
    const theme = c.theme ?? "clair";
    const donnees = THEMES.has(theme) ? donneesValides(c.donnees) : null;
    return donnees ? { a, donnees, theme } : null;
  }
  if (typeof sujet !== "string" || !sujet.trim() || sujet.length > SUJET_MAX || /[\r\n]/.test(sujet)) return null;
  if (typeof texte !== "string" || !texte.trim() || texte.length > TEXTE_MAX) return null;
  return { a, sujet, texte };
}

/** La typographie française : une espace insécable devant : ; ! ? et à l'intérieur des guillemets. */
export const francais = (t) =>
  t.replace(/[ \u00a0]*([:;!?»])/g, "\u00a0$1").replace(/«[ \u00a0]*/g, "«\u00a0").replace(/^\u00a0/, "");

/** Le message à confier à la liaison : rendu par le gabarit, ou l'ancienne forme en texte seul. Lève si le gabarit refuse. */
export function messageDuCourriel(corps) {
  if (corps.donnees) {
    const r = rendreCourriel(corps.donnees, { theme: corps.theme, destinataire: corps.a });
    return { subject: r.sujet, text: r.texte, html: r.html };
  }
  return { subject: corps.sujet, text: corps.texte.split("\n").map(francais).join("\n") };
}

/** POST /admin/courriel (jeton ADMIN_TOKEN, vérifié par l'appelant). */
export async function envoyerCourriel(requete, env) {
  if (!env.COURRIEL || !env.COURRIEL_DE) return Response.json({ erreur: "envoi de courriel non réglé" }, { status: 503 });
  let corps;
  try {
    corps = courrielValide(await requete.json());
  } catch {
    corps = null;
  }
  const refus = () => Response.json({ erreur: "courriel : a, puis donnees (un e-mail permis, des champs bornés) ou sujet et texte" }, { status: 400 });
  if (!corps) return refus();
  let message;
  try {
    message = messageDuCourriel(corps);
  } catch {
    console.error("courriel refusé par le gabarit :", corps.donnees?.id);
    return refus();
  }
  try {
    await env.COURRIEL.send({ to: corps.a, from: { email: env.COURRIEL_DE, name: "MEGGA" }, ...message });
    return Response.json({ envoye: true });
  } catch (e) {
    // Ni l'adresse ni le texte ne sont journalisés.
    console.error("courriel en échec :", String(e?.code ?? e?.name ?? "erreur").slice(0, 60));
    return Response.json({ erreur: "envoi refusé" }, { status: 502 });
  }
}

/** Le déclencheur : l'atelier évalue les règles. Un échec est journalisé, la prochaine passe réessaie. */
export async function evaluerAlertes(env, atelier) {
  if (!atelier || !env.ADMIN_TOKEN) return null;
  try {
    const r = await atelier.fetch(
      new Request("https://atelier/atelier/alertes/evaluer", { method: "POST", headers: { authorization: `Bearer ${env.ADMIN_TOKEN}` } }),
    );
    if (!r.ok) console.error("évaluation des alertes :", r.status);
    return r.status;
  } catch (e) {
    console.error("évaluation des alertes injoignable :", String(e?.message ?? e).slice(0, 120));
    return 0;
  }
}

// Le relais des alertes de l'atelier (question 24 du plan de la base chez Cloudflare ; R53). Les règles d'alerte de
// l'atelier ne lisent que les clients, et l'atelier ne peut pas se prévenir lui-même quand il est arrêté ou gelé. À chaque
// passe du déclencheur, l'objet de l'atelier (src/agent.js, Atelier.relayerAlertes) envoie donc lui-même un e-mail à
// MEGGA, à l'adresse posée par PUT /admin/atelier/relais, pour les alertes de sa base : une fois par genre tant qu'il
// reste en cours, puis quand il est levé. Un genre de plus, que sa mesure lève (ou une personne, en acquittant) :
// « injoignable », l'atelier sans réponse à son déclencheur depuis 15 minutes. L'objet répond même quand le conteneur est
// arrêté ou gelé ; s'il tombe lui-même, ou le déclencheur, rien ne part (une limite connue).
export const INJOIGNABLE = "injoignable";
export const INJOIGNABLE_MS = 15 * 60 * 1000;
// Une évaluation sans réponse après ce délai compte comme un échec du déclencheur (son relais n'attend pas plus).
export const EVALUATION_MAX_MS = 2 * 60 * 1000;
// Un envoi qui ne répond pas après ce délai compte comme refusé : le relais n'est jamais retenu par lui (relecture de la
// PR 284) ; il se reprend à la passe suivante (s'il était parti quand même, l'e-mail part deux fois).
export const ENVOI_MAX_MS = 30_000;
// Les pannes qui ne sont pas de la base : une requête transmise au conteneur en échec (« transmission ») se lève au
// démarrage suivant ; relayée, elle enverrait un e-mail à chaque va-et-vient. Si l'atelier ne répond plus, l'alerte
// « injoignable » le dit (relecture de la PR 284).
export const NON_RELAYEES = new Set(["transmission"]);

/** Une adresse e-mail bien formée, ou null. */
export const adresseValide = (a) => (typeof a === "string" && ADRESSE.test(a) ? a : null);

const deux = (n) => String(n).padStart(2, "0");
/** Une heure UTC lisible : « 30.11.2026, 14 h 05 UTC ». */
export function heureUtc(ms) {
  const d = new Date(ms);
  return `${deux(d.getUTCDate())}.${deux(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}, ${deux(d.getUTCHours())} h ${deux(d.getUTCMinutes())} UTC`;
}

// Les lignes du relais, en paires (genre, valeur) du gabarit, bornées comme l'était son texte : leur version texte
// (« genre : valeur ») tient dans LIGNES_MAX, le reste de l'e-mail (titre, bouton, pied) dans les 600 caractères restants.
const LIGNES_MAX = TEXTE_MAX - 600;
const tailleLigne = ([g, v]) => g.length + 3 + v.length + 1;

/**
 * Les données de l'e-mail d'un relais (gabarit, `i-relais`) : les alertes nouvelles (genre, message, heure), le gel s'il y
 * en a un, les genres levés depuis le dernier envoi, et le lien vers l'état de la base (`lien`). Des genres, des messages
 * techniques et des heures : jamais un contenu, une adresse ou un secret. Bornées : les alertes nouvelles qui n'y tiennent
 * plus sont comptées ; le gel et les levées y sont toujours (relecture de la PR 284).
 */
export function courrielDuRelais({ nouvelles = [], leves = [], gel = false } = {}, lien) {
  let sujet;
  if (nouvelles.length) sujet = nouvelles.every((a) => a.quoi === INJOIGNABLE) && !leves.length ? "Atelier : plus de réponse" : nouvelles.length > 1 ? "Atelier : alertes de la base" : "Atelier : alerte de la base";
  else sujet = leves.length === 1 && leves[0] === INJOIGNABLE ? "Atelier : de nouveau joignable" : leves.length > 1 ? "Atelier : alertes levées" : "Atelier : alerte levée";
  const fin = [...(gel ? [["Atelier", "Gelé"]] : []), ...leves.slice(0, 40).map((q) => ["Levée", String(q).slice(0, 60)])];
  const lignes = [];
  let place = LIGNES_MAX - fin.reduce((n, l) => n + tailleLigne(l), 0) - 30; // 30 : la ligne des alertes en trop
  let restantes = nouvelles.length;
  for (const a of nouvelles) {
    const l = [String(a.quoi).slice(0, 60), `${String(a.message ?? "").slice(0, 200)}, ${heureUtc(a.quand)}`];
    if (tailleLigne(l) > place) break;
    lignes.push(l);
    place -= tailleLigne(l);
    restantes -= 1;
  }
  if (restantes) lignes.push(["Autres alertes", String(restantes)]);
  const toutes = [...lignes, ...fin];
  const apercu = toutes.length ? `${toutes[0][0]} : ${toutes[0][1]}`.slice(0, 140) : sujet;
  return { id: "i-relais", sujet, lignes: toutes, apercu, lien };
}

/** L'e-mail d'un relais rendu par le gabarit, en clair : { sujet, texte, html }. `porteUrl` : l'adresse de la porte. */
export function rendreRelais(etat, porteUrl) {
  const r = rendreCourriel(courrielDuRelais(etat, `${String(porteUrl ?? "").replace(/\/+$/, "")}/admin/atelier/base`), { theme: "clair" });
  return { sujet: r.sujet, texte: r.texte, html: r.html };
}

/**
 * Le relais, à chaque passe du déclencheur : après l'évaluation des alertes par l'atelier, dont il reçoit le statut
 * (0 : injoignable ; null : pas d'évaluation), ou après `attente` sans réponse, compté comme un échec. Ne lève rien.
 */
export async function relayerAlertesAtelier(atelier, evaluation, attente = EVALUATION_MAX_MS) {
  if (!atelier) return null;
  let minuteur;
  const delai = new Promise((r) => {
    minuteur = setTimeout(() => r(0), attente);
  });
  const statut = await Promise.race([Promise.resolve(evaluation).catch(() => 0), delai]);
  clearTimeout(minuteur);
  try {
    return await atelier.relayerAlertes(statut);
  } catch (e) {
    console.error("relais des alertes de l'atelier :", String(e?.message ?? e).slice(0, 120));
    return null;
  }
}

/** Toutes les 5 minutes aussi, après les alertes : l'atelier prélève une recharge pour chaque client sous son seuil (Stripe). */
export async function evaluerRecharges(env, atelier) {
  if (!atelier || !env.ADMIN_TOKEN) return null;
  try {
    const r = await atelier.fetch(
      new Request("https://atelier/atelier/recharges/evaluer", { method: "POST", headers: { authorization: `Bearer ${env.ADMIN_TOKEN}` } }),
    );
    if (!r.ok) console.error("recharges :", r.status);
    return r.status;
  } catch (e) {
    console.error("recharges injoignables :", String(e?.message ?? e).slice(0, 120));
    return 0;
  }
}

// Les alertes de la base de l'option B (plan de la base chez Cloudflare, 2.2 et 5.12 ; ADR-016), évaluées par l'objet
// d'une cellule à chaque relevé chiffré (15 minutes) : des seuils fixes, ceux du plan. Une alerte de la base devient une
// panne en cours de la cellule (src/agent.js, noterAlerte), que la règle « Panne du conteneur » de la console envoie ; elle
// se lève d'elle-même quand la mesure redescend.
export const SEUILS_BASE = {
  ecart_actuel_s: 10, // écart de recopie : alerte au-delà de 10 s
  ecart_p95_s: 2, // et un p95 du jour au-dessus de 2 s
  taille_alerte_octets: 1024 ** 3, // 1 Go
  taille_action_octets: 2 * 1024 ** 3, // 2 Go : plan d'action (rétention plus courte, ou « standard-1 »)
  disque_marge_octets: 256 * 1024 ** 2, // l'export copie la base (VACUUM INTO) : deux fois sa taille, plus une marge
  verrou_ms: 1000, // une attente du verrou d'écriture, ou la boucle asyncio bloquée, de plus d'une seconde (R24)
  // ... dans la dernière heure : sans nouvelle lenteur depuis, l'alerte se lève sans attendre la fin du jour UTC (le
  // maximum du jour la gardait jusqu'à minuit pour un seul blocage de deux secondes, 01.12.2026)
  verrou_fenetre_ms: 3_600_000,
  restauration_s_par_go: 30, // la restauration au démarrage : 30 s pour 1 Go (au moins 30 s)
  export_age_ms: 48 * 3_600_000, // un export manqué deux nuits de suite
  echantillons_rates: 0.2, // plus d'un échantillon sur cinq de l'écart illisible : Litestream ne répond plus
};
export const ALERTES_BASE = new Set(["base_ecart", "base_taille", "base_disque", "base_verrou", "base_restauration", "base_export"]);

const mo = (o) => `${Math.round(o / 1024 ** 2)} Mo`;

/**
 * Les alertes de la base d'une cellule. `base` : les SLI du relevé (noyau/base_locale.py, Releve.carte, et la taille) ;
 * `dernierExport` : { quand } du dernier export réussi ; `active_depuis` : l'heure du passage à l'option B. Rend une
 * liste de { quoi, message } (des chiffres, jamais un contenu).
 */
export function alertesDeLaBase({ base, dernierExport = null, active_depuis = null, maintenant = Date.now() } = {}) {
  const s = SEUILS_BASE;
  const sortie = [];
  const b = base && typeof base === "object" ? base : null;
  const nombre = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  if (b) {
    const e = b.ecart_recopie_s ?? {};
    const actuel = nombre(e.actuel);
    const p95 = nombre(e.p95);
    const n = nombre(e.echantillons) ?? 0;
    const rates = nombre(e.rates) ?? 0;
    if (actuel !== null && actuel > s.ecart_actuel_s) sortie.push({ quoi: "base_ecart", message: `écart de recopie de ${actuel} s (au-delà de ${s.ecart_actuel_s} s)` });
    else if (p95 !== null && p95 > s.ecart_p95_s) sortie.push({ quoi: "base_ecart", message: `écart de recopie : p95 du jour à ${p95} s (cible ${s.ecart_p95_s} s)` });
    else if (n + rates >= 20 && rates / (n + rates) > s.echantillons_rates) sortie.push({ quoi: "base_ecart", message: `écart de recopie illisible (${rates} échantillons sur ${n + rates})` });
    const octets = nombre(b.octets);
    if (octets !== null && octets >= s.taille_alerte_octets)
      sortie.push({ quoi: "base_taille", message: octets >= s.taille_action_octets ? `base de ${mo(octets)} : plan d'action (rétention, ou instance plus grande)` : `base de ${mo(octets)} (alerte à 1 Go)` });
    const libre = nombre(b.disque_libre_octets);
    if (octets !== null && libre !== null && libre < 2 * octets + s.disque_marge_octets)
      sortie.push({ quoi: "base_disque", message: `disque : ${mo(libre)} libres pour une base de ${mo(octets)} (l'export en demande deux fois la taille)` });
    const verrou = nombre(b.verrou?.max_ms);
    const boucle = nombre(b.boucle?.max_ms);
    // L'heure de la dernière lenteur (secondes UTC) ; absente d'une image plus ancienne, le maximum du jour suffit.
    const recente = (o) => {
      const t = nombre(o?.derniere_lente);
      return t === null || maintenant - t * 1000 < s.verrou_fenetre_ms;
    };
    const verrouLent = (verrou ?? 0) >= s.verrou_ms && recente(b.verrou);
    const boucleLente = (boucle ?? 0) >= s.verrou_ms && recente(b.boucle);
    if (verrouLent || boucleLente)
      sortie.push({ quoi: "base_verrou", message: `verrou d'écriture attendu ${verrou ?? 0} ms, boucle bloquée ${boucle ?? 0} ms au plus aujourd'hui (R24)` });
    const restauration = nombre(b.restauration_s);
    const limite = Math.max(1, (octets ?? 0) / 1024 ** 3) * s.restauration_s_par_go;
    if (restauration !== null && restauration > limite) sortie.push({ quoi: "base_restauration", message: `restauration au démarrage en ${restauration} s (cible ${Math.round(limite)} s)` });
  }
  const depuis = dernierExport?.quand ?? active_depuis;
  if (depuis && maintenant - depuis > s.export_age_ms) sortie.push({ quoi: "base_export", message: `aucun export réussi depuis ${Math.round((maintenant - depuis) / 3_600_000)} h` });
  return sortie;
}
