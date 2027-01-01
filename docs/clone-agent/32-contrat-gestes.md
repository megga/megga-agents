# 32. Le contrat des gestes d'une entreprise

Écrit le 01.01.2027 (plan 26.E, E3). Il s'adresse à qui écrit le serveur de gestes d'une entreprise. Un geste est une lecture que l'agent demande au système de l'entreprise : un dossier, un horaire, un prix. Dans cette version, l'agent n'appelle que des gestes de lecture, et seulement ceux que MEGGA a acceptés un par un.

## Le serveur

L'entreprise publie une adresse et la donne à MEGGA, par exemple `https://gestes.exemple.test/mcp`. MEGGA la garde dans une liste fermée. Ni un message, ni un modèle, ni une requête ne peut la changer.

L'adresse est en HTTPS, sur un nom de domaine, en minuscules, sans port, sans paramètre de requête et sans fragment. Elle a un chemin, écrit avec des lettres, des chiffres, `.`, `_`, `~` et `-`, sans barre finale. Deux entreprises n'ont jamais la même.

Le serveur parle MCP en HTTP, version 2025-06-18, sans session. Chaque appel est un seul `POST` et porte tout ce qu'il faut : la plateforme n'envoie ni `initialize`, ni notification. Le corps est un objet JSON-RPC 2.0 dont la méthode est `tools/list` ou `tools/call`.

Le serveur répond en JSON (`application/json`) ou par un flux d'événements qui se ferme (`text/event-stream`), dans les 15 secondes et en 1 000 000 octets au plus. Une redirection n'est jamais suivie : elle vaut un refus.

## Les en-têtes

| En-tête | Ce qu'il porte |
|---|---|
| `authorization` | `Bearer <clé d'entrée>` |
| `megga-enveloppe` | l'enveloppe, un JSON en UTF-8, écrit en base64url sans `=` |
| `megga-signature` | `v1=`, puis la signature en 64 signes hexadécimaux |
| `content-type` | `application/json` |
| `accept` | `application/json, text/event-stream` |
| `mcp-protocol-version` | `2025-06-18` |

## L'enveloppe

Elle a dix champs, tous présents, et aucun autre.

| Champ | Valeur |
|---|---|
| `v` | `1` |
| `methode` | `POST` |
| `chemin` | le chemin de l'adresse, `/mcp` dans l'exemple |
| `cle` | la version des clés, un entier à partir de 1 |
| `destinataire` | l'adresse déclarée, entière |
| `id` | l'identifiant de l'appel, 16 à 64 lettres, chiffres, `_` ou `-`, jamais réemployé |
| `heure` | l'heure du départ, en millisecondes depuis 1970 |
| `portee` | le rôle de la personne |
| `canal` | le canal de la conversation |
| `personne` | l'identifiant de la personne sur ce canal |

`canal` et `personne` sont vides ensemble, pour la lecture de la liste des gestes. Un `tools/call` porte toujours une personne.

La signature est un HMAC-SHA-256 à secret partagé. La clé est le secret de signature, pris tel quel comme du texte UTF-8. Le texte signé tient en trois lignes, séparées par `\n`, sans retour à la fin :

```
megga-enveloppe-v1
<l'en-tête megga-enveloppe, tel que reçu>
<SHA-256 des octets du corps, en hexadécimal minuscule>
```

Il se calcule sur les octets reçus. Relire le JSON puis le réécrire change ces octets, et la signature ne tombe plus juste.

[`clone/commun/enveloppe.ts`](../../clone/commun/enveloppe.ts) signe et vérifie. Il n'importe rien et se recopie dans le Worker de l'entreprise. [`clone/commun/enveloppe.cas.json`](../../clone/commun/enveloppe.cas.json) donne les cas partagés : une enveloppe, une signature, un corps, la requête reçue et la réponse attendue. Le serveur de l'entreprise les passe tous avant d'ouvrir.

## Ce que le serveur doit faire

1. Refuser un appel hors de la fenêtre ou déjà vu. L'heure de l'enveloppe s'écarte de la sienne de cinq minutes au plus, en retard comme en avance. L'identifiant d'un appel accepté se garde jusqu'à cinq minutes après l'heure de son enveloppe, pas après sa réception : un appel daté en avance se rejouerait sinon. La garde se fait en une seule écriture qui échoue si l'identifiant existe, pour que deux copies arrivées ensemble ne passent pas toutes les deux.
2. Vérifier que tout enregistrement rendu est celui de la personne de l'enveloppe. Un numéro de dossier, de facture ou de rendez-vous reçu en argument vient de la conversation : il peut être celui d'une autre personne. Le serveur le cherche parmi les enregistrements de `personne` sur `canal`. S'il n'y est pas, il répond comme pour un numéro qui n'existe pas.
3. Ne rendre aucune donnée d'une personne quand `canal` vaut `essai`. MEGGA y essaie l'agent avec des personnes inventées.

