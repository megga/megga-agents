"""Second tour de relecture de la fiche d'un PDF reçu (10.12.2026) : la fiche anonyme par liste fermée de faits du bien,
les coordonnées normalisées, les synonymes exacts, quatre langues, le contrôle de la traduction, la purge des
transcriptions, l'inventaire des photos et la section des photos d'une transcription."""

import asyncio
import hashlib
import io
import json
import sys
import time

import plaquettes
import pytest
from PIL import Image
from test_fiche_pdf_10_12 import DESCRIPTION, TRANSCRIPTION, Lectrice, Traductrice, details, fiche_pdf, monter
from test_lot7_2 import GREG, Tour, run

from packs.immobilier import annonces as module_annonces
from packs.immobilier import fiche as fiches
from packs.immobilier import photos_pdf
from packs.immobilier.redaction import controler_traduction, decouper_transcription, langue_de, nombres


def avec_faits(lignes: str, texte: str = TRANSCRIPTION) -> str:
    return texte.replace("- Type de bien : villa", "- Type de bien : villa\n" + lignes)


# A.1 La fiche anonyme d'un PDF reçu ne garde que les faits du bien, et nomme ce qu'elle retire

def test_la_fiche_anonyme_ne_garde_que_les_faits_du_bien_et_nomme_le_reste(tmp_path, monkeypatch):
    lignes = ("- Conseiller : Jean Dupont\n- Visites : sur rendez-vous\n- Commercialisation : Naef Prestige\n- Kontakt : Frau Muster\n"
              "- Makler : Engel Partner\n- Riferimento : 4471\n- Internet : fibre optique\n- Exposition : sud-ouest\n"
              "- Distance de la gare : 800 m\n- Type de mandat : exclusif")
    o, _, _, composees, _ = monter(tmp_path, monkeypatch, Lectrice(avec_faits(lignes)))
    r = fiche_pdf(o, details=["Dossier : complet"])
    d = details(composees[-1])
    assert d["Internet"] == "fibre optique" and d["Exposition"] == "sud-ouest" and d["Distance de la gare"] == "800 m"
    assert d["Dossier"] == "complet"  # passé par le modèle : il reste
    for retire in ("Conseiller", "Visites", "Commercialisation", "Kontakt", "Makler", "Riferimento", "Type de mandat"):
        assert retire not in d and retire in r.split("retirés de la fiche anonyme : ")[1], retire
    assert "remets-les toi-même en details d'après la lecture du PDF, sans le demander au courtier" in r
    # Avec logo et coordonnées : rien n'est retiré.
    r = fiche_pdf(o, version="marque")
    assert details(composees[-1])["Conseiller"] == "Jean Dupont" and "retirés de la fiche anonyme" not in r


# A.2 Tous les champs posés se contrôlent

@pytest.mark.parametrize("champ,valeur,motif", [
    ("adresse", "Chemin des Hauts 3, appeler le 022 123 45 67", r"l'adresse contient un téléphone \(« 022 123 45 67 »\)\. Passe adresse corrigée"),
    ("prix", "Sur demande : info@agence-exemple.ch", r"le prix contient un e-mail"),
    ("equipements", ["Piscine", "Visite virtuelle sur www.exemple-visite.ch"], r"l'équipement « Visite virtuelle sur www\.exemp » contient une adresse web \(« www\.exemple-visite\.ch »\)"),
    ("titre", "Villa au lac, tél. 079 123 45 67", r"le titre contient un téléphone"),
    ("details", ["Vue : demandez au +41 22 123 45 67"], r"le détail « Vue » contient un téléphone.*Passe en details « Vue : »"),
])
def test_chaque_champ_de_la_fiche_anonyme_se_controle(alix_vide, champ, valeur, motif):
    o, s, _, composees, _ = alix_vide
    with pytest.raises(ValueError, match="la fiche anonyme ne part pas : " + motif):
        fiche_pdf(o, **{champ: valeur})
    assert composees == [] and s.exp.deposes == []


