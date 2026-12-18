"""Les documents d'essai du banc des moteurs PDF (pdfme et Typst), au-delà de la fiche immobilière.

Toutes les données sont fictives : sociétés, personnes, adresses et montants sont inventés. Chaque document est décrit
dans un format commun aux deux moteurs (documents/pdfme.mjs et documents/typst.mjs le composent chacun à sa façon) :

    { type, variante, langue, dir, police, titre, auteur, pied, toc, couverture, blocs, formulaire }

Un bloc : {"k": "titre", "niveau": 1..3, "texte", "id"} ; {"k": "p", "segments": [{"t": …} | {"ref": id} | {"note": …}]} ;
{"k": "liste", "items"} ; {"k": "image", "image": n, "legende"} ; {"k": "table", "entetes", "lignes", "largeurs",
"alignements", "fortes" (indices des lignes de sous-total)} ; {"k": "totaux", "lignes"} ; {"k": "signature", "parties"} ;
{"k": "saut"}.

`attendus(doc)` : les textes que le contrôle cherche dans le PDF, dans l'ordre où ils doivent s'y lire.
"""

from __future__ import annotations

import random

PHRASES = [
    "Le présent document précise le périmètre retenu, les hypothèses de travail et le calendrier proposé.",
    "Les équipes se réunissent chaque semaine pour faire le point sur l'avancement et les risques.",
    "Les données transmises restent la propriété du client et ne sont utilisées que pour cette mission.",
    "Chaque livrable fait l'objet d'une recette formelle, consignée dans un procès-verbal signé des deux parties.",
    "Les délais indiqués courent à compter de la réception de l'acompte et des éléments nécessaires.",
    "Une attention particulière est portée à la sécurité des accès et à la traçabilité des opérations.",
    "Les mesures effectuées en atelier confirment les valeurs relevées sur site au mois de mars.",
    "La consommation d'énergie baisse de dix-huit pour cent sur la période, à périmètre constant.",
    "Le comité de pilotage valide les orientations et arbitre les demandes de changement.",
    "Les écarts constatés sont analysés, puis corrigés dans un délai de dix jours ouvrables.",
    "Le prestataire s'engage à informer le client sans délai de toute difficulté de nature à retarder l'exécution.",
    "Les frais de déplacement sont facturés au réel, sur présentation des justificatifs.",
]


def _texte(r: random.Random, n: int) -> str:
    return " ".join(r.choice(PHRASES) for _ in range(n))


def _p(t: str) -> dict:
    return {"k": "p", "segments": [{"t": t}]}


PIED = {"gauche": "Société Exemple SA, Genève", "paraphes": False}


# ── 1. Devis ou facture ─────────────────────────────────────────

DESIGNATIONS = ["Étude préalable et relevés", "Fourniture de câble cuivre 3 × 2,5 mm²", "Pose de prises encastrées",
                "Tableau électrique 4 rangées", "Main-d'œuvre, électricien qualifié (heure)", "Luminaire LED encastré 18 W",
                "Gaine ICTA 20 mm (mètre)", "Interrupteur va-et-vient", "Mise en service et essais", "Évacuation des déchets",
                "Disjoncteur différentiel 30 mA", "Boîte de dérivation étanche"]


