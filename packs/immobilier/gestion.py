"""La gestion du site d'une agence (son API /api/gestion/…), appelée au nom d'un compte de gestionnaire.

Repris d'Alix FSP (gestion.js) : la clé partagée avec le site (secret GESTION_CLE) et le compte du
gestionnaire (secret GESTIONNAIRES, noyau/roles.py), en en-tête. Les outils des packs (annonces, photos,
fiches…) passent tous par ici. Rien d'une agence en particulier : l'adresse et les sites viennent de sa
configuration (Config.gestion).
"""

from __future__ import annotations

import re

import httpx

from noyau import panneau
from noyau.config import Gestion as ReglageGestion

# Les routes de l'API de gestion que les outils appellent, et elles seules. Un identifiant venu du modèle y entre :
# rien ne doit pouvoir couper le chemin (« # », « ? »), le détourner (« .. », « %2e ») ni lui ajouter un segment
# (« villa/visibilite ») ; « retirer_video(slug="villa#") » appelait sinon DELETE /annonces/villa.
SLUG = r"[a-z0-9][a-z0-9-]{0,119}"
CHEMIN = re.compile(
    r"/(?:resume|clients|annonces|vitrine|vitrine/correspondances|alix/reglages|acces/site|acces/(?:porte|verrou)/[a-z0-9][a-z0-9-]{0,39}"
    rf"|annonces/{SLUG}(?:/(?:fiche|acces|cle|photos|documents|videos|visibilite|prive))?"
    # Une recherche, ses biens, un bien envoyé au client (POST …/envois, gestion/clients.mjs du site) et sa réponse ou sa
    # relance (PUT …/envois/<n>).
    r"|clients/recherches(?:/[A-Za-z0-9_-]{1,64}(?:/biens|/envois(?:/[0-9]{1,9})?)?)?"
    # L'état d'un bien envoyé au client depuis Match (gestion/envoi-match.mjs du site), poussé par bien_au_client.py.
    r"|clients/correspondances/envoi/etat"
    # Les accès nominatifs aux sites (gestion/personnes.mjs du site, 06.12.2026) : la liste, un accès, son mot de passe.
    r"|personnes(?:/[0-9a-f]{12}(?:/mot-de-passe)?)?"
    # Les notes du courtier (gestion/notes.mjs du site, 14.12.2026) : la liste, une note, la corbeille, la remise, un ajout,
    # le rappel (sa pose, son retrait, la réservation de son envoi et son état, contrat de l'étape 4) ; un groupe neuf et le
    # groupe d'une note (contrat des groupes). Les routes qui renomment, défont ou jettent un groupe restent fermées à Alix.
    r"|notes(?:/(?:n[0-9a-f]{12}|fr[0-9a-f]{10})(?:/(?:corbeille|restaurer|ajouts|rappel|groupe))?)?|notes/groupes)"
)
# Une pièce déposée dans le panneau d'Alix (lot 4 du panneau, gestion/alix-pieces.mjs du site) : ses octets, lus par
# l'aiguillage des envois (noyau/panneau.py) ; la gestion ne la sert qu'au compte dont le panneau est ouvert.
PIECE_DU_PANNEAU = re.compile(r"/alix/pieces/p[0-9a-f]{24}")
# Une pièce du panneau, au plus : un PDF de 30 Mo (POIDS_DOCUMENT de la gestion).
PIECE_MAX = 30 * 1024 * 1024


def en_essai(gestion, compte: str | None) -> bool:
    """Ce compte a-t-il les réglages en essai (Config.gestion.essai_comptes) ? Sans liste, tous."""
    reglage = getattr(gestion, "reglage", None)
    return reglage is None or reglage.en_essai(compte)


def relances_ouvertes(gestion, compte: str | None) -> bool:
    """Ce compte peut-il répondre aux relances des biens envoyés ? `envois` allumé, tous (la gestion n'en pose que pour les
    comptes de sa liste) ; éteint, ceux de l'essai."""
    return bool(getattr(getattr(gestion, "reglage", None), "envois", False)) or en_essai(gestion, compte)


def allume(gestion, nom: str, compte: str | None) -> bool:
    """Le réglage `nom` de la gestion (panneau, recherches_nouvelles) vaut-il pour ce compte ?"""
    reglage = getattr(gestion, "reglage", None)
    return reglage is not None and bool(getattr(reglage.pour(compte), nom, False))


class GestionErreur(Exception):
    def __init__(self, statut: int, message: str):
        super().__init__(message)
        self.statut = statut
        self.message = message


