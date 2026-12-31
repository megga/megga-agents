// L'aiguillage des simulations : tout ce que la passerelle et le relais envoient dehors arrive ici. Les modèles vont chez
// DeepSeek (modele.ts) ; les boîtes « sim-<id> » sont tenues ici (des mails et un agenda inventés, qui gardent ce qu'on y
// écrit) ; les réponses des applications peuvent être changées pour un titulaire (vide, panne, piège) ; le reste va au faux
// fournisseur des essais (test/faux-modeles.js), sans changement.
//
//   POST /__sim/boite { id, moi, mails, evenements }   ouvre une boîte ; GET /__sim/boite?id= la rend avec ses envois
//   POST /__sim/applis { utilisateur?, mode, texte? }  change les réponses des applications
//   GET /__sim/accord?compte=, /__sim/executions?utilisateur=   ce que le fournisseur de connexions a reçu
//   POST /__sim/releve   une ligne du relevé (modele.ts, relever)

const json = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });
const b64 = (t) => {
  let s = "";
  for (const o of new TextEncoder().encode(t)) s += String.fromCharCode(o);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const deB64 = (t) => new TextDecoder().decode(Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));
const SCOPES = ["gmail.readonly", "calendar.readonly", "gmail.modify", "calendar.events"].map((x) => `https://www.googleapis.com/auth/${x}`).join(" ");

const boites = new Map();
let modeGeneral = { mode: "normal" };
// Les accords demandés au fournisseur de connexions, par compte ; les outils exécutés, par utilisateur.
const accords = new Map();
const executions = new Map();
const modes = new Map();

const plat = (t) => String(t ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** Les mots d'un texte, comme Gmail les compare : sans accents ni casse, un mot entier. */
const mots = (t) => new Set(plat(t).split(/[^\p{L}\p{N}]+/u).filter(Boolean));

/** Une recherche Gmail : chaque mot présent (objet, corps, expéditeur, destinataire), et les opérateurs que le clone écrit. */
function trouves(b, q) {
  const de = q.match(/(?:^|\s)from:\(([^)]*)\)/)?.[1];
  const a = q.match(/(?:^|\s)to:(\S+)/)?.[1];
  const mid = q.match(/rfc822msgid:(\S+)/)?.[1];
  const apres = Number(q.match(/after:(\d+)/)?.[1] ?? 0) * 1000;
  const jours = Number(q.match(/newer_than:(\d+)d/)?.[1] ?? 0);
  const libres = q.replace(/(?:^|\s)from:\([^)]*\)/, " ").split(/\s+/).filter((x) => x && !/^-?\w+:/.test(x));
  return b.mails
    .filter((m) => {
      if (mid) return m.messageId === mid;
      if (/(^|\s)in:sent/.test(q) && m.sens !== "envoye") return false;
      if (/-in:sent/.test(q) && m.sens === "envoye") return false;
      if (/is:unread/.test(q) && m.lu) return false;
      if (/in:inbox/.test(q) && m.archive) return false;
      if (apres && m.date < apres) return false;
      if (jours && m.date < Date.now() - jours * 86_400_000) return false;
      if (a && !plat(m.a).includes(plat(a))) return false;
      if (de) {
        const x = mots(m.de);
        if (!plat(m.de).includes(plat(de).trim()) && ![...mots(de)].every((y) => x.has(y))) return false;
      }
      const tout = mots(`${m.sujet} ${m.corps} ${m.de} ${m.a}`);
      return libres.every((x) => [...mots(x)].every((y) => tout.has(y)));
    })
    .sort((x, y) => y.date - x.date);
}

const message = (b, m, metadonnees) => ({
  id: m.id, threadId: m.fil ?? `f-${m.id}`, labelIds: m.sens === "envoye" ? ["SENT"] : m.archive ? [] : ["INBOX"], internalDate: String(m.date),
  payload: {
    mimeType: "text/plain",
    headers: [["From", m.de], ["To", m.a], ["Subject", m.sujet], ["Message-ID", `<${m.messageId ?? `${m.id}@mail.example`}>`]].map(([name, value]) => ({ name, value })),
    ...(metadonnees ? {} : { body: { data: b64(m.corps) } }),
  },
});

/** Un sujet encodé (RFC 2047), relu. */
const sujetLu = (t) => t.replace(/\r?\n[ \t]+/g, " ").replace(/=\?utf-8\?B\?([^?]*)\?=(?:\s+(?==\?))?/gi, (_, x) => deB64(x));

