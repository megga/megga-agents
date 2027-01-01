// Le site public de MEGGA, megga.ai : la vitrine, les pages Entreprises, la page Contact et les quatre pages légales
// (public/, voir README.md).
//
// Ce que le Worker ajoute aux fichiers :
//  - https seulement, et www.megga.ai renvoie vers megga.ai ;
//  - les en-têtes de sécurité, sur toutes les réponses ;
//  - POST /contact/envoyer et POST /entreprises/demande/envoyer : les deux formulaires, envoyés à la seule adresse CONTACT ;
//  - /.well-known/security.txt (RFC 9116) et le fichier qui prouve le domaine d'éditeur chez Microsoft ;
//  - le favicon, dans le <head> de chaque page ;
//  - la page introuvable pour toute autre adresse.
// Aucun cookie, aucune mesure d'audience ; le journal ne garde jamais une adresse ni un message.

const HOTE = "megga.ai";

// SITE_HOTE fait répondre le Worker à une autre adresse que megga.ai, pour un aperçu ou pour retirer megga.ai (du 02.12.2026
// à la bascule, c'était megga-ai.api-963.workers.dev). Sans elle, il sert megga.ai et y renvoie toute autre adresse. À une
// telle adresse : rien pour les moteurs de recherche (robots.txt, en-tête noindex).
const hoteDe = (env) => (typeof env?.SITE_HOTE === "string" && env.SITE_HOTE ? env.SITE_HOTE : HOTE);
const provisoire = (env) => hoteDe(env) !== HOTE;

// Les scripts écrits dans les pages (le thème, la page Contact) : leurs empreintes, calculées par reprendre-maquette.mjs
// quand la maquette change (empreintes.json). Tout autre script est refusé par le navigateur.
import EMPREINTES from "../empreintes.json" with { type: "json" };

/** Les choix de la demande d'une entreprise : ce que la page envoie, et ce que l'e-mail en dit. */
const FORFAITS = { indecis: "à définir", depart: "Départ", essentiel: "Essentiel", pro: "Pro", business: "Business", entreprise: "Entreprise" };
const PAYS = ["Suisse", "France", "Belgique", "Luxembourg", "Autre pays"];
const TAILLES = ["1 à 5", "6 à 20", "21 à 100", "Plus de 100"];

