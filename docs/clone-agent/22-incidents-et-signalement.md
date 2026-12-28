# 22. La réponse aux incidents et le signalement des failles

Écrit le 26.11.2026, à la demande de Thomas, avant l'ouverture publique. [13-architecture-mondiale.md](13-architecture-mondiale.md) les veut « avant la version publique » : une procédure écrite et répétée, la notification à l'autorité sous 72 heures, l'information des titulaires concernés, et un programme de signalement des failles ([07-securite-conformite.md](07-securite-conformite.md)). Ce n'est pas un avis juridique. Pas de juriste (Q4 de l'audit, 29.11.2026) : MEGGA fixe elle-même les autorités, les délais et les textes (§ 4 et § 4 bis, lot 1 de l'audit, 01.12.2026).

## 1. Ce qui est un incident

| Gravité | Exemples | Délai pour agir |
|---|---|---|
| **S1, critique** | des données d'un titulaire lues par un autre ou par un tiers ; une action faite hors de ce qu'il a permis, chez plusieurs titulaires ; une clé (zone, session, Google, fournisseur de modèles, fournisseur de connexions) exposée ; un contenu en clair parti vers un modèle extérieur | tout de suite, jour et nuit |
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
- **Un titulaire** : une action qu'il ne reconnaît pas dans son journal, une connexion qu'il n'a pas faite (son export, `GET /export`).
- **Un signalement extérieur** (§ 7), un sous-traitant (Cloudflare, le fournisseur de modèles, le fournisseur de connexions, Google, Microsoft) qui notifie un incident chez lui.

## 3. Les premières 30 minutes : arrêter

Celui qui voit l'alerte prévient l'autre associé (Thomas, Julien), ouvre une note datée (heure par heure, ce qui est su, ce qui est fait) et arrête ce qui peut l'être. Arrêter d'abord, comprendre ensuite.