class Gestion:
    def __init__(self, reglage: ReglageGestion, cle: str, transport: httpx.AsyncBaseTransport | None = None, delai: float = 60):
        if not cle:
            raise ValueError("GESTION_CLE manquante")
        self.reglage = reglage
        self._url = reglage.url.rstrip("/")
        self._cle = cle
        self._transport = transport
        self._delai = delai

    def _entetes(self, compte: str) -> dict:
        """La clé et le compte ; pendant un tour du panneau d'Alix (noyau/panneau.py), son identifiant en x-alix-tour, que
        la gestion reporte sur les actions qu'elle écrit. Hors de ce tour, rien d'autre."""
        entetes = {"authorization": f"Bearer {self._cle}", "x-gestion-compte": compte}
        if (tour := panneau.TOUR.get()) is not None:
            entetes["x-alix-tour"] = tour["tour"]
        return entetes

    async def appel(self, compte: str, methode: str, chemin: str, corps=None, fichiers=None, params=None,
                    brut: tuple[bytes, str] | None = None, delai: float | None = None) -> dict:
        """Un appel à la gestion au nom de ce compte ; une panne ou un refus devient une GestionErreur (statut 0 : sans réponse).

        `fichiers` : un formulaire multipart ; `brut` : (octets, type) envoyés tels quels (un PDF, une vidéo) ; `delai` : en
        secondes, à la place de celui de la gestion (une vidéo de 100 Mo met plus d'une minute à monter)."""
        if not compte:
            raise GestionErreur(403, "aucun compte de gestion pour cette personne")
        if not CHEMIN.fullmatch(chemin):
            raise GestionErreur(400, "chemin de gestion")
        entetes = self._entetes(compte)
        options: dict = {"params": params}
        if brut is not None:
            options["content"], entetes["content-type"] = brut
        elif fichiers is not None:
            options["files"], options["data"] = fichiers, corps
        elif corps is not None:
            options["json"] = corps
        try:
            async with httpx.AsyncClient(transport=self._transport, timeout=delai or self._delai) as c:
                r = await c.request(methode, f"{self._url}/api/gestion{chemin}", headers=entetes, **options)
        except httpx.HTTPError as e:
            raise GestionErreur(0, f"la gestion ne répond pas ({type(e).__name__})") from e
        try:
            donnees = r.json()
        except ValueError:
            donnees = {}
        if r.status_code >= 400:
            raise GestionErreur(r.status_code, str((donnees or {}).get("erreur") or f"la gestion répond {r.status_code}")[:300])
        panneau.noter_chemin(chemin)  # pendant un tour du panneau seulement ; une carte pour ce qui a répondu
        return donnees if isinstance(donnees, dict) else {"donnees": donnees}

    async def octets(self, compte: str, chemin: str, maximum: int = 15_000_000) -> bytes:
        """Un fichier du site lu sous la gestion (une photo : /gestion/images/<fichier>), ou une pièce déposée dans le
        panneau d'Alix (/alix/pieces/<clé>, sous l'API de la gestion)."""
        if PIECE_DU_PANNEAU.fullmatch(chemin):
            adresse = f"{self._url}/api/gestion{chemin}"
        elif not chemin.startswith("/gestion/") or ".." in chemin or re.search(r"[?#%\s\\]", chemin):
            raise GestionErreur(400, "chemin de fichier")
        else:
            adresse = f"{self._url}{chemin}"
        try:
            async with httpx.AsyncClient(transport=self._transport, timeout=self._delai) as c:
                r = await c.get(adresse, headers=self._entetes(compte))
        except httpx.HTTPError as e:
            raise GestionErreur(0, f"la gestion ne répond pas ({type(e).__name__})") from e
        if r.status_code >= 400 or len(r.content) > maximum:
            raise GestionErreur(r.status_code, "fichier absent ou trop lourd")
        return r.content

    def lien_signe(self, dossier: str, fichier: str, duree: int = 3600, maintenant: float | None = None) -> str:
        """Un lien temporaire vers une photo ou une vidéo du site (que Meta va chercher lui-même), signé de la clé."""
        import hashlib
        import hmac
        import time

        prefixe = {"images": "photo", "videos": "video"}[dossier]
        fin = int((time.time() if maintenant is None else maintenant) + duree)
        signature = hmac.new(self._cle.encode(), f"{prefixe}:{fichier}:{fin}".encode(), hashlib.sha256).hexdigest()
        return f"{self._url}/{dossier}/{fichier}?jeton={fin}.{signature}"

    def site_du_bien(self, identifiant: str) -> str:
        """L'adresse du site d'un bien : celui de son préfixe (« marbella-… ») s'il en a un, sinon le site principal."""
        for prefixe, url in self.reglage.sites.items():
            if str(identifiant).startswith(f"{prefixe}-"):
                return url.rstrip("/")
        return self._url
