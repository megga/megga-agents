// La fiche PDF d'une annonce, composée par Typst : le même modèle que ../pdf.js (pdfme), sans saut de page forcé.
//
//   page 1     la photo de couverture, l'adresse en petites capitales, le titre, les chiffres clés, le prix
//   ensuite    l'accroche et la description, puis le tableau des détails, les équipements et, en version de marque,
//              le contact, à la suite, tant qu'ils tiennent sur la page ; la description peut placer les détails et les
//              équipements ailleurs, et demander un saut de page (pdf.mjs, depuis le 16.12.2026)
//   enfin      les photos, deux par page
//
// Les textes n'entrent jamais dans ce gabarit comme du balisage : pdf.mjs les écrit dans /donnees.json, que le gabarit
// lit avec json() et pose comme des chaînes. Les photos sont des fichiers virtuels (/photos/<n>.<jpg|png>), le logo
// aussi (/logo-photo.svg, /logo-blanc.svg).
//
// Les mesures sont celles de ../pdf.js, en points. Une ligne de texte va de « 1em » au-dessus de sa ligne de base
// jusqu'à sa ligne de base (top-edge, bottom-edge) : l'écart entre deux lignes de base est la taille plus l'interligne
// (leading), et l'écart entre deux blocs se compte de ligne de base à ligne de base, comme dans ../pdf.js.

#let d = json("/donnees.json")

#let W = 595.28pt
#let H = 841.89pt
#let M = 42pt
// La première ligne de texte d'une page a sa ligne de base à 56 points du haut ; la dernière à 79 points du bas au plus
// (../pdf.js : le texte s'arrête à 76 points du bas, et sa boîte descend de 3 points sous la ligne de base).
#let HAUT = 56pt - 9.4pt
#let BAS = 79pt
#let UTILE = H - HAUT - BAS
#let PHOTO_MIN = 240pt

#let nuit = rgb("#0c1836")
#let texte-c = rgb("#3d3d48")
#let fonce = rgb("#2a2a33")
#let gris = rgb("#8a8a96")
#let filet-c = rgb("#e6e1da")

#let T = d.typo
#let pt(x) = x * 1pt

// Les chaînes de polices de ../pdf.js : un caractère qu'une police n'a pas prend la suivante.
#let F-texte = ("Poppins", "Gambetta", "Noto Sans Arabic")
#let F-titre = if d.serif == "instrument" { ("Instrument Serif", "Gambetta", "Poppins", "Noto Sans Arabic") } else { ("Gambetta", "Poppins", "Noto Sans Arabic") }

#let ARABE = regex("[\u{0600}-\u{06FF}\u{0750}-\u{077F}\u{08A0}-\u{08FF}\u{FB50}-\u{FDFF}\u{FE70}-\u{FEFC}]")
#let sens(s) = if s.contains(ARABE) { right } else { left }

// Ce qui ne peut pas tenir : pdf.mjs reconnaît le préfixe et en fait une FicheIntenable.
#let intenable(constat, consigne) = panic("FICHE-INTENABLE§" + constat + "§" + consigne)

// Un mot plus large que sa place (une adresse e-mail, un lien, une suite de lettres collées) se coupe entre deux
// lettres, là où la ligne s'arrête, comme ../pdf.js le fait : sinon il sortirait de la page. Seuls les mots qui ne
// tiennent pas reçoivent ces points de coupure ; un mot que sa longueur suffit à faire tenir (1,5 em par lettre au plus)
// ne se mesure pas. Le point de coupure est une espace de taille nulle : avec une espace sans chasse (U+200B), Typst
// remplissait chaque ligne d'une lettre de trop, qui sortait de la marge (relecture du 16.12.2026). Elle ne se lit pas
// dans le texte du PDF.
#let coupure = text(size: 0pt, " ")
#let coupable(t, largeur) = context {
  let borne = 1.5 * text.size + calc.max(0pt, text.tracking)
  t.split(" ").map(m => {
    let lettres = m.clusters()
    if lettres.len() * borne <= largeur or measure(m).width <= largeur { m } else { lettres.join(coupure) }
  }).join(" ")
}

