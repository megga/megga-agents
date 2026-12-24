"""Un bien envoyé au client depuis l'écran Match de la gestion (demande d'un courtier, 24.12.2026 ; Config.gestion.envoi_match).

La gestion contrôle (la recherche, le bien en ligne, l'accord du client), garde l'état et l'affiche ; ici, l'envoi et ce que Meta
en dit. Une clé de 32 caractères hexadécimaux, tirée par la gestion, relie les deux : la même clé ne fait partir qu'un message.

  1. POST /site/match (noyau/app.py) : les refus connus tout de suite sont rendus ; sinon l'envoi est rangé, « en_route ».
  2. En tâche de fond : la fiche anonyme composée et déposée chez Meta, puis le message et ses deux boutons. Dans les 24 heures
     d'un message du client, le texte ; au-delà, le modèle Meta « bien » (« bien_en »), sans repli par un autre.
  3. Les accusés de Meta (noyau/whatsapp.py, lire_accuses), qui rendent le repère « bien:<clé> ».
  4. Le bouton touché : « Recevoir la fiche » l'envoie, une fois ; « Pas pour moi » n'envoie rien.
  5. Chaque état poussé à la gestion au nom du compte du courtier, repris par l'échéance, un jour au plus.

L'envoi est rangé dans les états du client (stockage.Etats), que son effacement emporte : le compte du courtier, jamais un numéro
ni un nom. L'adresse du bien ne part jamais : un texte qui nomme sa rue est refusé, la fiche porte la commune."""

from __future__ import annotations

import asyncio
import logging
import re
import time
import weakref

from noyau.whatsapp import depart_incertain, fenetre_ouverte

from . import fiche as fiches
from .annonces import Services, bien_public, court, fiche_du_site, nomme_la_rue, rue_de
from .gestion import GestionErreur
from .reseau import DUREE_ENVOI, JOUR, Reseau, numero_international
from .visiteurs import EN_COURS_MAX, ENVOIS_PAR_JOUR, Visiteurs

log = logging.getLogger("megga.bien_au_client")

PREFIXE = "bien:"  # le repère d'un envoi (bien:<clé>) et les charges de ses boutons (bien:oui:<clé>, bien:non:<clé>)
CHARGE = re.compile(r"bien:(oui|non):([0-9a-f]{32})")
PREFIXE_ETAT = "bien_"  # sa clé dans les états du client : 37 caractères, 40 au plus (megga_etats)
VERROU = "bien_au_client"  # sous Postgres, le verrou des écritures (stockage.ecriture)
ETAT_GESTION = "/clients/correspondances/envoi/etat"
# Le 404 de la gestion qui ne connaît pas l'envoi (envoi-match.mjs, etatPousse) : le seul qui l'efface ici. Un autre 404 vient de
# sa liste de comptes, fermée ou illisible un instant : l'état se repousse.
ENVOI_INCONNU = "Envoi introuvable."
# Un état n'avance que vers la droite : un accusé arrivé avant la fin de l'envoi l'emporte sur « envoye », et ce qui était
# incertain se précise.
RANGS = {e: i for i, e in enumerate(("en_route", "incertain", "echec", "envoye", "refuse", "remis"))}
# Les codes d'erreur de Meta qui disent que ce numéro ne peut pas recevoir le message (à confirmer au premier essai réel).
CODES_NUMERO = {"131026"}
GARDE = 35 * JOUR
MEDIA_GARDE = 29 * JOUR  # Meta garde un fichier déposé 30 jours
DELAI_FICHE = DUREE_ENVOI - 60  # la fiche composée et déposée ; l'envoi est dit incertain après EN_COURS_MAX
REESSAI = 900  # la gestion n'a pas pris un état : nouvel essai
BOUTONS = {"fr": ("Recevoir la fiche", "Pas pour moi"), "en": ("Receive the brochure", "Not for me")}
CHAMPS = {"cle", "slug", "numero", "langue", "variables", "texte"}


class Refus(Exception):
    """L'envoi ne part pas : `motif`, celui que la gestion montre (plafond, bloque, numero, equipe,
    partenaire, bien, modele, fiche, meta)."""

    def __init__(self, motif: str):
        super().__init__(motif)
        self.motif = motif


