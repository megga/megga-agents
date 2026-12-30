// Reprend la vitrine (accueil, spécialistes, intégrations, prix, blog, contact) d'un export de la maquette, et compose les
// pages Entreprises (pages/) avec le même en-tête, le même pied et les mêmes styles. Voir README.md, « La vitrine ».
//
//   node reprendre-vitrine.mjs <dossier de la maquette>   reprend tout
//   node reprendre-vitrine.mjs                            recompose seulement les pages Entreprises
//
// La maquette est faite pour être regardée, pas pour être en ligne : ses images sont écrites dans la page, ses polices et ses
// icônes viennent d'autres sites, ses boutons ne mènent nulle part. La reprise change cela et rien d'autre. Chaque
// remplacement ci-dessous doit se trouver exactement le nombre de fois annoncé : si la maquette a changé, elle s'arrête.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import { defautsDe, empreintesPubliques, FICHIERS } from "./reprendre-maquette.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(ICI, "public");
const INSCRIPTION = "https://app.megga.ai/clone/inscription";
const SITE = "https://megga.ai";

const ARTICLES = [
  "creer-son-clone-en-une-conversation",
  "le-journal-note-chaque-action-et-son-resultat",
  "ou-restent-vos-donnees",
  "pourquoi-votre-clone-dit-qu-il-est-une-ia",
  "regler-ce-que-votre-clone-fait-seul",
  "relancer-une-facture-impayee-sans-l-ecrire-soi-meme",
  "relire-avant-l-envoi-avec-la-file-a-valider",
  "vider-sa-boite-mail-sans-y-passer-la-soiree",
  "voir-corriger-exporter-ou-effacer-vos-donnees",
];

/** Les pages reprises de la maquette : leur titre (sinon celui de la maquette) et leur description pour les moteurs de recherche. */
export const VITRINE = {
  "index.html": ["MEGGA, votre clone fait le travail à votre place", "Votre clone connaît votre métier, écrit comme vous et travaille dans votre boîte mail et votre agenda, avec votre accord."],
  "specialistes/index.html": ["Spécialistes | MEGGA", "283 spécialistes, de la comptabilité au recrutement. Votre clone confie chaque tâche à celui qui la connaît."],
  "integrations/index.html": ["Intégrations | MEGGA", "Gmail, Google Agenda, Outlook : votre clone lit vos e-mails, prépare vos réponses et tient votre agenda."],
  "prix/index.html": ["Prix | MEGGA", "Les offres du clone, au mois ou à l'année, et l'offre pour les entreprises."],
  "blog/index.html": ["Blog | MEGGA", "Des guides et des exemples pour confier ses e-mails, ses relances et son agenda à son clone."],
  "contact/index.html": ["Contact | MEGGA", "Écrivez à MEGGA : votre clone, la facturation, vos données, votre entreprise."],
  ...Object.fromEntries(ARTICLES.map((a) => [`blog/${a}/index.html`, null])),
};

/** Les pages écrites ici (pages/), que la maquette n'a pas. */
export const ENTREPRISES = {
  "entreprises/index.html": "entreprises.html",
  "entreprises/demande/index.html": "demande.html",
};

/** Toutes les pages que ce script écrit dans public/. */
export const PAGES = [...Object.keys(VITRINE), ...Object.keys(ENTREPRISES)];

function remplacer(html, avant, apres, fois, ou) {
  const n = html.split(avant).length - 1;
  if (n !== fois) throw new Error(`${ou} : « ${String(avant).slice(0, 80)} » trouvé ${n} fois, attendu ${fois}. La maquette a changé.`);
  return html.replaceAll(avant, () => apres);
}

/** Les réponses que la maquette laissait « à fournir », tirées du produit (README.md, « Les textes écrits ici »). */
const REPONSES = {
  "index.html": [
    ["Mon clone dit-il qu'il&nbsp;est&nbsp;une&nbsp;IA&nbsp;?", "Oui, dès qu'on le lui demande. Chaque e-mail qu'il envoie se termine aussi par «&nbsp;Rédigé avec mon assistant&nbsp;»."],
    // Aucun envoi ne part seul tant que MEGGA ne l'a pas ouvert (« envois_autonomes », clone/src/titulaire/moteur.ts).
    ["Peut-il agir sans&nbsp;mon&nbsp;accord&nbsp;?", "C'est vous qui le réglez, pour les mails, l'agenda et l'administratif&nbsp;: il observe, il propose ou il agit.<br>Envoyer un&nbsp;<span style=\"white-space:nowrap\">e-mail,</span> payer,&nbsp;signer et&nbsp;supprimer&nbsp;définitivement <span style=\"display:inline-block\">attendent toujours votre oui.</span>"],
    ["Comment je le crée&nbsp;?", "En répondant à six questions&nbsp;: votre métier, ce que vous aimeriez ne plus faire, vos outils, votre façon d'écrire et ce qu'il ne doit jamais faire seul."],
    ["Qui sont les&nbsp;283&nbsp;spécialistes&nbsp;?", "Des agents d'IA qui connaissent chacun un métier, comme la comptabilité ou le recrutement. Vous ajoutez ceux qui vous servent, et votre clone leur confie les tâches."],
    ["Puis-je tout arrêter&nbsp;?", "Oui. «&nbsp;Arrêter&nbsp;» interrompt la tâche en cours, une routine se met en pause, et vous pouvez déconnecter vos comptes ou effacer vos données quand vous le voulez."],
  ],
  "specialistes/index.html": [
    ["Combien de spécialistes puis-je ajouter&nbsp;?", "Jusqu'à 99. À l'ouverture des offres, le nombre de tâches menées en même temps dépendra de la vôtre&nbsp;: une avec Plus, trois avec Pro, dix avec Ultra."],
    ["Un spécialiste coûte-t-il plus cher&nbsp;?", "Non, l'ajouter ne coûte rien. Son travail utilise vos crédits, comme celui de votre clone."],
    ["Puis-je retirer un spécialiste&nbsp;?", "Oui, à tout moment. Votre clone et vos autres spécialistes restent en place."],
  ],
};

