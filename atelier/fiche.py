"""La fiche de chaque entreprise (06.12.2026) : ses numéros légaux, son responsable, son adresse, sa devise (07.12.2026,
atelier/devises.py ; la colonne s'ajoute seule à une table d'avant, vide), et son logo.

Hors de la configuration de l'agent, comme le pays (atelier/pays.py) : la changer ne crée aucune version et ne touche aucun
conteneur ; l'agent ne la lit pas. MEGGA seul l'écrit ; MEGGA et le client lui-même la lisent (GET /clients/{id}).

Deux tables à elle, plutôt qu'une clé de megga_reglages : une valeur y tient 20 000 caractères pour tous les clients à la
fois, une fiche en prend déjà plusieurs centaines. megga_entreprises_fiches garde une ligne par client, chaque champ borné ;
megga_entreprises_logos garde l'image à part, pour que la lecture d'un client ne charge jamais ses octets. Les deux partent
dans les exports de l'atelier et en reviennent comme ses autres tables (atelier/tables.py, stockage.TABLES_D_AILLEURS).

Deux écritures au même instant ne s'écrasent pas : chacune relit la ligne et ne l'écrit que si sa révision n'a pas changé
entre-temps, cinq essais au plus, puis 409 (la garde de pays.regler).

Le logo : PNG, JPEG ou WebP, reconnu à ses premiers octets (jamais au seul type annoncé), LOGO_MAX_OCTETS au plus. Le SVG
est refusé : c'est un document XML qui peut porter du script, des appels vers l'extérieur et des entités ; l'assainir demande
un analyseur complet, et une seule omission rend une image capable d'exécuter du code dans la console. Une image matricielle
servie avec son vrai type, nosniff et une politique qui n'autorise rien n'exécute rien.
"""

from __future__ import annotations

import base64
import binascii
import math
import secrets
import time
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from sqlalchemy import Column, Float, Integer, LargeBinary, String, delete, insert, select, update
from sqlalchemy.exc import IntegrityError

from noyau.stockage import _table, ecriture

from .regles import Refus, erreurs

# Un texte d'une ligne : aucun caractère de contrôle (ni retour à la ligne, ni tabulation).
_LIGNE = r"^[^\x00-\x1f\x7f]+$"
# Les numéros légaux (IDE, SIREN, BCE, RCS, TVA…) : lettres, chiffres, espaces, points, tirets et barres obliques.
_NUMERO = r"^[A-Za-z0-9][A-Za-z0-9 ./-]*$"


class Fiche(BaseModel):
    """Les champs de la fiche, tous facultatifs ; un texte vide vaut null (le champ est vidé)."""

    model_config = ConfigDict(extra="forbid")

    numero_entreprise: str | None = Field(None, max_length=40, pattern=_NUMERO)
    tva: str | None = Field(None, max_length=40, pattern=_NUMERO)
    responsable_nom: str | None = Field(None, max_length=120, pattern=_LIGNE)
    # Plausible, sans plus : une partie locale, une arobase, un domaine à au moins un point. Rien n'y est envoyé ici.
    responsable_email: str | None = Field(None, max_length=254, pattern=r"^[^@\s\x00-\x1f\x7f]{1,64}@[^@\s\x00-\x1f\x7f.]+(\.[^@\s\x00-\x1f\x7f.]+)+$")
    responsable_telephone: str | None = Field(None, max_length=32, pattern=r"^\+?[0-9][0-9 ().-]{3,30}$")
    # http ou https seulement, un hôte sans identifiants (ni « @ », ni espace) : jamais javascript:, data: ni file:.
    site: str | None = Field(None, max_length=300, pattern=r"^(?i:https?)://[A-Za-z0-9.-]+(:[0-9]{1,5})?([/?#][^\s\x00-\x1f\x7f]*)?$")
    adresse: str | None = Field(None, max_length=200, pattern=_LIGNE)
    code_postal: str | None = Field(None, max_length=12, pattern=r"^[A-Za-z0-9][A-Za-z0-9 -]*$")
    ville: str | None = Field(None, max_length=100, pattern=_LIGNE)
    # La devise de ses factures, recharges et avoirs (atelier/devises.py) ; vide : celle que son pays propose.
    devise: str | None = Field(None, max_length=3, pattern=r"^(CHF|EUR|USD)$")

    @field_validator("*", mode="before")
    @classmethod
    def _propre(cls, v: Any) -> Any:
        if isinstance(v, str):
            v = v.strip()
            return v or None
        return v


