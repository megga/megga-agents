// Le site public de MEGGA, megga.ai (lot 1 de l'audit, 01.12.2026). Pour l'instant, seulement ce que Julien a voulu en
// ligne : les quatre pages légales et la page Contact, copiées telles quelles de la maquette du site (public/, voir
// README.md). La vitrine attend la fin du logiciel ; d'ici là, la racine renvoie vers l'application.
//
// Ce que le Worker ajoute aux fichiers :
//  - www.megga.ai renvoie vers megga.ai, et la racine vers app.megga.ai (302 : provisoire) ;
//  - les en-têtes de sécurité, sur toutes les réponses ;
//  - POST /contact/envoyer : le formulaire de contact, envoyé à la seule adresse CONTACT, jamais ailleurs ;
//  - /.well-known/security.txt (RFC 9116) et le fichier qui prouve le domaine d'éditeur chez Microsoft ;
//  - la page introuvable pour toute autre adresse.
// Aucun cookie, aucune mesure d'audience ; le journal ne garde jamais une adresse ni un message.

const HOTE = "megga.ai";

// Les scripts écrits dans les pages (le thème, la page Contact) : leurs empreintes, calculées par reprendre-maquette.mjs
// quand la maquette change (empreintes.json). Tout autre script est refusé par le navigateur.
import EMPREINTES from "../empreintes.json" with { type: "json" };

const SUJETS = ["Facturation et abonnement", "Une question sur votre clone", "Vos données", "Une demande pour votre entreprise", "Un problème de sécurité"];
const COURRIEL = /^[^\s@,;:<>()"[\]\\]{1,64}@[^\s@,;:<>()"[\]\\]{1,190}\.[^\s@,;:<>()"[\]\\]{2,}$/;
const TELEPHONE = /^[0-9+().\s-]{0,40}$/;

export function entetesSecurite(entetes) {
  const scripts = EMPREINTES.map((e) => `'${e}'`).join(" ");
  entetes.set(
    "content-security-policy",
    [
      "default-src 'self'",
      `script-src ${scripts || "'none'"}`,
      // Les pages ont leurs styles écrits dans la page et quelques attributs style (la scène de Contact).
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "font-src 'self'",
      "connect-src 'self'",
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
  return entetes;
}

function avecEntetes(r) {
  const s = new Response(r.body, r);
  entetesSecurite(s.headers);
  return s;
}

const vide = (statut) => avecEntetes(new Response(null, { status: statut, headers: { "cache-control": "no-store" } }));

/** security.txt : un contact jamais inventé (sans CONTACT, pas de fichier), une date d'expiration à six mois. */
export function securityTxt(env, maintenant = Date.now()) {
  if (!env.CONTACT || !COURRIEL.test(env.CONTACT)) return null;
  const expire = new Date(maintenant + 180 * 86_400_000).toISOString().replace(/\.\d{3}Z$/, "Z");
  return [
    `Contact: mailto:${env.CONTACT}`,
    `Expires: ${expire}`,
    "Preferred-Languages: fr, en",
    `Policy: https://${HOTE}/mentions-legales/#4-signaler-une-faille`,
    `Canonical: https://${HOTE}/.well-known/security.txt`,
    "",
  ].join("\n");
}

const texte = (v, max) => (typeof v === "string" ? v.trim() : "").slice(0, max + 1);
const uneLigne = (v) => v.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();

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
  const message = texte(corps.message, 5000);
  const sujet = SUJETS.includes(corps.sujet) ? corps.sujet : SUJETS[1];
  if (!prenom || prenom.length > 80 || !nom || nom.length > 80) return null;
  if (courriel.length > 254 || !COURRIEL.test(courriel)) return null;
  if (telephone.length > 40 || !TELEPHONE.test(telephone)) return null;
  if (!message || message.length > 5000) return null;
  return { message: { prenom, nom, courriel, telephone, message, sujet } };
}

/** POST /contact/envoyer : depuis megga.ai seulement, trois messages par minute et par adresse IP, vers CONTACT seulement. */
export async function envoyerContact(requete, env) {
  if (requete.method !== "POST") return vide(405);
  if (requete.headers.get("origin") !== `https://${HOTE}`) return vide(403);
  if (!(requete.headers.get("content-type") ?? "").startsWith("application/json")) return vide(415);
  if (!env.COURRIEL || !env.CONTACT || !env.EXPEDITEUR) return vide(503);
  const ip = requete.headers.get("cf-connecting-ip") ?? "inconnue";
  if (env.LIMITE) {
    const { success } = await env.LIMITE.limit({ key: ip });
    if (!success) return vide(429);
  }
  const brut = await requete.text();
  if (brut.length > 20_000) return vide(413);
  let corps;
  try {
    corps = JSON.parse(brut);
  } catch {
    return vide(400);
  }
  const lu = lireMessage(corps);
  if (!lu) return vide(400);
  if (lu.piege) return vide(204);
  const m = lu.message;
  try {
    await env.COURRIEL.send({
      to: env.CONTACT,
      from: { email: env.EXPEDITEUR, name: "megga.ai" },
      replyTo: m.courriel,
      subject: `Contact\u00a0: ${m.sujet}, ${m.prenom} ${m.nom}`,
      text: [`Sujet\u00a0: ${m.sujet}`, `De\u00a0: ${m.prenom} ${m.nom} <${m.courriel}>`, m.telephone ? `Téléphone\u00a0: ${m.telephone}` : null, "", m.message, ""]
        .filter((l) => l !== null)
        .join("\n"),
    });
  } catch (e) {
    console.error("contact refusé :", String(e?.code ?? e?.name ?? "erreur").slice(0, 60)); // jamais le message ni l'adresse
    return vide(502);
  }
  return vide(204);
}

async function introuvable(requete, env) {
  const page = await env.ASSETS.fetch(new Request(new URL("/404", requete.url)));
  return avecEntetes(new Response(page.body, { status: 404, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } }));
}

export default {
  async fetch(requete, env) {
    const url = new URL(requete.url);
    if (url.hostname !== HOTE) {
      url.hostname = HOTE;
      url.port = "";
      return avecEntetes(Response.redirect(url.toString(), 301));
    }
    const chemin = url.pathname;
    if (chemin === "/" || chemin === "/index.html") return avecEntetes(Response.redirect(env.APP_URL || `https://app.${HOTE}`, 302));
    if (chemin === "/contact/envoyer") return envoyerContact(requete, env);
    if (chemin === "/.well-known/security.txt") {
      const t = securityTxt(env);
      return t ? avecEntetes(new Response(t, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } })) : introuvable(requete, env);
    }
    if (chemin === "/.well-known/microsoft-identity-association.json") {
      if (!/^[0-9a-f-]{36}$/.test(env.MICROSOFT_APPLICATION_ID ?? "")) return introuvable(requete, env);
      return avecEntetes(Response.json({ associatedApplications: [{ applicationId: env.MICROSOFT_APPLICATION_ID }] }));
    }
    if (chemin === "/404" || chemin === "/404.html") return introuvable(requete, env);
    if (requete.method !== "GET" && requete.method !== "HEAD") return vide(405);
    const r = await env.ASSETS.fetch(requete);
    if (r.status === 404) return introuvable(requete, env);
    return avecEntetes(r);
  },
};
