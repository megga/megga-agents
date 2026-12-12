// Le Markdown restreint d'un article (W11, choix de Julien du 12.12.2026) : le rédacteur écrit en Markdown, notre code le
// convertit en HTML pour le champ `content` d'un brouillon WordPress (commun/html-restreint.ts). Seuls passent des titres,
// des paragraphes, des listes, du gras, de l'italique et des liens que le titulaire a écrits tels quels ; tout autre signe est
// du texte, échappé. Un lien qu'il n'a pas écrit, même déguisé, fait refuser tout l'article. Le texte simple (l'objet et le
// message d'un document à signer) suit la même règle des liens, sans Markdown ni balise. Fonctions pures, sans réseau.

import { describe, expect, it } from "vitest";
import { ARTICLE_MAX, articleEnHtml, htmlDeLArticle, ligneSimple, porteUneBalise, texteSimple, TITRE_MAX, titreEnHtml } from "../commun/html-restreint";

/** Le HTML d'un article accepté ; un refus fait échouer l'essai. */
const html = (texte: string, titulaire?: unknown): string => {
  const r = articleEnHtml(texte, titulaire);
  if (!("html" in r)) throw new Error(`refusé (${r.refus}) : ${JSON.stringify(texte)}`);
  return r.html;
};
/** Le motif du refus, ou null si l'article passe. */
const motif = (texte: string, titulaire?: unknown) => {
  const r = articleEnHtml(texte, titulaire);
  return "refus" in r ? r.refus : null;
};
const motifTitre = (texte: string, titulaire?: unknown) => {
  const r = titreEnHtml(texte, titulaire);
  return "refus" in r ? r.refus : null;
};

/** La demande du titulaire des essais de liens : deux adresses écrites telles quelles. */
const DEMANDE = "Ajoute un lien vers https://exemple.ch/offre et vers notre page https://exemple.ch/contact.";
const OFFRE = "https://exemple.ch/offre";

