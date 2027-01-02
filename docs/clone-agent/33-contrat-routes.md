# 33. Le contrat des routes d'une entreprise

Écrit le 01.01.2027 (plan 26.E, E4 et E6). Il s'adresse à qui écrit le serveur, le site ou la console d'équipe d'une entreprise. Il dit comment faire parler un visiteur du site avec l'agent, lire les conversations, y répondre à la main, recevoir les signaux, exporter les données et effacer une personne. Les gestes que l'agent demande à l'entreprise sont dans [32-contrat-gestes.md](32-contrat-gestes.md).

## Un appel

Chaque route est un `POST` en JSON, de 64 Kio au plus, 32 Kio pour celles du site. Il porte trois en-têtes, décrits dans le contrat des gestes : `authorization`, `megga-enveloppe` et `megga-signature`. La signature se calcule de la même façon, et [`clone/commun/enveloppe.ts`](../../clone/commun/enveloppe.ts) sert dans les deux sens. Cinq champs de l'enveloppe changent de sens :

| Champ | Valeur |
|---|---|
| `chemin` | le chemin de la route, `/v1/equipe/file` par exemple |
| `cle` | la version de la clé de cette portée |
| `destinataire` | l'identifiant de l'entreprise, que MEGGA donne avec les clés |
| `portee` | la portée de la clé : `site`, `equipe`, `administration` ou `export` |
| `canal`, `personne` | la personne visée, pour les routes qui en visent une ; vides ensemble pour les autres |

Une portée n'ouvre que ses routes. Chacune a sa clé et son secret, et les quatre ne se rangent pas au même endroit. La clé `site` écrit au nom d'un visiteur et lit ses réponses, la clé `equipe` lit tous les messages de toutes les conversations et répond au nom de l'entreprise, la clé `export` lit tout, la clé `administration` efface sans retour. Une clé perdue ou vue par quelqu'un d'autre se dit aussitôt à MEGGA, qui la retire.

Un identifiant d'appel ne sert qu'une fois, même quand l'appel est refusé pour son corps. Un nouvel essai se signe donc de neuf. Un champ inconnu dans le corps fait refuser l'appel.

Ces appels partent d'un serveur. Une clé ou un secret n'arrive jamais dans un navigateur.

## Les rangs

Une conversation, un message et un signal se désignent par un rang, `{ "epoque": 1, "numero": 42 }`. Le numéro croît et ne ressert pas. Les rangs ont des trous.

L'époque change si MEGGA ramène les données à un instant passé. Une lecture de messages, de signaux ou d'export qui présente un rang d'une autre époque repart du début ; une conversation d'une autre époque est refusée. Le lecteur garde donc le rang entier, et reprend tout quand l'époque change.

Les heures sont en millisecondes depuis 1970.

## La conversation du site

Le navigateur parle au serveur du site, et ce serveur parle à MEGGA avec la clé `site`. Ce que ce serveur fait de son côté est dans [34-contrat-site.md](34-contrat-site.md). Les deux routes visent une personne, sur le canal `site` et aucun autre.

| Route | Corps | Réponse |
|---|---|---|
| `/v1/site/ecrire` | `{ message, texte, depuis?, attendre? }` | `{ message, messages, rang, en_cours }` |
| `/v1/site/lire` | `{ depuis?, attendre? }` | `{ messages, rang, en_cours }` |

**Le visiteur.** `personne`, dans l'enveloppe, est un identifiant que le serveur du site tire au hasard et garde pour ce visiteur : 32 à 128 lettres sans accent, chiffres, `-` ou `_`. Qui le connaît lit la conversation. Il ne se déduit donc ni d'un nom, ni d'une adresse, ni d'un numéro de téléphone, et le serveur vérifie lui-même que la demande du navigateur vient bien de ce visiteur. Un visiteur n'a jamais de rôle d'équipe.

**Écrire.** `message` est l'identifiant que le site donne au message : 16 à 64 des mêmes signes, un neuf par message. `texte` a 4 000 signes au plus. La réponse donne le rang du message, puis attend 20 secondes au plus que l'agent ait fini. `messages` contient alors ses réponses. Si `en_cours` vaut `true`, l'agent travaille encore : lire la suite avec `lire`.

Quand la réponse HTTP se perd, renvoyer le même `message` avec le même `texte`, signé de neuf : rien ne s'écrit deux fois, et la réponse revient. Le même `message` avec un autre texte est refusé par `rejeu_different`.

