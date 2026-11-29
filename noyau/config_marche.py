"""Le marché d'un client (lot 7.5) : ses régions et les portails de chacune. Rangé à part de noyau/config.py, qui le
reprend tel quel."""

from __future__ import annotations

import re

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


DOMAINE = re.compile(r"[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}")


class Region(Strict):
    """Les portails d'une région : les grands (la recherche simple), puis les autres (la recherche avancée)."""

    nom: str = Field(min_length=1, max_length=60)
    simple: tuple[str, ...] = Field(min_length=1, max_length=6)
    autres: tuple[str, ...] = Field(default=(), max_length=10)

    @field_validator("simple", "autres")
    @classmethod
    def domaines(cls, v: tuple[str, ...]) -> tuple[str, ...]:
        if any(not DOMAINE.fullmatch(d) for d in v):
            raise ValueError("des domaines de portails (homegate.ch)")
        return v


class Marche(Strict):
    """Le marché du client (lot 7.5) : ses régions et leurs portails, celle par défaut."""

    regions: dict[str, Region] = Field(min_length=1)
    defaut: str

    @model_validator(mode="after")
    def defaut_connu(self):
        if any(not re.fullmatch(r"[a-z0-9-]{1,30}", k) for k in self.regions):
            raise ValueError("regions : {identifiant: région}")
        if self.defaut not in self.regions:
            raise ValueError("defaut : une des régions")
        return self