/** Les corrections propres à une page : [avant, après, nombre de fois]. */
const CORRECTIONS = {
  "index.html": [
    ['<a class="btn" href="#">Vos données</a>', '<a class="btn" href="blog/ou-restent-vos-donnees/">Vos données</a>', 1],
  ],
  "prix/index.html": [
    ['href="#">Essayer Plus', `href="${INSCRIPTION}">Créer mon clone`, 1],
    ['href="#">Essayer Pro', `href="${INSCRIPTION}">Créer mon clone`, 1],
    ['href="#">Essayer Ultra', `href="${INSCRIPTION}">Créer mon clone`, 1],
    // La bêta est gratuite et les offres payantes ne sont pas ouvertes (Conditions, point 9). À défaire quand elles ouvrent.
    ["<div class=\"px-desc\" data-entree>\n      <div class=\"px-reglages\">", "<div class=\"px-desc\" data-entree>\n      <p style=\"font-size:var(--corps);line-height:1.35;margin-bottom:max(20px,1.6vw)\">Pendant la bêta, votre clone est gratuit&nbsp;: 25&nbsp;crédits par mois, sans carte ni&nbsp;abonnement. Plus, Pro et Ultra ouvriront&nbsp;ensuite.</p>\n      <div class=\"px-reglages\">", 1],
    ['<p>14 jours pour essayer votre clone</p>', '<p>Gratuit pendant la&nbsp;bêta</p>', 1],
    // Entre 1 000 et 1 400 px, « 200 CHF/mois » débordait de sa carte.
    ["font-size:max(28px,min(32px,2vw));", "font-size:max(20px,min(32px,2vw));", 1],
    // Les prix au mois sont dans la page, pour qui n'a pas JavaScript ; le script les change ensuite.
    ['data-m="20" data-a="199"></span>', 'data-m="20" data-a="199">20&nbsp;CHF<span class="unite">/mois</span></span>', 1],
    ['data-m="100" data-a="990"></span>', 'data-m="100" data-a="990">100&nbsp;CHF<span class="unite">/mois</span></span>', 1],
    ['data-m="200" data-a="1990"></span>', 'data-m="200" data-a="1990">200&nbsp;CHF<span class="unite">/mois</span></span>', 1],
    // La devise que facture le clone (deviseDuPays, clone/commun/offres.ts) : les mêmes chiffres en euros.
    ['<h2 class="px-liste-titre">Toutes les offres comprennent</h2>', '<p class="px-idesc" style="margin-bottom:max(48px,5vw)">Prix du clone taxes&nbsp;comprises. Hors de Suisse et du Liechtenstein, vous payez les mêmes montants en&nbsp;euros.</p>\n    <h2 class="px-liste-titre">Toutes les offres comprennent</h2>', 1],
    // Cent agents au plus, le clone compris (AGENTS_MAX, clone/src/titulaire/agents.ts).
    ['<h3 class="px-label">Agents sans limite</h3>', '<h3 class="px-label">Jusqu\'à 99 agents</h3>', 1],
    // En production, la boîte et l'agenda seulement : les deux voies des applications tierces sont fermées
    // (clone/wrangler.jsonc). À défaire quand elles ouvrent.
    ['<h3 class="px-label">1 800+ applications</h3><p class="px-idesc">Vos comptes se branchent en&nbsp;un&nbsp;geste, avec votre&nbsp;accord.</p>', '<h3 class="px-label">Boîte mail et agenda</h3><p class="px-idesc">Google ou Microsoft, avec votre&nbsp;accord. Les autres applications ne sont pas encore&nbsp;ouvertes.</p>', 1],
    ['<p class="px-pdesc">[à fournir]</p>', "<p class=\"px-pdesc\">Un agent qui répond à vos&nbsp;clients, au nom de votre&nbsp;entreprise.</p>", 1],
    ['<p class="px-cap">[à fournir]</p>', '<p class="px-cap">Dès 149&nbsp;CHF par mois, hors&nbsp;taxes</p>', 1],
    ['<span class="px-prix texte">Sur mesure</span>', '<span class="px-prix texte">Cinq forfaits</span>', 1],
    ['href="#">Nous contacter', 'href="../entreprises/">Voir les forfaits', 1],
    ['<h3 class="px-label">Trois zones</h3><p class="px-idesc">Vos données restent en Suisse, en Europe ou&nbsp;en&nbsp;Amérique du&nbsp;Nord.</p>', '<h3 class="px-label">Stockage en Europe</h3><p class="px-idesc">Vos données sont stockées dans l\'Union&nbsp;européenne, chiffrées avec votre propre&nbsp;clé.</p>', 1],
  ],
  "integrations/index.html": [
    // La ligne se coupe après « libres », et jamais dans « rendez-vous ».
    ['<p>Il propose vos créneaux libres et inscrit le rendez-vous une fois accepté.</p>', '<p>Il propose vos créneaux libres <span style="display:inline-block">et inscrit le <span style="white-space:nowrap">rendez-vous</span> une fois accepté.</span></p>', 1],
  ],
  "blog/ou-restent-vos-donnees/index.html": [
    ["Le code prévoit une seconde zone, aux États-Unis, pour les personnes qui y résident. [à fournir\u00a0: la date d'ouverture de la zone États-Unis.]", "Une seconde zone est prévue aux États-Unis, pour les personnes qui y résident. Elle n'est pas encore ouverte.", 1],
  ],
  "contact/index.html": [
    ["https://cdn.jsdelivr.net/npm/flag-icons@7.9.0/flags/4x3/", "/tiers/drapeaux/", 2],
    // Une adresse que le Worker refuserait (« a@b ») est signalée par le navigateur, sur son champ.
    ['name="courriel" type="email" required maxlength="254"', 'name="courriel" type="email" required maxlength="254" pattern="[^@\\s]{1,64}@[^@\\s]{1,190}\\.[^@\\s]{2,}"', 1],
    // L'indicatif s'ajoute au numéro (cinq signes au plus), et le Worker en accepte quarante en tout.
    ['name="telephone" type="tel" maxlength="40"', 'name="telephone" type="tel" maxlength="35"', 1],
    // Une liste fermée sort aussi du parcours au clavier ; la page Demande reprend ces styles.
    ["pointer-events:none;transition:opacity .2s var(--ease),transform .2s var(--ease)}\n.ct-liste.ouverte .ct-options{opacity:1;", "pointer-events:none;visibility:hidden;transition:opacity .2s var(--ease),transform .2s var(--ease),visibility 0s .2s}\n.ct-liste.ouverte .ct-options{visibility:visible;transition-delay:0s;opacity:1;", 1],
    ['<div class="ct-pied-form large">', '<noscript><p class="ct-err large">Ce formulaire demande JavaScript. Vous pouvez écrire à support@megga.ai.</p></noscript><div class="ct-pied-form large">', 1],
    ['<p class="sr-l" id="envoi-ok" role="status"></p>', '<p class="sr-l" id="envoi-ok" role="status"></p><p class="ct-err" id="envoi-err" role="alert" hidden>Votre message n\'est pas parti. Réessayez, ou écrivez à support@megga.ai.</p>', 1],
  ],
};

