import { cloneElement, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PageArgentEntreprise from "@/app/admin/(espace)/entreprises/[id]/argent/page";
import PageSuivi from "@/app/admin/(espace)/entreprises/[id]/page";
import { EcranArgent } from "@/app/admin/(espace)/argent/cadre";
import PageArgent from "@/app/admin/(espace)/argent/page";
import { EcranTarifs } from "@/app/admin/(espace)/argent/tarifs/edition";
import PageTarifs from "@/app/admin/(espace)/argent/tarifs/page";
import VueEnsemble from "@/app/admin/(espace)/page";
import { TAG } from "@/lib/admin/textes-argent";
import type { Suivi, Tarifs } from "@/lib/admin/atelier";
import { creerRole } from "@/lib/admin/roles";
import { TA } from "@/lib/admin/textes";
import { TV } from "@/lib/admin/textes-vue";
import { TE } from "@/lib/admin/textes-entreprises";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, membre } from "./aides";

// Les coûts et les tarifs à l'écran, sans réseau : l'écran Tarifs, les onglets Suivi et Argent d'une entreprise, la vue d'ensemble, appelés comme Next.js
// les rend (session, base et atelier simulés, un lien est un simple <a>), puis dessinés en HTML. Ce qu'un membre sans
// couts.voir reçoit ne contient aucun coût, ni à l'écran ni dans les props d'un composant du navigateur.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, qui: null as string | null }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/base", async (original) => ({
  ...(await original<typeof import("@/lib/base")>()),
  pret: async () => etat.db,
  donnees: () => etat.db,
}));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  session: async () => (etat.qui ? { user: { id: etat.qui, email: `${etat.qui}@megga.test`, name: etat.qui } } : null),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("404");
  },
  useRouter: () => ({ refresh: () => {} }),
}));
vi.mock("next/link", async () => {
  const { createElement } = await import("react");
  return { useLinkStatus: () => ({ pending: false }), default: (p: { href: string; className?: string; children?: ReactNode }) => createElement("a", { href: p.href, className: p.className }, p.children) };
});

const simule = vi.hoisted(() => ({ appels: [] as string[], suivis: {} as Record<string, unknown>, tarifs: {} as unknown, factures: [] as unknown[] }));
vi.mock("@/lib/admin/atelier", async (original) => {
  const vrai = await original<typeof import("@/lib/admin/atelier")>();
  const noter = (quoi: string) => simule.appels.push(quoi);
  const client = (id: string, entreprise: string, enService: number | null) =>
    ({ id, nom_agent: "Lou", entreprise, version_en_service: enService, derniere_version: 1, gere_par_megga: false });
  const clients = [client("boulangerie-essai", "Boulangerie des Essais", 1), client("chalet-essai", "Chalet des Essais", 1),
    client("librairie-essai", "Librairie des Essais", null)];
  return {
    ...vrai,
    atelier: {
      ...vrai.atelier,
      clients: async () => (noter("clients"), { clients, porte: true }),
      client: async (id: string) => (noter(`client ${id}`), { ...clients.find((c) => c.id === id), config: { modeles: { principal: "claude-sonnet-5-5" } } }),
      suivi: async (id: string) => (noter(`suivi ${id}`), simule.suivis[id]),
      alertes: async (id: string) => (noter(`alertes ${id}`), { periode_jours: 7, alertes: [] }),
      tarifs: async () => (noter("tarifs"), simule.tarifs),
      releves: async (jours: number) => (noter(`releves ${jours}`), RELEVES),
      payants: async () => (noter("payants"), PAYANTS),
      factures: async (jours: number) => (noter(`factures ${jours}`), { factures: [] }),
      facturesDe: async (id: string) => (noter(`factures de ${id}`), { client: id, factures: simule.factures }),
      parrainages: async () => (noter("parrainages"), { parrainages: [{ filleul: "boulangerie-essai", parrain: "chalet-essai", code: "ABCDEFGH", etat: "inscrit" }] }),
    },
  };
});
vi.mock("@/lib/admin/atelier-entreprises", async (original) => ({
  ...(await original<typeof import("@/lib/admin/atelier-entreprises")>()),
  atelierEntreprises: {
    parrainage: async (id: string) => (simule.appels.push(`parrainage ${id}`), { code: "BQ7Q2KXM", suspendu: false, inscrits: 3, recompenses: 1 }),
  },
}));