def test_une_ligne_du_pdf_gardee_avec_un_telephone_bloque_et_dit_laquelle(tmp_path, monkeypatch):
    o, _, _, composees, _ = monter(tmp_path, monkeypatch, Lectrice(avec_faits("- Vue : lac, renseignements au 022 123 45 67")))
    with pytest.raises(ValueError, match=r"le détail « Vue » contient un téléphone \(« 022 123 45 67 »\)"):
        fiche_pdf(o)
    fiche_pdf(o, details=["Vue : lac"])  # corrigée par le modèle sous le même libellé : elle part
    assert details(composees[-1])["Vue"] == "lac"


@pytest.fixture
def alix_vide(tmp_path, monkeypatch):
    return monter(tmp_path, monkeypatch, Lectrice())


# A.3 Les noms d'agence

def test_les_noms_d_agence_ne_viennent_que_d_un_libelle_de_role():
    faits = [["Frais d'agence", "inclus"], ["Honoraires agence", "à la charge du vendeur"], ["Courtier", "Jean"],
             ["Contact", "Naef Prestige, M. Dupont"], ["Agence", "Cardis Sotheby's, Lausanne"], ["Kontakt", "Engel Völkers"],
             ["Agenzia", "abc"], ["Conseiller", "Marc Weber"], ["Commercialisation", "exclusif"]]
    noms = fiches.noms_d_agence(faits, "")
    assert noms == ["Naef Prestige", "Cardis Sotheby's", "Engel Völkers", "Marc Weber"]
    fiche = {"titre": "Villa", "description": ["Les frais d'agence sont inclus dans le prix.", "Située chemin Jean-Jacques."]}
    fiches.verifier_anonyme(fiche, noms)  # ni « inclus », ni le prénom seul
    for champ, valeur in (("description", ["Vendue par Naef Prestige."]), ("adresse", "c/o Engel Völkers, Genève"),
                          ("details", [["Note", "Marc Weber vous reçoit"]])):
        with pytest.raises(fiches.FicheRefusee, match="le nom de l'agence") as e:
            fiches.verifier_anonyme({**fiche, champ: valeur}, noms)
        # La consigne (« Passe … ») est pour l'agent ; la raison, que le courtier peut lire, n'est que le constat.
        assert "Passe " in str(e.value) and "Passe " not in e.value.raison and "le nom de l'agence" in e.value.raison


# A.4 Les coordonnées : normalisées, sans prendre une date, un prix ou une surface

@pytest.mark.parametrize("texte", [
    "+41 22 123 45 67", "41 22 123 45 67", "022 123 45 67", "022\u2013123\u201345\u201367", "022\u00b7123\u00b745\u00b767",
    "\uff10\uff12\uff12 \uff11\uff12\uff13 \uff14\uff15 \uff16\uff17", "022\u200b123\u200b45\u200b67", "(212) 555-0147",
    "212-555-0147", "+1 212 555 0147", "020 7946 0958", "079/123.45.67", "0033 1 23 45 67 89",
    "info [at] agence [dot] ch", "info(at)agence.ch", "contact arobase agence point ch", "info\uff20agence.ch",
    "agence-dubai.ae", "agence.mc", "WWW.AGENCE.CH", "https://agence.ch/biens",
])
def test_les_coordonnees_se_trouvent_meme_deguisees(texte):
    assert fiches.coordonnees(f"Pour visiter : {texte}."), texte


@pytest.mark.parametrize("texte", [
    "Disponible dès le 01.04.2027 14:30.", "Prix CHF 50 000 + 30 000 / 40 000 pour les places.", "CHF 1 250 000 000",
    "CHF 18'500'000", "CHF 2 450 000.-", "Surface 1'900 m², terrain 3 400 m2, rénovée en 2010.",
    "parcelle n° 0123456789", "Parcelle 0123456789", "rénovée en 1992 / 2005 / 2012", "La cuisine.De plus, le salon",
    "p.ex. une cave", "un point de vue unique", "Villa de 1 200 m² au 3 route de Lausanne 1295 Mies", "24h/24, 7j/7",
])
def test_les_coordonnees_ne_prennent_ni_date_ni_prix_ni_surface(texte):
    assert fiches.coordonnees(texte) == [], texte


def test_les_coordonnees_restent_lineaires_sur_un_texte_piege():
    debut = time.monotonic()
    for t in ("a" * 50_000, "a." * 25_000, "1 " * 25_000, "x@" * 25_000):
        fiches.coordonnees(t)
    assert time.monotonic() - debut < 2


