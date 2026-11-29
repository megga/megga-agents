# 25. La page Utilisation

Demande de Julien (27.11.2026) : dans le logiciel du clone, une page **Utilisation** montre les crédits de la période, jour par jour, et ce qui les a dépensés, par application et par agent. Sa maquette est dans la toile du logiciel (Réglages, Utilisation), d'après l'idée de l'écran « Utilisation et facturation » de Grok, sans le copier : les visages des agents et les logos des applications font la légende, et la liste a sa hauteur fixe. Elle est à part de Forfait et crédits, pour qu'un titulaire qui utilise beaucoup d'applications ne fasse pas grandir la page de son offre.

## Ce que le clone garde

Chaque tâche garde **les applications qu'elle a utilisées** : la colonne `taches.services` (schéma en version 16), une liste JSON d'identifiants, sans aucun contenu. Une tâche naît avec une liste, vide le plus souvent ; `NULL` reste aux tâches d'avant ce suivi.

| Ce que la tâche fait | Identifiant noté |
|---|---|
| un outil des mails (chercher, lire, envoyer, archiver, étiqueter) | la boîte branchée : `gmail` ou `outlook` ; `demo` pour la boîte d'exemple |
| un outil de l'agenda (voir, créer, modifier, répondre) | `google_agenda` ou `outlook_agenda` ; `demo` pour la boîte d'exemple |
| un outil d'un service tiers | l'identifiant du service : un service du catalogue (`notion`), une application de Composio (`c-slack`) |
| un brouillon payant (au-delà des neuf offerts) | la boîte dont vient le mail, dès la naissance de la tâche |
| la mémoire, ou rien d'autre qu'une réponse | rien : la tâche compte pour « Conversations » |

L'application est notée quand la tâche s'en sert vraiment : une lecture faite, une action faite, une action proposée (elle attend dans À valider). Rien n'est noté pour un appel refusé (une entrée incomplète, une règle dure, une donnée sensible vers un outil tiers, une mémoire hors demande), observé (la pause), ni pour un échec (un agenda pas branché) ; ouvrir un service sans appeler ses outils ne note rien non plus. Une application n'est notée qu'une fois par tâche, dix au plus. L'export (`GET /export`) rend ces identifiants avec chaque tâche.

## La route

`GET /utilisation` (session du titulaire) :

| Champ | Contenu |
|---|---|
| `periode` | `debut`, `fin` (le dernier jour), `renouvellement` (le premier jour de la période suivante) et `aujourdhui` (le jour du titulaire, ramené dans la période), en AAAA-MM-JJ |
| `jauge` | la jauge du mois, telle que `GET /moi` la rend : `inclus`, `recharges`, `offerts` (les crédits du parrainage, docs/parrainage.md), `utilises`, `reste` |
| `jours` | les jours où des crédits ont été dépensés : `jour`, `credits`, `services` (la part de chaque application) et `agents` (la part de chaque agent) |
| `services` | les applications de la période, de la plus dépensière à la moins : `id`, `nom`, `credits`, et `logo` pour un service tiers |
| `agents` | les agents : aujourd'hui le clone seul (`clone`, son nom, ses crédits) ; vide sans tâche |

Les règles du calcul :

- **La période** est celle de la jauge, bornes en UTC : le mois calendaire aujourd'hui. Quand la période suivra la facture d'un abonné (PR #202, une clé « 2026-11-28 »), `bornes()` la lit déjà : le mois qui court depuis l'anniversaire du premier paiement, à la même heure, le jour ramené à la fin d'un mois plus court.
- **Les jours** sont ceux du fuseau du titulaire. Une tâche au bord de la période (un autre jour dans son fuseau) compte au jour le plus proche de la période : les jours de la page sont toujours ceux de la période.
- **Le partage** : une tâche qui a utilisé plusieurs applications partage ses crédits entre elles, à parts égales. Chaque jour, les arrondis vont aux plus grands restes ; à restes égaux, dans un ordre tiré du jour et de l'application, pour que ni la plus grosse part ni l'ordre alphabétique ne gagnent toujours. La somme des parts d'un jour est ses crédits suivis, le total d'une application est la somme de ses jours, et le même partage revient à chaque lecture.
- **Les tâches d'avant le suivi** (`services` à `NULL`) comptent dans les crédits de leur jour et pour l'agent, jamais pour une application.
- **Les tâches comptées** : celles de la période qui ont coûté des crédits (une tâche remboursée, ou gratuite, ne compte pas).
- **Les noms** : Gmail, Outlook, les agendas (les noms des comptes directs), « Boîte d'exemple », le nom gardé d'un service tiers, « Conversations ». Un service tiers retiré depuis prend le nom du catalogue, sinon son identifiant chez Composio, lisible (« Google Sheets »).

## Dans la console

La page `/clone/utilisation` (menu, avant Sécurité) : le chiffre du mois et sa jauge, le temps rendu (3 minutes par crédit, [10-tarifs.md](10-tarifs.md)), le renouvellement, les jours de la période, et la liste par application. Les crédits d'un jour sans application (les tâches d'avant le suivi) restent dans sa colonne, en gris neutre, sans ligne dans la liste. Le choix « Agents | Applications » n'apparaît qu'à partir de deux agents. Au-delà de sept applications, les six premières gardent leur couleur dans la jauge et les jours, les autres vont ensemble dans « Autres » ; la liste garde tout le monde et défile dans sa hauteur.
