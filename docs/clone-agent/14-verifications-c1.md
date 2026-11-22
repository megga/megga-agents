# 14. Les vérifications avant C1

Écrit le 22.11.2026 (sous-lot C1.0). Ce fichier répond à « Ce qu'il faut vérifier en C1 » de [13-architecture-mondiale.md](13-architecture-mondiale.md), sur les pages officielles des fournisseurs lues ce jour. Les prix sont publics, hors remise, à revérifier avant la version publique.

## En bref

| Sujet | Résultat | Conséquence |
|---|---|---|
| Durable Objects | 10 Go par instance, nombre illimité, juridictions `eu` et `us` garanties | l'instance par titulaire tient, en Europe et aux États-Unis |
| Workflows | pas de juridiction garantie | aucun contenu dans un Workflow : il ne porte que des identifiants, le travail se fait dans l'instance |
| Browser Rendering | pas de juridiction garantie | à revoir en C6, pas un sujet de C1 |
| Workers AI | **pas de traitement garanti dans l'UE** | ne sert pas pour les modèles maison en Europe |
| Modèles maison en Europe | OVHcloud et IONOS : dans l'UE, rien de gardé, pas d'entraînement, API compatible OpenAI | l'adaptateur du prototype s'y branche tel quel |
| Claude en Europe | l'API directe n'a **pas d'option UE** ; AWS Bedrock et Google Vertex en ont une | la voie de Claude est à trancher (plus bas) |
| workerd (zone Suisse) | stockage sur disque encore expérimental, pas un bac à sable durci | la zone Suisse reste un lot à part, plus tard |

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