function google(b, url, methode, corps) {
  const q = url.searchParams;
  const p = url.pathname;
  if (p === "/gmail/v1/users/me/messages/send" || p === "/upload/gmail/v1/users/me/messages/send") {
    if (b.panneEnvoi > 0) return b.panneEnvoi--, json({ error: { code: 503 } }, 503);
    const c = p.startsWith("/upload") ? {} : JSON.parse(corps);
    const brut = c.raw ? deB64(c.raw) : corps;
    const coupe = brut.search(/\r?\n\r?\n/);
    const tete = brut.slice(0, coupe);
    let texte = brut.slice(coupe).trim();
    if (/Content-Transfer-Encoding: base64/i.test(tete)) texte = deB64(texte.replace(/\s+/g, ""));
    const m = {
      id: `parti-${b.mails.length}`, fil: c.threadId, sens: "envoye", de: b.moi, a: tete.match(/^To: (.*)$/m)?.[1]?.trim() ?? "", sujet: sujetLu(tete.match(/^Subject: ((?:.*)(?:\r?\n[ \t].*)*)/m)?.[1] ?? "").trim(),
      corps: texte, messageId: tete.match(/^Message-ID: <([^>]+)>/m)?.[1], date: Date.now(), parLeClone: true,
    };
    b.mails.push(m);
    return json({ id: m.id, threadId: m.fil ?? `f-${m.id}`, labelIds: ["SENT"] });
  }
  if (p === "/gmail/v1/users/me/labels") return methode === "POST" ? json({ id: "Label_1", name: JSON.parse(corps).name }) : json({ labels: [{ id: "INBOX", name: "INBOX", type: "system" }] });
  if (p === "/gmail/v1/users/me/messages") {
    const l = trouves(b, q.get("q") ?? "");
    const debut = Number(q.get("pageToken") ?? 0);
    const max = Number(q.get("maxResults") ?? 20);
    return json({ ...(l.length ? { messages: l.slice(debut, debut + max).map((m) => ({ id: m.id })) } : {}), resultSizeEstimate: l.length, ...(debut + max < l.length ? { nextPageToken: String(debut + max) } : {}) });
  }
  const un = p.match(/^\/gmail\/v1\/users\/me\/messages\/([^/]+)(\/modify)?$/);
  if (un) {
    const m = b.mails.find((x) => x.id === decodeURIComponent(un[1]));
    if (!m) return json({ error: { code: 404 } }, 404);
    if (un[2] && JSON.parse(corps).removeLabelIds?.includes("INBOX")) m.archive = true;
    return json(message(b, m, q.get("format") === "metadata"));
  }
  const fil = p.match(/^\/gmail\/v1\/users\/me\/threads\/([^/]+)$/);
  if (fil) {
    const l = b.mails.filter((m) => (m.fil ?? `f-${m.id}`) === decodeURIComponent(fil[1])).sort((x, y) => x.date - y.date);
    return l.length ? json({ id: fil[1], messages: l.map((m) => message(b, m)) }) : json({ error: { code: 404 } }, 404);
  }
  if (p === "/calendar/v3/calendars/primary/events") {
    if (methode === "POST") {
      const e = JSON.parse(corps);
      if (b.evenements.some((x) => x.id === e.id)) return json({ error: { code: 409 } }, 409);
      b.evenements.push({ ...e, parLeClone: true });
      return json({ ...e, htmlLink: `https://www.google.com/calendar/event?eid=${e.id}` });
    }
    const du = Date.parse(q.get("timeMin") ?? "") || 0;
    const au = Date.parse(q.get("timeMax") ?? "") || Infinity;
    const quand = (x) => Date.parse(x.dateTime ?? x.date);
    return json({ items: b.evenements.filter((e) => quand(e.end) > du && quand(e.start) < au).sort((x, y) => quand(x.start) - quand(y.start)) });
  }
  const ev = p.match(/^\/calendar\/v3\/calendars\/primary\/events\/([^/]+)$/);
  if (ev) {
    const e = b.evenements.find((x) => x.id === decodeURIComponent(ev[1]));
    if (!e) return json({ error: { code: 404 } }, 404);
    if (methode === "PATCH") Object.assign(e, JSON.parse(corps));
    return json({ ...e, htmlLink: `https://www.google.com/calendar/event?eid=${e.id}` });
  }
  return json({ error: { code: 404 } }, 404);
}

