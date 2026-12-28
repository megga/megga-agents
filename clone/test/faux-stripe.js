// Un faux Stripe, pour les essais du paiement (lot 3 de l'audit) : les seules routes que la porte appelle, en mémoire, et des
// routes « __ » pour que les essais jouent ce que ferait le titulaire chez Stripe (payer, une carte refusée, un renouvellement).
// Chaque appel est noté (__journal) : les essais vérifient ce que la porte a demandé, et qu'elle n'a rien demandé de trop.

const PRIX = { plus: { mois: 2000, an: 19900 }, pro: { mois: 10000, an: 99000 }, ultra: { mois: 20000, an: 199000 } };
const JOUR = 86400;

let n = 0;
const id = (p) => `${p}_${(++n).toString().padStart(6, "0")}`;
const json = (v, statut = 200) => new Response(JSON.stringify(v), { status: statut, headers: { "content-type": "application/json" } });
const erreur = (statut, code) => json({ error: { code, message: "faux" } }, statut);
const maintenant = () => Math.floor(Date.now() / 1000);

let etat;
/** Les requêtes retenues (/__retenir) : en mémoire seulement. */
const retenues = [];
/** Le mode de la clé de l'appel en cours : les objets créés portent livemode comme chez Stripe. */
let enReel = false;
function remettre() {
  // Un essai qui a échoué avant de lâcher ne laisse rien retenu aux suivants.
  for (const x of retenues.splice(0)) x.lachee = true;
  etat = { journal: [], clients: {}, sessions: {}, abonnements: {}, factures: {}, moyens: {}, avoirs: [], portails: [], prix: {}, effaces: [], rejouables: {}, pannes: [] };
  for (const o of Object.keys(PRIX))
    for (const r of ["mois", "an"])
      for (const d of ["chf", "eur"]) {
        const cle = `clone_${o}_${r}_${d}`;
        etat.prix[`price_${cle}`] = { id: `price_${cle}`, lookup_key: cle, unit_amount: PRIX[o][r], currency: d, recurring: { interval: r === "an" ? "year" : "month" } };
      }
}
remettre();

/** Un mois ou un an après t (secondes), la règle de Stripe. */
function apres(t, intervalle) {
  const d = new Date(t * 1000);
  const mois = intervalle === "year" ? 12 : 1;
  const a = d.getUTCFullYear(), m = d.getUTCMonth() + mois;
  const jour = Math.min(d.getUTCDate(), new Date(Date.UTC(a, m + 1, 0)).getUTCDate());
  return Math.floor(Date.UTC(a, m, jour, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()) / 1000);
}

function facturer(s, montant, statut = "paid", raison = "subscription_cycle") {
  const f = { id: id("in"), object: "invoice", livemode: s.livemode, customer: s.customer, status: statut, post_payment_credit_notes_amount: 0, amount_due: montant, amount_paid: statut === "paid" ? montant : 0, currency: s.items.data[0].price.currency, created: maintenant(), billing_reason: raison, hosted_invoice_url: `https://facture.stripe.example/${n}`, parent: { subscription_details: { subscription: s.id, metadata: s.metadata } }, number: `MG-${n}`, attempt_count: 1, status_transitions: { paid_at: statut === "paid" ? maintenant() : null } };
  etat.factures[f.id] = f;
  s.latest_invoice = f.id;
  return f;
}

function periode(s, debut) {
  const ligne = s.items.data[0];
  ligne.current_period_start = debut;
  ligne.current_period_end = apres(debut, ligne.price.recurring.interval);
}