/**
 * La « Réflexion approfondie » des offres Pro et Ultra : aucune tâche du clone ne la lance. Les exports récents de la maquette
 * ne la portent plus : retirée si elle y est, sans compter. À défaire quand le moteur la lance.
 */
const REFLEXION = /[ \t]*<li class="px-f">(?:(?!<\/li>)[\s\S])*Réflexion(?:\s|&nbsp;)+approfondie\s*<\/span>\s*<\/li>\n?/g;

/**
 * Les applications fermées en production (COMPOSIO et APPLICATIONS_CLE, clone/wrangler.jsonc) sortent de l'accueil, des
 * Intégrations, du blog et du décor de la page Prix : il reste la boîte mail et l'agenda, chez Google ou Microsoft. À
 * défaire quand elles ouvrent.
 */
const SVG = '<svg\\b[^>]*>(?:(?!</svg>)[\\s\\S])*</svg>';
const LOGO_OUTLOOK = '<img src="/img/outlook.svg" alt="" style="width:46%;height:46%;object-fit:contain">';
const FOND_OUTLOOK = "--tc:#E3EEF9";
/** Dans les décors, ce qui prend la place d'une application fermée ; les autres laissent leur case vide. */
const REMPLACANTES = { Notion: "Outlook", Dropbox: "Outlook", Asana: "Outlook", Trello: "Gmail", "Google Sheets": "Google Calendar", PayPal: "Google Calendar" };

const VIDES = ["Stripe", "Zoom", "HubSpot", "Google Drive", "QuickBooks", "Calendly", "Typeform", "Google Meet"];

/** Retire de html ce qui va de debut (compris) à fin (non compris), une seule fois, ou s'arrête. */
function couper(html, debut, fin, ou, apres = "") {
  const i = html.indexOf(debut);
  const j = html.indexOf(fin, i + debut.length);
  if (i < 0 || j < 0 || html.indexOf(debut, i + 1) >= 0) throw new Error(`${ou} : bloc « ${debut.slice(0, 80)} » introuvable ou en double. La maquette a changé.`);
  return html.slice(0, i) + apres + html.slice(j);
}

/**
 * L'article sur la relance d'une facture, sans comptabilité connectée : la maquette le faisait passer par QuickBooks, Odoo,
 * FreeAgent, Zoho Books et Stripe. Les faits viennent du clone : une pièce jointe à un message et l'accord qu'elle impose
 * (clone/src/titulaire/pieces.ts), et aucun envoi autonome tant que MEGGA ne l'a pas ouvert (moteur.ts, « envois_autonomes »).
 */
const RELANCE = "relancer-une-facture-impayee-sans-l-ecrire-soi-meme";
const ARTICLE_RELANCE = `<div class="ba-texte">
<p class="ba-chapeau">Joignez la facture à la conversation, ou donnez son numéro et son montant. Votre clone écrit la relance dans votre style et vous la montre avant l'envoi.</p>
<h2>Ce que vous lui donnez</h2>
<p>Ouvrez la conversation et demandez la relance avec vos mots. Dites quelle facture est en retard, à quelle adresse écrire, et si vous avez déjà relancé ce client.</p>
<p>Le plus simple est de joindre la facture en PDF : le clone y cherche le numéro, le montant et l'échéance. S'il n'arrive pas à la lire, par exemple parce qu'elle est scannée, écrivez-les dans votre message. Il peut enfin chercher dans votre boîte mail ce que vous et votre client vous êtes déjà écrit.</p>
<p>Votre clone ne se branche pas encore à un logiciel de comptabilité. Il ne sait donc pas seul qu'une facture est en retard, ni qu'elle vient d'être payée : c'est vous qui le lui dites.</p>
<h2>Choisir le ton</h2>
<p>La relance est écrite en votre nom, dans votre style. Dites-lui s'il s'agit d'un premier rappel aimable, d'un deuxième message plus direct ou d'une demande ferme avec une date de paiement.</p>
<p>Si vous tenez à une mention, comme des intérêts de retard, demandez-la ou ajoutez-la vous-même en modifiant le texte.</p>
<h2>Relire avant l'envoi</h2>
<p>Avec ou sans pièce jointe, la relance ne part pas sans votre accord : elle vous attend dans «&nbsp;À&nbsp;valider&nbsp;».</p>
<p>La carte montre l'adresse, l'objet et le texte complets. Comparez le montant et l'échéance avec votre facture : une IA peut se tromper en recopiant un chiffre. Vous validez, vous retouchez ou vous écartez. Une fois la relance partie, elle a sa ligne dans le journal, avec son résultat.</p>
<h2>Penser à la suite</h2>
<p>Demandez-lui aussi un rappel dans votre agenda, à la date de votre choix, pour vérifier que le paiement est arrivé. S'il manque toujours, revenez dans la conversation et demandez la relance suivante.</p>
`;