const SUJETS = ["Facturation et abonnement", "Une question sur votre clone", "Vos données", "Une demande pour votre entreprise", "Un problème de sécurité"];
// Une adresse sans espace, sans caractère de contrôle, sans rien qui sépare des adresses ou des champs d'un en-tête.
const COURRIEL = /^[^\s@,;:<>()"[\]\\\x00-\x1f\x7f-\x9f]{1,64}@[^\s@,;:<>()"[\]\\\x00-\x1f\x7f-\x9f]{1,190}\.[^\s@,;:<>()"[\]\\\x00-\x1f\x7f-\x9f]{2,}$/;
/** Le corps d'un message de contact, au plus : bien au-delà des 5 000 signes du message et des autres champs. */
const CORPS_MAX = 20_000;
/** Les messages du formulaire par jour, tous visiteurs confondus : l'envoi d'e-mails du compte sert aussi les codes de connexion. */
const PLAFOND_JOUR = 100;
/** Un caractère de contrôle ou de mise en forme (retour à la ligne, inversion du sens, séparateurs de ligne) : jamais gardé. */
const CONTROLES = /[\p{Cc}\p{Cf}\u2028\u2029]/gu;

// Cookiebot (bandeau de consentement, compte créé le 19.12.2026). Le Worker ajoute son script au début du <head> de chaque
// page HTML (les pages de public/ restent la copie exacte de la maquette), et la politique ci-dessous autorise ses domaines.
const COOKIEBOT_ID = "2206075c-71f4-414b-ba60-3fcbcc6588f9";
const COOKIEBOT_HOTES = ["https://consent.cookiebot.com", "https://consentcdn.cookiebot.com"];

export function entetesSecurite(entetes) {
  const scripts = [...EMPREINTES.map((e) => `'${e}'`), ...COOKIEBOT_HOTES].join(" ");
  entetes.set(
    "content-security-policy",
    [
      "default-src 'self'",
      // 'self' pour le seul script chargé (public/tiers/lenis.min.js) ; ceux écrits dans les pages, par leur empreinte.
      `script-src 'self' ${scripts}`,
      // Les pages ont leurs styles écrits dans la page et quelques attributs style (la scène de Contact).
      "style-src 'self' 'unsafe-inline'",
      `img-src 'self' data: ${COOKIEBOT_HOTES.join(" ")} https://imgsct.cookiebot.com`,
      "font-src 'self'",
      `connect-src 'self' ${COOKIEBOT_HOTES.join(" ")}`,
      `frame-src ${COOKIEBOT_HOTES[1]}`,
      "form-action 'self'",
      "base-uri 'none'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "upgrade-insecure-requests",
    ].join("; "),
  );
  // Deux ans, comme app.megga.ai et console.megga.ai ; sans includeSubDomains : il toucherait tous les sous-domaines de megga.ai.
  entetes.set("strict-transport-security", "max-age=63072000");
  entetes.set("x-content-type-options", "nosniff");
  entetes.set("x-frame-options", "DENY");
  entetes.set("referrer-policy", "strict-origin-when-cross-origin");
  entetes.set("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  entetes.set("cross-origin-opener-policy", "same-origin");
  // Rien n'est réécrit en chemin : sans no-transform, Cloudflare masque les adresses e-mail des pages (actif par défaut sur
  // une zone) et ajoute un script de décodage que la politique ci-dessus refuserait, et support@megga.ai ne se lirait plus.
  // Ajouté à ce que la réponse dit déjà de son cache.
  const cache = entetes.get("cache-control");
  if (!/(^|,)\s*no-transform\s*(,|$)/i.test(cache ?? "")) entetes.set("cache-control", cache ? `${cache}, no-transform` : "no-transform");
  return entetes;
}

/** Le script Cookiebot, en tout premier dans le <head> d'une page HTML (blocage automatique des cookies). */
const scriptCookiebot = `<script id="Cookiebot" src="${COOKIEBOT_HOTES[0]}/uc.js" data-cbid="${COOKIEBOT_ID}" data-blockingmode="auto" type="text/javascript"></script>`;
/**
 * Cookiebot retient tous les scripts d'une page jusqu'à ce que son bandeau soit prêt : menus, prix et formulaires n'y
 * répondraient pas. Ceux de la vitrine n'enregistrent rien chez le visiteur (les essais le vérifient) : ils n'attendent pas.
 * Les pages légales gardent le thème choisi : leurs scripts attendent.
 */
const PAGES_LEGALES = ["/conditions/", "/confidentialite/", "/cookies/", "/mentions-legales/"];

/**
 * Le favicon : le M du logo sur la tuile Glacier (Julien, 01.01.2027), le même que sur app.megga.ai. Ajouté ici et non dans
 * public/, dont les pages restent la copie exacte de la maquette.
 */
const FAVICON = [
  '<link rel="icon" href="/favicon.ico" sizes="48x48">',
  '<link rel="icon" href="/favicon.svg" type="image/svg+xml" sizes="any">',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
].join("");

function avecAjouts(r, sansAttente) {
  if (typeof HTMLRewriter === "undefined" || !/^text\/html/i.test(r.headers.get("content-type") ?? "")) return r;
  const page = new HTMLRewriter().on("head", {
    element: (e) => {
      e.prepend(scriptCookiebot, { html: true });
      e.append(FAVICON, { html: true });
    },
  });
  if (sansAttente) page.on("script", { element: (e) => e.setAttribute("data-cookieconsent", "ignore") });
  return page.transform(r);
}

function avecEntetes(r, sansAttente = false) {
  const s = new Response(avecAjouts(r, sansAttente).body, r);
  entetesSecurite(s.headers);
  return s;
}

const vide = (statut, entetes = {}) => avecEntetes(new Response(null, { status: statut, headers: { "cache-control": "no-store", ...entetes } }));
const nonPermise = (methodes) => vide(405, { allow: methodes });

/** security.txt : un contact jamais inventé (sans CONTACT, pas de fichier), une date d'expiration à six mois. */
export function securityTxt(env, maintenant = Date.now()) {
  if (!env.CONTACT || !COURRIEL.test(env.CONTACT)) return null;
  const expire = new Date(maintenant + 180 * 86_400_000).toISOString().replace(/\.\d{3}Z$/, "Z");
  return [
    `Contact: mailto:${env.CONTACT}`,
    `Expires: ${expire}`,
    "Preferred-Languages: fr, en",
    `Policy: https://${hoteDe(env)}/mentions-legales/#4-signaler-une-faille`,
    `Canonical: https://${hoteDe(env)}/.well-known/security.txt`,
    "",
  ].join("\n");
}

const texte = (v, max) => (typeof v === "string" ? v.trim() : "").slice(0, max + 1);
/** Un champ d'une ligne : chaque caractère de contrôle ou de mise en forme devient une espace, les espaces se resserrent. */
const uneLigne = (v) => v.replace(CONTROLES, " ").replace(/\s{2,}/g, " ").trim();
/** Le message : ses retours à la ligne et ses tabulations gardés, tout autre caractère de contrôle retiré. */
const corpsPropre = (v) => v.replace(/\r\n?/g, "\n").replace(CONTROLES, (c) => (c === "\n" || c === "\t" ? c : ""));

/**
 * Le message du formulaire, vérifié champ par champ. Rend { message } prêt à partir, { piege: true } si le champ caché
 * est rempli (un robot : on répond comme si tout allait bien, rien ne part), ou null si le formulaire est mal rempli.
 */
export function lireMessage(corps) {
  if (!corps || typeof corps !== "object" || Array.isArray(corps)) return null;
  if (texte(corps.site, 200) !== "") return { piege: true };
  const prenom = uneLigne(texte(corps.prenom, 80));
  const nom = uneLigne(texte(corps.nom, 80));
  const courriel = texte(corps.courriel, 254).toLowerCase();
  const telephone = uneLigne(texte(corps.telephone, 40));
  const message = corpsPropre(texte(corps.message, 5000));
  const sujet = SUJETS.includes(corps.sujet) ? corps.sujet : SUJETS[1];
  if (!prenom || prenom.length > 80 || !nom || nom.length > 80) return null;
  if (courriel.length > 254 || !COURRIEL.test(courriel)) return null;
  // Le téléphone tel qu'on l'écrit (« 079/123 45 67 », « +41 79 000 00 00, int. 12 ») : une ligne, 40 signes au plus.
  if (telephone.length > 40) return null;
  if (!message.trim() || message.length > 5000) return null;
  return { message: { prenom, nom, courriel, telephone, message, sujet } };
}

/** La demande d'une entreprise, vérifiée champ par champ : mêmes règles et mêmes réponses que lireMessage. */
export function lireDemande(corps) {
  if (!corps || typeof corps !== "object" || Array.isArray(corps)) return null;
  if (texte(corps.site, 200) !== "") return { piege: true };
  const d = {};
  for (const [champ, max, requis] of [["entreprise", 120, true], ["metier", 120, true], ["prenom", 80, true], ["nom", 80, true], ["telephone", 40, false], ["outils", 300, false]]) {
    const brut = texte(corps[champ], max);
    d[champ] = uneLigne(brut);
    if (brut.length > max || (requis && !d[champ])) return null;
  }
  d.courriel = texte(corps.courriel, 254).toLowerCase();
  if (d.courriel.length > 254 || !COURRIEL.test(d.courriel)) return null;
  d.message = corpsPropre(texte(corps.message, 3000));
  if (!d.message.trim() || d.message.length > 3000) return null;
  if (!PAYS.includes(corps.pays) || !TAILLES.includes(corps.taille) || !Object.hasOwn(FORFAITS, corps.forfait)) return null;
  return { message: { ...d, pays: corps.pays, taille: corps.taille, forfait: FORFAITS[corps.forfait] } };
}

const lignes = (...l) => l.filter((x) => x !== null).join("\n");

const courrielContact = (m) => ({
  subject: `Contact : ${m.sujet}, ${m.prenom} ${m.nom}`,
  text: lignes(`Sujet : ${m.sujet}`, `De : ${m.prenom} ${m.nom} <${m.courriel}>`, m.telephone ? `Téléphone : ${m.telephone}` : null, "", m.message, ""),
});

/** Dans l'ordre de « Nouvelle entreprise » (console d'administration), où MEGGA la crée avant de l'inviter. */
const courrielDemande = (m) => ({
  subject: `Demande d'entreprise : ${m.entreprise}, forfait ${m.forfait}`,
  text: lignes(
    `Entreprise : ${m.entreprise}`,
    `Métier : ${m.metier}`,
    `Pays : ${m.pays}`,
    `Taille : ${m.taille} personnes`,
    `Forfait : ${m.forfait}`,
    `Responsable : ${m.prenom} ${m.nom} <${m.courriel}>`,
    m.telephone ? `Téléphone : ${m.telephone}` : null,
    m.outils ? `Outils : ${m.outils}` : null,
    "",
    "Ce que ses clients demandent le plus souvent :",
    m.message,
    "",
  ),
});

/**
 * La clé de la limite par visiteur : l'adresse IPv4 entière ; en IPv6, son préfixe /64, que reçoit d'ordinaire une seule
 * connexion (une adresse par message en changerait sinon à volonté).
 */
export function cleVisiteur(ip) {
  if (!ip) return "inconnue";
  if (!ip.includes(":")) return ip;
  const [tete, queue = ""] = ip.toLowerCase().split("::");
  const a = tete ? tete.split(":") : [];
  const b = ip.includes("::") && queue ? queue.split(":") : [];
  const groupes = ip.includes("::") ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b] : a;
  return `${groupes.slice(0, 4).map((g) => (g || "0").replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/** Le corps, lu au plus jusqu'à max octets : null au-delà, sans tout charger. */
async function lireBorne(requete, max) {
  const annonce = Number(requete.headers.get("content-length"));
  if (Number.isFinite(annonce) && annonce > max) return null;
  if (!requete.body) return "";
  const lecteur = requete.body.getReader();
  const morceaux = [];
  let taille = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    taille += value.byteLength;
    if (taille > max) {
      await lecteur.cancel().catch(() => {});
      return null;
    }
    morceaux.push(value);
  }
  const tout = new Uint8Array(taille);
  let i = 0;
  for (const m of morceaux) {
    tout.set(m, i);
    i += m.byteLength;
  }
  return new TextDecoder().decode(tout);
}

/**
 * Le plafond du jour, pour tous les visiteurs : un seul objet compte les messages partis aujourd'hui (UTC). Au-delà de
 * PLAFOND_JOUR, plus rien ne part jusqu'au lendemain : le quota d'envoi du compte reste aux codes de connexion.
 */
export class Plafond {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch() {
    const jour = new Date().toISOString().slice(0, 10);
    const max = Number(this.env.PLAFOND_JOUR) > 0 ? Number(this.env.PLAFOND_JOUR) : PLAFOND_JOUR;
    const compte = (await this.ctx.storage.get("compte")) ?? { jour, n: 0 };
    const n = compte.jour === jour ? compte.n : 0;
    if (n >= max) return new Response(null, { status: 429 });
    await this.ctx.storage.put("compte", { jour, n: n + 1 });
    return new Response(null, { status: 204 });
  }
}

/** Un message de plus aujourd'hui, si le plafond le permet ; sans l'objet (un essai qui n'en a pas), rien ne part. */
async function dansLePlafond(env) {
  if (!env.PLAFOND) return false;
  const r = await env.PLAFOND.get(env.PLAFOND.idFromName("contact")).fetch("https://plafond.interne/");
  return r.status === 204;
}

/**
 * Un formulaire du site, lu par `lire`, écrit par `rediger` : depuis l'adresse du site seulement (SITE_HOTE, sinon
 * megga.ai), trois messages par minute par visiteur (son IPv4, ou son préfixe /64 en IPv6), PLAFOND_JOUR par jour pour tous,
 * vers CONTACT seulement. Les deux formulaires partagent la limite et le plafond.
 */
async function envoyer(requete, env, lire, rediger) {
  if (requete.method !== "POST") return nonPermise("POST");
  if (requete.headers.get("origin") !== `https://${hoteDe(env)}`) return vide(403);
  if (!(requete.headers.get("content-type") ?? "").startsWith("application/json")) return vide(415);
  if (!env.COURRIEL || !env.CONTACT || !env.EXPEDITEUR) return vide(503);
  if (env.LIMITE) {
    const { success } = await env.LIMITE.limit({ key: cleVisiteur(requete.headers.get("cf-connecting-ip")) });
    if (!success) return vide(429);
  }
  const brut = await lireBorne(requete, CORPS_MAX);
  if (brut === null) return vide(413);
  let corps;
  try {
    corps = JSON.parse(brut);
  } catch {
    return vide(400);
  }
  const lu = lire(corps);
  if (!lu) return vide(400);
  if (lu.piege) return vide(204);
  if (!(await dansLePlafond(env))) return vide(429);
  const m = lu.message;
  try {
    await env.COURRIEL.send({
      to: env.CONTACT,
      from: { email: env.EXPEDITEUR, name: "megga.ai" },
      replyTo: m.courriel,
      ...rediger(m),
    });
  } catch (e) {
    console.error("formulaire refusé :", String(e?.code ?? e?.name ?? "erreur").slice(0, 60)); // jamais le message ni l'adresse
    return vide(502);
  }
  return vide(204);
}

async function introuvable(requete, env) {
  const page = await env.ASSETS.fetch(new Request(new URL("/404", requete.url)));
  return avecEntetes(new Response(requete.method === "HEAD" ? null : page.body, { status: 404, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } }));
}

