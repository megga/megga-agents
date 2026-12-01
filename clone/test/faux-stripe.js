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
function remettre() {
  etat = { journal: [], clients: {}, sessions: {}, abonnements: {}, factures: {}, moyens: {}, avoirs: [], portails: [], prix: {} };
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
  const f = { id: id("in"), object: "invoice", customer: s.customer, status: statut, amount_due: montant, amount_paid: statut === "paid" ? montant : 0, currency: s.items.data[0].price.currency, created: maintenant(), billing_reason: raison, hosted_invoice_url: `https://facture.stripe.example/${n}`, parent: { subscription_details: { subscription: s.id, metadata: s.metadata } } };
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
  const pm = { id: id("pm"), card: { fingerprint: carte, last4: "4242" } };
  etat.moyens[pm.id] = pm;
  const essai = Number(c["subscription_data[trial_period_days]"] ?? 0);
  const t = maintenant();
  const metadata = {};
  for (const [k, v] of Object.entries(c)) {
    const x = /^subscription_data\[metadata\]\[(\w+)\]$/.exec(k);
    if (x) metadata[x[1]] = v;
  }
  const s = {
    id: id("sub"), object: "subscription", customer: c.customer, status: essai ? "trialing" : refusee ? "incomplete" : "active", metadata,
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

async function lireCorps(r) {
  const t = await r.text();
  return Object.fromEntries(new URLSearchParams(t));
}

export default {
  async fetch(r) {
    const url = new URL(r.url);
    const chemin = url.pathname;
    // Les commandes des essais.
    if (chemin === "/__remettre") {
      remettre();
      return json({ ok: true });
    }
    if (chemin === "/__journal") return json(etat.journal);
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
      if (c.prix) s.items.data[0].price = etat.prix[c.prix];
      for (const k of ["status", "cancel_at_period_end", "cancel_at", "ended_at", "trial_end"]) if (k in c) s[k] = c[k];
      if (c.debut) periode(s, c.debut);
      return json(s);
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
    if (!/^Bearer (rk|sk)_test_/.test(r.headers.get("authorization") ?? "")) return erreur(401, "api_key_invalid");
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
      const c = { id: id("cus"), email: corps.email, metadata: { titulaire: corps["metadata[titulaire]"] } };
      etat.clients[c.id] = c;
      return json(c);
    }
    if (r.method === "POST" && chemin === "/v1/checkout/sessions") {
      const s = { ...corps, id: id("cs"), url: `https://checkout.stripe.example/${n}` };
      etat.sessions[s.id] = s;
      return json({ id: s.id, url: s.url });
    }
    if (r.method === "GET" && morceaux[1] === "checkout" && morceaux[3]) {
      const s = etat.sessions[morceaux[3]];
      return s ? json({ id: s.id, client_reference_id: s.client_reference_id, subscription: s.subscription ?? null, status: s.status ?? "open" }) : erreur(404, "resource_missing");
    }
    if (morceaux[1] === "subscriptions" && morceaux[2]) {
      const s = etat.abonnements[morceaux[2]];
      if (!s) return erreur(404, "resource_missing");
      if (r.method === "GET") return json(s);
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
    if (r.method === "GET" && chemin === "/v1/invoices") {
      const l = Object.values(etat.factures).filter((f) => f.parent.subscription_details.subscription === corps.subscription && (!corps.status || f.status === corps.status));
      return json({ data: l.reverse().slice(0, Number(corps.limit ?? 10)) });
    }
    if (r.method === "GET" && morceaux[1] === "invoices" && morceaux[2]) return etat.factures[morceaux[2]] ? json(etat.factures[morceaux[2]]) : erreur(404, "resource_missing");
    if (r.method === "POST" && chemin === "/v1/credit_notes") {
      etat.avoirs.push(corps);
      return json({ id: id("cn"), ...corps });
    }
    return erreur(404, "resource_missing");
  },
};