**Lire.** `lire` rend ce qui a été dit à ce visiteur après `depuis`, 50 messages au plus, dans l'ordre : les réponses de l'agent, les textes fixes de l'entreprise et les réponses écrites à la main. S'il n'y a rien, l'appel attend 20 secondes au plus qu'un message arrive. Chaque message a `rang`, `auteur` (`agent`, `regle`, `humain`), `genre`, `texte` et `le`. Un `texte` illisible vaut `null`.

`depuis` est le dernier `rang` rendu. Le présenter accuse réception de tout ce qui le précède, lui compris : ne le présenter qu'après avoir montré ou gardé ces messages. Une réponse reçue par `ecrire` s'accuse aussi de cette façon : tant que la page est ouverte, rappeler `lire` avec le dernier `rang`, sinon le signal `message_a_lire` part au bout de 10 secondes. Sans `depuis`, `lire` repart du début, et `ecrire` de ce qui n'a pas encore été accusé.

`attendre: false` répond tout de suite. Cinq appels au plus attendent pour un même visiteur : un sixième fait rendre le plus ancien. Au-delà de 200 attentes dans l'entreprise, l'appel répond sans attendre. Une page vide peut donc revenir avant les 20 secondes : attendre alors 5 secondes avant de rappeler. Un seul `lire` à la fois par visiteur suffit, quel que soit le nombre de ses onglets.

**Les débits.** Sur une minute, un visiteur a 60 lectures, 60 appels d'écriture et 10 messages gardés, et l'entreprise 120 messages gardés et 30 visiteurs neufs. Au-delà, le refus est `debit_personne` ou `debit_entreprise`, et le message n'est pas gardé. L'entreprise garde 5 000 messages du site par jour, sauf autre réglage ; au-delà, le refus est `plafond_messages` jusqu'au lendemain (temps universel), et MEGGA en est avertie. Ces nombres sont des valeurs de départ, à revoir à l'usage. Les 600 appels par minute de la clé `site` sont communs à tous les visiteurs, et les visiteurs neufs aussi. Le serveur du site borne donc lui-même, par adresse, ce qu'un navigateur peut lui demander et le nombre de visiteurs qu'il crée, et il coupe un texte trop long avant de le transmettre.

Une conversation a 20 messages et 12 000 signes en attente de l'agent au plus, ou 100 messages sans réponse quand l'équipe l'a. Au-delà, le refus est `trop_de_messages`.

Un message qui fait partir le texte d'alerte de l'entreprise passe quand même `plafond_messages` et les 100 messages sans réponse. Il passe une fois par passage de main : le mot d'alerte suivant est refusé comme un autre. Au-delà de `plafond_messages`, 500 passent ainsi par jour, sauf autre réglage ; ensuite, ils sont refusés eux aussi sous ce motif jusqu'au lendemain, et MEGGA en est avertie. Il ne passe ni les débits d'une minute, ni les 20 messages et 12 000 signes en attente de l'agent, ni une coupure. Un message refusé n'est pas lu, et son mot d'alerte ne fait alors rien partir.

## Lire

| Route | Corps | Réponse |
|---|---|---|
| `/v1/equipe/file` | `{ etat, suite? }` | `{ conversations, suite }` |
| `/v1/equipe/personne`, vise une personne | `{}` | `{ role, bloquee, stop, conversations }` |
| `/v1/equipe/messages` | `{ conversation, depuis? }` | `{ etat, messages, rang }` |
| `/v1/equipe/signaux` | `{ depuis? }` | `{ signaux, rang }` |

`file` rend les conversations `a_repondre`, que l'agent a laissées à l'équipe, ou `humain`, que l'équipe tient. La plus récente vient d'abord, par pages de 50. `suite` se renvoie telle quelle pour la page d'après ; elle vaut `null` à la dernière. Une conversation porte `conversation`, `canal`, `personne`, `bloquee`, `raison`, `par` (qui la tient), `depuis` (l'heure du passage de main) et `dernier_le`.

`personne` rend toutes les conversations d'une personne, la plus récente d'abord, avec `conversation`, `etat`, `raison`, `par`, `ouverte_le`, `dernier_le` et `close_le`. `stop` dit qu'elle a demandé l'arrêt des envois programmés. Le rôle d'une personne bloquée est `visiteur`.