Il refuse aussi un appel dont un champ requis est absent, et un champ que son schéma ne déclare pas.

Les arguments sont écrits par l'agent, d'après ce que la personne lui dit. C'est du texte libre, passé par un contrôle automatique. Ils ne prouvent rien sur la personne, même quand ils portent un nom, un numéro ou une adresse e-mail. Seule l'enveloppe la désigne.

L'ordre des contrôles : la clé d'entrée, l'enveloppe et sa signature, le destinataire, le chemin et l'heure, l'identifiant déjà vu, le rôle, puis les arguments. Un appel refusé avant la fin ne lit aucune donnée.

## Un geste

Son nom est fait de lettres sans accent, de chiffres, de `-` et de `_`. Le nom du rôle et celui du geste font 60 signes au plus à eux deux. Un nom n'a jamais plus de 19 lettres et chiffres d'affilée : un tiret ou un tiret bas sépare ses mots. Deux gestes n'ont jamais le même nom. `lire_regle` est le nom d'un outil de la plateforme : un geste qui le porte est écarté.

`tools/list` rend tous les gestes du rôle en une fois. Une réponse qui porte `nextCursor` est refusée, comme une liste dont un seul geste est mal formé.

Chaque geste a une description, dont l'agent lit les 300 premiers signes, un `inputSchema` et un `outputSchema`. Les deux schémas sont obligatoires et de type `object`.

- Chaque champ est déclaré, objets et listes compris, avec un seul `type` : `object`, `array`, `string`, `number`, `integer` ou `boolean`.
- Le nom d'un champ suit la même forme que celui d'un geste, en 64 signes au plus.
- Un objet a 30 champs au plus et un schéma trois niveaux au plus sous sa racine.
- `required` nomme les champs toujours présents.
- Une liste `enum` a 20 valeurs au plus, de 50 signes au plus ; la description d'un champ se lit sur 100 signes.
- Un schéma fait 4 000 signes au plus en JSON. Un geste dont un schéma dépasse cette taille est écarté, comme s'il n'était pas annoncé.

Aucun champ d'entrée ne demande qui est la personne : l'enveloppe le dit.

Un champ qui reçoit un numéro s'appelle `numero_dossier`, `numero_commande` ou `numero_facture`. Sous `numero`, `dossier`, `commande`, `reference` ou `facture` seuls, le contrôle automatique prend le numéro pour celui d'une personne et refuse l'appel.

```json
{
  "name": "lire_dossier",
  "description": "Lit l'état d'un dossier de la personne.",
  "inputSchema": {
    "type": "object",
    "properties": { "numero_dossier": { "type": "string", "description": "Le numéro du dossier" } },
    "required": ["numero_dossier"],
    "additionalProperties": false
  },
  "outputSchema": {
    "type": "object",
    "properties": { "trouve": { "type": "boolean" }, "statut": { "type": "string", "enum": ["ouvert", "clos"] } },
    "required": ["trouve"],
    "additionalProperties": false
  }
}
```

MEGGA accepte la liste telle qu'elle l'a lue. Un geste ajouté attend son accord et les autres servent. Un geste retiré ou modifié met tout le serveur en pause jusqu'à cet accord : prévenir MEGGA avant de changer un nom, une description ou un schéma.

## La réponse d'un geste

La réponse est dans `structuredContent`, un objet conforme à `outputSchema`. Écrit en JSON, il fait 8 000 signes au plus, échappements compris. `content` n'est jamais lu.

```json
{ "jsonrpc": "2.0", "id": 1, "result": { "content": [], "structuredContent": { "trouve": true, "statut": "ouvert" } } }
```

Un prix est un nombre, dans un champ dont le nom le dit (`prix`, `tarif`, `montant`, `total`, `price`), avec sa monnaie dans un champ du même objet : `{ "prix": 90, "monnaie": "EUR" }`. C'est la forme à préférer dans tous les cas, et la seule à partir de sept chiffres : dans un texte, un tel montant se confond avec un numéro de téléphone. Un prix plus court peut aussi s'écrire avec sa monnaie dans un même texte, `"90 EUR"` ; il ne se dit pas si la personne a tapé ce nombre, même dans une date, ou si le texte porte plus de 200 prix. Sous une autre forme, l'agent ne le dit pas.

Un prix qui appartient à un objet précis porte sa référence dans le même objet, ou dans celui qui le contient, dans un champ dont le nom commence par `reference_` :

```json
{ "reference_offre": "REF-1042", "prix": 90, "monnaie": "EUR" }
```

L'agent doit alors nommer cette référence, et aucune autre, dans la phrase ou la ligne qui donne le prix : « L'offre REF-1042 est à 90 EUR. » Sinon sa réponse est retenue. Une référence est unique et jamais vide : avec un champ vide ou nul, le prix ne se dit pas. Un même montant rendu avec et sans référence reste lié à la référence.

