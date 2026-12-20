// Le gabarit des e-mails (commun/courriels.ts) contre la toile (planches Mail-* et T-Mail-*) : chaque e-mail rendu avec son
// exemple montre ses textes au mot près (courriels-textes.json : ceux de la toile, ceux de v55 pour un e-mail sans planche),
// dans la mise en page de la toile, en clair comme en Graphite, sans mascotte ; le titre se coupe au sens.
import { describe, expect, it } from "vitest";
import { ADRESSE_IMAGES, ADRESSE_POLICES, type DonneesCourriel, SIGNES, dateFr, echapper, francais, heureFr, heureLiee, largeur, lier, rendreCourriel } from "../commun/courriels";
import { EXEMPLES } from "./courriels-exemples";
import TEXTES from "./courriels-textes.json";
import LARGEURS_POPPINS from "./poppins-largeurs.json";

/** Le texte d'un rendu sans ses balises, pour comparer ; repris jusqu'à ce que rien ne change (une balise coupée en deux n'en reforme pas une). */
const sansBalises = (h: string) => {
  let avant: string;
  do {
    avant = h;
    h = h.replace(/<[^>]*>/g, "");
  } while (h !== avant);
  return h;
};

interface Entree {
  id: string;
  sujet: string;
  /** Absent quand il répéterait l'objet ou le titre. */
  apercu?: string;
  titre: string;
  intro?: string;
  corps?: string[];
  details?: [string, string][];
  code?: string;
  note?: string;
  parrain_code?: [string, string];
  lien?: string;
  bouton?: string;
  /** Le prénom et la couleur de l'agent qui parle (« reponse », « valider »). */
  agent?: [string, string];
  bulle?: string;
  demande?: [string, [string, string][]];
}
const textes = TEXTES as Entree[];
const T = (s: string) => echapper(francais(s));
/** Le titre et les valeurs du récapitulatif : leurs petits mots sont liés au suivant (« jusqu'au » dans le titre seulement). */
const TL = (s: string) => echapper(lier(francais(s)));
const TV = (s: string) => echapper(lier(francais(s)));
/** La bulle : le texte de l'agent, seul le petit mot devant une heure lié. */
const TR = (s: string) => echapper(heureLiee(francais(s)));
/**
 * Le HTML tel qu'on le lit : « e-mail » sans sa span insécable, chaque groupe « m-nc » du récapitulatif rendu à ses
 * insécables, sans les points de coupure de l'adresse. Rien d'autre n'est retiré.
 */
const net = (h: string) =>
  h
    .replace(/<span style="white-space:nowrap;">e-mail<\/span>/g, "e-mail")
    .replace(/<span class="m-nc(?:-l)?">([^<]*)<\/span>/g, (_, t: string) => t.replace(/ /g, "\u00a0"))
    .replace(/<wbr>/g, "");
const THEMES = ["clair", "sombre"] as const;
const LIEN = "https://app.megga.ai/clone/reglages/forfait";
/** Les ids des e-mails dont le bouton écrit déjà au support, et les alertes internes : pas de lien « Aide » au pied. */
const sansAide = (e: { id: string; bouton?: string }) => e.id.startsWith("i-") || e.bouton === "Contacter le support";
/** La position d'un texte dans le HTML, -1 s'il n'y est pas. */
/** L'adresse du pied : elle ne se coupe qu'après une virgule. */
const ADRESSE = "MEGGA Inc., 584 Castro St, Ste 4108, San Francisco, CA 94114".split(", ").map((p) => p.replace(/ /g, "\u00a0")).join(", ");
/** Un libellé du récapitulatif. */
const TB = (s: string) => echapper(lier(francais(s), false));
const ou = (h: string, t: string) => Math.max(...[T, TL, TV, TB].map((f) => net(h).indexOf(`>${f(t)}<`)));