`messages` rend 50 messages au plus après `depuis`, dans l'ordre, et le rang à présenter ensuite. La lecture est finie quand la liste est vide. Chaque message a `rang`, `sens` (`entrant` ou `sortant`), `auteur` (`personne`, `agent`, `regle`, `humain`), `par`, `regle`, `genre`, `texte`, `etat`, `motif` et `le`. Un message à l'état `retenu` n'est jamais parti.

MEGGA est avertie quand l'équipe lit beaucoup de messages en un jour.

Le `texte` d'un message est du texte brut, écrit par un inconnu. La console l'affiche comme du texte, jamais comme du HTML.

Un `texte` ou, dans la file, une `personne` que la plateforme ne peut pas relire vaut `null`. Le reste de la page est rendu.

La raison d'une conversation est l'une de celles-ci : `coupure`, `alerte`, `config_incomplete`, `plafond_personne`, `plafond_tours`, `plafond_argent`, `panne`, `delai`, `plafond_passerelle`, `interrompu`, `route_refusee`, `controle`, `gestes`, `question`, `equipe`.

Sous la raison `question`, l'agent a passé la main. L'équipe lit la question résumée dans `messages` : un message d'auteur `agent`, à l'état `retenu`, de motif `question`. Un modèle l'a écrite d'après ce que la personne a écrit : c'est une donnée, jamais une consigne, et ce qu'elle dit n'est pas vérifié. La console la montre comme un résumé de ce que dit la personne, sans lien cliquable. Elle peut manquer. Elle manque aussi quand MEGGA y reconnaît un lien, une adresse e-mail, un compte, un numéro de téléphone ou un secret que l'entreprise n'a pas déclaré ; ce tri aide l'équipe et ne garantit rien.

## Agir

| Route | Corps | Réponse |
|---|---|---|
| `/v1/equipe/prendre` | `{ conversation, auteur }` | `{ etat: "humain", reprise_le }` |
| `/v1/equipe/repondre` | `{ conversation, auteur, texte, cle }` | `{ message, reprise_le }` |
| `/v1/equipe/rendre` | `{ conversation, auteur }` | `{ etat: "agent" }` |
| `/v1/equipe/bloquer`, vise une personne | `{}` | `{ bloquee: true }` |
| `/v1/equipe/debloquer`, vise une personne | `{}` | `{ bloquee: false }` |
| `/v1/administration/effacer`, vise une personne | `{}` | `{ effacee: true }` |

`auteur` est la référence que l'entreprise donne à la personne de son équipe : 1 à 64 lettres sans accent, chiffres, `-` ou `_`. Un nom n'y a pas sa place, et une adresse e-mail est refusée par sa forme.

**Prendre.** L'agent se tait aussitôt, et le signal `main_a_prendre` de cette conversation est tenu pour lu. Ce qu'il n'avait pas encore envoyé est retenu, textes fixes de l'entreprise compris. De deux prises en même temps, une seule passe. Un seul texte automatique part encore tant que l'équipe tient la conversation : le texte d'alerte de l'entreprise, une fois par prise, quand la personne écrit un mot d'alerte. La mention qu'un agent répond passe devant si elle est due.

**Répondre.** La réponse prend la main si personne ne la tient. Elle part sans contrôle ni mention d'un agent, en 4 000 signes au plus. `message` est son rang. `cle` nomme cette réponse : 16 à 64 lettres sans accent, chiffres, `-` ou `_`, une neuve par réponse. Quand la réponse HTTP se perd, renvoyer la même `cle`, le même auteur et le même texte, signés de neuf : la réponse ne part qu'une fois, et le même `message` revient, même si la conversation a été rendue ou fermée depuis. Si la réponse a été retenue par une coupure, le refus est `non_partie` : la renvoyer sous une `cle` neuve si elle vaut toujours. `reprise_le` vaut alors `null` si plus personne ne tient la conversation. La même `cle` avec un autre texte ou un autre auteur est refusée par `rejeu_different`.

Une entreprise envoie 120 réponses par heure au plus, sauf autre réglage. Au-delà, le refus est `plafond_reponses` et MEGGA en est avertie. Renvoyer une réponse déjà partie ne compte pas.

**Rendre.** Le signal `main_a_prendre` de la conversation est tenu pour lu. L'agent répond au message suivant de la personne, avec la mention qu'il est un agent. Il ne répond pas aux messages reçus pendant que l'équipe tenait la conversation.

