"""Les relations d'une agence (lots 7.4 et 7.5) : ce que le noyau branche pour les groupes d'outils partenaires,
visiteurs, vitrine, accueil, marche et notes (noyau/app.py, noyau/agent.py). Les outils, les consignes et le Contexte de chaque tour, par
groupe ; les choix touchés traités sans le modèle ; ce qui se fait à l'heure dite."""

from __future__ import annotations

from .acces import Acces
from .annonces import CONSIGNES as CONSIGNES_ANNONCES
from .annonces import Services, contexte_annonces, purger_transcriptions
from .marche import CONSIGNES as CONSIGNES_MARCHE
from .notes_consignes import CONSIGNES as CONSIGNES_NOTES
from .marche import Marche
from .bien_au_client import PREFIXE as PREFIXE_BIEN
from .bien_au_client import BienAuClient
from .bonjour import Bonjour
from .rappels_notes import RappelsNotes
from .relances import CONSIGNES as CONSIGNES_RELANCES
from .recherches import SuiviRecherches
from .reseau import CONSIGNES_PARTENAIRES, CONSIGNES_VITRINE, PREFIXE_CHOIX, Reseau
from .travail import CONSIGNES as CONSIGNES_TRAVAIL
from .travail import REGLE_AFFICHAGE, Travail, capacites
from .visiteurs import CONSIGNES_ACCUEIL, CONSIGNES_VISITEURS, Visiteurs

GROUPES = ("partenaires", "visiteurs", "vitrine", "accueil", "marche", "travail")
CONSIGNES = {"annonces": CONSIGNES_ANNONCES, "partenaires": CONSIGNES_PARTENAIRES, "visiteurs": CONSIGNES_VISITEURS,
             "vitrine": CONSIGNES_VITRINE, "accueil": CONSIGNES_ACCUEIL, "marche": CONSIGNES_MARCHE, "travail": CONSIGNES_TRAVAIL,
             "notes": CONSIGNES_NOTES}


def consignes_des_groupes(groupes, conf=None, role=None) -> list[str]:
    """La façon de se servir des outils de ces groupes, dans l'ordre des groupes ; la règle d'affichage pour tout rôle du
    pack ; les capacités réelles de l'agent pour un rôle qui a les outils de travail."""
    sortie = [REGLE_AFFICHAGE] if any(g in CONSIGNES for g in groupes) else []
    sortie += [CONSIGNES[g] for g in groupes if g in CONSIGNES]
    if "notes" in groupes and conf is not None and conf.gestion is not None and conf.gestion.envois:
        sortie.append(CONSIGNES_RELANCES)
    if "travail" in groupes and conf is not None and role is not None:
        sortie.append(capacites(conf, role))
    return sortie


