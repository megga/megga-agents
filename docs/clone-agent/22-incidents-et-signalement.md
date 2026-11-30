# 22. La réponse aux incidents et le signalement des failles

Écrit le 26.11.2026, à la demande de Thomas, avant l'ouverture publique. [13-architecture-mondiale.md](13-architecture-mondiale.md) les veut « avant la version publique » : une procédure écrite et répétée, la notification à l'autorité sous 72 heures, l'information des titulaires concernés, et un programme de signalement des failles ([07-securite-conformite.md](07-securite-conformite.md)). Ce n'est pas un avis juridique : l'autorité compétente, les délais exacts et les textes à envoyer se fixent avec le juriste.

## 1. Ce qui est un incident

| Gravité | Exemples | Délai pour agir |
|---|---|---|
| **S1, critique** | des données d'un titulaire lues par un autre ou par un tiers ; une action faite hors de ce qu'il a permis, chez plusieurs titulaires ; une clé (zone, session, Google, Anthropic, Composio) exposée ; un contenu en clair parti vers un modèle extérieur | tout de suite, jour et nuit |
| **S2, grave** | une action hors permission chez un seul titulaire ; une faille signalée, exploitable, sans preuve d'exploitation ; une panne qui empêche l'effacement ou l'export | dans l'heure, en journée |
| **S3, à suivre** | un signal anormal sans dommage (fuites évitées en hausse, injections suspectées, refus de la passerelle) ; une faille mineure | dans la journée |

Dans le doute, la gravité la plus haute.

## 2. D'où vient l'alerte

- **Le relevé chiffré** (`GET /interne/releves`, des nombres, jamais de contenu) :
  - `fuites_evitees`, `identite_tue` (la passerelle) ;
  - `injections_suspectees`, `liens_inconnus`, `coherence_*`, `tiers_refus` (les gardes de C4) ;
  - `actions_incertaines`, `mails_incertains` ;
  - les canaris de [12-confidentialite.md](12-confidentialite.md).
- **Les journaux sans contenu** des Workers (`wrangler tail`) : la porte, la passerelle, le relais.
- **Un titulaire** : une action qu'il ne reconnaît pas dans son journal, une connexion qu'il n'a pas faite (`GET /connexions`).
- **Un signalement extérieur** (§ 7), un sous-traitant (Cloudflare, Anthropic, Composio, Google, Microsoft) qui notifie un incident chez lui.

## 3. Les premières 30 minutes : arrêter

Celui qui voit l'alerte prévient l'autre associé (Thomas, Julien), ouvre une note datée (heure par heure, ce qui est su, ce qui est fait) et arrête ce qui peut l'être. Arrêter d'abord, comprendre ensuite.