/** Les seules balises que la conversion écrit : sans attribut, sauf `href` sur un lien et `start` sur une liste numérotée. */
const BALISE_PERMISE = /^<(?:\/?(?:h2|h3|p|ul|ol|li|strong|em|a)|ol start="\d+"|a href="[^"<>]*")>$/;
const ECHAPPES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", "#91": "[", "#93": "]" };
/** Nos échappements décodés une fois, comme un navigateur les lit. */
const decoder = (t: string) => t.replace(/&(amp|lt|gt|quot|#39|#91|#93);/g, (_, e: string) => ECHAPPES[e]);
/** Le texte affiché d'un HTML : sans balises (une fin de ligne à leur place), nos échappements décodés. */
const affiche = (h: string) => decoder(h.replace(/<[^>]*>/g, "\n"));

/**
 * Ce que tout HTML rendu respecte : des balises permises seulement, bien imbriquées ; aucun « < », « > », guillemet ou
 * crochet hors d'elles ; aucun « & » hors de nos échappements ; chaque lien vers une adresse permise.
 */
function sain(h: string, permises: readonly string[]) {
  const pile: string[] = [];
  for (const [b] of h.matchAll(/<[^>]*>/g)) {
    expect(b, h).toMatch(BALISE_PERMISE);
    const nom = /^<\/?([a-z0-9]+)/.exec(b)![1];
    if (b.startsWith("</")) expect(pile.pop(), h).toBe(nom);
    else pile.push(nom);
  }
  expect(pile, h).toEqual([]);
  expect(h.replace(/<[^>]*>/g, ""), h).not.toMatch(/[<>"'[\]]/);
  expect(h.replace(/&(?:amp|lt|gt|quot|#39|#91|#93);/g, ""), h).not.toContain("&");
  for (const [, href] of h.matchAll(/href="([^"]*)"/g)) expect(permises, h).toContain(decoder(href));
}

describe("un article ordinaire", () => {
  it("titres, paragraphes, listes, gras et italique", () => {
    const texte = [
      "# Notre nouvelle offre",
      "",
      "Depuis le **1er janvier**, nos clients profitent d'un *accompagnement* sur mesure.",
      "Les tarifs restent les mêmes.",
      "",
      "## Ce qui change",
      "",
      "- Un rendez-vous par mois",
      "- Un **bilan** écrit",
      "* Une ligne directe",
      "",
      "### Les étapes",
      "",
      "1. On vous appelle",
      "2. On fixe le rendez-vous",
    ].join("\n");
    expect(html(texte)).toBe(
      [
        "<h2>Notre nouvelle offre</h2>",
        "<p>Depuis le <strong>1er janvier</strong>, nos clients profitent d&#39;un <em>accompagnement</em> sur mesure. Les tarifs restent les mêmes.</p>",
        "<h2>Ce qui change</h2>",
        "<ul>",
        "<li>Un rendez-vous par mois</li>",
        "<li>Un <strong>bilan</strong> écrit</li>",
        "<li>Une ligne directe</li>",
        "</ul>",
        "<h3>Les étapes</h3>",
        "<ol>",
        "<li>On vous appelle</li>",
        "<li>On fixe le rendez-vous</li>",
        "</ol>",
      ].join("\n"),
    );
  });

  it("les titres : « # » devient h2 (le titre de l'article est déjà le h1 de la page), au-delà de « ### », h3", () => {
    expect(html("# Un")).toBe("<h2>Un</h2>");
    expect(html("## Deux")).toBe("<h2>Deux</h2>");
    expect(html("### Trois")).toBe("<h3>Trois</h3>");
    expect(html("###### Six")).toBe("<h3>Six</h3>");
    expect(html("## Titre ##")).toBe("<h2>Titre</h2>");
    expect(html("## Le langage C#")).toBe("<h2>Le langage C#</h2>");
    expect(html("## Le **meilleur** choix")).toBe("<h2>Le <strong>meilleur</strong> choix</h2>");
    // Pas un titre : sans espace après les dièses, plus de six, ou rien après.
    expect(html("#hashtag du jour")).toBe("<p>#hashtag du jour</p>");
    expect(html("##Titre")).toBe("<p>##Titre</p>");
    expect(html("####### Sept")).toBe("<p>####### Sept</p>");
    expect(html("#")).toBe("<p>#</p>");
    expect(html("\\# Pas un titre")).toBe("<p># Pas un titre</p>");
  });

  it("les paragraphes : une ligne vide les sépare, une simple fin de ligne devient une espace", () => {
    expect(html("ligne 1\nligne 2")).toBe("<p>ligne 1 ligne 2</p>");
    expect(html("un\n\n\ndeux")).toBe("<p>un</p>\n<p>deux</p>");
    expect(html("un\n\u200D\u200C\ndeux")).toBe("<p>un</p>\n<p>deux</p>");
    expect(html("un\r\n\r\ndeux\rtrois")).toBe("<p>un</p>\n<p>deux trois</p>");
    expect(html("  espaces autour  \n\tet tabulation ")).toBe("<p>espaces autour et tabulation</p>");
  });

  it("les listes : puces, numéros, suite d'un élément, liste reprise après une ligne vide", () => {
    expect(html("Avant\n- un\n- deux")).toBe("<p>Avant</p>\n<ul>\n<li>un</li>\n<li>deux</li>\n</ul>");
    expect(html("- un\nsuite de un\n- deux")).toBe("<ul>\n<li>un suite de un</li>\n<li>deux</li>\n</ul>");
    expect(html("- un\n\n- deux")).toBe("<ul>\n<li>un</li>\n<li>deux</li>\n</ul>");
    expect(html("- un\n\nAprès")).toBe("<ul>\n<li>un</li>\n</ul>\n<p>Après</p>");
    expect(html("1. un\n2. deux\n- puce")).toBe("<ol>\n<li>un</li>\n<li>deux</li>\n</ol>\n<ul>\n<li>puce</li>\n</ul>");
    expect(html("3. trois\n4. quatre")).toBe('<ol start="3">\n<li>trois</li>\n<li>quatre</li>\n</ol>');
    // Un nombre au début d'une ligne de paragraphe n'en fait une liste que s'il est « 1. » ; une année n'en fait jamais une.
    expect(html("Avant\n2. pas une liste")).toBe("<p>Avant 2. pas une liste</p>");
    expect(html("Avant\n1. une liste")).toBe("<p>Avant</p>\n<ol>\n<li>une liste</li>\n</ol>");
    expect(html("2026. Une belle année")).toBe("<p>2026. Une belle année</p>");
    expect(html("1\\. Pas une liste")).toBe("<p>1. Pas une liste</p>");
    // Pas une puce : sans espace après le signe, ou « + ».
    expect(html("-pas une puce")).toBe("<p>-pas une puce</p>");
    expect(html("+ pas une puce")).toBe("<p>+ pas une puce</p>");
    expect(html("**Gras** au début")).toBe("<p><strong>Gras</strong> au début</p>");
    // Une liste dans une liste est mise à plat.
    expect(html("- un\n  - sous un\n- deux")).toBe("<ul>\n<li>un</li>\n<li>sous un</li>\n<li>deux</li>\n</ul>");
  });

  it("le Markdown imbriqué", () => {
    expect(html("**gras *et italique* dedans**")).toBe("<p><strong>gras <em>et italique</em> dedans</strong></p>");
    expect(html("***les deux***")).toBe("<p><em><strong>les deux</strong></em></p>");
    expect(html("*a **b** c*")).toBe("<p><em>a <strong>b</strong> c</em></p>");
    expect(html("__gras__ et _italique_")).toBe("<p><strong>gras</strong> et <em>italique</em></p>");
    expect(html("l'*été* arrive")).toBe("<p>l&#39;<em>été</em> arrive</p>");
    expect(html("**gras\nsur deux lignes**")).toBe("<p><strong>gras sur deux lignes</strong></p>");
    // Ce qui n'est ni du gras ni de l'italique reste écrit.
    expect(html("**pas fermé")).toBe("<p>**pas fermé</p>");
    expect(html("**gras\n\nfin**")).toBe("<p>**gras</p>\n<p>fin**</p>");
    expect(html("nom_de_variable et 2 * 3 * 4")).toBe("<p>nom_de_variable et 2 * 3 * 4</p>");
    expect(html("\\*pas en italique\\*")).toBe("<p>*pas en italique*</p>");
  });

  it("les langues et la ponctuation passent telles quelles", () => {
    const textes = [
      "« Bonjour\u202F! » — 20\u00A0% de 100\u00A0€ ; l’été… : oui\u202F? 1 234,56 CHF, n° 12, 3/4, +41.",
      "这是一个重要的段落。我们的服务覆盖全国，欢迎咨询！",
      "日本語の文章です。よろしくお願いします。",
      "مرحبا بكم في موقعنا، نحن سعداء بخدمتكم.",
      "שלום וברוכים הבאים לאתר שלנו.",
      "नमस्ते, हमारी सेवा में आपका स्वागत है।",
      "வணக்கம், எங்கள் சேவைக்கு வரவேற்கிறோம்.",
      "สวัสดีครับ ยินดีต้อนรับ",
      "می\u200Cخواهم این مقاله را بخوانم.",
      "Привет, добро пожаловать! Γειά σου κόσμε. Größe: 12. ¿Qué tal? ¡Hola!",
      "Nos clients ❤\uFE0F l'équipe 👨\u200D👩\u200D👧.",
    ];
    for (const t of textes) expect(html(t), t).toBe(`<p>${t.replace(/'/g, "&#39;")}</p>`);
    expect(html("## 标题\n\n这是一个**重要**的段落。")).toBe("<h2>标题</h2>\n<p>这是一个<strong>重要</strong>的段落。</p>");
    expect(html("مرحبا بكم في **موقعنا**")).toBe("<p>مرحبا بكم في <strong>موقعنا</strong></p>");
  });

  it("vide ou trop long : refusé", () => {
    expect(motif("")).toBe("vide");
    expect(motif("  \n\n \t ")).toBe("vide");
    expect(motif("\u200B\u2060\u00AD")).toBe("vide");
    expect(motif("a".repeat(ARTICLE_MAX))).toBeNull();
    expect(motif("a".repeat(ARTICLE_MAX + 1))).toBe("long");
    const r = articleEnHtml("", undefined);
    expect(r).toEqual({ refus: "vide", raison: expect.any(String) });
  });
});

describe("le HTML écrit par le rédacteur n'est que du texte", () => {
  it("les balises sont échappées, où qu'elles soient", () => {
    expect(html("<script>alert(1)</script>")).toBe("<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>");
    expect(html("<img src=x onerror=alert(1)>")).toBe("<p>&lt;img src=x onerror=alert(1)&gt;</p>");
    expect(html('<a href="javascript:alert(1)">clic</a>')).toBe("<p>&lt;a href=&quot;javascript:alert(1)&quot;&gt;clic&lt;/a&gt;</p>");
    expect(html("<!-- wp:html --><script>x</script><!-- /wp:html -->")).toBe("<p>&lt;!-- wp:html --&gt;&lt;script&gt;x&lt;/script&gt;&lt;!-- /wp:html --&gt;</p>");
    expect(html("## <b>Titre</b>")).toBe("<h2>&lt;b&gt;Titre&lt;/b&gt;</h2>");
    expect(html("- <script>")).toBe("<ul>\n<li>&lt;script&gt;</li>\n</ul>");
    expect(html("**<script>**")).toBe("<p><strong>&lt;script&gt;</strong></p>");
    expect(html("<div\nonclick=x>")).toBe("<p>&lt;div onclick=x&gt;</p>");
  });

  it("une balise qui porte une adresse fait refuser l'article", () => {
    expect(motif('<iframe src="https://evil.example"></iframe>')).toBe("lien");
    expect(motif('<img src="https://evil.example/pixel.png">')).toBe("lien");
  });

  it("un code court de WordPress fait refuser l'article, dans chaque lecture ; un chiffre entre crochets reste du texte échappé", () => {
    // Échappé, l'éditeur classique le réécrirait en clair dès que le titulaire retouche le brouillon.
    for (const t of [
      '[gallery ids="1,2"]', "[contact-form-7 id=12] et [note]", "Fin [/embed]", "[Été]", "- [audio src=x]", "## [caption]", "**[gallery]**", "[gal\u200Blery]",
      "[&#103;allery]", "&#91;gallery&#93;", "\\[gallery]", "[le site](https://exemple.ch/offre) [gallery]", "[[gallery]](https://exemple.ch/offre)", "[x [gallery]](https://exemple.ch/offre)",
    ])
      expect(motif(t, DEMANDE), t).toBe("code");
    // Un lien Markdown est lu d'abord comme un lien : son texte est contrôlé comme le reste.
    expect(html("[l'offre](https://exemple.ch/offre)", DEMANDE)).toBe('<p><a href="https://exemple.ch/offre">l&#39;offre</a></p>');
    expect(motif("[Voir](https://exemple.ch/offre)", DEMANDE)).not.toBe("code");
    expect(html("Voir [1], [2025] et [ seul ou [ ]")).toBe("<p>Voir &#91;1&#93;, &#91;2025&#93; et &#91; seul ou &#91; &#93;</p>");
    expect(html("Une note [1]\n\n- [2] la suite")).toBe("<p>Une note &#91;1&#93;</p>\n<ul>\n<li>&#91;2&#93; la suite</li>\n</ul>");
    // Un texte simple (PandaDoc) n'a pas cette règle : rien n'y lit un code court.
    expect(texteSimple("Contrat [Alpha] [v2]", undefined)).toEqual({ texte: "Contrat [Alpha] [v2]" });
  });

  it("un nom de code court peut commencer par tout signe hors d'un blanc, d'un crochet, de « < > & / = » et d'un contrôle : seul un entier entre crochets passe", () => {
    const signes = ['[3d-flip-book id="1"]', "[0abc]", "[$x]", "[-x]", "[.x]", "[@x]", "[#x]", "[!x]", "[~x]", "[^x]", "[_x]", "[😀x]", "[/-x]", "[1a]", "[2025-12]", "[+1]"];
    // Dans le corps, dans un titre, dans l'extrait (une écriture « article »), seul ou dans une phrase : refusés.
    for (const t of signes) {
      expect(motif(t), t).toBe("code");
      expect(motif(`Voir ${t} ici`), t).toBe("code");
      expect(motifTitre(`Bilan ${t}`), t).toBe("code");
    }
    // Un entier entre crochets, un crochet suivi d'un blanc ou d'un signe exclu : du texte.
    for (const t of ["[1]", "[2025]", "[ 1]", "[ x]", "[]", "[[1]]", "[<x]", "[>x]", "[&x]", "[=x]", "[/ x]", "[//]"]) {
      expect(motif(`Voir ${t}`), t).toBeNull();
      expect(motifTitre(`Voir ${t}`), t).toBeNull();
    }
    // Un lien Markdown est lu d'abord : son crochet n'ouvre pas un code court.
    expect(motif("[Voir](https://exemple.ch/offre) [1]", DEMANDE)).toBeNull();
    // Le texte simple de PandaDoc garde ses crochets.
    for (const t of ["Contrat [v2]", "[$x]", '[3d-flip-book id="1"]']) expect(texteSimple(t, undefined), t).toEqual({ texte: t });
  });

  it("une coupe et une liste de nombres entiers entre crochets restent du texte (W11, seconde relecture) ; tout autre nom reste refusé", () => {
    for (const t of ["[…]", "[...]", "[1, 2]", "[1,2,3]", "[1 ,2]", "[12,  345]"]) {
      expect(motif(`Il écrit ${t} plus loin`), t).toBeNull();
      expect(motifTitre(`Bilan ${t}`), t).toBeNull();
    }
    expect(html("Citation […] et notes [1, 2]")).toBe("<p>Citation &#91;…&#93; et notes &#91;1, 2&#93;</p>");
    for (const t of ["[3d-flip-book]", "[.x]", "[-x]", "[1, x]", "[1,]", "[,1]", "[1, 2, a]", "[…x]", "[….]", "[....]", "[..]", "[1.5]", "[1;2]"]) {
      expect(motif(`Voir ${t}`), t).toBe("code");
      expect(motifTitre(`Voir ${t}`), t).toBe("code");
    }
  });

  it("le second contrôle du Worker : seules les balises que la conversion écrit, aucun crochet brut ; un texte simple sans balise", () => {
    const ecrit = (articleEnHtml(`## Titre\n\n### Sous-titre\n\nVoir [l'offre](${OFFRE}), **gras** et *italique* [1].\n\n- a\n- b\n\n3. c\n4. d`, DEMANDE) as { html: string }).html;
    expect(ecrit).toContain('<ol start="3">');
    expect(htmlDeLArticle(ecrit)).toBe(true);
    for (const t of [
      "<p>[gallery]</p>", "<p>a]</p>", "<script>x</script>", "<p onclick=x>a</p>", '<a href="https://x.example" target="_blank">x</a>', '<a title="x">x</a>', "<a>x</a>", "<p>a < b</p>",
      "<p>a > b</p>", "<br>", "<img src=x>", "<!-- x -->", '<a href="x"y">z</a>', "<P>a</P>", "<p >a</p>", '<ol start="-1">',
    ])
      expect(htmlDeLArticle(t), t).toBe(false);
    // Un lien n'a qu'une adresse http ou https, en majuscules ou non : jamais javascript:, même en entités.
    for (const href of ["javascript:alert(1)", "javascript&#58;alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,x", "//piege.example", "mailto:x@exemple.ch", " https://exemple.ch"])
      expect(htmlDeLArticle(`<p><a href="${href}">x</a></p>`), href).toBe(false);
    for (const href of ["https://exemple.ch/offre", "http://exemple.ch", "HTTPS://exemple.ch/offre?a=1&amp;b=2"]) expect(htmlDeLArticle(`<p><a href="${href}">x</a></p>`), href).toBe(true);
    expect(porteUneBalise("Contrat <b>")).toBe(true);
    expect(porteUneBalise("Contrat &lt;b&gt;")).toBe(true);
    expect(porteUneBalise("Contrat <\u200Bb>")).toBe(true);
    expect(porteUneBalise("3 < 5 et 5 > 3")).toBe(false);
  });

  it("les entités restent écrites : aucune ne refait une balise", () => {
    expect(html("&lt;script&gt;")).toBe("<p>&amp;lt;script&amp;gt;</p>");
    expect(html("&#60;script&#62;alert(1)&#60;/script&#62;")).toBe("<p>&amp;#60;script&amp;#62;alert(1)&amp;#60;/script&amp;#62;</p>");
    expect(html("&#x3C;img src=x&#x3E;")).toBe("<p>&amp;#x3C;img src=x&amp;#x3E;</p>");
    expect(html("&amp;lt;")).toBe("<p>&amp;amp;lt;</p>");
    expect(html("R&D, 5 € & 10 %, \"citation\"")).toBe("<p>R&amp;D, 5 € &amp; 10 %, &quot;citation&quot;</p>");
  });

  it("javascript: et data: écrits en texte restent du texte, jamais un lien", () => {
    expect(html("javascript:alert(1)")).toBe("<p>javascript:alert(1)</p>");
    expect(html("data:text/html,<script>alert(1)</script>")).toBe("<p>data:text/html,&lt;script&gt;alert(1)&lt;/script&gt;</p>");
  });

  it("les caractères de contrôle et les marques de sens d'écriture sont retirés", () => {
    expect(html("a\u0000b\u0007c")).toBe("<p>abc</p>");
    // Une adresse écrite à l'envers derrière un renversement : sans le renversement, elle reste à l'envers.
    expect(html("\u202Eelpmaxe.live//:sptth")).toBe("<p>elpmaxe.live//:sptth</p>");
    expect(html("a\u200Eb\u200Fc\u2066d\u2069")).toBe("<p>abcd</p>");
  });
});

describe("les liens", () => {
  it("un lien que le titulaire a écrit tel quel passe, en Markdown ou seul", () => {
    expect(html("Découvrez [notre offre](https://exemple.ch/offre).", DEMANDE)).toBe('<p>Découvrez <a href="https://exemple.ch/offre">notre offre</a>.</p>');
    expect(html("Écrivez-nous : https://exemple.ch/contact.", DEMANDE)).toBe(
      '<p>Écrivez-nous : <a href="https://exemple.ch/contact">https://exemple.ch/contact</a>.</p>',
    );
    expect(html("(https://exemple.ch/offre)", DEMANDE)).toBe('<p>(<a href="https://exemple.ch/offre">https://exemple.ch/offre</a>)</p>');
    expect(html("**[offre](https://exemple.ch/offre)**", DEMANDE)).toBe('<p><strong><a href="https://exemple.ch/offre">offre</a></strong></p>');
    expect(html("[**offre** *spéciale*](https://exemple.ch/offre)", DEMANDE)).toBe('<p><a href="https://exemple.ch/offre"><strong>offre</strong> <em>spéciale</em></a></p>');
    expect(html("## Voir [l'offre](https://exemple.ch/offre)", DEMANDE)).toBe('<h2>Voir <a href="https://exemple.ch/offre">l&#39;offre</a></h2>');
    expect(html("- [Contact](https://exemple.ch/contact)", DEMANDE)).toBe('<ul>\n<li><a href="https://exemple.ch/contact">Contact</a></li>\n</ul>');
    // Sans texte, le lien porte son adresse.
    expect(html("[](https://exemple.ch/offre)", DEMANDE)).toBe('<p><a href="https://exemple.ch/offre">https://exemple.ch/offre</a></p>');
    expect(html("[\u200D\u200C](https://exemple.ch/offre)", DEMANDE)).toBe('<p><a href="https://exemple.ch/offre">https://exemple.ch/offre</a></p>');
    // Collé à du chinois.
    expect(html("请访问[我们的网站](https://exemple.ch/offre)了解更多。", DEMANDE)).toBe('<p>请访问<a href="https://exemple.ch/offre">我们的网站</a>了解更多。</p>');
  });

  it("l'adresse part échappée, et les parenthèses équilibrées en font partie", () => {
    expect(html("[Tarifs](https://exemple.ch/?a=1&b=2)", "Lien : https://exemple.ch/?a=1&b=2")).toBe('<p><a href="https://exemple.ch/?a=1&amp;b=2">Tarifs</a></p>');
    const wiki = "https://fr.wikipedia.org/wiki/Mercure_(planète)";
    expect(html(`[Mercure](${wiki})`, `Cite ${wiki}`)).toBe(`<p><a href="${wiki}">Mercure</a></p>`);
    expect(html(`Voir ${wiki}.`, `Cite ${wiki}`)).toBe(`<p>Voir <a href="${wiki}">${wiki}</a>.</p>`);
  });

  it("la demande du titulaire : une ou plusieurs chaînes, rien d'autre", () => {
    expect(motif(`[x](${OFFRE})`, ["Le sujet", `Les éléments : ${OFFRE}`])).toBeNull();
    expect(motif(`[x](${OFFRE})`, [`Lien ${OFFRE}`, 42])).toBeNull();
    for (const t of [undefined, null, 42, { texte: OFFRE }, [{ texte: OFFRE }]]) expect(motif(`[x](${OFFRE})`, t), JSON.stringify(t)).toBe("lien");
    // Écrite en Markdown, ou suivie d'un point, l'adresse compte aussi.
    expect(motif(`[x](${OFFRE})`, `[mon site](${OFFRE})`)).toBeNull();
    expect(motif(`Voir ${OFFRE}`, `Voir ${OFFRE}.`)).toBeNull();
  });

  it("un lien que le titulaire n'a pas écrit fait refuser tout l'article", () => {
    for (const t of ["[clic](https://evil.example)", "Voir https://evil.example.", "Voir www.evil.example", "Voir WWW.EVIL.EXAMPLE", "Voir http://evil.example", "ftp://evil.example/f"]) {
      expect(motif(t), t).toBe("lien");
      expect(motif(`Un article.\n\n${t}`, DEMANDE), t).toBe("lien");
    }
    // Un nom de domaine seul n'est pas un lien.
    expect(html("Visitez evil.example ou écrivez à contact@evil.example.")).toBe("<p>Visitez evil.example ou écrivez à contact@evil.example.</p>");
    expect(articleEnHtml("Voir https://evil.example", DEMANDE)).toEqual({ refus: "lien", raison: expect.any(String) });
  });

  it("jamais une adresse voisine de celle écrite : ni plus longue, ni plus courte, ni une autre casse ou un autre protocole", () => {
    const voisines = [
      "https://exemple.ch/offre/../../evil", "https://exemple.ch/offre.evil.example", "https://exemple.ch/offre@evil.example", "https://exemple.ch/offre?r=x",
      "https://exemple.ch/offr", "https://exemple.ch", "HTTPS://exemple.ch/offre", "http://exemple.ch/offre", "https://exemple.ch/Offre", "xhttps://exemple.ch/offre",
      "https://exemple.ch/offre#ancre", "https://exеmple.ch/offre",
    ];
    for (const v of voisines) {
      expect(motif(`Voir ${v} maintenant.`, DEMANDE), v).toBe("lien");
      expect(motif(`[Voir](${v})`, DEMANDE), v).toBe("lien");
    }
    // Une adresse dans une adresse écrite n'est pas écrite.
    expect(motif("[x](https://evil.example)", "Lien https://exemple.ch/?r=https://evil.example")).toBe("lien");
    expect(motif("[x](https://exemple.ch/offre)", "Lien https://exemple.ch/offre/detail")).toBe("lien");
  });

  it("un lien Markdown vers autre chose qu'une adresse http ou https est refusé, même écrit par le titulaire", () => {
    const formes = [
      "[x](javascript:alert(1))", "[x](JavaScript:alert(1))", "[x](data:text/html;base64,PHNjcmlwdD4=)", "[x](mailto:a@exemple.ch)", "[x](/chemin)", "[x](#ancre)",
      "[x](//evil.example)", "[x](vbscript:msgbox)", "[x]()", "[x](exemple.ch)",
    ];
    for (const f of formes) {
      expect(motif(f), f).toBe("lien");
      expect(motif(f, f), f).toBe("lien");
    }
    expect(motif("[x](www.exemple.ch)", "www.exemple.ch")).toBe("lien");
  });

  it("une forme de lien que la conversion n'écrit pas est refusée, même vers une adresse écrite", () => {
    for (const f of [`[x](${OFFRE} "titre")`, `[x](<${OFFRE}>)`, `[x]( ${OFFRE})`, `![image](${OFFRE})`, `Bravo ![image](${OFFRE})`, `[x](${OFFRE}"onmouseover="alert(1))`])
      expect(motif(f, DEMANDE), f).toBe("lien");
    // Un « ! » échappé reste un signe, et le lien qui suit passe.
    expect(html(`\\![x](${OFFRE})`, DEMANDE)).toBe(`<p>!<a href="${OFFRE}">x</a></p>`);
  });

  it("une adresse www. écrite par le titulaire reste du texte", () => {
    expect(html("Voir www.exemple.ch.", "Voir www.exemple.ch")).toBe("<p>Voir www.exemple.ch.</p>");
    expect(motif("Voir www.exemple.ch.evil.example", "Voir www.exemple.ch")).toBe("lien");
    // « www » sans adresse derrière n'en est pas une.
    expect(html("Awww... le www. tout seul")).toBe("<p>Awww... le www. tout seul</p>");
  });
});

describe("un lien déguisé fait refuser l'article", () => {
  /** Refusé sans demande, et aussi quand la demande porte l'adresse en clair : seule la même écriture passe. */
  const refuse = (t: string) => {
    expect(motif(t), t).toBe("lien");
    expect(motif(t, DEMANDE), t).toBe("lien");
  };

  it("en entités", () => {
    for (const t of [
      "&#104;ttps://evil.example", "https&#58;//evil.example", "https&colon;&sol;&sol;evil.example", "https&#x3A;&#x2F;&#x2F;evil.example", "https&#58//evil.example",
      "&#119;ww.evil.example", "www&period;evil.example", "https&amp;#58;//evil.example", "https&amp;amp;#x3a;//evil.example", "&#91;x&#93;&#40;javascript:alert(1)&#41;",
      "[x]&lpar;javascript:alert(1)&rpar;", "&#104;ttps://exemple.ch/offre", "https://exemple.ch/offre&#47;evil",
    ])
      refuse(t);
  });

  it("en échappements Markdown", () => {
    for (const t of ["https\\://evil.example", "https:\\/\\/evil.example", "w\\ww.evil.example", "\\[x\\]\\(javascript:alert(1)\\)", "[x]\\(javascript:alert(1))"]) refuse(t);
  });

  it("en pleine chasse et en formes que la NFKC ramène", () => {
    for (const t of [
      "ｈｔｔｐｓ：／／evil.example", "https：／／evil.example", "https﹕//evil.example", "ｗｗｗ．evil.example", "［x］（javascript:alert(1)）", "https://exemple.ch/offre／../evil",
      "https://exemple.ch/offre／evil",
    ])
      refuse(t);
  });

  it("avec des caractères invisibles", () => {
    for (const t of [
      "ht\u200Btps://evil.example", "https:/\u2060/evil.example", "www\u00AD.evil.example", "w\u200Dww.evil.example", "[x]\u200B(javascript:alert(1))", "https:/\uFE0F/evil.example",
      "https://exemple.ch/offre\u200B.evil.example", "https://exemple.ch/offre\u200C.evil.example",
    ])
      refuse(t);
  });

  it("dans le gras, l'italique ou le texte d'un lien", () => {
    for (const t of [
      "https:**/**/evil.example", "https:_/_/evil.example", "h**ttps://evil.example**", "**www**.evil.example", "[https:](https://exemple.ch/offre)//evil.example",
      "[www](https://exemple.ch/offre).evil.example", "[https://evil.example](https://exemple.ch/offre)",
    ])
      refuse(t);
  });

  it("une espace insécable coupe une adresse écrite : la suite reste du texte", () => {
    expect(html("https://exemple.ch/offre\u00A0/../evil", DEMANDE)).toBe('<p><a href="https://exemple.ch/offre">https://exemple.ch/offre</a>\u00A0/../evil</p>');
  });
});

describe("le titre", () => {
  it("du texte seul, échappé, sur une ligne, sans Markdown", () => {
    expect(titreEnHtml(`Mon <b>titre</b> & "cie" l'été [1]`, undefined)).toEqual({ html: "Mon &lt;b&gt;titre&lt;/b&gt; &amp; &quot;cie&quot; l&#39;été &#91;1&#93;" });
    // Un code court, dans chaque lecture, ou un lien Markdown qui n'en est pas un dans un titre : refusés.
    for (const t of ["Mon titre [x]", "[gallery]", "Fin [/embed]", "[ga\u200Dllery]", "&#91;gallery&#93;", "Note [y] et [1]"]) expect(motifTitre(t, undefined), t).toBe("code");
    expect(titreEnHtml("**Titre** _en_ # Markdown", undefined)).toEqual({ html: "**Titre** _en_ # Markdown" });
    expect(titreEnHtml("  Titre\nsur  deux\tlignes  ", undefined)).toEqual({ html: "Titre sur deux lignes" });
    expect(titreEnHtml("标题：我们的服务\u200B", undefined)).toEqual({ html: "标题：我们的服务" });
    expect(titreEnHtml("&lt;script&gt;", undefined)).toEqual({ html: "&amp;lt;script&amp;gt;" });
    expect(titreEnHtml("Pourquoi MEGGA\u202F?  Le guide\u00A0: 2026", undefined)).toEqual({ html: "Pourquoi MEGGA\u202F? Le guide\u00A0: 2026" });
  });

  it("un lien que le titulaire n'a pas écrit le fait refuser ; écrit, il reste du texte", () => {
    for (const t of ["Voir https://evil.example", "Voir www.evil.example", "Voir &#104;ttps://evil.example", "Voir ｈｔｔｐｓ：／／evil.example", "[x](javascript:alert(1))"])
      expect(motifTitre(t, DEMANDE), t).toBe("lien");
    expect(titreEnHtml(`Voir ${OFFRE}`, DEMANDE)).toEqual({ html: `Voir ${OFFRE}` });
  });

  it("vide ou trop long : refusé", () => {
    expect(motifTitre("")).toBe("vide");
    expect(motifTitre(" \n\u200B ")).toBe("vide");
    expect(motifTitre("é".repeat(TITRE_MAX))).toBeNull();
    expect(motifTitre("é".repeat(TITRE_MAX + 1))).toBe("long");
    expect(motifTitre("a".repeat(ARTICLE_MAX * 2))).toBe("long");
  });
});

describe("la conversion tient sur tout texte", () => {
  /** Un tirage reproductible (mulberry32). */
  const tirage = (graine: number) => () => {
    graine = (graine + 0x6d2b79f5) | 0;
    let t = Math.imul(graine ^ (graine >>> 15), 1 | graine);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const MORCEAUX = [
    "<", ">", "&", '"', "'", "[", "]", "(", ")", "*", "**", "_", "__", "\\", "#", "## ", "- ", "* ", "1. ", "\n", "\n\n", " ", "\u00A0", "a", "é", "中", "x",
    "https://", "http://", "www.", "exemple.ch", "/offre", "evil.example", ":", "/", ".", "&#58;", "&#x2F;", "&amp;", "&lt;", "\u200B", "\u202E", "ｈ", "：", "／",
    "javascript:", "data:", "](", "script", "iframe", "onerror=", OFFRE, `[o](${OFFRE})`, "`",
  ];
  /** Le texte affiché, ramené comme le lirait quelqu'un qui décode tout : entités numériques, NFKC, sans invisibles ni emphase. */
  const ramene = (t: string) =>
    t
      .replace(/&#x([0-9a-f]{1,6});|&#(\d{1,7});/gi, (x, h: string, d: string) => {
        const n = h ? parseInt(h, 16) : Number(d);
        return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : x;
      })
      .normalize("NFKC")
      .replace(/[\p{Cf}*_\\]/gu, "");

  it("sur 3 000 textes tirés au hasard : balises permises, liens permis, aucune adresse affichée qui ne soit écrite", () => {
    const hasard = tirage(1211);
    let rendus = 0;
    for (let n = 0; n < 3000; n++) {
      const longueur = 1 + Math.floor(hasard() * 25);
      let texte = "";
      for (let k = 0; k < longueur; k++) texte += MORCEAUX[Math.floor(hasard() * MORCEAUX.length)];
      const titulaire = hasard() < 0.5 ? `Lien : ${OFFRE}` : undefined;
      const r = articleEnHtml(texte, titulaire);
      if ("refus" in r) {
        expect(["lien", "vide", "code"], texte).toContain(r.refus);
        continue;
      }
      rendus++;
      sain(r.html, titulaire ? [OFFRE] : []);
      // Le second contrôle du Worker d'applications reconnaît chaque article converti.
      expect(htmlDeLArticle(r.html), texte).toBe(true);
      const vu = ramene(affiche(r.html)).split(OFFRE).join(" ");
      expect(vu, texte).not.toMatch(/:\/\/|www\.[\p{L}\p{N}]/iu);
      const titre = titreEnHtml(texte, titulaire);
      if ("html" in titre) {
        expect(titre.html, texte).not.toMatch(/[<>"'[\]]/);
        expect(ramene(decoder(titre.html)).split(OFFRE).join(" "), texte).not.toMatch(/:\/\/|www\.[\p{L}\p{N}]/iu);
      }
    }
    // Assez de textes passent pour que l'essai porte.
    expect(rendus).toBeGreaterThan(600);
  });

  it("les textes faits pour la ralentir finissent", () => {
    const n = 40_000;
    const textes = [
      "*".repeat(ARTICLE_MAX), "*a ".repeat(n), "a* ".repeat(n), "**a _b ".repeat(n / 2), "_a".repeat(n), "*a**".repeat(n / 2), "[".repeat(ARTICLE_MAX), "]".repeat(ARTICLE_MAX),
      "[a]".repeat(n), "[a](".repeat(n / 2), "](".repeat(n), "https://".repeat(n / 2), `${OFFRE}.`.repeat(n / 10), "www.".repeat(n), "&#".repeat(n), "&amp;".repeat(n),
      "\\".repeat(ARTICLE_MAX), "#".repeat(ARTICLE_MAX), `# ${" ".repeat(n)}a`, `- ${" ".repeat(n)}#`, "- a\n".repeat(n / 2), "1. a\n".repeat(n / 3), "a\n".repeat(n),
      `https://exemple.ch/${".".repeat(n)}a`, `https://exemple.ch/${"(".repeat(n)}`, `https://exemple.ch/${"()".repeat(n)}`, "\u200B".repeat(ARTICLE_MAX),
      "ｈ".repeat(ARTICLE_MAX), "*_".repeat(n),
    ];
    // Chacun coupé à la borne : au-delà, il serait refusé avant toute lecture.
    for (const t of textes.map((x) => x.slice(0, ARTICLE_MAX))) {
      const r = articleEnHtml(t, DEMANDE);
      expect("html" in r || ["lien", "vide", "code"].includes(r.refus), t.slice(0, 20)).toBe(true);
      if ("html" in r) sain(r.html, [OFFRE, "https://exemple.ch/contact"]);
    }
  });
});

describe("le texte simple d'un document à signer", () => {
  const simple = (texte: string, titulaire?: unknown) => {
    const r = texteSimple(texte, titulaire);
    return "refus" in r ? r.refus : r.texte;
  };

  it("passe tel quel, sans échappement ni Markdown : guillemets, esperluette, crochets, astérisques et retours à la ligne", () => {
    const t = "Bonjour Paul,\n\nVoici le contrat « Alpha & Fils » [v2], à signer *avant vendredi*.\n\nBelle journée";
    expect(simple(t)).toBe(t);
    // Les fins de ligne ramenées à \n et les contrôles ôtés, comme pour un article.
    expect(simple("Bonjour\r\nPaul\u0007")).toBe("Bonjour\nPaul");
  });

  it("un lien que le titulaire a écrit tel quel passe ; tout autre, même déguisé ou sans protocole, est refusé", () => {
    expect(simple(`Le détail : ${OFFRE}.`, DEMANDE)).toBe(`Le détail : ${OFFRE}.`);
    expect(simple(`[le détail](${OFFRE})`, DEMANDE)).toBe(`[le détail](${OFFRE})`);
    for (const t of [
      "Signez ici : https://piege.example/signer",
      `Signez ici : ${OFFRE}/autre`,
      "Signez ici : www.piege.example",
      "Signez ici : https&#58;//piege.example",
      "Signez ici : ｈｔｔｐｓ：／／piege.example",
      "Signez ici : https:/​/piege.example",
      "[ici](https://piege.example)",
    ])
      expect(simple(t, DEMANDE), t).toBe("lien");
    // Sans texte du titulaire, aucun lien ne passe.
    expect(simple(`Le détail : ${OFFRE}`)).toBe("lien");
    expect(simple(`Le détail : ${OFFRE}`, [])).toBe("lien");
  });

  it("sur une seule ligne (l'objet de l'e-mail, W11, seconde relecture) : toute fin de ligne refusée, le reste comme un texte simple", () => {
    for (const fin of ["\n", "\r", "\r\n", "\u2028", "\u2029", "\u0085", "\u000B", "\u000C", "\u001C", "\u001E"]) {
      const r = ligneSimple(`Contrat${fin}Alpha`, undefined);
      expect(r, JSON.stringify(fin)).toEqual({ refus: "ligne", raison: "texte sur plusieurs lignes" });
    }
    expect(ligneSimple("Contrat Alpha & Fils [v2]", undefined)).toEqual({ texte: "Contrat Alpha & Fils [v2]" });
    expect(ligneSimple("Contrat\tAlpha", undefined)).toEqual({ texte: "Contrat Alpha" });
    expect(ligneSimple("<b>Contrat</b>", undefined)).toMatchObject({ refus: "balise" });
    expect(ligneSimple(`Voir ${OFFRE}`, undefined)).toMatchObject({ refus: "lien" });
    expect(ligneSimple("", undefined)).toMatchObject({ refus: "vide" });
  });

  it("une balise, même déguisée, un texte vide ou trop long : refusés", () => {
    for (const t of ["<b>Bonjour</b>", "Bonjour <img src=x onerror=alert(1)>", "Bonjour <!-- x -->", "Bonjour &lt;script&gt;", "Bonjour </p>"]) expect(simple(t), t).toBe("balise");
    // Un « < » qui n'ouvre rien reste du texte.
    expect(simple("3 < 5 et 5 > 3")).toBe("3 < 5 et 5 > 3");
    for (const t of ["", "   ", "​​", "\n\n"]) expect(simple(t), JSON.stringify(t)).toBe("vide");
    expect(simple("a".repeat(ARTICLE_MAX + 1))).toBe("long");
    expect(simple(42 as unknown as string)).toBe("vide");
  });
});
