// Les alertes envoyées (20.11.2026). Toutes les 5 minutes, le déclencheur de la porte demande à l'atelier d'évaluer
// les règles (POST /atelier/alertes/evaluer) ; l'atelier envoie lui-même vers Slack et les adresses web, et confie les
// courriels à la porte (POST /admin/courriel), qui les envoie par Cloudflare Email Service (liaison COURRIEL).
// Un courriel ne porte que des chiffres et le nom d'une entreprise : jamais une conversation.

const ADRESSE = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(\.[A-Za-z0-9-]{1,63})+$/;
const SUJET_MAX = 200;
const TEXTE_MAX = 4000;

/** Le corps d'un courriel d'alerte, vérifié : une adresse, un sujet d'une ligne, un texte borné. Rend null sinon. */
export function courrielValide(corps) {
  const { a, sujet, texte } = corps ?? {};
  if (typeof a !== "string" || !ADRESSE.test(a)) return null;
  if (typeof sujet !== "string" || !sujet.trim() || sujet.length > SUJET_MAX || /[\r\n]/.test(sujet)) return null;
  if (typeof texte !== "string" || !texte.trim() || texte.length > TEXTE_MAX) return null;
  return { a, sujet, texte };
}

const echapper = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const CONSOLE_ALERTES = "https://console.megga.ai/admin/alertes";
const IMAGES = "https://megga.ch/images/email/";
const POLICE = "'Inter Tight', Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const TEXTE = "color:#c4c4cc;font-size:16px;line-height:1.6;";

/** La typographie française : une espace insécable devant : ; ! ? et à l'intérieur des guillemets. */
export const francais = (t) =>
  t.replace(/[ \u00a0]*([:;!?»])/g, "\u00a0$1").replace(/«[ \u00a0]*/g, "«\u00a0").replace(/^\u00a0/, "");

/**
 * Le courriel d'alerte au dessin des courriels de MEGGA (megga-erp, cloudflare/rendez-vous/src/lib/server/email/detail.ts) :
 * un bloc bleu foncé #03030f au centre d'une page blanche, tout aligné à gauche, le logo, le sujet en titre, le texte,
 * le bouton vers les alertes de la console, et en bas le dégradé du pied de page. Les images sont celles de megga.ch
 * (un courriel ne lit ni SVG ni dégradé CSS). Tableaux et styles en ligne ; les fonds passent aussi par bgcolor, que
 * certaines messageries lisent seul. Le texte brut part à côté.
 */
export function courrielHtml(sujet, texte) {
  const ligne = (padding, style, contenu) =>
    `<tr><td bgcolor="#03030f" style="background-color:#03030f;padding:${padding};font-family:${POLICE};${style}">${contenu}</td></tr>`;
  // Des textes harmonisés : le titre une fois (le texte ne le répète pas), puis une seule taille, un seul écart entre
  // les lignes, et l'espace insécable de la typographie française devant : ; ! ? et à l'intérieur des guillemets.
  const titre = francais(sujet.trim());
  const lignes = texte.split("\n").map((l) => francais(l.trim())).filter((l) => l && l.replace(/\.$/, "") !== titre)
    .map((l, i) => ligne(`${i ? 8 : 24}px 40px 0`, TEXTE, echapper(l))).join("\n");
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${echapper(sujet)}</title>
</head>
<body bgcolor="#ffffff" style="margin:0;padding:0;background-color:#ffffff;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background-color:#ffffff;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#03030f" style="width:100%;max-width:600px;background-color:#03030f;border-radius:24px;overflow:hidden;">
${ligne("40px 40px 0", "", `<img src="${IMAGES}megga-logo-blanc.png" width="110" alt="MEGGA" style="display:block;width:110px;height:auto;border:0;">`)}
${ligne("40px 40px 0", "color:#ffffff;font-size:24px;line-height:1.25;font-weight:600;letter-spacing:-0.01em;", echapper(titre))}
${lignes}
<tr><td bgcolor="#03030f" style="background-color:#03030f;padding:28px 40px 0;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#ffffff" style="background-color:#ffffff;border-radius:999px;"><a href="${CONSOLE_ALERTES}" style="display:inline-block;padding:14px 28px;border-radius:999px;background-color:#ffffff;color:#03030f;font-family:${POLICE};font-size:16px;font-weight:600;line-height:1;text-decoration:none;">Voir les alertes</a></td></tr></table></td></tr>
<tr><td bgcolor="#03030f" style="background-color:#03030f;padding:32px 0 0;font-size:0;line-height:0;"><img src="${IMAGES}pied.jpg" width="600" alt="" style="display:block;width:100%;height:auto;border:0;"></td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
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
  if (!corps) return Response.json({ erreur: "courriel : a, sujet d'une ligne, texte de 4 000 caractères au plus" }, { status: 400 });
  try {
    await env.COURRIEL.send({ to: corps.a, from: { email: env.COURRIEL_DE, name: "MEGGA" }, subject: corps.sujet, text: corps.texte.split("\n").map(francais).join("\n"),
      html: courrielHtml(corps.sujet, corps.texte) });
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

/**
 * L'e-mail d'un relais : les alertes nouvelles (genre, message, heure), le gel s'il y en a un, les genres levés depuis le
 * dernier envoi, et où lire le détail. Des genres, des messages techniques et des heures : jamais un contenu, une adresse ou
 * un secret. Borné à TEXTE_MAX : les alertes nouvelles qui n'y tiennent plus sont comptées (« et N autres ») ; le gel, les
 * levées et le détail y sont toujours (relecture de la PR 284).
 */
export function courrielDuRelais({ nouvelles = [], leves = [], gel = false } = {}) {
  let sujet;
  if (nouvelles.length) sujet = nouvelles.every((a) => a.quoi === INJOIGNABLE) && !leves.length ? "Atelier : plus de réponse" : nouvelles.length > 1 ? "Atelier : alertes de la base" : "Atelier : alerte de la base";
  else sujet = leves.length === 1 && leves[0] === INJOIGNABLE ? "Atelier : de nouveau joignable" : leves.length > 1 ? "Atelier : alertes levées" : "Atelier : alerte levée";
  const fin = [...(gel ? ["L'atelier est gelé."] : []), ...leves.slice(0, 40).map((q) => `Levée : ${String(q).slice(0, 60)}`), "Détail : GET /admin/atelier/base"];
  const lignes = [];
  let place = TEXTE_MAX - fin.join("\n").length - 60; // 60 : la ligne « et N autres »
  let restantes = nouvelles.length;
  for (const a of nouvelles) {
    const l = `${a.quoi} : ${String(a.message ?? "").slice(0, 200)} (${heureUtc(a.quand)})`;
    if (l.length + 1 > place) break;
    lignes.push(l);
    place -= l.length + 1;
    restantes -= 1;
  }
  if (restantes) lignes.push(`Et ${restantes} autre(s) alerte(s).`);
  return { sujet, texte: [...lignes, ...fin].join("\n") };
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
