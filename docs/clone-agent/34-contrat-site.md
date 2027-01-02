# 34. Le contrat du serveur d'un site

Écrit le 02.01.2027 (plan 26.E). Il s'adresse à qui écrit le site d'une entreprise dont les visiteurs parlent à l'agent. Le navigateur n'appelle jamais MEGGA : il parle au serveur du site, et ce serveur appelle la plateforme. Les appels vers la plateforme sont dans [33-contrat-routes.md](33-contrat-routes.md), la signature dans [32-contrat-gestes.md](32-contrat-gestes.md). Ce contrat dit ce que le serveur fait de son côté.

Un serveur d'exemple est dans [`clone/entreprises/site-exemple/`](../../clone/entreprises/site-exemple/). Il est écrit pour un Worker de Cloudflare, avec une agence et des biens inventés. Ses essais le font parler à la vraie porte des entreprises. Une entreprise le reprend dans son dépôt avec [`clone/commun/enveloppe.ts`](../../clone/commun/enveloppe.ts). Aucune configuration ne l'accompagne : il ne se déploie pas depuis ce dépôt.

## Ce que le serveur tient

Une seule clé de la plateforme, celle de portée `site`, et son secret. Les clés `equipe`, `administration` et `export` n'y sont jamais.

Il tient aussi deux secrets à lui, de 32 signes au moins, tirés au hasard : celui qui signe le cookie des visiteurs et celui sous lequel il compte. Un site d'essai n'a pas les secrets du vrai.

Il connaît son origine, l'adresse de la plateforme et le texte qui dit comment joindre l'entreprise autrement. L'entreprise écrit ce texte. S'il manque un réglage, le serveur ne répond à rien.

## Les appels du navigateur

Chaque appel est un `POST` en JSON, de 32 Kio au plus, compté pendant la lecture : la longueur annoncée ne prouve rien. Un champ inconnu fait refuser l'appel.

| Route | Corps | Réponse |
|---|---|---|
| `/conversation/ouvrir` | `{ preuve }` | `{ ouvert: true }`, et le cookie |
| `/conversation/ecrire` | `{ message, texte, depuis? }` | `{ messages, rang, en_cours, coupe }` |
| `/conversation/lire` | `{ depuis? }` | `{ messages, rang, en_cours }` |

`message`, `depuis`, `rang` et `en_cours` ont le sens du contrat 33. Le navigateur ne choisit ni la personne, ni l'adresse appelée, ni la portée, ni la durée de l'attente.

Le serveur vérifie l'en-tête `origin` contre l'origine du site, à l'identique, et refuse un appel qui n'en a pas. Il exige le type `application/json`, qu'un formulaire d'un autre site ne peut pas envoyer. Il ne rend aucun en-tête `access-control-*`.

**Ouvrir.** L'ouverture est à part de l'écriture pour que le cookie arrive avant le premier message : si la réponse à ce message se perd, le navigateur le renvoie sous la même identité et il ne s'écrit qu'une fois. Un visiteur dont le cookie vaut encore n'a pas de preuve à donner.

**Écrire.** Chaque envoi à la plateforme est signé de neuf, même pour un `message` renvoyé. Un texte de plus de 4 000 signes est coupé avant de partir, entre deux signes tels qu'on les lit : une lettre et son accent, ou les parties d'un emoji, ne se séparent pas. `coupe` vaut alors `true`, et la page le dit. Une moitié de caractère est remplacée par `�`.

**Lire.** Quand le visiteur n'a encore rien écrit, la page est vide et `rang` vaut `null`.

Chaque message rendu a `rang`, `auteur`, `le` et `morceaux`, expliqués plus bas. Rien d'autre de la plateforme ne passe au navigateur.

## Le visiteur

L'identifiant a 256 bits, tirés par `crypto.getRandomValues`. Il vit dans un cookie `__Host-`, `Secure`, `HttpOnly`, `SameSite=Strict`. Il n'est ni dans un corps de réponse, ni dans une adresse, ni dans un journal : qui le connaît lit la conversation.

Un navigateur peut écrire le cookie qu'il veut. Le serveur signe donc le sien (HMAC-SHA-256) avec sa date et la version du secret. Il refuse un cookie mal signé, daté du futur, vieux de plus de 30 jours, ou présent deux fois.

Le secret change ainsi : ajouter le nouveau sous une version plus haute, qui signe aussitôt ; garder l'ancien 30 jours ; le retirer. Après une fuite, le retirer tout de suite : les visiteurs rouvrent une conversation, et les anciennes restent lisibles par l'équipe.

## La preuve anti-robot

Elle est demandée avant de créer un visiteur, et vérifiée par le serveur. Le service qui la donne reste à choisir. Le serveur attend de lui, pour chaque preuve, un identifiant, l'hôte où elle a été obtenue et son échéance.

- L'hôte est celui du site, à l'identique.
- Une preuve sert une fois. Le serveur la marque servie dans un stockage commun à toutes ses instances, jusqu'après son échéance. L'identifiant vient de ce que le service a vérifié : une chaîne récrite autrement ne fait pas une autre preuve.
- Si le service est en panne ou ne répond pas en 5 secondes, aucun visiteur neuf n'est créé. Un visiteur qui a son cookie continue.

## L'adresse

