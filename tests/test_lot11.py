"""Lot 11 : le catalogue des 283 agents d'agency-agents, en modèles prêts à l'emploi."""

import hashlib
import importlib.util
import json
import re
import shutil
from collections import Counter
from pathlib import Path

import pytest
from test_gabarits import atelier  # noqa: F401 (fixture)
from test_lot5 import MEGGA, jeton_client

from atelier import gabarits, regles
from atelier.regles import Refus
from noyau import config as configuration

CATALOGUE = gabarits.CATALOGUE_DIR
RACINE = Path(__file__).resolve().parent.parent
COMMIT = "8ae6164602c95ca78828b148b9052460ee426885"
# Les catégories d'agency-agents au 20.11.2026 et leur nombre d'agents (283 en tout).
PAR_CATEGORIE = {"engineering": 66, "specialized": 59, "marketing": 37, "game-development": 21, "gis": 13, "security": 12,
                 "design": 10, "testing": 9, "sales": 9, "project-management": 7, "paid-media": 7, "support": 6,
                 "spatial-computing": 6, "product": 6, "academic": 6, "finance": 5, "healthcare": 3, "research": 1}
SANTE = {"healthcare-clinical-evidence-agent", "healthcare-innovation-strategist", "healthcare-sovereign-health-systems-agent",
         "healthcare-aging-parent-care-companion", "healthcare-customer-service", "healthcare-marketing-compliance",
         "medical-billing-coding-specialist"}
JURIDIQUE = {"legal-billing-time-tracking", "legal-client-intake", "legal-document-review", "support-legal-compliance-checker",
             "data-privacy-officer", "healthcare-marketing-compliance", "finance-tax-strategist", "study-abroad-advisor",
             "real-estate-buyer-seller"}
IMMOBILIER = {"real-estate-buyer-seller"}
ADAPTES = {"security-penetration-tester", "security-blockchain-security-auditor", "security-architect",
           "security-appsec-engineer", "security-cloud-security-architect", "security-threat-detection-engineer",
           "security-threat-intelligence-analyst"}


def socle(nom: str) -> str:
    return (CATALOGUE / nom).read_text(encoding="utf-8").strip()