def devis(variante: str, lignes: int) -> dict:
    r = random.Random(lignes)
    corps, fortes, total = [], [], 0.0
    lots = max(1, lignes // 25)
    par_lot = max(1, lignes // lots)
    for lot in range(lots):
        sous = 0.0
        for i in range(par_lot):
            q = r.randint(1, 40)
            pu = round(r.uniform(4, 480), 2)
            m = round(q * pu, 2)
            sous += m
            corps.append([f"{lot + 1}.{i + 1:02d}", r.choice(DESIGNATIONS), str(q), _chf(pu), _chf(m)])
        fortes.append(len(corps))
        corps.append(["", f"Sous-total du lot {lot + 1}", "", "", _chf(sous)])
        total += sous
    tva = round(total * 0.081, 2)
    blocs = [
        {"k": "titre", "niveau": 1, "texte": f"Devis n° 2026-{lignes:04d}", "id": "devis"},
        _p("Client : Atelier Fictif Sàrl, rue des Essais 12, 1200 Genève. Chantier : rénovation électrique, 3e étage."),
        {"k": "table", "entetes": ["Réf.", "Désignation", "Qté", "Prix unitaire", "Montant"], "lignes": corps,
         "largeurs": [10, 46, 8, 18, 18], "alignements": ["left", "left", "right", "right", "right"], "fortes": fortes},
        {"k": "totaux", "lignes": [["Total HT", _chf(total)], ["TVA 8,1 %", _chf(tva)], ["Total TTC", _chf(total + tva)]]},
        {"k": "titre", "niveau": 2, "texte": "Conditions", "id": "conditions"},
        {"k": "liste", "items": ["Devis valable 30 jours.", "Acompte de 30 % à la commande, solde à 30 jours fin de mois.",
                                 "Travaux exécutés selon les normes NIBT en vigueur.", "Toute prestation non décrite fait l'objet d'un avenant."]},
        _p(_texte(r, 3)),
    ]
    return {"type": "devis", "variante": variante, "langue": "fr", "dir": "ltr", "police": "latin",
            "titre": f"Devis n° 2026-{lignes:04d}", "auteur": "Société Exemple SA", "pied": PIED, "toc": False, "blocs": blocs}


def _chf(v: float) -> str:
    entier, dec = f"{v:.2f}".split(".")
    groupes = []
    while entier:
        groupes.insert(0, entier[-3:])
        entier = entier[:-3]
    return f"{'’'.join(groupes)}.{dec}"


# ── 2. Rapport long ─────────────────────────────────────────────

def rapport(variante: str, chapitres: int) -> dict:
    r = random.Random(chapitres * 7)
    blocs, image = [], 0
    for c in range(1, chapitres + 1):
        blocs.append({"k": "titre", "niveau": 1, "texte": f"Analyse du site {c}", "id": f"ch{c}"})
        blocs.append({"k": "p", "segments": [{"t": _texte(r, 3)}, {"note": f"Mesures relevées entre janvier et mars, site {c}."}],
                      })
        for s in range(1, 3):
            blocs.append({"k": "titre", "niveau": 2, "texte": f"Observations, partie {s}", "id": f"ch{c}-{s}"})
            blocs.append(_p(_texte(r, r.randint(3, 7))))
            blocs.append({"k": "titre", "niveau": 3, "texte": "Points d'attention", "id": f"ch{c}-{s}-a"})
            blocs.append({"k": "liste", "items": [r.choice(PHRASES) for _ in range(3)]})
            if (c + s) % 2 == 0:
                image += 1
                blocs.append({"k": "image", "image": image % 8, "legende": f"Figure {image} : relevé thermique, site {c}."})
            blocs.append(_p(_texte(r, r.randint(2, 6))))
    blocs.append({"k": "titre", "niveau": 1, "texte": "Annexes", "id": "annexes", "annexe": True})
    blocs.append({"k": "titre", "niveau": 2, "texte": "Méthode de mesure", "id": "annexe-a", "annexe": True})
    blocs.append(_p(_texte(r, 8)))
    blocs.append({"k": "titre", "niveau": 2, "texte": "Glossaire", "id": "annexe-b", "annexe": True})
    blocs.append({"k": "liste", "items": ["COP : coefficient de performance.", "kWh : kilowattheure.", "Delta T : écart de température."]})
    return {"type": "rapport", "variante": variante, "langue": "fr", "dir": "ltr", "police": "latin",
            "titre": "Rapport d'audit énergétique", "auteur": "Bureau Fictif d'Ingénieurs", "pied": PIED, "toc": True,
            "couverture": {"titre": "Rapport d'audit énergétique", "sous_titre": f"{chapitres} sites, campagne 2026", "date": "Décembre 2026"},
            "blocs": blocs}


# ── 3. Proposition commerciale ──────────────────────────────────

def proposition(variante: str, sections: int) -> dict:
    r = random.Random(sections * 13)
    blocs = []
    for s in range(1, sections + 1):
        blocs.append({"k": "titre", "niveau": 1, "texte": ["Votre besoin", "Notre approche", "Calendrier", "Équipe", "Références",
                                                         "Garanties", "Méthode", "Suivi"][(s - 1) % 8] + (f" ({s})" if s > 8 else ""), "id": f"s{s}"})
        blocs.append(_p(_texte(r, r.randint(4, 9))))
        if s == 2:
            criteres = ["Prix mensuel", "Utilisateurs inclus", "Stockage", "Support", "Délai de mise en route", "Formation",
                        "Sauvegardes", "Disponibilité garantie", "Rapports", "Accès mobile", "Engagement", "Résiliation"]
            blocs.append({"k": "table", "entetes": ["Critère", "Essentiel", "Confort", "Intégral"],
                          "lignes": [[c, *[f"{r.choice(['Oui', 'Non', '5', '20', '99,5 %', '48 h', 'CHF 490.–'])}" for _ in range(3)]] for c in criteres],
                          "largeurs": [34, 22, 22, 22], "alignements": ["left", "center", "center", "center"], "fortes": []})
    blocs.append({"k": "signature", "parties": [["Pour Société Exemple SA", "Claire Fictive, directrice"],
                                                 ["Pour le client, bon pour accord", "Nom, date et signature"]]})
    return {"type": "proposition", "variante": variante, "langue": "fr", "dir": "ltr", "police": "latin",
            "titre": "Proposition commerciale", "auteur": "Société Exemple SA", "pied": PIED, "toc": False,
            "couverture": {"titre": "Proposition commerciale", "sous_titre": "Gestion documentaire pour Atelier Fictif Sàrl", "date": "16 décembre 2026"},
            "blocs": blocs}


# ── 4. Contrat ──────────────────────────────────────────────────

def contrat(variante: str, articles: int) -> dict:
    r = random.Random(articles * 3)
    blocs = [_p("Entre Société Exemple SA, Genève, ci-après « le Prestataire », et Atelier Fictif Sàrl, Lausanne, "
                "ci-après « le Client », il est convenu ce qui suit.")]
    for a in range(1, articles + 1):
        blocs.append({"k": "titre", "niveau": 2, "texte": ["Objet", "Durée", "Prix", "Paiement", "Obligations", "Confidentialité",
                                                         "Responsabilité", "Résiliation", "Litiges"][(a - 1) % 9], "id": f"art-{a}", "article": True})
        segments = [{"t": _texte(r, r.randint(2, 5)) + " "}]
        if a > 2 and a % 3 == 0:
            cible = r.randint(1, a - 1)
            segments += [{"t": "Les conditions de l'"}, {"ref": f"art-{cible}"}, {"t": " s'appliquent."}]
        blocs.append({"k": "p", "segments": segments})
    blocs.append({"k": "signature", "parties": [["Le Prestataire", "Claire Fictive"], ["Le Client", "Marc Inventé"]]})
    return {"type": "contrat", "variante": variante, "langue": "fr", "dir": "ltr", "police": "latin",
            "titre": "Contrat de prestations", "auteur": "Société Exemple SA",
            "pied": {"gauche": "Contrat de prestations", "paraphes": True}, "toc": False, "blocs": blocs}


# ── 5. Écritures : arabe, français et arabe, japonais ───────────

AR = ["يحدد هذا المستند نطاق العمل والجدول الزمني المقترح.",
      "تجتمع الفرق كل أسبوع لمراجعة التقدم والمخاطر.",
      "تبقى البيانات المرسلة ملكا للعميل ولا تستخدم إلا لهذه المهمة.",
      "يخضع كل تسليم لاستلام رسمي موقع من الطرفين.",
      "تبدأ المهل المذكورة من تاريخ استلام الدفعة الأولى."]


def arabe(variante: str, paragraphes: int) -> dict:
    r = random.Random(paragraphes)
    blocs = [{"k": "titre", "niveau": 1, "texte": "تقرير المشروع", "id": "t"}]
    for i in range(paragraphes):
        blocs.append(_p(" ".join(r.choice(AR) for _ in range(4))))
        if i % 4 == 3:
            blocs.append({"k": "titre", "niveau": 2, "texte": "المرحلة التالية", "id": f"t{i}"})
    return {"type": "arabe", "variante": variante, "langue": "ar", "dir": "rtl", "police": "arabe", "titre": "تقرير المشروع",
            "auteur": "شركة مثال", "pied": {"gauche": "شركة مثال", "paraphes": False}, "toc": False, "blocs": blocs}


def mixte(variante: str, paragraphes: int) -> dict:
    r = random.Random(paragraphes + 1)
    blocs = [{"k": "titre", "niveau": 1, "texte": "Compte rendu bilingue / محضر الاجتماع", "id": "t"}]
    for i in range(paragraphes):
        blocs.append(_p(_texte(r, 2)))
        blocs.append({"k": "p", "dir": "rtl", "segments": [{"t": " ".join(r.choice(AR) for _ in range(2))}]})
        blocs.append(_p(f"Le client Atelier Fictif (العميل) confirme la livraison n° {100 + i} du 12.03.2026."))
    return {"type": "mixte", "variante": variante, "langue": "fr", "dir": "ltr", "police": "arabe",
            "titre": "Compte rendu bilingue", "auteur": "Société Exemple SA", "pied": PIED, "toc": False, "blocs": blocs}


JA = ["本書は作業範囲と提案スケジュールを定めます。", "各チームは毎週進捗とリスクを確認します。",
      "提供されたデータは顧客の所有物であり、本業務にのみ使用されます。", "各成果物は両当事者の署名による正式な検収を受けます。"]


def japonais(variante: str, paragraphes: int) -> dict:
    r = random.Random(paragraphes + 2)
    blocs = [{"k": "titre", "niveau": 1, "texte": "プロジェクト報告書", "id": "t"}]
    blocs += [_p("".join(r.choice(JA) for _ in range(5))) for _ in range(paragraphes)]
    return {"type": "japonais", "variante": variante, "langue": "ja", "dir": "ltr", "police": "cjk", "titre": "プロジェクト報告書",
            "auteur": "例示株式会社", "pied": {"gauche": "例示株式会社", "paraphes": False}, "toc": False, "blocs": blocs}


# ── 6. Formulaire officiel à cases fixes ────────────────────────
# Le fond (fond_formulaire.mjs) dessine les cases ; ces champs y posent le texte, en points depuis le haut de la page.

def formulaire(variante: str, longs: bool) -> dict:
    nom = "Marie-Christine Exemple-de-la-Fontaine-Inventée" if longs else "Marie Exemple"
    adresse = ("Chemin des Essais prolongés et de la Démonstration fictive 1234, bâtiment C, escalier 4"
               if longs else "Rue des Essais 12")
    champs = [
        {"id": "nom", "x": 150, "y": 160, "l": 390, "h": 22, "texte": nom},
        {"id": "naissance", "x": 150, "y": 200, "l": 140, "h": 22, "texte": "14.02.1981"},
        {"id": "avs", "x": 390, "y": 200, "l": 150, "h": 22, "texte": "756.1234.5678.97"},
        {"id": "ancienne", "x": 150, "y": 260, "l": 390, "h": 22, "texte": adresse},
        {"id": "npa", "x": 150, "y": 300, "l": 70, "h": 22, "texte": "1204"},
        {"id": "localite", "x": 270, "y": 300, "l": 270, "h": 22, "texte": "Genève" if not longs else "Collonge-Bellerive-sur-le-Lac (commune fictive)"},
        {"id": "date", "x": 150, "y": 360, "l": 140, "h": 22, "texte": "01.01.2027"},
        {"id": "case-oui", "x": 151, "y": 401, "l": 12, "h": 12, "texte": "X"},
        {"id": "remarques", "x": 60, "y": 470, "l": 480, "h": 90, "texte": " ".join(PHRASES[:6 if longs else 2]), "lignes": True},
        {"id": "lieu", "x": 150, "y": 620, "l": 200, "h": 22, "texte": "Genève, le 16.12.2026"},
    ]
    return {"type": "formulaire", "variante": variante, "langue": "fr", "dir": "ltr", "police": "latin",
            "titre": "Annonce de changement d'adresse (formulaire fictif)", "auteur": "Marie Exemple", "pied": None, "toc": False,
            "blocs": [], "formulaire": {"champs": champs}}


def documents(cjk: bool = True) -> list[dict]:
    d = [devis("court", 8), devis("moyen", 60), devis("long", 220), devis("très long", 900),
         rapport("moyen", 3), rapport("long", 12), rapport("très long", 40),
         proposition("courte", 4), proposition("longue", 12),
         contrat("court", 12), contrat("long", 40), contrat("très long", 150),
         arabe("court", 4), arabe("long", 40), mixte("court", 3), mixte("long", 20),
         formulaire("normal", False), formulaire("valeurs longues", True)]
    if cjk:
        d += [japonais("court", 3)]
    return d


def attendus(doc: dict) -> list[str]:
    """Les textes du document dans l'ordre de lecture ; les numéros (titres, articles) et la table des matières, que
    chaque moteur écrit à sa façon, n'y sont pas."""
    a = []
    if doc.get("couverture"):
        a += [doc["couverture"]["titre"], doc["couverture"]["sous_titre"]]
    for b in doc["blocs"]:
        k = b["k"]
        if k == "titre":
            a.append(b["texte"])
        elif k == "p":
            a += [s["t"] for s in b["segments"] if "t" in s]
        elif k == "liste":
            a += b["items"]
        elif k == "image":
            a.append(b["legende"])
        elif k == "table":
            a += b["entetes"]
            for ligne in b["lignes"]:
                a += [c for c in ligne if c]
        elif k == "totaux":
            for l, v in b["lignes"]:
                a += [l, v]
        elif k == "signature":
            for p in b["parties"]:
                a += p
    for c in (doc.get("formulaire") or {}).get("champs", []):
        a.append(c["texte"])
    return [x.strip() for x in a if x and x.strip()]
