// Le gabarit des e-mails (commun/courriels.ts) contre la maquette validée (version 55) : chaque e-mail rendu avec les
// données de la maquette doit montrer ses textes au mot près, dans les deux thèmes, sans position absolue, avec la
// mascotte là où la maquette la met et nulle part ailleurs ; le titre du téléphone tient dans sa largeur.
import { describe, expect, it } from "vitest";
import {
  ADRESSE_IMAGES,
  CARTE_TELEPHONE,
  type DonneesCourriel,
  couperTitre,
  dateFr,
  echapper,
  francais,
  heureFr,
  largeurTitre,
  largeurTitreTelephone,
  rendreCourriel,
  titreTelephone,
} from "../commun/courriels";
import { EXEMPLES } from "./courriels-exemples";
import MAQUETTE from "./courriels-maquette-v55.json";

interface Entree {
  id: string;
  sujet: string;
  apercu: string;
  titre: string;
  intro?: string;
  corps?: string[];
  details?: [string, string][];
  jauge?: [number, string];
  code?: string;
  note?: string;
  parrain_code?: [string, string];
  lien?: string;
  bouton?: string;
  agent?: [string, string, string];
  bulle?: string;
  demande?: [string, [string, string][]];
  scene?: { largeur: number; gauche?: number; titre_min?: number; titre_max?: number };
  /** Les lignes du titre dans mails.html, colonne d'iPhone de 390 px (carte de 350 px), relevées dans Chromium. */
  titre_telephone?: string[];
}
/**
 * Les e-mails de v55 repris de la toile (planches Mail-* et T-Mail-*) : ce qui change par rapport à v55, rendu avec
 * les données de v55 (courriels-exemples.ts). Le titre du téléphone de la toile n'a pas de mascotte : ses coupures ne se
 * comparent pas à celles de v55, seulement à la largeur du coin (essai « titre du téléphone »).
 */
const TOILE: Record<string, Partial<Entree>> = {
  "a-essai": { details: [["Offre", "Plus, au mois"], ["Le 4 déc.", "199 CHF"]] },
  "a-plafond": { titre: "Plafond\u00a0du\u00a0mois atteint : 300 CHF", jauge: undefined, corps: undefined },
  "a-epuises": { sujet: "Vos crédits du mois sont épuisés", titre: "Crédits\u00a0du\u00a0mois épuisés jusqu'au\u00a01 janv.", jauge: undefined },
  "a-reste": { titre: "Il reste 1 200 crédits jusqu'au\u00a01 janv.", jauge: undefined },
  "a-refus": { titre: "Le paiement de\u00a0199\u00a0CHF du\u00a01\u00a0déc.\u00a02026 a\u00a0été\u00a0refusé", intro: undefined, details: undefined, corps: ["Sans paiement, Nilo se met en pause le 15 déc. 2026."] },
};
const maquette = (MAQUETTE as Entree[]).map((m) => (TOILE[m.id] ? { ...m, ...TOILE[m.id], titre_telephone: undefined } : m));
const T = (s: string) => echapper(francais(s));
const THEMES = ["clair", "sombre"] as const;