def lire_corps(d: dict) -> dict:
    """Le corps de POST /site/match, contrôlé ; ValueError sinon, sans rien citer de ce qu'il porte."""
    if set(d) != CHAMPS or not all(isinstance(d[c], str) for c in CHAMPS - {"variables"}):
        raise ValueError("corps : {cle, slug, numero, langue, variables, texte}")
    if not re.fullmatch(r"[0-9a-f]{32}", d["cle"]):
        raise ValueError("cle : 32 caractères hexadécimaux")
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,119}", d["slug"]):
        raise ValueError("slug : l'identifiant du bien")
    if d["langue"] not in BOUTONS or len(d["numero"]) > 40:
        raise ValueError("langue (fr ou en), numero")
    v = d["variables"]
    if not isinstance(v, list) or len(v) != 2 or not all(isinstance(x, str) and x.strip() and len(x) <= 300 for x in v):
        raise ValueError("variables : deux textes")
    if not d["texte"].strip() or len(d["texte"]) > 1024:  # le corps d'un message à boutons
        raise ValueError("texte : de 1 à 1024 caractères")
    return d


def numero_du_client(brut: str) -> str | None:
    """Comme numero_international, et les chiffres internationaux sans « + » (« 41791234567 »), tels que la gestion les range."""
    return numero_international(f"+{brut}" if re.fullmatch(r"[1-9]\d{7,14}", brut) else brut)


def avancer(ligne: dict, etat: str, motif: str | None = None) -> bool:
    """L'envoi passe à cet état, s'il est plus loin que le sien ; vrai s'il a changé."""
    if RANGS[etat] <= RANGS[ligne["etat"]]:
        return False
    ligne.update(etat=etat, motif=motif)
    return True


def inconnu(e: GestionErreur) -> bool:
    """La gestion n'a pas (ou plus) cet envoi : le client y a été effacé."""
    return e.statut == 404 and e.message == ENVOI_INCONNU


def rendu(ligne: dict) -> dict:
    return {"etat": ligne["etat"], "motif": ligne["motif"]}


def montre(ligne: dict) -> dict:
    """Ce que la gestion montre d'un envoi, et qu'on lui pousse."""
    return {**rendu(ligne), "reponse": ligne["reponse"]}


