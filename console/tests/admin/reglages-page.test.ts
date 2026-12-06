import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AvantAlertes from "@/app/admin/(espace)/alertes/page";
import AvantRegles from "@/app/admin/(espace)/alertes/regles/page";
import { AjouterRegle, LignesRegles, listeAEnvoyer } from "@/app/admin/(espace)/reglages/alertes";
import { CadreReglages } from "@/app/admin/(espace)/reglages/cadre";
import { AjouterDestination, LignesDestinations } from "@/app/admin/(espace)/reglages/destinations";
import ListeReglages from "@/app/admin/(espace)/reglages/layout";
import PageAlertes from "@/app/admin/(espace)/reglages/alertes/page";
import PageDestinations from "@/app/admin/(espace)/reglages/destinations/page";
import { RefusChamps, type AlertesEnvoyees, type RegleAlerte } from "@/lib/admin/atelier";
import { TA } from "@/lib/admin/textes";
import type { Base } from "@/lib/donnees/base";
import { baseEssai, membre, roleVide } from "./aides";

// Les Réglages en Dossiers (lot D5), appelés comme Next.js les rend (session, base et atelier simulés) : la liste ouverte à tout
// membre, les alertes et leurs destinations à un périmètre complet seulement, réglées avec alertes.regler ; les adresses d'avant
// y mènent.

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
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
  useSelectedLayoutSegment: () => null,
}));
vi.mock("next/link", async () => {
  const { createElement } = await import("react");
  return { useLinkStatus: () => ({ pending: false }), default: (p: { href: string; className?: string; children?: ReactNode }) => createElement("a", { href: p.href, className: p.className }, p.children) };
});

const ALERTES: AlertesEnvoyees = {
  mesures: { taux_echec: { libelle: "Tours en échec", unite: "%" }, cout: { libelle: "Coût des modèles et de la voix", unite: "devise" } },
  fenetre_max: 7,
  proposees: false,
  regles: [
    { id: "echecs", nom: "Échecs en hausse", mesure: "taux_echec", comparaison: ">", alerte: 2, avertissement: null, fenetre_jours: 1, sans_donnees: "ok",
      clients: [], destinations: ["courriel", "slack"], rappel_heures: 0, en_pause: false },
    { id: "cout", nom: "Coût du jour", mesure: "cout", comparaison: ">", alerte: 200, avertissement: null, fenetre_jours: 1, sans_donnees: "ok",
      clients: [], destinations: ["courriel"], rappel_heures: 0, en_pause: false },
  ],
  destinations: [{ id: "courriel", genre: "courriel", adresse: "alertes@megga.ai" }, { id: "slack", genre: "slack", adresse: "https://hooks.slack.com/…cret" }],
  etats: [{ regle: "echecs", client: "garage-essai", etat: "avertissement", depuis: 1_800_000_000, valeur: 2.4, envoye_le: null }],
};
const simule = vi.hoisted(() => ({ appels: [] as string[], alertes: null as unknown }));
vi.mock("@/lib/admin/atelier", async (original) => {
  const vrai = await original<typeof import("@/lib/admin/atelier")>();
  return {
    ...vrai,
    atelier: {
      ...vrai.atelier,
      alertesEnvoyees: async () => {
        simule.appels.push("alertes");
        if (simule.alertes instanceof Error) throw simule.alertes;
        return simule.alertes;
      },
      tarifs: async () => ({ devise: "CHF", modeles: {}, voix_par_1000_caracteres: null, par_vocal_entendu: null }),
    },
  };
});

/** Les composants async du serveur se rendent d'abord (un dossier) ; le reste reste tel quel. */
async function resoudre(n: unknown): Promise<unknown> {
  if (Array.isArray(n)) return Promise.all(n.map(resoudre));
  if (!isValidElement(n)) return n;
  const el = n as ReactElement<{ children?: unknown }>;
  if (typeof el.type === "function" && el.type.constructor.name === "AsyncFunction") {
    return resoudre(await (el.type as (p: unknown) => Promise<unknown>)(el.props));
  }
  return el.props.children === undefined ? el : cloneElement(el, { children: await resoudre(el.props.children) } as never);
}
const alertes = async () => resoudre(await PageAlertes());
const destinations = async () => resoudre(await PageDestinations());

function elements(n: unknown, type: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(n)) return n.flatMap((x) => elements(x, type));
  if (!isValidElement(n)) return [];
  const el = n as ReactElement<Record<string, unknown>>;
  return [...(el.type === type ? [el] : []), ...Object.values(el.props).flatMap((v) => elements(v, type))];
}

beforeEach(async () => {
  etat.db = await baseEssai();
  simule.appels = [];
  simule.alertes = ALERTES;
  await membre(etat.db, { utilisateur: "exploitant", role: "exploitation" });
  await membre(etat.db, { utilisateur: "lecteur", role: "lecture" });
  await membre(etat.db, { utilisateur: "limite", role: "exploitation", perimetre: ["garage-essai"] });
  await membre(etat.db, { utilisateur: "vide", role: await roleVide(etat.db) });
  etat.qui = "exploitant";
});

describe("la liste des Réglages", () => {
  // La mise en page rend son préchargeur, puis la partie gardée (gardePage), appelée ici comme React le ferait.
  const cadre = async () => {
    const [, gardee] = (ListeReglages({ children: null } as never) as ReactElement<{ children: ReactElement<Record<string, unknown>>[] }>).props.children;
    return elements(await (gardee.type as (p: unknown) => Promise<unknown>)(gardee.props), CadreReglages)[0].props;
  };

  // Les lignes n'ont pas de sous-titre (Julien, 06.12.2026) : la liste ne lit jamais l'atelier.
  it("Mon compte pour tout membre, son nom ; les alertes et leurs destinations pour un périmètre complet, sans lire l'atelier", async () => {
    expect(await cadre()).toMatchObject({ compte: { nom: "exploitant" }, alertes: true });
    expect(simule.appels).toEqual([]);
  });

  it("sans périmètre complet ou sans droit : Mon compte seul", async () => {
    for (const qui of ["limite", "vide"]) {
      etat.qui = qui;
      expect(await cadre(), qui).toMatchObject({ alertes: false });
    }
    expect(simule.appels).toEqual([]);
  });
});