describe("gabarit des e-mails, maquette v55", () => {
  it("couvre les 37 e-mails de la maquette, un exemple chacun", () => {
    expect(maquette).toHaveLength(37);
    expect(EXEMPLES.map((e) => e.id).sort()).toEqual(maquette.map((m) => m.id).sort());
  });

  for (const m of maquette) {
    const d = EXEMPLES.find((e) => e.id === m.id) as DonneesCourriel;
    for (const theme of THEMES) {
      it(`${m.id}, ${theme} : textes, structure, mascotte`, () => {
        const r = rendreCourriel(d, { theme, annee: 2026 });
        expect(r.sujet).toBe(francais(m.sujet));
        expect(r.apercu).toBe(francais(m.apercu));
        // Le point de coupure après « @ » (<wbr>) n'est pas un texte.
        const h = r.html.replace(/<wbr>/g, "");
        // Le texte caché ouvre le corps.
        expect(h).toMatch(new RegExp(`<body[^>]*>\\s*<div class="m-fond-c" style="display:none;[^"]*">${T(m.apercu).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
        // Le titre (ordinateur) en entier, sans coupure forcée.
        expect(h).toContain(`>${T(m.titre)}</h1>`);
        const textes = [m.intro, ...(m.corps ?? []), m.note, m.bouton, m.lien, m.bulle, ...(m.details ?? []).flat(), m.jauge?.[1], ...(m.parrain_code ?? [])];
        if (m.demande) textes.push(m.demande[0], ...m.demande[1].flat());
        for (const t of textes) if (t) expect(h, t).toContain(`>${T(t)}<`);
        if (m.code) expect(h).toContain(`>${echapper(m.code)}</td>`);
        // L'accroche n'est là que si la maquette en a une ; la ligne d'aide, sauf alertes internes et bouton du support.
        expect(h.includes("max-width:56%")).toBe(!!m.intro);
        expect(h.includes(T("Besoin d'aide ?"))).toBe(!m.id.startsWith("i-") && m.bouton !== "Contacter le support");
        // HTML d'e-mail : tableaux et styles en ligne.
        expect(h).not.toMatch(/position\s*:/);
        expect(h).not.toMatch(/display\s*:\s*(flex|grid)/);
        expect(h).toContain('<html lang="fr"');
        expect(h).toContain(`<meta name="color-scheme" content="${theme === "clair" ? "light" : "dark"} only">`);
        // Toute image a sa taille et un texte de remplacement ; elles viennent toutes de megga.ai/courriels.
        for (const img of h.match(/<img [^>]*>/g) ?? []) {
          expect(img).toMatch(/ width="\d+" height="\d+"/);
          expect(img).toMatch(/ alt="[^"]*"/);
          expect(img).toContain(`src="${ADRESSE_IMAGES}/`);
        }
        // Mascotte en coin : là où la maquette la met, à sa largeur, au thème de l'e-mail ; jamais ailleurs.
        const coin = h.match(/class="m-coin-img" src="([^"]+)" width="(\d+)"/);
        if (m.scene) {
          expect(coin).not.toBeNull();
          expect(coin![1]).toMatch(new RegExp(`-${theme}\\.png$`));
          expect(Number(coin![2])).toBe(m.scene.largeur);
          expect(h).toContain(`padding:10px 0 0 ${m.scene.gauche ?? 6}px`);
        } else {
          expect(coin).toBeNull();
          expect(h).not.toContain("m-t-tel");
        }
        // Le visage rond de l'agent, à côté du titre, pour « Un agent a répondu » et « À valider ».
        expect(h.includes(`${ADRESSE_IMAGES}/visage-`)).toBe(!!m.agent);
        if (m.bulle) expect(h).toContain(`background-color:${m.agent![2]}`);
        // Le récapitulatif : deux colonnes au plus, une information seule sur toute la largeur.
        const seules = (h.match(/colspan="2"/g) ?? []).length;
        expect(seules).toBe((m.details?.length ?? 0) % 2);
        // La version texte reprend le titre et le bouton.
        expect(r.texte).toContain(francais(m.titre));
        if (m.bouton) expect(r.texte).toContain(francais(m.bouton));
      });
    }
  }

  it("aucune mascotte sur les codes, la sécurité, les alertes internes ni la suppression du compte", () => {
    for (const d of EXEMPLES.filter((e) => /^(c-|s-|i-|n-suppression)/.test(e.id))) {
      for (const theme of THEMES) {
        const h = rendreCourriel(d, { theme }).html;
        const images = (h.match(/src="[^"]+"/g) ?? []).filter((s) => !s.includes("/logo-"));
        expect(images, d.id).toEqual([]);
      }
    }
  });

  it("titre du téléphone : coupé à la main comme la maquette à 390 px, chaque ligne dans sa largeur, repliable", () => {
    expect(CARTE_TELEPHONE).toBe(350);
    for (const m of maquette.filter((x) => x.scene)) {
      const d = EXEMPLES.find((e) => e.id === m.id)!;
      const lignes = titreTelephone(d)!;
      const largeur = largeurTitreTelephone(d.id)!;
      expect(lignes.join(" "), m.id).toBe(francais(m.titre));
      if (m.titre_telephone) expect(lignes, m.id).toEqual(m.titre_telephone.map(francais));
      for (const l of lignes) if (l.includes(" ")) expect(largeurTitre(l), `${m.id} : ${l}`).toBeLessThanOrEqual(largeur);
      const h = rendreCourriel(d).html;
      // Les retours à la ligne sont écrits ; sans nowrap, le titre se replie sur un écran plus étroit que 390 px.
      const tel = h.match(/class="m-t-lignes[^"]*" style="([^"]*)">(.*?)<\/td>/)!;
      expect(tel[1]).not.toContain("nowrap");
      expect(tel[2].replace(/\u00a0/g, " ")).toBe(lignes.map(echapper).join("<br>").replace(/\u00a0/g, " "));
      // L'ordinateur n'a aucune coupure forcée.
      expect(h).toContain(`>${T(m.titre)}</h1>`);
    }
  });

  it("sur une carte étroite, le lien passe sur deux lignes ; le bouton reste une pilule d'une ligne", () => {
    for (const d of EXEMPLES) {
      const h = rendreCourriel(d).html;
      const bouton = h.match(/<td align="right" valign="middle" style="([^"]*)">.*?<a class="m-bouton" href="[^"]*" style="([^"]*)"/);
      if (!bouton) continue;
      expect(bouton[1], d.id).toContain("white-space:nowrap");
      expect(bouton[2], d.id).toContain("white-space:nowrap");
      const lien = h.match(/<td class="m-lien-td"[^>]*>(<a [^>]*>)?/)!;
      expect(lien[0], d.id).not.toContain("nowrap");
      if (lien[1]) expect(lien[1], d.id).not.toContain("nowrap");
    }
  });

  it("couper un titre équilibre les lignes sans en ajouter", () => {
    expect(couperTitre("Votre essai se termine dans 3 jours", 150)).toEqual(["Votre essai", "se termine", "dans 3 jours"].map(francais));
    expect(couperTitre("Crédits épuisés", 1000)).toEqual(["Crédits épuisés"]);
    // Un mot trop long reste seul sur sa ligne.
    expect(couperTitre("Anticonstitutionnellement long", 100)).toEqual(["Anticonstitutionnellement", "long"]);
  });

  it("typographie de la maquette (_fr)", () => {
    expect(francais("Besoin d'aide ?")).toBe("Besoin d'aide\u00a0?");
    // Comme la maquette : « 12 min » compte comme une unité, même au début de « minutes ».
    expect(francais("12 minutes de retard, 21 h 40 UTC")).toBe("12\u00a0minutes de retard, 21\u00a0h\u00a040 UTC");
    expect(francais("Il reste 1 200 crédits jusqu'au 1 janv.")).toBe("Il reste 1\u00a0200\u00a0crédits jusqu'au 1\u00a0janv.");
    expect(francais("« Ce n'était pas moi »")).toBe("«\u00a0Ce n'était pas moi\u00a0»");
    expect(francais("9 900 CHF")).toBe("9\u00a0900\u00a0CHF");
  });

  it("dates et heures écrites comme la maquette, dans le fuseau du titulaire", () => {
    const d = new Date("2026-12-01T21:41:00Z");
    expect(dateFr(d, "Europe/Zurich")).toBe("1 déc. 2026");
    expect(dateFr(d, "Europe/Zurich", false)).toBe("1 déc.");
    expect(heureFr(d, "Europe/Zurich")).toBe("22:41");
    expect(dateFr(new Date("2027-01-01T08:00:00Z"), "UTC", false)).toBe("1 janv.");
  });

  it("l'agent du client : sa mascotte en scène, ou son image en rond à côté du titre", () => {
    const pause = EXEMPLES.find((e) => e.id === "a-pause") as Extract<DonneesCourriel, { id: "a-pause" }>;
    const brio = rendreCourriel({ ...pause, agent: { prenom: "Brio", mascotte: "brio" } }, { theme: "sombre" });
    expect(brio.sujet).toBe("Brio est en pause");
    expect(brio.html).toContain(`${ADRESSE_IMAGES}/a-pause-brio-sombre.png`);
    expect(brio.html).toContain(">Brio est en pause</h1>");
    const nilo = rendreCourriel(pause);
    expect(nilo.html).toContain(`${ADRESSE_IMAGES}/a-pause-clair.png`);
    const image = rendreCourriel({ ...pause, agent: { prenom: "Iris", image: "https://exemple.ch/iris.png" } });
    expect(image.html).not.toContain("m-coin-img");
    expect(image.html).toContain('src="https://exemple.ch/iris.png" width="44" height="44"');
    const bienvenue = EXEMPLES.find((e) => e.id === "n-bienvenue") as Extract<DonneesCourriel, { id: "n-bienvenue" }>;
    const tilo = rendreCourriel({ ...bienvenue, agent: { prenom: "Tilo", mascotte: "tilo" } });
    expect(tilo.html).toContain(`${ADRESSE_IMAGES}/n-bienvenue-tilo-clair.png`);
    expect(tilo.html).toContain(">Parler à Tilo</a>");
    expect(tilo.apercu).toBe(francais("Votre agent Tilo, essai jusqu'au 15 déc."));
  });

  it("renouvellement de l'annuel : la phrase de la toile sur la résiliation, sous le récapitulatif, aussi en texte", () => {
    // Absente de v55 : elle tient l'avis de non-reconduction (loi Chatel, conditions, § 9). Le reste est celui de v55.
    const renouv = EXEMPLES.find((e) => e.id === "a-renouvellement") as DonneesCourriel;
    const phrase = "Vous pouvez résilier avant cette date.";
    for (const theme of THEMES) {
      const r = rendreCourriel(renouv, { theme });
      const h = r.html;
      expect(h).toContain(`>${T(phrase)}<`);
      expect(h.indexOf(`>${T(phrase)}<`)).toBeGreaterThan(h.indexOf(`>${T("Le 31 déc. 2026")}<`));
      expect(h.indexOf(`>${T(phrase)}<`)).toBeLessThan(h.indexOf(`>${T("Gérer mon abonnement")}<`));
      const lignes = r.texte.split("\n");
      expect(lignes.indexOf(francais(phrase))).toBeGreaterThan(lignes.indexOf(francais("Le 31 déc. 2026 : 9 900 CHF")));
    }
    // L'essai, rappel voisin, n'a pas la phrase : v55 ne la lui donne pas, et la toile non plus (Mail-Essai).
    const essai = EXEMPLES.find((e) => e.id === "a-essai") as DonneesCourriel;
    expect(rendreCourriel(essai).texte).not.toContain(francais(phrase));
  });

  it("fin de l'essai : le récapitulatif de la toile (Mail-Essai), l'offre suivie de son rythme", () => {
    const lien = "https://app.megga.ai/clone/reglages/forfait";
    for (const theme of THEMES) {
      const r = rendreCourriel({ id: "a-essai", offre: "Plus", rythme: "mois", date: "6 déc.", prix: "20 CHF", jours: 3, lien }, { theme });
      const h = r.html;
      expect(r.sujet).toBe(francais("Votre essai se termine le 6 déc."));
      expect(h).toContain(`>${T("Votre essai se termine dans 3 jours")}</h1>`);
      // Dans l'ordre de la toile : l'offre, la date et le prix, puis le bouton ; ni accroche ni phrase.
      const ordre = ["Offre", "Plus, au mois", "Le 6 déc.", "20 CHF", "Gérer mon abonnement"].map((t) => h.indexOf(`>${T(t)}<`));
      for (const i of ordre) expect(i).toBeGreaterThan(0);
      expect(ordre).toEqual([...ordre].sort((a, b) => a - b));
      expect(h).not.toContain("max-width:56%");
      expect(h).toContain(`href="${lien}"`);
      expect(r.texte).toContain(francais("Offre : Plus, au mois"));
      expect(r.texte).toContain(francais("Le 6 déc. : 20 CHF"));
    }
    const annuel = rendreCourriel({ id: "a-essai", offre: "Pro", rythme: "an", date: "6 déc.", prix: "1 990 CHF", jours: 3, lien });
    expect(annuel.html).toContain(`>${T("Pro, à l'année")}<`);
  });

  it("paiement refusé : le titre et la phrase de la toile (Mail-Paiement-refuse), sans accroche ni récapitulatif", () => {
    const lien = "https://app.megga.ai/clone/reglages/forfait";
    // Les groupes ne se coupent pas : « de 20 CHF », « du 16 nov. », « a été refusé ».
    const titre = "Le paiement de\u00a020 CHF du\u00a016 nov. a\u00a0été\u00a0refusé";
    const phrase = "Sans paiement, Zephi se met en pause le 30 nov.";
    for (const theme of THEMES) {
      const r = rendreCourriel({ id: "a-refus", agent: { prenom: "Zephi", mascotte: "zephi" }, montant: "20 CHF", date: "16 nov.", datePause: "30 nov.", lien }, { theme });
      const h = r.html;
      expect(r.sujet).toBe(francais("Paiement de 20 CHF refusé"));
      expect(h).toContain(`>${T(titre)}</h1>`);
      expect(h).toContain(`>${T(phrase)}<`);
      expect(h.indexOf(`>${T(phrase)}<`)).toBeLessThan(h.indexOf(`>${T("Payer")}</a>`));
      expect(h).not.toContain("max-width:56%");
      expect(h).not.toContain(`>${T("Montant")}<`);
      expect(h).not.toContain(T("Il s'agit du paiement de votre abonnement MEGGA."));
      expect(h).toContain(`href="${lien}"`);
      expect(r.texte).toContain(francais(titre));
      expect(r.texte).toContain(francais(phrase));
    }
    // Avec l'année, la phrase garde son point ; après une abréviation, un seul point.
    const annee = rendreCourriel({ id: "a-refus", agent: { prenom: "Zephi" }, montant: "20 CHF", date: "16 nov.", datePause: "30 nov. 2026", lien });
    expect(annee.texte).toContain(francais("Sans paiement, Zephi se met en pause le 30 nov. 2026."));
    expect(rendreCourriel({ id: "a-refus", agent: { prenom: "Zephi" }, montant: "20 CHF", date: "16 nov.", datePause: "30 nov.", lien }).texte).not.toContain("..");
    // Un prénom piégé reste du texte.
    const piege = rendreCourriel({ id: "a-refus", agent: { prenom: "<b>Zo</b>" }, montant: "20 CHF", date: "16 nov.", datePause: "30 nov.", lien });
    expect(piege.html).not.toContain("<b>Zo</b>");
  });

  it("crédits à 20 % : le titre de la toile (Mail-Credits-20), la date de fin comprise, sans jauge", () => {
    const credits = "https://app.megga.ai/clone/reglages/forfait";
    const titre = "Il reste 72 crédits jusqu'au\u00a016 déc.";
    for (const theme of THEMES) {
      const r = rendreCourriel({ id: "a-reste", reste: 72, fin: "16 déc.", lien: credits, lienUsage: `${credits}#usage` }, { theme });
      const h = r.html;
      expect(r.sujet).toBe(francais("Il vous reste 20 % de vos crédits"));
      expect(h).toContain(`>${T(titre)}</h1>`);
      expect(h).not.toContain(" sur ");
      // Le lien discret à gauche, le bouton à droite, comme la toile.
      expect(h.indexOf(`>${T("Continuer à l'usage")}</a>`)).toBeGreaterThan(0);
      expect(h.indexOf(`>${T("Continuer à l'usage")}</a>`)).toBeLessThan(h.indexOf(`>${T("Acheter des crédits")}</a>`));
      expect(r.texte).toContain(francais(titre));
      expect(r.texte.split("\n").filter((l) => l.includes("72"))).toEqual([francais(titre)]);
    }
    // L'usage déjà allumé : le bouton seul.
    const usage = rendreCourriel({ id: "a-reste", reste: 1, fin: "16 déc.", lien: credits });
    expect(usage.html).toContain(`>${T("Il reste 1 crédit jusqu'au\u00a016 déc.")}</h1>`);
    expect(usage.html).not.toContain(T("Continuer à l'usage"));
  });

  it("crédits épuisés : l'objet et le titre de la toile (Mail-Credits-epuises), « du mois » et la date de fin, sans jauge", () => {
    const credits = "https://app.megga.ai/clone/reglages/forfait";
    const titre = "Crédits\u00a0du\u00a0mois épuisés jusqu'au\u00a016 déc.";
    for (const theme of THEMES) {
      const r = rendreCourriel({ id: "a-epuises", fin: "16 déc.", lien: credits, lienUsage: `${credits}#usage` }, { theme });
      const h = r.html;
      expect(r.sujet).toBe("Vos crédits du mois sont épuisés");
      expect(h).toContain(`>${T(titre)}</h1>`);
      expect(h).not.toContain(T("0 crédit"));
      expect(h.indexOf(`>${T("Continuer à l'usage")}</a>`)).toBeGreaterThan(0);
      expect(h.indexOf(`>${T("Continuer à l'usage")}</a>`)).toBeLessThan(h.indexOf(`>${T("Acheter des crédits")}</a>`));
      expect(r.texte).toContain(francais(titre));
    }
  });

  it("plafond atteint : le titre de la toile (Mail-Plafond), le plafond compris, sans jauge ni phrase", () => {
    const forfait = "https://app.megga.ai/clone/reglages/forfait";
    const titre = "Plafond\u00a0du\u00a0mois atteint : 20 CHF";
    for (const theme of THEMES) {
      const r = rendreCourriel({ id: "a-plafond", plafond: "20 CHF", lien: `${forfait}#plafond`, lienCredits: forfait }, { theme });
      const h = r.html;
      expect(r.sujet).toBe("Plafond du mois atteint");
      expect(h).toContain(`>${T(titre)}</h1>`);
      expect(h).not.toContain(T("20 CHF sur 20 CHF"));
      expect(h).not.toContain(T("La prochaine tranche de crédits de l'usage dépasserait ce plafond."));
      expect(h.indexOf(`>${T("Acheter des crédits")}</a>`)).toBeGreaterThan(0);
      expect(h.indexOf(`>${T("Acheter des crédits")}</a>`)).toBeLessThan(h.indexOf(`>${T("Changer le plafond")}</a>`));
      expect(h).toContain(`href="${forfait}#plafond"`);
      expect(r.texte).toContain(francais(titre));
    }
  });

  it("titres repris de la toile : chaque ligne se coupe entre deux groupes, au téléphone et sous 360 px", () => {
    const L = "https://app.megga.ai";
    const z = { prenom: "Zephi", mascotte: "zephi" as const };
    const attendu: [DonneesCourriel, string[]][] = [
      [{ id: "a-refus", agent: z, montant: "20 CHF", date: "16 nov.", datePause: "30 nov.", lien: L }, ["Le paiement", "de 20 CHF", "du 16 nov.", "a été refusé"]],
      [{ id: "a-reste", reste: 72, fin: "16 déc.", lien: L }, ["Il reste 72 crédits", "jusqu'au 16 déc."]],
      [{ id: "a-epuises", fin: "16 déc.", lien: L }, ["Crédits du mois", "épuisés", "jusqu'au 16 déc."]],
      [{ id: "a-plafond", plafond: "20 CHF", lien: L, lienCredits: L }, ["Plafond du mois", "atteint : 20 CHF"]],
    ];
    const espaces = (l: string) => l.replace(/\u00a0/g, " ");
    for (const [d, lignes] of attendu) {
      expect(titreTelephone(d)!.map(espaces), d.id).toEqual(lignes);
      const h = rendreCourriel(d).html;
      const etroit = h.match(/<div class="m-t-etroit"[^>]*><table[^>]*><tr><td [^>]*>(.*?)<\/td>/)![1].split("<br>").map(espaces);
      // Sous 360 px, les mêmes groupes, regroupés autrement au besoin, jamais coupés.
      for (const l of etroit) expect(lignes.join(" ").replace(/'/g, "&#39;"), `${d.id} : ${l}`).toContain(l);
      for (const g of lignes.join(" ").replace(/'/g, "&#39;").split(" ")) expect(etroit.join(" ")).toContain(g);
    }
  });

  it("veille : l'e-mail de la toile (Mail-Veille), absent de v55, sans mascotte, le bouton vers une offre", () => {
    const lien = "https://app.megga.ai/clone/reglages/forfait";
    const phrase = "Zephi garde tout jusqu'au 15 nov. 2027.";
    for (const theme of THEMES) {
      const r = rendreCourriel({ id: "a-veille", agent: { prenom: "Zephi", mascotte: "zephi" }, date: "15 nov. 2027", lien }, { theme });
      expect(r.sujet).toBe("Votre compte est en veille");
      expect(r.apercu).toBe(francais(phrase));
      expect(r.html).toContain(">Votre compte est en veille</h1>");
      expect(r.html).toContain(`>${T(phrase)}<`);
      expect(r.html).toContain(`href="${lien}"`);
      expect(r.html).toContain(`>${T("Choisir une offre")}</a>`);
      expect(r.html).not.toContain("m-coin-img");
      expect(r.html).not.toContain(`${ADRESSE_IMAGES}/a-`);
      expect(r.texte).toContain(francais(phrase));
    }
    // Un prénom piégé reste du texte.
    const piege = rendreCourriel({ id: "a-veille", agent: { prenom: "<b>Zo</b>" }, date: "1 déc. 2027", lien });
    expect(piege.html).not.toContain("<b>Zo</b>");
  });

  it("effacement : l'e-mail de la toile (Mail-Effacement), absent de v55, sans phrase ni mascotte, le bouton vers la connexion", () => {
    const lien = "https://app.megga.ai/clone";
    for (const theme of THEMES) {
      const r = rendreCourriel({ id: "a-effacement", date: "15 nov. 2027", lien }, { theme });
      expect(r.sujet).toBe(francais("Votre compte sera effacé le 15 nov. 2027"));
      expect(r.apercu).toBe(francais("Votre compte sera effacé le 15 nov. 2027"));
      expect(r.html).toContain(`>${T("Votre compte sera effacé dans un mois")}</h1>`);
      expect(r.html).toContain(`href="${lien}"`);
      expect(r.html).toContain(`>${T("Se connecter")}</a>`);
      expect(r.html).not.toContain("m-coin-img");
      expect(r.html).not.toContain(`${ADRESSE_IMAGES}/a-`);
      expect(r.texte).toContain(francais("Votre compte sera effacé dans un mois"));
    }
  });

  it("« Compte modifié » prend le geste, les alertes de règle prennent l'état", () => {
    const modif = EXEMPLES.find((e) => e.id === "s-modif") as Extract<DonneesCourriel, { id: "s-modif" }>;
    const r = rendreCourriel({ ...modif, geste: "Clé d'accès ajoutée" });
    expect(r.sujet).toBe("Clé d'accès ajoutée sur votre compte MEGGA");
    expect(r.html).toContain(`>${T("Clé d'accès ajoutée")}</h1>`);
    const regle = EXEMPLES.find((e) => e.id === "i-regle") as Extract<DonneesCourriel, { id: "i-regle" }>;
    const retabli = rendreCourriel({ ...regle, etat: "Rétabli" });
    expect(retabli.sujet).toBe(francais("Rétabli : Coût du jour, Atelier Morel"));
    expect(retabli.html).toContain(`>${T("Rétabli : Coût du jour")}</h1>`);
  });

  it("échappe les valeurs, refuse les adresses et couleurs douteuses", () => {
    const r = rendreCourriel({ id: "s-connexion", appareil: '<script>"x"</script>', ville: "A & B", date: "1 déc. 2026", heure: "22:41", lien: "https://app.megga.ai/?a=1&b=2" });
    expect(r.html).not.toContain("<script>");
    expect(r.html).toContain("&lt;script&gt;&quot;x&quot;&lt;/script&gt;");
    expect(r.html).toContain("Près de A &amp; B");
    expect(r.html).toContain('href="https://app.megga.ai/?a=1&amp;b=2"');
    expect(() => rendreCourriel({ id: "s-nouvelle", date: "1 déc. 2026", heure: "22:41", lien: "javascript:alert(1)" })).toThrow();
    const reponse = EXEMPLES.find((e) => e.id === "reponse") as Extract<DonneesCourriel, { id: "reponse" }>;
    expect(() => rendreCourriel({ ...reponse, agent: { ...reponse.agent, couleur: "red;background:url(x)" } })).toThrow();
  });

  it("le bouton du support écrit à support@megga.ai ; les images peuvent venir d'ailleurs pour un aperçu", () => {
    const r = rendreCourriel({ id: "s-mdp", date: "1 déc. 2026", heure: "22:41" }, { images: "file:///tmp/courriels/" });
    expect(r.html).toContain('href="mailto:support@megga.ai"');
    expect(r.html).toContain('src="file:///tmp/courriels/logo-clair.png"');
    expect(r.texte).toContain("Contacter le support\u00a0: support@megga.ai");
  });
});

describe("le code, la police et le visage", () => {
  it("un code à six chiffres s'affiche en deux groupes dans la carte et l'aperçu ; le texte le garde d'un tenant", () => {
    const r = rendreCourriel({ id: "c-oubli", code: "731058" });
    expect(r.html).toContain("731 058");
    expect(r.apercu).toBe("731 058");
    expect(r.texte).toContain("731058");
    expect(r.texte).not.toContain("731 058");
  });

  it("Figtree vient de megga.ai/courriels/, à côté des images", () => {
    const r = rendreCourriel({ id: "c-oubli", code: "731058" });
    expect(r.html).toContain(`src:url(${ADRESSE_IMAGES}/figtree-latin.woff2)`);
  });

  it("le titre à côté du visage se coupe comme un autre titre (une ligne à 390 px, deux à 320 px : vérifié dans Chromium)", () => {
    const h = rendreCourriel(EXEMPLES.find((d) => d.id === "reponse")!).html;
    expect(h).toMatch(/<h1 class="m-encre" style="[^"]*">Nilo vous a répondu<\/h1>/);
    expect(h.match(/<h1 [^>]*>Nilo vous a répondu/)![0]).not.toContain("nowrap");
  });
});

describe("contour, traits, thème système, sécurité", () => {
  const tous = EXEMPLES.map((d) => rendreCourriel(d).html);

  it("contour : une bordure d'un pixel en ligne (Gmail, Outlook, Yahoo la gardent), l'ombre de 0,5 px ailleurs", () => {
    for (const h of tous) {
      const carte = h.match(/<table class="m-carte" data-m="carte"[^>]*style="([^"]*)"/)![1];
      expect(carte).toContain("border:1px solid #e3e7eb");
      expect(carte).not.toContain("box-shadow");
      // La feuille des messageries qui lisent les sélecteurs d'attribut : bordure retirée, ombre d'un point d'écran.
      expect(h).toContain('[data-m="carte"]{border:0!important;box-shadow:0 0 0 0.5px #e3e7eb!important;}');
      expect(h).not.toMatch(/border(-left|-top)?:0\.5px/);
    }
    const essai = rendreCourriel(EXEMPLES.find((d) => d.id === "a-essai")!).html;
    expect(essai).toMatch(/data-m="trait"[^>]*border-left:1px solid #ebebec;/);
    expect(essai).toContain('[data-m="trait"]{border-left:0!important;box-shadow:inset 0.5px 0 0 #ebebec!important;}');
    const valider = rendreCourriel(EXEMPLES.find((d) => d.id === "valider")!).html;
    expect(valider).toMatch(/data-m="trait-champ"[^>]*border-top:1px solid #d6dce4;/);
    expect(rendreCourriel(EXEMPLES.find((d) => d.id === "a-essai")!, { theme: "sombre" }).html).toContain("border:1px solid #232426");
  });

  it("« À valider » : lignes de la demande en 14 px, interligne 1,5, 9 px dessus et dessous", () => {
    const h = rendreCourriel(EXEMPLES.find((d) => d.id === "valider")!).html;
    const cellules = h.match(/<td class="(m-trait-champ )?m-(faible|encre)"[^>]*style="(width:38%;)?padding:9px 0;[^"]*"/g)!;
    expect(cellules).toHaveLength(6);
    for (const c of cellules) expect(c).toContain("font-size:14px;line-height:21px;");
  });

  it("sous 360 px : marge de 20 px, bouton resserré, troisième coupure du titre pour une carte de 280 px", () => {
    const d = EXEMPLES.find((x) => x.id === "n-remboursement")!;
    const h = rendreCourriel(d).html;
    expect(h).toContain("@media only screen and (max-width:359px){.m-pad{padding-left:20px!important;padding-right:20px!important;}.m-lien-td{padding-right:8px!important;}.m-bouton{padding-left:10px!important;padding-right:10px!important;}.m-coin-t{padding-right:8px!important;}}");
    expect(h).toContain("@media only screen and (max-width:359px){.m-t-tel{display:none!important;}.m-t-etroit{display:block!important;");
    const etroit = h.match(/<div class="m-t-etroit"[^>]*><table[^>]*><tr><td [^>]*style="([^"]*)">(.*?)<\/td>/)!;
    expect(etroit[1]).toContain("font-size:20px;line-height:26px;");
    expect(etroit[2].split("<br>").map((l) => l.replace(/\u00a0/g, " "))).toEqual(["Remboursement", "de 199 CHF"]);
    // Chaque e-mail à mascotte a ses trois titres : ordinateur, téléphone, écran étroit.
    for (const x of EXEMPLES) {
      const html = rendreCourriel(x).html;
      expect(html.includes("m-t-etroit"), x.id).toBe(html.includes("m-t-tel"));
    }
  });

  it("« 200 conversations » reste insécable à toute largeur : le titre étroit se resserre et prend le relais sous 390 px", () => {
    for (const id of ["e-filleul", "e-parrain"] as const) {
      const h = rendreCourriel(EXEMPLES.find((x) => x.id === id)!).html;
      // Aucune version du titre ne sépare le nombre de son unité.
      expect(h).not.toMatch(/200(<br>| )conversations/);
      expect(h).toContain("200\u00a0conversations");
      const etroit = h.match(/<div class="m-t-etroit"[^>]*><table[^>]*><tr><td [^>]*style="([^"]*)">(.*?)<\/td>/)!;
      // 21 px entre 360 et 389 px, 17 px sous 360 px : le groupe tient à côté de la mascotte.
      expect(etroit[1]).toContain("font-size:21px;");
      expect(h).toContain(".m-t-etroit-l{font-size:17px!important;");
      expect(etroit[2].split("<br>")[0]).toBe("200\u00a0conversations");
      expect(h).toContain("@media only screen and (max-width:389px){.m-t-tel{display:none!important;}");
    }
    // Les autres gardent leur bascule à 359 px et leurs 20 px.
    const autre = rendreCourriel(EXEMPLES.find((x) => x.id === "a-essai")!).html;
    expect(autre).not.toContain("max-width:389px");
  });

  it("une longue adresse dans le récapitulatif se coupe, de préférence après « @ »", () => {
    const adresse = "julie.marchand-dupont@exemple.ch";
    expect(adresse.length).toBeGreaterThanOrEqual(30);
    const h = rendreCourriel({ id: "s-adresse", adresse, date: "1 déc. 2026", heure: "22:41" }).html;
    expect(h).toContain(`overflow-wrap:anywhere;word-break:break-word;">julie.marchand-dupont@<wbr>exemple.ch</div>`);
  });

  it("thème « systeme » : le clair, puis le Graphite si l'appareil est en sombre ; Gmail ne voit que le clair", () => {
    for (const d of EXEMPLES) {
      const r = rendreCourriel(d, { theme: "systeme" });
      const clair = rendreCourriel(d, { theme: "clair" });
      expect(r.sujet).toBe(clair.sujet);
      const h = r.html;
      expect(h).toContain('<meta name="color-scheme" content="light dark">');
      // Le sombre a son propre bloc <style> : une messagerie qui le rejette garde la mise en page du téléphone.
      expect(h).toContain("<style>\n@media (prefers-color-scheme:dark){.m-fond{background-color:#121416!important;}");
      expect(h).toContain(".m-lien{color:#6ea3ff!important;}");
      // Le logo en deux versions : le clair visible, le Graphite masqué tant que l'appareil n'est pas en sombre.
      expect(h).toContain(`<img class="m-img-clair" src="${ADRESSE_IMAGES}/logo-clair.png" width="83" height="18" alt="MEGGA" style="display:block;`);
      expect(h).toContain(`<img class="m-img-sombre" src="${ADRESSE_IMAGES}/logo-sombre.png" width="83" height="18" alt="MEGGA" style="display:none;`);
      // Chaque image opaque du Graphite est masquée par défaut, et a sa jumelle claire.
      const sombres = h.match(/<img [^>]*m-img-sombre[^>]*>/g)!;
      for (const img of sombres) {
        expect(img).toContain("display:none;");
        expect(h).toContain(img.match(/src="([^"]+)"/)![1].replace("-sombre.png", "-clair.png"));
      }
      expect(sombres.length).toBe(h.match(/<img [^>]*m-img-clair[^>]*>/g)!.length);
      // Sans la media query, c'est le clair, couleur pour couleur.
      // Word ne voit pas les images du Graphite (commentaire conditionnel).
      expect(h).toContain(`<!--[if !mso]><!--><img class="m-img-sombre" src="${ADRESSE_IMAGES}/logo-sombre.png"`);
      expect(h.replace(/<!--\[if !mso\]><!--><img [^>]*m-img-sombre[^>]*><!--<!\[endif\]-->/g, "").replace(/ class="[^"]*"/g, "").replace(/<style>\n@media \(prefers-color-scheme:dark\)\{.*\}\n<\/style>\n/, "").replace(/light dark/g, "light only")).toBe(
        clair.html.replace(/ class="[^"]*"/g, ""),
      );
    }
    // Les thèmes fixes n'ont ni la media query ni les images en double.
    for (const h of tous) {
      expect(h).not.toContain("prefers-color-scheme");
      expect(h).not.toContain("m-img-sombre");
    }
  });

  it("adresses : https et mailto ; http seulement vers la machine locale", () => {
    const essai = (lien: string) => () => rendreCourriel({ id: "s-nouvelle", date: "1 déc. 2026", heure: "22:41", lien });
    for (const ok of ["https://app.megga.ai/clone", "mailto:support@megga.ai", "http://localhost:3311/clone", "http://app.localhost:3311/clone", "http://127.0.0.1:8788/x", "http://localhost", "http://localhost:80/x", "http://127.0.0.1:8788?a=1"]) expect(essai(ok), ok).not.toThrow();
    for (const ko of ["http://app.megga.ai", "http://localhost.exemple.ch/", "http://127.0.0.1.exemple.ch", "javascript:alert(1)", "data:text/html,x", "//exemple.ch", "https:///exemple.ch", " https://app.megga.ai", "http://localhost:80@evil.example/x", "http://127.0.0.1:@evil.example", "http://localhost:@evil.example", "http://127.0.0.1:123456/x", "http://localhost@evil.example"])
      expect(essai(ko), ko).toThrow();
  });

  it("le sujet et l'aperçu tiennent sur une ligne : aucun caractère de contrôle ni séparateur de ligne", () => {
    const r = rendreCourriel({ id: "s-connexion", appareil: "Safari\r\nBcc: x@exemple.ch\u2028sur\u0000Mac\u007f", ville: "Lausanne\u2029", date: "1 déc. 2026", heure: "22:41", lien: "https://app.megga.ai" });
    expect(r.apercu).not.toMatch(/[\x00-\x1f\x7f\u2028\u2029]/);
    expect(r.apercu).toBe("Safari  Bcc: x@exemple.ch sur Mac , près de Lausanne ");
    const a = rendreCourriel({ id: "a-pause", agent: { prenom: "Ni\nlo" }, montant: "199 CHF", date: "1 déc.", lien: "https://app.megga.ai" });
    expect(a.sujet).toBe("Ni lo est en pause");
    expect(a.html).toContain("<title>Ni lo est en pause</title>");
    // Commandes C1, marques de sens d'écriture, caractères invisibles.
    const piege = "A\u0085B\u009fC\u202aD\u202eE\u2066F\u2069G\u200bH\u200fI\ufeffJ";
    const c = rendreCourriel({ id: "a-pause", agent: { prenom: piege }, montant: "199 CHF", date: "1 déc.", lien: "https://app.megga.ai" });
    expect(c.sujet).toBe("A B C D E F G H I J est en pause");
    expect(c.apercu).not.toMatch(/[\x80-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/);
  });
});
