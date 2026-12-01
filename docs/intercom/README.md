# Intercom : ce que sait l'agent spécialiste

L'agent spécialiste du support sur Intercom et Fin est défini dans [.claude/agents/intercom.md](../../.claude/agents/intercom.md). Il sait trois choses, dans cet ordre :

1. **Les fiches** de ce dossier : toute la documentation officielle d'Intercom, relevée le 01.12.2026 et résumée dans nos mots, avec la source de chaque point. Chacune finit par « Pour MEGGA ».
2. **Le texte exact**, en local, pour une limite, un prix ou un champ de l'API : `python3 scripts/intercom_docs.py` (`telecharger`, `chercher`, `lire`, `etat`). Le cache est hors du dépôt (`.cache/intercom/`), parce que le texte appartient à Intercom.
3. **La page en ligne**, pour ce qui change vite : prix, offres, fonctions en bêta.

| Fiche | Ce qu'elle couvre |
|---|---|
| [01-presentation-et-operator](connaissances/01-presentation-et-operator.md) | les produits, les offres (Essential, Advanced, Expert), les sièges, les options (Pro, Copilot), la facturation d'Intercom, Operator |
| [02-demarrage-et-contacts](connaissances/02-demarrage-et-contacts.md) | la mise en route d'un espace, les contacts (users, leads, companies), les attributs, les segments, l'appariement par `user_id` |
| [03-fin-1](connaissances/03-fin-1.md) | Fin : réglages, contenu, comportement, vérification d'identité, Fin Memory, prix par résolution |
| [04-fin-2](connaissances/04-fin-2.md) | Fin : Procedures, Data connectors, `Loop in teammate`, tests et simulations, Fin par e-mail |
| [05-fin-3](connaissances/05-fin-3.md) | Fin : voix, autres helpdesks, Monitors, rapports, Safety Guard, hébergement de l'IA |
| [06-canaux-1](connaissances/06-canaux-1.md) | Messenger (installation, sécurité par JWT), e-mail (transfert, domaine, DMARC), téléphone, Teams |
| [07-canaux-2](connaissances/07-canaux-2.md) | téléphone et Switch, SMS, WhatsApp, réseaux sociaux, Slack, Discord, Telegram |
| [08-inbox-1](connaissances/08-inbox-1.md) | l'Inbox : conversations, vues, tickets Back-office, portail client, traduction, notifications |
| [09-inbox-2](connaissances/09-inbox-2.md) | l'Inbox : recherche, attribution et charge, SLA, macros, attributs, Copilot, spam, suppression |
| [10-workflows](connaissances/10-workflows.md) | les Workflows : déclencheurs, audiences, branches, actions, appels extérieurs, `Wait for Webhook` |
| [11-connaissances](connaissances/11-connaissances.md) | Knowledge Hub, Help Center, articles, snippets, langues, domaine, synchronisations |
| [12-apps-integrations](connaissances/12-apps-integrations.md) | l'App Store, l'app Stripe en détail, Slack, Jira, Salesforce, HubSpot, Shopify |
| [13-securite-confidentialite](connaissances/13-securite-confidentialite.md) | hébergement US, UE, Australie, RGPD, rétention, effacement, JWT, SSO, rôles, masquage |
| [14-developpeurs-guides](connaissances/14-developpeurs-guides.md) | jetons et OAuth, versions, limites de débit, webhooks, Fin Agent API, Fin Custom Helpdesk API, serveur MCP |
| [15-developpeurs-api](connaissances/15-developpeurs-api.md) | la carte de l'API REST 2.17 (et 2.18), les sujets de webhooks, Canvas Kit, les changements récents |

Les rubriques Reports, Outbound et Mobile SDKs n'ont pas de fiche : elles sont dans le cache local (`chercher`).

## Rafraîchir

Intercom change souvent ses offres et ses prix. Avant une décision qui engage de l'argent, relancer `python3 scripts/intercom_docs.py telecharger` et faire relire par l'agent les fiches concernées. Les contradictions entre pages de la documentation sont signalées dans les fiches : la page en ligne tranche.