describe("les textes de chaque e-mail", () => {
  it("couvrent les 39 e-mails, un exemple chacun", () => {
    expect(textes).toHaveLength(39);
    expect(EXEMPLES.map((e) => e.id).sort()).toEqual(textes.map((m) => m.id).sort());
  });

  for (const m of textes) {
    const d = EXEMPLES.find((e) => e.id === m.id) as DonneesCourriel;
    for (const theme of THEMES) {
      it(`${m.id}, ${theme} : textes dans l'ordre de la toile, structure, pied`, () => {
        const r = rendreCourriel(d, { theme });
        expect(r.sujet).toBe(francais(m.sujet));
        const h = net(r.html);
        // Le texte caché ouvre le corps ; sans aperçu, aucun bloc caché.
        if (m.apercu) {
          expect(r.apercu).toBe(francais(m.apercu));
          expect(h).toMatch(new RegExp(`<body[^>]*>\\s*<div class="m-fond-c" style="display:none;[^"]*">${T(m.apercu).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
        } else {
          expect(r.apercu).toBe("");
          expect(h).not.toContain("display:none");
          expect(h).toMatch(/<body[^>]*>\s*<table class="m-fond"/);
        }
        expect(h).toContain(`>${TL(m.titre)}</h1>`);
        // L'ordre de la toile : titre, phrases, récapitulatif, puis le reste ; le bouton avant le lien dans le code
        // (le tableau des actions s'écrit de droite à gauche).
        // Rien de plus : autant de phrases que l'intro et le corps, autant de blocs dans la carte que de contenus.
        expect((h.match(/<div class="m-texte" /g) ?? []).length, "phrases").toBe((m.intro ? 1 : 0) + (m.corps?.length ?? 0));
        expect((h.match(/<div class="m-faible" /g) ?? []).length, "note").toBe(m.note ? 1 : 0);
        const blocs = 1 + (m.intro ? 1 : 0) + (m.corps?.length ?? 0) + (m.details?.length ? 1 : 0) + [m.code, m.parrain_code, m.bulle, m.demande, m.note, m.bouton].filter(Boolean).length;
        expect((h.match(/<tr><td style="padding-top:(0|18|24)px;">/g) ?? []).length, "blocs de la carte").toBe(blocs);
        const ordre = [m.titre, m.intro, ...(m.corps ?? []), ...(m.details ?? []).flat(), m.note].filter((t): t is string => !!t);
        const positions = ordre.map((t) => ou(h, t));
        for (const [i, p] of positions.entries()) expect(p, ordre[i]).toBeGreaterThan(0);
        expect(positions).toEqual([...positions].sort((a, b) => a - b));
        for (const t of [m.bouton, m.lien]) if (t) expect(h, t).toContain(`>${T(t)}<`);
        if (m.bulle) expect(h, m.bulle).toContain(`>${TR(m.bulle)}<`);
        for (const t of m.parrain_code ?? []) expect(ou(h, t), t).toBeGreaterThan(0);
        if (m.demande) for (const t of [m.demande[0], ...m.demande[1].flat()]) expect(ou(h, t), t).toBeGreaterThan(0);
        if (m.code) expect(h).toContain(`>${echapper(m.code)}</td>`);
        if (m.bouton && m.lien) expect(ou(h, m.bouton)).toBeLessThan(ou(h, m.lien));
        // Le récapitulatif : une ligne par information, libellé à gauche, valeur à droite.
        expect((h.match(/padding:11px 16px 11px 0;/g) ?? []).length).toBe((m.details?.length ?? 0) + (m.parrain_code ? 1 : 0) + (m.demande?.[1].length ?? 0));
        if (m.bulle) expect(h).toContain(`background-color:${m.agent![1]}`);
        // HTML d'e-mail : tableaux et styles en ligne.
        expect(h).not.toMatch(/position\s*:/);
        expect(h).not.toMatch(/display\s*:\s*(flex|grid)/);
        expect(h).toContain('<html lang="fr"');
        expect(h).toContain(`<meta name="color-scheme" content="${theme === "clair" ? "light" : "dark"} only">`);
        // Une seule image, le logo, à sa taille, avec son texte de remplacement : aucune mascotte ni visage.
        const images = h.match(/<img [^>]*>/g) ?? [];
        expect(images).toHaveLength(1);
        expect(images[0]).toContain(`src="${ADRESSE_IMAGES}/logo-${theme}.png" width="83" height="18" alt="MEGGA"`);
        // Le pied de la toile.
        expect(h).toContain(`>${ADRESSE}</div>`);
        // Le pied n'a que « Aide », vers le support (Confidentialité et Conditions reviennent avec megga.ai).
        expect(h.match(/<a [^>]*href="[^"]*"/g)?.filter((a) => a.includes('class="m-doux"')) ?? []).toEqual(sansAide(m) ? [] : [expect.stringContaining('href="mailto:support@megga.ai"')]);
        expect(h.includes(">Aide</a>")).toBe(!sansAide(m));
        expect(h).not.toContain("Confidentialité</a>");
        expect(h).not.toContain("Conditions</a>");
        if (sansAide(m)) expect(h).not.toContain('<div style="padding-top:6px;"></div>');
        expect(h).not.toContain(T("Besoin d'aide ?"));
        expect(h).not.toContain("©");
        // La version texte : les mêmes textes, jamais deux lignes vides de suite.
        expect(r.texte.startsWith(francais(m.titre))).toBe(true);
        if (m.bouton) expect(r.texte).toContain(francais(m.bouton));
        expect(r.texte).not.toContain("\n\n\n");
        expect(r.texte).toContain(francais("MEGGA Inc., 584 Castro St, Ste 4108, San Francisco, CA 94114"));
        expect(r.texte.includes(`Aide${francais(" :")} support@megga.ai`)).toBe(!sansAide(m));
      });
    }
  }
});

describe("les planches de la toile, avec leurs valeurs", () => {
  /** Rendre dans les deux thèmes et vérifier l'objet, le titre et les textes dans l'ordre de la planche. */
  const planche = (d: DonneesCourriel, objet: string, titre: string, suite: string[], lien?: string) => {
    for (const theme of THEMES) {
      const r = rendreCourriel(d, { theme });
      expect(r.sujet).toBe(francais(objet));
      expect(net(r.html)).toContain(`>${TL(titre)}</h1>`);
      const positions = [titre, ...suite].map((t) => ou(r.html, t));
      for (const [i, p] of positions.entries()) expect(p, [titre, ...suite][i]).toBeGreaterThan(0);
      expect(positions).toEqual([...positions].sort((a, b) => a - b));
      if (lien) expect(ou(r.html, lien)).toBeGreaterThan(positions.at(-1)!);
      else expect(r.html).not.toContain('class="m-act-lien"');
    }
  };

  it("fin de l'essai (Mail-Essai)", () => {
    planche({ id: "a-essai", offre: "Plus", rythme: "mois", date: "6 décembre", prix: "20 CHF", jours: 3, lien: LIEN }, "Votre essai se termine le 6 décembre", "Votre essai se termine dans 3 jours", [
      "Offre",
      "Plus, au mois",
      "Le 6 décembre",
      "20 CHF",
      "Gérer mon abonnement",
    ]);
    // La phrase de résiliation est celle du renouvellement : la fin de l'essai ne l'a pas.
    const essai = rendreCourriel({ id: "a-essai", offre: "Plus", rythme: "mois", date: "6 décembre", prix: "20 CHF", jours: 3, lien: LIEN });
    expect(essai.html).not.toContain("résilier");
    expect(essai.texte).not.toContain("résilier");
    const annuel = rendreCourriel({ id: "a-essai", offre: "Ultra", rythme: "an", date: "6 décembre", prix: "1 990 CHF", jours: 3, lien: LIEN });
    expect(net(annuel.html)).toContain(">Ultra, à\u00a0l&#39;année<");
  });

  it("paiement refusé (Mail-Paiement-refuse)", () => {
    const d: DonneesCourriel = { id: "a-refus", agent: { prenom: "Zephi" }, montant: "20 CHF", date: "16 novembre", datePause: "30 novembre", lien: LIEN };
    planche(d, "Paiement de 20 CHF refusé", "Le paiement de 20 CHF du 16 novembre a été refusé", ["Sans paiement, Zephi se met en pause le 30 novembre.", "Payer"]);
    // Un prénom piégé reste du texte.
    expect(rendreCourriel({ ...d, agent: { prenom: "<b>Zo</b>" } }).html).not.toContain("<b>Zo</b>");
  });

  it("clone en pause (Mail-Pause)", () => {
    planche({ id: "a-pause", agent: { prenom: "Zephi" }, montant: "20 CHF", date: "16 novembre", lien: LIEN }, "Zephi est en pause", "Zephi est en pause", ["Le paiement de 20 CHF du 16 novembre n'a pas abouti.", "Payer"]);
  });

  it("crédits à 20 % (Mail-Credits-20), et sans le lien quand l'usage est déjà allumé", () => {
    planche({ id: "a-reste", reste: 72, fin: "16 décembre", lien: LIEN, lienUsage: `${LIEN}#usage` }, "Il vous reste 20 % de vos crédits", "Il reste 72 crédits jusqu'au 16 décembre", ["Acheter des crédits"], "Continuer à l'usage");
    planche({ id: "a-reste", reste: 1, fin: "16 décembre", lien: LIEN }, "Il vous reste 20 % de vos crédits", "Il reste 1 crédit jusqu'au 16 décembre", ["Acheter des crédits"]);
  });

  it("crédits épuisés (Mail-Credits-epuises), sans aperçu : il redirait le titre", () => {
    const d: DonneesCourriel = { id: "a-epuises", fin: "16 décembre", lien: LIEN, lienUsage: `${LIEN}#usage` };
    planche(d, "Vos crédits du mois sont épuisés", "Crédits du mois épuisés jusqu'au 16 décembre", ["Acheter des crédits"], "Continuer à l'usage");
    expect(rendreCourriel(d).apercu).toBe("");
  });

  it("plafond atteint (Mail-Plafond)", () => {
    planche({ id: "a-plafond", plafond: "20 CHF", lien: `${LIEN}#plafond`, lienCredits: LIEN }, "Plafond du mois atteint", "Plafond du mois atteint : 20 CHF", ["Changer le plafond"], "Acheter des crédits");
  });

  it("renouvellement (Mail-Renouvellement) : la phrase avant le récapitulatif", () => {
    planche({ id: "a-renouvellement", offre: "Plus", rythme: "an", date: "16 novembre 2027", prix: "199 CHF", jours: 30, lien: LIEN }, "Votre abonnement se renouvelle le 16 novembre 2027", "Votre abonnement se renouvelle dans 30 jours", [
      "Vous pouvez résilier avant cette date.",
      "Offre",
      "Plus, à l'année",
      "Le 16 novembre 2027",
      "199 CHF",
      "Gérer mon abonnement",
    ]);
  });

  it("veille (Mail-Veille)", () => {
    const d: DonneesCourriel = { id: "a-veille", agent: { prenom: "Zephi" }, date: "15 novembre 2027", lien: LIEN };
    planche(d, "Votre compte est en veille", "Votre compte est en veille", ["Zephi garde tout jusqu'au 15 novembre 2027.", "Choisir une offre"]);
    expect(rendreCourriel({ ...d, agent: { prenom: "<b>Zo</b>" } }).html).not.toContain("<b>Zo</b>");
  });

  it("effacement (Mail-Effacement)", () => {
    planche({ id: "a-effacement", date: "15 novembre 2027", lien: "https://app.megga.ai/clone" }, "Votre compte sera effacé le 15 novembre 2027", "Votre compte sera effacé dans un mois", ["Se connecter"]);
  });
});

describe("la mise en page de la toile", () => {
  const essai = (theme: "clair" | "sombre" | "systeme" = "clair") => rendreCourriel(EXEMPLES.find((d) => d.id === "a-essai")!, { theme }).html;
  const plafond = rendreCourriel(EXEMPLES.find((d) => d.id === "a-plafond")!).html;

  it("une colonne de 520 px, le logo centré, une carte blanche arrondie sans contour, sur le fond de la planche", () => {
    const h = essai();
    expect(h).toContain('bgcolor="#f3f6fb" style="width:100%;background-color:#f3f6fb;"');
    expect(h).toContain('class="m-corps" align="center" style="padding:40px 24px 44px;"');
    expect(h).toContain("max-width:520px;");
    expect(h).toMatch(/<td align="center" style="font-size:0;line-height:0;"><img src="[^"]+\/logo-clair\.png"[^>]*style="display:block;margin:0 auto;/);
    expect(h).toContain('class="m-carte" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;background-color:#ffffff;border-radius:20px;border-collapse:separate;">');
    expect(h).toContain('class="m-carte-pad" style="padding:36px;"');
    expect(h).not.toMatch(/border:1px solid/);
  });

  it("le titre et la phrase à gauche, en Poppins ; la phrase en #3A3F48", () => {
    const h = rendreCourriel(EXEMPLES.find((d) => d.id === "a-pause")!).html;
    expect(h).toMatch(/<h1 class="m-titre m-encre" style="margin:0;font-family:Poppins[^"]*font-weight:500;font-size:24px;line-height:31px;letter-spacing:-0.5px;color:#010714;text-align:left;text-wrap:balance;">/);
    expect(h).toMatch(/<div class="m-texte" style="font-family:Poppins[^"]*font-weight:400;font-size:15px;line-height:24px;color:#3a3f48;text-align:left;">/);
    expect(h).not.toContain("Figtree");
    expect(h).toContain(`src:url(${ADRESSE_POLICES}/poppins-400.woff2)`);
    expect(h).toContain(`src:url(${ADRESSE_POLICES}/poppins-500.woff2)`);
  });

  it("le récapitulatif : un bloc gris arrondi, un trait d'un point d'écran entre deux lignes, jamais au-dessus de la première", () => {
    const h = essai();
    expect(h).toContain('bgcolor="#f3f6fb" style="width:100%;background-color:#f3f6fb;border-radius:14px;border-collapse:separate;"><tr><td style="padding:4px 16px;">');
    expect((h.match(/data-m="trait"[^>]*border-top:1px solid #d9e3f0;/g) ?? []).length).toBe(2);
    expect(h).toContain('[data-m="trait"]{border-top:0!important;box-shadow:inset 0 0.5px 0 #d9e3f0!important;}');
    expect(h.match(/<tr><td class="m-doux" valign="top" style="[^"]*">Offre</)![0]).not.toContain("border-top");
  });

  it("le bouton : 36 px de haut, 12 px de côté, Poppins 500 en 14 px, arrondi de 40 px, au bleu de la toile", () => {
    const h = plafond;
    expect(h).toMatch(/<td class="m-bleu" align="center" bgcolor="#05379a" style="background-color:#05379a;border-radius:40px;mso-padding-alt:9px 12px;"><a class="m-bouton" href="[^"]+" style="display:inline-block;padding:9px 12px;font-family:Poppins[^"]*font-weight:500;font-size:14px;line-height:18px;color:#ffffff;[^"]*white-space:nowrap;border-radius:40px;">/);
  });

  it("au téléphone : marges et carte resserrées, titre en 22 px, le lien sous le bouton, sur sa ligne", () => {
    const h = plafond;
    expect(h).toContain(
      "@media only screen and (max-width:479px){.m-corps{padding:28px 16px 32px!important;}.m-carte{border-radius:18px!important;}.m-carte-pad{padding:26px 22px!important;}.m-titre{font-size:22px!important;line-height:28px!important;}.m-act-bouton,.m-act-lien{display:block!important;width:100%!important;}.m-act-lien{padding:12px 0 0!important;}.m-pile-l,.m-pile-v{display:block!important;width:auto!important;text-align:left!important;}.m-pile-l{padding:11px 0 0!important;}.m-pile-v{padding:2px 0 11px!important;}.m-pile-v.m-trait{border-top:0!important;box-shadow:none!important;}.m-nc,.m-nc-l{white-space:nowrap!important;}}",
    );
    // Le tableau des actions va de droite à gauche : le bouton d'abord (à droite), le lien ensuite (à gauche) ; empilés, le
    // bouton reste dessus et le lien passe dessous.
    expect(h).toMatch(/<table role="presentation" dir="rtl" [^>]*><tr><td class="m-act-bouton" dir="ltr" align="right"[^>]*>.*<\/td><td class="m-act-lien" dir="ltr" align="left"/);
  });

  it("le pied, à gauche : l'adresse de MEGGA Inc., puis Aide", () => {
    const h = plafond;
    expect(h).toMatch(/<td class="m-faible" align="left" style="padding:22px 4px 0;font-family:Poppins[^"]*font-size:12.5px;line-height:18px;color:#6b717c;text-align:left;"><div>MEGGA\u00a0Inc\., 584\u00a0Castro\u00a0St, Ste\u00a04108, San\u00a0Francisco, CA\u00a094114<\/div><div style="padding-top:6px;"><a class="m-doux" href="mailto:support@megga\.ai" style="display:inline-block;color:[^>]*>Aide<\/a><\/div><\/td>/);
  });

  it("aucun aperçu ne répète l'objet ni le titre, aucun lien du pied ne mène à l'adresse provisoire du site", () => {
    // Les espaces (insécables comprises), la casse et la ponctuation ne comptent pas.
    const norme = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, " ").replace(/[.,:;!?«»…]/g, "").trim().toLowerCase();
    const texteDe = (h: string) => sansBalises(h).replace(/&#39;/g, "'").replace(/&amp;/g, "&");
    const sansApercu: string[] = [];
    for (const d of EXEMPLES) {
      for (const theme of ["clair", "sombre", "systeme"] as const) {
        const r = rendreCourriel(d, { theme });
        const titre = texteDe(r.html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)![1]);
        if (r.apercu) {
          expect(norme(r.apercu), d.id).not.toBe(norme(r.sujet));
          expect(norme(r.apercu), d.id).not.toBe(norme(titre));
        } else {
          expect(r.html, d.id).not.toContain('class="m-fond-c" style="display:none');
          if (theme === "clair") sansApercu.push(d.id);
        }
        expect(r.html, d.id).not.toContain("workers.dev/confidentialite");
        expect(r.html, d.id).not.toContain("workers.dev/conditions");
        const pied = r.html.match(/<td class="m-faible" align="left"[\s\S]*?<\/td>/)![0];
        for (const [, url] of pied.matchAll(/href="([^"]+)"/g)) expect(url, d.id).toBe("mailto:support@megga.ai");
        expect(r.texte, d.id).not.toContain("workers.dev");
      }
    }
    expect(sansApercu.sort()).toEqual(["a-effacement", "a-epuises", "a-plafond", "a-reste", "n-offerts"]);
  });

  it("Graphite : la même mise en page, aux couleurs sombres de la toile", () => {
    const clair = essai();
    const sombre = essai("sombre");
    const sansCouleurs = (h: string) => h.replace(/#[0-9a-f]{6}/gi, "#").replace(/light only|dark only/g, "");
    expect(sansCouleurs(sombre).replace(/logo-sombre/g, "logo-clair")).toBe(sansCouleurs(clair));
    expect(sombre).toContain("background-color:#121416;");
    expect(sombre).toContain("background-color:#1e2023;border-radius:20px;");
    expect(sombre).toContain("background-color:#27292d;border-radius:14px;");
    expect(sombre).toContain("color:#ecedef;");
    expect(sombre).toContain("border-top:1px solid #37393e;");
  });

  it("thème « systeme » : le clair, puis le Graphite si l'appareil est en sombre ; Gmail ne voit que le clair", () => {
    for (const d of EXEMPLES) {
      const r = rendreCourriel(d, { theme: "systeme" });
      const clair = rendreCourriel(d, { theme: "clair" });
      expect(r.sujet).toBe(clair.sujet);
      const h = r.html;
      expect(h).toContain('<meta name="color-scheme" content="light dark">');
      expect(h).toContain("<style>\n@media (prefers-color-scheme:dark){.m-fond{background-color:#121416!important;}");
      expect(h).toContain(".m-texte{color:#c9cbd1!important;}");
      expect(h).toContain(`<img class="m-img-clair" src="${ADRESSE_IMAGES}/logo-clair.png" width="83" height="18" alt="MEGGA" style="display:block;`);
      expect(h).toContain(`<!--[if !mso]><!--><img class="m-img-sombre" src="${ADRESSE_IMAGES}/logo-sombre.png" width="83" height="18" alt="MEGGA" style="display:none;`);
      // Sans la media query, c'est le clair, couleur pour couleur.
      expect(
        h
          .replace(/<!--\[if !mso\]><!--><img [^>]*m-img-sombre[^>]*><!--<!\[endif\]-->/g, "")
          .replace(/ class="[^"]*"/g, "")
          .replace(/<style>\n@media \(prefers-color-scheme:dark\)\{.*\}\n<\/style>\n/, "")
          .replace(/light dark/g, "light only"),
      ).toBe(clair.html.replace(/ class="[^"]*"/g, ""));
    }
    for (const d of EXEMPLES) expect(rendreCourriel(d).html).not.toContain("prefers-color-scheme");
  });
});

describe("les coupures du titre", () => {
  /** Les morceaux du titre rendu entre lesquels une ligne peut se couper : les espaces ordinaires, rien d'autre. */
  const morceaux = (d: DonneesCourriel) =>
    net(rendreCourriel(d).html)
      .match(/<h1 [^>]*>(.*?)<\/h1>/)![1]
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, "&")
      .split(" ");
  /** Les mots qui ne finissent jamais une ligne : ils vont avec ce qui les suit (« du | mois », « se | met »). */
  const LIE = /(^|\u00a0)(à|au|aux|de|du|des|d'|le|la|les|l'|un|une|en|se|a|et|ou|par|pour|sur|dans|chez|jusqu'au|jusqu'à|votre|vos|ce|cet|cette|son|sa|ses|il|elle|mot)$/i;

  it("aucun titre, à aucune largeur, ne peut finir une ligne sur un petit mot ni couper « mot de passe »", () => {
    const valeurs: DonneesCourriel[] = [
      ...EXEMPLES,
      { id: "a-refus", agent: { prenom: "Zephi" }, montant: "1 990 CHF", date: "16 novembre", datePause: "30 novembre", lien: LIEN },
      { id: "a-reste", reste: 12000, fin: "16 septembre", lien: LIEN },
      { id: "a-plafond", plafond: "1 000 CHF", lien: LIEN, lienCredits: LIEN },
    ];
    for (const d of valeurs) {
      const m = morceaux(d);
      for (const x of m.slice(0, -1)) expect(x, `${d.id} : ${m.join(" | ")}`).not.toMatch(LIE);
    }
  });

  it("les titres de la toile ne se coupent qu'entre ces morceaux (relevé dans Chromium de 680 à 320 px, 17.12.2026)", () => {
    const n = (s: string) => s.replace(/_/g, "\u00a0");
    const attendu: [DonneesCourriel, string][] = [
      [{ id: "a-essai", offre: "Plus", rythme: "mois", date: "6 décembre", prix: "20 CHF", jours: 3, lien: LIEN }, "Votre_essai se_termine dans_3_jours"],
      [{ id: "a-refus", agent: { prenom: "Zephi" }, montant: "20 CHF", date: "16 novembre", datePause: "30 novembre", lien: LIEN }, "Le_paiement de_20_CHF du_16_novembre a_été_refusé"],
      [{ id: "a-pause", agent: { prenom: "Zephi" }, montant: "20 CHF", date: "16 novembre", lien: LIEN }, "Zephi est_en_pause"],
      [{ id: "a-reste", reste: 72, fin: "16 décembre", lien: LIEN }, "Il_reste 72_crédits jusqu'au_16_décembre"],
      [{ id: "a-epuises", fin: "16 décembre", lien: LIEN }, "Crédits du_mois_épuisés jusqu'au_16_décembre"],
      [{ id: "a-plafond", plafond: "20 CHF", lien: LIEN, lienCredits: LIEN }, "Plafond du_mois atteint_: 20_CHF"],
      [EXEMPLES.find((e) => e.id === "s-mdp")!, "Votre_mot_de_passe a_changé"],
    ];
    for (const [d, t] of attendu) expect(morceaux(d).join(" ")).toBe(n(t));
  });

  it("les phrases ne se coupent qu'entre deux groupes, comme les titres (relevé de la revue du 18.12.2026)", () => {
    const html = (d: DonneesCourriel) => rendreCourriel(d).html;
    // Veille : la date entière, avec son année.
    expect(html({ id: "a-veille", agent: { prenom: "Zephi" }, date: "15 novembre 2027", lien: LIEN })).toContain(">Zephi garde tout jusqu&#39;au\u00a015\u00a0novembre\u00a02027.<");
    // Renouvellement : « avant cette date ».
    expect(html(EXEMPLES.find((e) => e.id === "a-renouvellement")!)).toContain("résilier avant\u00a0cette\u00a0date.<");
    // Paiement refusé : « se met », « en pause ».
    expect(html(EXEMPLES.find((e) => e.id === "a-refus")!)).toContain("se\u00a0met en\u00a0pause le\u00a015\u00a0décembre.<");
    // Pause : « n'a pas abouti ».
    expect(html(EXEMPLES.find((e) => e.id === "a-pause")!)).toContain("n&#39;a\u00a0pas\u00a0abouti.<");
    // Parrainage : « qui vous a amené ».
    expect(html(EXEMPLES.find((e) => e.id === "p-filleul")!)).toContain("qui\u00a0vous\u00a0a\u00a0amené à\u00a0MEGGA.<");
    // « pas » en fin de phrase reste avec ce qui précède ; « Si » et « que » ne finissent pas une ligne.
    expect(html(EXEMPLES.find((e) => e.id === "n-offerts")!)).toContain("Ils\u00a0ne\u00a0périment\u00a0pas.<");
    expect(html(EXEMPLES.find((e) => e.id === "s-mdp")!)).toContain("Si\u00a0vous\u00a0n&#39;êtes\u00a0pas\u00a0à\u00a0l&#39;origine");
    expect(html(EXEMPLES.find((e) => e.id === "p-parrain")!)).toContain("que\u00a0vous\u00a0avez\u00a0invitée");
    // La bulle de réponse garde le texte de l'agent tel quel.
    expect(html(EXEMPLES.find((e) => e.id === "reponse")!)).toContain("pour le rendez-vous avec Hélène");
    // Aucun groupe ne rend une phrase incassable : le plus long tient dans la colonne de 320 px (relevé dans Chromium :
    // « Si vous n'êtes pas à l'origine », 30 signes, tient sur une ligne).
    for (const d of EXEMPLES) {
      for (const [, p] of rendreCourriel(d).html.matchAll(/<div class="m-(?:texte|faible)" [^>]*>(.*?)<\/div>/g)) {
        const plusLong = Math.max(...sansBalises(p).replace(/&#39;/g, "'").split(" ").map((m) => m.length));
        expect(plusLong, `${d.id} : ${p}`).toBeLessThanOrEqual(32);
      }
    }
  });

  it("une date entière ne se coupe pas dans le récapitulatif : sous 356 px, le montant passe sous elle", () => {
    const h = rendreCourriel(EXEMPLES.find((e) => e.id === "a-renouvellement")!).html;
    // Le libellé compte entier : il ne se coupe pas après « Le » à côté du montant (243 px, 351 px d'écran, palier 355).
    expect(h).toMatch(/<td class="m-trait m-doux m-p355-l"[^>]*>Le 31\u00a0décembre\u00a02026<\/td><td class="m-trait m-encre m-p355-v"/);
    expect(h).toContain("@media only screen and (max-width:355px){.m-p355-l,.m-p355-v{display:block!important;");
    expect(h).toContain(".m-p355-v.m-trait{border-top:0!important;box-shadow:none!important;}");
    // Les autres lignes ne bougent pas.
    expect(h).toMatch(/<td class="m-doux"[^>]*>Offre<\/td>/);
  });

  it("le premier du mois s'écrit « 1er » partout", () => {
    for (const fuseau of ["UTC", "Europe/Zurich", "America/New_York"]) {
      expect(dateFr(new Date("2027-03-01T12:00:00Z"), fuseau)).toBe("1er mars 2027");
      expect(dateFr(new Date("2027-03-01T12:00:00Z"), fuseau, false)).toBe("1er mars");
      expect(dateFr(new Date("2027-03-02T12:00:00Z"), fuseau, false)).toBe("2 mars");
      expect(dateFr(new Date("2027-03-11T12:00:00Z"), fuseau, false)).toBe("11 mars");
      expect(dateFr(new Date("2027-03-21T12:00:00Z"), fuseau, false)).toBe("21 mars");
    }
    for (const d of EXEMPLES) {
      const r = rendreCourriel(d, { theme: "clair" });
      for (const t of [r.sujet, r.apercu, r.html, r.texte]) expect(t, d.id).not.toMatch(/(^|[^\d])1[\s\u00a0](janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)/);
    }
  });

  it("une valeur passe sous son libellé dès qu'elle prendrait deux lignes à côté de lui ; elle ne se coupe qu'entre deux groupes", () => {
    const html = (id: string) => rendreCourriel(EXEMPLES.find((e) => e.id === id)!).html;
    const rang = (h: string, libelle: string) => net(h).match(new RegExp(`<td class="([^"]*)"[^>]*>${libelle}</td><td class="([^"]*)"[^>]*>(.*?)</td>`))!;
    // Décision de Julien : la valeur entière compte, pas seulement son plus long groupe. Elle passe dessous jusqu'au
    // premier palier au-dessus de la largeur d'écran où elle tient à côté (l'écran moins 108 px de marges), jamais au-delà
    // de 479 px.
    // Une valeur sécable compte avec le libellé entier, une valeur insécable avec le plus long morceau du libellé.
    expect(rang(html("s-modif"), "Quand")[2]).toContain("m-p355-v");
    expect(rang(html("s-modif"), "Appareil")[2]).toContain("m-p348-v");
    expect(rang(html("i-relais"), "Recopie")[2]).toContain("m-p429-v");
    expect(rang(html("p-parrain"), "Parrainages récompensés")[2]).toContain("m-p470-v");
    expect(rang(html("n-bienvenue"), "Essai")[2]).toContain("m-p331-v");
    expect(rang(html("n-bienvenue"), "Essai")[3]).toBe("Jusqu&#39;au\u00a015\u00a0décembre");
    // « Moyen de paiement » (145 px) + 16 + « Visa •••• 4242 » (101 px) : dessous sous 374 px, côte à côte à 375 px.
    expect(rang(html("n-achat"), "Moyen\u00a0de\u00a0paiement")[2]).toContain("m-p373-v");
    expect(html("n-achat")).toContain("@media only screen and (max-width:373px){.m-p373-l,.m-p373-v{display:block!important;");
    // Une adresse courte reste à côté de son libellé dès 356 px ; le code de parrainage passe dessous sur tout le téléphone.
    expect(rang(html("s-adresse"), "Nouvel\u00a0e-mail")[2]).toContain("m-p355-v");
    expect(rang(html("e-filleul"), "Votre\u00a0code de\u00a0parrainage")[2]).toContain("m-pile-v");
    // Ce qui tient sur une ligne à côté de son libellé y reste.
    expect(rang(html("a-essai"), "Offre")[2]).toBe("m-encre");
    // Empilée, la valeur n'a pas de trait au-dessus d'elle.
    expect(html("n-bienvenue")).toContain(".m-pile-v.m-trait{border-top:0!important;box-shadow:none!important;}");
  });

  it("l'empilement a son propre bloc <style>, borné à six paliers quel que soit le nombre de lignes", () => {
    const valider = EXEMPLES.find((e) => e.id === "valider")!;
    const lignes: [string, string][] = Array.from({ length: 480 }, (_, i) => [`Ligne ${i} ${"x".repeat(i % 40)}`, `Valeur ${"y ".repeat(i % 60)}${i}`]);
    const blocs = [...rendreCourriel({ ...valider, lignes }).html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((b) => b[1]);
    const paliers = blocs.filter((b) => /\.m-p\d+-l/.test(b));
    expect(paliers).toHaveLength(1);
    expect(paliers[0]).not.toContain("max-width:479px");
    expect(paliers[0].match(/@media/g)!.length).toBeLessThanOrEqual(6);
    expect(paliers[0].match(/\{[^{}]*\}/g)!.length).toBeLessThanOrEqual(24);
    // Le premier bloc ne grandit pas avec le message.
    expect(blocs[0]).toBe([...rendreCourriel(valider).html.matchAll(/<style>([\s\S]*?)<\/style>/g)][0][1]);
  });

  it("les feuilles du téléphone n'ont aucun sélecteur d'attribut : Gmail jetterait le bloc entier", () => {
    for (const d of EXEMPLES)
      for (const theme of ["clair", "sombre", "systeme"] as const) {
        const blocs = [...rendreCourriel(d, { theme }).html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((b) => b[1]);
        const tel = blocs.filter((b) => b.includes("max-width:479px"));
        expect(tel, `${d.id}, ${theme}`).toHaveLength(1);
        expect(tel[0], `${d.id}, ${theme}`).not.toContain("[");
        // Le seul sélecteur d'attribut est dans son bloc à lui.
        expect(blocs.filter((b) => b.includes("[")), `${d.id}, ${theme}`).toEqual([expect.stringMatching(/^\s*\[data-m="trait"\]\{[^}]*\}\s*$/)]);
      }
  });

  it("hors du téléphone, le récapitulatif garde les groupes d'avant et coupe les nouveaux : il n'y est jamais plus large", () => {
    const h = rendreCourriel(EXEMPLES.find((e) => e.id === "n-bienvenue")!).html;
    // Un groupe ajouté en décembre 2026 est une span « m-nc » ; dedans, les espaces des groupes d'avant restent
    // insécables partout, les autres sont ordinaires et seule la feuille du téléphone les tient.
    expect(h).toContain('<span class="m-nc">Jusqu&#39;au 15\u00a0décembre</span>');
    expect(h).not.toContain("Jusqu&#39;au\u00a015");
    expect(net(rendreCourriel(EXEMPLES.find((e) => e.id === "i-relais")!).html)).toContain("21\u00a0h\u00a040\u00a0UTC");
    expect(rendreCourriel(EXEMPLES.find((e) => e.id === "n-achat")!).html).toContain('<span class="m-nc">Moyen de\u00a0paiement</span>');
    // Les groupes d'avant qui tiennent sur une ligne de 320 px restent insécables partout, sans span.
    const parrain = rendreCourriel(EXEMPLES.find((e) => e.id === "p-parrain")!).html;
    expect(parrain).toContain(">3 sur\u00a010 cette\u00a0année<");
    expect(rendreCourriel(EXEMPLES.find((e) => e.id === "s-modif")!).html).toContain(">Chrome sur\u00a0Windows<");
    const regles = [...h.matchAll(/\.m-nc[^{]*\{[^}]*\}/g)].map((r) => r[0]);
    expect(regles).toEqual([".m-nc,.m-nc-l{white-space:nowrap!important;}", ".m-nc-l{white-space:normal!important;}"]);
    // Les paliers d'empilement n'ont que des sélecteurs de classe.
    for (const b of h.matchAll(/@media only screen and \(max-width:(\d+)px\)\{((?:[^{}]*\{[^}]*\})*)\}/g)) expect(b[2], b[1]).not.toMatch(/[[#>~+]/);
    expect(h).not.toContain("min-width");
    // Retirer les media queries ne laisse aucune règle qui rende « m-nc » insécable.
    const sansMedia = h.replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*[^}]*\}/g, "");
    expect(sansMedia).not.toMatch(/\.m-nc/);
  });

  it("au téléphone, un groupe insécable du récapitulatif tient sur sa ligne : 212 px à 320 px d'écran, 252 px à 360 px", () => {
    // Le texte d'une cellule tel que le téléphone le coupe : « m-nc » partout insécable, « m-nc-l » de 360 à 479 px.
    // Les spans se déplient de l'intérieur vers l'extérieur, pour qu'une « m-nc-l » imbriquée le soit aussi.
    const groupes = (cellule: string, large: boolean) => {
      let t = cellule.replace(/<span style="white-space:nowrap;">e-mail<\/span>/g, "e-mail");
      for (let avant = ""; avant !== t; ) {
        avant = t;
        t = t.replace(/<span class="(m-nc(?:-l)?)">([^<]*)<\/span>/g, (_, c: string, x: string) => (c === "m-nc" || large ? x.replace(/ /g, "\u00a0") : x));
      }
      return sansBalises(t)
        .replace(/&#39;/g, "'")
        .split(" ")
        .filter((g) => g.includes("\u00a0"));
    };
    const valider = EXEMPLES.find((e) => e.id === "valider")!;
    const extremes = [
      { ...valider, lignes: [["Objet", "Ce que vous ne lui avez pas encore envoyé"]] as [string, string][] },
      { ...valider, lignes: [["Pour que vous ne le leur avez pas dit", "1 280 CHF"]] as [string, string][] },
    ];
    for (const d of [...EXEMPLES, ...extremes]) {
      const h = rendreCourriel(d).html;
      for (const r of h.matchAll(/<td class="[^"]*m-(?:doux|encre)[^"]*"[^>]*valign="top"[^>]*>(.*?)<\/td>/g)) {
        for (const g of groupes(r[1], false)) expect(largeur(g), `${d.id} « ${g} »`).toBeLessThanOrEqual(212);
        for (const g of groupes(r[1], true)) expect(largeur(g), `${d.id} « ${g} »`).toBeLessThanOrEqual(252);
      }
    }
    // « Ce que vous ne lui avez pas encore envoyé » (257 px lié) se coupe entre les groupes d'avant, et passe dessous.
    const ceQue = rendreCourriel(extremes[0]).html;
    expect(ceQue).toContain(">Ce\u00a0que\u00a0vous\u00a0ne\u00a0lui avez\u00a0pas encore envoyé<");
    expect(ceQue).toMatch(/class="m-encre m-pile-v"/);
    // « Pour que vous ne le leur avez pas » (237 px) n'est entier que de 360 à 479 px.
    expect(rendreCourriel(extremes[1]).html).toContain('<span class="m-nc-l">Pour que vous ne le leur avez pas</span> dit');
  });

  it("« moyen de paiement » ne se coupe pas au téléphone ; la bulle n'en est pas touchée", () => {
    for (const id of ["n-achat", "n-remboursement"]) expect(net(rendreCourriel(EXEMPLES.find((e) => e.id === id)!).html), id).toContain(">Moyen\u00a0de\u00a0paiement<");
    expect(lier("Moyen de paiement", false)).toBe("Moyen\u00a0de\u00a0paiement");
    expect(francais("moyen de paiement")).toBe("moyen de paiement");
  });

  it("la bulle garde le texte de l'agent : seul le petit mot devant une heure se lie", () => {
    const reponse = EXEMPLES.find((e) => e.id === "reponse") as Extract<DonneesCourriel, { id: "reponse" }>;
    const bulle = (message: string) => rendreCourriel({ ...reponse, message }).html.match(/border-radius:18px 18px 18px 6px;[^>]*>(.*?)<\/td>/)![1];
    const b = bulle(reponse.message);
    expect(b).toBe(TR(reponse.message));
    expect(b).toContain("mardi à\u00a010\u00a0h");
    expect(b).toContain("jeudi à\u00a09\u00a0h");
    // Aucune balise ajoutée, et les autres petits mots restent sécables.
    expect(b).not.toContain("<");
    expect(b).toContain("pour le rendez-vous avec");
    // Les mêmes signes que le texte de l'agent : seules des espaces deviennent insécables.
    const visible = (h: string) => sansBalises(h).replace(/&#39;/g, "'").replace(/\u00a0/g, " ");
    expect(visible(b)).toBe(francais(reponse.message).replace(/\u00a0/g, " "));
    const piege = bulle('Voir <b>ceci</b> & "cela" à 10 h');
    expect(piege).not.toContain("<b>");
    expect(piege).toContain("&lt;b&gt;ceci&lt;/b&gt; &amp; &quot;cela&quot; à\u00a010\u00a0h");
    // Une suite de petits mots ne s'enchaîne pas : seul celui qui précède l'heure se lie.
    expect(heureLiee(francais("de à de à vers 9 h"))).toBe("de à de à vers\u00a09\u00a0h");
    expect(heureLiee(francais("Si vous ne les avez pas encore reçus, je peux vous les renvoyer."))).toBe(
      francais("Si vous ne les avez pas encore reçus, je peux vous les renvoyer."),
    );
    // « à 10 heures » ou « à 10 hl » ne sont pas des heures : rien ne change.
    expect(heureLiee("à 10\u00a0heures")).toBe("à 10\u00a0heures");
  });

  it("la bulle se traite en temps borné, même sur un long texte sans espace", () => {
    for (const t of ["x".repeat(50_000), "à ".repeat(25_000), "de ".repeat(16_000) + "9 h", "a-".repeat(25_000)]) {
      echapper(heureLiee(francais(t)));
      let meilleur = Infinity;
      for (let k = 0; k < 5; k++) {
        const debut = performance.now();
        echapper(heureLiee(francais(t)));
        meilleur = Math.min(meilleur, performance.now() - debut);
      }
      expect(meilleur, t.slice(0, 6)).toBeLessThan(5);
    }
  });

  it("le nom d'une section et « l'adresse actuelle » restent d'un tenant ; « Double authentification » n'est pas forcé", () => {
    const html = (id: string) => rendreCourriel(EXEMPLES.find((e) => e.id === id)!).html;
    expect(html("c-adresse")).toContain('d&#39;adresse\u00a0<span style="white-space:nowrap;">e-mail</span>');
    expect(html("c-adresse")).toContain("à\u00a0l&#39;adresse\u00a0actuelle.");
    for (const id of ["s-modif", "s-connexion", "s-pasmoi"]) expect(html(id), id).toContain("Activité\u00a0et\u00a0appareils.");
    // À 320 px, « Double authentification » fait 249,5 px pour 249 : il passe sur deux lignes plutôt que de déborder.
    expect(html("s-modif")).toContain(">Double authentification activée</h1>");
  });

  it("les valeurs du récapitulatif gardent leurs groupes (« au mois », « à l'année », « jusqu'au 15 décembre », « Visa •••• 4242 »)", () => {
    const h = (rythme: "mois" | "an") => rendreCourriel({ id: "a-essai", offre: "Ultra", rythme, date: "6 décembre", prix: "20 CHF", jours: 3, lien: LIEN }).html;
    expect(net(h("mois"))).toContain(">Ultra, au\u00a0mois<");
    expect(net(h("an"))).toContain(">Ultra, à\u00a0l&#39;année<");
    expect(net(rendreCourriel(EXEMPLES.find((e) => e.id === "n-bienvenue")!).html)).toContain(">Jusqu&#39;au\u00a015\u00a0décembre<");
    const achat = net(rendreCourriel(EXEMPLES.find((e) => e.id === "n-achat")!).html);
    expect(achat).toContain(">Visa\u00a0••••\u00a04242<");
    expect(achat).toContain(">Moyen\u00a0de\u00a0paiement<");
  });

  it("un code ou un numéro ne se coupe jamais, pas même au trait d'union ; son libellé se coupe au sens", () => {
    const filleul = rendreCourriel(EXEMPLES.find((e) => e.id === "e-filleul")!).html;
    expect(filleul).toMatch(/white-space:nowrap;">MEGGA-4F2K<\/td>/);
    expect(net(filleul)).toContain(">Votre\u00a0code de\u00a0parrainage<");
    // Au téléphone, le code passe sous son libellé.
    expect(net(filleul)).toMatch(/class="m-doux m-pile-l"[^>]*>Votre/);
    expect(filleul).toContain(".m-pile-l,.m-pile-v{display:block!important;width:auto!important;text-align:left!important;}");
    expect(rendreCourriel(EXEMPLES.find((e) => e.id === "valider")!).html).toMatch(/white-space:nowrap;">F-2026-114<\/td>/);
    // Une valeur de plusieurs mots se coupe entre ses groupes.
    expect(rendreCourriel(EXEMPLES.find((e) => e.id === "a-usage")!).html).not.toMatch(/white-space:nowrap;">1er\u00a0décembre 2026</);
  });
});

describe("typographie, dates, valeurs", () => {
  it("typographie de la maquette (_fr), les mois en entier", () => {
    expect(francais("Besoin d'aide ?")).toBe("Besoin d'aide\u00a0?");
    expect(francais("12 minutes de retard, 21 h 40 UTC")).toBe("12\u00a0minutes de retard, 21\u00a0h\u00a040\u00a0UTC");
    expect(francais("Il reste 1 200 crédits jusqu'au 1er janvier")).toBe("Il reste 1\u00a0200\u00a0crédits jusqu'au\u00a01er\u00a0janvier");
    expect(francais("le 16 septembre 2027")).toBe("le\u00a016\u00a0septembre\u00a02027");
    expect(francais("« Ce n'était pas moi »")).toBe("«\u00a0Ce n'était pas moi\u00a0»");
    expect(francais("9 900 CHF")).toBe("9\u00a0900\u00a0CHF");
    expect(francais("dans 3 jours")).toBe("dans 3\u00a0jours");
    expect(francais("Il vous reste 20 % de vos crédits")).toBe("Il vous reste 20\u00a0% de vos crédits");
    expect(francais("Le plafond revient le 1er janvier.")).toBe("Le plafond revient le\u00a01er\u00a0janvier.");
    expect(francais("se met en pause le 15 décembre.")).toBe("se met en pause le\u00a015\u00a0décembre.");
    expect(francais("depuis « Mot de passe oublié »")).toBe("depuis «\u00a0Mot\u00a0de\u00a0passe oublié\u00a0»");
    expect(francais("21 h 40 UTC")).toBe("21\u00a0h\u00a040\u00a0UTC");
    expect(francais("Visa •••• 4242")).toBe("Visa\u00a0••••\u00a04242");
  });

  it("dates et heures écrites comme la toile, dans le fuseau du titulaire", () => {
    const d = new Date("2026-12-01T21:41:00Z");
    expect(dateFr(d, "Europe/Zurich")).toBe("1er décembre 2026");
    expect(dateFr(d, "Europe/Zurich", false)).toBe("1er décembre");
    expect(heureFr(d, "Europe/Zurich")).toBe("22:41");
    expect(dateFr(new Date("2027-01-01T08:00:00Z"), "UTC", false)).toBe("1er janvier");
    expect(dateFr(new Date("2027-08-16T08:00:00Z"), "UTC", false)).toBe("16 août");
  });

  it("« Compte modifié » prend le geste, les alertes de règle prennent l'état", () => {
    const modif = EXEMPLES.find((e) => e.id === "s-modif") as Extract<DonneesCourriel, { id: "s-modif" }>;
    const r = rendreCourriel({ ...modif, geste: "Clé d'accès ajoutée" });
    expect(r.sujet).toBe("Clé d'accès ajoutée sur votre compte MEGGA");
    expect(r.html).toContain(`>${TL("Clé d'accès ajoutée")}</h1>`);
    const regle = EXEMPLES.find((e) => e.id === "i-regle") as Extract<DonneesCourriel, { id: "i-regle" }>;
    const retabli = rendreCourriel({ ...regle, etat: "Rétabli" });
    expect(retabli.sujet).toBe(francais("Rétabli : Coût du jour, Atelier Morel"));
    expect(retabli.html).toContain(`>${TL("Rétabli : Coût du jour")}</h1>`);
  });

  it("un code à six chiffres s'affiche en deux groupes dans la carte et l'aperçu ; le texte le garde d'un tenant", () => {
    const r = rendreCourriel({ id: "c-oubli", code: "731058" });
    expect(r.html).toContain("731\u00a0058");
    expect(r.apercu).toBe("731\u00a0058");
    expect(r.texte).toContain("731058");
    expect(r.texte).not.toContain("731\u00a0058");
  });

  it("une adresse ne se coupe qu'après « @ » ou un point avant « @ », jamais au trait d'union ; au téléphone, elle passe sous « Nouvel e-mail »", () => {
    const adresse = (a: string) => rendreCourriel({ id: "s-adresse", adresse: a, date: "1er décembre 2026", heure: "22:41" }).html;
    const h = adresse("julie.marchand-dupont@exemple.ch");
    const n = (m: string, c = "m-nc") => `<span class="${c}">${m}</span>`;
    // Hors du téléphone, aucun morceau n'est insécable : la cellule se coupe où elle peut, en dernier recours n'importe où.
    expect(h).toContain(`overflow-wrap:anywhere;word-break:break-word;">${n("julie.")}<wbr>${n("marchand-dupont@")}<wbr>${n("exemple.ch")}</td>`);
    expect(h).toMatch(/<td class="m-doux m-pile-l"[^>]*><span class="m-nc">Nouvel <span style="white-space:nowrap;">e-mail<\/span><\/span><\/td><td class="m-encre m-pile-v"/);
    // Un morceau plus large qu'une ligne de 320 px (212 px) n'est insécable que de 360 à 479 px ; plus large qu'une
    // ligne de 360 px (252 px), il peut se couper n'importe où plutôt que de déborder.
    expect(largeur("wohnungsmanagement-mw.ch")).toBeGreaterThan(212);
    expect(adresse("kontakt@wohnungsmanagement-mw.ch")).toContain(`">${n("kontakt@")}<wbr>${n("wohnungsmanagement-mw.ch", "m-nc-l")}</td>`);
    expect(adresse("kontakt@wohnungsmanagement-mw.ch")).toContain("@media only screen and (max-width:359px){");
    expect(adresse("kontakt@wohnungsmanagement-mw.ch")).toContain(".m-nc-l{white-space:normal!important;}}");
    expect(adresse("a".repeat(30) + "@exemple.ch")).toContain(`">${"a".repeat(30)}@<wbr>${n("exemple.ch")}</td>`);
    expect(adresse("marie-christine.dupont-durand@exemple-entreprise.ch")).toContain(`">${n("marie-christine.")}<wbr>${n("dupont-durand@")}<wbr>${n("exemple-entreprise.ch")}</td>`);
    // Seul le dernier « @ » sépare le domaine ; les points du domaine ne coupent pas.
    expect(adresse("a@b@c.d")).toContain(`">${n("a@")}<wbr>${n("b@")}<wbr>${n("c.d")}</td>`);
  });

  it("le découpage d'une adresse est linéaire : 160 000 signes, loin des 3 s d'un découpage quadratique", () => {
    // Seul, le rendu de 160 000 signes prend moins de 10 ms (7,5 ms relevés au pire, sur « a. » × 80 000 + « @x.ch ») ;
    // la suite entière, en parallèle, le ralentit jusqu'à dix fois. L'ancien découpage prenait 857 ms pour la moitié.
    for (const a of ["a.".repeat(80_000) + "@x.ch", "@" + "a.".repeat(80_000), "a@".repeat(80_000)]) {
      const d: DonneesCourriel = { id: "s-adresse", adresse: a, date: "1er décembre 2026", heure: "22:41" };
      rendreCourriel(d);
      let meilleur = Infinity;
      for (let k = 0; k < 5; k++) {
        const debut = performance.now();
        rendreCourriel(d);
        meilleur = Math.min(meilleur, performance.now() - debut);
      }
      expect(meilleur, a.slice(0, 6)).toBeLessThan(200);
    }
  });

  it("la largeur approchée n'est jamais sous la vraie, sur tout Latin-1, et chaque signe n'a qu'une largeur", () => {
    const signes = SIGNES.flatMap(([g]) => [...g]);
    expect(new Set(signes).size).toBe(signes.length);
    // Relevé dans Chromium à 14,5 px (poppins-largeurs.json), la plus large des graisses 400 et 500, pour chaque signe de
    // U+0020 à U+00FF hors des caractères de contrôle (U+007F à U+009F), et ’ « … » • € ainsi que les tirets demi et cadratin.
    const vraies = LARGEURS_POPPINS as Record<string, number>;
    for (let k = 0x20; k <= 0xff; k++) {
      if (k >= 0x7f && k <= 0x9f) continue;
      const cle = `U+${k.toString(16).toUpperCase().padStart(4, "0")}`;
      expect(vraies[cle], cle).toBeTypeOf("number");
    }
    for (const [cle, l] of Object.entries(vraies)) {
      const c = String.fromCodePoint(parseInt(cle.slice(2), 16));
      expect(largeur(c), `${cle} ${c}`).toBeGreaterThanOrEqual(l);
    }
    // Un signe latin hors table compte comme la plus large des lettres (æ) ; un idéogramme ou un emoji, 18 px.
    const plusLarge = Math.max(...Object.values(vraies));
    expect(largeur("ł")).toBe(largeur("æ"));
    expect(largeur("ł")).toBeGreaterThanOrEqual(plusLarge);
    expect(largeur("漢")).toBeGreaterThanOrEqual(14.79);
    expect(largeur("😀")).toBeGreaterThanOrEqual(18);
  });

  it("« compte MEGGA » reste d'un tenant : « MEGGA. » ne finit jamais seul une phrase", () => {
    for (const id of ["s-adresse", "s-nouvelle", "c-nouvelle", "c-oubli"]) {
      const phrases = [...rendreCourriel(EXEMPLES.find((e) => e.id === id)!).html.matchAll(/<div class="m-texte" [^>]*>(.*?)<\/div>/g)].map((p) => p[1]).join("\n");
      expect(phrases, id).toContain("compte\u00a0MEGGA.");
      expect(phrases, id).not.toContain("compte MEGGA");
    }
    expect(lier("votre compte MEGGA.")).toBe("votre\u00a0compte\u00a0MEGGA.");
    expect(lier("Compte MEGGA supprimé")).toBe("Compte\u00a0MEGGA supprimé");
  });

  it("échappe les valeurs, refuse les adresses et couleurs douteuses", () => {
    const r = rendreCourriel({ id: "s-connexion", appareil: '<script>"x"</script>', ville: "A & B", date: "1er décembre 2026", heure: "22:41", lien: "https://app.megga.ai/?a=1&b=2" });
    expect(r.html).not.toContain("<script>");
    expect(r.html).toContain("&lt;script&gt;&quot;x&quot;&lt;/script&gt;");
    expect(net(r.html)).toContain(`>${TV("Près de A & B")}<`);
    expect(r.html).toContain('href="https://app.megga.ai/?a=1&amp;b=2"');
    expect(() => rendreCourriel({ id: "s-nouvelle", date: "1er décembre 2026", heure: "22:41", lien: "javascript:alert(1)" })).toThrow();
    const reponse = EXEMPLES.find((e) => e.id === "reponse") as Extract<DonneesCourriel, { id: "reponse" }>;
    expect(() => rendreCourriel({ ...reponse, agent: { ...reponse.agent, couleur: "red;background:url(x)" } })).toThrow();
  });

  it("le bouton du support écrit à support@megga.ai ; les images peuvent venir d'ailleurs pour un aperçu", () => {
    const r = rendreCourriel({ id: "s-mdp", date: "1er décembre 2026", heure: "22:41" }, { images: "file:///tmp/courriels/" });
    expect(r.html).toContain('href="mailto:support@megga.ai"');
    expect(r.html).toContain('src="file:///tmp/courriels/logo-clair.png"');
    expect(r.texte).toContain("Contacter le support\u00a0: support@megga.ai");
  });

  it("adresses : https et mailto ; http seulement vers la machine locale", () => {
    const essai = (lien: string) => () => rendreCourriel({ id: "s-nouvelle", date: "1er décembre 2026", heure: "22:41", lien });
    for (const ok of ["https://app.megga.ai/clone", "mailto:support@megga.ai", "http://localhost:3311/clone", "http://app.localhost:3311/clone", "http://127.0.0.1:8788/x", "http://localhost", "http://localhost:80/x", "http://127.0.0.1:8788?a=1"]) expect(essai(ok), ok).not.toThrow();
    for (const ko of ["http://app.megga.ai", "http://localhost.exemple.ch/", "http://127.0.0.1.exemple.ch", "javascript:alert(1)", "data:text/html,x", "//exemple.ch", "https:///exemple.ch", " https://app.megga.ai", "http://localhost:80@evil.example/x", "http://127.0.0.1:@evil.example", "http://localhost:@evil.example", "http://127.0.0.1:123456/x", "http://localhost@evil.example"])
      expect(essai(ko), ko).toThrow();
  });

  it("le sujet et l'aperçu tiennent sur une ligne : aucun caractère de contrôle ni séparateur de ligne", () => {
    const r = rendreCourriel({ id: "s-connexion", appareil: "Safari\r\nBcc: x@exemple.ch\u2028sur\u0000Mac\u007f", ville: "Lausanne\u2029", date: "1er décembre 2026", heure: "22:41", lien: "https://app.megga.ai" });
    expect(r.apercu).not.toMatch(/[\x00-\x1f\x7f\u2028\u2029]/);
    expect(r.apercu).toBe("Safari  Bcc: x@exemple.ch sur Mac , près de Lausanne ");
    const a = rendreCourriel({ id: "a-pause", agent: { prenom: "Ni\nlo" }, montant: "199 CHF", date: "1er décembre", lien: "https://app.megga.ai" });
    expect(a.sujet).toBe("Ni lo est en pause");
    expect(a.html).toContain("<title>Ni lo est en pause</title>");
    // Commandes C1, marques de sens d'écriture, caractères invisibles.
    const piege = "A\u0085B\u009fC\u202aD\u202eE\u2066F\u2069G\u200bH\u200fI\ufeffJ";
    const c = rendreCourriel({ id: "a-pause", agent: { prenom: piege }, montant: "199 CHF", date: "1er décembre", lien: "https://app.megga.ai" });
    expect(c.sujet).toBe("A B C D E F G H I J est en pause");
    expect(c.apercu).not.toMatch(/[\x80-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/);
  });
});