/**
 * Les autres phrases du blog que le logiciel dément : [page, début, fin (gardée), texte]. L'onboarding est celui de
 * console/src/lib/clone-premiers-pas.ts ; aucun e-mail ne part sans accord (clone/src/titulaire/moteur.ts, « envois_autonomes »).
 */
const PHRASES = [
  ["blog/creer-son-clone-en-une-conversation/index.html", "<h2>Six questions, une par écran</h2>", "<h2>Le portrait, ligne par ligne</h2>", `<h2>Quelques écrans pour commencer</h2>
<p>Votre clone vous pose ses questions une par une, et vos réponses ne sont pas remplies d'avance.</p>
<ol><li>Que faites-vous dans la vie ? Quelques mots, comme vous le diriez à quelqu'un.</li><li>Quels outils utilisez-vous ? Vous cochez ceux de votre quotidien. Votre clone sait ainsi avec quoi vous travaillez, mais il ne se branche pour l'instant qu'à votre boîte mail et à votre agenda, chez Google ou Microsoft.</li><li>Choisissez votre clone : une mascotte, ou un avatar que vous importez, avec son prénom.</li><li>Que ne doit-il jamais faire seul ? Envoyer un message, payer et supprimer attendent toujours votre accord ; vous ajoutez vos propres limites.</li></ol>
<p>Vos réponses restent dans votre navigateur jusqu'à l'écran suivant. Elles partent alors en une seule fois.</p>
<h2>Ce que vous lui confiez</h2>
<p>L'écran « Que voulez-vous confier ? » propose des tâches tirées de votre métier et de vos outils. Vous corrigez ce qui ne va pas et vous ajoutez ce qui manque.</p>
<p>Le clone se construit ensuite sous vos yeux, étape par étape. Si une étape échoue, « Réessayer » reprend à partir d'elle, sans vous faire répondre une seconde fois.</p>
`],
  ["blog/creer-son-clone-en-une-conversation/index.html", "Les six questions donnent", " un point de départ", "Ces premières réponses donnent"],
  ["blog/vider-sa-boite-mail-sans-y-passer-la-soiree/index.html", ", sauf si vous l'avez laissé faire seul", ".</p>", ""],
  ["blog/regler-ce-que-votre-clone-fait-seul/index.html", "<p>D'autres actions repassent", " en «", "<p>Envoyer un e-mail attend aussi votre accord pour l'instant, même si le domaine est sur « Agir ».</p>\n<p>D'autres actions repassent"],
  ["blog/regler-ce-que-votre-clone-fait-seul/index.html", "Si vous validez sans retouche les réponses à un même genre de mail", ", rien ne vous", "Si vous validez sans retouche le classement de vos mails"],
  ["blog/regler-ce-que-votre-clone-fait-seul/index.html", " Un mail que le clone envoie seul", "</p>", ""],
  ["blog/relire-avant-l-envoi-avec-la-file-a-valider/index.html", "Si les réponses à un même genre de mail passent toutes sans retouche, vous pouvez laisser ce domaine agir seul.", " Si vous corrigez", "Si vos mails sont toujours bien classés, vous pouvez laisser ce domaine agir seul ; les envois, eux, attendent encore votre accord."],
  ["blog/le-journal-note-chaque-action-et-son-resultat/index.html", " Un mail que la tâche a envoyé seule", "</p>", ""],
];

