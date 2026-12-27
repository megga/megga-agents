# Coming soon de megga.ai

Page d'attente de megga.ai, concept 2 choisi par Julien le 27.12.2026. Fichiers statiques servis par le Worker `megga-ai-coming-soon`, en noindex (`_headers`, `robots.txt`, balise meta). Toute adresse renvoie la même page.

Déployer depuis ce dossier : `npx wrangler deploy` (ou `npx wrangler@4 deploy`).

En ligne sur megga.ai et www.megga.ai depuis le 27.12.2026 (routes dans `wrangler.jsonc`). La règle « megga.ai vers megga.ch » de la zone (Rules, Redirect Rules) est désactivée, pas supprimée : la réactiver remet le renvoi, puisque le renvoi passe avant le Worker.