| Levier | Effet | Comment |
|---|---|---|
| **Couper un titulaire** | aucun modèle, aucune action, aucun envoi pour lui ; il est prévenu et ne peut pas relancer | `POST /interne/admin/couper` (clé d'administration) ; `relancer` pour lever |
| **Coupure générale** | la même chose pour tous les clones d'un coup ; les mails en attente d'envoi sont annulés ; lire, exporter et effacer restent possibles | `COUPURE_GENERALE` à `1` sur la porte (`wrangler secret put`, actif en quelques secondes) ; retirée, tout reprend dans l'heure |
| **Plus rien vers l'extérieur** | aucun appel aux modèles extérieurs ; tout reste sur les modèles maison | `PLAFOND_JOUR_ANTHROPIC` à `0` sur la passerelle |
| **Fermer les sessions** | d'un titulaire : `POST /interne/revoquer` (la console) ; de tous : changer `CLE_SESSION` | `secrets.sh`, docs/clone-agent/15 |
| **Changer une clé** | la clé de zone (réenveloppée sans perte, route d'administration) ; le secret du client Google, de l'application Microsoft, la clé de Composio, d'Anthropic | chez chaque fournisseur, puis `secrets.sh` |
| **Revenir en arrière** | la version d'avant de la porte, de la passerelle ou du relais | `wrangler rollback`, ou le workflow « déployer le clone » sur le commit d'avant |

Ne jamais effacer de journaux ni de données pendant un incident : ce sont les preuves.

## 4. Les 72 heures : comprendre, notifier

1. **Le périmètre** : quels titulaires, quelles données (classe A, B, C de 12), quelle période, quel chemin. Les instances sont isolées : un incident est d'abord celui d'un titulaire, sauf faille de la porte, de la passerelle, du relais ou d'une clé commune.
2. **Le risque pour les personnes** (les titulaires, et les tiers dont les mails sont lus) : faible, ou élevé (données de classe A, envoi au nom du titulaire, identifiants).
3. **La notification à l'autorité**, dans les 72 heures après en avoir eu connaissance, sauf si le risque est improbable :
   - pour l'Union européenne, le RGPD (article 33) ;
   - pour la Suisse, la nLPD (article 24, « dans les meilleurs délais ») ;
   - **l'autorité exacte et le formulaire sont à fixer avec le juriste avant l'ouverture** (avec le représentant dans l'Union si MEGGA n'y est pas établie).
   - Une notification incomplète vaut mieux qu'une notification tardive : elle se complète ensuite.
4. **L'information des titulaires** concernés, si le risque est élevé (RGPD, article 34) :
   - une notification dans l'app, et un courriel par la console ;
   - ce qui s'est passé, ce qui est touché, ce que MEGGA a fait, ce qu'il peut faire (changer un mot de passe, retirer un accès chez Google), à qui écrire ;
   - en mots simples, sans jargon et sans nom de modèle.
5. **Les sous-traitants**, selon leurs contrats, s'ils sont en cause ou touchés.
6. **Le registre des violations** (RGPD, article 33.5) : chaque incident y entre, même non notifié, avec les faits, les effets et les mesures. À tenir hors du dépôt public, avec les décisions du juriste.

## 5. Après : réparer, apprendre

- La cause corrigée, avec un essai qui l'aurait vue (le banc d'injections, le contrôleur de la semaine, les essais d'isolation).
- Un retour écrit sous deux semaines, sans chercher de coupable : la chronologie, ce qui a marché, ce qui a manqué, les actions et leur porteur.
- Les leviers du § 3 relevés après usage : tous levés, et seulement eux.

## 6. Répéter

- **Avant l'ouverture**, un exercice sur table, à deux, d'une heure. Deux scénarios :
  - « un mail piégé a fait partir des données d'un titulaire » ;
  - « la clé de session a fui ».
- **L'exercice suit la procédure** : chaque levier du § 3 est essayé en préproduction (la coupure générale comprise), la notification est rédigée, l'heure est notée.
- **Ensuite, chaque trimestre**, et après chaque changement d'un levier.

## 7. Le programme de signalement des failles

Une page publique (à créer, `SECURITE_POLITIQUE`) et le fichier `/.well-known/security.txt` de la porte (RFC 9116, servi dès que `SECURITE_CONTACT` est posé ; jamais un contact inventé).

- **Le périmètre** :
  - la porte du clone et la console de MEGGA, avec un compte que le chercheur a créé lui-même ;
  - hors périmètre : le déni de service, l'ingénierie sociale, l'accès physique, les services des sous-traitants (à leur signaler directement), le spam, les rapports d'outils automatiques sans preuve.
- **Les règles** :
  - ne lire ni modifier que ses propres données ;
  - s'arrêter dès qu'une donnée d'un autre apparaît, et la signaler sans la garder ;
  - ne rien rendre public avant la correction, ou 90 jours.
- **L'engagement de MEGGA** :
  - aucune poursuite pour une recherche faite de bonne foi dans ces règles ;
  - un accusé de réception sous 3 jours ouvrés ;
  - une première évaluation sous 10 jours ;
  - une correction visée sous 7 jours pour une faille critique, 30 pour une grave, 90 pour les autres ;
  - des nouvelles à chaque étape.
- **Pas de prime** au lancement : un remerciement public, si le chercheur le souhaite. Une prime viendra avec la phase 1 de 13, avec le test d'intrusion.

## 8. À poser avant l'ouverture

| Quoi | Qui | État |
|---|---|---|
| L'adresse du signalement, puis `SECURITE_CONTACT` sur la porte | Julien | fait (`mailto:support@megga.ai`, Q5 de l'audit, `clone/wrangler.jsonc`) |
| La page publique de la politique (§ 7), puis `SECURITE_POLITIQUE` | Thomas | à faire |
| L'autorité, le représentant dans l'Union, le formulaire, les textes types (§ 4) | le juriste | à faire |
| Les numéros d'astreinte des deux associés, hors du dépôt | Thomas, Julien | à faire |
| Le registre des violations, hors du dépôt | Thomas | à faire |
| L'exercice sur table (§ 6) | Thomas, Julien | à faire |
| La coupure générale | le code | fait (`COUPURE_GENERALE`, `clone/test/coupure-generale.test.ts`) |
| security.txt | le code | fait (servi dès que le contact est posé) |

**Avant de publier la page du § 7 ou toute autre page sur le clone** : la question du brevet. Une page de sécurité ne décrit pas le clone ; garder ce principe.