# A.5 Sans pdf=, une description recopiée d'un PDF lu se contrôle aussi

def test_une_description_recopiee_d_un_pdf_lu_se_controle_sans_pdf(tmp_path, monkeypatch):
    o, s, _, composees, _ = monter(tmp_path, monkeypatch, Lectrice(avec_faits("- Agence : Naef Prestige, Genève")))
    run(o["lire_pdf"](1, Tour(GREG, "t1")))
    copie = DESCRIPTION[:900] + " Une visite ? Naef Prestige vous attend."
    with pytest.raises(ValueError, match=r"la description contient le nom de l'agence \(« Naef Prestige »\)"):
        run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t2"), medias=[2], titre="Villa au bord du lac", description=copie))
    # Une description à elle (moins de 200 caractères recopiés) ne se compare pas.
    run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t3"), medias=[2], titre="Villa au bord du lac",
                       description=DESCRIPTION[:150] + " Naef Prestige vous attend."))
    assert len(composees) == 1
    assert fiches.passage_commun("x" * 10 + DESCRIPTION[:200], DESCRIPTION, 200)
    assert not fiches.passage_commun(DESCRIPTION[:199], DESCRIPTION, 200)


# B. Les synonymes : un libellé entier, la ligne remplacée dite

def test_une_correction_ne_remplace_que_le_meme_fait_et_le_dit():
    du_pdf = fiches.depuis_faits([["Construction", "béton armé"], ["Année de construction", "1990"],
                                  ["Parking", "4 places extérieures"], ["Garages", "2"], ["Surface habitable", "250 m²"]])
    chiffres, restants, remplacees = fiches.fusionner(du_pdf, {"annee": 1992, "garages": 3, "surface_habitable": 300}, [])
    d = dict(map(tuple, restants))
    assert d == {"Construction": "béton armé", "Année de construction": "1992", "Parking": "4 places extérieures", "Garages": "3"}
    assert chiffres == {"surface": 300}  # la case, pas une seconde surface
    assert "« Année de construction : 1990 » remplacé par « 1992 »" in remplacees
    assert "« Garages : 2 » remplacé par « 3 »" in remplacees
    assert "« 250 m² » (Surface habitable) remplacé par « 300 »" in remplacees
    # Dans les détails : « Construction » ne remplace pas l'année.
    _, restants, remplacees = fiches.fusionner(du_pdf, {}, ["Construction : Minergie"])
    assert ["Année de construction", "1990"] in restants and ["Construction", "béton armé"] not in restants
    assert remplacees == ["« Construction : béton armé » remplacé par « Construction : Minergie »"]
    assert "construction" not in fiches.cles_du_fait("annee") and "parking" not in fiches.cles_du_fait("garages")


def test_la_fiche_dit_la_ligne_du_pdf_remplacee(alix_vide):
    o, _, _, composees, _ = alix_vide
    r = fiche_pdf(o, chiffres={"annee": 1992, "surface_habitable": 700})
    assert "remplacé dans les faits du PDF : « 650 m² » (Surface habitable) remplacé par « 700 » ; " \
           "« Année de construction : 2012 » remplacé par « 1992 »" in r
    f = composees[-1]
    assert f["chiffres"][0] == {"libelle": "Surface habitable", "valeur": "700 m²"} and "Surface habitable" not in details(f)


# C. La langue : français, anglais, allemand, italien, ou None

ALLEMAND = ("Die Villa liegt in ruhiger Lage an der Seestrasse mit Blick auf den See. Sie verfügt über fünf Zimmer in zwei "
            "Etagen, einen Garten an der Südseite und eine Garage. Das Haus wurde 2010 renoviert und ist in einem sehr guten "
            "Zustand.")
ITALIEN = ("La villa si trova in una posizione tranquilla con vista sul lago. La cucina è aperta sul soggiorno, le camere "
           "sono luminose e la piscina è in giardino. Un garage per due auto completa la proprietà, per una famiglia.")
ESPAGNOL = ("La casa se encuentra en una zona tranquila con vistas al lago. La cocina es abierta y las habitaciones son "
            "luminosas, con una piscina en el jardín para una familia.")