#set document(title: d.titre_document, author: if d.auteur == none { () } else { d.auteur }, date: none)
#set text(font: F-texte, size: 9.4pt, fill: texte-c, top-edge: 1em, bottom-edge: "baseline", hyphenate: false, lang: d.langue, fallback: false, ligatures: true)
#set par(spacing: 0pt, leading: 5.6pt, justify: false)
#set block(spacing: 0pt)

// Les pieds de page, hors couverture : le numéro de la page dans la fiche (« 02 ») et, en version de marque, la marque.
// Posés dans le fond de la page, ils sont écrits avant le texte (le contrôle avant envoi les lit en premier).
#let pied = context {
  let n = here().page()
  if n > 1 {
    let num = if n < 10 { "0" + str(n) } else { str(n) }
    place(top + left, dx: M, dy: H - 30pt - 6.5pt, box(width: W - 2 * M, {
      set text(font: F-texte, weight: 500, fill: gris)
      align(right, text(size: 6.5pt, num))
      if d.pied_marque != "" { place(top + left, dy: 0.5pt, text(size: 6pt, tracking: 1.6pt, d.pied_marque)) }
    }))
  }
}
#set page(width: W, height: H, background: pied)

// ── La couverture ─────────────────────────────────────────
#let ligne-filet(e: 0.6pt) = line(length: 100%, stroke: e + filet-c)

#let titre-couv = par(leading: pt(T.interligne - T.titre), text(font: F-titre, size: pt(T.titre), fill: nuit, coupable(d.titre, W - 2 * M)))

#let case-libelle(c, l) = par(leading: 1.6pt, text(font: F-texte, weight: 500, size: 5.4pt, fill: gris, tracking: 0.8pt, coupable(c.libelle, l)))
#let case-valeur(c, l) = par(leading: pt(T.chiffre * 0.05), {
  text(font: F-titre, size: pt(T.chiffre), fill: nuit, coupable(c.nombre, l))
  if c.unite != "" { h(3pt); text(font: F-texte, size: 7.5pt, fill: nuit, coupable(c.unite, l)) }
})

// Quatre chiffres par rangée au plus, les rangées équilibrées, sur une même grille ; un filet vertical entre deux cases.
// Chaque case porte son libellé puis sa valeur (le contrôle avant envoi lit « CHAMBRES 5 » d'un tenant) ; les libellés
// d'une rangée prennent la hauteur du plus long, pour que les valeurs restent alignées.
#let rangee(cases, par-rangee, colonne) = context {
  let k = cases.len()
  let largeur(x) = colonne - (if x > 0 { 14pt } else { 0pt }) - (if x < par-rangee - 1 { 8pt } else { 0pt })
  let h-libelle = calc.max(..cases.enumerate().map(((x, c)) => measure(block(width: largeur(x), case-libelle(c, largeur(x)))).height))
  grid(
    columns: (colonne,) * k,
    stroke: (x, y) => if x > 0 { (left: 0.6pt + filet-c) },
    inset: (x, y) => (
      left: if x > 0 { 14pt } else { 0pt },
      right: if x < par-rangee - 1 { 8pt } else { 0pt },
      top: 2.6pt,
      bottom: 10pt,
    ),
    ..cases.enumerate().map(((x, c)) => {
      block(height: h-libelle, case-libelle(c, largeur(x)))
      v(7pt)
      case-valeur(c, largeur(x))
    }),
  )
}

#let rangees = {
  let n = d.chiffres.len()
  if n == 0 { () } else {
    let r = calc.ceil(n / 4)
    let par-rangee = calc.ceil(n / r)
    let colonne = (W - 2 * M) / par-rangee
    range(r).map(i => rangee(d.chiffres.slice(i * par-rangee, calc.min(n, (i + 1) * par-rangee)), par-rangee, colonne))
  }
}