const TARIFS: Tarifs = { devise: "USD", modeles: { "claude-sonnet-5-5": { entree: 3, sortie: 15, cache_lecture: 0.3, cache_ecriture: 3.75 } },
  voix_par_1000_caracteres: null, par_vocal_entendu: null };

const suivi = (id: string, couts: Suivi["couts"]): Suivi => ({
  id, nom_agent: "Lou", entreprise: id, version_en_service: 1, derniere_version: 1, gere_par_megga: false, periode_jours: 7,
  activite: { tours: 10, tours_api: 0, tours_en_echec: 0, secours: 1, personnes: 2, rappels_en_attente: 0, modeles: {}, journal: {} },
  couts,
});
const LISIBLES = { devise: "USD", postes: { "claude-sonnet-5-5": 1.8507 }, total: 1.8507, sans_tarif: ["deepseek-v4-pro", "voix"] };
// Le relevé chiffré que lit la vue d'ensemble (GET /atelier/releves) : hissé, la simulation de l'atelier le rend.
const RELEVES = vi.hoisted(() => {
  const jour = (cout: number) => ({ tours: 5, tours_api: 0, tours_en_echec: 0, secours: 0, personnes: 1, cout, postes: { "claude-sonnet-5-5": cout * 0.75, voix: cout * 0.25 },
    delais: { lecture: { nombre: 0, moyenne: null }, reponse: { nombre: 1, moyenne: 4 }, lentes: 0 } });
  const client = (id: string, entreprise: string, cout: number, sansTarif: string[], autres = {}) => ({
    id, entreprise, zone: "europe", actif: true, version_en_service: 1, ecart: false, releve_le: 1, silencieux: false,
    etat: { demarre: true, pannes_en_cours: [] }, totaux: { tours: 10, tours_api: 0, tours_en_echec: 0, secours: 1, cout, sans_tarif: sansTarif },
    jours: { "2026-11-19": jour(cout / 2), "2026-11-20": jour(cout / 2) }, ...autres });
  return { depuis: "2026-11-14", periode_jours: 7, devise: "USD", clients: [
    client("boulangerie-essai", "Boulangerie des Essais", 1.8507, ["deepseek-v4-pro", "voix"]),
    client("chalet-essai", "Chalet des Essais", 0, [], { silencieux: true }),
  ] };
});
const ILLISIBLES = { erreur: "activité illisible" };
// Les abonnés du mois en cours (GET /abonnements) : la boulangerie, près de son enveloppe vide.
const PAYANTS = vi.hoisted(() => {
  const mois = { debut: "2026-11-01" };
  const ligne = { client: "boulangerie-essai", entreprise: "Boulangerie des Essais", forfait_inconnu: false, mois, enveloppe: 1000,
    consommees: 960, reste: 40, proche: true, recharges: { nombre: 0, conversations: 0, prix: 0 }, revenu: 290, cout: 1.8507, marge: 288.1493,
    abonnement: { forfait: "essentiel", rythme: "mensuel" as const, statut: "actif" as const, debut: "2026-11-01", seuil_recharge: null } };
  return { devise: "USD", devise_couts: "USD", releve_lisible: true, clients: [ligne],
    catalogue: { devise: "USD", multiplicateur: 5, forfaits: [{ id: "essentiel", nom: "Essentiel", prix_mensuel: 290, conversations: 1000,
      remise_annuelle: 15, recharge: { conversations: 500, prix: 90 } }] },
    totaux: { essai: 0, actif: 1, retard: 0, parti: 0, revenu: 290, cout: 1.8507, marge: 288.1493, proches: 1 } };
});