class BienAuClient:
    def __init__(self, s: Services, reseau: Reseau, visiteurs: Visiteurs):
        self.s, self.reseau, self.visiteurs = s, reseau, visiteurs
        # Un état à la fois par envoi : deux appels ensemble arriveraient à la gestion dans le désordre.
        self._verrous: weakref.WeakValueDictionary[str, asyncio.Lock] = weakref.WeakValueDictionary()
        self._purge_le = 0.0

    def ouvert(self, compte: str | None) -> bool:
        """Allumé, pour tout compte de GESTIONNAIRES : la gestion dit lesquels ont le bouton (acces/envoi-match-comptes.json)."""
        return bool(compte) and bool(getattr(getattr(self.s.gestion, "reglage", None), "envoi_match", False))

    # L'état de l'envoi

    def _changer(self, cle: str, f) -> bool:
        """Applique f(ligne, états) à l'envoi dans une transaction ; ce qu'elle change (elle rend vrai) est rangé, et ce que la
        gestion montre lui sera dit. Faux si rien n'a changé, si l'envoi n'est plus là (le client effacé) ou si le réglage est éteint pour son
        courtier. Hors de la boucle."""
        with self.s.etats.ensemble("", verrou=VERROU) as etats:
            trouve = etats.trouver(PREFIXE_ETAT + cle)
            if trouve is None or not self.ouvert(trouve[1]["compte"]):
                return False
            personne, ligne = trouve
            avant = montre(ligne)
            if not f(ligne, etats):
                return False
            if montre(ligne) != avant:
                ligne["a_dire"] = {"depuis": time.time(), "apres": 0}
            etats.pour(personne).ecrire(PREFIXE_ETAT + cle, ligne)
            return True

    async def _noter(self, cle: str, f) -> bool:
        """_changer, puis l'état neuf poussé à la gestion, à part."""
        if not await asyncio.to_thread(self._changer, cle, f):
            return False
        self.s.conversations._lancer(self._sans_echec(self._dire(cle)))
        return True

    async def _ranger(self, cle: str, **champs) -> bool:
        """Des champs que la gestion ne voit pas, rangés avec l'envoi ; faux s'il n'est plus là : le client a été effacé."""
        def ranger() -> bool:
            with self.s.etats.ensemble("", verrou=VERROU) as etats:
                trouve = etats.trouver(PREFIXE_ETAT + cle)
                if trouve is None:
                    return False
                etats.pour(trouve[0]).ecrire(PREFIXE_ETAT + cle, {**trouve[1], **champs})
                return True
        return await asyncio.to_thread(ranger)

    async def _connu(self, cle: str, compte: str) -> bool:
        """La gestion a-t-elle encore cet envoi ? Demandé juste avant d'écrire au client : effacé dans la gestion, il ne reçoit plus
        rien et l'envoi s'efface ici. « en_route », le premier des états, n'y change rien. Lève GestionErreur sans réponse."""
        corps = {"cle": cle, "etat": "en_route", "motif": None, "reponse": None}
        try:
            await self.s.gestion.appel(compte, "POST", ETAT_GESTION, corps=corps, delai=20)
        except GestionErreur as e:
            if not inconnu(e):
                raise
            await asyncio.to_thread(self._effacer, cle)
            return False
        return True

    def _effacer(self, cle: str) -> None:
        with self.s.etats.ensemble("", verrou=VERROU) as etats:
            if (trouve := etats.trouver(PREFIXE_ETAT + cle)) is not None:
                etats.pour(trouve[0]).ecrire(PREFIXE_ETAT + cle, None)

    async def _sans_echec(self, coro) -> None:
        try:
            await coro
        except Exception as e:  # noqa: BLE001 (l'échéance reprend ce qui reste)
            log.error("bien au client : suite en échec (%s)", type(e).__name__)

    # L'envoi

    async def envoyer(self, moi: str, corps: dict) -> dict | None:
        """POST /site/match, pour ce gestionnaire : {etat, motif}. `corps` : celui de lire_corps. Une clé connue rend son état,
        rien ne repart ; None, elle est celle d'un autre compte. Un refus n'est pas rangé : la même clé peut repartir une fois
        sa cause levée. Lève GestionErreur si la gestion ne répond pas : rien n'est rangé."""
        s, cle = self.s, corps["cle"]
        compte = s.personnes.compte(moi)
        if (connu := await asyncio.to_thread(s.etats.trouver, PREFIXE_ETAT + cle)) is not None:
            return rendu(connu[1]) if connu[1]["compte"] == compte else None
        try:
            vers = await self._destinataire(corps["numero"])
            if self._compte_du_jour(await asyncio.to_thread(s.etats.lire, moi, "envois")) >= ENVOIS_PAR_JOUR:
                raise Refus("plafond")
            commune, facons = await self._bien(compte, corps["slug"])
            if nomme_la_rue([corps["texte"], *corps["variables"]], facons):
                raise Refus("bien")
            if not await self._fenetre(vers) and self._modele(corps["langue"]) is None:
                raise Refus("modele")
            connu = await asyncio.to_thread(self._reserver, moi, compte, vers, corps)
        except Refus as r:
            return {"etat": "echec", "motif": r.motif}
        if connu is not None:  # un second appel au même instant
            return rendu(connu) if connu["compte"] == compte else None
        s.conversations._lancer(self._sans_echec(self._partir(moi, compte, vers, corps, commune)))
        return {"etat": "en_route", "motif": None}

    async def _destinataire(self, numero: str) -> str:
        """Le numéro du client, à qui l'on peut écrire : ni un gestionnaire (« equipe »), ni un partenaire, ni un numéro bloqué."""
        s = self.s
        vers = numero_du_client(numero)
        if not vers:
            raise Refus("numero")
        if s.personnes.compte(vers):
            raise Refus("equipe")
        if await asyncio.to_thread(s.partenaires.inscrit, vers):
            raise Refus("partenaire")
        if await asyncio.to_thread(s.bloques.bloque, vers):
            raise Refus("bloque")
        return vers

    def _compte_du_jour(self, envois: dict | None) -> int:
        """Les envois du jour de ce gestionnaire, ceux d'Alix compris (visiteurs.py)."""
        return (envois or {}).get("n", 0) if (envois or {}).get("jour") == self.visiteurs.aujourdhui() else 0

    async def _bien(self, compte: str, slug: str) -> tuple[str, list[str]]:
        """(la commune du bien, les façons de nommer sa rue) ; un bien que la gestion refuse, masqué ou sans commune ne part pas."""
        try:
            annonce = (await self.s.gestion.appel(compte, "GET", f"/annonces/{slug}", delai=20)).get("annonce") or {}
        except GestionErreur as e:
            if 400 <= e.statut < 500:
                raise Refus("bien") from e
            raise
        commune = court(annonce.get("localite"), 80)
        if not commune or annonce.get("masquee"):
            raise Refus("bien")
        return commune, [] if bien_public(self.s, slug) else rue_de(annonce.get("adresse"), commune)

    async def _fenetre(self, vers: str) -> bool:
        contacts = self.s.conversations.contacts
        return fenetre_ouverte(await asyncio.to_thread(contacts.dernier, vers) if contacts else None)

    def _modele(self, langue: str):
        """Le modèle Meta de cette langue, et lui seul : celui de l'autre langue ferait un message à moitié traduit."""
        return self.s.conversations.conf.modeles_meta.get("bien_en" if langue == "en" else "bien")

    def _reserver(self, moi: str, compte: str, vers: str, corps: dict) -> dict | None:
        """L'envoi rangé, « en_route », et compté au jour, d'un seul geste ; None, ou l'envoi qui a déjà cette clé."""
        with self.s.etats.ensemble(vers, verrou=VERROU) as etats:
            if (connu := etats.trouver(PREFIXE_ETAT + corps["cle"])) is not None:
                return connu[1]
            n = self._compte_du_jour(etats.pour(moi).lire("envois"))
            if n >= ENVOIS_PAR_JOUR:
                raise Refus("plafond")
            etats.pour(moi).ecrire("envois", {"jour": self.visiteurs.aujourdhui(), "n": n + 1})
            etats.ecrire(PREFIXE_ETAT + corps["cle"], {
                "compte": compte, "slug": corps["slug"], "langue": corps["langue"], "etat": "en_route", "motif": None,
                "reponse": None, "media": None, "fiche": None, "tente": False, "cree": time.time(), "a_dire": None})
            return None

    async def _partir(self, moi: str, compte: str, vers: str, corps: dict, commune: str) -> None:
        """La fiche, puis le message ; l'état au bout. Un arrêt en route laisse « en_route », que l'échéance dit incertain."""
        s, cle = self.s, corps["cle"]
        try:
            try:
                async with asyncio.timeout(DELAI_FICHE):
                    media = await self._deposer(compte, corps["slug"], corps["langue"], commune)
            except Exception as e:  # noqa: BLE001
                log.warning("bien au client : fiche non composée ou non déposée (%s)", type(e).__name__)
                raise Refus("fiche") from e
            if not await self._ranger(cle, media=media):
                return
            async with s.conversations.entre_les_tours(vers):
                # Relu ici : la fiche a pris une minute ou plus, le client a pu être effacé ou bloqué entre-temps.
                if await asyncio.to_thread(s.etats.trouver, PREFIXE_ETAT + cle) is None:
                    return
                if await asyncio.to_thread(s.bloques.bloque, vers):
                    raise Refus("bloque")
                try:
                    if not await self._connu(cle, compte):
                        return
                except GestionErreur as e:
                    raise Refus("fiche") from e  # rien n'est parti : le courtier peut le refaire
                if not await asyncio.to_thread(self._tenter, cle):
                    return
                genre = await self._ecrire(vers, corps)
        except Refus as r:
            if r.motif in ("fiche", "meta"):
                s.conversations.noter_journal("envoi_echec", detail=f"bien, {r.motif}")
            motif = r.motif

            def echouer(ligne: dict, etats) -> bool:
                if not avancer(ligne, "echec", motif):
                    return False
                self._rendre_au_jour(moi, etats)
                return True

            await self._noter(cle, echouer)
            return
        await self._noter(cle, lambda ligne, etats: avancer(ligne, "envoye" if genre else "incertain"))
        if genre:
            await self._retenir(cle, vers, genre, corps["texte"], corps["texte"])

    def _tenter(self, cle: str) -> bool:
        """Marque l'envoi juste avant l'appel à Meta : sans cette marque, un envoi coupé n'est pas parti (_couper). Faux s'il n'est
        plus en route : l'échéance l'a déjà dit en échec, le courtier a pu le refaire, rien ne doit plus partir."""
        with self.s.etats.ensemble("", verrou=VERROU) as etats:
            trouve = etats.trouver(PREFIXE_ETAT + cle)
            if trouve is None or trouve[1]["etat"] != "en_route":
                return False
            etats.pour(trouve[0]).ecrire(PREFIXE_ETAT + cle, {**trouve[1], "tente": True})
            return True

    def _couper(self, ligne: dict, etats) -> bool:
        """Un envoi resté en route : incertain si Meta a pu le prendre ; sinon rien n'est parti, il se dit en échec, se rend au jour,
        et le courtier peut le refaire."""
        if ligne.get("tente"):
            return avancer(ligne, "incertain")
        if not avancer(ligne, "echec", "fiche"):
            return False
        for moi, compte in self.s.personnes.gestionnaires.items():
            if compte == ligne["compte"]:
                self._rendre_au_jour(moi, etats)
        return True

    def _rendre_au_jour(self, moi: str, etats) -> None:
        """Rien n'est parti : l'envoi ne compte plus au jour."""
        envois = etats.pour(moi).lire("envois")
        if (n := self._compte_du_jour(envois)) > 0:
            etats.pour(moi).ecrire("envois", {**envois, "n": n - 1})

    async def _deposer(self, compte: str, slug: str, langue: str, commune: str) -> dict:
        """La fiche anonyme du bien, composée et déposée chez Meta."""
        pdf, nom, lue = await fiche_du_site(self.s, compte, slug, "anonyme", langue, False, commune=commune)
        ident = await self.s.exp.televerser(fiches.envoyable(pdf), "application/pdf", nom)
        return {"id": ident, "nom": nom, "legende": court(lue.get("titre"), 1024), "quand": time.time()}

    async def _ecrire(self, vers: str, corps: dict) -> str | None:
        """Le message et ses deux boutons ; rend son genre au fil, ou None si l'on ne sait pas s'il est parti. Refus sinon."""
        cle, langue = corps["cle"], corps["langue"]
        charges, repere = [f"{PREFIXE}oui:{cle}", f"{PREFIXE}non:{cle}"], PREFIXE + cle
        libre = await self._fenetre(vers)
        modele = None if libre else self._modele(langue)
        if not libre and modele is None:
            raise Refus("modele")
        try:
            if libre:
                boutons = [{"id": c, "titre": t} for c, t in zip(charges, BOUTONS[langue], strict=True)]
                await self.s.exp.boutons(vers, corps["texte"], boutons, repere=repere)
            else:
                await self.s.exp.modele(vers, modele.nom, modele.langue, corps["variables"], charges=charges, repere=repere)
        except Exception as e:  # noqa: BLE001 (le texte de l'erreur peut porter le numéro : sa classe seule)
            log.warning("bien au client : message non pris (%s)", type(e).__name__)
            if depart_incertain(e):
                return None
            raise Refus("meta") from None
        return "bien" if libre else "modele"

    async def _retenir(self, cle: str, vers: str, genre: str, au_fil: str, note: str) -> None:
        """Ce qui vient de partir, au fil du client et dans le Contexte de son agent ; rien s'il a été effacé entre-temps."""
        if await asyncio.to_thread(self.s.etats.trouver, PREFIXE_ETAT + cle) is None:
            return
        self.s.conversations._noter_fil(vers, "envoye", genre, self.s.conversations.remplaceur.texte(au_fil))
        await self.visiteurs.noter_message(vers, note, remis=True)

    # Ce que Meta en dit, et ce que le client touche

    async def accuse(self, cle: str, etat: str, code: str = "") -> None:
        """Un accusé de Meta (lire_accuses) : « remis », ou « refuse », dont le motif est « numero » si le code dit que ce numéro ne
        peut pas recevoir le message, sinon « meta » ; le code est au journal (envoi_refuse, noyau/app.py). L'état est rangé avant de rendre la main :
        une base en panne fait rejouer le webhook par la porte."""
        motif = None if etat != "refuse" else "numero" if code in CODES_NUMERO else "meta"
        await self._noter(cle, lambda ligne, _: avancer(ligne, etat, motif))

    async def choisir(self, personne: str, role: str, charge: str) -> str | None:
        """Un des deux boutons touché, traité sans le modèle (Conversations._choisi, qui tient le tour du client) : jamais une
        réponse écrite. Seulement pour le numéro à qui l'envoi est parti. Le client a répondu : le message est donc remis."""
        m = CHARGE.fullmatch(charge)
        trouve = await asyncio.to_thread(self.s.etats.trouver, PREFIXE_ETAT + m[2]) if m else None
        if trouve is None or trouve[0] != personne or not self.ouvert(trouve[1]["compte"]):
            return None
        cle, prise = m[2], time.time()

        def repondu(ligne: dict, reponse: str) -> bool:
            change = ligne["reponse"] != reponse
            ligne["reponse"] = reponse
            return change

        if m[1] == "non":
            await self._noter(cle, lambda ligne, _: avancer(ligne, "remis") | repondu(ligne, "non"))
            return None
        a_envoyer = []

        def prendre(ligne: dict, _) -> bool:
            fiche = ligne["fiche"]
            if fiche and fiche["partie"]:
                return avancer(ligne, "remis") | repondu(ligne, "fiche")
            if fiche and prise - fiche["prise"] < EN_COURS_MAX:
                return avancer(ligne, "remis")  # déjà en train de partir
            ligne["fiche"] = {"prise": prise, "partie": False}
            a_envoyer.append(ligne)
            avancer(ligne, "remis")
            return True

        await self._noter(cle, prendre)
        if not a_envoyer:
            return None
        try:
            legende = await self._envoyer_fiche(cle, personne, a_envoyer[0])
        except Exception as e:  # noqa: BLE001
            log.warning("bien au client : fiche demandée non partie (%s)", type(e).__name__)
            await self._ranger(cle, fiche=None)  # la marque rendue : un second toucher réessaie
            raise RuntimeError("fiche demandée non partie") from None  # le client reçoit l'excuse du noyau (_choisi)
        if legende is None:
            return None

        def partie(ligne: dict, _) -> bool:
            ligne["fiche"] = {"prise": prise, "partie": True}
            repondu(ligne, "fiche")
            return True

        await self._noter(cle, partie)
        await self._retenir(cle, personne, "document", legende, f"(La fiche PDF du bien lui a été envoyée : {legende}.)")
        return None

    async def _envoyer_fiche(self, cle: str, vers: str, ligne: dict) -> str | None:
        """Le fichier déjà déposé chez Meta ; expiré ou refusé, la fiche se recompose. Rend sa légende ; None si le client a été
        effacé dans la gestion. Un bien retiré ou masqué depuis l'envoi ne part plus : Refus."""
        if not await self._connu(cle, ligne["compte"]):
            return None
        commune, _ = await self._bien(ligne["compte"], ligne["slug"])

        async def partir(media: dict) -> str:
            await self.s.exp.document(vers, media["nom"], media_id=media["id"], legende=media["legende"])
            return media["legende"] or media["nom"]

        media = ligne["media"]
        if media and time.time() - media["quand"] < MEDIA_GARDE:
            try:
                return await partir(media)
            except Exception as e:  # noqa: BLE001
                if depart_incertain(e):
                    raise
                log.warning("bien au client : fichier déposé refusé, fiche recomposée (%s)", type(e).__name__)
        async with asyncio.timeout(DELAI_FICHE):
            media = await self._deposer(ligne["compte"], ligne["slug"], ligne["langue"], commune)
        if not await self._ranger(cle, media=media):
            raise LookupError("envoi effacé")
        return await partir(media)

    # Ce que la gestion doit savoir

    async def _dire(self, cle: str, maintenant: float | None = None) -> bool:
        """L'état de l'envoi poussé à la gestion, le dernier, jusqu'à ce qu'elle l'ait ; faux si elle ne l'a pas pris (l'échéance
        reprend). Un jour d'essais : abandonné. Un envoi qu'elle ne connaît plus s'efface ici aussi (inconnu)."""
        verrou = self._verrous.setdefault(cle, asyncio.Lock())
        async with verrou:
            while True:
                trouve = await asyncio.to_thread(self.s.etats.trouver, PREFIXE_ETAT + cle)
                ligne = trouve[1] if trouve else {}
                a_dire = ligne.get("a_dire")
                if not a_dire or not self.ouvert(ligne["compte"]):
                    return True
                t = time.time() if maintenant is None else maintenant
                pris = t - a_dire["depuis"] >= JOUR
                if not pris:
                    corps = {"cle": cle, **montre(ligne)}
                    try:
                        await self.s.gestion.appel(ligne["compte"], "POST", ETAT_GESTION, corps=corps, delai=30)
                        pris = True
                    except GestionErreur as e:
                        log.warning("bien au client : état non pris par la gestion (%d)", e.statut)
                        if inconnu(e):
                            await asyncio.to_thread(self._effacer, cle)
                            return True
                if await asyncio.to_thread(self._dit, cle, a_dire, None if pris else {**a_dire, "apres": t + REESSAI}) and not pris:
                    return False

    def _dit(self, cle: str, avant: dict, apres: dict | None) -> bool:
        """Ce qui restait à dire (`avant`) réglé ; faux si un état plus récent est arrivé pendant l'appel, ou si l'envoi n'est plus là."""
        with self.s.etats.ensemble("", verrou=VERROU) as etats:
            trouve = etats.trouver(PREFIXE_ETAT + cle)
            if trouve is None or trouve[1]["a_dire"] != avant:
                return False
            etats.pour(trouve[0]).ecrire(PREFIXE_ETAT + cle, {**trouve[1], "a_dire": apres})
            return True

    async def echeance(self, maintenant: float) -> float | None:
        """Les envois coupés en route (un conteneur arrêté) dits incertains ou en échec (_couper), les états que la gestion n'a pas pris ; l'heure de la
        suite. Réglage éteint : seulement les envois de plus de 35 jours effacés, une fois par heure, car ils portent le numéro
        d'un client."""
        if maintenant >= self._purge_le:
            await asyncio.to_thread(self.s.etats.purger, PREFIXE_ETAT, maintenant - GARDE)
            self._purge_le = maintenant + 3600
        if not getattr(getattr(self.s.gestion, "reglage", None), "envoi_match", False):
            return None
        for cle, ligne in await self._lignes():
            if ligne["etat"] == "en_route" and maintenant - ligne["cree"] >= EN_COURS_MAX:
                await asyncio.to_thread(self._changer, cle, self._couper)
        for cle, ligne in await self._lignes():
            if ligne["a_dire"] and ligne["a_dire"]["apres"] <= maintenant and not await self._dire(cle, maintenant):
                break  # la gestion est en panne : les autres attendent le passage suivant
        suivantes = []
        for _, ligne in await self._lignes():
            if ligne["etat"] == "en_route":
                suivantes.append(ligne["cree"] + EN_COURS_MAX)
            if ligne["a_dire"]:
                suivantes.append(max(ligne["a_dire"]["apres"], maintenant + 60))
        return min(suivantes, default=None)

    async def _lignes(self) -> list[tuple[str, dict]]:
        return [(cle.removeprefix(PREFIXE_ETAT), ligne) for _, cle, ligne in await asyncio.to_thread(self.s.etats.par_prefixe, PREFIXE_ETAT)
                if self.ouvert(ligne["compte"])]
