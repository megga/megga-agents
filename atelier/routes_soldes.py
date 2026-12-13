"""La route des soldes des fournisseurs (atelier/soldes.py), montée par atelier/app.py. MEGGA seulement.

  GET   /fournisseurs/soldes   {fournisseurs: [{id, unite, restant, reference, remise_a_zero, releve_le}, …]} : Telnyx puis
                               ElevenLabs, toujours les deux ; « restant » à null quand un solde est indisponible
"""

from __future__ import annotations

from fastapi import APIRouter, Depends

from .soldes import Soldes


def monter(r: APIRouter, *, identite, megga, bd, reglages, cle_telnyx: str | None, cle_elevenlabs: str | None,
           transport_telnyx=None, transport_elevenlabs=None) -> None:
    soldes = Soldes(reglages, bd, cle_telnyx, cle_elevenlabs, transport_telnyx, transport_elevenlabs)

    @r.get("/fournisseurs/soldes")
    async def lire(qui=Depends(identite)):
        megga(qui)
        return {"fournisseurs": await soldes.tous()}