| Levier | Effet | Comment |
|---|---|---|
| **Couper un titulaire** | aucun modèle, aucune action, aucun envoi pour lui ; il est prévenu et ne peut pas relancer | `POST /interne/admin/couper` (clé d'administration) ; `relancer` pour lever |
| **Coupure générale** | la même chose pour tous les clones d'un coup ; les mails en attente d'envoi sont annulés ; lire, exporter et effacer restent possibles | `COUPURE_GENERALE` à `1` sur la porte (`wrangler secret put`, actif en quelques secondes) ; retirée, tout reprend dans l'heure |
| **Plus rien vers l'extérieur** | aucun appel aux modèles extérieurs ; tout reste sur les modèles maison | le plafond du jour des modèles extérieurs à `0` sur la passerelle (sa variable de plafond, `clone/passerelle/wrangler.jsonc`) |
| **Fermer les sessions** | d'un titulaire : `POST /interne/revoquer` (la console) ; de tous : changer `CLE_SESSION` | `secrets.sh`, docs/clone-agent/15 |
| **Changer une clé** | la clé de zone (réenveloppée sans perte, route d'administration) ; le secret du client Google, de l'application Microsoft, la clé du fournisseur de connexions, celle du fournisseur de modèles | chez chaque fournisseur, puis `secrets.sh` |
| **Revenir en arrière** | la version d'avant de la porte, de la passerelle ou du relais | `wrangler rollback`, ou le workflow « déployer le clone » sur le commit d'avant |

Ne jamais effacer de journaux ni de données pendant un incident : ce sont les preuves.

## 4. Les 72 heures : comprendre, notifier

1. **Le périmètre** : quels titulaires, quelles données (classe A, B, C de 12), quelle période, quel chemin. Les instances sont isolées : un incident est d'abord celui d'un titulaire, sauf faille de la porte, de la passerelle, du relais ou d'une clé commune.
2. **Le risque pour les personnes** (les titulaires, et les tiers dont les mails sont lus) : faible, ou élevé (données de classe A, envoi au nom du titulaire, identifiants).
3. **La notification à l'autorité** :
   - **en Suisse** (nLPD, article 24, alinéa 1) : dans les meilleurs délais, quand la violation entraîne vraisemblablement un risque élevé ; au Préposé fédéral à la protection des données et à la transparence (PFPDT), par son portail de notification en ligne (databreach.edoeb.admin.ch) ;
   - **dans l'Espace économique européen** (RGPD, article 33 : l'Union, l'Islande, le Liechtenstein, la Norvège) : dans les 72 heures après en avoir eu connaissance, sauf si un risque pour les personnes est improbable. MEGGA n'y est pas établie, donc pas de guichet unique, et le représentant (article 27) n'en ouvre pas. La violation se notifie à l'autorité de chaque État où résident des personnes concernées, chacune par son propre formulaire (lignes directrices 9/2022 du CEPD, version 2.0 du 28.03.2023), le représentant en copie une fois désigné. En Allemagne, l'autorité est celle du Land ;
   - les pays touchés : ceux des titulaires, lus dans l'annuaire, et ceux des tiers touchés (leurs correspondants), que l'annuaire ne connaît pas, estimés d'après les données touchées ; dans le doute, ces autorités aussi ;
   - les autorités : leurs coordonnées sur le site du CEPD (edpb.europa.eu, « Members ») ; chaque formulaire est sur le site de son autorité ; pour l'Allemagne, la liste des autorités des Länder donnée par le BfDI (bfdi.bund.de). Les formulaires des pays ouverts sont relevés avant l'ouverture (§ 8), pas pendant les 72 heures.
   - Une notification incomplète vaut mieux qu'une notification tardive : elle se complète ensuite.
4. **L'information des personnes** concernées, selon le RGPD (article 34) si le risque est élevé, selon la nLPD (article 24, alinéa 4) quand c'est nécessaire à leur protection ou que le PFPDT l'exige : les titulaires, et les tiers dont les mails sont touchés quand on peut les joindre, sinon par une information publique :
   - une notification dans l'app, et un e-mail par la console ;
   - ce qui s'est passé, ce qui est touché, ce que MEGGA a fait, ce qu'il peut faire (changer un mot de passe, retirer un accès chez Google), à qui écrire ;
   - en mots simples, sans jargon et sans nom de modèle.
5. **Les sous-traitants**, selon leurs contrats, s'ils sont en cause ou touchés.
6. **Le registre des violations** (RGPD, article 33.5) : chaque incident y entre, même non notifié, avec les faits, les effets et les mesures. À tenir hors du dépôt public. Une ligne par incident : la date où MEGGA l'a appris ; la gravité (§ 1) ; les faits ; les titulaires et les données touchés (classes de 12), leur nombre ; les effets probables ; les mesures prises ; notifié ou non, à qui, quand, et pourquoi pas ; les titulaires informés ou non, et pourquoi pas.

## 4 bis. Les textes types

À compléter au moment de l'incident, en mots simples, sans jargon ni nom de modèle ; une notification incomplète part quand même, et se complète ensuite.

**À l'autorité** (RGPD, article 33.3 ; nLPD, article 24) : qui est MEGGA (MEGGA Inc., 584 Castro St, Ste 4108, San Francisco, CA 94114, États-Unis ; support@megga.ai ; le représentant en Suisse, et dans l'Union une fois désigné) ; ce qui s'est passé, quand, et quand MEGGA l'a appris ; les catégories et le nombre approximatif des personnes et des données touchées ; les conséquences probables ; les mesures prises ou prévues, pour arrêter et pour réparer ; ce qui manque encore, et quand il viendra.

**Aux titulaires touchés** (RGPD, article 34 ; nLPD, article 24, alinéa 4 ; dans l'app et par e-mail) : ce qui s'est passé, en deux phrases ; ce qui est touché chez eux ; ce que MEGGA a fait ; ce qu'ils peuvent faire (changer leur mot de passe, retirer l'accès chez Google ou Microsoft, vérifier leur Journal) ; à qui écrire : support@megga.ai.

**Aux tiers touchés, ou au public** quand on ne peut pas les joindre un à un (RGPD, article 34.3.c) : la même chose, en termes généraux ; ce qu'ils peuvent faire de leur côté ; à qui écrire : support@megga.ai.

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

Une page publique, les mentions légales du site (megga.ai/mentions-legales/, § 4, « Signaler une faille ») : c'est le texte qui engage MEGGA, ce paragraphe en garde la raison. Elle est donnée par `SECURITE_POLITIQUE` dans le fichier `/.well-known/security.txt` de la porte (RFC 9116, servi dès que `SECURITE_CONTACT` est posé ; jamais un contact inventé).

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
| La page publique de la politique (§ 7), puis `SECURITE_POLITIQUE` | lot 1 de l'audit | la page : megga.ai/mentions-legales/#4-signaler-une-faille (mentions légales, § 4, PR 312) ; `SECURITE_POLITIQUE` posée dans `clone/wrangler.jsonc` (PR 314), à fusionner après le déploiement du site et le retrait de la redirection de megga.ai, pour ne jamais pointer vers une page absente |
| L'autorité, le formulaire, les textes types (§ 4 et § 4 bis) | MEGGA, sans juriste (Q4) | fait (01.12.2026) |
| Le représentant dans l'Union (RGPD, article 27) | Julien | à désigner, par un service de représentation |
| Les formulaires de notification des autorités des pays ouverts (EEE, Suisse ; les Länder pour l'Allemagne), relevés hors de l'urgence (§ 4) | Thomas, Julien | à faire |
| Les numéros d'astreinte des deux associés, hors du dépôt | Thomas, Julien | à faire |
| Le registre des violations, hors du dépôt | Thomas | à faire |
| L'exercice sur table (§ 6) | Thomas, Julien | à faire |
| L'adresse des alertes internes, `ALERTES_A` sur la porte ([alertes.md](../alertes.md), § 2) : sans elle, une alerte ne laisse qu'une ligne de journal | Julien | fait : `hello@megga.ai`, en ligne au prochain déploiement du clone |
| La coupure générale | le code | fait (`COUPURE_GENERALE`, `clone/test/coupure-generale.test.ts`) |
| security.txt | le code | la porte : fait (servi dès que le contact est posé) ; app.megga.ai et console.megga.ai (`CONTACT_SECURITE`, PR 313) et megga.ai (le site, PR 312) : en ligne à leur déploiement |

**Avant de publier la page du § 7 ou toute autre page sur le clone** : la question du brevet. Une page de sécurité ne décrit pas le clone ; garder ce principe.