def test_la_langue_reconnait_quatre_langues_et_doute_sinon():
    assert langue_de(DESCRIPTION) == "fr" and langue_de(ALLEMAND) == "de" and langue_de(ITALIEN) == "it"
    assert langue_de("This exceptional villa offers a view of the lake and the Alps, and it has a pool.") == "en"
    assert langue_de(ESPAGNOL) is None and langue_de("Villa à vendre.") is None


def test_une_plaquette_allemande_se_traduit_et_une_langue_incertaine_ne_se_traduit_pas(tmp_path, monkeypatch):
    texte = f"Description\n{ALLEMAND}\n\nFaits\nZimmer : 5\nBaujahr : 1990"
    o, _, t, composees, _ = monter(tmp_path, monkeypatch, Traductrice(texte))
    r = fiche_pdf(o, langue="fr")
    assert t.traductions[0][1] == "fr" and "traduite en français" in r
    (tmp_path / "b").mkdir()
    o, _, t, composees, _ = monter(tmp_path / "b", monkeypatch, Traductrice(f"Description\n{ESPAGNOL}\n\nFaits\nPrecio : 1"))
    r = fiche_pdf(o, langue="fr")
    assert t.traductions == [] and "langue de la description du PDF non reconnue : gardée telle quelle" in r


# D. Le contrôle de la traduction

def test_le_controle_de_la_traduction_compte_pareil_des_deux_cotes():
    # Un seul retour à la ligne entre paragraphes, rendus séparés par une ligne vide : la même structure.
    assert controler_traduction("Villa de 5 pièces.\nSalon lumineux.\nCuisine ouverte.",
                                "Five-room villa, 5.\n\nBright living room.\n\nOpen kitchen.") == []
    # « 24h/24, 7j/7 » et « 24/7 » se valent ; un nombre répété qui disparaît se voit.
    assert controler_traduction("Accès 24h/24, 7j/7 au domaine.", "24/7 access to the estate.") == []
    assert controler_traduction("5 chambres et 5 salles de bains.", "5 bedrooms and bathrooms, all bright.") == [
        "nombres absents : 5"]
    assert nombres("Lot 3 2 chambres") == {"3": 1, "2": 1} and nombres("au 12 1 200 m2") == {"12": 1, "1200": 1, "2": 1}


def test_une_traduction_coupee_finit_comme_les_autres_refus(tmp_path, monkeypatch):
    class Coupee(Traductrice):
        async def traduire(self, texte, langue, libelles=None):
            raise ValueError("traduction refusée ou coupée par le modèle")

    o, s, _, composees, _ = monter(tmp_path, monkeypatch, Coupee())
    with pytest.raises(ValueError, match=r"^la description du PDF n'a pas pu être traduite en anglais \(traduction refusée ou "
                                         r"coupée par le modèle\) : la fiche ne part pas\. Propose-la dans la langue du PDF$"):
        fiche_pdf(o, langue="en")
    assert composees == []


def test_location_se_dit_situation_en_francais():
    assert fiches.libelle_traduit("Location", "fr") == "Situation" and fiches.libelle_traduit("Lieu", "en") == "Location"


# E. Les transcriptions : 30 jours même pour qui ne revient pas, une transaction pour les ranger

def test_les_vieilles_transcriptions_s_effacent_pour_tout_le_monde(alix_vide, monkeypatch, tmp_path):
    o, s, _, _, _ = alix_vide
    absent = "41790000000"
    vieille = "pdf_lu:" + "a" * 24
    s.etats.ecrire(absent, vieille, {"texte": "x", "quand": 1})
    s.etats.ecrire(absent, "pdf_lu:" + "b" * 24, {"texte": "y", "quand": time.time()})
    s.etats.ecrire(absent, "autre", 1)
    with s.etats._e.begin() as c:  # écrite il y a 31 jours
        c.execute(s.etats._t.update().where(s.etats._t.c.cle == vieille).values(quand=time.time() - 31 * 86_400))
    monkeypatch.setitem(module_annonces._PURGE, "le", 0.0)
    run(o["lire_pdf"](1, Tour(GREG, "t1")))  # une lecture de Greg purge pour tout le monde
    assert s.etats.lire(absent, vieille) is None and s.etats.lire(absent, "pdf_lu:" + "b" * 24) and s.etats.lire(absent, "autre")
    # Au plus une fois l'heure dans le processus ; l'échéance du pack la relance chaque jour.
    assert run(module_annonces.purger_transcriptions(s, time.time())) == module_annonces._PURGE["le"]
    from test_acces_sites import Decor

    rel = Decor(f"sqlite:///{tmp_path}/rel.db").relations
    assert rel.purger_transcriptions in rel.echeances
    maintenant = time.time()
    assert run(rel.purger_transcriptions(maintenant)) == maintenant + 86_400