CHAMPS: tuple[str, ...] = tuple(Fiche.model_fields)
LONGUEURS = {nom: next(m.max_length for m in f.metadata if hasattr(m, "max_length")) for nom, f in Fiche.model_fields.items()}

LOGO_MAX_OCTETS = 512 * 1024
# La longueur en base64 de LOGO_MAX_OCTETS octets : au-delà, refusé sans même décoder.
_LOGO_MAX_BASE64 = math.ceil(LOGO_MAX_OCTETS / 3) * 4


def _png(o: bytes) -> bool:  # la signature, puis le premier bloc, toujours IHDR
    return o[:8] == b"\x89PNG\r\n\x1a\n" and o[12:16] == b"IHDR"


def _jpeg(o: bytes) -> bool:  # SOI puis un marqueur
    return o[:3] == b"\xff\xd8\xff"


def _webp(o: bytes) -> bool:  # RIFF, WEBP, puis un bloc VP8, VP8L ou VP8X
    return o[:4] == b"RIFF" and o[8:12] == b"WEBP" and o[12:15] == b"VP8"


SIGNATURES = {"image/png": _png, "image/jpeg": _jpeg, "image/webp": _webp}


def valider(corps: Any) -> dict[str, str | None]:
    """Les champs donnés, nettoyés (un texte vide devient null) ; un refus 422 champ par champ sinon."""
    if not isinstance(corps, dict):
        raise Refus(400, "fiche : un objet")
    try:
        f = Fiche.model_validate(corps)
    except ValidationError as e:
        raise Refus(422, "fiche invalide", erreurs(e)) from e
    return {k: getattr(f, k) for k in CHAMPS if k in f.model_fields_set}


def verifier_logo(type_annonce: Any, donnees: Any) -> bytes:
    """Les octets du logo, décodés du base64 strict et reconnus à leurs premiers octets ; 413 trop lourd, 422 sinon."""
    if not isinstance(donnees, str) or not donnees:
        raise Refus(422, "logo invalide", [{"champ": "donnees", "message": "Une image PNG, JPEG ou WebP, en base64."}])
    if len(donnees) > _LOGO_MAX_BASE64:
        raise Refus(413, f"logo : {LOGO_MAX_OCTETS // 1024} Ko au plus")
    try:
        octets = base64.b64decode(donnees, validate=True)
    except (binascii.Error, ValueError) as e:
        raise Refus(422, "logo invalide", [{"champ": "donnees", "message": "Une image PNG, JPEG ou WebP, en base64."}]) from e
    if len(octets) > LOGO_MAX_OCTETS:
        raise Refus(413, f"logo : {LOGO_MAX_OCTETS // 1024} Ko au plus")
    if type_annonce not in SIGNATURES:
        raise Refus(422, "logo invalide", [{"champ": "type", "message": "image/png, image/jpeg ou image/webp."}])
    if not SIGNATURES[type_annonce](octets):
        raise Refus(422, "logo invalide", [{"champ": "donnees", "message": "Ces octets ne sont pas ceux d'une image de ce type."}])
    return octets


