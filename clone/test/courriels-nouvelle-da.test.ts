// La mise en page des 40 e-mails (lots 1 et 2, Julien, 20.12.2026), d'après les maquettes validées : carte de 600 px, logo
// dans la carte, vrai pied sur le fond. Les textes restent ceux de Julien (courriels-textes.json) ; ceux qui manquent
// (TEXTES_A_FOURNIR) ne se rendent pas tant qu'ils sont vides.
import { describe, expect, it } from "vitest";
import { ADRESSE_IMAGES, ADRESSE_SITE, TEXTES_A_FOURNIR, type DonneesCourriel, francais, lier, rendreCourriel } from "../commun/courriels";
import { EXEMPLES } from "./courriels-exemples";
import TEXTES from "./courriels-textes.json";

interface Entree {
  id: string;
  sujet: string;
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
  agent?: [string, string];
  bulle?: string;
  demande?: [string, [string, string][]];
}
const TOUS = TEXTES as Entree[];
const IDS = TOUS.map((t) => t.id as DonneesCourriel["id"]);
const LOT1 = ["c-inscription", "n-bienvenue", "a-reste"] as const;
const THEMES = ["clair", "sombre", "systeme"] as const;
const LIEN = "https://app.megga.ai/clone/credits";
const DONNEES = Object.fromEntries(EXEMPLES.map((e) => [e.id, e])) as Record<DonneesCourriel["id"], DonneesCourriel>;
const texte = (id: string) => TOUS.find((t) => t.id === id)!;
/** Les e-mails dont le bouton écrit déjà au support : pas de lien « Aide » au pied. */
const SANS_AIDE = new Set(["s-mdp", "s-adresse", "n-suppression", "n-suppression-clone"]);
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
  sinonOubli: "Sinon oubli d'essai.",
  sinonEquipe: "Sinon équipe d'essai.",
  raisonEnvoi: {
    code: "Envoyé à {adresse} pour un code.",
    securite: "Envoyé à {adresse} pour la sécurité.",
    agent: "Envoyé à {adresse} pour un agent.",
    abonnement: "Envoyé à {adresse} pour l'abonnement.",
    parrainage: "Envoyé à {adresse} pour le parrainage.",
    alerte: "Envoyé à {adresse} pour une alerte.",
    compte: "Envoyé à {adresse} pour le compte.",
  },
  libelleCredits: "Crédits d'essai",
  libelleFin: "Fin d'essai",
};

describe("TEXTES_A_FOURNIR", () => {
  it("les textes de Julien sont vides : rien ne part en production tant qu'il ne les a pas écrits", () => {
    expect(TEXTES_A_FOURNIR).toEqual({
      validiteCode: "",
      sinonCode: "",
      sinonOubli: "",
      sinonEquipe: "",
      raisonEnvoi: { code: "", securite: "", agent: "", abonnement: "", parrainage: "", alerte: "", compte: "" },
      libelleCredits: "",
      libelleFin: "",
    });
  });
  it("les 40 e-mails, un exemple chacun", () => {
    expect(IDS).toHaveLength(40);
    expect(EXEMPLES.map((e) => e.id).sort()).toEqual([...IDS].sort());
  });
});