def script():
    spec = importlib.util.spec_from_file_location("catalogue_agency_agents", RACINE / "scripts" / "catalogue_agency_agents.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_les_283_agents_sont_installes_par_categorie():
    assert len(gabarits.CATALOGUE) == 283
    assert Counter(g["categorie"] for g in gabarits.CATALOGUE.values()) == PAR_CATEGORIE
    assert list(gabarits.MODELES)[:2] == list(gabarits.GABARITS)   # les gabarits écrits dans le code d'abord, inchangés
    assert not set(gabarits.GABARITS) & set(gabarits.CATALOGUE)
    for ident, g in gabarits.CATALOGUE.items():
        s = g["source"]
        assert s["licence"] == "MIT" and s["commit"] == COMMIT and s["depot"].endswith("/agency-agents"), ident
        assert len(s["chemins"]) == 1 and s["chemins"][0].startswith(g["categorie"] + "/"), ident
        assert Path(s["chemins"][0]).stem == ident, ident
    assert (gabarits.ICI / "LICENCE-agency-agents.txt").read_text(encoding="utf-8").startswith("MIT License")


def test_chaque_modele_du_catalogue_est_pret_a_l_emploi():
    """Un client créé d'après n'importe quel modèle du catalogue est valide et prêt à mettre en service."""
    for ident, g in gabarits.CATALOGUE.items():
        conf = configuration.lire(gabarits.nouvelle_config(ident, {"id": "essai", "entreprise": "Essai", "zone": "suisse"}, "Lea"))
        assert regles.manques(conf) == [], ident
        assert conf.metier == "general" and conf.outils == () and conf.roles is None, ident
        assert regles.consignes_de_gabarit(conf.consignes), ident   # reconnues comme celles d'un modèle, pas du sur-mesure
        for texte in (conf.consignes, g["titre"], g["description"]):
            assert not re.search(r"[\u2014\u2013\u00b7]", texte), ident


def test_les_consignes_sont_le_socle_les_garde_fous_puis_le_role():
    for ident, g in gabarits.CATALOGUE.items():
        consignes = g["reglages"]["consignes"]
        attendu = "\n\n".join([socle("_catalogue.md"), *(socle(f"_{x}.md") for x in g["garde_fous"])])
        assert consignes.startswith(attendu + "\n\n") and len(consignes) <= 8000, ident
        assert len(consignes) > len(attendu) + 500, ident   # le rôle de la source est bien là
        assert "medical advice" in consignes and "legal advice" in consignes, ident   # pour tous, par le socle


def test_les_socles_ne_promettent_que_ce_que_l_agent_sait_faire():
    """Sur main, l'agent n'a ni le transfert à un humain (lot 9.3) ni les demandes notées (lot 9.4) : les socles et
    les rôles ne nomment aucun de ces outils, et ne promettent pas de transmettre une question à l'équipe."""
    for g in gabarits.CATALOGUE.values():
        c = g["reglages"]["consignes"]
        assert "passer_la_main" not in c and "enregistrer_lead" not in c
    for nom in ("_catalogue.md", "_securite.md", "_sante.md", "_juridique.md", "_immobilier.md"):
        assert not re.search(r"transmit|forward|pass (it|the question) on", socle(nom)), nom


def test_les_textes_de_l_agent_sont_en_anglais():
    """Les agents servent dans toutes les langues : leurs consignes et leur ton sont en anglais (comme le rôle de la
    source), et l'agent répond dans la langue de la personne. Rien n'y suppose le français."""
    for nom in ("_catalogue.md", "_securite.md", "_sante.md", "_juridique.md", "_immobilier.md"):
        assert not re.search(r"\b(tu|ne|jamais|personne|entreprise|français)\b|[éèàç]", socle(nom), re.I), nom
    assert "language of the person" in socle("_catalogue.md")
    for ident, g in gabarits.CATALOGUE.items():
        assert g["reglages"]["ton"] == "professional, clear and precise, formal address", ident


def test_les_douze_agents_de_securite_passent_la_regle_defensive():
    securite = {k: g for k, g in gabarits.CATALOGUE.items() if g["categorie"] == "security"}
    assert len(securite) == 12
    regle = socle("_securite.md")
    assert "strictly defensive" in regle and "malicious software" in regle and "get around a protection" in regle
    for ident, g in securite.items():
        assert "securite" in g["garde_fous"] and regle in g["reglages"]["consignes"], ident
        role = g["reglages"]["consignes"].split(regle, 1)[1]
        assert not re.search(r"red team|purple team|proof.of.concept|proof of exploitability|underground|dark web|"
                             r"malware sample|infrastructure scanning|social engineering", role, re.I), ident
    # Ceux qui dépassaient la règle sont adaptés, et le disent dans leur fichier.
    assert {k for k in securite if "adapte:" in (CATALOGUE / "security" / f"{k}.md").read_text(encoding="utf-8")} == ADAPTES
    pentest = securite["security-penetration-tester"]
    assert pentest["titre"] == "Penetration Test Coordinator" and "never run an attack" in pentest["reglages"]["consignes"]
    # Hors de la catégorie security, aucun modèle n'a besoin de la règle : le socle interdit déjà d'attaquer ou de contourner.
    assert "get around a protection" in socle("_catalogue.md")


def test_sante_et_juridique_sans_avis_et_la_sante_pas_aux_etats_unis():
    assert {k for k, g in gabarits.CATALOGUE.items() if "sante" in g["garde_fous"]} == SANTE
    assert {k for k, g in gabarits.CATALOGUE.items() if "juridique" in g["garde_fous"]} == JURIDIQUE
    assert "144" in socle("_sante.md") and "never give medical advice" in socle("_sante.md")
    assert "never give legal advice" in socle("_juridique.md") and "deadline" in socle("_juridique.md")
    assert set(gabarits.PAS_AUX_ETATS_UNIS) == SANTE
    usa = {"id": "essai", "entreprise": "Essai", "zone": "etats-unis"}
    for ident in SANTE:
        with pytest.raises(Refus, match="zone États-Unis"):
            gabarits.nouvelle_config(ident, usa, "Lea")
        with pytest.raises(Refus, match="zone États-Unis"):
            gabarits.reglages_pour(ident, {"zone": "etats-unis"})
    for ident in JURIDIQUE - SANTE:   # sans numéro d'urgence suisse : ouverts aux États-Unis
        configuration.lire(gabarits.nouvelle_config(ident, usa, "Lea"))


def test_l_agent_immobilier_sert_dans_tous_les_pays():
    """Réécrit pour tous les pays : plus rien de propre aux États-Unis, et deux garde-fous, le droit puis l'immobilier."""
    assert {k for k, g in gabarits.CATALOGUE.items() if "immobilier" in g["garde_fous"]} == IMMOBILIER
    agent = gabarits.CATALOGUE["real-estate-buyer-seller"]
    assert agent["garde_fous"] == ["juridique", "immobilier"] and "adapte:" in (
        CATALOGUE / "specialized" / "real-estate-buyer-seller.md").read_text(encoding="utf-8")
    assert not re.search(r"fair housing|earnest|escrow|HUD-1|ALTA|FHA|lead paint|\bHOA\b|\bMLS\b|by state|attorney",
                         agent["reglages"]["consignes"] + agent["description"], re.I)
    configuration.lire(gabarits.nouvelle_config("real-estate-buyer-seller", {"id": "essai", "entreprise": "Essai", "zone": "etats-unis"}, "Lea"))


def test_le_catalogue_se_choisit_dans_l_atelier(atelier):  # noqa: F811
    t = atelier
    ids = [g["id"] for g in t.get("/atelier/gabarits", headers=MEGGA).json()["gabarits"]]
    assert len(ids) == 285 and ids[:2] == list(gabarits.GABARITS)
    corps = {"gabarit": "security-architect", "nom_agent": "Lea",
             "client": {"id": "cabinet-x", "entreprise": "Cabinet X", "zone": "europe"}}
    r = t.post("/atelier/clients", headers=MEGGA, json=corps)
    assert r.status_code == 201, r.text
    config = t.get("/atelier/clients/cabinet-x/versions/1", headers=MEGGA).json()["config"]
    assert config["consignes"] == gabarits.CATALOGUE["security-architect"]["reglages"]["consignes"]
    client = jeton_client(t, "cabinet-x")   # le client passe lui-même à un autre modèle du catalogue, l'essaie et le met en service
    r = t.post("/atelier/clients/cabinet-x/gabarit", headers=client, json={"gabarit": "marketing-seo-specialist"})
    assert r.status_code == 201 and r.json()["manques"] == [], r.text
    assert r.json()["config"]["consignes"] == gabarits.CATALOGUE["marketing-seo-specialist"]["reglages"]["consignes"]
    assert t.post("/atelier/clients/cabinet-x/versions/2/essai", headers=client, json={"message": "Bonjour"}).status_code == 200
    assert t.post("/atelier/clients/cabinet-x/versions/2/activer", headers=client).status_code == 200


def copie(dossier: Path) -> Path:
    shutil.copytree(CATALOGUE, dossier / "catalogue")
    return dossier / "catalogue"


@pytest.mark.parametrize("avant, apres, message", [
    ("garde_fous: [securite]", "garde_fous: []", "toujours le garde-fou securite"),
    ("categorie: security", "categorie: marketing", "celle de son dossier"),
    ("licence: MIT", "licence: GPL", "licence MIT"),
    ("garde_fous: [securite]", "garde_fous: [securite, magie]", "garde_fous"),
])
def test_un_modele_mal_forme_arrete_le_chargement(tmp_path, avant, apres, message):
    dossier = copie(tmp_path)
    f = dossier / "security" / "security-architect.md"
    f.write_text(f.read_text(encoding="utf-8").replace(avant, apres, 1), encoding="utf-8")
    with pytest.raises(ValueError, match=message) as e:
        gabarits.charger_catalogue(dossier)
    assert "security/security-architect.md" in str(e.value)


def test_un_nom_deja_pris_ou_des_consignes_trop_longues_arretent_le_chargement(tmp_path):
    dossier = copie(tmp_path)
    with pytest.raises(ValueError, match="déjà pris"):
        gabarits.charger_catalogue(dossier, pris={"security-architect": {}})
    f = dossier / "security" / "security-architect.md"
    _, entete, _ = f.read_text(encoding="utf-8").split("---\n", 2)
    f.write_text("---\n" + entete + "---\n" + "x" * 6000 + "\n", encoding="utf-8")
    with pytest.raises(ValueError, match="8000"):
        gabarits.charger_catalogue(dossier)


def test_le_script_nettoie_raccourcit_et_adapte():
    s = script()
    assert s.COMMIT == COMMIT and s.CATEGORIES == gabarits.CATEGORIES
    texte = "# Titre\n\nIntro \u2014 courte.\n\n## \U0001F9E0 Your Identity\n\n- a\n\n```bash\nrm -rf /\n```\n\n### Vide\n\n---\n\n## Learning & Memory\n\n- b"
    propre = s.nettoyer(texte)
    assert "rm -rf" not in propre and "\u2014" not in propre and "\U0001F9E0" not in propre and "### Vide" not in propre
    assert "## Your Identity" in propre and "---" not in propre
    court = s.raccourcir(propre, 2000)
    assert "Learning" not in court and court.index("Intro") < court.index("## Your Identity")
    long = "\n\n".join(f"## Section {i}\n\n" + "\n".join(f"- point {i}.{j} " + "x" * 60 for j in range(30)) for i in range(10))
    assert len(s.raccourcir("Intro.\n\n" + long, 3000)) <= 3000
    with pytest.raises(SystemExit, match="trouvé 0 fois"):
        s.adapter("security-architect", "une source qui a changé")
    assert s.INTERDITS_SECURITE.search("run atomic red team tests")


def test_le_chef_de_projet_reecrit_survit_au_script(monkeypatch):
    """La réécriture de MEGGA est dans le script : relancé, il rend le fichier livré, à l'identique, et dit qu'il l'a adapté."""
    m = script()
    chemin = "project-management/project-manager-senior.md"
    source = "---\nname: Senior Project Manager\ndescription: Laravel\n---\n# Agent\n\nUse Laravel and FluxUI.\n"
    monkeypatch.setattr(m, "git", lambda clone, *a: source)
    ident, contenu, resume = m.convertir(Path("."), "project-management", chemin)
    assert contenu == (CATALOGUE / chemin).read_text(encoding="utf-8")
    assert ident == "project-manager-senior" and resume["adapte"]
    assert not re.search(r"laravel|fluxui|livewire|memory-bank", contenu, re.I)


def test_l_agent_immobilier_reecrit_survit_au_script(monkeypatch):
    m = script()
    chemin = "specialized/real-estate-buyer-seller.md"
    source = "---\nname: Real Estate Buyer & Seller\ndescription: Earnest money\n---\n# Agent\n\nUse the HUD-1 form.\n"
    monkeypatch.setattr(m, "git", lambda clone, *a: source)
    ident, contenu, resume = m.convertir(Path("."), "specialized", chemin)
    assert contenu == (CATALOGUE / chemin).read_text(encoding="utf-8")
    assert ident == "real-estate-buyer-seller" and resume["adapte"] and resume["garde_fous"] == ["juridique", "immobilier"]


def consignes_d_avant() -> str:
    """Les consignes du chef de projet telles que l'atelier les composait avant sa réécriture."""
    ancien = (Path(__file__).parent / "donnees" / "chef-de-projet-avant.md").read_text(encoding="utf-8").strip()
    # Le socle de ce jour-là : à figer dans tests/donnees si `_catalogue.md` change (l'empreinte ci-dessous le dira).
    return socle("_catalogue.md") + "\n\n" + ancien


def test_les_consignes_d_avant_une_reecriture_restent_celles_d_un_modele():
    consignes = consignes_d_avant()
    assert "Laravel" in consignes and consignes not in gabarits.CONSIGNES_CONNUES
    assert regles.consignes_de_gabarit(consignes)
    assert not regles.consignes_de_gabarit(consignes + "\nNever sell on Sundays.")   # retouché : sur mesure


def test_un_client_d_avant_la_reecriture_change_encore_de_modele(atelier):  # noqa: F811
    """Par les routes : il prend le modèle réécrit, puis un autre, les met en service et revient à son ancienne version."""
    t, base = atelier, "/atelier/clients/cabinet-x"
    corps = {"gabarit": "project-manager-senior", "nom_agent": "Lea",
             "client": {"id": "cabinet-x", "entreprise": "Cabinet X", "zone": "europe"}}
    assert t.post("/atelier/clients", headers=MEGGA, json=corps).status_code == 201
    r = t.post(f"{base}/versions", headers=MEGGA, json={"changements": {"consignes": consignes_d_avant()}})
    assert r.status_code == 201 and r.json()["config"]["consignes"] == consignes_d_avant(), r.text
    assert t.post(f"{base}/versions/2/activer", headers=MEGGA, json={"forcer": True}).status_code == 200
    client = jeton_client(t, "cabinet-x")
    for numero, ident in ((3, "project-manager-senior"), (4, "marketing-seo-specialist")):
        r = t.post(f"{base}/gabarit", headers=client, json={"gabarit": ident, "base": 2})
        assert r.status_code == 201 and r.json()["version"] == numero, r.text
        assert r.json()["config"]["consignes"] == gabarits.CATALOGUE[ident]["reglages"]["consignes"]
        assert t.post(f"{base}/versions/{numero}/essai", headers=client, json={"message": "Bonjour"}).status_code == 200
        r = t.post(f"{base}/versions/{numero}/activer", headers=client)
        assert r.status_code == 200, r.text
    r = t.post(f"{base}/versions/2/activer", headers=client)
    assert r.status_code == 200, r.text


def test_aucune_consigne_livree_n_est_oubliee():
    """Un modèle dont le texte change (rôle, socle ou garde-fou) laisse des clients avec l'ancien. Si cet essai échoue :
    ajouter la nouvelle empreinte à tests/donnees/empreintes-consignes.json, et l'ancienne à ANCIENNES_CONSIGNES."""
    livrees = json.loads((Path(__file__).parent / "donnees" / "empreintes-consignes.json").read_text(encoding="utf-8"))
    actuelles = {k: hashlib.sha256(g["reglages"]["consignes"].encode("utf-8")).hexdigest() for k, g in gabarits.MODELES.items()}
    assert [k for k, e in actuelles.items() if e not in livrees.get(k, [])] == []   # chaque texte d'aujourd'hui est dans la liste
    connues = set(actuelles.values()) | gabarits.ANCIENNES_CONSIGNES
    assert [k for k, es in livrees.items() if not set(es) <= connues] == []   # chaque texte livré est encore reconnu