/** Les composants async du serveur (BlocMoteur) se rendent d'abord ; le reste se dessine en HTML. */
async function resoudre(n: unknown): Promise<unknown> {
  if (Array.isArray(n)) return Promise.all(n.map(resoudre));
  if (!isValidElement(n)) return n;
  const el = n as ReactElement<{ children?: unknown }>;
  if (typeof el.type === "function" && el.type.constructor.name === "AsyncFunction") {
    return resoudre(await (el.type as (p: unknown) => Promise<unknown>)(el.props));
  }
  return el.props.children === undefined ? el : cloneElement(el, { children: await resoudre(el.props.children) } as never);
}
const html = async (n: unknown) => renderToStaticMarkup((await resoudre(n)) as ReactNode);
const enHtml = (t: string) => t.replaceAll("'", "&#x27;");

/** Les éléments d'un type dans l'arbre rendu par une page, sans rien dessiner. */
function elements(n: unknown, type: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(n)) return n.flatMap((x) => elements(x, type));
  if (!isValidElement(n)) return [];
  const el = n as ReactElement<Record<string, unknown>>;
  return [...(el.type === type ? [el] : []), ...Object.values(el.props).flatMap((v) => elements(v, type))];
}


const tarifs = () => PageTarifs({ searchParams: Promise.resolve({}) } as never);
const suiviDe = (id: string) => PageSuivi({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) } as never);
const argentDe = (id: string) => PageArgentEntreprise({ params: Promise.resolve({ id }) } as never);
const vue = () => VueEnsemble({ searchParams: Promise.resolve({}) } as never);
// Lu en USD, la devise des forfaits et des coûts de l'essai : aucun taux à chercher (la conversion : argent-devises.test.ts).
const mois = (devise = "USD") => PageArgent({ searchParams: Promise.resolve({ devise }) } as never);
/** La page « Tout voir » des abonnements du mois (Bientôt à court, En retard), dessinée comme à son ouverture. */
const abonnements = async () => {
  const [ecran] = elements(await resoudre(await mois()), EcranArgent);
  return html((ecran.props.pages as Record<string, { contenu: unknown }>).abonnements.contenu);
};

beforeEach(async () => {
  etat.db = await baseEssai();
  simule.appels = [];
  simule.tarifs = TARIFS;
  simule.factures = [];
  simule.suivis = { "boulangerie-essai": suivi("boulangerie-essai", LISIBLES), "chalet-essai": suivi("chalet-essai", ILLISIBLES) };
  const s = acces({ superadmin: true });
  const lectureCouts = await creerRole(etat.db, s, { nom: "Coûts en lecture", droits: ["clients.voir", "couts.voir"] });
  await membre(etat.db, { utilisateur: "finance", role: "finance" });
  await membre(etat.db, { utilisateur: "lecteur", role: "lecture" });
  await membre(etat.db, { utilisateur: "comptable", role: lectureCouts.id });
  await membre(etat.db, { utilisateur: "invite", role: "administration", externe: true, perimetre: ["boulangerie-essai"] });
});

