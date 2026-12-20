// La nouvelle mise en page des e-mails (lot 1, Julien, 20.12.2026) : c-inscription, n-bienvenue et a-reste, d'après les
// maquettes validées (carte de 600 px, logo dans la carte, vrai pied sur le fond). Les textes restent ceux de Julien
// (courriels-textes.json) ; les cinq qui manquent (TEXTES_A_FOURNIR) ne se rendent pas tant qu'ils sont vides.
import { describe, expect, it } from "vitest";
import { ADRESSE_IMAGES, ADRESSE_SITE, TEXTES_A_FOURNIR, type DonneesCourriel, francais, lier, rendreCourriel } from "../commun/courriels";
import { EXEMPLES } from "./courriels-exemples";
import TEXTES from "./courriels-textes.json";

const IDS = ["c-inscription", "n-bienvenue", "a-reste"] as const;
const THEMES = ["clair", "sombre", "systeme"] as const;
const LIEN = "https://app.megga.ai/clone/credits";
const DONNEES: Record<(typeof IDS)[number], DonneesCourriel> = {
  "c-inscription": { id: "c-inscription", code: "482913" },
  "n-bienvenue": EXEMPLES.find((e) => e.id === "n-bienvenue")!,
  "a-reste": { id: "a-reste", reste: 1200, total: 6000, fin: "1er janvier", lien: LIEN },
};
const texte = (id: string) => TEXTES.find((t) => t.id === id)!;
/** Le texte d'un rendu sans ses balises, espaces insécables comprises comme des espaces. */
const nu = (h: string) => {
  // Lecture caractère par caractère (pas de retrait de balises par expression régulière) : commentaires et balises sautés, `<br>` en espace.
  let sortie = "";
  let i = 0;
  while (i < h.length) {
    if (h.startsWith("<!--", i)) {
      const fin = h.indexOf("-->", i + 4);
      i = fin === -1 ? h.length : fin + 3;
    } else if (h[i] === "<") {
      const fin = h.indexOf(">", i + 1);
      if (/^<br/i.test(h.slice(i, i + 3))) sortie += " ";
      i = fin === -1 ? h.length : fin + 1;
    } else sortie += h[i++];
  }
  return sortie.replace(/&#39;/g, "'").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
};
const style = (h: string) => [...h.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((b) => b[1]);
/** Tous les textes que Julien n'a pas encore écrits, remplacés par des phrases d'essai. */
const ECRITS = {
  validiteCode: "Validité d'essai.",
  sinonCode: "Sinon d'essai.",
  raisonEnvoi: { "c-inscription": "Envoyé à {adresse} pour l'inscription.", "n-bienvenue": "Envoyé à {adresse} pour la bienvenue.", "a-reste": "Envoyé à {adresse} pour les crédits." },
  libelleCredits: "Crédits d'essai",
  libelleFin: "Fin d'essai",
};

describe("TEXTES_A_FOURNIR", () => {
  it("les cinq textes de Julien sont vides : rien ne part en production tant qu'il ne les a pas écrits", () => {
    expect(TEXTES_A_FOURNIR).toEqual({ validiteCode: "", sinonCode: "", raisonEnvoi: { "c-inscription": "", "n-bienvenue": "", "a-reste": "" }, libelleCredits: "", libelleFin: "" });
  });
});

for (const id of IDS)
  for (const theme of THEMES)
    describe(`${id}, ${theme}`, () => {
      const r = rendreCourriel(DONNEES[id], { theme, date: new Date("2026-12-20T10:00:00Z") });
      const t = texte(id);

      it("objet, titre et phrase de Julien, au mot près ; aucun « [à fournir] » ni texte inventé", () => {
        expect(r.sujet).toBe(francais(t.sujet));
        const lu = nu(r.html);
        expect(lu).toContain(t.titre);
        if ("intro" in t && t.intro) expect(lu).toContain(t.intro);
        for (const x of [r.html, r.texte]) {
          expect(x).not.toContain("[à fournir]");
          expect(x).not.toContain("à fournir");
          expect(x.replace(/<style>[\s\S]*?<\/style>/g, ""), "variable non remplacée").not.toMatch(/\{[^}]*\}/);
        }
        expect(r.texte.startsWith(francais(t.titre))).toBe(true);
      });

      it("le bouton, et jamais le lien d'usage ni « Parler à »", () => {
        if (id === "c-inscription") {
          expect(r.html).not.toContain("<a href=\"https://app");
          expect(r.texte).not.toContain("app.megga.ai");
        } else {
          expect(r.html).toContain(`>${lier(francais(t.bouton!))}</a>`);
          expect(r.texte).toContain(`${francais(t.bouton!)}${francais(" :")} https://app.megga.ai/`);
        }
        if (id === "n-bienvenue") expect(r.html + r.texte).not.toContain("Parler à");
        expect(r.html + r.texte).not.toContain("Continuer à l");
        expect(r.html + r.texte).not.toContain("usage");
      });

      it("l'aperçu : le code, l'agent et la fin d'essai, rien pour a-reste (le titre dit tout)", () => {
        const attendu = id === "c-inscription" ? "482913" : id === "n-bienvenue" ? francais("Votre agent Nilo, essai jusqu'au 15 décembre") : "";
        expect(r.apercu).toBe(attendu);
        if (attendu) expect(r.html).toMatch(/<body[^>]*>\s*<div role="article"[^>]*>\s*<div style="display:none;[^"]*">/);
        else expect(r.html).not.toContain("display:none;max-height:0");
      });

      it("la structure d'un e-mail : lang, titre, tables, styles en ligne, 600 px, bouton Outlook", () => {
        expect(r.html).toContain('<html lang="fr" dir="ltr"');
        expect(r.html).toContain(`<title>${francais(t.sujet).replace(/'/g, "&#39;")}</title>`);
        expect(r.html).toContain("max-width:600px");
        expect(r.html).not.toMatch(/position\s*:/);
        expect(r.html).not.toMatch(/display\s*:\s*(flex|grid)/);
        if (id !== "c-inscription") {
          expect(r.html).toContain("<!--[if mso]><v:roundrect");
          expect(r.html).toContain("height:36px;");
          expect(r.html).toMatch(/padding:9px 12px;[^"]*font-size:14px;[^"]*border-radius:10px;/);
        }
        const schema = theme === "clair" ? "light only" : theme === "sombre" ? "dark only" : "light dark";
        expect(r.html).toContain(`<meta name="color-scheme" content="${schema}">`);
        expect(r.html).toContain("@media (prefers-color-scheme:dark)");
        expect(r.html).toContain("[data-ogsb] ");
        expect(r.html).toContain("[data-ogsc] ");
      });

      it("aucune transparence pour colorer ; les couleurs sont des aplats", () => {
        expect(r.html).not.toMatch(/rgba?\(|hsla?\(|#[0-9a-fA-F]{8}\b/);
        // Le seul « opacity » est celui du texte caché de l'aperçu.
        const opacites = r.html.match(/opacity\s*:/g) ?? [];
        expect(opacites).toHaveLength(r.apercu ? 1 : 0);
      });

      it("le <style> : sous 16 384 caractères, accolades équilibrées ; le poids sous 102 Ko", () => {
        const blocs = style(r.html);
        expect(blocs.join("").length).toBeLessThan(16384);
        for (const b of blocs) expect((b.match(/\{/g) ?? []).length, b).toBe((b.match(/\}/g) ?? []).length);
        expect(Buffer.byteLength(r.html)).toBeLessThan(102 * 1024);
        // Le sélecteur d'attribut vit dans son bloc : un refus de Gmail n'emporte rien d'autre.
        expect(blocs.filter((b) => b.includes("[data-og"))).toHaveLength(1);
        expect(blocs.find((b) => b.includes("max-width:479px"))).not.toContain("[");
      });

      it("les logos : PNG hébergés en HTTPS, jamais un data URI", () => {
        const images = r.html.match(/<img [^>]*>/g) ?? [];
        expect(images.length).toBe(theme === "systeme" ? 4 : 2);
        for (const i of images) expect(i).toMatch(new RegExp(`src="${ADRESSE_IMAGES}/logo-(carte|pied)-(clair|sombre)\\.png"`));
        const attendu = theme === "sombre" ? "sombre" : "clair";
        expect(images[0]).toContain(`/logo-carte-${attendu}.png" width="117" height="28" alt="MEGGA"`);
        expect(r.html).not.toContain("data:image");
      });

      it("le pied : logo, Aide, Confidentialité, Conditions, adresse en deux lignes, copyright de l'année d'envoi", () => {
        const lu = nu(r.html);
        for (const [nom, url] of [["Aide", "mailto:support@megga.ai"], ["Confidentialité", `${ADRESSE_SITE}/confidentialite/`], ["Conditions", `${ADRESSE_SITE}/conditions/`]])
          expect(r.html).toContain(`<a class="c-t2" href="${url}" style="color:${theme === "sombre" ? "#A0A3AA" : "#6C6B6B"};text-decoration:underline;">${nom}</a>`);
        expect(r.html).toContain("584\u00a0Castro\u00a0St, Ste\u00a04108<br>San\u00a0Francisco, CA\u00a094114");
        expect(lu).toContain("© 2026 MEGGA Inc. Tous droits réservés.");
        // La raison sociale n'est dite qu'une fois, dans le copyright.
        expect((lu.match(/MEGGA Inc\./g) ?? []).length).toBe(1);
        expect(r.texte).toContain(`Aide${francais(" :")} support@megga.ai`);
        expect(r.texte).toContain(`Confidentialité${francais(" :")} ${ADRESSE_SITE}/confidentialite/`);
        expect(r.texte).toContain(`Conditions${francais(" :")} ${ADRESSE_SITE}/conditions/`);
        expect(r.texte).toContain("584 Castro St, Ste 4108\nSan Francisco, CA 94114\n© 2026 MEGGA Inc. Tous droits réservés.");
        expect(r.texte).not.toContain("MEGGA Inc., 584");
        expect(r.texte).not.toContain("\n\n\n");
      });

      it("sans la raison de l'envoi, ni la ligne ni l'adresse du destinataire, même donnée", () => {
        const avec = rendreCourriel(DONNEES[id], { theme, destinataire: "julie.martin@exemple.ch" });
        expect(avec.html).not.toContain("julie.martin");
        expect(avec.texte).not.toContain("julie.martin");
      });
    });

describe("l'année du copyright vient de la date d'envoi", () => {
  it("2027 pour un envoi de 2027 ; l'année de l'horloge sans date", () => {
    const d = DONNEES["c-inscription"];
    expect(nu(rendreCourriel(d, { date: new Date("2027-01-02T00:00:00Z") }).html)).toContain("© 2027 MEGGA Inc.");
    expect(rendreCourriel(d, { date: new Date("2027-01-02T00:00:00Z") }).texte).toContain("© 2027 MEGGA Inc.");
    expect(nu(rendreCourriel(d).html)).toContain(`© ${new Date().getUTCFullYear()} MEGGA Inc.`);
  });
});

describe("les coupures de ligne, écrites au sens", () => {
  it("c-inscription : saut dur après « saisie » ; n-bienvenue : saut seulement sur téléphone après « MEGGA » ; a-reste : après « crédits »", () => {
    const h = (id: (typeof IDS)[number]) => rendreCourriel(DONNEES[id]).html;
    expect(h("c-inscription")).toContain("vient d&#39;être\u00a0saisie<br>sur\u00a0la\u00a0page");
    expect(h("n-bienvenue")).toContain('Votre\u00a0compte\u00a0MEGGA <br class="m-br" style="display:none;">vient');
    expect(h("n-bienvenue")).toContain(".m-br{display:inline!important;}");
    expect(h("a-reste")).toContain("Il\u00a0reste 1\u00a0200\u00a0crédits<br>jusqu&#39;au\u00a01er\u00a0janvier");
    expect(rendreCourriel({ ...(DONNEES["a-reste"] as Extract<DonneesCourriel, { id: "a-reste" }>), reste: 1 }).html).toContain("1\u00a0crédit<br>jusqu");
    expect(rendreCourriel(DONNEES["a-reste"]).texte.split("\n")[0]).toBe(francais("Il reste 1 200 crédits jusqu'au 1er janvier"));
  });
});

describe("la jauge de a-reste : reste / total, bornée de 0 à 100", () => {
  const part = (reste: number, total: number) => {
    const h = rendreCourriel({ id: "a-reste", reste, total, fin: "1er janvier", lien: LIEN }).html;
    return h.match(/<table role="presentation" width="(\d+)%" cellpadding="0" cellspacing="0" border="0" style="width:\d+%;"><tr><td class="c-bouton" height="8"/)?.[1] ?? null;
  };
  it("20 % au seuil d'alerte, bornes comprises", () => {
    expect(part(1200, 6000)).toBe("20");
    expect(part(150, 600)).toBe("25");
    expect(part(7000, 6000)).toBe("100");
    expect(part(1, 100000)).toBe("1");
    expect(part(0, 6000)).toBeNull();
    expect(part(100, 0)).toBeNull();
    expect(part(-5, 100)).toBeNull();
  });
  it("une jauge vide garde sa hauteur de 8 px ; sans libellé, le chiffre et la date seuls", () => {
    const h = rendreCourriel({ id: "a-reste", reste: 0, total: 6000, fin: "1er janvier", lien: LIEN }).html;
    expect(h).toContain('<div style="height:8px;font-size:0;line-height:0;">&nbsp;</div>');
    expect(nu(h)).toContain("0");
    const l = rendreCourriel(DONNEES["a-reste"]).html;
    expect(l).toContain('font-size:48px;line-height:56px;');
    expect(l).toContain('border-radius:4px;');
    expect(l).not.toContain("padding-top:4px;font-family");
  });
});

describe("les textes de Julien, une fois écrits", () => {
  it("validité, filet et « si ce n'est pas vous » dans la carte du code ; le filet seulement avec le texte qui le suit", () => {
    const tout = rendreCourriel(DONNEES["c-inscription"], { textes: ECRITS });
    expect(nu(tout.html)).toContain("Validité d'essai.");
    expect(nu(tout.html)).toContain("Sinon d'essai.");
    expect(tout.html).toContain('class="c-sep" height="1"');
    expect(tout.texte).toContain("482913\n" + "Validité d'essai.\nSinon d'essai.");
    const sansSinon = rendreCourriel(DONNEES["c-inscription"], { textes: { ...ECRITS, sinonCode: "" } });
    expect(nu(sansSinon.html)).toContain("Validité d'essai.");
    expect(sansSinon.html).not.toContain('class="c-sep"');
    const sansValidite = rendreCourriel(DONNEES["c-inscription"], { textes: { ...ECRITS, validiteCode: "" } });
    expect(sansValidite.html).not.toContain("Validité");
    expect(sansValidite.html).toContain('class="c-sep"');
    expect(sansValidite.texte).not.toContain("Validité");
  });

  it("les deux libellés de la jauge, chacun seul ou ensemble", () => {
    const d = DONNEES["a-reste"];
    const tout = rendreCourriel(d, { textes: ECRITS });
    expect(nu(tout.html)).toContain("Crédits d'essai");
    expect(nu(tout.html)).toContain("Fin d'essai");
    expect(tout.texte).toContain(francais("Crédits d'essai : 1 200"));
    expect(tout.texte).toContain(francais("Fin d'essai : 1er janvier"));
    const credits = rendreCourriel(d, { textes: { ...ECRITS, libelleFin: "" } });
    expect(nu(credits.html)).toContain("Crédits d'essai");
    expect(nu(credits.html)).not.toContain("Fin d'essai");
    const fin = rendreCourriel(d, { textes: { ...ECRITS, libelleCredits: "" } });
    expect(nu(fin.html)).toContain("Fin d'essai");
    expect(nu(fin.html)).not.toContain("Crédits d'essai");
  });

  it("la raison de l'envoi : l'adresse du destinataire n'entre au pied que par elle, échappée", () => {
    for (const id of IDS) {
      const r = rendreCourriel(DONNEES[id], { textes: ECRITS, destinataire: "julie.martin@exemple.ch" });
      expect(nu(r.html)).toMatch(/Envoyé à julie\.martin@exemple\.ch pour/);
      expect(r.texte).toMatch(/Envoyé à julie\.martin@exemple\.ch pour/);
      // Sans destinataire, la raison qui l'appelle ne se rend pas.
      const sans = rendreCourriel(DONNEES[id], { textes: ECRITS });
      expect(nu(sans.html)).not.toContain("Envoyé");
      expect(sans.texte).not.toContain("Envoyé");
      // Une raison sans « {adresse} » se rend telle quelle, sans l'adresse.
      const brute = rendreCourriel(DONNEES[id], { textes: { ...ECRITS, raisonEnvoi: { ...ECRITS.raisonEnvoi, [id]: "Une raison seule." } }, destinataire: "julie.martin@exemple.ch" });
      expect(nu(brute.html)).toContain("Une raison seule.");
      expect(brute.html).not.toContain("julie.martin");
    }
    const piege = rendreCourriel(DONNEES["a-reste"], { textes: ECRITS, destinataire: '"><script>x</script>@exemple.ch' });
    expect(piege.html).not.toContain("<script>");
  });

  it("un texte blanc compte pour absent", () => {
    const r = rendreCourriel(DONNEES["c-inscription"], { textes: { ...ECRITS, validiteCode: "   ", sinonCode: "\n" } });
    expect(r.html).not.toContain('class="c-sep"');
  });
});

describe("le thème", () => {
  it("Graphite : les jetons sombres, la même mise en page ; clair par défaut", () => {
    for (const id of IDS) {
      const clair = rendreCourriel(DONNEES[id]).html;
      const sombre = rendreCourriel(DONNEES[id], { theme: "sombre" }).html;
      expect(clair).toBe(rendreCourriel(DONNEES[id], { theme: "clair" }).html);
      expect(sombre).toContain("background-color:#121416;");
      expect(sombre).toContain("background-color:#1E2023;");
      expect(sombre).toContain("background-color:#27292D;");
      expect(sombre).toContain("color:#ECEDEF;");
      expect(clair).toContain("background-color:#F1F1F1;");
      const sans = (h: string) => h.replace(/#[0-9A-Fa-f]{6}/g, "#").replace(/(light|dark) only/g, "").replace(/logo-(carte|pied)-(clair|sombre)/g, "logo");
      expect(sans(sombre)).toBe(sans(clair));
    }
  });
  it("« systeme » : le clair, et le Graphite sous prefers-color-scheme ; les logos clairs seuls par défaut", () => {
    const h = rendreCourriel(DONNEES["a-reste"], { theme: "systeme" }).html;
    expect(h).toContain("@media (prefers-color-scheme:dark){.c-fond{background-color:#121416!important;}");
    expect(h).toContain(".m-img-clair,.m-pimg-clair{display:none!important;}");
    expect(h).toContain('<!--[if !mso]><!--><img class="m-img-sombre"');
    expect(h).toContain("background-color:#F1F1F1;");
  });
});