#let panneau = block(width: W - 2 * M, {
  v(60pt - pt(T.titre))
  if d.titre != "" { titre-couv } else { v(pt(T.titre) - 33pt) }
  let rs = rangees
  if rs.len() > 0 {
    v(27pt)
    for (i, r) in rs.enumerate() {
      if i > 0 { v(12pt) }
      r
    }
    v(10pt)
  } else {
    v(25pt)
  }
  ligne-filet()
  v(8pt)
  if d.prix != "" {
    align(right, par(leading: pt(T.prix * 0.1), text(font: F-titre, style: if d.serif == "instrument" { "italic" } else { "normal" }, size: pt(T.prix), fill: nuit, coupable(d.prix, W - 2 * M))))
  } else { v(pt(T.prix)) }
  v(44pt)
})

// L'adresse, et la mention confidentielle au-dessus : la dernière ligne de l'adresse a sa ligne de base à 26 points du
// bas de la photo, celle de la mention 14 points au-dessus de la première ligne de l'adresse. Posées dans cet ordre,
// l'adresse d'abord, comme ../pdf.js (le contrôle avant envoi les lit dans cet ordre).
#let petites-capitales(t, opacite: 0%) = block(width: W - 2 * M, par(leading: 9pt - 6.6pt,
  text(font: F-texte, weight: 500, size: 6.6pt, fill: white.transparentize(opacite), tracking: 1.4pt, coupable(t, W - 2 * M))))

#page(margin: 0pt, context {
  let h-panneau = measure(panneau).height
  let h-photo = H - h-panneau
  if h-photo < PHOTO_MIN {
    let n = calc.round((measure(block(width: W - 2 * M, titre-couv)).height - pt(T.titre)) / pt(T.interligne)) + 1
    intenable("la couverture ne tient pas sur une page (titre de " + str(n) + " lignes, " + str(d.chiffres.len()) + " chiffres)", "raccourcis le titre ou passe des chiffres dans les détails")
  }
  block(width: W, height: h-photo, clip: true, {
    if d.couverture != none {
      image(d.couverture, width: W, height: h-photo, fit: "cover")
    } else {
      rect(width: W, height: h-photo, fill: nuit)
    }
    // Un voile sombre en bas de la photo, où se lit l'adresse ; en haut aussi, sous le logo.
    place(bottom + left, rect(width: W, height: 160pt, fill: gradient.linear(black.transparentize(100%), black.transparentize(52%), dir: ttb)))
    if d.marque {
      place(top + left, rect(width: W, height: 120pt, fill: gradient.linear(black.transparentize(52%), black.transparentize(100%), dir: ttb)))
      place(top + left, dx: M, dy: 36pt, image("/logo-photo.svg", height: 15pt))
    }
    let adresse = petites-capitales(d.adresse)
    let h-adresse = if d.adresse != "" { measure(adresse).height } else { 6.6pt }
    if d.adresse != "" { place(bottom + left, dx: M, dy: -26pt, adresse) }
    if d.confidentiel != "" {
      place(bottom + left, dx: M, dy: -(26pt + h-adresse - 6.6pt + 14pt), petites-capitales(d.confidentiel, opacite: 15%))
    }
  })
  pad(x: M, panneau)
})

// ── Le texte, qui coule de page en page ───────────────────
// Chaque élément dit où commence sa boîte par rapport à la ligne de base « suivante » de ../pdf.js (debut) et où tombe
// cette ligne après lui (fin) : l'écart entre deux éléments est la fin du premier plus le début du second. L'écart
// s'efface en haut d'une page (weak).

// Un bloc insécable plus haut que la page ne peut pas tenir.
#let insecable(extrait, corps) = context {
  if measure(block(width: W - 2 * M, corps)).height > UTILE {
    intenable("un bloc de la fiche est plus haut qu'une page (« " + extrait + " »)", "raccourcis-le")
  }
  corps
}

