"""Le lien avec la porte Cloudflare : l'annuaire D1 et le conteneur de chaque client.

Mettre en service une configuration, c'est l'inscrire dans l'annuaire et redémarrer
le conteneur du client, qui la relira à son réveil. La porte s'en charge, par sa
route d'administration (jeton ADMIN_TOKEN).
"""

from __future__ import annotations

import httpx

from noyau.config import Config

# Les clés d'un client vivent dans son conteneur, qui se réveille en 20 à 60 s (porte/src/index.js) : l'atelier attend plus que
# ce réveil, et la console plus que l'atelier (ATTENTE_CLES_MS, console/src/lib/admin/atelier.ts).
ATTENTE_CLES = 90


class PorteErreur(Exception):
    def __init__(self, statut: int, texte: str, sans_effet: bool = False):
        super().__init__(f"porte {statut} : {texte}")
        self.statut = statut
        self.texte = texte
        # Statut 0 sans connexion établie : la demande n'est jamais partie, la porte n'a rien fait. Sinon, une réponse
        # perdue peut suivre une demande faite (phase 5 : un e-mail du parrainage compté comme parti).
        self.sans_effet = sans_effet


class Porte:
    def __init__(self, url: str, jeton: str, transport: httpx.AsyncBaseTransport | None = None):
        if not url.startswith("https://") and transport is None:
            raise ValueError("PORTE_URL : une adresse https")
        self._url = url.rstrip("/")
        self._jeton = jeton
        self._transport = transport

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            base_url=self._url, transport=self._transport, timeout=30,
            headers={"authorization": f"Bearer {self._jeton}"},
        )

    async def _appel(self, methode: str, chemin: str, **options) -> dict:
        """Un appel à la porte ; toute panne (refus, délai, réseau) devient une PorteErreur.

        Statut 0 : la porte n'a pas répondu, on ne sait pas si elle a agi ; sauf `sans_effet` (aucune connexion établie).
        """
        try:
            async with self._client() as c:
                r = await c.request(methode, chemin, **options)
        except httpx.HTTPError as e:
            raise PorteErreur(0, f"sans réponse ({type(e).__name__})",
                              sans_effet=isinstance(e, (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout))) from e
        if r.status_code != 200:
            raise PorteErreur(r.status_code, r.text[:200])
        try:
            return r.json()
        except ValueError as e:
            raise PorteErreur(r.status_code, "réponse illisible") from e

    async def activer(self, conf: Config, version: int) -> dict:
        """Inscrit la configuration dans l'annuaire et fait redémarrer le conteneur du client."""
        return await self._appel("PUT", f"/admin/clients/{conf.id}/config",
                                 json={"version": version, "config": conf.model_dump(mode="json")})

    async def suivi(self, ident: str, chemin: str = "", **params) -> dict:
        """Le suivi d'un client, lu dans son conteneur (qui se réveille s'il dormait)."""
        return await self._appel("GET", f"/admin/clients/{ident}/suivi{chemin}",
                                 params={k: v for k, v in params.items() if v is not None} or None)

    async def releves(self, jours: int) -> dict:
        """Le relevé chiffré de tous les clients, lu dans l'annuaire de la porte page après page (50 clients chacune) :
        aucun conteneur n'est réveillé."""
        tous: list[dict] = []
        apres = ""
        while True:
            d = await self._appel("GET", "/admin/releves", params={"jours": jours, **({"apres": apres} if apres else {})})
            tous += d.get("clients") or []
            apres = d.get("suivant") or ""
            if not apres:
                return {**d, "clients": tous, "suivant": None}

    async def journal(self, params: dict[str, str]) -> dict:
        """Le journal central du moteur (porte/src/journal.js) : les gestes sur la base des cellules et les envois refusés,
        lus dans l'annuaire seul ({lignes, total, tranches}) ; aucun conteneur n'est réveillé."""
        return await self._appel("GET", "/admin/journal", params=params)

    async def etats(self, ident: str | None = None) -> dict[str, dict]:
        """L'état des clients dans l'annuaire (actif, version, conteneur) ; d'un seul si `ident`."""
        params = {"id": ident} if ident else None
        d = await self._appel("GET", "/admin/clients", params=params)
        return {e["id"]: e for e in d.get("clients", [])}

    async def enveloppe(self, ident: str, vide: bool) -> dict:
        """Les conversations du mois sont épuisées (l'agent ne répond plus aux visiteurs), ou ne le sont plus
        (atelier/depassement.py). Un conteneur endormi ne se réveille pas : il le lira en démarrant."""
        return await self._appel("POST", f"/admin/clients/{ident}/enveloppe", json={"vide": vide})

    async def cles(self, ident: str, methode: str = "GET", chemin: str = "", corps: dict | None = None) -> dict:
        """Les clés des logiciels d'un client, gardées dans sa base : lister, ajouter (une empreinte), retirer.
        Son conteneur se réveille s'il dormait : ces appels attendent plus que les autres."""
        return await self._appel(methode, f"/admin/clients/{ident}/cles{chemin}", json=corps, timeout=ATTENTE_CLES)

    async def courriel(self, a: str, sujet: str, texte: str) -> dict:
        """Un courriel en texte seul, envoyé par la porte (Cloudflare Email Service) : l'essai d'une destination."""
        return await self._appel("POST", "/admin/courriel", json={"a": a, "sujet": sujet, "texte": texte})

    async def courriel_gabarit(self, a: str, donnees: dict, theme: str = "clair") -> dict:
        """Un e-mail rendu par la porte avec le gabarit commun (clone/commun/courriels.ts) : l'atelier n'envoie que ses
        valeurs (`donnees`, un e-mail de parrainage `e-*` ou l'alerte d'une règle `i-regle`), jamais de texte ni de HTML."""
        return await self._appel("POST", "/admin/courriel", json={"a": a, "donnees": donnees, "theme": theme})
