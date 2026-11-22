# 14. Les vérifications avant C1

Écrit le 22.11.2026 (sous-lot C1.0). Ce fichier répond à « Ce qu'il faut vérifier en C1 » de [13-architecture-mondiale.md](13-architecture-mondiale.md), sur les pages officielles des fournisseurs lues ce jour. Les prix sont publics, hors remise, à revérifier avant la version publique. « Non vérifié » veut dire qu'aucune page officielle lue ne le dit.

## En bref

| Sujet | Résultat | Conséquence |
|---|---|---|
| Durable Objects | 10 Go par instance, nombre illimité, juridictions `eu` et `us` garanties | l'instance par titulaire tient, en Europe et aux États-Unis |
| Workflows | pas de juridiction garantie | aucun contenu dans un Workflow : il ne porte que des identifiants, le travail se fait dans l'instance |
| Browser Rendering | pas de juridiction garantie | à revoir en C6, pas un sujet de C1 |
| Workers AI | **pas de traitement garanti dans l'UE** | ne sert pas pour les modèles maison en Europe |
| Modèles maison en Europe | OVHcloud et IONOS : dans l'UE, rien de gardé, pas d'entraînement | deux candidats pour l'adaptateur du prototype |
| Claude en Europe | l'API directe n'a **pas d'option UE** ; AWS Bedrock et Google Vertex en ont une, **sans le secours côté serveur** | la voie de Claude est à trancher (plus bas) |
| workerd (zone Suisse) | stockage sur disque et grappe encore expérimentaux | la zone Suisse reste un lot à part, plus tard |

## 1. Durable Objects