describe("l'écran Tarifs", () => {
  it("sans couts.voir (Lecture, un externe quel que soit son rôle) : 404, l'atelier jamais lu", async () => {
    for (const qui of ["lecteur", "invite"]) {
      etat.qui = qui;
      await expect(tarifs(), qui).rejects.toThrow("404");
    }
    expect(simule.appels).toEqual([]);
  });

  it("deux modèles sur un même poste : une seule ligne, les valeurs du premier tarifé, aucun modèle nommé", () => {
    const t = { devise: "USD", modeles: { "modele-a": { entree: 3, sortie: 15 }, "modele-b": { entree: 1, sortie: 5 } }, voix_par_1000_caracteres: null, par_vocal_entendu: null } as unknown as Tarifs;
    const h = renderToStaticMarkup(
      createElement(EcranTarifs, { tarifs: t, proposes: ["modele-c"], postes: { "modele-a": "raisonnement", "modele-b": "raisonnement", "modele-c": "raisonnement" }, regler: true }),
    );
    expect(h.match(/class="ag-modele"/g)).toHaveLength(1);
    expect(h).toContain(`<b class="ag-modele">${TE.postes.raisonnement}</b>`);
    expect(h).toContain(TA.montant(3));
    expect(h).not.toContain("modele-");
  });

  it("couts.voir sans tarifs.regler : en lecture seule, sans « Modifier » ni aucun champ", async () => {
    etat.qui = "comptable";
    const arbre = await tarifs();
    expect(elements(arbre, EcranTarifs).map((e) => e.props.regler)).toEqual([false]);
    const h = await html(arbre);
    // Aucun modèle nommé : le principal des agents raisonne, le reste est le rapide (ni texte, ni title, ni aria-label).
    expect(h).toContain(`<b class="ag-modele">${TE.postes.raisonnement}</b>`);
    expect(h).toContain(enHtml(TA.sansTarif(TE.postes.rapide)));
    expect(h).not.toContain("claude");
    expect(h).not.toContain("deepseek");
    expect(h).not.toMatch(/<(input|form)\b/);
    expect(h).not.toContain(`>${TAG.modifier}<`);
  });

  it("avec tarifs.regler : l'écran reçoit les tarifs et les modèles vus sans tarif ; seuls les suivis sont lus, aucune alerte", async () => {
    etat.qui = "finance";
    const arbre = await tarifs();
    const [ecran] = elements(arbre, EcranTarifs);
    expect(ecran.props).toEqual({
      tarifs: TARIFS,
      proposes: ["deepseek-v4-pro"],
      postes: { "claude-sonnet-5-5": "raisonnement", "deepseek-v4-pro": "rapide" },
      regler: true,
    });
    expect(await html(arbre)).toContain(`>${TAG.modifier}<`);
    // Les configurations des agents en service, pour ranger les modèles en postes.
    expect(simule.appels.sort()).toEqual(["client boulangerie-essai", "client chalet-essai", "clients", "clients", "suivi boulangerie-essai", "suivi chalet-essai", "tarifs"]);
  });
});

describe("l'onglet Suivi", () => {
  it("aucun coût, avec ou sans couts.voir : l'argent a son onglet", async () => {
    for (const qui of ["comptable", "lecteur"]) {
      etat.qui = qui;
      const h = await html(await suiviDe("boulangerie-essai"));
      for (const m of [TA.montant(1.8507), "USD", "deepseek"]) expect(h, `${qui} ${m}`).not.toContain(m);
    }
  });
});

