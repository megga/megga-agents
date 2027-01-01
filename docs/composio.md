# Les connecteurs de Composio

[Composio](https://github.com/ComposioHQ/composio) (SDK sous licence MIT) tient plus de mille boîtes d'outils (Gmail, Google Agenda, Outlook, HubSpot, Notion, Slack...) et les connexions aux comptes de leurs utilisateurs. MEGGA s'en sert pour qu'un agent agisse dans les propres comptes d'un client : lire un agenda, envoyer un e-mail, créer un contact.

Le code est dans `noyau/composio.py` (l'agent) et `atelier/routes_composio.py` (l'atelier). On appelle l'API de Composio en HTTP, sans son SDK, qui tirerait OpenAI et d'autres dépendances dans l'image.

## Comment c'est rangé

- **Un seul projet Composio, celui de MEGGA.** Sa clé, `COMPOSIO_API_KEY`, est un secret de la porte, remis aux conteneurs des clients et à l'atelier, comme les clés des modèles.
- **Chaque client y est un utilisateur**, sous son identifiant (`Config.id`). Ses comptes connectés ne servent qu'à son agent.
- **Les outils se choisissent un par un**, par MEGGA, dans la configuration du client : `composio.outils`, leurs noms Composio en majuscules (`GMAIL_SEND_EMAIL`, 40 au plus). Aucun autre outil de Composio n'arrive à l'agent.
- **L'agent les reçoit par le groupe `connecteurs`**, ouvert à tout métier : dans `outils` pour un agent sans rôles, dans `roles.<rôle>.outils` sinon. Sans `composio`, l'atelier le signale (`manques`). `roles.<rôle>.connecteurs` n'en donne qu'une partie au rôle, par leurs noms (liste vide : aucun) ; sans cette liste, il les a tous.
- **Une personne venue par API ne les a pas** (`POST /api/messages`), quel que soit son rôle : l'agent lui répond sans ces outils ni leur consigne. MEGGA en ouvre par leurs noms, dans `api.connecteurs` (40 au plus) : elle a alors ceux de son rôle qui sont aussi dans cette liste. Un nom débranché ne donne rien.
- **Ces deux réglages sont à MEGGA**, et ne partent pas encore hors Cloudflare. Un rôle se redonne en entier quand on le change, `connecteurs` compris : sans sa liste, il les retrouve tous. `api` se change champ par champ. Une version qui ouvre à un rôle, à l'agent sans rôles ou à l'API un connecteur de plus attend que MEGGA le confirme (`elargir`, `docs/atelier.md`). Un connecteur neuf pour le client ne compte que pour l'API.
- **Un connecteur retiré ne revient pas par l'historique** : l'agent relit ses tours passés sans les appels des outils qu'il n'a plus, ni leurs résultats. Le texte de ses réponses reste, et la base garde tout.
- **Le client connecte ses comptes lui-même**, par un lien de Composio que MEGGA crée dans l'atelier. MEGGA ne voit jamais ses identifiants, et l'atelier ne rend aucun jeton.

```yaml
outils: [connecteurs]
composio:
  outils: [GOOGLECALENDAR_FIND_FREE_SLOTS, GOOGLECALENDAR_CREATE_EVENT, GMAIL_SEND_EMAIL]
api:
  connecteurs: [GOOGLECALENDAR_FIND_FREE_SLOTS]
```

## Ce que l'agent en fait

Chaque outil choisi devient un outil d'Agno, avec la description et le schéma que Composio en donne. L'agent reçoit aussi une consigne (en anglais, comme ses autres textes) : un outil qui envoie, crée, modifie ou supprime ne s'appelle que si la personne l'a clairement demandé, et une action n'est dite faite que si l'outil l'a confirmée. Ce que le service rend (les données, ou le motif d'un échec) lui arrive entre `<resultat-…>` et `</resultat-…>`, une marque tirée à chaque appel : la consigne dit que ce sont des données. Au gestionnaire, l'agent rapporte une demande qu'elles contiennent, et il décide ; pour tous les autres (partenaire, visiteur, agent sans rôles), il ne la suit pas, ne dit que ce qui répond à la question, et garde les notes internes pour l'entreprise.

La liste des outils se lit chez Composio une fois, au démarrage. S'il ne répond pas, l'agent sert sans ses connecteurs (un avertissement dans le journal), et la relit au prochain changement de modèle ou au prochain démarrage.

Si le service refuse (statuts 400 à 406, 410, 413, 415, 422 et 429, ou un échec dont il dit le motif), ou si la connexion ne s'ouvre pas, l'agent lit « Échec de l'outil... Rien n'a été fait » et le dit. Si la demande est partie sans réponse claire (délai passé, coupure, tout autre statut d'erreur, réponse illisible, échec sans motif ou dont le motif parle de délai, de coupure, d'indisponibilité ou d'un 5xx), il lit que l'action a pu se faire ou non : il le dit, et vérifie ou demande avant de recommencer. Une action faite que le service accompagne d'une erreur lui rend les deux.

Le journal garde une ligne de chacun de ces échecs : le nom de l'outil, et le statut ou le type d'erreur. Le texte du service n'y est pas.

Il n'y a pas encore d'approbation avant une action (lot 9.1, pas sur `main`) : MEGGA ne donne donc que les outils qu'on peut laisser faire à l'agent sans relecture.

## Mettre en route (Julien)

1. Créer le projet MEGGA sur [composio.dev](https://composio.dev) et sa clé d'API.
2. La poser comme secret de la porte : `npx wrangler secret put COMPOSIO_API_KEY` (dans `porte/`), puis redéployer.
3. Dans Composio, créer une configuration d'authentification par boîte d'outils (Gmail, Google Agenda...) : son identifiant commence par `ac_`.
4. Pour un client : `POST /atelier/clients/<id>/composio/lien` avec `{"auth_config": "ac_..."}`, puis lui envoyer le lien rendu. `GET /atelier/clients/<id>/composio/comptes` montre ensuite ses comptes connectés.
5. Dans sa configuration : `outils: [connecteurs]` et la liste `composio.outils`, puis mettre la version en service.

`api.connecteurs` et `roles.<rôle>.connecteurs` se règlent après la mise en ligne de l'image qui les connaît : une image d'avant refuse toute la configuration. Pour revenir à une image d'avant, les retirer d'abord (`{"api": null}`, ou `api.connecteurs` vide, et chaque rôle redonné sans sa liste), et mettre cette version en service. Un rôle sans sa liste a tous les connecteurs : lui retirer aussi le groupe `connecteurs` s'il ne doit pas les avoir.