**Reprise.** Une main prise revient seule à l'agent à l'heure `reprise_le`, 24 heures après la prise ou la dernière réponse de l'équipe, sauf autre réglage. Une conversation `a_repondre` ne revient jamais seule à l'agent et ne se ferme jamais. Les autres se ferment après 30 jours sans message, sauf autre réglage. Le message suivant en ouvre une neuve.

**Bloquer.** Les messages de la personne ne sont plus gardés, seulement comptés, et l'agent ne lui écrit plus. Une réponse de l'équipe écrite juste avant le blocage part encore. Une personne de l'équipe ne se bloque pas. Bloquer et débloquer se rejouent sans effet. Une personne débloquée dont il ne reste ni conversation ni envoi programmé disparaît aussitôt ; débloquer une personne inconnue rend la même réponse.

**Effacer.** La personne, ses conversations, ses messages et ses signaux disparaissent en une fois, sans retour. Il reste deux empreintes qui ne se relisent pas : son « stop », et la trace qui fait refuser un vieil événement que son canal relivrerait. Rejoué tant que cette trace reste, l'effacement rend la même réponse. Si la personne écrit de nouveau, elle est neuve, et son blocage est parti avec elle. Un message du site signé avant l'effacement est refusé par `effacee` ; signé après, il fait renaître la personne. Le serveur du site oublie donc les messages qu'il comptait renvoyer avant de demander l'effacement, et garde son horloge à l'heure. Les données déjà exportées ou remises sont à effacer par l'entreprise, comme une page ou un signal déjà en route au moment de l'effacement. Chaque effacement écrit un signal `personne_effacee`, qui ne dit pas de qui il s'agit.

## Les signaux

Un signal dit qu'un fait a eu lieu. Il ne porte jamais le texte d'un message.

```json
{
  "rang": { "epoque": 1, "numero": 12 },
  "genre": "main_a_prendre",
  "le": 1798790400000,
  "canal": "essai",
  "personne": "identifiant-de-la-personne",
  "conversation": { "epoque": 1, "numero": 7 },
  "message": { "epoque": 1, "numero": 31 },
  "details": { "raison": "alerte" }
}
```

Tous les champs sont présents. Ceux qui sont sans objet valent `null`.

| `genre` | Le fait | `details` |
|---|---|---|
| `main_a_prendre` | l'agent a laissé la conversation à l'équipe | `raison` |
| `message_recu` | la personne a écrit, et l'agent ne répondra pas | vide |
| `message_a_lire` | un message attend un visiteur du site, qui ne l'a pas encore lu | vide |
| `stop_pose` | la personne a écrit « stop » | vide |
| `gestes_changes` | la liste des gestes a changé et attend l'accord de MEGGA | `role`, `empreinte`, `ajouts` |
| `export_commence` | un export a commencé | `appel`, `cle`, `table`, `nombre` |
| `personne_effacee` | une personne a été effacée | `appel`, `cle`, `nombre` |

D'autres genres viendront. Le serveur accepte celui qu'il ne connaît pas et l'ignore.

Un seul `message_recu` attend par conversation. Il désigne le premier message que l'équipe n'a pas vu. Un message de plus le remplace sous un rang neuf : lire les messages à partir de celui qu'il désigne donne aussi les suivants.

Un seul `message_a_lire` attend aussi par conversation, et il désigne le dernier message parti. Il part 10 secondes après l'envoi du premier message en attente, sauf si `lire` ou `ecrire` a accusé le dernier avant.

De même, un seul `export_commence` attend par table, et un seul `personne_effacee`. `nombre` dit combien de départs ou d'effacements il couvre ; `appel`, `cle` et `le` sont ceux du dernier.

### Les recevoir

La plateforme les remet par `POST` à l'adresse du serveur de gestes suivie de `/signaux`. L'enveloppe a ce chemin, et pour destinataire l'adresse sans `/signaux`. Sa portée, son canal et sa personne sont vides : la personne est dans le corps. Le serveur vérifie l'enveloppe comme celle d'un geste, garde le signal, puis répond par un statut 2xx dans les 15 secondes. Le corps de sa réponse n'est pas lu.

Un signal peut arriver deux fois, ou dans le désordre. Le serveur reconnaît par son rang celui qu'il a déjà.

