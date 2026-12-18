// Le service de fiche PDF de l'image : l'agent (packs/immobilier/fiche.py) l'appelle comme un processus.
// Il lit sur l'entrée une demande JSON et écrit le PDF sur la sortie ; une erreur sur la sortie d'erreur.
//
// La fiche se compose par Typst (typst/pdf.mjs) depuis le 16.12.2026, sauf en arabe (pdf.js, voir plus bas).
// MEGGA_FICHE_MOTEUR=pdfme la rend toute à l'ancien compositeur (pdf.js), pour revenir en arrière sans changer de code.
// Avec pdfme, un PNG dont les données sont coupées mais qui garde sa fin (IEND) le fait tourner jusqu'au délai de l'agent
// (90 s, relecture du 16.12.2026) : l'agent ne lui envoie plus de PNG (packs/immobilier/fiche.py, preparer_photos les
// réencode tous en JPEG dans le processus à part).
// Typst rend en plus, dans son bilan, la carte des pages (`carte`, `hauteur_utile`) que le contrôle avant envoi lit ;
// le bilan dit le moteur (`moteur`).
//
//   { "modele": "four-seasons-properties", "fiche": {…}, "photos": ["<base64>", …],
//     "version": "marque" | "anonyme", "sans_prix": false, "serif": "instrument", "marque": "Nom de l'agence" }
//
// La description est une liste de blocs : un texte (un paragraphe), ["titre", texte], ["liste", [textes]], et depuis le
// 16.12.2026 ["saut"] (un saut de page), ["details"] et ["equipements"] (la place du tableau des détails et celle des
// équipements, une fois chacun au plus ; sans eux, après le texte). Le contact reste le dernier.
//
// Composée, la fiche laisse en dernière ligne de la sortie d'erreur son bilan, { "photos": <photos posées>, … } : une
// photo illisible est sautée, et l'agent le dit (relecture du 27.11.2026) ; le reste du bilan (les textes attendus,
// le nombre d'images, les pieds de page) sert au contrôle avant envoi (packs/immobilier/fiche.py, 10.12.2026).
// Une fiche qui ne peut pas tenir sans rien couper n'est pas composée : « fiche intenable : <constat> : <consigne> »,
// puis, en dernière ligne, { "constat": <constat> }.
//
// Rien ne sort du conteneur : ni réseau, ni fichier. Le modèle choisit les polices et le logo
// (modeles/<modèle>/ressources.js), la mise en page est la même pour tous.

const MODELE = /^[a-z0-9][a-z0-9-]{0,62}$/;

async function lireEntree() {
  const morceaux = [];
  for await (const m of process.stdin) morceaux.push(m);
  return JSON.parse(Buffer.concat(morceaux).toString("utf8"));
}

try {
  const d = await lireEntree();
  if (!MODELE.test(String(d.modele ?? ""))) throw new Error("modèle de fiche");
  const ressources = await import(new URL(`../modeles/${d.modele}/ressources.js`, import.meta.url));
  const photos = (d.photos ?? []).map((b) => new Uint8Array(Buffer.from(String(b), "base64")));
  const bilan = { photos: 0 };
  // Une fiche en arabe reste à pdfme : Typst la dessine, mais son texte, une fois extrait du PDF, a ses lettres dans le
  // désordre et des lettres en trop (les points de Noto Sans Arabic, dessinés à part, y portent la lettre) ; le contrôle
  // avant envoi la refuserait.
  // Seuls les textes que la fiche imprime comptent (une référence ou un nom de photo en arabe ne l'envoie pas à pdfme).
  const { EN_ARABE, FLUX_MAX, elementsDuTexte, ordreDuTexte, textesAttendus, tropDElements, tropDeTexte } = await import("./typst/commun.mjs");
  // Les blocs de la description d'abord : un bloc inconnu, ou un marqueur de place en double, est refusé clairement
  // (FicheIntenable), pour les deux moteurs.
  ordreDuTexte(d.fiche ?? {});
  let imprimes;
  let trop = null;
  try {
    imprimes = textesAttendus(d.fiche ?? {}, { marque: d.version !== "anonyme" }).join(" ");
    // La taille des textes, bornée avant de choisir le moteur : pour pdfme comme pour Typst (relecture du 16.12.2026).
    trop = tropDeTexte(d.fiche ?? {}, { marque: d.version !== "anonyme" });
  } catch {
    imprimes = JSON.stringify(d.fiche ?? {}); // une fiche mal formée : le compositeur le dira
  }
  if (trop) throw trop;
  const moteur = process.env.MEGGA_FICHE_MOTEUR === "pdfme" || EN_ARABE.test(imprimes) ? "pdfme" : "typst";
  bilan.moteur = moteur;
  // Le plafond des éléments du texte, sauts compris : Typst le vérifie sur son flux (typst/pdf.mjs), pdfme ici
  // (relecture du 16.12.2026 : 1 000 paragraphes arabes suivis d'un saut faisaient 1 002 pages).
  if (moteur === "pdfme") {
    const fiche = d.sans_prix ? (await import("./sansprix.js")).ficheSansPrix(d.fiche ?? {}) : d.fiche ?? {};
    const n = elementsDuTexte(fiche, { marque: d.version !== "anonyme" });
    if (n > FLUX_MAX) throw tropDElements(n);
  }
  const composer = moteur === "pdfme"
    ? (await import("./pdf.js")).composerFiche
    : (await import("./typst/pdf.mjs")).composerFicheTypst;
  const octets = await composer(d.fiche, photos, {
    version: d.version === "anonyme" ? "anonyme" : "marque",
    sansPrix: Boolean(d.sans_prix),
    serif: d.serif === "gambetta" ? "gambetta" : "instrument",
    ressources,
    bilan,
    marque: String(d.marque ?? ""),
  });
  process.stdout.write(Buffer.from(octets));
  process.stderr.write(`\n${JSON.stringify(bilan)}\n`);
} catch (e) {
  // FicheIntenable, de l'un ou l'autre compositeur (chacun a la sienne) : un constat et une consigne.
  if (e instanceof Error && typeof e.constat === "string") {
    // Le message entier pour l'agent, puis, en dernière ligne, le constat seul (ce que le courtier peut lire).
    process.stderr.write(`fiche intenable : ${String(e.message).slice(0, 500)}\n${JSON.stringify({ constat: String(e.constat).slice(0, 500) })}\n`);
  } else {
    process.stderr.write(String(e?.message ?? e).slice(0, 500));
  }
  process.exitCode = 1;
}
