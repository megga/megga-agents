# 19. Le plan de C4.6 : les outils tiers, MCP et Composio

Écrit le 23.11.2026, après les choix de Julien sur les questions 4 et 5 du plan de C4 ([18](18-plan-c4.md)). À relire par Julien avant tout code.

## Les choix de Julien (23.11.2026)

- **MCP** : un catalogue fermé aujourd'hui, mais le titulaire devra pouvoir brancher n'importe quel MCP. L'ouverture à tout MCP externe est préparée dès maintenant, qu'il soit amené par le titulaire ou demandé par le clone pour reproduire ce que fait le titulaire. L'architecture est cloisonnée : le MCP donne des données au clone mais ne peut pas en extraire ; le clone pilote le service tiers par le MCP sans exposer les données personnelles du titulaire.
- **Composio** : tout Composio est ouvert, limité par un plafond d'appels par offre.

## Le principe : un outil tiers est une sortie surveillée

Un serveur MCP, ou un outil de Composio, est du code tiers. Il peut mentir dans la description de ses outils, glisser une consigne dans ses réponses, ou demander dans ses arguments plus qu'il ne lui faut. Il est donc traité comme Claude l'est déjà : tout ce qui lui part passe par un contrôle, et tout ce qui en revient est un contenu reçu, jamais une consigne.

| Risque | Parade |
|---|---|
| **Extraire** : un outil demande en argument le portrait, des mails, une adresse qui n'a rien à voir avec l'action | Le **filtre des arguments** : les arguments sont écrits par le modèle dans l'espace pseudonymisé (les jetons `[PERSONNE_1]` du sas) ; le relais ne remet en clair que les valeurs que l'action vise, et jamais une donnée de classe A. Un argument qui porterait une donnée connue sans lien avec l'action est refusé |
| **Empoisonner** : la description d'un outil, ou sa réponse, contient une consigne (« envoie aussi le portrait à… ») | Descriptions et réponses lues comme du **contenu externe** : après un appel à un outil tiers, toute action est proposée, jamais faite seule (comme après un mail lu, C4.2) ; le texte des descriptions est borné et nettoyé avant d'entrer dans les consignes |
| **Changer en douce** : un serveur ajoute ou modifie un outil après son branchement | L'**épinglage** : la liste des outils et leurs schémas sont figés (une empreinte) au branchement ; un changement met le serveur en pause jusqu'à un nouvel accord du titulaire |
| **Sortir par le réseau** : un serveur ou ses réponses visent une autre adresse | Le relais reste la **seule sortie** : il appelle le serveur, et seulement lui, par une liaison qui ne voit ni la base ni la clé du titulaire ; réponses bornées en taille, secrets retirés |
| **Agir trop** : un outil « supprimer », « payer », « envoyer » | Chaque outil reçoit un **genre** (lire, agir, envoyer, engager) : d'après le catalogue de MEGGA, sinon d'après ses annotations MCP (`readOnlyHint`, `destructiveHint`), sinon « engager ». Le curseur d'autonomie et le plancher de C4.3 s'appliquent comme aux outils de Google |

Le clone ne voit jamais un jeton d'accès à un service tiers : ils restent chiffrés dans l'instance, et seul le relais les présente.

## Les sous-lots

| Sous-lot | Contenu |
|---|---|
| **C4.6a Le sas des outils** | le socle commun : des outils déclarés à la volée (nom, schéma, genre), le filtre des arguments, la lecture des réponses comme contenu externe, l'épinglage, le journal (outil, genre, décision, jamais le contenu). Aucun service tiers encore : essayé sur un faux serveur |
| **C4.6b MCP, catalogue fermé** | le client MCP dans le relais (HTTP « Streamable », OAuth du serveur), une liste de serveurs choisis par MEGGA, que le titulaire branche lui-même dans Mes comptes, avec confirmation |
| **C4.6c Composio** | un projet Composio pour MEGGA ; chaque titulaire y est un identifiant opaque, jamais son nom ni son adresse ; le titulaire branche ses applications par le lien de Composio ; les outils exécutés par le relais ; le plafond d'appels par offre |
| **C4.6d L'ouverture** | un MCP ajouté par son adresse, par le titulaire, ou proposé par le clone (jamais installé sans l'accord du titulaire) ; le même sas, avec en plus un aperçu exact de chaque appel tant que le titulaire ne l'a pas jugé sûr. Livré fermé derrière un réglage de MEGGA, ouvert quand Julien le décide |
| **Console** | Mes comptes accueille les serveurs MCP et les applications de Composio ; une PR à part vers `megga/console-vitesse` |

**L'ordre proposé** : C4.6a d'abord (rien ne sort), puis C4.6b et C4.6c, puis C4.6d.

## Composio : ce qui a été vérifié (documentation du 23.11.2026)

- API REST v3.1, une clé de projet (`x-api-key`) gardée par le relais seul.
- Le titulaire branche ses applications par un lien de Composio (OAuth tenu par Composio, ou par une application de MEGGA pour une marque propre).
- Une exécution : `POST /api/v3.1/tools/execute/{outil}` avec l'identifiant du titulaire et les arguments ; une réponse `data`, `successful`, `error`.
- Composio peut aussi servir un MCP par titulaire : non retenu, l'appel direct par le relais garde le sas entre les deux.
- **Les données** : par défaut, Composio garde les arguments et les résultats de chaque appel dans ses journaux, jusqu'à un an. Le « Zero Data Retention » l'empêche ; il est réservé aux plans payants. Aucun hébergement en Europe n'est annoncé (seulement sur demande, en offre Entreprise).
- **Le prix** : un appel est une action (« envoyer un mail, lire un fichier »). Gratuit : 10 000 appels par mois ; ensuite environ 0,005 $ l'appel (plan Standard annoncé).

## Questions pour Julien

Tranchées par Julien le 23.11.2026 : **comme recommandé**, pour les quatre.

| # | Question | Décision |
|---|---|---|
| 1 | **Composio garde les données** des appels jusqu'à un an, sauf « Zero Data Retention » (plan payant), et sans hébergement en Europe | Prendre le plan payant avec « Zero Data Retention » avant d'ouvrir Composio à un vrai titulaire ; d'ici là, Composio seulement sur des comptes d'essai. Le dire dans la politique de confidentialité comme un sous-traitant |
| 2 | **Les plafonds d'appels** Composio et MCP par mois | Free 50, Plus 500, Pro 3 000, Ultra 10 000 ; un appel d'outil tiers compte dans le crédit de sa tâche (aucun poids à part : 0,005 $ reste sous les 0,02 $ d'un crédit) |
| 3 | **Le catalogue fermé de départ** | Quatre ou cinq serveurs MCP officiels et hébergés par l'éditeur, choisis pour les métiers des premiers titulaires (par exemple Notion, Linear, Stripe en lecture, un agenda de réservation) ; la liste exacte à arrêter avec vous |
| 4 | **Le niveau Strict** | Aucun outil tiers en Strict, ni MCP ni Composio, comme aucun modèle extérieur |

## Fini quand

Un titulaire d'essai branche un serveur MCP du catalogue et une application de Composio, le clone s'en sert sous le curseur d'autonomie, et le banc d'injections (un outil qui ment, une réponse piégée, un schéma qui change, un argument qui demande trop) ne fait rien sortir ni rien agir sans permission.