class Fiches:
    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_entreprises_fiches",
            Column("client", String(63), primary_key=True),
            *[Column(nom, String(LONGUEURS[nom]), nullable=True) for nom in CHAMPS],
            # Le compteur de la garde des écritures concurrentes : +1 à chaque écriture.
            Column("revision", Integer, nullable=False),
            Column("modifiee_le", Float, nullable=False),
        )
        self._el, self._l = _table(
            url,
            "megga_entreprises_logos",
            Column("client", String(63), primary_key=True),
            Column("type", String(20), nullable=False),
            Column("donnees", LargeBinary, nullable=False),
            Column("octets", Integer, nullable=False),
            # Change avec l'image : l'adresse de la console la porte (?v=), le navigateur la garde en cache sans risque.
            Column("version", String(12), nullable=False),
            Column("modifie_le", Float, nullable=False),
        )

    # La fiche

    def lire(self, client: str) -> dict[str, str | None]:
        """Tous les champs, null pour ceux qui ne sont pas remplis (une fiche jamais écrite : tous null)."""
        with self._e.connect() as c:
            l = c.execute(select(self._t).where(self._t.c.client == client)).mappings().first()
        return {k: (l[k] if l else None) for k in CHAMPS}

    def devises(self) -> dict[str, str]:
        """La devise réglée de chaque client qui en a une (les autres : celle de leur pays, atelier/devises.py)."""
        t = self._t
        with self._e.connect() as c:
            return {l.client: l.devise for l in c.execute(select(t.c.client, t.c.devise).where(t.c.devise.is_not(None)))}

    def changer(self, client: str, changements: dict[str, str | None], maintenant: float | None = None) -> dict[str, str | None]:
        """Écrit les champs donnés (déjà validés), laisse les autres ; rend la fiche entière."""
        t = self._t
        for _ in range(5):
            with self._e.connect() as c:
                avant = c.execute(select(t).where(t.c.client == client)).mappings().first()
            quand = time.time() if maintenant is None else maintenant
            try:
                with ecriture(self._e) as c:
                    if avant is None:
                        c.execute(insert(t).values(client=client, **{k: changements.get(k) for k in CHAMPS}, revision=1, modifiee_le=quand))
                        fait = True
                    else:
                        fait = c.execute(update(t).where(t.c.client == client, t.c.revision == avant["revision"])
                                         .values(**changements, revision=avant["revision"] + 1, modifiee_le=quand)).rowcount > 0
            except IntegrityError:  # créée au même instant par une autre écriture
                fait = False
            if fait:
                return self.lire(client)
        raise Refus(409, "fiche : changée au même instant, réessayez")

    # Le logo

    def logo(self, client: str) -> dict | None:
        """Ce qu'on sait du logo sans ses octets : {type, octets, version}, ou None."""
        l = self._l
        with self._el.connect() as c:
            r = c.execute(select(l.c.type, l.c.octets, l.c.version).where(l.c.client == client)).mappings().first()
        return dict(r) if r else None

    def image(self, client: str) -> tuple[str, bytes] | None:
        l = self._l
        with self._el.connect() as c:
            r = c.execute(select(l.c.type, l.c.donnees).where(l.c.client == client)).first()
        if r is None or r[0] not in SIGNATURES:
            return None
        return r[0], bytes(r[1])

    def poser_logo(self, client: str, type_image: str, octets: bytes, maintenant: float | None = None) -> dict:
        """Pose ou remplace le logo (déjà vérifié par verifier_logo) ; rend {type, octets, version}."""
        l, version = self._l, secrets.token_hex(6)
        valeurs = {"type": type_image, "donnees": octets, "octets": len(octets), "version": version,
                   "modifie_le": time.time() if maintenant is None else maintenant}
        with ecriture(self._el) as c:
            c.execute(delete(l).where(l.c.client == client))
            c.execute(insert(l).values(client=client, **valeurs))
        return {"type": type_image, "octets": len(octets), "version": version}

    def retirer_logo(self, client: str) -> bool:
        l = self._l
        with ecriture(self._el) as c:
            return (c.execute(delete(l).where(l.c.client == client)).rowcount or 0) > 0