describe("l'onglet Argent d'une entreprise", () => {
  // Le mois des abonnés simulés (novembre 2026), figé à son dernier jour, comme le dossier du mois.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T12:00:00+01:00"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("sans couts.voir (Lecture, un externe quel que soit son rôle) : 404, l'atelier jamais lu", async () => {
    for (const qui of ["lecteur", "invite"]) {
      etat.qui = qui;
      await expect(argentDe("boulangerie-essai"), qui).rejects.toThrow("404");
    }
    expect(simule.appels).toEqual([]);
  });

  it("avec couts.voir : le revenu, le coût et la marge du mois, les conversations sur l'enveloppe, le paiement, l'abonnement, le parrainage", async () => {
    etat.qui = "comptable";
    const h = await html(await argentDe("boulangerie-essai"));
    expect(h).toContain(TA.montant(290));
    expect(h).toContain(TA.montant(1.85));
    expect(h).toContain(TA.multipleDe(156.7));
    expect(h).toContain(enHtml(TE.surN((1000).toLocaleString("fr-CH"))));
    expect(h).toContain('aria-valuenow="960"');
    expect(h).toContain("data-limite");
    expect(h).toContain("01.12.2026"); // la prochaine facture, un mois après le début du mois de l'abonné
    expect(h).toContain("01.11.2026");
    expect(h).toContain("BQ7Q2KXM");
    expect(h).toContain("Chalet des Essais"); // le parrain, par son nom
    expect(h).toContain(TE.aucuneRecharge);
    // le coût par poste, rangé comme la toile : jamais un modèle nommé
    expect(h).toContain(`<span>${TE.postes.raisonnement}</span>`);
    expect(h).toContain(`<span>${TE.postes.voix}</span>`);
    expect(h).not.toContain("claude");
    // sans tarifs.regler : aucun geste
    for (const g of [TA.recharger, TE.changerCode, TA.lienPaiementCourt]) expect(h, g).not.toContain(`>${g}<`);
    expect(simule.appels.sort()).toEqual(["client boulangerie-essai", "clients", "factures de boulangerie-essai", "parrainage boulangerie-essai", "parrainages", "payants", "releves 31"]);
    for (const g of [TE.payerSurFacture, TE.etablirContrat, TE.resilier]) expect(h, g).not.toContain(`>${g}<`);
    expect(h).toContain(TE.aucuneFacture);
  });

  it("avec tarifs.regler : recharger hors Stripe, le lien de paiement, changer de code", async () => {
    etat.qui = "finance";
    const h = await html(await argentDe("boulangerie-essai"));
    for (const g of [TA.recharger, TE.changerCode, TA.lienPaiementCourt, TE.payerSurFacture, TE.etablirContrat]) expect(h, g).toContain(`>${g}<`);
    expect(h).not.toContain(`>${TE.resilier}<`); // rien d'encaissé
  });

  it("payée sur facture : le contrat, le retard, la fin prévue ou la résiliation, et ses factures avec le virement à noter", async () => {
    etat.qui = "finance";
    const avant = PAYANTS.clients[0];
    const le = (j: string) => Date.parse(`${j}T12:00:00Z`) / 1000;
    const contrat = { nom: "Entreprise", prix_mensuel: 3500, devise: "CHF", conversations: 5000, remise_annuelle: 0, recharge: null, mise_en_service: 7500,
      paiement: "facture", echeance_jours: 45, bon_de_commande: "PO-14" };
    const stripe = { relie: true, recharge_en_cours: false, encaissement: "facture", fin_prevue: null as number | null, periode_fin: le("2026-12-18"), ecart_prix: null as number | null };
    const ligne = (x: object = {}, s: object = {}) => ({ ...avant, devise: "CHF", contrat, abonnement: { ...avant.abonnement, forfait: "sur-contrat" }, stripe: { ...stripe, ...s }, ...x }) as never;
    const f = { id: "in_1", numero: "MEGGA-0001", quand: le("2026-11-07"), echeance: le("2026-12-22"), statut: "a_payer", montant: 11000, reste: 1000, devise: "CHF",
      lien: "https://invoice.stripe.com/i/1", pdf: null };
    try {
      simule.factures = [f, { ...f, id: "in_2", numero: "MEGGA-0002", statut: "payee" }];
      PAYANTS.clients[0] = ligne({ retard_depuis: le("2026-11-20") });
      let h = await html(await argentDe("boulangerie-essai"));
      for (const t of [TE.encaissements.facture, TE.joursN(45), "20.11.2026", "18.12.2026", TA.montantEn(3500, "CHF"), TA.montantEn(7500, "CHF"), "PO-14", "MEGGA-0001", `reste ${TA.montantEn(1000, "CHF")}`, TE.statutsFacture.payee]) expect(h, t).toContain(enHtml(t));
      for (const g of [TE.resilier, TE.modifierContrat, TE.paiementRecu, TA.portailPaiementCourt]) expect(h, g).toContain(`>${g}<`);
      expect(h.split(`>${TE.paiementRecu}<`)).toHaveLength(2); // la facture payée n'attend plus rien
      for (const g of [TE.payerSurFacture, TE.annulerResiliation, TE.appliquerPrix]) expect(h, g).not.toContain(`>${g}<`);
      // La mise en service dont la facture n'est pas partie se dit, tant qu'elle n'est pas facturée.
      expect(h).toContain(enHtml(TE.miseEnServiceAFacturer));
      PAYANTS.clients[0] = ligne({}, { mise_en_service_facturee: true });
      expect(await html(await argentDe("boulangerie-essai"))).not.toContain(enHtml(TE.miseEnServiceAFacturer));
      PAYANTS.clients[0] = ligne({ contrat: { ...contrat, mise_en_service: 0 } });
      expect(await html(await argentDe("boulangerie-essai"))).not.toContain(enHtml(TE.miseEnServiceAFacturer));
      PAYANTS.clients[0] = ligne({}, { fin_prevue: le("2026-12-07") });
      h = await html(await argentDe("boulangerie-essai"));
      expect(h).toContain("07.12.2026");
      expect(h).toContain(`>${TE.annulerResiliation}<`);
      for (const t of [`>${TE.resilier}<`, TE.prochaineFacture]) expect(h, t).not.toContain(t);
      // Un forfait dont le prix a changé : l'écart, et le geste pour l'appliquer.
      PAYANTS.clients[0] = { ...avant, stripe: { ...stripe, encaissement: "carte", ecart_prix: 250 } } as never;
      h = await html(await argentDe("boulangerie-essai"));
      expect(h).toContain(enHtml(TE.ecartPrix(TA.montantEn(250, "USD"), TA.montantEn(290, "USD"))));
      expect(h).toContain(`>${TE.appliquerPrix}<`);
      // Un contrat payé sur facture, pas encore ouvert : jamais un lien de paiement par carte.
      PAYANTS.clients[0] = ligne({}, { relie: false, encaissement: null });
      h = await html(await argentDe("boulangerie-essai"));
      expect(h).toContain(`>${TE.payerSurFacture}<`);
      expect(h).not.toContain(`>${TA.lienPaiementCourt}<`);
      expect(h).not.toContain(enHtml(TE.miseEnServiceAFacturer)); // elle partira avec la première facture
    } finally {
      PAYANTS.clients[0] = avant;
    }
  });

  it("une entreprise sans abonnement : « Aucun abonnement », sans chiffre du mois", async () => {
    etat.qui = "comptable";
    const h = await html(await argentDe("chalet-essai"));
    expect(h).toContain(TE.aucunAbonnement);
    expect(h).not.toContain(TA.montant(290));
    expect(h).not.toContain(`>${TE.etablirContrat}<`);
    etat.qui = "finance"; // qui règle les tarifs part de là : un contrat, ou un forfait
    const regle = await html(await argentDe("chalet-essai"));
    expect(regle).toContain(`>${TE.etablirContrat}<`);
    expect(regle).toContain('href="/admin/argent/forfaits"');
  });
});