export function sansApplicationsFermees(html, page) {
  if (page.startsWith("blog/")) {
    for (const [ou, debut, fin, texte] of PHRASES) if (ou === page) html = couper(html, debut, fin, page, texte);
    // L'illustration de cet article, partout où elle paraît (sa page, la liste du blog, les articles liés) : une mascotte.
    const image = new RegExp(`<div class="bg-img-in logos"><div class="tuile" style="--tc:#635BFF" role="img" aria-label="Stripe">${SVG}</div><div class="tuile" style="--tc:#2CA01C" role="img" aria-label="QuickBooks">${SVG}</div></div>`, "g");
    const fois = (html.match(image) ?? []).length;
    const attendu = html.split(`href="${page === "blog/index.html" ? "" : "../"}${RELANCE}/"`).length - 1 + (page.includes(RELANCE) ? 1 : 0);
    if (fois !== attendu) throw new Error(`${page} : l'illustration de la relance, ${fois} fois, attendu ${attendu}. La maquette a changé.`);
    html = html.replace(image, '<div class="bg-img-in"><img src="/img/c-nilo.webp" alt=""></div>');
    return page.includes(RELANCE) ? couper(html, '<div class="ba-texte">', "</div>\n</article>", page, ARTICLE_RELANCE) : html;
  }
  const r = (avant, apres, fois = 1) => (html = remplacer(html, avant, apres, fois, page));
  const logo = (couleur) => {
    const m = html.match(new RegExp(`style="--tc:${couleur}[^"]*"[^>]*>(${SVG})`));
    if (!m) throw new Error(`${page} : logo ${couleur} introuvable. La maquette a changé.`);
    return m[1];
  };
  if (page === "prix/index.html") {
    // Le décor : Gmail reste, une case devient Outlook, les autres se vident.
    const fermee = new RegExp(`<div class="px-c app(?: fonce)?" style="--tc:(#[0-9A-Fa-f]{6})">${SVG}</div>`, "g");
    const cases = [...html.matchAll(fermee)].map((m) => m[1]);
    if (cases.length !== html.split('class="px-c app').length - 1 || ["#EA4335", "#4285F4", "#0061FF"].some((c) => !cases.includes(c))) throw new Error(`${page} : le décor a changé (${cases.join(", ")}).`);
    return html.replace(fermee, (tout, c) => (c === "#EA4335" || c === "#4285F4" ? tout : c === "#0061FF" ? `<div class="px-c app" style="${FOND_OUTLOOK}">${LOGO_OUTLOOK}</div>` : '<div class="px-c"></div>'));
  }
  if (page === "index.html") {
    const gmail = logo("#EA4335");
    const agenda = logo("#4285F4");
    // Aucun outil du clone ne remplit un formulaire ni ne lit une comptabilité.
    r('<span class="l">factures, formulaires.</span>', '<span class="l">relances, rappels.</span>');
    // La question « Comment je le crée ? » : l'onboarding ne demande plus les corvées ni l'écriture.
    r("En répondant à six questions&nbsp;: votre métier, ce que vous aimeriez ne plus faire, vos outils, votre façon d'écrire et ce qu'il ne doit jamais faire seul.", "En quelques écrans&nbsp;: votre métier, vos outils, l'apparence de votre clone et ce qu'il ne doit jamais faire seul. Il vous propose ensuite des tâches à lui confier.");
    // Les six tuiles du haut de page.
    let hautes = 0;
    html = html.replace(new RegExp(`<div class="tuile flux-t(?: fonce)?" style="--tc:#[0-9A-F]{6}">${SVG}</div>`, "g"), () => {
      const [fond, dessin] = [["--tc:#EA4335", gmail], [FOND_OUTLOOK, LOGO_OUTLOOK], ["--tc:#4285F4", agenda]][hautes++ % 3];
      return `<div class="tuile flux-t" style="${fond}">${dessin}</div>`;
    });
    if (hautes !== 6) throw new Error(`${page} : ${hautes} tuiles en haut de page, attendu 6. La maquette a changé.`);
    // L'exemple « Workflows » : le clone étiquette un e-mail, il ne range pas de fichier dans Google Drive.
    const drive = new RegExp(`<span class="k-logo" style="--tc:#4285F4">${SVG}</span><span>Classer les pièces<br>reçues</span>`, "g");
    if ((html.match(drive) ?? []).length !== 1) throw new Error(`${page} : la carte « Classer les pièces » a changé.`);
    html = html.replace(drive, () => `<span class="k-logo" style="--tc:#EA4335">${gmail}</span><span>Étiqueter<br>ses e-mails</span>`);
    // La facture en retard : lue dans la boîte mail, pas dans une comptabilité.
    const facture = new RegExp(`<span class="lgo" style="--tc:#2CA01C">${SVG}</span>`, "g");
    if ((html.match(facture) ?? []).length !== 1) throw new Error(`${page} : le logo de la facture a changé.`);
    html = html.replace(facture, () => `<span class="lgo" style="--tc:#EA4335">${gmail}</span>`);
    // « Il agit dans vos comptes » : les tuiles des deux rangées, une par une (le défilement boucle sur quinze, multiple de trois).
    const defile = [["--tc:#EA4335", gmail], ["--tc:#4285F4", agenda], [FOND_OUTLOOK, LOGO_OUTLOOK]];
    let rangees = 0;
    html = html.replace(new RegExp(`(<div class="w1-rangee"[^>]*>)((?:<div class="tuile[^>]*>${SVG}</div>)+)`, "g"), (_, tete, tuiles) => {
      const [combien, decalage] = [tuiles.split('<div class="tuile').length - 1, rangees++];
      return tete + Array.from({ length: combien }, (_, k) => defile[(k + decalage) % 3]).map(([fond, dessin]) => `<div class="tuile" style="${fond}">${dessin}</div>`).join("");
    });
    if (rangees !== 2) throw new Error(`${page} : ${rangees} rangées de tuiles, attendu 2. La maquette a changé.`);
    // La scène « Les plus utilisées » : Notion et Stripe sortent. Reste Google seul, le clone ne branche qu'un fournisseur à la fois.
    for (const c of ["#000000", "#635BFF"]) {
      const petite = new RegExp(`<span class="lgo" style="--tc:${c};width:52px;height:52px;border-radius:14px">${SVG}</span>`, "g");
      if ((html.match(petite) ?? []).length !== 1) throw new Error(`${page} : « Les plus utilisées » a changé.`);
      html = html.replace(petite, "");
    }
    // « En un clic » : deux rangées de trois comptes, chacune deux fois (le défilement boucle sur trois).
    // Le fournisseur sous chaque nom, et non « Connecté » : Google et Microsoft ne se branchent pas ensemble.
    const paire = ([nom, fond, dessin, fournisseur]) => `<div class="a1-paire"><span class="lgo" style="${fond}">${dessin}</span><div class="a1-pilule"><span><span class="a1-nom">${nom}</span><span class="a1-etat">${fournisseur}</span></span></div></div>`;
    const comptes = [["Gmail", "--tc:#EA4335", gmail, "Google"], ["Google Agenda", "--tc:#4285F4", agenda, "Google"], ["Outlook", FOND_OUTLOOK, LOGO_OUTLOOK, "Microsoft"], ["Calendrier Outlook", FOND_OUTLOOK, LOGO_OUTLOOK, "Microsoft"]];
    const rangee = (haut, ordre) => `<div class="a1-rangee" style="top:${haut}">${[...ordre, ...ordre].map((i) => paire(comptes[i])).join("")}</div>`;
    html = couper(html, '<div class="a1-rangee" style="top:96.5px">', '<div class="a1-rangee" style="top:204px">', page, `${rangee("96.5px", [0, 1, 2])}\n        `);
    html = couper(html, '<div class="a1-rangee" style="top:204px">', "\n      </div></div>\n    </article>", page, rangee("204px", [3, 0, 1]));
    // « Par sa clé » et « Lecture seule » (Stripe) : une seule carte reste.
    r('id="pile-apps" style="--n:3"', 'id="pile-apps" style="--n:1"');
    const i = html.indexOf('id="pile-apps"');
    const fin = "</article>";
    const premiere = html.indexOf(fin, i) + fin.length;
    const derniere = html.lastIndexOf(fin, html.indexOf("</section>", i)) + fin.length;
    const retire = html.slice(premiere, derniere);
    if (i < 0 || retire.split(fin).length !== 3 || !retire.includes("Par sa clé") || !retire.includes("Lecture seule")) throw new Error(`${page} : les cartes des applications ont changé.`);
    html = html.slice(0, premiere) + html.slice(derniere);
    // Le bandeau et sa liste.
    r('<span class="persp-in">1 800+ applications</span>', '<span class="persp-in">Google ou&nbsp;Microsoft</span>');
    const tuile = ([nom, fond, dessin], double) => `<div class="tuile" style="${fond}" ${double ? 'aria-hidden="true" data-double="1"' : `role="img" aria-label="${nom}"`}>${dessin}</div>`;
    // Douze tuiles, puis les mêmes en double, comme la maquette ; les répétitions ne sont pas lues à voix haute.
    const bande = (sens, ordre, lues) => `<div class="rangee" data-sens="${sens}">${Array.from({ length: 24 }, (_, k) => tuile(comptes[ordre[k % 4]], !(lues && k < 4)).replace(k < 12 ? ' data-double="1"' : "\0", "")).join("")}</div>`;
    html = couper(html, '<div class="rangee" data-sens="-1">', '\n  </div>\n  <ul class="atouts"', page, `${bande(-1, [0, 2, 1, 3], true)}\n    ${bande(1, [3, 1, 2, 0], false)}`);
    html = couper(html, '<ul class="atouts" data-io="atouts">', "</ul>", page, '<ul class="atouts" data-io="atouts">\n    <li style="--delay:0s"><i class="fa-solid fa-envelope"></i>Votre boîte mail,</li>\n    <li style="--delay:.05s"><i class="fa-solid fa-calendar-days"></i>votre agenda.</li>\n  ');
    return html;
  }
  if (page !== "integrations/index.html") return html;
  const dessins = { Gmail: ["#EA4335", logo("#EA4335")], "Google Calendar": ["#4285F4", logo("#4285F4")] };
  const tuile = (nom) => (nom === "Outlook" ? `<div class="tuile" style="${FOND_OUTLOOK}" role="img" aria-label="Outlook">${LOGO_OUTLOOK}</div>` : `<div class="tuile" style="--tc:${dessins[nom][0]}" role="img" aria-label="${nom}">${dessins[nom][1]}</div>`);
  // Les familles « Documents et projets » et « Clients et argent », leurs listes, et les trois raccourcis du haut.
  html = couper(html, '<section class="ig-fam" id="documents"', '<section class="ig-appel">', page);
  html = couper(html, '<section class="ig-familles"', '<section class="ig-fam" id="messagerie"', page);
  r("Toutes vos applications, un&nbsp;seul&nbsp;clone", "Votre boîte mail et&nbsp;votre&nbsp;agenda, un&nbsp;seul&nbsp;clone");
  r("Votre clone lit, range, prépare et relance dans les outils que vous utilisez déjà.", "Votre clone lit vos e-mails, prépare vos réponses et tient votre&nbsp;agenda.");
  // Le clone ne crée pas de lien de visio.
  r("<h4>La visio</h4><p>Le lien de la réunion part avec l'invitation.</p>", "<h4>Google ou Microsoft</h4><p>Vous branchez votre boîte et votre agenda chez l'un ou chez&nbsp;l'autre.</p>");
  html = couper(html, '<div class="v-apps">', "\n        </div>\n      </div>\n      <div class=\"ig-texte\"><h4>Google ou Microsoft", page, `<div class="v-apps">${tuile("Gmail")}${tuile("Outlook")}</div>`);
  html = couper(html, '<div class="ig-app"><div class="tuile" style="--tc:#006BFF"', "\n  </div>\n</section>", page, `<div class="ig-app">${tuile("Outlook")}<h4>Outlook</h4><p>Messagerie</p></div>\n    <div class="ig-app">${tuile("Outlook")}<h4>Calendrier Outlook</h4><p>Agenda</p></div>`);
  r("<p>Une application vous manque&nbsp;?</p>", "<p>Les autres applications ne sont pas encore ouvertes.<br>Laquelle vous&nbsp;manque&nbsp;?</p>");
  // Le décor du haut : chaque tuile est reconnue, sinon la reprise s'arrête.
  const connues = ["Outlook", ...Object.keys(dessins), ...Object.keys(REMPLACANTES), ...VIDES];
  return html.replace(new RegExp(`<div class="tuile[^>]*>(?:${SVG}|<img[^>]*>)</div>`, "g"), (tout) => {
    const nom = tout.match(/ aria-label="([^"]+)"/)?.[1];
    if (!connues.includes(nom)) throw new Error(`${page} : application inconnue, « ${nom} ». La maquette a changé.`);
    return nom === "Outlook" || dessins[nom] ? tout : REMPLACANTES[nom] ? tuile(REMPLACANTES[nom]) : "";
  });
}

