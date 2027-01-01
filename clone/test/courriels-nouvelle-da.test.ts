// La mise en page des 40 e-mails (Julien, 26.12.2026), d'après les maquettes validées : un bandeau de 600 px (logo, titre,
// image du sujet), une carte courte, le pied sur le fond. La version texte garde les phrases de Julien en entier
// (courriels-textes.json) ; ce que l'e-mail affiche, au mot près, est dans courriels-affiches.json. Les textes qui manquent
// (TEXTES_A_FOURNIR) ne se rendent pas tant qu'ils sont vides.
import { describe, expect, it } from "vitest";
import { ADRESSE_IMAGES, MASCOTTES, TEXTES_A_FOURNIR, type DonneesCourriel, francais, lier, rendreCourriel } from "../commun/courriels";
import AFFICHES from "./courriels-affiches.json";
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
  return sortie.replace(/&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
};
/** Ce qu'on lit entre le haut de l'e-mail et son pied, sans le texte caché de la boîte de réception. */
const corps = (h: string) => nu(h.slice(h.indexOf('<table role="presentation" class="c-fond"'), h.indexOf('<tr><td class="m-px" style="padding:32px')).replace(/<\/(div|td|h1|p)>/g, " "));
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
};

describe("TEXTES_A_FOURNIR", () => {
  it("la validité du code est celle de console/src/lib/clone-code.ts ; les autres sont vides tant que Julien ne les a pas écrits", () => {
    expect(TEXTES_A_FOURNIR).toEqual({
      validiteCode: "Valable 10 minutes.",
      sinonCode: "",
      sinonOubli: "",
      sinonEquipe: "",
      raisonEnvoi: { code: "", securite: "", agent: "", abonnement: "", parrainage: "", alerte: "", compte: "" },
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

      it("l'e-mail affiche les textes de courriels-affiches.json, rien d'autre ; la version texte garde ceux de Julien en entier", () => {
        expect(r.sujet).toBe(francais(t.sujet));
        expect(corps(r.html)).toBe((AFFICHES as Record<string, string>)[id]);
        for (const x of [r.html, r.texte]) {
          expect(x).not.toContain("à fournir");
          expect(x.replace(/<style>[\s\S]*?<\/style>/g, ""), "variable non remplacée").not.toMatch(/\{[^}]*\}/);
        }
        expect(r.texte.startsWith(francais(t.titre))).toBe(true);
        const attendus = [
          [t.intro, ...(t.corps ?? [])].filter(Boolean).join(" "),
          t.code,
          t.note,
          ...(t.demande ? [t.demande[0], ...t.demande[1].flat()] : []),
          ...(t.details ?? []).flat(),
          ...(t.parrain_code ?? []),
          t.bulle,
        ];
        for (const x of attendus) if (x) expect(r.texte.replace(/\u00a0/g, " "), x).toContain(francais(x).replace(/\u00a0/g, " "));
      });

      it("le bouton, et le lien seulement là où la maquette le garde", () => {
        if (t.bouton) {
          expect(r.html).toContain(`>${lier(francais(t.bouton)).replace(/'/g, "&#39;").replace(/e-mail/g, '<span style="white-space:nowrap;">e-mail</span>')}</a>`);
          expect(r.html).toContain("<!--[if mso]><v:roundrect");
          expect(r.html).toMatch(/padding:14px 24px;[^"]*font-size:16px;[^"]*border-radius:10px;/);
          expect(r.html).toContain("background-color:#0866FF;");
          expect(r.texte).toContain(`${francais(t.bouton)}${francais(" :")} `);
        } else {
          expect(r.html).not.toContain("v:roundrect");
          expect(r.texte).not.toContain("app.megga.ai");
        }
        expect(r.html.includes('dir="rtl"')).toBe(!!t.lien);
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
        // L'app Gmail lit « light only » dans la balise et n'assombrit alors rien ; le vrai schéma est dans la feuille de style.
        expect(r.html).toContain('<meta name="color-scheme" content="light only">');
        expect(r.html).toContain(`<meta name="supported-color-schemes" content="${schema}">`);
        expect(r.html).toContain(`:root{color-scheme:${schema};`);
        expect(r.html).toContain("@media (prefers-color-scheme:dark)");
        expect(r.html).toContain("[data-ogsb] ");
        expect(r.html).toContain("[data-ogsc] ");
        expect(r.html).not.toMatch(/margin[^:;"]*:[^;"]*-\d/);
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
        // Les tailles de l'ordinateur ont leur bloc : Gmail jette en entier celui où il trouve un sélecteur d'attribut.
        expect(blocs.find((b) => b.includes("@media only screen and (min-width:481px)"))).not.toContain("[");
      });

      it("les images : PNG hébergés en HTTPS, jamais un data URI ; le logo d'abord, tel quel dans les deux thèmes", () => {
        const images = r.html.match(/<img [^>]*>/g) ?? [];
        for (const i of images) expect(i).toMatch(new RegExp(`src="${ADRESSE_IMAGES}/(logo-bandeau|bandeau-[a-z-]+|ticket-(clair|sombre))\\.png" width="\\d+" height="\\d+" alt="(MEGGA)?"`));
        expect(images[0]).toContain('/logo-bandeau.png" width="112" height="24" alt="MEGGA"');
        const ticket = id === "n-achat" || id === "n-remboursement";
        expect(images.filter((i) => i.includes("/ticket-"))).toHaveLength(ticket ? (theme === "systeme" ? 2 : 1) : 0);
        expect(images.filter((i) => i.includes("/bandeau-")).length).toBeLessThanOrEqual(1);
        expect(r.html).not.toContain("data:image");
      });

      it("le pied : liens selon l'e-mail, adresse en deux lignes, copyright de l'année d'envoi", () => {
        const couleur = theme === "sombre" ? "#A0A3AA" : "#6C6B6B";
        const attendus: [string, string][] = id.startsWith("i-")
          ? []
          : [
              ...(SANS_AIDE.has(id) ? [] : [["Aide", "mailto:support@megga.ai"] as [string, string]]),
              ["Confidentialité", "https://megga.ai/confidentialite/"],
              ["Conditions", "https://megga.ai/conditions/"],
            ];
        // Jamais l'adresse provisoire du site (Julien, 20.12.2026), et rien de légal au pied d'une alerte interne.
        for (const t of [r.html, r.texte]) expect(t).not.toContain("workers.dev");
        if (id.startsWith("i-")) expect(r.texte).not.toContain("/confidentialite/");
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

describe("le bandeau", () => {
  const h = (id: DonneesCourriel["id"], plus = {}, o = {}) => rendreCourriel({ ...DONNEES[id], ...plus } as DonneesCourriel, o).html;
  const image = (html: string) => html.match(/\/bandeau-([a-z-]+)\.png/)?.[1];
  const FONDS = { "#EBCFE4": "#F8D1C9,#DDCCFF", "#95E4E5": "#8DC8FF,#9DFFCA", "#CBCBFF": "#CCEDFF,#C9A9FF" };

  it("un dégradé, et sa couleur unie pour les messageries qui n'en ont pas", () => {
    for (const id of IDS) {
      const m = h(id).match(/<td class="c-bandeau" bgcolor="(#[0-9A-F]{6})" style="background:(#[0-9A-F]{6}) linear-gradient\(90deg,([^)]*)\);/)!;
      expect(m[1], id).toBe(m[2]);
      expect(FONDS[m[1] as keyof typeof FONDS], id).toBe(m[3]);
      // Outlook.com assombrit les fonds : le bandeau garde le sien, et son encre.
      expect(h(id)).toContain(`[data-ogsb] .c-bandeau{background-color:${m[1]}!important;}`);
      expect(h(id)).toContain("[data-ogsc] .c-sur{color:#010714!important;}");
    }
  });
  it("un seul h1 ; une ligne géante au plus", () => {
    for (const id of IDS) {
      expect(h(id).match(/<h1 /g), id).toHaveLength(1);
      if (h(id).includes("88px")) expect(h(id).match(/class="c-sur t-g"/g), id).toHaveLength(1);
    }
  });
  it("la mascotte de l'agent à la bienvenue, en pause et en veille ; aucune image avec une image importée ou un nom inconnu", () => {
    for (const mascotte of MASCOTTES) {
      const agent = { prenom: "Ada", mascotte };
      expect(image(h("n-bienvenue", { agent }))).toBe(`bienvenue-${mascotte.toLowerCase()}`);
      expect(image(h("a-pause", { agent }))).toBe(`pause-${mascotte.toLowerCase()}`);
      expect(image(h("a-veille", { agent }))).toBe(`pause-${mascotte.toLowerCase()}`);
    }
    for (const agent of [{ prenom: "Nilo" }, { prenom: "Nilo", mascotte: "../logo" }]) for (const id of ["n-bienvenue", "a-pause", "a-veille"] as const) expect(image(h(id, { agent })), id).toBeUndefined();
  });
  it("aucune mascotte sur un code, la sécurité, un refus, un reçu, un plafond, un renouvellement ni un effacement", () => {
    const sobres = IDS.filter((id) => /^[csi]-/.test(id) || ["a-refus", "a-usage", "a-plafond", "a-renouvellement", "a-effacement", "p-plafond", "e-plafond", "n-achat", "n-remboursement", "n-suppression", "n-suppression-clone"].includes(id));
    for (const id of sobres) expect([undefined, "ordinateur", "ordinateur-eteint", "telephone", "telephone-eteint", "cadenas", "enveloppe", "carte"], id).toContain(image(h(id)));
  });
  it("l'appareil dessiné est celui de l'e-mail : un téléphone, sinon un ordinateur ; éteint quand il est déconnecté", () => {
    expect(image(h("s-connexion"))).toBe("ordinateur");
    for (const appareil of ["Safari sur iPhone", "Chrome sur Android", "Safari sur iPad"]) expect(image(h("s-connexion", { appareil }))).toBe("telephone");
    expect(image(h("s-pasmoi"))).toBe("ordinateur-eteint");
    expect(image(h("s-pasmoi", { appareil: "Chrome sur Android" }))).toBe("telephone-eteint");
  });
  it("une ligne géante trop longue descend d'une taille, puis se coupe plutôt que de déborder", () => {
    const taille = (html: string) => html.match(/min-width:481px\)\{[\s\S]*?\.t-g\{font-size:(\d+)px!important;line-height:\d+px!important;white-space:(\w+)/)!.slice(1);
    expect(taille(h("a-refus"))).toEqual(["88", "nowrap"]);
    expect(taille(h("a-refus", { montant: "12 345,50 CHF" }))).toEqual(["72", "nowrap"]);
    expect(taille(h("a-pause", { agent: { prenom: "W".repeat(60) } }))).toEqual(["32", "normal"]);
  });
  it("a-effacement : la date sur une feuille de calendrier ; écrite en grand si elle a une autre forme", () => {
    expect(nu(h("a-effacement"))).toContain("Votre compte sera effacé le 15 novembre 2027");
    expect(nu(h("a-effacement", { date: "1er mars 2027" }))).toContain("Votre compte sera effacé le 1er mars 2027");
    const autre = h("a-effacement", { date: "15.11.2027" });
    expect(autre).not.toContain("c-blanc\"");
    expect(nu(autre)).toContain("Votre compte sera effacé le 15.11.2027");
  });
  it("la pastille d'état d'une alerte, pleine, avec sa couleur dans les deux thèmes", () => {
    for (const theme of ["clair", "sombre"] as const) expect(h("i-regle", {}, { theme })).toMatch(/class="c-etat" bgcolor="#C23A3A" style="background-color:#C23A3A;border-radius:8px;[^"]*color:#FFFFFF;/);
  });
});

describe("la carte", () => {
  const h = (id: DonneesCourriel["id"], plus = {}, o = {}) => rendreCourriel({ ...DONNEES[id], ...plus } as DonneesCourriel, o).html;
  it("le code : un bloc champ, d'un seul tenant, lu chiffre par chiffre", () => {
    for (const id of ["c-inscription", "c-oubli", "c-adresse", "c-nouvelle", "c-preuve", "c-equipe"] as const) expect(h(id), id).toMatch(/<td class="c-champ c-encre t-c"[^>]*font-size:40px;[^>]*><span role="text" aria-label="\d( \d){5}">\d{6}<\/span>/);
  });
  it("le code long, à douze chiffres : plus petit et sans la taille de l'ordinateur, pour tenir sur un téléphone", () => {
    for (const id of ["c-inscription", "c-oubli", "c-adresse", "c-nouvelle", "c-preuve", "c-equipe"] as const) {
      const html = h(id, { code: "731058264917" });
      expect(html, id).toMatch(/<td class="c-champ c-encre"[^>]*font-size:24px;line-height:32px;[^>]*white-space:nowrap;"><span role="text" aria-label="\d( \d){11}">731058264917<\/span>/);
      expect(html, id).not.toMatch(/<td class="[^"]*\bt-c\b/);
    }
  });
  it("les parrainages : une case chacun jusqu'à douze, une barre au-delà", () => {
    const cases = (html: string) => [(html.match(/class="c-plein" height="32"/g) ?? []).length, (html.match(/class="c-piste" height="32"/g) ?? []).length];
    expect(cases(h("p-parrain"))).toEqual([3, 7]);
    expect(cases(h("e-parrain"))).toEqual([6, 4]);
    expect(cases(h("p-plafond"))).toEqual([10, 0]);
    expect(cases(h("e-plafond"))).toEqual([10, 0]);
    expect(cases(h("e-parrain", { recompenses: 250, plafond: 1000 }))).toEqual([0, 0]);
    expect(h("e-parrain", { recompenses: 250, plafond: 1000 })).toContain('width="25%"');
  });
  it("le plafond remplit la barre, les crédits épuisés la vident", () => {
    expect(h("a-plafond")).toContain('width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;"><tr><td class="c-plein"');
    expect(h("a-epuises")).not.toContain('class="c-plein"');
  });
  it("la bulle à la couleur de l'agent, coin bas gauche resserré", () => {
    expect(h("reponse")).toContain('bgcolor="#2F6FDE" style="background-color:#2F6FDE;border-radius:18px 18px 18px 6px;');
  });
  it("un lien à côté du bouton : le bouton d'abord dans le code", () => {
    for (const [id, bouton, lien] of [["p-filleul", ">Ouvrir MEGGA</a>", "Parrainer"], ["n-achat", ">Voir mes", "Voir le\u00a0reçu"]] as const) {
      expect(h(id)).toContain(`>${lien}`);
      expect(h(id)).toContain(bouton);
      expect(h(id).indexOf(bouton)).toBeLessThan(h(id).indexOf(`>${lien}`));
    }
  });
  it("a-effacement : la version texte dit la date, le délai et l'absence", () => {
    const r = rendreCourriel(DONNEES["a-effacement"]);
    expect(r.texte).toContain(francais("Votre dernière connexion date de plus de 11 mois. Connectez-vous avant le 15 novembre 2027 pour garder votre compte."));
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
  it("un saut dur, ou un saut du téléphone seul, retiré sur ordinateur et dans Outlook", () => {
    const h = (id: DonneesCourriel["id"]) => rendreCourriel(DONNEES[id]).html;
    expect(h("c-inscription")).toContain("vient d&#39;être\u00a0saisie<br>sur\u00a0la\u00a0page");
    expect(h("n-offerts")).toContain('d&#39;ajouter <!--[if !mso]><!--><br class="m-br"><!--<![endif]-->ces');
    expect(h("n-offerts")).toContain(".m-br{display:none!important;}");
  });
  it("les nombres au singulier", () => {
    const un = (id: DonneesCourriel["id"], plus: object) => corps(rendreCourriel({ ...DONNEES[id], ...plus } as DonneesCourriel).html);
    expect(un("a-reste", { reste: 1 })).toContain("Il vous reste 1 crédit ");
    const sujet = (id: DonneesCourriel["id"], plus: object) => rendreCourriel({ ...DONNEES[id], ...plus } as DonneesCourriel).sujet.replace(/\u00a0/g, " ");
    expect(sujet("a-reste", { reste: 1 })).toBe("Il vous reste 1 crédit");
    expect(sujet("p-filleul", { credits: 1 })).toBe("1 crédit offert pour votre premier abonnement");
    expect(sujet("n-offerts", { credits: 1 })).toBe("1 crédit offert par MEGGA");
    expect(sujet("n-achat", { credits: 1 })).toBe("Votre crédit est ajouté");
    expect(sujet("e-filleul", { conversations: 1 })).toBe("1 conversation offerte pour votre premier abonnement");
    expect(un("n-offerts", { credits: 1 })).toContain("1 crédit offert ");
    expect(un("n-achat", { credits: 1 })).toContain("1 crédit ajouté ");
    expect(un("p-parrain", { credits: 1 })).toContain("1 crédit pour vous");
    expect(un("e-filleul", { conversations: 1 })).toContain("1 conversation offerte ");
    expect(un("a-essai", { jours: 1 })).toContain("dans 1 jour ");
  });
});

describe("les corrections de Julien du 26.12.2026", () => {
  it("a-veille : un compte jamais abonné ne lit pas que son abonnement est terminé", () => {
    const d = DONNEES["a-veille"] as Extract<DonneesCourriel, { id: "a-veille" }>;
    const jamais = rendreCourriel({ ...d, jamais: true });
    for (const x of [nu(jamais.html), jamais.texte.replace(/\u00a0/g, " ")]) {
      expect(x).toContain("Vous ne vous êtes pas connecté depuis 30 jours.");
      expect(x).toContain("Nilo garde tout jusqu'au 15 novembre 2027.");
      expect(x).not.toContain("abonnement est terminé");
    }
    expect(nu(rendreCourriel({ ...d, jamais: false }).html)).toContain("Votre abonnement est terminé et vous ne vous êtes pas connecté depuis 30 jours.");
  });
  it("e-inscrit : « grâce à vous » ne se coupe pas", () => {
    expect(rendreCourriel(DONNEES["e-inscrit"]).html).toMatch(/<br><span [^>]*>MEGGA grâce[ \u00a0]à\u00a0vous<\/span><\/h1>/);
  });
  const de = (id: DonneesCourriel["id"], plus: object = {}) => {
    const r = rendreCourriel({ ...DONNEES[id], ...plus } as DonneesCourriel);
    return { html: r.html, lu: nu(r.html), texte: r.texte.replace(/\u00a0/g, " ").replace(/\s+/g, " ") };
  };
  it("les six codes disent leur durée, une fois", () => {
    for (const id of IDS.filter((i) => i.startsWith("c-"))) for (const x of [de(id).lu, de(id).texte]) expect(x.split("Valable 10 minutes."), id).toHaveLength(2);
  });
  it("s-modif : ce qui est proposé suit le geste", () => {
    const cas = [
      ["Mot de passe changé", {}, "Si ce n'est pas vous, changez votre mot de passe.", "Changer le mot de passe", "https://app.megga.ai/clone/securite/activite"],
      ["Double authentification activée", {}, "Si ce n'est pas vous, choisissez « Ce n'était pas moi », puis contactez le support.", "Activité et appareils", "https://app.megga.ai/clone/securite/activite"],
      ["Clé d'accès ajoutée", {}, "Si ce n'est pas vous, choisissez « Ce n'était pas moi », puis contactez le support.", "Activité et appareils", "https://app.megga.ai/clone/securite/activite"],
      ["Cinq codes faux, session fermée", {}, "Si ce n'est pas vous, changez votre mot de passe.", "Changer le mot de passe", "https://app.megga.ai/clone/securite/activite"],
      ["Cinq codes faux, session fermée", { sansMotDePasse: true }, "Si ce n'est pas vous, contactez le support.", "Contacter le support", "mailto:support@megga.ai"],
      ["Clé d'accès supprimée", {}, "Ce n'était pas moi", "Activité et appareils", "https://app.megga.ai/clone/securite/activite"],
    ] as const;
    for (const [geste, plus, phrase, bouton, lien] of cas) {
      const m = de("s-modif", { geste, ...plus });
      for (const x of [m.lu, m.texte]) expect(x, geste).toContain(phrase);
      expect(m.html, geste).toContain(`href="${lien}`);
      expect(m.lu, geste).toContain(bouton);
      // Le bouton écrit déjà au support : pas de lien « Aide » au pied.
      expect(m.lu.includes("Aide"), geste).toBe(bouton !== "Contacter le support");
    }
  });
  it("s-modif : l'appareil d'une déconnexion est celui du geste", () => {
    for (const geste of ["Appareil déconnecté", "Autres appareils déconnectés"] as const) {
      const m = de("s-modif", { geste, appareil: "Safari sur Mac" });
      expect(m.lu).toContain("Depuis Safari sur Mac");
      expect(m.texte).toContain("Depuis : Safari sur Mac");
    }
    expect(de("s-modif").lu).not.toContain("Depuis");
  });
  it("un compte sans mot de passe : l'e-mail propose d'en créer un, jamais de le changer", () => {
    expect(de("s-pasmoi").lu).toContain("Changer le mot de passe");
    const m = de("s-pasmoi", { sansMotDePasse: true });
    for (const x of [m.lu, m.texte]) {
      expect(x).toContain("Créer un mot de passe");
      expect(x).not.toContain("Changer le mot de passe");
    }
    for (const id of ["c-adresse", "c-preuve"] as const) {
      expect(de(id).lu).toContain("ne le donnez à personne et changez votre mot de passe.");
      for (const x of [de(id, { sansMotDePasse: true }).lu, de(id, { sansMotDePasse: true }).texte]) {
        expect(x).toContain("Si ce n'est pas vous, ne le donnez à personne.");
        expect(x).not.toContain("changez votre mot de passe");
      }
    }
  });
  it("une inscription au plafond de l'année : ni crédits ni conversations promis", () => {
    for (const [id, quoi] of [["p-inscrit", "crédits"], ["e-inscrit", "conversations"]] as const) {
      const m = de(id, { plein: true });
      for (const x of [m.lu, m.texte]) {
        expect(x).toContain(`Vos parrainages rapportent de nouveau des ${quoi} dès le 1er janvier.`);
        expect(x).not.toContain("Vous recevrez");
      }
    }
  });
});

describe("la jauge de a-reste : reste / total, bornée de 0 à 100", () => {
  const part = (reste: number, total: number) => {
    const h = rendreCourriel({ id: "a-reste", reste, total, lien: LIEN }).html;
    return h.match(/<table role="presentation" width="(\d+)%" cellpadding="0" cellspacing="0" border="0" style="width:\d+%;border-collapse:separate;"><tr><td class="c-plein" height="16"/)?.[1] ?? null;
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
  it("une jauge vide garde sa hauteur de 16 px ; le nombre ne se lit qu'une fois, dans le titre, sans date", () => {
    const h = rendreCourriel({ id: "a-reste", reste: 0, total: 6000, lien: LIEN }).html;
    expect(h).toMatch(/<td class="c-piste" height="16"[^>]*>&nbsp;<\/td>/);
    const l = rendreCourriel(DONNEES["a-reste"]).html;
    expect(corps(l).split("1 200")).toHaveLength(2);
    expect(nu(l)).not.toContain("janvier");
  });
});

describe("les textes de Julien, une fois écrits", () => {
  it("la validité et le « si ce n'est pas vous » dans la carte du code, chacun seulement s'il est écrit", () => {
    const tout = rendreCourriel(DONNEES["c-inscription"], { textes: ECRITS });
    expect(corps(tout.html)).toMatch(/^Créer votre compte 482913 ?Validité d'essai\. ?Cette adresse .* MEGGA\. ?Sinon d'essai\.$/);
    expect(tout.texte).toContain("482913\n" + "Validité d'essai.\nSinon d'essai.");
    for (const [cle, mot] of [["sinonCode", "Sinon"], ["validiteCode", "Validité"]] as const) {
      const sans = rendreCourriel(DONNEES["c-inscription"], { textes: { ...ECRITS, [cle]: "" } });
      expect(sans.html).not.toContain(mot);
      expect(sans.texte).not.toContain(mot);
    }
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
    expect(r.html).toBe(rendreCourriel(DONNEES["c-inscription"], { textes: { ...TEXTES_A_FOURNIR, validiteCode: "" } }).html);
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
      const sans = (h: string) => h.replace(/#[0-9A-Fa-f]{6}/g, "#").replace(/(light|dark) only/g, "").replace(/ticket-(clair|sombre)/g, "ticket");
      expect(sans(sombre)).toBe(sans(clair));
    }
  });
  it("« systeme » : le clair, et le Graphite sous prefers-color-scheme ; le reçu clair seul par défaut", () => {
    const h = rendreCourriel(DONNEES["n-achat"], { theme: "systeme" }).html;
    expect(h).toContain("@media (prefers-color-scheme:dark){.c-fond{background-color:#121416!important;}");
    expect(h).toContain(".m-clair{display:none!important;}");
    expect(h).toContain('<!--[if !mso]><!--><img class="m-sombre"');
    expect(h).toContain("background-color:#F1F1F1;");
  });
});
