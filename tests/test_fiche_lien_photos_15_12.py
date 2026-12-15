"""Une page qui annonce plus de photos qu'on n'en lit (15.12.2026, un portail à galerie en JavaScript : 3 photos lues, les
mêmes, sur 24) : la lecture passe au lecteur suivant, une même photo en plusieurs résolutions ne compte qu'une fois, et
l'outil dit le compte tel qu'il est, sans inventer de raison."""

import io
import json
import random

import httpx
from PIL import Image, ImageDraw

from packs.immobilier import lien as liens
from test_fiche_lien_15_12 import (COQUILLE, DESCRIPTION, GREG, LIEN, PHOTOS, Portails, Site, Tour, jpeg, lecteur, monter, page_html,
                                   run)


def trois_photos() -> str:
    """La page d'essai avec 3 photos seulement (sa galerie, et pas les 10 de ses données structurées)."""
    return page_html(galerie=PHOTOS[:3]).replace(json.dumps(PHOTOS[3:13]), "[]")


def avec_annonce(html: str, texte: str) -> str:
    return html.replace("</body>", f"<p>{texte}</p></body>")


def rendu_de(page: str, appels: list):
    def repondre(requete: httpx.Request) -> httpx.Response:
        appels.append(str(requete.url))
        return httpx.Response(200, json={"success": True, "result": page})

    return liens.Rendu("j", "c", transport=httpx.MockTransport(repondre))


def image(graine: int, taille=(1200, 800), qualite=85) -> bytes:
    """Une image qui a un dessin (des plages de couleur), le même à toute taille pour une même graine."""
    hasard = random.Random(graine)
    im = Image.new("RGB", taille, (hasard.randrange(256),) * 3)
    d = ImageDraw.Draw(im)
    for _ in range(14):
        x, y = hasard.random(), hasard.random()
        d.rectangle([x * taille[0], y * taille[1], min(1, x + hasard.random() * .5) * taille[0], min(1, y + hasard.random() * .5) * taille[1]],
                    fill=tuple(hasard.randrange(256) for _ in range(3)))
    sortie = io.BytesIO()
    im.save(sortie, "JPEG", quality=qualite)
    return sortie.getvalue()


# Ce que la page annonce

def test_le_nombre_de_photos_annonce_se_lit_dans_les_courtes_lignes():
    lire = liens.photos_annoncees
    assert lire(["24 photos"]) == 24 and lire(["Photos (24)"]) == 24 and lire(["1/24"]) == 24 and lire(["24 Bilder"]) == 24
    assert lire(["Ouvrir la galerie", "1 / 18"]) == 18
    assert lire([""]) == 0 and lire(["Maison de 150 m² avec 3 chambres"]) == 0
    assert lire(["La villa offre un jardin et une piscine, voir les 24 photos de la galerie pour en juger."]) == 0  # une phrase
    assert lire(["12/05"]) == 0 and lire(["31/12"]) == 0  # des dates
    assert lire(["2 photos"]) == 0  # sous 3, pas un compteur de galerie


def test_la_lecture_d_une_page_note_ce_qu_elle_annonce():
    html = avec_annonce(trois_photos(), "24 photos")
    assert liens.lire_html(html, LIEN).annoncees == 24
    md = f"## Description\n\n{'Une maison calme. ' * 10}\n\n24 photos\n\n" + "\n".join(f"![]({u})" for u in PHOTOS[:3])
    assert liens.lire_markdown(md, "Maison", LIEN).annoncees == 24
    assert liens.lire_html(page_html(), LIEN).annoncees == 0


def test_trois_photos_lues_sur_vingt_quatre_ne_suffisent_pas():
    p = liens.lire_html(avec_annonce(trois_photos(), "24 photos"), LIEN)
    assert p.sures == 3 and not p.suffit()
    p.annoncees = 0
    assert p.suffit()  # sans nombre annoncé, la règle d'avant
    p.annoncees = 3
    assert p.suffit()  # annoncées et lues
    p.annoncees, p.sures = 500, 80
    assert p.suffit()  # le plafond d'une fiche


# Le lecteur suivant est tenté

def test_la_page_qui_en_annonce_plus_passe_au_rendu_et_garde_la_plus_longue_liste(tmp_path, monkeypatch):
    appels = []
    direct = avec_annonce(trois_photos(), "24 photos")
    o, s, composees = monter(tmp_path, monkeypatch, Site(direct), Portails(""), rendu_de(page_html(), appels))
    r = run(o["lire_lien"](LIEN, Tour(GREG, "t1")))
    assert appels, "le rendu n'a pas été tenté"
    assert "13 photo(s)" in r and "la page en annonce 24" in r
    assert "Il manque des photos : 13 lues sur 24 annoncées par la page" in r
    assert "sans inventer de raison" in r and "t'envoyer ici les photos" in r


def test_sans_nombre_annonce_trois_photos_suffisent_toujours(tmp_path, monkeypatch):
    appels = []
    o, s, composees = monter(tmp_path, monkeypatch, Site(trois_photos()), Portails(""), rendu_de(page_html(), appels))
    r = run(o["lire_lien"](LIEN, Tour(GREG, "t1")))
    assert appels == [] and "3 photo(s)" in r and "Il manque des photos" not in r


def test_une_page_qui_annonce_ce_qu_elle_donne_ne_va_pas_plus_loin(tmp_path, monkeypatch):
    appels = []
    direct = avec_annonce(trois_photos(), "3 photos")
    o, s, composees = monter(tmp_path, monkeypatch, Site(direct), Portails(""), rendu_de(page_html(), appels))
    r = run(o["lire_lien"](LIEN, Tour(GREG, "t1")))
    assert appels == [] and "3 photo(s)" in r and "Il manque des photos" not in r