- **L'hibernation** : une instance endormie avec une connexion en direct n'est plus facturée en durée, à condition d'utiliser l'API d'hibernation des WebSocket. Le moteur doit l'utiliser partout.
- **Les juridictions** : `eu`, `us` et `fedramp`, imposées. Les indications de lieu (Europe de l'Ouest, Asie-Pacifique, Océanie...) ne sont qu'un souhait, sans garantie : c'est bien la phase 2 de 13.
- **R2 et D1** ont les mêmes trois juridictions, choisies à la création. Une page de Cloudflare dit encore le contraire pour D1 : l'annuaire se crée en `eu` et on vérifie sa juridiction après création.
- **Le coût de 13 tient** : 50 Mo stockés coûtent 0,01 $ par mois ; l'activité se mesurera dans le relevé chiffré dès C1.

## 2. Workflows

Sources : [limites](https://developers.cloudflare.com/workflows/reference/limits/), [prix](https://developers.cloudflare.com/workflows/reference/pricing/).

- 50 000 instances en cours par compte, 10 000 étapes par instance (jusqu'à 25 000), 1 Go d'état, une étape sans limite de durée murale.
- 10 millions de requêtes et 30 millions de ms de calcul inclus, puis 0,30 $ le million et 0,02 $ le million de ms.
- **Aucune juridiction garantie.** L'état d'un Workflow est stocké par Cloudflare, sans promesse de lieu.

**Règle retenue** : un Workflow ne porte que des identifiants et des compteurs (titulaire, lot, page). Chaque étape demande à l'instance du titulaire, dans sa juridiction, de faire le travail et d'en garder le résultat. Le prototype fait déjà l'ingestion par les alarmes de l'instance ; Workflows ne vient qu'en renfort pour les grosses boîtes, à ces conditions.

## 3. Browser Rendering (pour C6)

Source : [prix](https://developers.cloudflare.com/browser-rendering/pricing/). 0,09 $ l'heure de navigateur après 10 heures incluses, 200 navigateurs en même temps par compte, aucune juridiction garantie. Le choix de C6 (Cloudflare ou un navigateur à nous dans la zone) se fera sur ce point.

## 4. Les modèles maison, au jeton, dans l'UE

| Hébergeur | Lieu | Rien de gardé | Pas d'entraînement | Exemple de prix (entrée et sortie, au million de jetons) |
|---|---|---|---|---|
| **Workers AI** (Cloudflare) | **non garanti** | oui | oui | gpt-oss-120b : 0,35 $ et 0,75 $ |
| **OVHcloud AI Endpoints** | UE | oui (seule la facturation est gardée) | oui | gpt-oss-120b : 0,08 et 0,40, à revérifier |
| **IONOS AI Model Hub** | Allemagne | oui (rien sur disque, aucun journal du contenu) | oui | non publié sur la page lue |
| Mistral | EEE | seulement sur demande, accord non garanti | sur demande | Mistral Large : 0,5 $ et 1,5 $ |
| Nebius | région non garantie (points d'accès publics) | à activer | oui | non publié sur la page lue |
| Scaleway | pages refusées à la lecture | non vérifié | non vérifié | non vérifié |

Sources : [Workers AI, localisation](https://developers.cloudflare.com/data-localization/compatibility/), [Workers AI, données](https://developers.cloudflare.com/workers-ai/platform/data-usage/), [OVHcloud](https://www.ovhcloud.com/en/public-cloud/ai-endpoints/), [IONOS](https://docs.ionos.com/cloud/ai/ai-model-hub/data-handling), [Mistral](https://docs.mistral.ai/admin/monitor-comply/zero-data-retention), [Nebius](https://docs.tokenfactory.nebius.com/legal/legal-quick-guide).

**Proposition** : OVHcloud d'abord, IONOS en secours. Les deux proposent gpt-oss-120b, Llama 3.3 70B et des Qwen ; l'adaptateur « compatible OpenAI » du prototype (`clone/passerelle/src/maison.ts`) sert pour les deux. Le contrat de sous-traitance se signe avant le premier titulaire.

## 5. Claude, pour le texte pseudonymisé

| Voie | Traitement dans l'UE | Rien de gardé | Secours côté serveur (`fallbacks`) |
|---|---|---|---|
| API Anthropic directe | **non** : seulement mondial ou États-Unis | non conservé pour l'entraînement ; pas de garantie de lieu | oui (bêta) |
| AWS Bedrock, profil `eu` | oui, régions de l'UE seulement | oui en mode `none`, sauf certains modèles qui exigent une revue de 30 jours par AWS | non |
| Google Vertex, multirégion `eu` | oui | à vérifier sur la page de Google | oui (bêta, Claude géré par Anthropic chez Google) |

Sources : [Anthropic, résidence des données](https://platform.claude.com/docs/en/manage-claude/data-residency), [Bedrock](https://docs.aws.amazon.com/bedrock/latest/userguide/data-retention.html), [Vertex](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/data-residency), [secours](https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback).

**Le secours `fallbacks`** que le prototype active : il ne joue que quand le modèle refuse pour une raison de sécurité, jamais sur une panne. Il rejoue la même requête sur un autre modèle, choisi par l'API. Il ne remplace donc pas un secours en cas de panne, qui reste à prévoir.

## 6. workerd, pour la zone Suisse

Source : [schéma de configuration de workerd](https://github.com/cloudflare/workerd/blob/main/src/workerd/server/workerd.capnp). Il fait tourner les Durable Objects avec SQLite, mais le stockage sur disque est marqué expérimental, et workerd n'est pas un bac à sable durci : Cloudflare conseille une machine virtuelle autour de lui pour tout code qui n'est pas de confiance. Rien de documenté sur la réplication. La zone Suisse sur workerd demande un vrai prototype quand ses titulaires la justifieront ; en attendant, l'UE avec l'accord du titulaire, comme le prévoit 13.

## À trancher par Julien

1. **Le moteur du clone** en TypeScript, une instance par titulaire (13), plutôt qu'en Python dans des pools (09) ?
2. **L'hébergeur des modèles maison** en Europe : OVHcloud d'abord, IONOS en secours ?
3. **La voie de Claude** pour le texte pseudonymisé :
   - a. Bedrock ou Vertex en UE : le texte reste dans l'UE, mais sans le secours côté serveur sur Bedrock ;
   - b. l'API directe : le secours côté serveur, mais un traitement mondial (le texte est déjà pseudonymisé).
4. **Le secours de modèle** : garder `fallbacks` (refus de sécurité seulement) et ajouter un secours de panne par la seconde voie ?
5. **La production de C1** : fermée, sur invitation, jusqu'à la version publique après C5 ?