describe("la vue d'ensemble", () => {
  // Lot D2 (modèle Dossiers) : l'activité et la santé, jamais l'argent, même avec couts.voir ; les coûts sont dans Argent.
  it("ni tuile ni montant ni devise ni bandeau des coûts, avec ou sans couts.voir", async () => {
    for (const qui of ["lecteur", "comptable"]) {
      etat.qui = qui;
      const h = await html(await vue());
      for (const m of [`>${TA.cout}<`, "USD", TA.montant(1.8507), "deepseek", enHtml(TA.coutsIllisibles("Chalet des Essais"))]) expect(h, `${qui} ${m}`).not.toContain(m);
    }
  });

  it("le relevé chiffré seul : aucun suivi ni aucune alerte de client ; la santé, la réponse", async () => {
    etat.qui = "comptable";
    const h = await html(await vue());
    // 30 jours d'abord ; le jour (la santé, maintenant) et deux périodes (la variation des personnes) ; la liste des clients
    // ne réveille aucun conteneur non plus.
    expect(simule.appels.sort()).toEqual(["clients", "releves 1", "releves 30", "releves 60"]);
    expect(h).toContain(TA.surEnForme(2)); // un des deux est silencieux
    expect(h).toContain(TA.etatsVue.silencieux());
    expect(h).toContain(`>${TV.reponse}<`);
    expect(h).toContain(`${TV.uneDecimale(4)}<small>s</small>`);
  });
});