La phrase du prix ne nomme pas non plus un autre objet. Un texte qui commence par une majuscule, sans chiffre et de 40 signes au plus (`"commune": "Bulle"`), compte comme un nom. Dit dans la phrase du prix de REF-1042, il la fait retenir s'il n'est pas dans l'objet qui porte REF-1042, même s'il est dans celui qui le contient. Chaque objet porte donc ses propres noms, et un code s'écrit en minuscules : `"type": "maison"`, jamais `"Maison"`.

Un bien immobilier porte le pays où il se trouve dans un champ `pays`, de préférence un code de deux lettres (`"pays": "FR"`), dans le même objet que sa référence. C'est ce pays qui décide des règles que l'agent peut dire de ce bien ; sans lui, la réponse doit nommer le pays de la règle. `country`, `code_pays`, `country_code` et `pays_du_bien` se lisent aussi, et `"lieu": {"pays": "FR"}` ou `"adresse": {"pays": "FR"}` quand le bien n'a pas de champ à lui. Aucun autre champ ne situe le bien : ni le pays d'un vendeur, d'un propriétaire ou d'une agence, ni celui d'une recherche, ni `pays_residence`. Le pays d'un objet sans référence ne compte pas quand un autre objet en porte une. Un code de trois lettres ou un nom inconnu ne confirme aucune règle.

Le nombre d'objets trouvés se donne dans un champ comme `nombre`. Dans `total`, il serait lu comme un montant, et l'agent ne pourrait pas le dire.

Une référence fait 40 signes au plus, en trois mots au plus. Ses lettres et ses chiffres se suivent ou sont joints par un seul signe, parmi `-`, `/`, `.`, `+` et `#`. Si l'une est trop longue ou mal formée, ou s'il y en a plus de 200 dans un tour, aucun prix lié ne se dit. La forme sûre est un code comme `REF-1042` ou `GE-2026-1042` : une lettre d'abord, douze lettres au plus, deux mots au plus, et six chiffres au plus, ou une année et six autres chiffres. Avec plus de chiffres (`REF-1234567`), ou toute en chiffres, une référence se confond avec un numéro de téléphone, une année ou un code postal, et la réponse peut être retenue.

Le serveur ne répète jamais un argument dans sa réponse, et n'y met aucun texte écrit par un client : l'agent dirait au nom de l'entreprise ce qu'une personne a écrit.

La plateforme refuse une réponse entière quand elle porte un champ non déclaré, un mot de passe, un numéro de carte ou une clé. Une suite de 40 lettres et chiffres ou plus passe pour une clé : le serveur ne rend ni jeton, ni identifiant de cette longueur.

## Les erreurs

| Cas | Réponse du serveur |
|---|---|
| la clé d'entrée, l'enveloppe, la signature, l'heure ou un appel déjà vu | statut 401 |
| le rôle n'a pas ce geste | statut 403 |
| un argument absent, en trop ou mal formé | statut 200, une erreur JSON-RPC (`error`, code `-32602`) |
| l'enregistrement n'existe pas, ou n'est pas celui de la personne | une réponse ordinaire qui le dit, la même dans les deux cas (`"trouve": false` dans l'exemple) |
| le geste a échoué | statut 200, `isError` à `true` ; `structuredContent` peut manquer |
| une panne | statut 500 ou 503 |

Trois lectures de la liste en panne à la suite (serveur injoignable, délai dépassé, réponse illisible, ou statut d'erreur autre que 401 et 403) arrêtent les appels pendant cinq minutes. L'échec d'un geste ne compte pas : l'agent dit qu'il n'a pas pu vérifier.

Le texte d'une erreur ne parvient ni à l'agent, ni à la personne. Il ne contient ni donnée, ni secret.

## Les clés

Une version de clés est un couple : la clé d'entrée, envoyée dans `authorization`, et le secret de signature, qui ne circule jamais. MEGGA les émet et les remet à la personne qui déploie le serveur ([15-deploiement.md](15-deploiement.md), « Remettre des clés à une entreprise »). Le serveur vérifie les deux à chaque appel, pour la version que nomme `cle`.

Pour en changer :

1. MEGGA émet la nouvelle version et la remet.
2. L'entreprise la pose à côté de l'ancienne. Son serveur accepte les deux.
3. MEGGA retire l'ancienne. L'instance signe avec la plus ancienne version active, donc elle passe à la nouvelle à ce moment.
4. L'entreprise retire l'ancienne de son serveur, une fois arrivé un premier appel signé par la nouvelle.

MEGGA ne retire donc jamais l'ancienne avant que l'entreprise ait confirmé l'étape 2.

## Les signaux

La plateforme remet des signaux par `POST` à la même adresse suivie de `/signaux`, avec les mêmes en-têtes. Le corps n'est pas du JSON-RPC. L'enveloppe a ce chemin et le même destinataire, l'adresse sans `/signaux`. Sa portée, son canal et sa personne sont vides. Ce que porte un signal et ce que le serveur répond sont dans [33-contrat-routes.md](33-contrat-routes.md).