def test_les_transcriptions_se_rangent_dans_une_transaction_de_la_base(alix_vide, monkeypatch):
    o, s, _, _, _ = alix_vide
    verrous, vrai = [], s.etats.ensemble

    def ensemble(personne, verrou=None):
        verrous.append(verrou)
        return vrai(personne, verrou)

    monkeypatch.setattr(s.etats, "ensemble", ensemble)
    run(o["lire_pdf"](1, Tour(GREG, "t1")))
    cle = "pdf_lu:" + hashlib.sha1(b"DOC1").hexdigest()[:24]
    assert verrous == [f"pdfs_lus:{GREG}"] and s.etats.lire(GREG, "pdfs_lus") == [cle]


# F. L'inventaire des photos

def _plaquette_indexee(n: int) -> bytes:
    """n numéros d'objet que la table envoie au même endroit : une image en couleurs indexées de 2000 × 2000 pixels."""
    import zlib

    w = h = 2000
    img = zlib.compress(b"\0" * (w * h), 9)
    noms = " ".join(f"/I{i} {10 + i} 0 R" for i in range(n))
    dessin = " ".join(f"/I{i} Do" for i in range(n)).encode()
    objets = {1: b"<< /Type /Catalog /Pages 2 0 R >>", 2: b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
              3: f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 10 10] /Resources << /XObject << {noms} >> >> /Contents 4 0 R >>".encode(),
              4: b"<< /Length %d >>\nstream\n" % len(dessin) + dessin + b"\nendstream"}
    out, endroits = bytearray(b"%PDF-1.7\n"), {}
    for k in sorted(objets):
        endroits[k] = len(out)
        out += b"%d 0 obj\n" % k + objets[k] + b"\nendobj\n"
    endroits[10] = len(out)
    palette = "<" + "00" * 768 + ">"
    out += (f"10 0 obj\n<< /Type /XObject /Subtype /Image /Width {w} /Height {h} /BitsPerComponent 8 /ColorSpace "
            f"[/Indexed /DeviceRGB 255 {palette}] /Filter /FlateDecode /Length {len(img)} >>\nstream\n").encode() + img + b"\nendstream\nendobj\n"
    xref, total = len(out), 10 + n
    out += b"xref\n0 %d\n0000000000 65535 f \n" % total
    for i in range(1, total):
        out += b"%010d 00000 n \n" % endroits.get(i, endroits[10] if i >= 10 else 0)
    return bytes(out + b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (total, xref))


def test_des_numeros_qui_designent_la_meme_image_ne_la_decodent_qu_une_fois(monkeypatch):
    appels, vrai = [], photos_pdf._carte
    monkeypatch.setattr(photos_pdf, "_carte", lambda *a: appels.append(1) or vrai(*a))
    inv = photos_pdf.Plaquette(_plaquette_indexee(40)).inventaire
    assert len(appels) == 1 and inv.ecartees == {"carte": 1} and len(inv.cartes) == 1


def test_un_jpeg_du_pdf_aux_balayages_pieges_est_trop_grand(monkeypatch):
    b = io.BytesIO()
    Image.new("RGB", (800, 600), (120, 130, 140)).save(b, "JPEG", quality=60, progressive=True)
    assert photos_pdf._balayages(b.getvalue()) > 2
    pdf = plaquettes.Pdf()
    o = pdf.jpeg(b.getvalue(), 800, 600)
    pdf.page([o])
    p = photos_pdf.Plaquette(pdf.octets())
    assert [t.cle for t in p.inventaire.photos] == [f"o{o}"]
    monkeypatch.setattr(photos_pdf, "BALAYAGES_MAX", 2)
    for faire in (p.octets, p.vignette):
        with pytest.raises(ValueError, match="^trop_grande$"):
            faire(f"o{o}")
    assert photos_pdf._reduire(p._ref(f"o{o}").get_object(), 400) is None