#let paragraphe(s, largeur) = align(sens(s), par(coupable(s, largeur)))

// La carte des pages (le bilan du service) : chaque élément du flux note où il commence et où il finit, sa page et la
// hauteur (y, depuis le haut de la page) ; pdf.mjs les relit (query) et en fait, page par page, la liste des blocs.
#let repere(carte, bord, ecart: none) = context [#metadata((carte: carte, bord: bord, page: here().page(), y: here().position().y / 1pt, ecart: ecart))<carte>]

// Un paragraphe ou une puce ne se coupe pas d'une page à l'autre : s'il ne tient pas dans la place qui reste, il passe
// entier en haut de la page suivante, avec son intertitre, qui le suit (décision du 17.12.2026 : l'éditeur de la fiche
// montre les pages de la carte, où un paragraphe est un seul élément). `tete` : les intertitres qui le précèdent, avec
// l'écart qui suit chacun ; ils passent avec lui, et la page doit les porter ensemble.
//
// Seul un texte plus haut qu'une page (avec ses intertitres) se coupe encore, et jamais une ou deux lignes seules en haut
// d'une page. Une ligne de texte prend 9,4 points (de « 1em » à la ligne de base), et les lignes se suivent tous les 15
// points. Le texte sait où il commence (son ancre) : il en déduit les lignes de sa première page, puis celles de sa
// dernière, les pages d'entre elles pleines. Si la dernière n'en porterait qu'une ou deux, il se coupe trois lignes avant
// la fin, à la fin d'une ligne (le texte se coupe sans justification, ligne après ligne : les premiers mots, mesurés
// seuls, se coupent comme dans le paragraphe entier), et la suite part sur la page suivante.
#let LIGNE = 9.4pt
#let PAS = 15pt
#let lignes-de(largeur, corps) = calc.round((measure(block(width: largeur, corps)).height - LIGNE) / PAS) + 1
// Les lignes qui tiennent sur la page sous `y`, le haut de la première (depuis le haut de la page).
#let lignes-sous(y) = calc.floor((H - BAS - y - LIGNE) / PAS + 0.01) + 1
#let hauteur-tete(tete) = tete.map(t => measure(block(width: W - 2 * M, t.corps)).height + t.ecart).sum(default: 0pt)
#let trop-haut(largeur, corps, tete) = measure(block(width: largeur, corps)).height + hauteur-tete(tete) > UTILE
// La place où l'élément commence se lit sur une ancre posée avant lui, dans un bloc de hauteur nulle, jamais sur
// lui-même : l'élément repoussé à la page suivante ne déplace pas son ancre (une métadonnée nue le suivrait), et la mise
// en page converge (lire sa propre position oscillait). Seul un texte qui se coupe en a une. Avec des intertitres, elle se
// pose avant le premier (groupes) : un bloc, même de hauteur nulle, entre un intertitre et son texte retiendrait
// l'intertitre sur sa page quand le texte passe à la suivante.
#let ancre = block(height: 0pt, [#metadata(none)<ancre>])
#let sans-veuve(largeur, mots, poser, tete: ()) = {
  let entier = poser(mots.join(" "), true)
  (ancre: context if trop-haut(largeur, entier, tete) { ancre }, corps: context {
    if not trop-haut(largeur, entier, tete) {
      // Sa place ne dépend pas de l'endroit où il tombe : rien à lire sur la page.
      block(breakable: false, entier)
    } else {
      let h-tete = hauteur-tete(tete)
      let y = query(selector(<ancre>).before(here())).last().location().position().y + h-tete
      let n = lignes-de(largeur, entier)
      // Moins de deux lignes sous l'ancre : Typst passe la première à la page suivante (jamais une ligne seule en bas),
      // le texte avec elle, et ses intertitres, collants. Il commence alors en haut de cette page, sous eux.
      let k = lignes-sous(y)
      if k < 2 { k = lignes-sous(HAUT + h-tete) }
      // Après sa première page, il remplit les suivantes ; la dernière porte `reste` lignes.
      let reste = calc.rem(calc.max(0, n - k - 1), lignes-sous(HAUT)) + 1
      if k >= n or reste > 2 {
        entier
      } else {
        let garde = n - 3
        // Le plus de mots qui tiennent en `garde` lignes.
        let (bas, haut) = (1, mots.len() - 1)
        while bas < haut {
          let m = calc.ceil((bas + haut) / 2)
          if lignes-de(largeur, poser(mots.slice(0, m).join(" "), true)) <= garde { bas = m } else { haut = m - 1 }
        }
        poser(mots.slice(0, bas).join(" "), true)
        // Plus d'espace qu'il n'en reste (la page d'avant la dernière n'a de place que pour une ou deux lignes de plus) :
        // la suite passe à la page suivante (l'espace ne s'y reporte pas).
        v(3 * PAS)
        poser(mots.slice(bas).join(" "), false)
      }
    }
  })
}