Le serveur compte par adresse, et la lit dans l'en-tête que son hébergeur écrit lui-même (`cf-connecting-ip` chez Cloudflare). `x-forwarded-for` et les listes que l'appelant peut commencer ne servent à rien ici. Si un autre relais est placé devant le serveur, cet en-tête est à revoir. Sans adresse lisible, l'appel est refusé.

Une IPv6 compte par son préfixe /64, une IPv4 portée par une IPv6 comme cette IPv4. L'adresse n'est gardée nulle part en clair : elle se compte sous une empreinte à secret, effacée à la fin de sa minute.

## Les limites

La plateforme donne ses débits à toute l'entreprise et ne connaît pas l'adresse du navigateur. Le serveur partage donc lui-même, par minute pleine :

| | Appels | Messages | Visiteurs neufs | Ouvertures |
|---|---|---|---|---|
| Une adresse | 120 | 30 | 6 | 6 |
| Un visiteur, de toutes ses adresses | 40 | 10 | | |
| Tout le site | 540 | 110 | 25 | |
| dont les visiteurs récents | 400 | 80 | | |

Ce sont des valeurs de départ, à revoir à l'usage.

- Une page ouverte fait de 3 à 12 lectures par minute. Une adresse laisse donc parler une dizaine de personnes du même bureau, et n'a jamais plus du tiers de l'ensemble.
- L'ensemble reste sous les 600 appels, 120 messages et 30 visiteurs neufs de la plateforme.
- Un visiteur est récent jusqu'à 10 minutes après son premier message. Ce qui est au-delà de la part des récents attend ceux qui écrivaient déjà.
- Un visiteur est neuf jusqu'à ce que son premier message soit gardé, et se compte à ce moment, comme chez la plateforme.

L'ordre compte : l'adresse d'abord, puis le cookie et le visiteur, et l'ensemble juste avant d'appeler la plateforme. Un appel sans cookie valable ne prend rien à l'ensemble.

Les comptes vivent hors de la mémoire du Worker, qui a plusieurs instances. Le serveur d'exemple les tient dans un objet durable par adresse, par visiteur et par preuve, et un pour tout le site. Si ces comptes sont en panne, les appels sont refusés.

## Les refus

Un refus est `{ "refus": "…", "contact": "…" }`. `contact` est le texte de l'entreprise.

| Statut | `refus` | Ce que fait la page |
|---|---|---|
| 401 | `visiteur` | rouvrir, avec une preuve, puis renvoyer le message |
| 403 | `preuve` | demander une autre preuve |
| 403 | `refuse` | rien : l'entreprise a bloqué cette personne |
| 403 | `origine`, `adresse` | rien |
| 400 | `texte` | faire corriger le texte |
| 400, 409, 413, 415 | `corps`, `message`, `trop_grand`, `type` | rien : la page a mal formé son appel |
| 429 | `trop_vite` | attendre `retry-after`, en secondes, puis renvoyer |
| 503 | `preuve_indisponible`, `indisponible` | réessayer plus tard |

Seul un statut 200 dit qu'un message est gardé. Dans tous les autres cas, y compris quand la réponse n'arrive pas, la page dit que le message n'est pas confirmé et montre `contact`. Quelqu'un qui écrit une urgence ne doit pas croire qu'on l'a lu. La page a ce texte d'avance : le serveur peut ne pas répondre du tout.

Le nouvel essai porte le même `message` et le même texte. Après un `retry-after` de la plateforme, le serveur rend le même.

Ce que la plateforme reproche à la clé, à la signature ou à l'état de l'entreprise devient `indisponible`. Le serveur en note le statut dans son journal, sans texte, adresse, identifiant ni clé. Une réponse de la plateforme qui n'a pas la forme attendue est une panne. Une redirection n'est jamais suivie : elle emporterait la clé.

Les journaux de l'hébergeur qui gardent les en-têtes sont coupés : ils porteraient les cookies et les adresses.

## Les biens

L'agent n'écrit jamais de lien. Il dit une référence, « VT-301 », et le site ouvre la page.

Le serveur rend chaque message en `morceaux`, une liste de `{ texte }` et de `{ texte, lien }`. La page pose chaque `texte` comme du texte (`textContent`), jamais comme du HTML, et fait un lien de ceux qui ont `lien`. Un texte que la plateforme n'a pas pu relire vaut `morceaux: null`.

`lien` est un chemin du site, bâti sur une référence que le serveur a trouvée dans sa propre liste, et publiée. Une adresse écrite dans un message reste du texte, même si elle contient une référence.

`GET /biens/<référence>` ouvre la page. Une référence inconnue, retirée ou privée, ou mal écrite, donne la même réponse, à l'octet près, corps et en-têtes. Le serveur ne charge que les biens publiés.

Tout ce que la page montre est échappé, titre et description compris. Une politique de contenu l'accompagne : `default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. Un site qui ajoute un style, une image ou un script l'ouvre pour sa seule origine, sans `unsafe-inline`.

## Avant d'ouvrir

- Le service de preuve est choisi et branché. Le serveur d'exemple n'ouvre aucune conversation sans lui.
- Le serveur n'est joint que par le nom du site.
- Les essais de [`clone/test/entreprises/`](../../clone/test/entreprises/) dont le nom commence par `site-exemple` passent sur la version reprise.
- L'équipe sait qui joindre chez MEGGA si une clé se perd.