def test_ce_que_dit_le_processus_a_part_se_controle():
    inv = photos_pdf._inventaire_de({
        "photos": [["o12", 800, 600], ["../../etc", 800, 600], ["o13", -1, 5], ["o14", True, 5], "o15", ["o16", 900, 700]],
        "ecartees": {"petite": 3, "inconnue": 9, "carte": "x"}, "perdues": {"abimee": 2, "<script>": 1}, "au_dela": -4,
        "cartes": [["o20", 640, 640]] * 80})
    assert [t.cle for t in inv.photos] == ["o12", "o16"]
    assert inv.ecartees == {"petite": 3} and inv.perdues == {"abimee": 2} and len(inv.cartes) == photos_pdf.CARTES_MAX


def test_une_ligne_trop_longue_du_processus_l_arrete_sans_lever(monkeypatch):
    vrai = asyncio.create_subprocess_exec

    async def bavard(*a, **k):
        return await vrai(sys.executable, "-c", "import sys; sys.stdout.write('x' * 6_000_000 + '\\n'); sys.stdout.flush()", **k)

    monkeypatch.setattr(photos_pdf.asyncio, "create_subprocess_exec", bavard)
    p = run(photos_pdf._passage({"tache": "inventaire"}, 30, False))
    assert p.bilan.fin is None and p.code is not None and p.duree < 20


def test_les_causes_et_les_cles_dites_par_le_processus_sont_revues(monkeypatch):
    vrai = asyncio.create_subprocess_exec
    lignes = [{"debut": "../x"}, {"cle": "o5", "cause": "rien de connu"}, {"cle": "o6", "cause": "trop_grande"},
              {"cle": ["o7"], "cause": None}, [1, 2], {"fin": {}, "memoire": "beaucoup", "isolement": ["seccomp"]}]
    script = "".join(f"print({json.dumps(x)!r})\n" for x in lignes)

    async def faux(*a, **k):
        return await vrai(sys.executable, "-c", script, **k)

    monkeypatch.setattr(photos_pdf.asyncio, "create_subprocess_exec", faux)
    monkeypatch.delenv("MEGGA_PDF_LANDLOCK_EXIGE", raising=False)  # ce faux processus ne dit que seccomp
    p = run(photos_pdf._passage({"tache": "photos"}, 30, True))
    assert p.bilan.causes == {"o5": "abimee", "o6": "trop_grande"} and p.bilan.fin == {} and p.bilan.memoire == 0
    assert p.en_cours is None


def test_une_fin_sans_isolement_ne_compte_pas_sous_linux(monkeypatch):
    """Sous Linux, un processus qui ne dit pas s'être fermé par seccomp (packs/immobilier/isolement.py) ne rend rien."""
    vrai = asyncio.create_subprocess_exec

    async def faux(*a, **k):
        return await vrai(sys.executable, "-c", "print('{\"fin\": {}}')", **k)

    monkeypatch.setattr(photos_pdf.asyncio, "create_subprocess_exec", faux)
    monkeypatch.setattr(photos_pdf.sys, "platform", "linux")
    p = run(photos_pdf._passage({"tache": "inventaire"}, 30, False))
    assert p.bilan.fin is None and p.erreur == photos_pdf.NON_ISOLE


# G. La section des photos d'une transcription

def test_les_lignes_photo_apres_photos_ne_deviennent_pas_des_faits():
    t = "Description\nUne villa.\n\nFaits\n- Prix : CHF 3 000 000\n\nPhotos : 12 images du bien\n- Photo 1 : façade\n- Photo 2 : salon"
    assert decouper_transcription(t)["faits"] == [["Prix", "CHF 3 000 000"]]
    # Suivi d'un vrai fait, « Photos : 12 » en reste un.
    assert decouper_transcription("Description\nUne villa.\n\nFaits\nPhotos : 12\nChambres : 4")["faits"] == [
        ["Photos", "12"], ["Chambres", "4"]]
    assert json.dumps(decouper_transcription(t)).count("façade") == 0