#let element(e) = {
  if e.genre == "p" {
    (debut: -9.4pt, fin: 24pt, ..sans-veuve(W - 2 * M, e.texte.split(" "), (t, tete) => paragraphe(t, W - 2 * M), tete: e.at("tete", default: ())))
  } else if e.genre == "puce" {
    let puce(t) = block(width: 100%, inset: (left: 12pt), {
      place(top + left, dx: -10pt, dy: 4.4pt, square(size: 2.6pt, fill: nuit, stroke: none))
      paragraphe(t, W - 2 * M - 12pt)
    })
    // La puce ne se dessine qu'avant la première ligne : la suite d'un élément coupé n'en a pas.
    let suite(t) = block(width: 100%, inset: (left: 12pt), paragraphe(t, W - 2 * M - 12pt))
    (debut: -9.4pt, fin: if e.dernier { 24pt } else { 15pt }, ..sans-veuve(W - 2 * M, e.texte.split(" "), (t, tete) => if tete { puce(t) } else { suite(t) }, tete: e.at("tete", default: ())))
  } else if e.genre == "titre" {
    let corps = block(sticky: true, width: 100%, par(leading: pt(T.intertitre * 0.15), text(font: F-titre, size: pt(T.intertitre), fill: nuit, coupable(e.texte, W - 2 * M))))
    (debut: 8pt - pt(T.intertitre), fin: pt(T.intertitre) + 6.5pt, corps: insecable(e.extrait, corps))
  } else if e.genre == "detail" {
    let corps = block(breakable: false, width: 100%, {
      grid(columns: (1fr, 58%), column-gutter: 12pt,
        par(leading: 4.2pt, text(size: 8.8pt, fill: gris, coupable(e.libelle, 0.42 * (W - 2 * M) - 12pt))),
        align(right, par(leading: 4.2pt, text(size: 8.8pt, fill: fonce, coupable(e.valeur, 0.58 * (W - 2 * M))))))
      v(9pt)
      ligne-filet(e: 0.5pt)
    })
    (debut: if e.premier { 14pt - 8.8pt } else { -8.8pt }, fin: 14pt, corps: insecable(e.extrait, corps))
  } else if e.genre == "equipements" {
    let tete = block(sticky: true, text(font: F-texte, weight: 500, size: 5.6pt, fill: gris, tracking: 1.6pt, e.titre))
    (debut: 14pt - 5.6pt, fin: 12pt, corps: tete)
  } else if e.genre == "rangee" {
    let corps = block(breakable: false, width: 100%, grid(columns: (1fr, 1fr, 1fr), column-gutter: 18pt,
      ..e.elements.map(x => {
        ligne-filet(e: 0.5pt)
        place(top + left, dy: 10.8pt, square(size: 2.6pt, fill: nuit, stroke: none))
        pad(left: 9pt, top: 15pt - 8.8pt, par(leading: 3.2pt, text(size: 8.8pt, fill: fonce, coupable(x, (W - 2 * M - 36pt) / 3 - 9pt))))
        v(7pt)
      })))
    (debut: 0pt, fin: 0pt, corps: insecable(e.extrait, corps))
  } else if e.genre == "contact" {
    let c = e.contact
    let corps = block(breakable: false, width: 100%, {
      v(26pt)
      ligne-filet()
      v(24pt - 5.6pt)
      block(width: 100%, {
        text(font: F-texte, weight: 500, size: 5.6pt, fill: gris, tracking: 1.6pt, e.titre)
        place(top + right, dy: -0.4pt, image("/logo-blanc.svg", height: 13pt))
      })
      v(9pt)
      par(leading: pt(T.contact * 0.1), text(font: F-titre, size: pt(T.contact), fill: nuit, coupable(c.nom, W - 2 * M)))
      if c.fonction != "" {
        v(21pt - 8.8pt)
        par(leading: 3.2pt, text(size: 8.8pt, fill: gris, coupable(c.fonction, W - 2 * M)))
        v(18pt - 9pt)
      } else { v(21pt - 9pt) }
      for (i, l) in c.lignes.enumerate() {
        if i > 0 { v(14pt - 9pt) }
        par(leading: 5pt, text(size: 9pt, coupable(l, W - 2 * M)))
      }
    })
    (debut: 0pt, fin: 0pt, corps: insecable(e.extrait, corps))
  } else if e.genre == "saut" {
    // Un saut de page demandé : faible, il n'ouvre pas de page sur une page encore vide (groupes et la boucle du texte).
    (debut: 0pt, fin: 0pt, corps: none)
  }
}