/** Payer une session : l'abonnement naît, en essai ou payé tout de suite ; « refusee » rend le paiement impossible. */
function payer(sessionId, { carte = `carte-${crypto.randomUUID()}`, refusee = false } = {}) {
  const c = etat.sessions[sessionId];
  if (!c) return null;
  const prix = etat.prix[c["line_items[0][price]"]];
  const pm = { id: id("pm"), card: { fingerprint: carte, last4: "4242" }, refusee };
  etat.moyens[pm.id] = pm;
  const essai = Number(c["subscription_data[trial_period_days]"] ?? 0);
  const t = maintenant();
  const metadata = {};
  for (const [k, v] of Object.entries(c)) {
    const x = /^subscription_data\[metadata\]\[(\w+)\]$/.exec(k);
    if (x) metadata[x[1]] = v;
  }
  const s = {
    id: id("sub"), object: "subscription", livemode: !!c.livemode, customer: c.customer, status: essai ? "trialing" : refusee ? "incomplete" : "active", metadata,
    trial_end: essai ? t + essai * JOUR : null, cancel_at: null, cancel_at_period_end: false, ended_at: null, default_payment_method: pm.id, refusee,
    items: { data: [{ id: id("si"), price: prix }] },
  };
  periode(s, t);
  if (essai) s.items.data[0].current_period_end = s.trial_end;
  etat.abonnements[s.id] = s;
  facturer(s, essai ? 0 : prix.unit_amount, essai || !refusee ? "paid" : "open", "subscription_create");
  c.subscription = s.id;
  c.status = "complete";
  return s;
}

/** Une page de liste comme Stripe : `limit` objets (10 par défaut) après `starting_after`, et s'il en reste. */
function page(l, corps) {
  const i = corps.starting_after ? l.findIndex((x) => x.id === corps.starting_after) + 1 : 0;
  const n = Number(corps.limit ?? 10);
  return { data: l.slice(i, i + n), has_more: l.length > i + n };
}

/** L'abonnement rendu par l'API : la dernière facture entière si `expand` la demande, son identifiant sinon. */
function rendre(s, corps, chemin = "latest_invoice") {
  return corps["expand[0]"] === chemin ? { ...s, latest_invoice: etat.factures[s.latest_invoice] ?? null } : s;
}

async function lireCorps(r) {
  const t = await r.text();
  return Object.fromEntries(new URLSearchParams(t));
}

