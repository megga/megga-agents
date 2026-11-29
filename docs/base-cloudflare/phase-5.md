# Phase 5 : l'atelier, compte rendu

29.11.2026. Plan : [README.md](README.md), sections 6.4 et 7 ; ADR-019 et 020. Prompt : [prompt.md](prompt.md). Déroulé : [deroules.md](deroules.md), 12. Rien n'est fusionné ni déployé. Aucun accès à Neon, pas même en lecture : « Neon » est ici un Postgres local. Le banc n'est pas touché (la session de R45 l'emploie).

**État : l'atelier sur l'option B est construit et essayé en local, sur les deux moteurs, avec le vrai Litestream, de bout en bout** : la migration depuis « Neon », le rattrapage des événements de Stripe, un événement acquitté seulement après sa recopie, la restauration depuis un export, le retour arrière, sans écart (2.2). Trois relectures indépendantes ont trouvé cinq constats importants : quatre sont corrigés, le cinquième est écrit (R53, question 24). L'essai sur le banc et la migration en production attendent l'accord de Julien (section 6). Les critères de sortie de la phase demandent la production : ils ne sont pas tenus (section 4).

## 1. Ce qui est fait

| Fichier | Rôle |
|---|---|
| `atelier/evenements.py` (nouveau) | le registre des événements de Stripe (`megga_stripe_evenements`) : chacun traité une seule fois, par son identifiant ; le repère du premier démarrage ; d'où reprendre le rattrapage ; la purge après 35 jours (le dernier traité reste) |
| `atelier/routes_stripe.py` | un événement acquitté seulement après sa recopie confirmée, et ce qui sort de l'atelier (les e-mails du parrainage, l'annulation d'un second abonnement) seulement après elle ; le rattrapage au démarrage (`GET /v1/events`), un seul à la fois, un événement que l'atelier ne sait pas appliquer sauté et nommé ; la route qui attend le rattrapage (8 s au plus, sinon 503) ; son état (`GET /atelier/stripe/rattrapage`, MEGGA) ; un second abonnement rejugé ; les recharges qui attendent le rattrapage ; l'abonnement d'une facture lu sous ses deux formes (avant et depuis la version 2025-03-31.basil de l'API) |
| `atelier/forfaits.py` | le garde du statut (`statut_quand`, l'heure du geste de MEGGA comprise) ; `recharger(avec=)` marque les e-mails dus dans la transaction du crédit |
| `atelier/parrainage.py` | les e-mails dus (`a_prevenir`, trois bits) : relevés avant la confirmation, pris un par un, retirés seulement après un envoi réussi ; le code du filleul écrit avant la confirmation ; le texte annonce le crédit donné |
| `atelier/stripe.py` | la liste des événements, par pages, du plus ancien au plus récent ; l'adresse de l'API remplaçable pour les essais, seulement vers ce poste |
| `atelier/app.py`, `atelier/routes_parrainage.py` | le propriétaire « megga » (l'atelier refuse la base d'un autre) ; le rattrapage lancé au démarrage, son état dans `/sante` ; `/interne/exporter` (le jeton interne) ; l'e-mail d'inscription du parrainage après la recopie |
| `atelier/tables.py` (nouveau) | les tables de l'atelier, créées par leur propre code |
| `noyau/stockage.py` | l'import crée les tables d'un autre code quand l'export les nomme (`TABLES_D_AILLEURS`), seulement dans une base qui garde ce propriétaire, ou vide et sans propriétaire ; le propriétaire jugé avant les tables ; une ligne refusée par la base cible nomme sa table |
| `noyau/migration.py` | la copie exige que la base Neon garde ce propriétaire, comme le retour |
| `porte/src/agent.js` | l'atelier emprunte à `AgentClient` les outils de la base (14 méthodes, `OUTILS_DE_LA_BASE`) ; son alarme (un export dû, les lignées abandonnées, une passe par heure sur Neon après une copie ratée), reposée à chaque requête ; le redémarrage différé et ses gardes, rejouées quand il sert ; un export compte comme une requête en cours ; `DATABASE_URL_NEON` posable ; le jeton interne |
| `porte/src/index.js` | les routes `…/atelier/base/*` (ni activer, ni effacer, ni l'exercice) ; la liste de ses exports |
| `scripts/droits_neon.py` | `recharges_en_double` pour la base de l'atelier (une lecture, avant le gel) |
| `scripts/suivre_migration.py` | « atelier » se lit sur `/admin/atelier/base` |
| `tests/test_atelier_base.py` (nouveau), `porte/test/atelier-base.test.js` (nouveau), `tests/test_migration.py`, `tests/test_stripe.py`, `tests/test_parrainage.py`, `porte/test/*.test.js`, `porte/test/outils/serveur-reserve.js` | les essais (section 2) |
| `docs/base-cloudflare/README.md` | 1.2, 5.5, 6.4, ADR-012 (l'atelier reçoit les routes), ADR-019 et 020, R47 à R55, questions 21 à 24, l'historique |
| `docs/base-cloudflare/deroules.md` | le déroulé 12 : migrer l'atelier, et le retour arrière |
| `docs/base-cloudflare/mesures/atelier-locale-2026-11-29.json` | les mesures de l'essai de bout en bout |

Commits sur `megga/base-phase-5-atelier` (base : `main` à `f2755324`) : `d1f75a5a` (le code et les essais), `85369782` (l'atelier emprunte les outils au lieu de les déplacer, la correction de R46 touchant ces lignes ; le journal de pilotage suit l'atelier), `f0d80a3a` (un seul rattrapage à la fois, la route d'état, le plan, le déroulé 12), puis la ronde des relectures (5.2).

## 2. Mesuré

Lieu : le Mac de développement (Apple M, macOS), Python 3.12.13, Node 26.13.0, Litestream 0.5.18 (`litestream-0.5.18-darwin-arm64.tar.gz`, SHA-256 `6d3e0875e5416628ef3d274e8f7bb0ecc2a19cbbe76b9ba43efe9901d82a5c84`, vérifié avant emploi), Postgres 17.12 local (Docker) à la place de Neon, une base neuve par passage. Date : 29.11.2026.

### 2.1 Chaque défaut, rouge d'abord

- Sur `f2755324` : 28 essais Python sur 30, et 5 de la porte sur 6, rouges, chacun pour sa raison. Par exemple : « table absente de la base cible : megga_abonnements » (la copie de l'atelier) ; aucun propriétaire gardé ; un statut plus ancien qui écrase un plus récent (`'retard' == 'actif'`) ; deux annulations d'un second abonnement ; un e-mail du parrainage parti avant la recopie confirmée ; aucun rattrapage (`[] == ['in_r1']`) ; les routes de la base de l'atelier en 404.
- Ma relecture, avant les relectures indépendantes : quatre défauts, chacun rouge avant (deux relevés des e-mails qui se croisent ; une clé de Stripe sans droit sur les événements fermait la route ; deux rattrapages ensemble annulaient deux fois ; le journal de pilotage aveugle sur l'atelier).
- La ronde des relectures (5.2) : 20 essais Python rouges sur le code d'avant leur correction, chacun pour sa raison ; 6 de la porte rouges sur `f0d80a3a` (l'emprunt : 15 méthodes au lieu de 14 ; le redémarrage différé : 3 signaux au service au lieu de 2 ; l'export pas compté en cours ; « aucun secret reconnu » pour `DATABASE_URL_NEON` ; l'alarme jamais reposée ; « une passe par heure, pas toutes les 4 minutes ») ; puis la copie d'une base Neon sans propriétaire, ou d'un autre (2 essais : « DID NOT RAISE », et un refus venu trop tard, de l'import) ; une facture sous la version basil (ses deux moitiés : le statut changé par la facture d'un autre abonnement, `'retard' == 'essai'`, et aucune récompense, `{} == {…}`) ; les doublons de recharge (`KeyError: 'recharges_en_double'`).
- L'essai de la phase 3 (`test_sous_l_option_b_un_evenement_n_est_acquitte_qu_apres_sa_recopie`) passait pour une autre raison : ses 503 venaient de la route encore fermée (« rattrapage des événements en cours »), pas de la recopie. Il attend désormais la fin du rattrapage et vérifie la raison ; sans cette attente, il échoue.

### 2.2 L'essai de bout en bout

`tests/test_atelier_base.py::test_l_atelier_de_bout_en_bout` : le vrai atelier (`noyau.amorce`, service « atelier »), la vraie réserve (Node), le vrai Litestream, Postgres local pour « Neon », un faux Stripe derrière un vrai serveur HTTP (`MEGGA_STRIPE_API`), une fausse porte en https (un certificat auto-signé). Commande :

```bash
MEGGA_LITESTREAM_ESSAI=<binaire> TEST_POSTGRES_URL=<base neuve> MEGGA_ATELIER_SORTIE=<fichier> .venv/bin/python -m pytest -q tests/test_atelier_base.py -k bout_en_bout
```

38,5 s en tout. Mesures ([mesures/atelier-locale-2026-11-29.json](mesures/atelier-locale-2026-11-29.json)) :

| Étape | Mesure |
|---|---|
| sur « Neon » : deux clients, un parrainage, des paiements ; chaque événement au registre | le propriétaire « megga » posé |
| pendant le gel, Stripe crée un événement que l'atelier ne reçoit pas (une recharge payée) | |
| la migration : refusée tant que la base peut écrire ; puis la copie et la vérification après une vraie restauration | 3,51 s de la demande à la bascule ; copie 2,0 s, vérification 1,5 s ; 17 tables, 17 lignes, 17 comparées à chaque étape ; 0 écart |
| le démarrage sur l'option B et le rattrapage | 1,26 s ; Stripe rend 3 événements, 1 traité (celui du gel), avant l'ouverture de la route |
| R2 retenu 12 s : un événement de Stripe reçoit 503, aucun e-mail | revenu 12,0 s après, en 2 relivraisons ; les deux e-mails du parrainage partent alors, une seule fois |
| un 200, puis une panne brutale tout de suite | rien de perdu (probable, pas certain : Litestream peut avoir recopié dans la seconde) |
| l'export chiffré de l'atelier | 2 828 octets, rangé sous `quotidien/atelier/megga/` |
| une recharge payée après l'export, puis la restauration depuis l'export (le service des clients) | service 1,1 s ; 2,42 s de la demande à la route ouverte ; la base à l'état de l'export, puis la recharge rendue par le rattrapage (4 relus, 1 traité) ; aucun e-mail de nouveau |
| le retour arrière : refusé tant que la base est en lecture seule ; puis tout revient sur « Neon » | 2,23 s ; 26 lignes comparées, 0 écart ; sur « Neon », 4 événements relus, 0 retraité ; un événement relivré n'est pas retraité |
| les journaux | ni l'adresse, ni le rôle, ni le mot de passe de « Neon », ni la clé de Stripe |

Un passage sur quatre échouait avant que l'essai relivre comme Stripe : après une confirmation expirée (R2 retenu), la suivante échoue encore environ 12 s (R50). L'essai relivre désormais pendant 120 s au plus ; mesuré : 12 s, 2 relivraisons.

### 2.3 Les suites

À compléter avant le commit final : SQLite avec Litestream, Postgres (une base neuve), la porte.

## 3. Estimé et à vérifier

- **La durée de la migration de l'atelier en production** : la base `megga_atelier` n'a jamais été lue (pas même sa taille). En local, 3,5 s pour 17 lignes ; sur le banc, une cellule de client a demandé 167,9 s de la demande à la bascule, surtout des démarrages de conteneurs ([phase-4.md](phase-4.md), 2.5). Estimé : quelques minutes de gel. À mesurer sur le banc (question 21).
- **Le vrai Stripe** : le faux Stripe imite `GET /v1/events` d'après sa documentation (les plus récents d'abord, `created[gte]`, `types[]`, `starting_after`) ; à vérifier contre le mode test de Stripe sur le banc. La version d'API du compte et du point d'accès, et les droits de la clé : question 23.
- **Le premier démarrage sur `megga_atelier`** : ce qu'il écrit (R52) est essayé sur une base faite par l'ancien code (`test_une_base_d_atelier_d_avant_la_phase_5_se_met_a_jour_au_demarrage`), jamais sur la vraie.
- **La vraie plateforme** : rien de cette phase n'y a tourné ; après les essais de R45 et la correction de R46 (question 21).
- **Le coût** : un appel `GET /v1/events` à chaque démarrage de l'atelier (des pages de 100) ; négligeable estimé.

## 4. Les critères de sortie (plan, section 7)

| Critère | État |
|---|---|
| Livrable : l'atelier sur l'option B, avec Stripe confirmé et rattrapé | construit et essayé en local, sur les deux moteurs, de bout en bout ; pas sur le banc, pas en production |
| 14 jours sans incident | non tenu : rien en production |
| Pilotage et abonnements inchangés | tenu en local (les essais de l'atelier, d'avant et nouveaux, passent sur les deux moteurs) ; en production, non tenu |

## 5. Les risques et les relectures

### 5.1 Les relectures indépendantes

Trois relectures indépendantes, sur `d1f75a5a`, puis sur `85369782` et `f0d80a3a` : Stripe et le parrainage ; la porte ; l'import et la migration. Aucun constat grave. Chaque correction a son essai, rouge sur le code d'avant (2.1).

| Constat | Gravité | Suite |
|---|---|---|
| Un événement que l'atelier ne sait pas appliquer arrêtait le rattrapage, et la route de Stripe restait fermée pour tous (jusqu'à 30 jours) | important | corrigé : sauté, jamais noté (retenté), nommé dans l'état du rattrapage |
| Les e-mails du parrainage retirés avant d'être envoyés (une annulation du rattrapage, une porte en échec) | important | corrigé : pris un par un, retirés après un envoi réussi, rendus sinon |
| Un redémarrage différé, posé pendant une requête, arrêtait un service de restauration lancé entre-temps | important | corrigé : les gardes rejouées quand le redémarrage sert |
| Personne n'est prévenu d'une alerte de la base de l'atelier, et il n'a pas de relevé | important | écrit : R53, question 24, déroulé 12 (la surveillance à la main) ; l'alarme reposée à chaque requête |
| Une facture comptée deux fois chez Neon faisait refuser la copie, avec « IntegrityError » pour raison | important | corrigé : la raison nomme la table ; `droits_neon.py … lire` compte les doublons, avant le gel (déroulé 12) |
| Le code du filleul, annoncé dans son e-mail, écrit après la confirmation | mineur | corrigé |
| Un formulaire périmé de la console devient un geste de MEGGA daté | mineur | écrit : R54 (la console, phase 6) |
| Deux relevés des e-mails à deux instants ; un texte au réglage du moment de l'envoi | mineur | corrigé : un bit par e-mail ; le texte dit le crédit donné |
| L'essai du repère et celui de la phase 3 ne prouvaient pas leur titre | mineur | réécrits |
| Un second abonnement relivré rejouait une décision figée ; deux livraisons ensemble se remplaçaient au registre | mineur | corrigé : rejugé ; le registre change sous condition |
| L'e-mail d'inscription du parrainage partait sans confirmation | mineur | corrigé |
| L'heure de création chez Stripe en 32 bits sous Postgres (après 2038) | mineur | corrigé |
| Soupçon : la version basil de l'API (`invoice.subscription` retiré) | vérifié dans la documentation de Stripe | corrigé : les deux formes lues |
| Soupçon : la boucle des recharges n'attend pas le rattrapage | mineur | corrigé : elle l'attend |
| Un redémarrage coupait un export en cours | mineur | corrigé : compté en cours |
| Un déploiement pendant un service de l'atelier le fait échouer (R45) | mineur | écrit : déroulé 12 |
| `DATABASE_URL_NEON` de l'atelier ne se posait pas | mineur | corrigé |
| Le gel arrête aussi le déclencheur des alertes et des recharges | mineur | écrit : déroulé 12, ADR-020 |
| La liste des exports de l'atelier sans repli | mineur | écrit : R55 |
| L'emprunt des outils, fragile quand R46 touchera ces lignes | mineur | l'essai de l'emprunt lit ce que chaque méthode emploie ; ADR-020 |
| Des essais de la porte plus faibles que leur titre | mineur | complétés |
| L'export de l'atelier entrait dans une base sans propriétaire et la vidait | mineur | corrigé : seulement une base vide |
| L'essai de la liste des tables tournait en rond | mineur | réécrit : l'atelier démarré et les tables que déclare son code |
| La copie ne vérifiait pas le propriétaire de la base Neon | mineur | corrigé |
| Un import refusé pour une autre raison laisse les tables de l'atelier, vides, dans la cible | mineur | laissé : seulement dans une base qui garde « megga », ou vide |
| L'essai de bout en bout ne restaurait pas l'export, et Stripe n'y rendait que l'événement du gel | mineur | complété (2.2) |
| Le premier démarrage ajoute une colonne chez Neon sans délai de verrou | mineur | écrit : R52 |
| L'ADR-012 disait encore que l'atelier attend sa phase | mineur | corrigé |

### 5.2 La relecture de cette ronde

À compléter : la ronde des corrections relue comme du code neuf.

### 5.3 Le registre

R47 à R52 (phase 5), R53 à R55 nouveaux, R52 modifié : [README.md](README.md), section 9. R46 (le nom de l'objet, `ctx.id.name` absent par `idFromString`) se corrige dans une autre session ; il touche l'atelier sur l'option B comme les clients. Les lignes de la porte qu'il touche ne sont pas remaniées ici : l'atelier emprunte les outils au lieu de les déplacer (ADR-020).

### 5.4 Le mode de défaillance que j'aurais manqué

- **Une base Neon qui n'a pas démarré sur l'image de la phase 5** : la copie la refuse désormais (pas de propriétaire). Sans ce premier démarrage, rien ne migre ; c'est voulu (R47 demande trois jours après lui).
- **Un événement de Stripe d'une forme inconnue** (une autre version d'API, un genre nouveau) : sauté par le rattrapage, 500 à la route, comme avant la phase 5 ; nommé dans `GET /atelier/stripe/rattrapage`. Personne n'en est prévenu (R53).
- **Les égalités de `created`** : le garde laisse passer le dernier arrivé (R48).
- **Un e-mail perdu ou doublé** dans la seconde d'une panne brutale (R51), dans le RPO de 2.2.

## 6. Ce que Julien doit décider, et l'ordre des étapes

1. **Relire la PR, puis « Fusionne et déploie »**. Ce déploiement change l'image : il remplace les conteneurs actifs (R45). Au premier démarrage, encore sur Neon, l'atelier écrit dans `megga_atelier` le propriétaire « megga », la table `megga_stripe_evenements`, la colonne `a_prevenir` de `megga_parrainages` et le repère du rattrapage (R52). Aucune autre base n'est touchée.
2. **La question 23** (le tableau de bord de Stripe) : les genres reçus par le point d'accès, sa version d'API et celle du compte, la clé de l'atelier. À lire avant la migration.
3. **La question 24** (les alertes de la base de l'atelier, R53) : une destination avant la migration, ou la surveillance à la main du déroulé 12.
4. **L'index unique des références de recharge chez Neon** ([phase-2.md](phase-2.md), constat 12) : proposé de ne pas le poser (la base quitte Neon) ; la base de l'option B l'a dès sa création, et `droits_neon.py … lire` compte les doublons avant le gel. À poser seulement si tu préfères (une écriture de plus chez Neon).
5. **La question 21** (l'essai sur le banc) : après les essais de R45 et la correction de R46.
6. **La question 22** (la migration en production, déroulé 12) : au moins trois jours après le déploiement (R47) ; la branche `avant-cloudflare-atelier` ; qui prévenir de la coupure de la console pendant le gel.
7. **R54** : la console n'enverra le statut que s'il a changé (phase 6).
