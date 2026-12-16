// Les documents du banc des moteurs PDF, composés par Typst. Les textes viennent de /doc.json (donnees.py), lus avec
// json() et posés comme des chaînes : jamais du balisage. Les sections « ── <type> ── » sont propres à un type de
// document (le banc en compte les lignes) ; le reste est commun.

#let d = json("/doc.json")
#let W = 595.28pt
#let H = 841.89pt
#let nuit = rgb("#0c1836")
#let gris = rgb("#8a8a96")
#let filet = rgb("#d9d4cc")

#let F = if d.police == "arabe" { ("Poppins", "Noto Sans Arabic") } else if d.police == "cjk" { ("Poppins", "Arial Unicode MS") } else { ("Poppins",) }
#let S = ("Instrument Serif",) + F

#set document(title: d.titre, author: d.auteur, date: datetime(year: 2026, month: 12, day: 16))
#set text(font: F, size: 10pt, lang: d.langue, dir: if d.dir == "rtl" { rtl } else { ltr }, fallback: false, hyphenate: false)
#set par(leading: 0.65em, spacing: 0.9em, justify: false)

// ── commun : pages, pieds, titres ──
#let pied = context {
  let n = here().page()
  if d.pied != none and n > (if d.at("couverture", default: none) != none { 1 } else { 0 }) {
    set text(size: 7pt, fill: gris)
    grid(columns: (1fr, auto, 1fr),
      align(left, d.pied.gauche),
      if d.pied.paraphes { [Paraphes : #box(width: 50pt, stroke: (bottom: 0.5pt + gris)) #h(8pt) #box(width: 50pt, stroke: (bottom: 0.5pt + gris))] },
      align(right, str(n) + " / " + str(counter(page).final().first())))
  }
}
#set page(width: W, height: H, margin: (top: 56pt, bottom: 64pt, x: 56pt), footer: pied, footer-descent: 18pt)

#set heading(numbering: if d.type not in ("rapport", "proposition") { none } else { (..n) => {
  let n = n.pos()
  if n.len() <= 3 { numbering("1.1.1", ..n) }
} })
#show heading: set text(font: S, fill: nuit, weight: "regular")
#show heading.where(level: 1): set text(size: if d.type == "contrat" { 15pt } else { 20pt })
#show heading.where(level: 2): set text(size: 15pt)
#show heading.where(level: 3): set text(size: 12pt)
#show heading: set block(above: 1.4em, below: 0.8em)

#let segments(b) = for s in b.segments {
  if "t" in s { s.t }
  else if "ref" in s { ref(label(s.ref)) }
  else if "note" in s { footnote(s.note) }
}

#let tableau(b) = {
  set text(size: 8.5pt)  // la taille du tableau de pdfme.mjs, pour comparer les mêmes pages
  let fortes = b.at("fortes", default: ())
  table(
    columns: b.largeurs.map(x => x * 1%),
    align: (x, y) => (left: left, right: right, center: center).at(b.alignements.at(x)),
    stroke: (x, y) => (bottom: 0.4pt + filet),
    fill: (x, y) => if y == 0 { nuit.lighten(88%) },
    inset: (x: 5pt, y: 4pt),
    table.header(repeat: true, ..b.entetes.map(e => text(weight: 500, e))),
    ..b.lignes.enumerate().map(((i, l)) => l.map(c => if i in fortes { text(weight: 500, c) } else { c })).flatten(),
  )
}

// ── devis ──
#let totaux(b) = block(breakable: false, above: 12pt, width: 100%, grid(columns: (1fr, auto, 90pt), row-gutter: 6pt, column-gutter: 16pt,
  ..b.lignes.enumerate().map(((i, l)) => {
    let fort = i == b.lignes.len() - 1
    ([], text(weight: if fort { 500 } else { 400 }, l.at(0)), align(right, text(weight: if fort { 500 } else { 400 }, l.at(1))))
  }).flatten()))

// ── proposition et contrat ──
#let signature(b) = block(breakable: false, above: 28pt, grid(columns: (1fr, 1fr), column-gutter: 24pt,
  ..b.parties.map(p => block(width: 100%, {
    text(weight: 500, p.at(0)); linebreak(); text(fill: gris, size: 9pt, p.at(1))
    v(46pt); line(length: 100%, stroke: 0.5pt + gris)
  }))))

// ── rapport ──
#let image-legendee(b) = figure(image("/images/" + str(b.image) + ".jpg", width: 70%, alt: b.legende), caption: b.legende, numbering: none, supplement: none)

// ── commun : le corps ──
#let annexes = state("annexes", false)
#let corps = for b in d.blocs {
  if b.k == "titre" {
    if b.at("annexe", default: false) and b.niveau == 1 {
      counter(heading).update(0)
      set heading(numbering: none)
      [#heading(level: 1, b.texte)#label(b.id)]
      annexes.update(true)
    } else if b.at("annexe", default: false) {
      [#heading(level: 1, numbering: "A.", supplement: [l'annexe], b.texte)#label(b.id)]
    } else if b.at("article", default: false) {
      // Niveau 1 (PDF/UA demande que le premier titre soit de niveau 1), à la taille d'un niveau 2 (voir plus haut).
      [#heading(level: 1, numbering: (..n) => "Article " + str(n.pos().first()), supplement: none, b.texte)#label(b.id)]
    } else {
      [#heading(level: b.niveau, b.texte)#label(b.id)]
    }
  } else if b.k == "p" {
    if b.at("dir", default: none) == "rtl" { set text(dir: rtl, lang: "ar"); par(segments(b)) } else { par(segments(b)) }
  } else if b.k == "liste" { list(..b.items) }
  else if b.k == "image" { image-legendee(b) }
  else if b.k == "table" { tableau(b) }
  else if b.k == "totaux" { totaux(b) }
  else if b.k == "signature" { signature(b) }
  else if b.k == "saut" { pagebreak() }
}

// ── formulaire ──
// Le fond PDF existant en arrière-plan ; chaque champ posé à ses coordonnées, le corps réduit jusqu'à ce qu'il tienne.
#let champ(c) = {
  let ligne = not c.at("lignes", default: false)
  let essai(t) = if ligne { text(size: t, c.texte) } else { block(width: c.l * 1pt, par(leading: 0.4em, text(size: t, c.texte))) }
  let taille = context {
    let t = 11pt
    while t > 5pt and (measure(essai(t)).width > c.l * 1pt or measure(essai(t)).height > c.h * 1pt - 2pt) { t -= 0.5pt }
    essai(t)
  }
  place(top + left, dx: c.x * 1pt, dy: c.y * 1pt + (if ligne { 5pt } else { 3pt }), taille)
}

#if d.at("formulaire", default: none) != none {
  set page(margin: 0pt, background: image("/fond.pdf", width: W, height: H), footer: none)
  for c in d.formulaire.champs { champ(c) }
} else {
  // ── rapport et proposition : la couverture ──
  if d.at("couverture", default: none) != none {
    page(footer: none, margin: 0pt, {
      place(top + left, rect(width: W, height: 360pt, fill: nuit))
      place(top + left, dx: 56pt, dy: 420pt, block(width: W - 112pt, {
        text(font: S, size: 34pt, fill: nuit, d.couverture.titre); parbreak()
        text(size: 13pt, fill: gris, d.couverture.sous_titre); v(16pt)
        text(size: 10pt, d.couverture.date)
      }))
    })
  }
  // ── rapport : la table des matières ──
  if d.toc { outline(title: "Sommaire", depth: 3); pagebreak() }
  corps
}