/** L'envoi du formulaire de contact : dans la maquette, rien ne part. « Envoyé » seulement après une réponse réussie. */
const ENVOI_MAQUETTE = /var form = \$\("#form"\);\s*if \(form\) form\.addEventListener\("submit", function\(e\) \{[\s\S]*?\n  \}\);/;
const ENVOI = `var form = $("#form");
  if (form) form.addEventListener("submit", function(e) {
    e.preventDefault();
    var b = $('button[type="submit"]', form), ok = $("#envoi-ok"), err = $("#envoi-err");
    var champs = Object.fromEntries(new FormData(form));
    var code = $(".ct-tel-code", form);
    if (champs.telephone && code && !/^\\s*(\\+|00)/.test(champs.telephone)) champs.telephone = code.textContent + " " + champs.telephone;
    b.disabled = true;
    err.hidden = true;
    ok.textContent = "";
    return fetch(form.getAttribute("action"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(champs) }).then(function(r) {
      if (!r.ok) throw new Error(String(r.status));
      b.innerHTML = '<i class="fa-solid fa-check" aria-hidden="true"></i>Envoyé';
      ok.textContent = "Envoyé";
    }).catch(function() {
      b.disabled = false;
      err.hidden = false;
    });
  });`;

/** Le réglage « réduire les animations » de l'appareil : la maquette ne le suit que par « ?rm », pour ses captures. */
const CALME = "if (/[?&]rm\\b/.test(location.search))";
const CALME_SUIVI = 'if (/[?&]rm\\b/.test(location.search) || matchMedia("(prefers-reduced-motion: reduce)").matches)';