class Relations:
    def __init__(self, s: Services):
        self.reseau = Reseau(s)
        self.visiteurs = Visiteurs(s, self.reseau)
        # Les avis du site sur ses accès nominatifs (une entrée, la fin d'un accès, des mots de passe refusés), au courtier.
        self.acces = Acces(s, self.reseau)
        # Le marché, si la configuration en a les régions (Config.marche).
        self.marche = Marche(s) if s.reglage_marche is not None else None
        self.travail = Travail(s) if s.regles is not None else None
        # Un bien envoyé au client depuis l'écran Match de la gestion (/site/match, Config.gestion.envoi_match) : l'envoi, ses
        # accusés, et ses deux boutons, traités sans le modèle.
        self.bien_au_client = BienAuClient(s, self.reseau, self.visiteurs)
        self.choix = {PREFIXE_CHOIX: self.reseau.choisir, PREFIXE_BIEN: self.bien_au_client.choisir}
        # Les recherches des clients de la gestion, rapprochées le matin et le soir (demande d'un courtier, 16.11.2026).
        # Les recherches nouvelles, annoncées au signal de la gestion (/site/recherche, Config.gestion.recherches_nouvelles).
        self.recherches = SuiviRecherches(s, self.marche)
        s.recherches = self.recherches
        # Le mot du matin, si l'agence l'a (Config.bonjour) ; il passe avant les recherches de 8 h.
        self.bonjour = Bonjour(s)
        # Les rappels des notes du courtier, jusqu'à WhatsApp (étape 4 de l'espace Notes) : la route /site/notes du noyau les
        # signale, les outils de notes les relisent après un rappel posé.
        self.rappels_notes = RappelsNotes(s)
        s.rappels_notes = self.rappels_notes
        # Les transcriptions des PDF reçus de plus de 30 jours, effacées même pour qui ne revient pas (relecture du 10.12.2026).
        self.echeances = [self.visiteurs.suivre_questions, *([self.marche.echeance] if self.marche else []), self.bonjour.echeance,
                          self.recherches.echeance, self.acces.echeance, self.rappels_notes.echeance, self.visiteurs.inscrire_les_partis,
                          self.purger_transcriptions, self.bien_au_client.echeance]
        # Un message gardé hors des 24 heures qui part enfin chez le client : son bien s'inscrit dans la recherche.
        self.differe_parti = self.visiteurs.differe_parti

    async def purger_transcriptions(self, maintenant: float) -> float:
        """Chaque jour au moins (Conversations.echeances) : les transcriptions des PDF de plus de 30 jours, effacées."""
        await purger_transcriptions(self.reseau.s, maintenant)
        return maintenant + 86_400

    async def seconde_passe(self, role: str, personne: str, reponse: str, depuis: float) -> str | None:
        """La consigne d'une seconde passe du même tour, ou None : un visiteur à qui la réponse annonce une transmission au
        courtier que rien n'a faite depuis `depuis` (le début du tour). À lancer par le noyau (noyau/tour.py), qui seul
        tient le tour ; sans lui, le tour suivant le sait par le Contexte du visiteur."""
        if role != "visiteur":
            return None
        return await self.visiteurs.promesse_non_tenue(personne, reponse, depuis)

    def outils(self, groupes, reglage=None) -> list:
        """`reglage` : la gestion telle qu'elle vaut pour qui reçoit ces outils (Gestion.pour) ; sans lui, celle du client."""
        par_groupe = {"partenaires": self.reseau.outils_gestionnaire,
                      "visiteurs": lambda: self.visiteurs.outils_gestionnaire(reglage),
                      "vitrine": self.reseau.outils_partenaire, "accueil": self.visiteurs.outils_visiteur}
        if "marche" in groupes:
            if self.marche is None:
                raise RuntimeError("outils du marché sans les régions de ses portails (Config.marche)")
            par_groupe["marche"] = self.marche.outils
        if "travail" in groupes:
            if self.travail is None:
                raise RuntimeError("outils de travail sans leur table")
            par_groupe["travail"] = lambda: [*self.travail.outils(), *(self.bonjour.outils() if self.bonjour.s.bonjour else [])]
        return [o for g in groupes if g in par_groupe for o in par_groupe[g]()]

    def contexte(self, groupes):
        """Le Contexte d'un tour pour une personne de ce rôle (async f(personne) -> texte), ou None."""
        s = self.reseau.s
        async def contexte_visiteurs(personne: str) -> str:
            return "\n".join(t for t in [await self.visiteurs.contexte_gestionnaire(personne), await self.recherches.contexte(personne)] if t)

        par_groupe = {"partenaires": self.reseau.contexte_gestionnaire, "visiteurs": contexte_visiteurs,
                      "vitrine": self.reseau.contexte_partenaire, "accueil": self.visiteurs.contexte_visiteur,
                      "annonces": lambda personne: contexte_annonces(s, personne), "notes": self.rappels_notes.contexte}
        if self.marche is not None:
            par_groupe["marche"] = self.marche.contexte
        if self.travail is not None:
            par_groupe["travail"] = self.travail.contexte
        fonctions = [par_groupe[g] for g in groupes if g in par_groupe]
        if not fonctions:
            return None

        async def contexte(personne: str) -> str:
            return "\n".join(t for t in [await f(personne) for f in fonctions] if t)

        return contexte