const lecture = (requete) => requete.method === "GET" || requete.method === "HEAD";

export default {
  async fetch(requete, env) {
    const r = await repondre(requete, env);
    if (!provisoire(env)) return r;
    const s = new Response(r.body, r);
    s.headers.set("x-robots-tag", "noindex, nofollow, noarchive");
    return s;
  },
};

/**
 * L'adresse du site du 02.12.2026 à la bascule. Elle renvoie vers megga.ai, sauf ce que des e-mails déjà envoyés y prennent
 * (une police ne suit pas un renvoi sans CORS) et les textes légaux, que le logiciel y cherche jusqu'à son déploiement.
 */
const ANCIENNE_ADRESSE = "megga-ai.api-963.workers.dev";
const GARDES = ["/courriels/", "/polices/", "/conditions/", "/confidentialite/", "/cookies/", "/mentions-legales/"];

async function repondre(requete, env) {
  const hote = hoteDe(env);
  const url = new URL(requete.url);
  // https seulement, sur l'adresse du site seulement : www et http y renvoient, chemin et paramètres gardés.
  const ancienne = !provisoire(env) && url.hostname === ANCIENNE_ADRESSE;
  if (url.hostname !== hote || url.protocol !== "https:") {
    if (ancienne && url.protocol === "https:" && lecture(requete) && GARDES.some((d) => url.pathname.startsWith(d))) {
      const s = await fichier(requete, env, url.pathname);
      s.headers.set("x-robots-tag", "noindex, nofollow, noarchive");
      return s;
    }
    url.protocol = "https:";
    url.hostname = hote;
    url.port = "";
    // Depuis l'ancienne adresse, un renvoi que les navigateurs ne gardent pas : la bascule reste réversible.
    return avecEntetes(Response.redirect(url.toString(), ancienne ? 302 : 301));
  }
  const chemin = url.pathname;
  if (chemin === "/contact/envoyer") return envoyer(requete, env, lireMessage, courrielContact);
  if (chemin === "/entreprises/demande/envoyer") return envoyer(requete, env, lireDemande, courrielDemande);
  if (!lecture(requete)) return nonPermise("GET, HEAD");
  if (chemin === "/robots.txt") {
    const regles = provisoire(env) ? "User-agent: *\nDisallow: /\n" : `User-agent: *\nAllow: /\nSitemap: https://${hote}/sitemap.xml\n`;
    return avecEntetes(new Response(requete.method === "HEAD" ? null : regles, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } }));
  }
  if (chemin === "/.well-known/security.txt") {
    const t = securityTxt(env);
    return t ? avecEntetes(new Response(requete.method === "HEAD" ? null : t, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } })) : introuvable(requete, env);
  }
  if (chemin === "/.well-known/microsoft-identity-association.json") {
    if (!/^[0-9a-f-]{36}$/.test(env.MICROSOFT_APPLICATION_ID ?? "")) return introuvable(requete, env);
    return avecEntetes(Response.json({ associatedApplications: [{ applicationId: env.MICROSOFT_APPLICATION_ID }] }));
  }
  if (chemin === "/404" || chemin === "/404.html") return introuvable(requete, env);
  return fichier(requete, env, chemin);
}

/** Un fichier de public/, avec ses en-têtes. */
async function fichier(requete, env, chemin) {
  const r = await env.ASSETS.fetch(requete);
  if (r.status === 404) return introuvable(requete, env);
  const s = avecEntetes(r, !PAGES_LEGALES.includes(chemin));
  // Les polices et les images des e-mails se chargent depuis une messagerie : une police demande CORS (Apple Mail).
  if (chemin.startsWith("/polices/") || chemin.startsWith("/courriels/")) s.headers.set("access-control-allow-origin", "*");
  return s;
}