// Un élément et ses repères de carte, dans un même bloc : le repère part avec lui quand il change de page.
// `ecart` : l'espace qui le sépare de l'élément d'avant quand ils sont sur la même page (dans la carte, pour dire si le
// haut d'une page aurait tenu sur la page d'avant). Un élément qui suit un saut demandé en porte le rang (`saut`) : son
// repère, posé avant le sien, dit dans la carte la page que le saut a ouverte. `marge` : un écart de plus avant lui (un
// texte sous les équipements, pdf.mjs).
#let pose(e, ecart: none) = {
  let x = element(e)
  let insecable = e.genre in ("titre", "detail", "rangee", "contact")
  (debut: x.debut + e.at("marge", default: 0) * 1pt, fin: x.fin, collant: e.genre in ("titre", "equipements"), corps: block(width: 100%, breakable: not insecable, sticky: e.genre in ("titre", "equipements"), {
    // L'ancre d'un texte qui se coupe (sans-veuve) d'abord, puis le repère : il suit le texte s'il passe à la page suivante.
    // Avec des intertitres, l'ancre est avant eux (groupes).
    if e.genre in ("p", "puce") and e.at("tete", default: ()).len() == 0 { x.ancre }
    if "saut" in e { repere((genre: "saut", indice: e.saut), "saut") }
    repere(e.carte, "debut", ecart: if ecart == none { none } else { ecart / 1pt })
    x.corps
    repere(e.carte, "fin")
  }))
}