describe("le dossier des alertes", () => {
  it("une règle neuve prend un identifiant libre tiré de la mesure choisie ; la règle ouverte garde le sien, à sa place", () => {
    const regles: RegleAlerte[] = [{ id: "cout", nom: "Coût du jour", mesure: "cout", comparaison: ">", alerte: 200, avertissement: null, fenetre_jours: 1,
      sans_donnees: "ok", clients: [], destinations: [], rappel_heures: 0, en_pause: false }];
    // La fenêtre s'est ouverte sur la première mesure, puis « Coût » a été choisi : l'identifiant suit la mesure choisie.
    const l: Parameters<typeof listeAEnvoyer>[2] = { id: "", nom: "Coût du soir", mesure: "cout", comparaison: ">=", alerte: "150", avertissement: "",
      fenetre_jours: "1", sans_donnees: "ok", clients: [], destinations: [], rappel_heures: "0", en_pause: false };
    const liste = listeAEnvoyer(regles, null, l);
    expect(liste.map((r) => r.id)).toEqual(["cout", "cout-2"]);
    expect(liste[1]).toMatchObject({ mesure: "cout", alerte: 150, avertissement: null, fenetre_jours: 1, rappel_heures: 0 });
    expect(listeAEnvoyer(regles, regles[0], { ...l, id: "cout" }).map((r) => [r.id, r.alerte])).toEqual([["cout", 150]]);
  });

  it("chaque règle en mots et son état ; avec alertes.regler, « Ajouter une règle » et les lignes qui s'ouvrent", async () => {
    const arbre = await alertes();
    const lignes = elements(arbre, LignesRegles)[0].props;
    expect(lignes.modifiable).toBe(true);
    expect(lignes.vues).toMatchObject([
      { regle: { id: "echecs" }, sous: `Tours en échec ${TA.comparaisons[">"]} 2 %`, etat: { texte: TA.etatsAlerte.avertissement, classe: "text-warn" } },
      { regle: { id: "cout" }, sous: `Coût des modèles et de la voix ${TA.comparaisons[">"]} 200 CHF`, etat: { texte: TA.etatsAlerte.ok, classe: "text-ok" } },
    ]);
    expect(elements(arbre, AjouterRegle)).toHaveLength(1);
  });

  it("en lecture (clients.voir, périmètre complet) : les règles sans geste ; un périmètre limité : 404 sans lire l'atelier", async () => {
    etat.qui = "lecteur";
    const arbre = await alertes();
    expect(elements(arbre, LignesRegles)[0].props.modifiable).toBe(false);
    expect(elements(arbre, AjouterRegle)).toEqual([]);
    simule.appels = [];
    etat.qui = "limite";
    await expect(alertes()).rejects.toThrow("404");
    expect(simule.appels).toEqual([]);
  });

  it("l'atelier muet : sa phrase, sans ligne ni geste", async () => {
    simule.alertes = new RefusChamps(502, TA.atelierInjoignable);
    const arbre = await alertes();
    expect([elements(arbre, LignesRegles).length, elements(arbre, AjouterRegle).length]).toEqual([0, 0]);
    expect(renderToStaticMarkup(arbre as ReactNode)).toContain(TA.atelierInjoignable.replaceAll("'", "&#x27;"));
  });
});

describe("le dossier des destinations", () => {
  it("le genre et l'adresse (masquée par l'atelier), les règles qui y envoient ; « Ajouter » avec alertes.regler", async () => {
    const arbre = await destinations();
    expect(elements(arbre, LignesDestinations)[0].props).toEqual({ modifiable: true, vues: [
      { id: "courriel", type: "courriel", nom: TA.genreEtAdresse("E-mail", "alertes@megga.ai"), genre: "E-mail", adresse: "alertes@megga.ai", sous: TA.toutesLesRegles },
      { id: "slack", type: "slack", nom: TA.genreEtAdresse("Slack", "https://hooks.slack.com/…cret"), genre: "Slack", adresse: "https://hooks.slack.com/…cret", sous: "Échecs en hausse" },
    ] });
    expect(elements(arbre, AjouterDestination)[0].props).toEqual({ pris: ["courriel", "slack"] });
    etat.qui = "lecteur";
    const lecture = await destinations();
    expect([elements(lecture, LignesDestinations)[0].props.modifiable, elements(lecture, AjouterDestination).length]).toEqual([false, 0]);
  });
});

describe("les adresses d'avant des alertes", () => {
  it("les règles mènent aux Réglages pour un périmètre complet, aux Clients sinon", async () => {
    etat.qui = "exploitant";
    await expect(AvantRegles()).rejects.toThrow("redirect:/admin/reglages/alertes");
    etat.qui = "limite";
    await expect(AvantRegles()).rejects.toThrow("redirect:/admin/entreprises");
  });

  it("les alertes (les liens des e-mails) mènent à Santé pour qui voit les clients", async () => {
    for (const qui of ["exploitant", "limite"]) {
      etat.qui = qui;
      await expect(AvantAlertes()).rejects.toThrow("redirect:/admin/sante");
    }
    etat.qui = "vide";
    await expect(AvantAlertes()).rejects.toThrow(/^redirect:\/admin$/);
  });
});