export default {
  /**
   * Comme Stripe : une requête POST de l'API avec une clé d'idempotence déjà vue rend la même réponse (une panne comprise),
   * sans rien refaire ; avec d'autres paramètres, elle est refusée (idempotency_error). Une panne posée par __panne répond
   * une fois à la place de l'API.
   */
  async fetch(r) {
    const chemin = new URL(r.url).pathname;
    const cle = r.method === "POST" && chemin.startsWith("/v1/") ? r.headers.get("idempotency-key") : null;
    const texte = cle ? await r.clone().text() : "";
    if (cle && etat.rejouables[cle]) {
      const c = etat.rejouables[cle];
      etat.journal.push({ methode: r.method, chemin, corps: await lireCorps(r), idempotence: cle, rejouee: true });
      if (c.texte !== texte) return erreur(400, "idempotency_error");
      return new Response(c.corps, { status: c.statut, headers: { "content-type": "application/json" } });
    }
    const h = chemin.startsWith("/v1/") ? retenues.find((x) => !x.prise && x.methode === r.method && chemin.endsWith(x.fin)) : null;
    const attendre = async () => {
      h.prise = true;
      while (!h.lachee) await new Promise((f) => setTimeout(f, 10));
    };
    if (h && !h.apres) await attendre();
    const i = chemin.startsWith("/v1/") ? etat.pannes.findIndex((x) => x.methode === r.method && chemin.endsWith(x.fin)) : -1;
    const panne = i >= 0 ? etat.pannes.splice(i, 1)[0] : null;
    let reponse;
    if (panne && !panne.apres) {
      etat.journal.push({ methode: r.method, chemin, corps: await lireCorps(r), idempotence: cle, panne: true });
      reponse = erreur(panne.statut, "panne");
    } else {
      reponse = await this.repondre(r);
      // « apres » : l'opération est faite, seule sa réponse se perd.
      if (panne) reponse = erreur(panne.statut, "panne");
    }
    // `apres` : Stripe a déjà répondu, la réponse est en route.
    if (h?.apres) {
      const texteRendu = await reponse.text();
      await attendre();
      return new Response(texteRendu, { status: reponse.status, headers: { "content-type": "application/json" } });
    }
    if (!cle) return reponse;
    const corps = await reponse.text();
    etat.rejouables[cle] = { statut: reponse.status, corps, texte };
    return new Response(corps, { status: reponse.status, headers: { "content-type": "application/json" } });
  },
  async repondre(r) {
    const url = new URL(r.url);
    const chemin = url.pathname;
    // Les commandes des essais.
    if (chemin === "/__remettre") {
      remettre();
      return json({ ok: true });
    }
    if (chemin === "/__journal") return json(etat.journal);
    // Stripe oublie ses clés d'idempotence après 24 heures : les essais le jouent d'un coup.
    if (chemin === "/__oublier") {
      etat.rejouables = {};
      return json({ ok: true });
    }
    if (chemin === "/__etat") return json(etat);
    if (chemin === "/__payer") {
      const c = await r.json();
      const s = payer(c.session, c);
      return s ? json(s) : erreur(404, "resource_missing");
    }
    // Changer un abonnement comme Stripe le ferait de lui-même (un renouvellement, un refus, une résiliation dans le portail).
    if (chemin.startsWith("/__abonnement/")) {
      const s = etat.abonnements[chemin.split("/")[2]];
      if (!s) return erreur(404, "resource_missing");
      const c = await r.json();
      if (c.renouveler) {
        periode(s, s.items.data[0].current_period_end);
        const f = facturer(s, s.items.data[0].price.unit_amount, c.refuser ? "open" : "paid");
        if (c.refuser) s.status = "past_due";
        else s.status = "active";
        return json({ abonnement: s, facture: f });
      }
      // La fin naturelle d'un essai : actif tout de suite, la facture en brouillon, le prélèvement tenté environ une heure après.
      if (c.finEssai) {
        s.status = "active";
        s.trial_end = maintenant();
        periode(s, s.trial_end);
        return json({ abonnement: s, facture: facturer(s, s.items.data[0].price.unit_amount, "draft") });
      }
      if (c.prix) s.items.data[0].price = etat.prix[c.prix];
      for (const k of ["status", "cancel_at_period_end", "cancel_at", "ended_at", "trial_end"]) if (k in c) s[k] = c[k];
      if (c.debut) periode(s, c.debut);
      return json(s);
    }
    // Retenir la prochaine requête dont le chemin finit ainsi, jusqu'à /__lacher (`apres` : sa réponse) : pour croiser deux traitements dans un ordre sûr.
    if (chemin === "/__retenir") {
      retenues.push({ ...(await r.json()), prise: false, lachee: false });
      return json({ ok: true });
    }
    if (chemin === "/__retenues") return json({ prises: retenues.filter((x) => x.prise).length });
    if (chemin === "/__lacher") {
      for (const x of retenues.splice(0)) x.lachee = true;
      return json({ ok: true });
    }
    // Une panne de Stripe, une fois, sur la prochaine requête dont le chemin finit ainsi (« /pay », « /v1/invoices »).
    if (chemin === "/__panne") {
      etat.pannes.push(await r.json());
      return json({ ok: true });
    }
    if (chemin.startsWith("/__moyen/")) {
      const pm = etat.moyens[chemin.split("/")[2]];
      if (!pm) return erreur(404, "resource_missing");
      Object.assign(pm, await r.json());
      return json(pm);
    }
    if (chemin.startsWith("/__facture/")) {
      const f = etat.factures[chemin.split("/")[2]];
      if (!f) return erreur(404, "resource_missing");
      Object.assign(f, await r.json());
      return json(f);
    }

    // L'API.
    const corps = r.method === "GET" ? Object.fromEntries(url.searchParams) : await lireCorps(r);
    etat.journal.push({ methode: r.method, chemin, corps, idempotence: r.headers.get("idempotency-key"), version: r.headers.get("stripe-version") });
    const cle = /^Bearer (rk|sk)_(test|live)_/.exec(r.headers.get("authorization") ?? "");
    if (!cle) return erreur(401, "api_key_invalid");
    enReel = cle[2] === "live";
    const morceaux = chemin.split("/").filter(Boolean);

    if (r.method === "GET" && chemin === "/v1/prices") {
      const cle = corps["lookup_keys[0]"];
      return json({ data: Object.values(etat.prix).filter((p) => p.lookup_key === cle) });
    }
    if (r.method === "GET" && chemin === "/v1/billing_portal/configurations") return json({ data: [{ id: "bpc_agences", metadata: {} }, { id: "bpc_clone", metadata: { usage: "clone" } }] });
    if (r.method === "POST" && chemin === "/v1/billing_portal/sessions") {
      etat.portails.push(corps);
      return json({ id: id("bps"), url: `https://portail.stripe.example/${n}` });
    }
    if (r.method === "POST" && chemin === "/v1/customers") {
      const c = { id: id("cus"), livemode: enReel, email: corps.email, metadata: { titulaire: corps["metadata[titulaire]"] } };
      etat.clients[c.id] = c;
      return json(c);
    }
    if (morceaux[1] === "customers" && morceaux[2]) {
      const c = etat.clients[morceaux[2]];
      if (!c) return erreur(404, "resource_missing");
      if (r.method === "DELETE") {
        delete etat.clients[morceaux[2]];
        etat.effaces.push(morceaux[2]);
        return json({ id: morceaux[2], deleted: true });
      }
      if (corps.email) c.email = corps.email;
      return json(c);
    }
    if (r.method === "POST" && chemin === "/v1/checkout/sessions") {
      const s = { ...corps, id: id("cs"), livemode: enReel, status: "open", url: `https://checkout.stripe.example/${n}` };
      etat.sessions[s.id] = s;
      return json({ id: s.id, url: s.url });
    }
    if (r.method === "GET" && chemin === "/v1/checkout/sessions") return json({ data: Object.values(etat.sessions).filter((s) => s.customer === corps.customer && (!corps.status || s.status === corps.status)) });
    if (r.method === "POST" && morceaux[1] === "checkout" && morceaux[3] && morceaux[4] === "expire") {
      const s = etat.sessions[morceaux[3]];
      if (!s) return erreur(404, "resource_missing");
      s.status = "expired";
      return json({ id: s.id, status: s.status });
    }
    if (r.method === "GET" && chemin === "/v1/subscriptions") return json({ data: Object.values(etat.abonnements).filter((s) => s.customer === corps.customer && (corps.status === "all" || s.status === (corps.status ?? "active"))).map((s) => rendre(s, corps, "data.latest_invoice")) });
    if (r.method === "GET" && morceaux[1] === "checkout" && morceaux[3]) {
      const s = etat.sessions[morceaux[3]];
      return s ? json({ id: s.id, client_reference_id: s.client_reference_id, subscription: s.subscription ?? null, status: s.status ?? "open" }) : erreur(404, "resource_missing");
    }
    if (morceaux[1] === "subscriptions" && morceaux[2]) {
      const s = etat.abonnements[morceaux[2]];
      if (!s) return erreur(404, "resource_missing");
      if (r.method === "GET") return json(rendre(s, corps));
      if (r.method === "DELETE") {
        s.status = "canceled";
        s.ended_at = maintenant();
        return json(s);
      }
      if (corps.trial_end === "now") {
        s.trial_end = maintenant();
        periode(s, maintenant());
        const f = facturer(s, s.items.data[0].price.unit_amount, s.refusee ? "open" : "paid", "subscription_update");
        s.status = s.refusee ? "past_due" : "active";
        void f;
      }
      if (corps.cancel_at) {
        s.cancel_at = Number(corps.cancel_at);
        s.cancel_at_period_end = false;
      }
      return json(s);
    }
    if (r.method === "GET" && morceaux[1] === "payment_methods" && morceaux[2]) return etat.moyens[morceaux[2]] ? json(etat.moyens[morceaux[2]]) : erreur(404, "resource_missing");
    // La recherche des factures, telle que la porte l'écrit : un client et un genre de métadonnée.
    if (r.method === "GET" && chemin === "/v1/invoices/search") {
      const client = /customer:"([^"]+)"/.exec(corps.query ?? "")?.[1];
      const genre = /metadata\["genre"\]:"([^"]+)"/.exec(corps.query ?? "")?.[1];
      return json({ data: Object.values(etat.factures).filter((f) => f.customer === client && f.metadata?.genre === genre).reverse().slice(0, Number(corps.limit ?? 10)) });
    }
    if (r.method === "GET" && chemin === "/v1/invoices") {
      const l = Object.values(etat.factures).filter(
        (f) => (!corps.subscription || f.parent?.subscription_details?.subscription === corps.subscription) && (!corps.customer || f.customer === corps.customer) && (!corps.status || f.status === corps.status),
      );
      return json(page(l.reverse(), corps));
    }
    if (r.method === "GET" && morceaux[1] === "invoices" && morceaux[2]) return etat.factures[morceaux[2]] ? json(etat.factures[morceaux[2]]) : erreur(404, "resource_missing");
    // Les factures à part (les crédits en plus) : créée en brouillon, une ligne, finalisée, payée avec la carte donnée.
    if (r.method === "POST" && chemin === "/v1/invoices") {
      const metadata = {};
      for (const [k, v] of Object.entries(corps)) {
        const x = /^metadata\[(\w+)\]$/.exec(k);
        if (x) metadata[x[1]] = v;
      }
      const f = { id: id("in"), object: "invoice", livemode: enReel, customer: corps.customer, status: "draft", amount_due: 0, amount_paid: 0, currency: corps.currency, created: maintenant(), metadata, parent: null, post_payment_credit_notes_amount: 0, number: `MG-${n}`, attempt_count: 0, status_transitions: { paid_at: null } };
      etat.factures[f.id] = f;
      return json(f);
    }
    if (r.method === "POST" && chemin === "/v1/invoiceitems") {
      const f = etat.factures[corps.invoice];
      if (!f) return erreur(404, "resource_missing");
      f.amount_due += Number(corps.amount);
      return json({ id: id("ii"), invoice: f.id, amount: Number(corps.amount) });
    }
    if (r.method === "POST" && morceaux[1] === "invoices" && morceaux[2] && morceaux[3]) {
      const f = etat.factures[morceaux[2]];
      if (!f) return erreur(404, "resource_missing");
      if (morceaux[3] === "finalize") {
        f.status = "open";
        f.hosted_invoice_url = `https://facture.stripe.example/${f.id}`;
      }
      if (morceaux[3] === "void") f.status = "void";
      if (morceaux[3] === "pay") {
        const pm = etat.moyens[corps.payment_method];
        if (!pm || pm.refusee) return erreur(402, "card_declined");
        f.status = "paid";
        f.amount_paid = f.amount_due;
        f.attempt_count += 1;
        f.status_transitions = { paid_at: maintenant() };
      }
      return json(f);
    }
    if (r.method === "POST" && chemin === "/v1/credit_notes") {
      const f = etat.factures[corps.invoice];
      const montant = Number(corps.refund_amount);
      if (!f || montant > f.amount_paid - f.post_payment_credit_notes_amount) return erreur(400, "credit_note_too_large");
      f.post_payment_credit_notes_amount += montant;
      const note = { id: id("cn"), invoice: f.id, amount: montant, created: maintenant(), metadata: { usage: corps["metadata[usage]"], ...(corps["metadata[cle]"] ? { cle: corps["metadata[cle]"] } : {}) } };
      etat.avoirs.push({ ...corps, id: note.id, customer: f.customer, created: note.created });
      return json(note);
    }
    if (r.method === "GET" && chemin === "/v1/credit_notes")
      return json(
        page(
          etat.avoirs
            .filter((a) => (!corps.invoice || a.invoice === corps.invoice) && (!corps.customer || a.customer === corps.customer))
            .map((a) => ({
              id: a.id,
              invoice: a.invoice,
              amount: Number(a.refund_amount),
              created: a.created,
              status: a.status ?? "issued",
              metadata: { usage: a["metadata[usage]"], ...(a["metadata[motif]"] ? { motif: a["metadata[motif]"] } : {}), ...(a["metadata[cle]"] ? { cle: a["metadata[cle]"] } : {}) },
              lines: { data: [{ description: a["lines[0][description]"] ?? null }] },
            }))
            .reverse(),
          corps,
        ),
      );
    return erreur(404, "resource_missing");
  },
};