def test_la_fiche_dit_le_compte_et_ne_pretend_pas_qu_elles_y_sont_toutes(tmp_path, monkeypatch):
    direct = avec_annonce(trois_photos(), "24 photos")
    o, s, composees = monter(tmp_path, monkeypatch, Site(direct), Portails(""))
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), lien=LIEN, titre="Maison familiale à Conches"))
    assert len(composees[-1][1]) == 3
    assert "3 lues sur 24 annoncées par la page" in r and "sans inventer de raison" in r and "toutes celles" not in r


# Une même photo, plusieurs fois

def test_une_meme_photo_en_trois_resolutions_ne_compte_qu_une_fois(tmp_path):
    u = [f"https://cdn-photos.example.net/biens/9/p{i}.jpg" for i in range(1, 5)]
    site = Site(images={u[0]: image(1, (1600, 1067)), u[1]: image(1, (1200, 800)), u[2]: image(1, (900, 600), 60), u[3]: image(2)})
    bilan = run(lecteur(site).photos(u, tmp_path))
    assert [x[0] for x in bilan.gardees] == [u[0], u[3]] and bilan.doublons == 2


def test_deux_photos_differentes_restent_deux(tmp_path):
    u = [f"https://cdn-photos.example.net/biens/9/p{i}.jpg" for i in range(1, 7)]
    site = Site(images={x: image(i + 10) for i, x in enumerate(u)})
    bilan = run(lecteur(site).photos(u, tmp_path))
    assert len(bilan.gardees) == 6 and bilan.doublons == 0


def test_les_images_d_essai_de_la_suite_restent_distinctes(tmp_path):
    site = Site()
    bilan = run(lecteur(site).photos(PHOTOS, tmp_path))
    assert len(bilan.gardees) == 13 and bilan.doublons == 0  # des aplats de couleurs différentes : pas des doubles


# Un carrousel d'<img> paresseuses (un portail rendu côté serveur : 22 photos, une seule dans les données structurées)

CDN_P = "https://cdn-photos.example.net/f_auto"


def url_taille(taille: str, ident: str, bien: str = "4821") -> str:
    return f"{CDN_P}/t_web_dp_{taille}/listings/v2/h9/{bien}/image/{ident}.jpg"


def page_carrousel(n: int = 22) -> str:
    ids = [f"{i:032x}" for i in range(1, n + 1)]
    tranches = "".join(
        f'<li class="HgSlider_splideSlideCenter_1 splide__slide"><div class="ImageGallery_galleryWrapper_d50" data-v-1><!---->'
        f'<img loading="{"eager" if k == 0 else "lazy"}" src="{url_taille("small", i)}" srcset="{url_taille("small", i)} 800w, '
        f'{url_taille("large", i)} 1500w, {url_taille("fullscreen", i)} 2000w" alt=""></div></li>' for k, i in enumerate(ids))
    voisins = "".join(
        f'<li class="splide__slide"><div class="SimilarCard_card_1"><img src="{url_taille("small", f"{900 + k:032x}", "777")}"></div></li>'
        for k in range(6))
    return (f'<!doctype html><html><head><title>Appartement exceptionnel | Portail</title>'
            f'<meta property="og:image" content="{url_taille("small", ids[0])}"></head><body><main><h1>Appartement exceptionnel</h1>'
            f'<div class="HgSlider_splide_1 splide"><div class="splide__track"><ul class="splide__list">{tranches}</ul></div></div>'
            f'<h2>Description</h2><p>{"Un appartement de 325 m² au cœur de Genève, lumineux et rénové avec soin. " * 4}</p>'
            f'<section><h2>Biens similaires</h2><div class="splide"><ul class="splide__list">{voisins}</ul></div></section>'
            f'</main></body></html>')


def site_carrousel(n: int = 22) -> Site:
    return Site(page_carrousel(n), {url_taille(t, f"{i:032x}", b): jpeg(i + 40 * (b == "777"))
                                    for i in range(1, n + 1) for t in ("small", "large", "fullscreen") for b in ("4821",)})


def test_les_img_paresseuses_d_un_carrousel_se_lisent_en_grande_taille():
    p = liens.lire_html(page_carrousel(), LIEN)
    u = liens.dedoublonner(p.images)
    assert p.sures == 22 and len(u) == 22
    assert all("t_web_dp_fullscreen" in x for x in u)  # la plus grande du srcset
    assert not any("/777/" in x for x in p.images)  # pas les biens voisins


def test_la_meme_photo_en_trois_tailles_n_a_qu_une_cle():
    assert len({liens.cle_image(url_taille(t, "ab" * 16)) for t in ("small", "large", "fullscreen")}) == 1
    assert liens.cle_image(url_taille("small", "ab" * 16)) != liens.cle_image(url_taille("small", "cd" * 16))


def test_la_lecture_directe_d_un_carrousel_suffit_sans_le_rendu(tmp_path, monkeypatch):
    appels = []
    o, s, composees = monter(tmp_path, monkeypatch, site_carrousel(), Portails(""), rendu_de(page_html(), appels))
    r = run(o["lire_lien"](LIEN, Tour(GREG, "t1")))
    assert appels == [] and "22 photo(s)" in r and "Il manque des photos" not in r


def test_un_compteur_qui_compte_un_plan_ne_fait_pas_manquer_une_photo():
    assert not liens.photos_manquantes(23, 22) and liens.photos_manquantes(23, 21)  # à partir de 10 annoncées, une de moins passe
    assert liens.photos_manquantes(8, 7) and not liens.photos_manquantes(8, 8)  # sous 10, exact
    assert liens.photos_manquantes(24, 3) and not liens.photos_manquantes(0, 0) and not liens.photos_manquantes(500, 79)