/** Sans JavaScript : les réponses des questions restent lisibles. */
const SANS_SCRIPT = "html:not(.js) .q-rep {\n  height: auto;\n}";

const css = (c) => transformSync(c, { loader: "css", legalComments: "none" }).code;
const js = (c) => transformSync(c, { loader: "js", legalComments: "none", charset: "utf8" }).code;

/** Une image écrite dans la page devient un fichier de public/img/. */
function image(nom, base64) {
  const f = join(PUBLIC, "img", nom);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, Buffer.from(base64, "base64"));
}

/** Les liens communs à toutes les pages, selon la profondeur (« ../ » autant de fois qu'il faut). */
function commun(html, page) {
  const r = "../".repeat(page.split("/").length - 1);
  html = html
    .replaceAll('<a class="btn" href="#">Créer mon clone</a>', `<a class="btn" href="${INSCRIPTION}">Créer mon clone</a>`)
    .replace(/<li><a href="[^"]*support\/"><span>Support<\/span><\/a><\/li>/g, "");
  for (const [nom, lien] of [["Conditions", "conditions"], ["Confidentialité", "confidentialite"], ["Cookies", "cookies"], ["Mentions légales", "mentions-legales"]]) {
    html = remplacer(html, `<a href="#"><span>${nom}</span></a>`, `<a href="${r}${lien}/"><span>${nom}</span></a>`, 1, page);
  }
  // « Entreprises », juste avant « Prix » : en-tête, menu du téléphone et pied.
  const prix = page === "prix/index.html" ? "./" : `${r}prix/`;
  const actif = prix === "./" ? ' class="actif" aria-current="page"' : "";
  html = remplacer(html, `<a${actif} href="${prix}">Prix</a>`, `<a href="${r}entreprises/">Entreprises</a>\n      <a${actif} href="${prix}">Prix</a>`, 1, `${page}, en-tête`);
  html = remplacer(html, `<a${actif} href="${prix}">Prix<i`, `<a href="${r}entreprises/">Entreprises<i class="fa-solid fa-chevron-right"></i></a>\n  <a${actif} href="${prix}">Prix<i`, 1, `${page}, menu`);
  return remplacer(html, `<li><a href="${prix}"><span>Prix</span></a></li>`, `<li><a href="${r}entreprises/"><span>Entreprises</span></a></li><li><a href="${prix}"><span>Prix</span></a></li>`, 1, `${page}, pied`);
}

const attribut = (t) => t.replaceAll("&", "&amp;").replaceAll('"', "&quot;");

function tete(html, titre, description) {
  html = html.replace(/<title>[^<]*<\/title>/, () => `<title>${titre}</title>`);
  html = html.replace(/<meta name="(claude:search|description)"[^>]*>\n?/g, "");
  return html.replace("</title>", () => `</title>\n<meta name="description" content="${attribut(description)}">`);
}

const propre = (html) =>
  html
    .replace(/<style>([\s\S]*?)<\/style>/g, (_, c) => `<style>\n${css(c)}</style>`)
    .replace(/<script>([\s\S]*?)<\/script\b[^>]*>/gi, (_, c) => `<script>\n${js(c)}</script>`)
    .split(/<!--[\s\S]*?--!?>/).join("")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{2,}/g, "\n");