// Les dernières lignes du tableau des détails, et les dernières rangées des équipements, vont ensemble : jamais une ou
// deux seules en haut d'une page. Les trois dernières d'une suite forment un bloc insécable (toute la suite si elle en a
// moins de quatre), s'il tient sur une page : sinon elles restent séparées, chacune insécable (trois détails très longs
// sortaient du bas de la page, relecture du 16.12.2026).
#let groupes(flux) = {
  let sortie = ()
  let i = 0
  let xs = flux.map(element)
  // Après un saut demandé, l'élément ouvre sa page : pas d'écart avec celui d'avant.
  let ecart(k) = if k == 0 or flux.at(k - 1).genre == "saut" { none } else { xs.at(k - 1).fin + xs.at(k).debut }
  // Les intertitres juste avant un texte (sa tête) le suivent s'il passe à la page suivante : sa place les compte
  // (sans-veuve).
  let flux = flux.enumerate().map(((i, e)) => {
    if e.genre in ("p", "puce") {
      let k = i
      let tete = ()
      while k > 0 and flux.at(k - 1).genre == "titre" {
        tete.push((corps: xs.at(k - 1).corps, ecart: xs.at(k - 1).fin + xs.at(k).debut))
        k -= 1
      }
      e.insert("tete", tete)
    }
    e
  })
  while i < flux.len() {
    let g = flux.at(i).genre
    if g in ("detail", "rangee") {
      let j = i
      while j < flux.len() and flux.at(j).genre == g { j += 1 }
      let debut-groupe = calc.max(i, j - 3)
      let tete = range(i, debut-groupe).map(k => pose(flux.at(k), ecart: ecart(k)))
      let membres = range(debut-groupe, j).map(k => pose(flux.at(k), ecart: ecart(k)))
      let ensemble(membres, faible) = for (m, x) in membres.enumerate() {
        if m > 0 { v(membres.at(m - 1).fin + x.debut, weak: faible) }
        x.corps
      }
      let fin-du-groupe = context {
        if measure(block(width: W - 2 * M, ensemble(membres, false))).height <= UTILE {
          block(width: 100%, breakable: false, ensemble(membres, false))
        } else {
          ensemble(membres, true)
        }
      }
      if g == "detail" and tete.len() > 0 {
        // Le tableau des détails tout entier ne se coupe pas, s'il tient sur une page : sinon, la règle des trois dernières
        // (19.12.2026 : « Type » seul en bas d'une page, le courtier voyait deux tableaux).
        let tout = tete + membres
        sortie.push((debut: tout.first().debut, fin: tout.last().fin, collant: false, corps: context {
          if measure(block(width: W - 2 * M, ensemble(tout, false))).height <= UTILE {
            block(width: 100%, breakable: false, ensemble(tout, false))
          } else {
            ensemble(tete, true)
            v(tete.last().fin + membres.first().debut, weak: true)
            fin-du-groupe
          }
        }))
      } else {
        for x in tete { sortie.push(x) }
        sortie.push((debut: membres.first().debut, fin: membres.last().fin, collant: false, corps: fin-du-groupe))
      }
      i = j
    } else if g == "saut" {
      sortie.push((saut: true))
      i += 1
    } else {
      let x = pose(flux.at(i), ecart: ecart(i))
      if g == "titre" and (i == 0 or flux.at(i - 1).genre != "titre") {
        // Le premier intertitre de la tête d'un texte : l'ancre du texte se pose juste avant lui, et reste sur la page
        // quand il passe à la suivante avec son texte.
        let j = i
        while j < flux.len() and flux.at(j).genre == "titre" { j += 1 }
        if j < flux.len() and flux.at(j).genre in ("p", "puce") { x.corps = { element(flux.at(j)).ancre; x.corps } }
      }
      sortie.push(x)
      i += 1
    }
  }
  sortie
}

#if d.flux.len() > 0 {
  page(margin: (top: HAUT, bottom: BAS, left: M, right: M), {
    let fin = none
    for e in groupes(d.flux) {
      // Un saut demandé : un saut de page faible. L'écart qui suit s'efface en haut de la nouvelle page.
      if "saut" in e { pagebreak(weak: true); continue }
      if fin != none { v(fin + e.debut, weak: true) }
      e.corps
      fin = e.fin
    }
  })
}

// ── Les photos, deux par page ─────────────────────────────
#let h-cadre = (H - 2 * M - 12pt - 22pt) / 2
#for paire in d.photos.chunks(2) {
  page(margin: 0pt, {
    for (k, p) in paire.enumerate() {
      place(top + left, dx: M, dy: M + k * (h-cadre + 12pt), image(p, width: W - 2 * M, height: h-cadre, fit: "cover"))
    }
  })
}