describe("le dossier du mois (Argent)", () => {
  // Les abonnés et le relevé simulés sont ceux de novembre 2026 : le mois en cours y est figé, à son dernier jour (la page
  // lit le jour de Zurich, jourZurich(new Date())). Sans cela, l'essai tombait le 1er décembre.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T12:00:00+01:00"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("sans couts.voir (Lecture, un externe quel que soit son rôle) : 404, l'atelier jamais lu", async () => {
    for (const qui of ["lecteur", "invite"]) {
      etat.qui = qui;
      await expect(mois(), qui).rejects.toThrow("404");
    }
    expect(simule.appels).toEqual([]);
  });

  it("avec couts.voir : le revenu, le coût, la marge, les abonnés à court ; sans tarifs.regler, pas de recharge", async () => {
    etat.qui = "comptable";
    const h = await html(await mois());
    expect(h).toContain(`>${TA.nombre(290)}<small>$</small>`);
    expect(h).toContain(`${TA.nombre(2)} $`);
    expect(h).toContain(TA.multipleDe(156.7));
    expect(h).toContain(`>${TAG.revenuParOffre}<`);
    expect(h).toContain(enHtml(TA.conversationsSur(960, 1000)));
    expect(h).not.toContain(`>${TA.recharger}<`);
    expect(h).not.toContain("claude");
    // Le mois civil entier, du 1er à aujourd'hui ; les configurations des agents en service, pour ranger les modèles en postes.
    expect(simule.appels.sort()).toEqual(["client boulangerie-essai", "client chalet-essai", "clients", "clients", "factures 92", "payants", "releves 31"]);
  });

  it("un abonné en retard : le lien de paiement sans Stripe, le portail relié à Stripe, avec tarifs.regler seulement", async () => {
    const avant = PAYANTS.clients[0];
    const enRetard = (stripe?: { relie: boolean; recharge_en_cours: boolean }) =>
      ({ ...avant, proche: false, abonnement: { ...avant.abonnement, statut: "retard" }, ...(stripe ? { stripe } : {}) }) as never;
    try {
      PAYANTS.clients[0] = enRetard();
      etat.qui = "comptable";
      expect(await abonnements()).not.toContain(`>${TA.lienPaiementCourt}<`);
      etat.qui = "finance";
      expect(await abonnements()).toContain(`>${TA.lienPaiementCourt}<`);
      PAYANTS.clients[0] = enRetard({ relie: true, recharge_en_cours: false });
      const h = await abonnements();
      expect(h).toContain(`>${TA.portailPaiementCourt}<`);
      expect(h).not.toContain(`>${TA.lienPaiementCourt}<`);
    } finally {
      PAYANTS.clients[0] = avant;
    }
  });

  it("avec tarifs.regler : « Recharger » la recharge du forfait d'un abonné à court ; relié à Stripe, jamais à la main", async () => {
    etat.qui = "finance";
    expect(await html(await mois())).toContain(`>${TA.recharger}<`);
    const avant = PAYANTS.clients[0];
    PAYANTS.clients[0] = { ...avant, stripe: { relie: true, recharge_en_cours: false } } as never;
    try {
      expect(await html(await mois())).not.toContain(`>${TA.recharger}<`);
    } finally {
      PAYANTS.clients[0] = avant;
    }
  });
});