Sources : [limites](https://developers.cloudflare.com/durable-objects/platform/limits/), [prix](https://developers.cloudflare.com/durable-objects/platform/pricing/), [lieux](https://developers.cloudflare.com/durable-objects/reference/data-location/).

| Limite | Valeur |
|---|---|
| Base SQLite par instance | 10 Go (forfait payant) |
| Stockage par compte | illimité |
| Nombre d'instances | illimité |
| Temps de calcul par requête | 30 s par défaut, jusqu'à 5 min ; remis à zéro à chaque requête ou message |
| Mémoire | 128 Mo par isolat (limite des Workers, la page des Durable Objects ne la reprend pas) |

| Prix (forfait Workers à 5 $ par mois) | Inclus | Au-delà |
|---|---|---|
| Requêtes | 1 million | 0,15 $ le million |
| Durée active | 400 000 Go-s | 12,50 $ le million de Go-s |
| Lignes lues | 25 milliards | 0,001 $ le million |
| Lignes écrites | 50 millions | 1,00 $ le million |
| Stockage | 5 Go-mois | 0,20 $ le Go-mois |

- **L'hibernation** : une instance endormie avec une connexion en direct n'est plus facturée en durée, à condition d'utiliser l'API d'hibernation des WebSocket. Le prototype n'a pas encore de WebSocket : celles de C1 devront passer par cette API.
- **Les juridictions** : `eu`, `us` et `fedramp`, imposées. Les indications de lieu (Europe de l'Ouest, Asie-Pacifique, Océanie...) ne sont qu'un souhait, sans garantie : c'est bien la phase 2 de 13.
- **R2** a les mêmes trois juridictions ([source](https://developers.cloudflare.com/r2/reference/data-location/)). **D1** accepte `eu` ([source](https://developers.cloudflare.com/d1/configuration/data-location/)) ; une autre page de Cloudflare dit encore le contraire : l'annuaire se crée en `eu` et sa juridiction se vérifie après création.
- **Le coût d'un titulaire endormi** de 13 tient : 50 Mo stockés coûtent 0,01 $ par mois. Celui d'un titulaire actif se mesurera dans le relevé chiffré en C1.

## 2. Workflows

Sources : [limites](https://developers.cloudflare.com/workflows/reference/limits/), [prix](https://developers.cloudflare.com/workflows/reference/pricing/).

- 50 000 instances en cours par compte, 10 000 étapes par instance (jusqu'à 25 000), 1 Go d'état, une étape sans limite de durée murale.
- Inclus puis au-delà : 10 millions de requêtes puis 0,30 $ le million ; 30 millions de ms de calcul puis 0,02 $ le million de ms ; 500 000 étapes puis 0,80 $ les 100 000 ; 1 Go-mois de stockage puis 0,20 $ le Go-mois.
- **Aucune juridiction garantie.** L'état d'un Workflow est stocké par Cloudflare, sans promesse de lieu.

**Règle proposée** : un Workflow ne porte que des identifiants et des compteurs (titulaire, lot, page). Chaque étape demande à l'instance du titulaire, dans sa juridiction, de faire le travail et d'en garder le résultat. Le prototype fait déjà l'ingestion par les alarmes de l'instance ; Workflows ne vient qu'en renfort pour les grosses boîtes, à ces conditions.

## 3. Browser Rendering (pour C6)

Sources : [prix](https://developers.cloudflare.com/browser-rendering/pricing/), [limites](https://developers.cloudflare.com/browser-rendering/limits/). 10 heures incluses puis 0,09 $ l'heure ; 10 navigateurs en même temps inclus (en moyenne sur le mois) puis 2 $ par navigateur de plus ; 200 au plus par compte ; aucune juridiction garantie. Le choix de C6 (Cloudflare ou un navigateur à nous dans la zone) se fera sur ce point.

## 4. Les modèles maison, au jeton, dans l'UE

| Hébergeur | Lieu | Rien de gardé | Pas d'entraînement | Remarque |
|---|---|---|---|---|
| **Workers AI** (Cloudflare) | **non garanti** | oui | oui | gpt-oss-120b à 0,35 $ et 0,75 $ le million de jetons (entrée et sortie) |
| **OVHcloud AI Endpoints** | UE | oui (seule la facturation est gardée) | oui | API compatible OpenAI ; modèles et prix : non vérifiés |
| **IONOS AI Model Hub** | Allemagne | oui (rien sur disque, aucun journal du contenu) | oui | API, modèles et prix : non vérifiés |
| Mistral | EEE par défaut, transferts possibles selon les fonctions | seulement sur demande, accord non garanti | par défaut sur l'API payante, à confirmer | modèles Mistral seulement |
| Nebius | région non garantie (points d'accès publics) | à activer | oui | |
| Scaleway | non vérifié (pages refusées à la lecture) | non vérifié | non vérifié | |

Sources : [Workers AI, localisation](https://developers.cloudflare.com/data-localization/compatibility/), [Workers AI, données](https://developers.cloudflare.com/workers-ai/platform/data-usage/), [Workers AI, prix](https://developers.cloudflare.com/workers-ai/platform/pricing/), [OVHcloud](https://www.ovhcloud.com/en/public-cloud/ai-endpoints/), [IONOS](https://docs.ionos.com/cloud/ai/ai-model-hub/data-handling), [Mistral, lieu](https://help.mistral.ai/en/articles/347629), [Mistral, conservation](https://docs.mistral.ai/admin/monitor-comply/zero-data-retention), [Nebius](https://docs.tokenfactory.nebius.com/legal/legal-quick-guide).

**Proposition** : OVHcloud d'abord, IONOS en secours. Avant de choisir : le catalogue et les prix de chacun, l'essai de l'adaptateur « compatible OpenAI » du prototype (`clone/passerelle/src/maison.ts`) sur leur API, et le contrat de sous-traitance, signé avant le premier titulaire.

## 5. Claude, pour le texte pseudonymisé

| Voie | Lieu du traitement | Rien de gardé | Secours côté serveur (`fallbacks`) |
|---|---|---|---|
| API Anthropic directe | mondial, ou États-Unis garantis (au prix multiplié par 1,1) ; **pas d'UE** | zéro conservation possible, sauf certains modèles | oui (bêta) |
| AWS Bedrock, profil `eu` | UE | oui en mode `none`, sauf certains modèles qui exigent une revue de 30 jours par AWS | non |
| Google Vertex, multirégion `eu` | UE | non vérifié | non (le secours n'existe que sur l'offre de Google gérée par Anthropic, qui n'a pas d'UE) |

Sources : [Anthropic, résidence des données](https://platform.claude.com/docs/en/manage-claude/data-residency), [Bedrock, profils](https://docs.aws.amazon.com/bedrock/latest/userguide/inference-profiles-support.html), [Bedrock, conservation](https://docs.aws.amazon.com/bedrock/latest/userguide/data-retention.html), [Vertex](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/data-residency), [secours](https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback).

**Le secours `fallbacks`** que le prototype active ne joue que quand le modèle refuse pour une raison de sécurité, jamais sur une panne. Il rejoue la même requête sur un autre modèle, choisi par l'API ou parmi trois au plus que nous nommons. Il ne remplace donc pas un secours en cas de panne, qui reste à prévoir.

## 6. workerd, pour la zone Suisse

Sources : [schéma de configuration](https://github.com/cloudflare/workerd/blob/main/src/workerd/server/workerd.capnp), [README](https://github.com/cloudflare/workerd). Il fait tourner les Durable Objects avec SQLite, mais le stockage sur disque est marqué expérimental. Une grappe d'instances, avec une copie des objets dans un stockage objet, existe aussi en mode expérimental, sans retour d'usage en production. Et workerd n'est pas un bac à sable durci : Cloudflare conseille une machine virtuelle autour de lui pour tout code qui n'est pas de confiance. La zone Suisse sur workerd demande un vrai prototype quand ses titulaires la justifieront ; en attendant, l'UE avec l'accord du titulaire, comme le prévoit 13.

## À trancher par Julien

1. **Les questions de 13** (« Questions pour Julien »), la première en tête : le moteur en TypeScript, une instance par titulaire.
2. **L'hébergeur des modèles maison** en Europe : OVHcloud d'abord, IONOS en secours ?
3. **La voie de Claude** pour le texte pseudonymisé :
   - a. Bedrock ou Vertex en UE : le texte reste dans l'UE, comme 13 le demande, sans secours côté serveur dans les deux cas ;
   - b. l'API directe : le secours côté serveur, mais un traitement mondial. C'est un changement de la règle de 13 (« sans sortir de la région, ou refuse »), même si le texte est déjà pseudonymisé.
4. **Le secours de modèle** : un secours de panne par une seconde voie, et `fallbacks` seulement si la voie retenue l'offre ?
5. **La production de C1** : fermée, sur invitation, jusqu'à la version publique après C5 ?