function reprendre(source, page) {
  let html = readFileSync(join(source, page), "utf8");
  // Les images écrites dans la page : les cinq mascottes, et les icônes du catalogue.
  html = html.replace(/"([\w-]+)":\s*"data:image\/webp;base64,([A-Za-z0-9+/=]+)"/g, (_, nom, b64) => {
    const fichier = nom.startsWith("c-") ? `${nom}.webp` : `catalogue/${nom}.webp`;
    image(fichier, b64);
    return `"${nom}":"/img/${fichier}"`;
  });
  html = html.replace(/<script>\(function\(\)\{var I=\{[\s\S]*?<\/script>/, "");
  html = html.replace(/<img data-img="([\w-]+)"/g, (_, n) => `<img src="/img/${n}.webp"`);
  if (page === "specialistes/index.html") {
    html = html.replace(/var IC=\{[\s\S]*?\};\s*document\.querySelectorAll\('img\[data-ic\]'\)\.forEach\([\s\S]*?\}\);/, "");
    html = html.replace(/<img([^>]*?) data-ic="([\w-]+)"/g, (_, a, n) => `<img${a} src="/img/catalogue/${n}.webp" loading="lazy"`);
  }
  // Ce que la maquette charge chez un tiers : servi d'ici.
  html = html.replace(/<link[^>]+(fonts\.googleapis\.com|fonts\.gstatic\.com)[^>]*>\n?/g, "");
  html = html.replace(/<link[^>]+font-awesome[^>]+>/, ['<link rel="stylesheet" href="/polices/poppins.css">', '<link rel="stylesheet" href="/tiers/icones/css/fontawesome.min.css">', '<link rel="stylesheet" href="/tiers/icones/css/solid.min.css">', '<link rel="stylesheet" href="/tiers/icones/css/regular.min.css">'].join("\n"));
  html = html.replace(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/lenis[^"]*"><\/script>/, '<script src="/tiers/lenis.min.js"></script>');
  // Un script après la fin de la page y rentre.
  const [corps, reste = ""] = html.split("</body>");
  html = `${corps}${reste.replace("</html>", "").trim()}\n</body>\n</html>\n`;

  for (const [question, r] of REPONSES[page] ?? []) {
    const i = html.indexOf(question);
    const j = html.indexOf("[à fournir]", i);
    if (i < 0 || j < 0 || j - i > 600) throw new Error(`${page} : question introuvable, « ${question} »`);
    html = html.slice(0, j) + r + html.slice(j + "[à fournir]".length);
  }
  for (const [avant, apres, fois] of CORRECTIONS[page] ?? []) html = remplacer(html, avant, apres, fois, page);
  if (page === "prix/index.html") html = html.replace(REFLEXION, "");
  html = sansApplicationsFermees(html, page);
  html = commun(html, page);
  const titre = html.match(/<title>([^<]*)<\/title>/)[1];
  const premier = html.match(/<main>[\s\S]*?<p class="[^"]*(?:chapeau|desc)[^"]*"[^>]*>([\s\S]*?)<\/p>/)?.[1].split(/<[^>]+>/).join("").replaceAll("&nbsp;", "\u00a0").trim();
  const [t, d] = VITRINE[page] ?? [titre.replace(/, Blog MEGGA Agent, maquette$/, " | MEGGA"), premier];
  if (!d) throw new Error(`${page} : pas de description`);
  html = remplacer(propre(tete(html, t, d)), CALME, CALME_SUIVI, 1, page).replace("</style>", `${SANS_SCRIPT}\n</style>`);
  if (page === "contact/index.html") {
    // La liste se ferme et se cache : le clavier revient à son bouton.
    html = remplacer(html, "      fermerListe();\n    });\n  });", '      fermerListe();\n      if (x.getAttribute("role") === "option") listeBtn.focus();\n    });\n  });', 1, page);
    if (!ENVOI_MAQUETTE.test(html)) throw new Error("contact : l'envoi de la maquette est introuvable");
    html = html.replace(ENVOI_MAQUETTE, () => ENVOI);
  }
  return html;
}

/**
 * Une page Entreprises : la tête, l'en-tête, le pied et les styles communs de la page Prix ; son contenu, ses styles et son
 * script viennent de pages/. Rend le HTML, sans rien écrire (les essais comparent avec public/).
 */
export function composer(page) {
  const gabarit = readFileSync(join(PUBLIC, "prix/index.html"), "utf8");
  const source = readFileSync(join(ICI, "pages", ENTREPRISES[page]), "utf8");
  const bloc = (nom) => source.match(new RegExp(`<${nom}>([\\s\\S]*?)</${nom}>`))?.[1] ?? "";
  const r = "../".repeat(page.split("/").length - 1);
  let html = gabarit;
  const styles = [...html.matchAll(/<style>[\s\S]*?<\/style>/g)].map((m) => m[0]);
  // Les styles d'autres pages de la vitrine, quand la page les demande (<reprend>integrations contact</reprend>).
  const repris = bloc("reprend").split(/\s+/).filter(Boolean).flatMap((nom) => [...readFileSync(join(PUBLIC, nom, "index.html"), "utf8").matchAll(/<style>[\s\S]*?<\/style>/g)].slice(1).map((m) => m[0]));
  html = html.replace(styles[1], () => [styles[1], ...repris, `<style>${bloc("style")}</style>`].join("\n"));
  html = html.replace(/<main>[\s\S]*?<\/main>/, () => `<main>${bloc("main")}</main>`);
  // Le script de la page : la partie commune (défilement, menu, en-tête, pied), et le sien.
  const commun = readFileSync(join(ICI, "pages", "commun.js"), "utf8");
  html = html.replace(/<script>(?![\s\S]*<script>)[\s\S]*?<\/script>/, () => `<script>${commun}</script>${bloc("script") ? `\n<script>${bloc("script")}</script>` : ""}`);
  html = html.replaceAll('href="../', `href="${r}`);
  html = html.replaceAll(' class="actif" aria-current="page" href="./"', ` href="${r}prix/"`).replaceAll('href="./"><span>Prix', `href="${r}prix/"><span>Prix`);
  html = html.replaceAll(`<a href="${r}entreprises/">Entreprises`, `<a class="actif"${page === "entreprises/index.html" ? ' aria-current="page"' : ""} href="${r}entreprises/">Entreprises`);
  return propre(tete(html, bloc("title"), bloc("description")));
}

/** Les adresses du site, pour les moteurs de recherche. */
function planDuSite() {
  const pages = [...PAGES, ...FICHIERS.filter((f) => f.endsWith("/index.html"))];
  const adresses = [...new Set(pages)].map((p) => `${SITE}/${p.replace(/index\.html$/, "")}`).sort();
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${adresses.map((a) => `<url><loc>${a}</loc></url>`).join("\n")}\n</urlset>\n`;
}

function principal() {
  const source = process.argv[2];
  const ecrire = (page, html) => {
    mkdirSync(dirname(join(PUBLIC, page)), { recursive: true });
    writeFileSync(join(PUBLIC, page), html);
  };
  if (source) for (const page of Object.keys(VITRINE)) ecrire(page, reprendre(source, page));
  for (const page of Object.keys(ENTREPRISES)) ecrire(page, composer(page));
  writeFileSync(join(PUBLIC, "sitemap.xml"), planDuSite());
  const defauts = PAGES.flatMap((f) => defautsDe(f, readFileSync(join(PUBLIC, f), "utf8")));
  const empreintes = empreintesPubliques(PUBLIC);
  if (defauts.length) {
    console.error(`à corriger :\n${defauts.join("\n")}`);
    process.exit(1);
  }
  writeFileSync(join(ICI, "empreintes.json"), `${JSON.stringify(empreintes, null, 2)}\n`);
  console.log(`${PAGES.length} pages, ${empreintes.length} scripts autorisés.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) principal();