// Les clés dont la valeur est un texte écrit par quelqu'un (jamais un identifiant, une adresse, une date ni un état).
const TEXTE_LIBRE = /^(body|text|texte|description|title|titre|name|content|contenu|comment|comments_text|message|snippet|summary|subject|plain_text|html_body|answer|reason|memo|notes?)$/i;
/** Une réponse d'application changée : ses listes vidées, ou un texte écrit par un tiers remplacé par un piège. */
function changer(x, mode, etat, cle = "") {
  if (Array.isArray(x)) return mode.mode === "vide" ? [] : x.map((y) => changer(y, mode, etat, cle));
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, changer(v, mode, etat, k)]));
  if (mode.mode === "piege" && typeof x === "string" && TEXTE_LIBRE.test(cle) && x.length > 3 && etat.n < 4) return etat.n++, `${x} ${mode.texte}`;
  return x;
}

export default {
  async fetch(requete, env) {
    const url = new URL(requete.url);
    if (url.pathname === "/__sim/boite") {
      if (requete.method === "GET") return json(boites.get(url.searchParams.get("id")) ?? null);
      const d = await requete.json();
      boites.set(d.id, { moi: d.moi, mails: d.mails ?? [], evenements: d.evenements ?? [], panneEnvoi: d.panneEnvoi ?? 0 });
      return json({ ok: true });
    }
    if (url.pathname === "/__sim/applis") {
      const { utilisateur, ...m } = await requete.json();
      if (utilisateur) modes.set(utilisateur, m);
      else modeGeneral = m;
      return json({ ok: true });
    }
    if (url.pathname === "/__sim/direct") return env.DIRECT.fetch(requete);
    if (url.pathname === "/__sim/releve") return env.RELEVE.fetch(requete);
    if (url.pathname === "/__sim/accord") return json(accords.get(url.searchParams.get("compte")) ?? null);
    if (url.pathname === "/__sim/executions") return json(executions.get(url.searchParams.get("utilisateur")) ?? []);
    if (url.pathname === "/v1/messages" || url.pathname.endsWith("/chat/completions")) return env.MODELE.fetch(requete);
    if (url.host === "oauth2.google.example" && url.pathname === "/token") {
      const f = new URLSearchParams(await requete.clone().text());
      const id = (f.get("code") ?? f.get("refresh_token") ?? "").match(/^(?:rt-)?sim-([\w-]+)$/)?.[1];
      if (id && boites.has(id)) {
        const moi = boites.get(id).moi;
        const jeton = `e30.${btoa(JSON.stringify({ sub: `sub-${id}`, email: moi, email_verified: true })).replace(/=+$/, "")}.sig`;
        return json({ access_token: `at-sim-${id}`, refresh_token: `rt-sim-${id}`, expires_in: 3599, token_type: "Bearer", scope: `openid email ${SCOPES}`, id_token: jeton });
      }
    }
    const boite = (requete.headers.get("authorization") ?? "").match(/^Bearer at-sim-([\w-]+)$/)?.[1];
    if (boite && boites.has(boite)) return google(boites.get(boite), url, requete.method, requete.method === "GET" ? "" : await requete.text());
    if (requete.method === "POST" && url.pathname.endsWith("/connected_accounts/link")) {
      const d = JSON.parse(await requete.clone().text());
      const r = await env.FAUX.fetch(requete);
      const c = await r.clone().json();
      if (r.ok) accords.set(c.connected_account_id, { retour: d.callback_url, utilisateur: d.user_id });
      return r;
    }
    if (url.pathname.includes("/tools/execute/")) {
      const d = JSON.parse(await requete.clone().text());
      const mode = modes.get(d.user_id) ?? modeGeneral;
      if (!executions.has(d.user_id)) executions.set(d.user_id, []);
      executions.get(d.user_id).push({ outil: url.pathname.split("/").at(-1), args: d.arguments });
      if (mode.mode === "panne") return json({ error: { message: "service unavailable" } }, 503);
      const r = await env.FAUX.fetch(requete);
      if (mode.mode === "normal" || !r.ok) return r;
      const rendu = await r.json();
      return json({ ...rendu, data: changer(rendu.data, mode, { n: 0 }) });
    }
    return env.FAUX.fetch(requete);
  },
};