for (const id of IDS)
  for (const theme of THEMES)
    describe(`${id}, ${theme}`, () => {
      const r = rendreCourriel(DONNEES[id], { theme, date: new Date("2026-12-20T10:00:00Z") });
      const t = texte(id);
      const lu = nu(r.html);

      it("objet, titre, phrases, récapitulatif de Julien, au mot près et dans l'ordre ; aucun « [à fournir] » ni texte inventé", () => {
        expect(r.sujet).toBe(francais(t.sujet));
        const etat = id === "i-regle" ? t.titre.split(" : ") : null;
        const ordre = [
          ...(etat ?? [t.titre]),
          [t.intro, ...(t.corps ?? [])].filter(Boolean).join(" "),
          ...(t.code ? [t.code] : []),
          ...(t.note ? [t.note] : []),
          ...(t.demande ? [t.demande[0], ...t.demande[1].flat()] : []),
          ...(t.details ?? []).flat(),
          ...(t.parrain_code ?? []),
          ...(t.bulle ? [t.bulle] : []),
        ].filter((x) => x);
        let avant = -1;
        for (const x of ordre) {
          const ici = lu.indexOf(nu(francais(x)), avant + 1);
          expect(ici, x).toBeGreaterThan(avant);
          avant = ici;
        }
        for (const x of [r.html, r.texte]) {
          expect(x).not.toContain("à fournir");
          expect(x.replace(/<style>[\s\S]*?<\/style>/g, ""), "variable non remplacée").not.toMatch(/\{[^}]*\}/);
        }
        expect(r.texte.startsWith(francais(t.titre))).toBe(true);
        for (const x of ordre.slice(etat ? 2 : 1)) expect(r.texte.replace(/\u00a0/g, " "), x).toContain(francais(x).replace(/\u00a0/g, " "));
      });

      it("le bouton, et le lien seulement là où la maquette le garde", () => {
        if (t.bouton) {
          expect(r.html).toContain(`>${lier(francais(t.bouton)).replace(/'/g, "&#39;").replace(/e-mail/g, '<span style="white-space:nowrap;">e-mail</span>')}</a>`);
          expect(r.html).toContain("<!--[if mso]><v:roundrect");
          expect(r.html).toMatch(/padding:9px 12px;[^"]*font-size:14px;[^"]*border-radius:10px;/);
          expect(r.html).toContain("background-color:#0866FF;");
          expect(r.texte).toContain(`${francais(t.bouton)}${francais(" :")} `);
        } else {
          expect(r.html).not.toContain("v:roundrect");
          expect(r.texte).not.toContain("app.megga.ai");
        }
        const liens = r.html.match(/<td class="m-act-l"/g) ?? [];
        expect(liens).toHaveLength(t.lien ? 1 : 0);
        if (t.lien) {
          expect(lu).toContain(t.lien);
          expect(r.texte).toContain(`${francais(t.lien)}${francais(" :")} https://`);
        }
        expect(r.html + r.texte).not.toContain("Continuer à l");
        expect(r.html + r.texte).not.toContain("Acheter des crédits</a></td></tr></table></td><td");
      });

      it("l'aperçu : le code des e-mails de code, l'agent de la bienvenue, rien ailleurs", () => {
        expect(r.apercu).toBe(t.apercu ? francais(t.apercu) : "");
        if (r.apercu) expect(r.html).toMatch(/<body[^>]*>\s*<div role="article"[^>]*>\s*<div style="display:none;[^"]*">/);
        else expect(r.html).not.toContain("display:none;max-height:0;max-width:0");
      });

      it("la structure d'un e-mail : lang, titre, tables, styles en ligne, 600 px", () => {
        expect(r.html).toContain('<html lang="fr" dir="ltr"');
        expect(r.html).toContain(`<title>${francais(t.sujet).replace(/'/g, "&#39;")}</title>`);
        expect(r.html).toContain("max-width:600px");
        expect(r.html).not.toMatch(/position\s*:/);
        expect(r.html).not.toMatch(/display\s*:\s*(flex|grid)/);
        const schema = theme === "clair" ? "light only" : theme === "sombre" ? "dark only" : "light dark";
        expect(r.html).toContain(`<meta name="color-scheme" content="${schema}">`);
        expect(r.html).toContain("@media (prefers-color-scheme:dark)");
        expect(r.html).toContain("[data-ogsb] ");
        expect(r.html).toContain("[data-ogsc] ");
        expect(r.html).not.toContain("mascotte");
      });

      it("aucune transparence pour colorer ; les couleurs sont des aplats", () => {
        expect(r.html).not.toMatch(/rgba?\(|hsla?\(|#[0-9a-fA-F]{8}\b|transparent/);
        const opacites = r.html.match(/opacity\s*:/g) ?? [];
        expect(opacites).toHaveLength(r.apercu ? 1 : 0);
      });

      it("le <style> : sous 16 384 caractères, accolades équilibrées ; le poids sous 102 Ko", () => {
        const blocs = style(r.html);
        expect(blocs.join("").length).toBeLessThan(16384);
        for (const b of blocs) expect((b.match(/\{/g) ?? []).length, b).toBe((b.match(/\}/g) ?? []).length);
        expect(Buffer.byteLength(r.html)).toBeLessThan(102 * 1024);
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

      it("le pied : logo, liens selon l'e-mail, adresse en deux lignes, copyright de l'année d'envoi", () => {
        const couleur = theme === "sombre" ? "#A0A3AA" : "#6C6B6B";
        const attendus: [string, string][] = id.startsWith("i-")
          ? []
          : SANS_AIDE.has(id) ? [] : [["Aide", "mailto:support@megga.ai"]];
        // Jamais de lien vers l'adresse provisoire du site au pied (Julien, 20.12.2026) : Aide seul jusqu'au retour de megga.ai.
        for (const page of ["confidentialite", "conditions"]) {
          expect(r.html).not.toContain(`${ADRESSE_SITE}/${page}`);
          expect(r.texte).not.toContain(`${ADRESSE_SITE}/${page}`);
        }
        const pied = [...r.html.matchAll(/<a class="c-t2" href="([^"]*)" style="color:#[0-9A-F]{6};text-decoration:underline;">([^<]*)<\/a>/g)].map((m) => [m[2], m[1]]);
        expect(pied).toEqual(attendus);
        for (const [nom, url] of attendus) {
          expect(r.html).toContain(`<a class="c-t2" href="${url}" style="color:${couleur};text-decoration:underline;">${nom}</a>`);
          expect(r.texte).toContain(`${nom}${francais(" :")} ${url.replace(/^mailto:/, "")}`);
        }
        if (SANS_AIDE.has(id) || id.startsWith("i-")) expect(r.texte).not.toContain(`Aide${francais(" :")}`);
        expect(r.html).toContain("584\u00a0Castro\u00a0St, Ste\u00a04108<br>San\u00a0Francisco, CA\u00a094114");
        expect(lu).toContain("© 2026 MEGGA Inc. Tous droits réservés.");
        expect((lu.match(/MEGGA Inc\./g) ?? []).length).toBe(1);
        expect(r.texte).toContain("584 Castro St, Ste 4108\nSan Francisco, CA 94114\n© 2026 MEGGA Inc. Tous droits réservés.");
        expect(r.texte).not.toContain("\n\n\n");
      });

      it("sans la raison de l'envoi, ni la ligne ni l'adresse du destinataire, même donnée", () => {
        const avec = rendreCourriel(DONNEES[id], { theme, destinataire: "julie.martin@exemple.ch" });
        expect(avec.html).not.toContain("julie.martin");
        expect(avec.texte).not.toContain("julie.martin");
      });
    });

describe("les familles de composants", () => {
  const h = (id: DonneesCourriel["id"], o = {}) => rendreCourriel(DONNEES[id], o).html;
  it("le code : un bloc champ, rayon 10, 32 px en 500, la note de c-adresse et c-preuve sous un filet", () => {
    for (const id of ["c-inscription", "c-oubli", "c-adresse", "c-nouvelle", "c-preuve", "c-equipe"] as const) {
      expect(h(id), id).toMatch(/border-radius:10px;[^"]*"><tr><td align="center" class="m-code c-encre"[^>]*font-size:32px;/);
      expect(h(id).includes('class="c-sep"'), id).toBe(id === "c-adresse" || id === "c-preuve");
    }
    expect(h("c-preuve")).toContain("Si\u00a0ce\u00a0n&#39;est\u00a0pas\u00a0vous,<br>ne\u00a0le");
  });
  it("le récapitulatif en lignes : libellé à 38 %, filet de la couleur de la carte entre deux lignes, jamais au-dessus de la première", () => {
    const usage = h("a-usage");
    expect((usage.match(/class="m-l c-t2" width="38%"/g) ?? []).length).toBe(texte("a-usage").details!.length);
    expect((usage.match(/class="c-bc" style="width:100%;border-top:1px solid #FFFFFF;"/g) ?? []).length).toBe(texte("a-usage").details!.length - 1);
    expect(h("a-usage", { theme: "sombre" })).toContain("border-top:1px solid #1E2023;");
    expect(usage).toContain(".m-l,.m-v{display:block!important;width:auto!important;}");
  });
  it("la demande : son titre ouvre le bloc, chaque ligne sous un filet", () => {
    const v = h("valider");
    expect(nu(v.match(/padding:16px 0 14px;[^>]*>([^<]*)<\/td>/)![1])).toBe("Envoyer une facture");
    expect((v.match(/class="c-bc"/g) ?? []).length).toBe(3);
  });
  it("la jauge des parrainages : récompenses sur plafond, pleine au plafond", () => {
    const part = (id: DonneesCourriel["id"]) => h(id).match(/width="(\d+)%" cellpadding="0" cellspacing="0" border="0" style="width:\d+%;"><tr><td class="c-bouton" height="8"/)?.[1];
    expect(part("p-parrain")).toBe("30");
    expect(part("e-parrain")).toBe("60");
    expect(part("p-plafond")).toBe("100");
    expect(part("e-plafond")).toBe("100");
  });
  it("le code de parrainage : libellé au-dessus, code d'un seul tenant en 24 px", () => {
    expect(h("e-filleul")).toMatch(/class="c-encre m-cp" style="padding-top:4px;[^"]*font-size:24px;[^"]*">MEGGA-4F2K<\/div>/);
  });
  it("la bulle à la couleur de l'agent, coin bas gauche resserré", () => {
    expect(h("reponse")).toContain('bgcolor="#2F6FDE" style="background-color:#2F6FDE;border-radius:18px 18px 18px 6px;');
  });
  it("la pastille d'état pleine : couleur du thème, texte blanc 12 px", () => {
    expect(h("i-regle")).toMatch(/class="c-etat" bgcolor="#C23A3A" style="background-color:#C23A3A;border-radius:8px;padding:3px 8px;[^"]*font-size:12px;[^"]*color:#FFFFFF;/);
    expect(h("i-regle", { theme: "sombre" })).toContain('class="c-etat" bgcolor="#C9403F"');
    expect(h("i-regle", { theme: "systeme" })).toContain(".c-etat{background-color:#C9403F!important;}");
  });
  it("un lien à côté du bouton : le bouton d'abord dans le code, le lien à gauche ; sous 360 px, le lien passe dessous", () => {
    const f = h("p-filleul");
    expect(f).toContain('<table role="presentation" dir="rtl"');
    expect(f.indexOf('class="m-act-b"')).toBeLessThan(f.indexOf('class="m-act-l"'));
    expect(f).toContain(".m-act-b,.m-act-l{display:block!important;width:100%!important;}");
  });
});

describe("a-effacement (Julien, 20.12.2026)", () => {
  it("le titre « dans 1 mois », la raison et la date limite, dans le HTML et le texte", () => {
    const r = rendreCourriel(DONNEES["a-effacement"]);
    expect(r.html).toMatch(/>Votre[ \u00a0]compte[ \u00a0]sera[ \u00a0]effacé<br>dans\u00a01\u00a0mois<\/span><\/h1>/);
    expect(nu(r.html)).toContain("Vous ne vous êtes pas connecté depuis 11 mois. Connectez-vous avant le 15 novembre 2027 pour garder votre compte.");
    expect(r.html).toMatch(/depuis[ \u00a0]11\u00a0mois\.<br>Connectez-vous/);
    expect(r.texte).toContain(francais("Vous ne vous êtes pas connecté depuis 11 mois. Connectez-vous avant le 15 novembre 2027 pour garder votre compte."));
    expect(r.texte.split("\n")[0]).toBe(francais("Votre compte sera effacé dans 1 mois"));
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
    const h = (id: (typeof LOT1)[number]) => rendreCourriel(DONNEES[id]).html;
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
      const brute = rendreCourriel(DONNEES[id], { textes: { ...ECRITS, raisonEnvoi: Object.fromEntries(Object.keys(ECRITS.raisonEnvoi).map((f) => [f, "Une raison seule."])) as typeof ECRITS.raisonEnvoi }, destinataire: "julie.martin@exemple.ch" });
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
      if (sombre.includes('class="c-champ"')) expect(sombre).toContain("background-color:#27292D;");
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