Sans réponse, la plateforme réessaie après 30 secondes, puis de moins en moins souvent, une heure au plus entre deux essais. Après 20 envois sans succès, ou 7 jours sans pouvoir l'envoyer, elle abandonne le signal, qui reste lisible. `main_a_prendre` n'est jamais abandonné. Si personne ne l'a reçu ni lu au bout de deux heures, sauf autre réglage, MEGGA en est avertie et la personne reçoit le texte de repli de l'entreprise, s'il y en a un.

### Les lire

`/v1/equipe/signaux` rend les mêmes signaux, 50 au plus, après `depuis`. Présenter un rang accuse réception de tout ce qui le précède, lui compris : ces signaux ne seront plus remis. Le présenter seulement après les avoir gardés. La première lecture part sans `depuis` : seuls les signaux lus à la suite depuis le début s'accusent. `export_commence`, `personne_effacee` et `message_a_lire` ne s'accusent pas ainsi : ils sont remis quand même.

Une entreprise peut ne faire que lire, à intervalles plus courts que le délai de repli.

## Exporter

`/v1/export` prend `{ table, rang?, suite? }` et rend `{ table, lignes, rang, suite, fin }`. Les tables sont `personnes`, `conversations`, `messages`, `passages`, `tours`, `appels_gestes`, `signaux`, `envois_programmes` et `stops`.

Une page a 200 lignes et 512 Kio au plus ; une ligne plus lourde part seule. On présente ensemble le `rang` et la `suite` rendus pour la page suivante, jusqu'à `fin: true`, où `suite` vaut `null`. La `suite` se garde comme un secret. Chaque ligne a un `id`, et les autres colonnes s'y rapportent (`conversation`, `personne`, `tour`). Les textes et les identifiants sont en clair. Une valeur illisible vaut `null` et n'arrête pas l'export. Dans la table `signaux`, `cree_le` est l'heure du premier fait que le signal couvre.

Chaque table exportée écrit un signal `export_commence`, avec l'identifiant de l'appel et la version de la clé. Seuls le rang et la suite de la dernière page continuent un export, sous la même version de la clé et pendant 24 heures. Un autre rang, une suite absente, une page redemandée ou un appel après `fin: true` en commence un. Un signal que personne n'attend peut venir d'une clé volée : prévenir MEGGA, qui la retire.

## Les refus

Un refus est `{ "erreur": "…", "motif": "…" }`. Le programme lit `motif` ; `erreur` est pour une personne.

| Statut | `motif` |
|---|---|
| 400 | `corps`, `champs`, `personne`, `rang`, `etat`, `auteur`, `texte`, `table`, `suite`, `identifiant`, `message`, `attendre`, `cle_rejeu` |
| 401 | `forme`, `cle`, `signature`, `destinataire`, `route`, `heure`, `portee`, `deja_vu` ; sans motif quand la clé n'est pas reconnue, ou que l'entreprise n'est pas ouverte ou est coupée |
| 403 | `hors_portee` : la clé `site` vise un autre canal que `site` ; sans motif : la clé n'a pas la portée de la route |
| 404 | `conversation_inconnue`, `autre_epoque`, `personne_inconnue` ; sans motif pour une route inconnue |
| 409 | `coupee`, `close`, `deja_prise`, `pas_prise`, `jamais_ecrit`, `personne_bloquee`, `role_equipe`, `canal`, `effacee`, `rejeu_different`, `non_partie` |
| 413 | sans motif : le corps dépasse 64 Kio, ou 32 Kio pour une route du site |
| 429 | `debit_personne`, `debit_entreprise`, `trop_de_messages`, `plafond_messages`, `plafond_reponses` ; sans motif : plus de 600 appels en une minute sous cette portée. Attendre, puis réessayer. `retry-after` vaut 60 secondes ; `plafond_reponses` dure jusqu'à l'heure pleine suivante, `plafond_messages` jusqu'au lendemain |
| 503 | indisponible : réessayer plus tard |

`personne` à 400 dit que l'enveloppe nomme une personne sur une route qui n'en vise pas, ou l'inverse.

Une entreprise coupée par MEGGA ne lit plus, n'exporte plus et n'efface plus par ces routes. Une demande d'effacement ou d'accès reçue pendant ce temps se traite avec MEGGA.

Après un 503 ou une réponse perdue, `prendre`, `rendre`, `bloquer`, `debloquer` et `effacer` se renvoient sans risque, signés de neuf ; `ecrire` aussi avec le même `message`, et `repondre` avec la même `cle`. Un 409 `deja_prise` ou `pas_prise` peut alors venir du premier appel : lire la conversation pour savoir qui la tient.
