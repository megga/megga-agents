# Phase 5 : l'atelier, compte rendu

29 et 30.11.2026. Plan : [README.md](README.md), sections 6.4 et 7 ; ADR-019 et 020. Prompt : [prompt.md](prompt.md). Déroulé : [deroules.md](deroules.md), 12. Fusionné dans `main` le 30.11.2026 (PR 276) et déployé le même jour, sur l'ordre de Julien, en « remplacer » (5.10). L'atelier est passé à l'option B en production le même jour (5.16). Pendant la construction, aucun accès à Neon, pas même en lecture (« Neon » y est un Postgres local), et le banc n'est pas touché.

**État : l'atelier sert sur l'option B en production depuis le 30.11.2026, sans écart (5.16) ; il est construit et essayé en local, sur les deux moteurs, avec le vrai Litestream, de bout en bout** : la migration depuis « Neon », le rattrapage des événements de Stripe, un événement acquitté seulement après sa recopie, la restauration depuis un export, le retour arrière, sans écart (2.2). Trois relectures indépendantes ont trouvé cinq constats importants : quatre sont corrigés, le cinquième est écrit (R53, question 24). Chaque ronde de corrections a ensuite été relue comme du code neuf, six fois, jusqu'à ne plus trouver que des défauts du journal (5.2 à 5.7) ; les cas restants, préexistants et très improbables, sont écrits (R56 à R59). L'essai sur le banc (5.13) et la migration en production (5.16) sont faits, sur l'accord de Julien. Le code est en production depuis le 30.11.2026 (5.10) ; l'atelier est passé à l'option B le même jour, à 15 h 16 UTC, sans écart, après un contrôle chez Stripe qui lève R47 (5.15, 5.16). Les décisions qui la précèdent sont prises (5.11, 5.15) ; la clé de Stripe de l'atelier lit les événements depuis le 30.11.2026 (5.14). Les critères de sortie de la phase demandent 14 jours sans incident en production : la surveillance court jusqu'au 14.12.2026 (section 4).

## 1. Ce qui est fait

| Fichier | Rôle |
|---|---|
| `atelier/evenements.py` (nouveau) | le registre des événements de Stripe (`megga_stripe_evenements`) : chacun traité une seule fois, par son identifiant ; le repère du premier démarrage ; d'où reprendre le rattrapage ; la purge après 35 jours (le dernier traité reste) |
| `atelier/routes_stripe.py` | un événement acquitté seulement après sa recopie confirmée, et ce qui sort de l'atelier (les e-mails du parrainage, l'annulation d'un second abonnement) seulement après elle ; le rattrapage au démarrage (`GET /v1/events`), un seul à la fois, un événement que l'atelier ne sait pas appliquer sauté et nommé, une erreur de la base ou du réseau le fait échouer (réessayé) ; la route qui attend le rattrapage (8 s au plus, sinon 503) ; son état (`GET /atelier/stripe/rattrapage`, MEGGA) ; un second abonnement rejugé (relié maintenant, l'heure du statut repart de sa fin de session dans la transaction du lien) ; un second abonnement résilié sans avoir été relié, noté à part et signalé à rembourser à sa fin de session ; une fin de session lue après la résiliation de son abonnement, signalée ; les recharges qui attendent le rattrapage ; l'abonnement d'une facture lu sous ses deux formes (avant et depuis la version 2025-03-31.basil de l'API) |
| `atelier/forfaits.py` | le garde du statut (`statut_quand`, l'heure du geste de MEGGA comprise) ; `recharger(avec=)` marque les e-mails dus dans la transaction du crédit |
| `atelier/parrainage.py` | les e-mails dus (`a_prevenir`, quatre bits : au filleul, au parrain, le plafond, l'inscription) : posés dans la transaction du crédit ou du rattachement, relevés avant la confirmation, pris un par un, chacun envoyé dans sa propre tâche ; retirés une fois partis, refusés pour de bon (400), ou après trois essais espacés ; une porte injoignable ou mal réglée n'use pas les essais ; une réponse perdue compte comme partie ; partis, seul leur retrait se reprend (réessayé, puis repris à l'arrêt) ; l'inscription seulement pour un parrainage encore inscrit, gardée due pendant une fermeture ; une préparation coupée ou en erreur ne retient rien ; une erreur des e-mails ne fait jamais échouer un événement ; le code du filleul écrit avant la confirmation ; le texte annonce le crédit donné |
| `atelier/porte.py` | une erreur sans réponse dit si la demande a pu partir (`sans_effet` : aucune connexion établie) |
| `atelier/stripe.py` | la liste des événements, par pages, du plus ancien au plus récent ; l'adresse de l'API remplaçable pour les essais, seulement vers ce poste |
| `atelier/app.py`, `atelier/routes_parrainage.py` | le propriétaire « megga » (l'atelier refuse la base d'un autre) ; le rattrapage lancé au démarrage, son état dans `/sante` ; `/interne/exporter` (le jeton interne) ; l'e-mail d'inscription du parrainage après la recopie, ou à la suivante ; l'arrêt du serveur attend un envoi en cours (5 s au plus), reprend les retraits en échec, et ne retient pas une requête au-delà de 5 s sous Litestream (comme le noyau) |
| `atelier/tables.py` (nouveau) | les tables de l'atelier, créées par leur propre code |
| `noyau/stockage.py` | l'import crée les tables d'un autre code quand l'export les nomme (`TABLES_D_AILLEURS`), seulement dans une base qui garde ce propriétaire, ou vide et sans propriétaire ; le propriétaire jugé avant les tables ; une ligne refusée par la base cible nomme sa table |
| `noyau/migration.py` | la copie exige que la base Neon garde ce propriétaire, comme le retour |
| `porte/src/agent.js` | l'atelier emprunte à `AgentClient` les outils de la base (14 méthodes, `OUTILS_DE_LA_BASE`) ; son alarme (un export dû, les lignées abandonnées, une passe par heure sur Neon après une copie ratée), reposée à chaque requête si elle s'est perdue (la veille sur l'option B ou pendant une migration, la passe d'une heure sur Neon) ; le redémarrage différé et ses gardes, rejouées quand il sert ; un export compte comme une requête en cours ; `DATABASE_URL_NEON` posable ; le jeton interne |
| `porte/src/index.js` | les routes `…/atelier/base/*` (ni activer, ni effacer, ni l'exercice) ; la liste de ses exports |
| `scripts/droits_neon.py` | `recharges_en_double` pour la base de l'atelier (une lecture, avant le gel) |
| `scripts/suivre_migration.py` | « atelier » se lit sur `/admin/atelier/base` |
| `tests/test_atelier_base.py` (nouveau), `porte/test/atelier-base.test.js` (nouveau), `tests/test_migration.py`, `tests/test_stripe.py`, `tests/test_parrainage.py`, `porte/test/*.test.js`, `porte/test/outils/serveur-reserve.js` | les essais (section 2) |
| `docs/base-cloudflare/README.md` | 1.2, 5.5, 6.4, ADR-012 (l'atelier reçoit les routes), ADR-019 et 020, R47 à R55, questions 21 à 24, l'historique |
| `docs/base-cloudflare/deroules.md` | le déroulé 12 : migrer l'atelier, et le retour arrière |
| `docs/base-cloudflare/mesures/atelier-locale-2026-11-29.json`, `…-2026-11-30.json` | les mesures de l'essai de bout en bout (le premier passage, le code final) |

Commits sur `megga/base-phase-5-atelier` (base : `main` à `f2755324`) : `d1f75a5a` (le code et les essais), `85369782` (l'atelier emprunte les outils au lieu de les déplacer, la correction de R46 touchant ces lignes ; le journal de pilotage suit l'atelier), `f0d80a3a` (un seul rattrapage à la fois, la route d'état, le plan, le déroulé 12), `d2ca255a` (la ronde des trois relectures, 5.1), `4e5c1a56` (la relecture de cette ronde, 5.2), `7f9435ba` (la relecture de la seconde ronde, 5.3), `36db41e4` (la relecture de la troisième ronde, 5.4), `5d20013c` (la relecture de la quatrième ronde, 5.5), `a31387f2` (la relecture de la cinquième ronde, 5.6), `093ef269` (la relecture de la sixième ronde, 5.7), puis ce compte rendu.

## 2. Mesuré

Lieu : le Mac de développement (Apple M, macOS), Python 3.12.13, Node 26.13.0, Litestream 0.5.18 (`litestream-0.5.18-darwin-arm64.tar.gz`, SHA-256 `6d3e0875e5416628ef3d274e8f7bb0ecc2a19cbbe76b9ba43efe9901d82a5c84`, vérifié avant emploi), Postgres 17.12 local (Docker) à la place de Neon, une base neuve par passage. Date : 29.11.2026.

### 2.1 Chaque défaut, rouge d'abord

- Sur `f2755324` : 28 essais Python sur 30, et 5 de la porte sur 6, rouges, chacun pour sa raison. Par exemple : « table absente de la base cible : megga_abonnements » (la copie de l'atelier) ; aucun propriétaire gardé ; un statut plus ancien qui écrase un plus récent (`'retard' == 'actif'`) ; deux annulations d'un second abonnement ; un e-mail du parrainage parti avant la recopie confirmée ; aucun rattrapage (`[] == ['in_r1']`) ; les routes de la base de l'atelier en 404.
- Ma relecture, avant les relectures indépendantes : quatre défauts, chacun rouge avant (deux relevés des e-mails qui se croisent ; une clé de Stripe sans droit sur les événements fermait la route ; deux rattrapages ensemble annulaient deux fois ; le journal de pilotage aveugle sur l'atelier).
- La ronde des relectures (5.2) : 20 essais Python rouges sur le code d'avant leur correction, chacun pour sa raison ; 6 de la porte rouges sur `f0d80a3a` (l'emprunt : 15 méthodes au lieu de 14 ; le redémarrage différé : 3 signaux au service au lieu de 2 ; l'export pas compté en cours ; « aucun secret reconnu » pour `DATABASE_URL_NEON` ; l'alarme jamais reposée ; « une passe par heure, pas toutes les 4 minutes ») ; puis la copie d'une base Neon sans propriétaire, ou d'un autre (2 essais : « DID NOT RAISE », et un refus venu trop tard, de l'import) ; une facture sous la version basil (ses deux moitiés : le statut changé par la facture d'un autre abonnement, `'retard' == 'essai'`, et aucune récompense, `{} == {…}`) ; les doublons de recharge (`KeyError: 'recharges_en_double'`).
- La relecture de la ronde (5.2) : 11 essais Python rouges sur `d2ca255a`, chacun pour sa raison (une recharge payée perdue, `[] == ['in_r2']` ; `('sub_2', 'parti')` ; une erreur de la base qui fait échouer l'événement ; aucun e-mail après une préparation coupée ; l'e-mail du filleul reçu deux fois après un retrait coupé ; 6 envois de trop après des réponses perdues ; 6 essais pour un refus définitif, 6 pour une panne passagère ; pas de `sans_effet` ; l'e-mail d'inscription perdu ; `ValidationError` d'un réglage illisible, 500) ; 1 de la porte (« reposée dans 4 minute(s) »). Deux essais de la porte ajoutés pour des propriétés que la suite ne voyait pas (un mutant de chacune la laissait verte : le compte des requêtes en cours après un export en échec ; l'alarme d'une restauration ou d'une migration jamais remplacée par une requête).
- La relecture de la seconde ronde (5.3) : sur `4e5c1a56`, 15 essais Python rouges, chacun pour sa raison (l'e-mail du filleul reçu deux fois après un envoi coupé, par le délai de la route ou par l'arrêt du serveur, et après un retrait en échec ; 7 essais en une seconde au lieu de 2, et les e-mails abandonnés pour une porte brièvement indisponible ou mal réglée ; l'e-mail d'inscription parti après un refus de MEGGA, au refus « même client », et après la récompense ; `('sub_2', 'actif')` et `(None, 'actif')` au lieu de « parti » ; `'a_reprendre'` pour une réponse 200 illisible ; une base en lecture seule tenue pour un événement illisible ; une saisie de code qui attend 3 s les e-mails des autres) ; 1 de la porte (une migration dont l'alarme s'est perdue, reprise dans une heure).
- La relecture de la troisième ronde (5.4) : sur `7f9435ba`, 7 essais Python rouges, chacun pour sa raison (le journal sans le second abonnement à rembourser ; « actif » sans abonnement après un statut forcé ; l'e-mail du filleul reçu deux fois après un retrait en échec puis un arrêt, et après une conclusion coupée en échec, avec « Future exception was never retrieved » ; l'e-mail d'inscription retiré pendant une fermeture ; uvicorn sans limite d'arrêt sous Litestream) ; la course de la résiliation notée prouvée rouge par la relecture (son essai C2) ; trois essais ajoutés qui tuent des mutants que la suite laissait vivre (l'attente de l'arrêt, la coupure comptée partie, le filtre du rattachement).
- La relecture de la quatrième ronde (5.5) : sur `36db41e4`, 5 essais Python rouges, chacun pour sa raison (`(None, 'actif')` après un événement en retard d'un second résilié ; un second noté résilié relié quand même ; « actif » par-dessus un « retard » plus récent, par une course puis par une relivraison ; une fin de session lue après la résiliation de son abonnement, sans un mot au journal) ; deux essais ajoutés qui tuent des mutants que la suite laissait vivre (la reprise des retraits à l'arrêt, la lecture d'une conclusion coupée).
- La relecture de la cinquième ronde (5.6) : sur `5d20013c`, 3 essais Python rouges, chacun pour sa raison (le journal qui évoque un second paiement à rembourser au rejugement d'un abonnement déjà relié, et pour un abonnement seul ; une annulation inutile envoyée à Stripe, sans « à rembourser », pour un second noté résilié pendant sa lecture).
- La relecture de la sixième ronde (5.7) : sur `a31387f2`, 3 essais Python rouges, chacun pour sa raison (un vrai second paiement, rejugé après sa résiliation, jamais signalé à rembourser, par la relivraison et par la course ; « résilié avant que sa fin de session soit lue » après une note du registre en échec, alors qu'elle avait été lue).
- L'essai de la phase 3 (`test_sous_l_option_b_un_evenement_n_est_acquitte_qu_apres_sa_recopie`) passait pour une autre raison : ses 503 venaient de la route encore fermée (« rattrapage des événements en cours »), pas de la recopie. Il attend désormais la fin du rattrapage et vérifie la raison ; sans cette attente, il échoue.

### 2.2 L'essai de bout en bout

`tests/test_atelier_base.py::test_l_atelier_de_bout_en_bout` : le vrai atelier (`noyau.amorce`, service « atelier »), la vraie réserve (Node), le vrai Litestream, Postgres local pour « Neon », un faux Stripe derrière un vrai serveur HTTP (`MEGGA_STRIPE_API`), une fausse porte en https (un certificat auto-signé). Commande :

```bash
MEGGA_LITESTREAM_ESSAI=<binaire> TEST_POSTGRES_URL=<base neuve> MEGGA_ATELIER_SORTIE=<fichier> .venv/bin/python -m pytest -q tests/test_atelier_base.py -k bout_en_bout
```

Deux passages mesurés : sur `d2ca255a` le 29.11.2026 ([mesures/atelier-locale-2026-11-29.json](mesures/atelier-locale-2026-11-29.json), 38,5 s en tout) et sur le code final, `093ef269`, le 30.11.2026, dans la suite Postgres, sans autre charge sur le poste ([mesures/atelier-locale-2026-11-30.json](mesures/atelier-locale-2026-11-30.json)). Le tableau donne le second ; le premier entre parenthèses quand il diffère :

| Étape | Mesure |
|---|---|
| sur « Neon » : deux clients, un parrainage, des paiements ; chaque événement au registre | le propriétaire « megga » posé |
| pendant le gel, Stripe crée un événement que l'atelier ne reçoit pas (une recharge payée) | |
| la migration : refusée tant que la base peut écrire ; puis la copie et la vérification après une vraie restauration | 3,02 s (3,51 s) de la demande à la bascule ; copie 1,74 s (2,0 s), vérification 1,27 s (1,5 s) ; 17 tables, 17 lignes, 17 comparées à chaque étape ; 0 écart |
| le démarrage sur l'option B et le rattrapage | 1,05 s (1,26 s) ; Stripe rend 3 événements, 1 traité (celui du gel), avant l'ouverture de la route |
| R2 retenu 12 s : un événement de Stripe reçoit 503, aucun e-mail | acquitté dès la première relivraison (le 29.11 : 12,0 s plus tard, en 2 relivraisons) ; les deux e-mails du parrainage partent alors, une seule fois |
| un 200, puis une panne brutale tout de suite | rien de perdu (probable, pas certain : Litestream peut avoir recopié dans la seconde) |
| l'export chiffré de l'atelier | 2 826 octets (2 828), rangé sous `quotidien/atelier/megga/` |
| une recharge payée après l'export, puis la restauration depuis l'export (le service des clients) | service 1,03 s (1,1 s) ; 2,1 s (2,42 s) de la demande à la route ouverte ; la base à l'état de l'export, puis la recharge rendue par le rattrapage (4 relus, 1 traité) ; aucun e-mail de nouveau |
| le retour arrière : refusé tant que la base est en lecture seule ; puis tout revient sur « Neon » | 1,93 s (2,23 s) ; 26 lignes comparées, 0 écart ; sur « Neon », 4 événements relus, 0 retraité ; un événement relivré n'est pas retraité |
| les journaux | ni l'adresse, ni le rôle, ni le mot de passe de « Neon », ni la clé de Stripe |

Un passage sur quatre échouait avant que l'essai relivre comme Stripe : après une confirmation expirée (R2 retenu), la suivante peut échouer encore un moment (R50 : 12 s le 29.11 ; aucune attente le 30.11). L'essai relivre désormais pendant 120 s au plus.

### 2.3 Les suites

Sur `d2ca255a` (la ronde des relectures), le 29.11.2026 :

| Suite | Commande | Résultat |
|---|---|---|
| Python, SQLite, avec le vrai Litestream | `MEGGA_LITESTREAM_ESSAI=<binaire> .venv/bin/python -m pytest -q` | 855 réussis, 37 sautés (ceux de Postgres), 190,7 s |
| Python, Postgres local (une base neuve) | la même, avec `TEST_POSTGRES_URL` | 993 réussis, 4 sautés, 384,2 s |
| La porte | `cd porte && npm test` | 227 sur 227, 32 s |
| Le paquet de la porte | `npx wrangler deploy --dry-run --containers-rollout=none` | construit (rien d'envoyé) |

Sur `4e5c1a56` (la relecture de la ronde), les 29 et 30.11.2026 :

| Suite | Résultat |
|---|---|
| Python, SQLite, avec le vrai Litestream | 876 réussis, 37 sautés, 1 en échec (187,4 s) : `test_journal_alix.py::test_avec_qui_alix_a_parle`, lancé à 00 h 02 (ses messages, notés cinq minutes avant, tombaient la veille) ; rejoué seul à 00 h 14, 5 sur 5. Sans rapport avec cette phase ; à rendre robuste à part |
| Python, Postgres local (une base neuve) | 1 027 réussis, 4 sautés, 476,1 s |
| La porte | 230 sur 230, 32 s |

Sur `7f9435ba` (la relecture de la seconde ronde), le 30.11.2026 :

| Suite | Résultat |
|---|---|
| Python, SQLite, avec le vrai Litestream | 894 réussis, 37 sautés, 282,9 s |
| Python, Postgres local (une base neuve), l'essai de bout en bout compris | 1 059 réussis, 4 sautés, 1 en échec (569,8 s) : `test_releve.py::test_le_releve_dit_la_mediane_et_les_cas_lents`, le jour UTC calculé à l'import avant minuit et l'essai lancé après (`KeyError: '2026-11-29'`) ; rejoué seul à 00 h 04 UTC, 8 sur 8. Sans rapport avec cette phase ; à rendre robuste à part |
| La porte | 231 sur 231, 32 s |

Sur `36db41e4` (la relecture de la troisième ronde), le 30.11.2026, pendant qu'une relecture lançait ses propres essais sur le même poste :

| Suite | Résultat |
|---|---|
| Python, SQLite, avec le vrai Litestream | 904 réussis, 37 sautés, 211,7 s |
| Python, Postgres local (une base neuve) | 1 077 réussis, 4 sautés, 2 en échec (666,5 s), tous deux de l'environnement : l'essai de bout en bout a trouvé son port déjà pris (« address already in use ») ; `test_amorce.py::test_l_ecart_de_recopie_voit_une_recopie_qui_prend_du_retard` a reçu 500 de Litestream sous la charge. Rejoués seuls aussitôt : 2 sur 2 |
| La porte | 231 sur 231, 32 s |

Sur `5d20013c` (la relecture de la quatrième ronde), le 30.11.2026 :

| Suite | Résultat |
|---|---|
| Python, SQLite, avec le vrai Litestream | 911 réussis, 37 sautés, 221,7 s |
| Python, Postgres local (une base neuve), l'essai de bout en bout compris | 1 093 réussis, 4 sautés, 526,8 s |
| La porte | 231 sur 231, 32 s |

Sur `093ef269` (le code final), le 30.11.2026, sans autre charge sur le poste :

| Suite | Résultat |
|---|---|
| Python, SQLite, avec le vrai Litestream | 917 réussis, 37 sautés, 204,8 s |
| Python, Postgres local (une base neuve), l'essai de bout en bout compris | 1 105 réussis, 4 sautés, 409,0 s |
| La porte | 231 sur 231, 32 s |

Après la fusion de `main` dans cette branche (la correction de R46, PR 269), le 30.11.2026 : SQLite 917 réussis ; Postgres 1 105 réussis, l'essai de bout en bout compris (la bascule en 3,21 s, 0 écart ; la recopie revenue en 12,0 s, 2 relivraisons, comme au premier passage : R50) ; la porte 258 sur 258 (les 27 essais de R46 compris) ; le paquet de la porte construit.

Un premier passage de la porte, sous la charge de deux relectures et de la suite Postgres en même temps, a vu échouer une fois un essai de la phase 4 (`migration.test.js`, « un arrêt doux encore dans son attente finit avant le lancement du service « migration » ») : il n'attend que deux tours de la boucle pour voir le SIGTERM. Seul, il passe 5 fois sur 5 ; la suite entière, rejouée, 227 sur 227. Cette ronde ne touche pas le code qu'il exerce (des constantes et la classe `Atelier`). À rendre robuste à part.

## 3. Estimé et à vérifier

- **La durée de la migration de l'atelier en production** : la base `megga_atelier` n'a jamais été lue (pas même sa taille). En local, 3,5 s pour 17 lignes ; sur le banc, une cellule de client a demandé 167,9 s de la demande à la bascule, surtout des démarrages de conteneurs ([phase-4.md](phase-4.md), 2.5). Estimé : quelques minutes de gel. **Mesuré sur le banc le 30.11.2026** (5.13) : 47,0 s de la demande à la bascule, 58,6 s de gel en tout, pour une base fabriquée de 9 lignes ; s'y ajoute le temps de copier la vraie base, dont la taille n'est pas connue. **Mesuré en production le 30.11.2026** (5.16) : la base fait 9,03 Mo et 46 lignes ; 65,1 s de la demande à la bascule, 104,3 s de gel en tout.
- **Le vrai Stripe** : le faux Stripe imite `GET /v1/events` d'après sa documentation (les plus récents d'abord, `created[gte]`, `types[]`, `starting_after`) ; à vérifier contre le mode test de Stripe sur le banc. La version d'API du compte et du point d'accès, et les droits de la clé : question 23.
- **Le premier démarrage sur `megga_atelier`** : ce qu'il écrit (R52) est essayé sur une base faite par l'ancien code (`test_une_base_d_atelier_d_avant_la_phase_5_se_met_a_jour_au_demarrage`), jamais sur la vraie.
- **La vraie plateforme** : essayée sur le banc le 30.11.2026 (5.13) : la migration, une restauration depuis un export et le retour arrière de l'atelier, sans écart. Pas essayés sur la plateforme : le rattrapage de Stripe (aucune clé sur le banc ; il se vérifie sur Neon en production après la question 23) et le relais des alertes (5.12).
- **Le coût** : un appel `GET /v1/events` à chaque démarrage de l'atelier (des pages de 100) ; négligeable estimé.

## 4. Les critères de sortie (plan, section 7)

| Critère | État |
|---|---|
| Livrable : l'atelier sur l'option B, avec Stripe confirmé et rattrapé | construit et essayé en local, sur les deux moteurs, de bout en bout ; sur le banc le 30.11.2026 (5.13) ; en production depuis le 30.11.2026, sans écart, le rattrapage fait au premier démarrage (5.16) |
| 14 jours sans incident | en cours : du 30.11 au 14.12.2026 (5.16) |
| Pilotage et abonnements inchangés | tenu en local (les essais de l'atelier, d'avant et nouveaux, passent sur les deux moteurs) ; en production, les routes répondent après la migration, sans abonnement ni installation à ce jour (5.16) : à suivre pendant les 14 jours |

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

### 5.2 La relecture de la première ronde

La ronde `d2ca255a` relue comme du code neuf, par deux relectures indépendantes (le Python ; la porte). Aucun constat grave. Chaque correction a son essai, rouge sur `d2ca255a` (2.1).

| Constat | Gravité | Suite |
|---|---|---|
| Le saut d'un événement au rattrapage prenait aussi une erreur passagère (la base occupée) : l'événement sauté, la route ouverte, puis la fenêtre de relecture passée au-delà de lui ; une recharge payée perdue pour de bon (une régression) | important | corrigé : seule une erreur qui n'est ni de la base ni du réseau saute l'événement ; les autres font échouer le rattrapage, réessayé |
| La préparation des e-mails lisait le réglage du parrainage même sans e-mail dû : un réglage illisible fermait la route de Stripe pour tous (une régression) | mineur | corrigé : rien à préparer sans e-mail dû ; une erreur des e-mails ne fait jamais échouer un événement ni le rattrapage |
| L'envoi sans fin : une réponse perdue renvoyait l'e-mail à chaque événement, un refus définitif se retentait toujours (une régression) | mineur | corrigé : une réponse perdue compte comme partie (au plus une fois) ; un refus de l'e-mail lui-même (400) l'abandonne ; une panne, trois essais au plus ; chaque abandon journalisé (ADR-019, R51) |
| Des clés d'envoi retenues dans le processus : une erreur au milieu de la préparation, une préparation ou un retrait coupés par le délai de la route ; un e-mail renvoyé sans panne | mineur | corrigé : tout ce qui est pris est rendu en cas d'erreur ; une préparation coupée rend ses clés quand son fil finit ; le retrait d'un e-mail parti va au bout dans son fil avant que sa clé ne soit libérée |
| Le second abonnement rejugé restait « parti » avec les heures de création de Stripe (l'essai du commit passait sans elles) | mineur | corrigé : son statut posé sans le garde des dates |
| L'e-mail d'inscription perdu quand la recopie tarde (le rattachement gardé) | mineur | corrigé : un quatrième bit, posé dans la transaction du rattachement ; il part à la confirmation suivante |
| Sur Neon, une requête reposait l'alarme perdue à 4 minutes, pas à la passe d'une heure | mineur | corrigé |
| Deux propriétés de la porte sans essai (un mutant de chacune laissait la suite verte) | mineur | essais ajoutés |
| Un export de l'atelier plus long que l'attente de la porte (10 minutes) est coupé par un redémarrage différé | mineur | écrit : improbable (l'export de l'atelier fait quelques Ko) ; il se réessaie 30 minutes plus tard |
| La sonde d'un démarrage en cours agit sur le service « restauration » lancé entre-temps (une restauration qui échoue sans sa raison, ou une requête qui attend 180 s) ; préexistant, le même chemin pour les clients | mineur | laissé à une suite à part : `avancerRestauration` devrait attendre le démarrage en cours, comme `geler` ; il touche `AgentClient`, que la correction de R46 touche aussi |

R46 : la relecture de la porte confirme que cette ronde ne l'aggrave pas (ses lignes neuves ne lisent pas le nom de l'objet).

Vérifié sans défaut par les deux relectures : aucun e-mail avant la recopie confirmée ; aucun événement appliqué deux fois ; `abonnement_de_la_facture` et le garde « autre abonnement » sous les deux formes ; les gardes de l'import et de la copie ; `recharges_en_double` en session de lecture seule, juste, publiable ; le redémarrage différé qui n'arrête ni une restauration ni une migration, servi une seule fois ; `DATABASE_URL_NEON` jamais remise au service normal ; rien ne change pour les cellules des clients.

### 5.3 La relecture de la seconde ronde

La ronde `4e5c1a56` relue comme du code neuf (une relecture indépendante, avec des mutants du code). Aucun constat grave. Chaque correction a son essai, rouge sur `4e5c1a56` (2.1).

| Constat | Gravité | Suite |
|---|---|---|
| Un envoi coupé après que la porte a envoyé (le délai de la route, l'arrêt du serveur) repartait une seconde fois | important | corrigé : chaque e-mail dans sa propre tâche, qui va au bout et se conclut selon son issue réelle ; l'arrêt du serveur l'attend 5 s ; au-delà, coupé, il compte comme parti (au plus une fois) |
| Les trois essais s'épuisaient en une seconde (les événements d'un même paiement arrivent ensemble), et l'e-mail était perdu pour de bon ; un 401 ou un 503 les usait | important | corrigé : les essais d'un même e-mail espacés (une minute, puis dix) ; une porte injoignable ou mal réglée n'use pas les essais |
| Le rejugement sans le garde posait « actif » sans abonnement vivant (le second résilié sans être relié ; ou sa résiliation plus tardive refusée) | important | corrigé : un abonnement de nos liens résilié sans être relié est noté parmi les résiliés ; le rejugement pose son statut et son heure à celles de l'événement rejugé |
| Un retrait en échec après un envoi réussi renvoyait l'e-mail | mineur | corrigé : seul le retrait se reprend |
| L'e-mail d'inscription partait après un refus du parrainage, au refus « même client », ou après la récompense | mineur | corrigé : seulement pour un parrainage encore inscrit et ouvert |
| Une réponse 200 illisible comptait l'e-mail « à reprendre » | mineur | corrigé : parti |
| Sur Neon, une migration dont l'alarme s'était perdue attendait une heure (ou n'avait aucune veille sans lignée abandonnée) | mineur | corrigé : la veille de 4 minutes pendant une migration ou une restauration |
| Un rattachement attendait les e-mails dus des autres clients | mineur | corrigé : seulement le sien |
| Les abandons ne disaient pas quel e-mail | mineur | corrigé : le client et l'e-mail (jamais l'adresse) |
| Des mutants que la suite laissait verts (les gardes des e-mails, `passagere`) | mineur | essais ajoutés : le relevé des e-mails en erreur, la préparation sans e-mail dû, `passagere` sur les vraies erreurs des deux moteurs et une base en lecture seule |

Trois essais d'avant menaient le rattrapage par la route dans une boucle asyncio par requête (le `TestClient` sans contexte) : la fermeture de cette boucle coupait la tâche d'envoi comme un arrêt du serveur. Ils tournent désormais dans une seule boucle, comme sous uvicorn.

### 5.4 La relecture de la troisième ronde

La ronde `7f9435ba` relue comme du code neuf (une relecture indépendante, avec des mutants). Aucun constat grave. Chaque correction a son essai, rouge sur `7f9435ba` (2.1).

| Constat | Gravité | Suite |
|---|---|---|
| Un second abonnement résilié avant que sa fin de session soit lue ne laissait plus aucune trace pour le rembourser (une régression de la ronde) | important | corrigé : un second résilié sans avoir été relié est noté à part ; sa fin de session, lue après, le signale à rembourser au journal |
| La résiliation notée était écrite sans garde (un autre fil reliait ce même abonnement entre-temps) | mineur | corrigé : écrite seulement si un autre abonnement est encore relié ; sinon, rejugée sur l'état du moment |
| Le statut forcé du rejugement passait sur une résiliation traitée entre le lien et le statut (préexistant) | mineur | corrigé : forcé seulement s'il est encore le relié, lu dans la transaction du statut |
| Un retrait en échec, puis un arrêt ordinaire, renvoyait l'e-mail ; la conclusion d'un envoi coupé n'était lue par personne | mineur | corrigé : le retrait réessayé tout de suite, repris à l'arrêt du serveur ; la conclusion d'un envoi coupé lue et journalisée |
| Une fermeture passagère du parrainage perdait l'e-mail d'inscription | mineur | corrigé : gardé dû jusqu'à la réouverture |
| L'arrêt de l'atelier n'était pas borné sous Litestream (préexistant) | mineur | corrigé : `timeout_graceful_shutdown` de 5 s, comme le noyau |
| Un second abonnement payé en différé reste « parti » après son rejugement (préexistant, rare) | mineur | écrit : R56 (relire l'abonnement chez Stripe) |
| Des essais passaient pour une mauvaise raison (l'arrêt, le rattachement ; la fermeture sans essai) | mineur | essais ajoutés |
| Du code mort dans la veille de la porte (une restauration n'existe que sur l'option B) | mineur | retiré |

### 5.5 La relecture de la quatrième ronde

La ronde `36db41e4` relue comme du code neuf (une relecture indépendante, avec des mutants et un vrai uvicorn). Aucun constat grave ; deux régressions de la ronde, très improbables.

| Constat | Gravité | Suite |
|---|---|---|
| Un événement en retard d'un second résilié (noté à part) rendait « actif » un client sans abonnement : la garde « un autre abonnement » ne lisait que les résiliés reliés autrefois (une régression) | important par l'effet, très improbable | corrigé : les deux listes lues |
| Un second noté résilié pendant la lecture de sa fin de session était relié quand même (trois livraisons en course ; une régression) | mineur | corrigé : la garde du lien lit les seconds résiliés |
| Le statut forcé du rejugement effaçait un statut plus récent du même abonnement (une course entre le lien et le statut ; ou une relivraison après un échec du registre ; préexistant) | mineur | corrigé autrement : plus de forçage ; l'heure du statut repart de la fin de session dans la transaction du lien, et le garde ordinaire fait le reste |
| Une fin de session lue après les résiliations des deux abonnements (le premier d'abord) : le double paiement n'était signalé nulle part (préexistant) | mineur | corrigé : une fin de session payée, lue après la résiliation de son abonnement, est signalée au journal, à vérifier |
| Le retrait en échec d'un envoi coupé au-delà de l'attente de l'arrêt (plus de 10 s) n'est pas repris : l'e-mail peut repartir une fois | mineur | écrit : R51 |
| Le « borné à 5 s » ne vaut que pour la requête : un fil en cours va au bout | mineur | écrit : R51 (la dernière borne reste celle de Litestream, 45 s) |
| Sans abonnement relié, l'événement de n'importe quel abonnement du même client Stripe change son statut (préexistant) | mineur | écrit : R57 |
| Deux mutants survivaient (la reprise à l'arrêt, la lecture d'une conclusion coupée) | mineur | essais ajoutés |

### 5.6 La relecture de la cinquième ronde

La ronde `5d20013c` relue comme du code neuf. Aucun constat grave. Deux défauts mineurs de la ronde, dans le journal, corrigés avec leur essai rouge d'abord ; le reste est préexistant et très improbable (il suppose deux abonnements payés, ce que la route du lien empêche presque toujours).

| Constat | Gravité | Suite |
|---|---|---|
| Le signal d'une fin de session lue après la résiliation de son abonnement mentait au rejugement (sa fin de session déjà lue) et, pour un abonnement seul, évoquait un second paiement | mineur | corrigé : jamais au rejugement ; le second paiement évoqué seulement si un autre abonnement du client est connu |
| Un second noté résilié pendant la lecture de sa fin de session : traité comme un second vivant, une annulation inutile, sans « à rembourser » | mineur | corrigé : rejugé sur l'état relu (« déjà résilié : à rembourser ») |
| Avec deux abonnements payés, des ordres de livraison très improbables laissent un statut faux (un second relié à sa première livraison reste « parti » ; un rejugement efface un statut plus récent du second ; un événement ancien du premier passe ; une facture du relié payée après sa résiliation la fait refuser) | important par l'effet, très improbable, préexistants | écrit : R58, avec la refonte proposée par la relecture (le statut gardé par abonnement), à décider (section 6) |

La relecture confirme aussi : les deux gardes lisent les deux listes ; le retour en arrière de l'heure se calcule sur la ligne verrouillée et ne se refait pas pour un abonnement déjà relié ; la récursion de `traiter` finit ; une session « unpaid » rejugée repose l'heure sans statut, et la facture payée du second, livrée ensuite, passe désormais (R56 resserré) ; aucun chemin nouveau n'annule l'abonnement vivant du client.

### 5.7 La relecture de la sixième ronde

La ronde `a31387f2` relue comme du code neuf, par la même relecture que la cinquième (elle avait le contexte de ses constats). Rien de grave : les deux changements font ce qu'ils annoncent, et le rappel de `traiter` finit en un tour.

| Constat | Gravité | Suite |
|---|---|---|
| Au rejugement, un vrai second paiement (jugé second, son annulation en échec, puis résilié sans lien) n'était plus signalé « à rembourser » (de la ronde) | mineur, très improbable | corrigé par la piste essayée de la relecture : un abonnement résilié sans avoir jamais été relié est noté (`resilies_sans_lien`), et seul lui déclenche le signal ; au rejugement, « un second paiement, à rembourser » |
| Le signal mentait encore après une note du registre en échec (sa fin de session avait été lue et reliée) ; préexistant | mineur, très improbable | corrigé du même coup : cet abonnement a été relié, il n'est pas noté |
| « Un autre abonnement du client est connu » compte aussi les anciens (la liste des résiliés n'a pas d'âge) : un client revenu peut lire « un second paiement à rembourser ? » ; préexistant, réduit | mineur (le journal seul) | laissé : la phrase est une question, à vérifier |
| La résiliation du relié refusée par une facture du même abonnement payée après elle et livrée avant : un seul abonnement suffit | important par l'effet, très improbable, préexistant | écrit à part : R59 (sorti de R58) |

Cette dernière correction (`093ef269`) applique la piste que la relecture avait essayée dans sa copie ; la même relecture a vérifié l'application : identique à sa piste ligne pour ligne, ses essais et ceux de la ronde au vert sur les deux moteurs, les trois nouveaux rouges sur `a31387f2`. Les rondes se resserrent : la première relecture avait trouvé cinq constats importants, la dernière seulement des défauts du journal.

### 5.8 Le registre

R47 à R52 (phase 5), R53 à R59 nouveaux, R51, R52 et R56 modifiés : [README.md](README.md), section 9. R46 (le nom de l'objet, `ctx.id.name` absent par `idFromString`) est corrigé par la PR 269, fusionnée dans `main` pendant cette phase, puis dans cette branche, et déployée le 30.11.2026 (le Worker seul) : l'atelier hérite de `nom()` et `nomConnu()` de `Conteneur`, et les outils qu'il emprunte les emploient (les essais de l'atelier passent avec elle). Les lignes de la porte qu'elle touchait n'ont pas été remaniées ici : l'atelier emprunte les outils au lieu de les déplacer (ADR-020).

### 5.9 Le mode de défaillance que j'aurais manqué

- **Une base Neon qui n'a pas démarré sur l'image de la phase 5** : la copie la refuse désormais (pas de propriétaire). Sans ce premier démarrage, rien ne migre ; c'est voulu (R47 demande trois jours après lui).
- **Un événement de Stripe d'une forme inconnue** (une autre version d'API, un genre nouveau) : sauté par le rattrapage, 500 à la route, comme avant la phase 5 ; nommé dans `GET /atelier/stripe/rattrapage`. Le relais des alertes ne le voit pas (5.12) : il se lit dans `GET /atelier/stripe/rattrapage`.
- **Les égalités de `created`** : le garde laisse passer le dernier arrivé (R48).
- **Un e-mail perdu ou doublé** dans la seconde d'une panne brutale (R51), dans le RPO de 2.2 ; ou après un arrêt du serveur dont l'envoi en cours dépasse son attente (R51).
- **La complexité des e-mails du parrainage** : six rondes ont été nécessaires pour les tenir (une tâche par envoi, des essais espacés, les issues de la porte, la reprise des retraits). Chaque règle a son essai ; un changement à venir de ce code doit les relire tous (`tests/test_atelier_base.py`, les sections des relectures).
- **Les ordres de livraison à deux abonnements** (R58, R59) : très improbables, mais un client peut y rester « parti » en payant, ou « actif » sans abonnement, jusqu'à ce que MEGGA le voie ; le journal le signale dans les cas trouvés.

### 5.10 Le déploiement de la phase 5 (30.11.2026)

Sur l'ordre exprès de Julien (« Oui, maintenant »), après l'annonce de ce que le déploiement ferait à Four Seasons Properties, à `megga-estates` et à l'atelier : chaque conteneur remplacé, une à deux minutes de coupure, aucune autre base que celle de l'atelier touchée. La PR 276 est fusionnée dans `main` à 9 h 58 UTC (`82f46b7f`), sa CI entièrement verte d'abord.

**Ce qui tournait avant** (relevé à 10 h 00 UTC) : la porte étiquetée `eba868e284bf`, la correction de R46 déployée le matin même, le Worker seul ([phase-4.md](phase-4.md), 5.15) ; les applications de conteneurs inchangées depuis le 29.11.2026, sur l'image `790b1a055ce8` ; Four Seasons Properties et `megga-estates` allumés, sans alerte, leurs derniers relevés à 9 h 45.

**Ce qui est parti.** `main` à `82f46b7f` : la phase 5. Onze fichiers de l'image avaient changé depuis son dernier déploiement (`atelier/`, `noyau/stockage.py`, `noyau/migration.py`) : « remplacer ». La version du schéma du noyau ne change pas, et ce qui change dans `noyau/stockage.py` ne sert qu'aux migrations et aux restaurations : les bases des clients ne sont pas touchées au démarrage.

**Le flux** (run 46395870524, lancé à 10 h 00 UTC, « remplacer ») : les essais de la porte, aucune migration de l'annuaire, puis `wrangler deploy`. La nouvelle image (`sha256:aa7c96a45bd0…`) est posée sur les trois applications de conteneurs ; la porte étiquetée `82f46b7f79d0` sert 100 % du trafic dès 10 h 01 UTC. `scripts/apres_deploiement.sh` n'est pas lancé : il ajouterait une coupure ([deploiement.md](../deploiement.md)).

**Le remplacement** (relevé toutes les 30 s) : à 10 h 03 UTC, les trois applications passent à zéro instance ; elles sont prêtes à 10 h 04 ; la veille relance une cellule à 10 h 05, l'atelier à 10 h 05, l'autre cellule à 10 h 06. Deux à trois minutes de coupure par cellule (R45 : « une à deux minutes, parfois plus »).

**Vérifié**, sans adresse ni contenu affichés :
- les trois applications de conteneurs sur la nouvelle version (mises à jour à 10 h 03 et 10 h 04 UTC) : Europe deux instances, l'atelier une, les États-Unis aucune ;
- les premiers relevés sur la nouvelle image (révision `82f46b7f79d0`) : Four Seasons Properties à 10 h 18 UTC, `megga-estates` à 10 h 17, aucune panne sur 24 heures ; les deux cellules allumées, sans alerte ;
- dix minutes d'écoute de la porte (de 10 h 02 à 10 h 12 UTC) : 31 événements, tous réussis, dont les évaluations des alertes et des recharges par l'atelier, au cron des 5 minutes ; aucune exception, erreur ni avertissement.

**Pas vérifié** : ce que le premier démarrage de l'atelier a écrit dans `megga_atelier` (R52), faute d'accès à Neon depuis cette session. Ses évaluations réussies après sa relance montrent qu'il sert.

### 5.11 Avant la migration : l'état relevé et les décisions (30.11.2026)

**Relevé en lecture seule**, vers 11 h 30 UTC, sans adresse ni contenu affichés :
- `GET /admin/atelier/base` : l'atelier sur Neon (recopie inactive), sur la révision `82f46b7f79d0`, sans gel ni alerte ; aucune migration, aucun export.
- `GET /atelier/stripe/rattrapage` : la route ouverte, aucun rattrapage, « la clé de Stripe n'a pas le droit de lire les événements (403) ». **R49 est réel** : la clé restreinte de l'atelier ne peut pas lire les événements. Le repère est posé (le refus de Stripe vient après sa lecture), vers 10 h 05 UTC le 30.11.2026. Des douze appels de l'atelier à Stripe, seul `GET /v1/events` est nouveau dans la phase 5.
- Le point d'accès des webhooks de Stripe (le compte de MEGGA, en production ; lu par le connecteur de Stripe, `GET /v1/webhook_endpoints` seulement) : il reçoit exactement les cinq genres que l'atelier traite, en version `2026-05-27.dahlia`. Les journaux des changements de Stripe, de basil à dahlia, ne touchent aucun des champs que lit l'atelier (lu le 30.11.2026, pas essayé). Le même compte a un autre point d'accès, pour un autre produit : R57 reste à garder en tête.

**Les décisions de Julien** (« Oui, les huit », le 30.11.2026), sur les recommandations de cette session :
1. **Question 23** : Julien ajoute le droit de lire les événements à la clé restreinte de l'atelier (« Edit key » : la valeur de la clé ne change pas) et relève la version d'API du compte. Puis l'atelier est relancé (un gel, puis un dégel : environ une minute sans console ni espace des clients ; Stripe relivre) : le rattrapage ne se refait qu'au démarrage. Il doit dire `"rattrape": true`.
2. **Question 24** : avant la migration, la porte relaie elle-même à MEGGA les alertes de la base de l'atelier, par e-mail, une fois chacune, et prévient quand l'atelier ne répond plus à son déclencheur. Un changement de la porte seule, déployé en « garder ». Julien pose l'adresse d'arrivée en secret.
3. **L'index unique des références de recharge** n'est pas posé chez Neon : depuis le 29.11.2026, le code prend un verrou par référence (aucun doublon nouveau) ; la base de l'option B a l'index dès sa création ; `droits_neon.py … lire` compte les doublons avant le gel.
4. **Question 21** : l'essai sur le banc, les 1er et 2 décembre : la migration, une restauration depuis un export et le retour arrière d'une base d'atelier fabriquée (aucune donnée réelle), sur une base neuve de la branche Neon d'essai ; il mesure le gel. Dans l'ordre fixé par Julien, l'atelier sera la première cellule de production sur l'option B, avant le client des exercices et le canari : le banc est le seul essai sur la plateforme avant lui.
5. **Question 22** : la migration le jeudi 03.12.2026, pas avant 11 h 05 UTC (R47 : trois jours et une heure après 10 h 05, la marge du code), vers 14 h UTC ; le lundi 07.12 si les points 1, 2 ou 4 ne sont pas faits (jamais un vendredi). Julien crée la branche `avant-cloudflare-atelier` juste avant le gel : elle copie tout le projet Neon, les bases de Four Seasons Properties et de `megga-estates` comprises, sans effet sur leur service. Prévenir les personnes qui emploient la console et l'espace des clients, Thomas au moins. Aucun déploiement : aucune cellule de client n'est coupée. Révisé par Julien le 30.11.2026 : 5.15.
6. **R58 et R59** : rien avant la migration ; revus après les 14 jours de surveillance.
7. **Les deux exemplaires hors ligne de la clé privée des sauvegardes** (R28, question 7) : exigés avant la première cellule de production qui porte de vraies données, ici l'atelier. Rien ne les dit faits : à confirmer par Julien avant le gel (confirmé : 5.15).
8. **R54** : en phase 6 (la console).

### 5.12 Le relais des alertes de l'atelier (question 24, 30.11.2026)

**Pourquoi** : les règles d'alerte de l'atelier ne lisent que les clients, et l'atelier ne peut pas se prévenir lui-même quand il est arrêté ou gelé (R53). Une restauration ou une migration ratée le laisserait gelé sans bruit, et le déclencheur n'évaluerait plus les alertes des clients ni les recharges.

**Ce qui est fait** (la porte seule ; `porte/src/alertes.js`, `porte/src/agent.js`, `porte/src/index.js`) :
- à chaque passe du déclencheur (5 minutes), après l'évaluation des alertes, l'objet de l'atelier envoie lui-même un e-mail à MEGGA, par la liaison d'e-mail de la porte, pour les alertes de sa base : une fois par genre tant qu'il reste en cours, puis une fois quand il est levé. L'objet répond même quand le conteneur est arrêté ou gelé. Les pannes de transmission (une requête au conteneur en échec, un démarrage raté compris, levée au démarrage suivant) ne sont pas relayées : une panne intermittente, où l'évaluation réussit de temps en temps, n'atteint jamais 15 minutes d'échec de suite et n'envoie rien (une limite) ;
- un genre de plus, `injoignable` : l'atelier sans réponse à son déclencheur depuis 15 minutes (un statut hors de 2xx, ou aucune réponse après 2 minutes ; un gel aussi). Une évaluation réussie le lève ; un démarrage du conteneur, non ; une personne peut l'acquitter, mais il revient à la passe suivante tant que l'échec dure (sans nouvel e-mail) ;
- la liste des alertes de chaque objet (les cellules des clients comprises) : au-delà de 10, seuls partent les alertes levées, puis les doublons en cours d'un genre qui se lève seul ; jamais une alerte à acquitter, jamais la dernière alerte en cours d'un genre (comme `injoignable` ou `base_export`). À la borne de 30 : d'abord le plus ancien doublon d'un genre à acquitter (le genre reste), puis la plus ancienne alerte d'un genre qui se lève seul, sauf `injoignable` (sa mesure la reposera) ; la plus ancienne en dernier recours, qu'aucun ensemble de genres d'aujourd'hui n'atteint. Un genre signalé qui n'est plus en cours est dit levé, même si sa levée est sortie de la liste ; à la borne seulement, un genre poussé dehors peut être dit levé, puis de nouveau signalé ;
- l'adresse se pose par `PUT /admin/atelier/relais` (`{"a": …}`), vérifiée par la porte puis rangée dans l'objet, jamais rendue ; une adresse vide la retire ; le geste entre au journal de l'atelier, sans l'adresse ; une adresse posée reçoit les alertes déjà en cours. `POST /admin/atelier/relais/essai` envoie un e-mail d'essai. `GET /admin/atelier/base` dit si le relais est actif (champ `relais`), les genres signalés, le dernier envoi, l'échec en cours (effacé par un envoi réussi, l'e-mail d'essai compris, ou quand plus rien n'attend) et l'état du déclencheur. Une adresse posée pendant un envoi, même la même, reçoit les alertes en cours à la passe suivante ;
- l'e-mail dit le genre, le message technique et l'heure de chaque alerte, le gel s'il y en a un, les genres levés : jamais un contenu, une adresse ou un secret. Borné à 4 000 caractères : les alertes en trop sont comptées, les levées et le détail restent. Un envoi refusé, ou sans réponse après 30 s, se reprend à la passe suivante et se voit dans `relais.echec` ; un envoi abouti mais plus lent que 30 s repart à chaque passe tant qu'il reste lent. Une alerte apparue puis levée entre deux passes (par sa mesure ou par une personne), ou pendant une panne de l'envoi, n'est jamais dite. Sans adresse, rien ne part ; l'état du déclencheur et l'alerte `injoignable` se tiennent quand même.

**La relecture de la PR 284** (indépendante, le 30.11.2026 ; chaque constat revérifié avant d'être présenté à Julien, corrigé sur son accord, « Oui, corrige tout ») :

| Constat | Gravité | Suite |
|---|---|---|
| Derrière dix alertes à acquitter en cours, `injoignable` était poussée hors de la liste aussitôt posée : jamais gardée, jamais envoyée (essayé : 25 minutes d'échecs, rien) | important | corrigé : jamais poussée hors de la liste |
| Un envoi qui ne répond jamais retenait le relais pour de bon (les passes suivantes perdaient leur statut) | mineur | corrigé : l'envoi borné à 30 s |
| Un relais en échec ne se voyait nulle part | mineur | corrigé : `relais.echec` (l'heure et le code) |
| La pose de l'adresse n'entrait pas au journal | mineur | corrigé : au journal, sans l'adresse |
| Une erreur de l'objet rendait 500, ou 400 comme une adresse refusée | mineur | corrigé : l'adresse vérifiée par la porte d'abord ; une erreur de l'objet rend 503 |
| Une alerte poussée hors de la liste sans être levée était dite levée, puis nouvelle | mineur | corrigé : levé seulement si la levée se lit dans la liste |
| Une panne de transmission qui va et vient pouvait envoyer un e-mail à chaque passe | mineur | corrigé : pas relayée (`injoignable` dit un atelier qui ne répond plus) |
| La borne du texte pouvait couper les levées | mineur | corrigé : les alertes en trop sont comptées |
| Une nouvelle adresse ne recevait pas les alertes en cours | mineur | corrigé |
| Cinq mutants passaient la suite au vert (une attente nulle par défaut, un 4xx compté réussi, les levées tues avec du nouveau, l'adresse journalisée par le relais ou par la route) | mineur | essais ajoutés |
| La commande de pose (`read -rs -p`) échouait sous zsh ; deux phrases inexactes ; « courriel » au lieu d'« e-mail » | mineur | corrigés |
| Le relais vit dans l'objet qu'il surveille : si l'objet ou le déclencheur tombe, rien ne part | limite | écrite (R53) |

**La seconde relecture** (les corrections relues comme du code neuf ; chaque constat revérifié, corrigé sur l'accord de Julien, « Oui, corrige ») :

| Constat | Gravité | Suite |
|---|---|---|
| Le défaut d'`injoignable` touchait aussi `base_export` : derrière dix alertes à acquitter, poussée dehors aussitôt posée (essayé) ; il existait avant cette PR, pour les clients aussi | important | corrigé : jamais la dernière alerte en cours d'un genre ; seuls partent les levées et les doublons qui se lèvent seuls |
| Un genre levé dont l'entrée sortait de la liste restait signalé pour toujours : sa réapparition n'envoyait rien (essayé) | important, rare | corrigé : oublié sans rien annoncer, sa prochaine apparition repart |
| « Jamais poussée hors de la liste » faux à la borne de 30 | mineur | écrit : la liste reste bornée à 30 |
| Une adresse posée pendant un envoi ne recevait pas les alertes en cours | mineur | corrigé : rien d'écrit si l'adresse a changé pendant l'envoi |
| L'échec restait affiché alors que plus rien n'attendait ; l'e-mail d'essai ne l'effaçait pas | mineur | corrigé |
| Un envoi plus lent que 30 s repart à chaque passe, pas « deux fois » ; une panne intermittente n'envoie rien ; l'acquittement d'`injoignable` ; « courriel » dans deux commentaires | mineur | écrits ou corrigés |
| Douze trous de la suite (la marge du texte, le compte des alertes en trop, la borne de 30, l'état après un échec, …) | mineur | essais ajoutés |
| La plateforme : un déclenchement cron peut durer 15 minutes, la limite de 30 s de `waitUntil` ne vaut que pour une requête HTTP (documentation de Cloudflare, Limits, mise à jour le 25.11.2026) : le relais, 2 min 30 au plus, tient | question | vérifiée |

**La troisième relecture** (le commit de la seconde relue comme du code neuf ; aucun constat important ; chaque mineur revérifié, corrigé sur l'accord de Julien, « Oui, corrige ») :

| Constat | Gravité | Suite |
|---|---|---|
| À la borne de 30, une alerte à acquitter seule de son genre partait avant des alertes de la base (une petite régression, en saturation seulement) | mineur | corrigé : à la borne, d'abord le plus ancien doublon à acquitter, puis la plus ancienne qui se lève seule, jamais `injoignable` |
| Une levée sortie de la liste avant la passe n'était jamais dite | mineur | corrigé : un genre signalé qui n'est plus en cours est dit levé (sous la borne, il l'a forcément été) |
| La même adresse reposée pendant un envoi ne recevait pas les alertes en cours | mineur | corrigé : la pose est comptée, et une passe qui la voit changer n'écrit rien |
| À la borne seulement : un e-mail en double, une levée perdue | mineur | réduit par la règle de la borne ; écrit |
| L'échec effacé dans l'envoi même : une erreur du stockage comptait un e-mail parti comme refusé | mineur | corrigé : effacé hors de l'envoi |
| Quatre trous de la suite (l'ordre « les levées d'abord », un e-mail d'essai refusé, la borne, l'oubli après un échec) ; un titre d'essai trop large | mineur | essais ajoutés ou repris |
| Trois phrases périmées (`docs/atelier.md`, l'en-tête de l'essai, une phrase de 5.12) | mineur | corrigées |

**Essais** : 24 essais (`porte/test/relais.test.js`) et celui du déclencheur repris ; la porte, 282 sur 282. Quarante-trois mutants du relais et de la tenue de la liste, essayés sur les seuls essais du relais et des alertes (deux essais de la phase 4, fragiles sous charge, ne comptent pas) : quarante-deux tués ; un survit, équivalent (le dernier recours de la borne de 30, qu'aucun ensemble de genres d'aujourd'hui n'atteint).

**Reste** : l'atelier n'a toujours pas de relevé de sa base (ni l'écart de recopie, ni la taille, ni le disque) : sans lui, ces alertes n'existent pas pour l'atelier ; l'âge du dernier export, lui, est jugé par son alarme (`base_export`). Le relevé demanderait de changer l'image (un déploiement en « remplacer ») : pas avant la migration.

**Pour le mettre en service**, sur l'ordre de Julien : la fusion, puis un déploiement en « garder » (le Worker seul ; aucun conteneur touché) ; puis Julien pose l'adresse, saisie en masqué (`read -rs`, comme au déroulé 6), et l'essai :

```bash
read -rs A && printf '{"a":"%s"}' "$A" | porte -X PUT -H "content-type: application/json" --data @- "$PORTE/admin/atelier/relais"; unset A
```

```bash
porte -X POST "$PORTE/admin/atelier/relais/essai"
```

### 5.13 L'essai sur le banc (question 21, 30.11.2026)

Sur l'accord de Julien (« Oui, les huit », point 4). Le banc `megga-agents-banc` redéployé à 11 h 54 UTC avec l'atelier du banc : la classe `Atelier` de la porte et les outils qu'elle emprunte, l'image de production, son objet nommé « megga » comme en production (`banc/src/phase1.js`, `CelluleAtelier` ; les commandes `/p5/…` dans `banc/src/index.js`). Seuls changent, pour un banc sans client : son environnement (ni annuaire, ni Stripe, ni pilotage ; le jeton d'administration dérivé du jeton du banc ; une porte injoignable) et les crochets de la réserve du banc. Le scénario : `banc/scenario_phase5.py`. Sa base « Neon » : une base neuve sur la branche Neon d'essai (`atelier_banc_202611301154`), fabriquée par le code de l'atelier lui-même, sans aucune donnée réelle (un catalogue, deux abonnements, une recharge, un code de parrainage, deux événements de Stripe au registre). Le scénario refuse l'hôte et le mot de passe de la production. Essayé d'abord en local, sur le Postgres d'essai : la fabrication, puis le vrai service de l'atelier qui démarre sur elle, lit et écrit (une porte en `http` refusée par l'atelier a été trouvée là, avant le banc).

**Mesuré** le 30.11.2026, de 11 h 54 à 12 h 00 UTC ([mesures/banc-atelier-2026-11-30.json](mesures/banc-atelier-2026-11-30.json)) :

| Étape | Mesure |
|---|---|
| le premier démarrage sur « Neon », juste après le déploiement | 192,3 s (une application de conteneurs neuve) |
| le gel | 2,2 s (l'arrêt doux) |
| le droit d'écriture retiré | 0,6 s ; une session restée ouverte, fermée ; ensuite la base en lecture seule, aucune autre session |
| la migration, de la demande à la bascule | 47,0 s : la copie 12,4 s, la vérification après une vraie restauration 15,6 s ; 9 lignes, 9 comparées, 0 écart (13 tables lues chez « Neon », 49 dans la base restaurée : une table absente compte comme vide) |
| le dégel, puis le service sur l'option B | 7,6 s ; la recopie active, l'amorce au protocole 3, la surveillance de 24 heures ouverte, aucune alerte |
| **le gel en tout**, du gel au service sur l'option B | **58,6 s** |
| une écriture sur l'option B (le catalogue), puis un export chiffré | 0,3 s ; l'export : 1 494 octets, 9 lignes, 0,6 s |
| la restauration depuis cet export (sa clé de données ouverte sur ce poste, par la clé d'essai du banc) | 15,4 s de la demande à la fin (le service 4,0 s), puis 9,1 s pour servir ; l'écriture est là |
| le retour arrière | 47,1 s (le service 36,9 s) ; 9 lignes, 9 comparées, 0 écart ; le service sur « Neon » en 7,6 s ; l'écriture de l'option B lue dans la branche |
| la sortie | ni adresse, ni mot de passe, ni clé |

**Ce que l'essai prouve** : la migration de l'atelier sur la vraie plateforme, avec la vraie classe `Atelier`, sa réserve et son entrée des exports ; la restauration depuis un export, dont l'import crée les tables de l'atelier ; le retour arrière, qui ramène chez Neon une écriture faite sur l'option B. **Ce qu'il ne prouve pas** : la durée de la copie de la vraie base `megga_atelier` (sa taille n'est pas connue), le rattrapage de Stripe (aucune clé sur le banc ; il se vérifie sur Neon, en production, après la question 23), le relais des alertes (5.12).

**Laissés en place** : l'atelier du banc, gelé sur « Neon », et la base `atelier_banc_202611301154` de la branche d'essai ; leur suppression attend l'accord écrit de Julien.

### 5.14 La clé de Stripe corrigée, et le rattrapage sur Neon (question 23, 30.11.2026)

**Vérifié d'abord, en lecture** (le tableau de bord de Stripe, dans le Chrome de Julien, à sa demande) : la clé restreinte « megga-agents » est celle de l'atelier. Son journal montre le refus de `GET /v1/events` à 10 h 05 min 15 s UTC (« more_permissions_required » : il lui manque « Events », en lecture). Le même journal donne la version d'API du compte : `2026-05-27.dahlia` (« Specified by account default »), la même que celle du point d'accès des webhooks. La clé n'a jamais été révélée ni copiée.

**Corrigé**, sur l'ordre de Julien (« Fais le nécessaire ») : le droit « Events » passé de « None » à « Read » sur cette clé, rien d'autre ; relu ensuite, enregistré. La valeur de la clé ne change pas.

**L'atelier relancé** (le rattrapage ne se refait qu'au démarrage), en production, sur Neon :

| Heure (UTC) | Étape |
|---|---|
| 12 h 15 min 08 s | le gel ; l'arrêt doux en 3,5 s |
| 12 h 15 min 12 s | le dégel |
| 12 h 15 min 24 s | l'atelier démarré, le rattrapage en cours |
| 12 h 15 min 29 s | `"ouvert": true, "rattrape": true`, aucune erreur ; 0 événement lu (aucun des cinq genres depuis le repère), 0 traité |

Une vingtaine de secondes sans atelier ; aucune alerte ensuite. Le vrai `GET /v1/events` (les genres, la date de début, les pages) a donc répondu à la requête de l'atelier, ce que seul le faux Stripe des essais avait fait jusque-là. R49 est levé.

### 5.15 Le relais en service (30.11.2026)

**Fusionné**, sur l'ordre de Julien (« Oui, les trois »), chaque PR avec sa CI entièrement verte et sa tête vérifiée : la PR 283 (`7e06a5f0`), la PR 284 (`640e74e5`), la PR 286 (`2e893e27`).

**Déployé**, sur l'ordre exprès de Julien (« Oui, déploie »), après l'annonce de ce que le déploiement ferait à Four Seasons Properties et à `megga-estates` (aucune coupure ; leur liste d'alertes tenue par la nouvelle règle) : le flux `déployer` (run 46437405768, lancé à 14 h 18 UTC), en « garder ». Rien de l'image n'avait changé depuis son dernier déploiement (la phase 5, 5.10), ni la configuration des conteneurs. La porte étiquetée `2e893e277c65` sert tout le trafic dès 14 h 18 min 52 s UTC ; aucune image construite.

**Vérifié**, sans adresse ni contenu affichés :
- les trois applications de conteneurs inchangées (modifiées à 10 h 03 et 10 h 04 UTC, par la phase 5) : l'atelier une instance, l'Europe deux ;
- l'atelier sur la nouvelle porte, sans gel ni alerte, son relais présent ; Four Seasons Properties et `megga-estates` sans alerte ;
- l'adresse posée par Julien (`PUT /admin/atelier/relais`, lancé par lui), au journal de l'atelier sans l'adresse ; l'e-mail d'essai reçu par Julien : l'envoi depuis l'objet de l'atelier marche (ce que les essais ne pouvaient pas montrer) ; `relais.actif` vrai, aucun échec ;
- dix minutes d'écoute de la porte, de 14 h 31 à 14 h 41 UTC : 16 événements, tous réussis, dont deux passes du déclencheur (l'évaluation des alertes et des recharges par l'atelier) ; aucune exception, erreur ni avertissement. Une première écoute, de 14 h 19 à 14 h 29 UTC, ne compte pas : sa lecture prenait chaque ligne pour un événement, et wrangler en écrit un sur plusieurs lignes ; elle n'a rien vu.

**Décidé par Julien** le même jour : personne n'est prévenu de la coupure de la console pendant le gel ; la migration au plus tôt.

**Contrôlé chez Stripe** (R47), en lecture seule, à 14 h 48 UTC, sur le compte du point d'accès de la porte : aucun événement des cinq genres de l'atelier dans les 30 derniers jours (la limite de la liste de Stripe), et aucun événement, de quelque genre, dont un webhook attend encore sa livraison. Le compte a bien des événements d'autres genres : le filtre marche. Aucune relance de Stripe d'un événement d'avant le repère ne peut donc arriver après la migration : R47 n'a plus d'objet. Julien décide alors la migration le jour même.

**Les exemplaires hors ligne de la clé privée des sauvegardes** (R28, question 7) : la clé de production, vérifiée contre la clé publique de la production, mise aussi en PDF d'une page pour l'impression ; Julien confirme les copies rangées (« c'est rangé »). Leur lieu n'est pas écrit ici.

### 5.16 La migration de l'atelier en production (30.11.2026)

Le déroulé 12, en production, sur l'ordre exprès de Julien (« Branche créée, migre »), après l'annonce de ce que la migration ferait : la console de MEGGA et l'espace des clients coupés pendant le gel ; Stripe et le déclencheur en 503, Stripe relivrant de lui-même ; aucun effet pour Four Seasons Properties ni pour `megga-estates` ; aucun déploiement. Les outils lancés depuis un worktree à jour de `main` (`2e893e27`), avec le fichier des adresses du dépôt principal ; aucun secret affiché.

**Relevé avant, en lecture** (14 h 58 UTC) : l'atelier sur Neon, sur la porte `2e893e277c65`, ni gel ni alerte ; son relais actif, sans échec ; le rattrapage `"rattrape": true`. Four Seasons Properties et `megga-estates` : la même porte, ni gel ni alerte. Aucun déploiement en cours (le flux `déployer` ne part qu'à la main).

**Chez Neon, en lecture seule** (de 15 h 01 à 15 h 03 UTC, sur l'accord de Julien, « Oui, les deux ») :
- `droits_neon.py … megga_atelier megga lire` : `"proprietaire_conforme": true`, `"lecture_seule": false`, `"recharges_en_double": 0` ; deux autres sessions ouvertes, celles de l'atelier qui tournait ;
- la taille, lue dans le catalogue seul (aucune ligne lue) : 9,03 Mo, 19 tables, 46 lignes estimées ; toutes dans le schéma `ai`, avec nos préfixes ou ceux d'Agno : aucune table hors de la copie. La table du registre de Stripe est là (R52).

**La branche** `avant-cloudflare-atelier` (`br-late-hill-barbzsss`), depuis « MEGGA Agents », la branche par défaut du projet, avec ses données de l'instant, sans expiration. Une première vérification, dans le Chrome de Julien, ne l'a pas trouvée : rien n'a été gelé. Puis elle a été créée dans son Chrome, sur son ordre (« Oui, crée-la »), à 15 h 14 min 45 s UTC, et relue : « Expires : Never ». La console de Neon propose « Auto-delete : After 1 day » par défaut : il faut choisir « Never » (déroulé 11, étape 1, repris).

**La migration** ([mesures/migration-atelier-2026-11-30.json](mesures/migration-atelier-2026-11-30.json)) :

| Heure (UTC) | Étape |
|---|---|
| 15 h 15 min 0,7 s | le gel ; l'arrêt doux en 4,3 s |
| 15 h 15 min 16 s | le droit d'écriture retiré, en 6,6 s : `"fait": true`, `"lecture_seule": true`, `"autres_sessions": 0` ; aucune session à fermer |
| 15 h 15 min 22,8 s | la migration demandée (`0705d6c41ebf742b`, lignée 1) |
| 15 h 15 min 23,0 s | le service « migration » lancé : la copie |
| 15 h 15 min 49,8 s | la copie faite, en 25,8 s : 46 lignes, 19 tables, 46 lignes comparées, 0 écart |
| 15 h 15 min 57,6 s | le service relancé : la vérification, après une vraie restauration depuis R2 |
| 15 h 16 min 25,4 s | la vérification faite, en 27,1 s : 46 lignes, 49 tables (une table absente compte comme vide), 46 comparées, 0 écart |
| 15 h 16 min 27,9 s | la bascule, 65,1 s après la demande ; l'atelier reste gelé |
| 15 h 16 min 45,0 s | le dégel, le compte rendu lu ; le service normal démarre aussitôt sur l'option B |

**Le gel en tout** : 104,3 s, du gel au dégel (58,6 s sur le banc, 5.13). La copie et la vérification ont pris 25,8 s et 27,1 s, contre 12,4 s et 15,6 s sur le banc, pour 46 lignes au lieu de 9. Le reste du temps : l'arrêt doux, le retrait du droit, et le temps entre deux étapes.

**Vérifié après le dégel** (de 15 h 16 à 15 h 23 UTC), sans adresse ni contenu affichés :
- `GET /admin/atelier/base` : `recopie.active: true`, le bail du service normal, le témoin de la lignée 1 passé de 1 à 2, `amorce.protocoles` [1, 2, 3] à 15 h 16 min 45 s, aucune alerte ; la surveillance ouverte du dégel au 01.12.2026 à 15 h 16 min 45 s UTC ;
- les exports : le mensuel et le quotidien juste après le dégel, à 15 h 16 min 44 s ; le quotidien : 46 lignes, 28 621 octets, 0,51 s ;
- le rattrapage, au premier démarrage sur l'option B : `"rattrape": true`, aucune erreur, 0 événement lu, 0 traité (aucun événement de Stripe pendant le gel) ;
- `GET /atelier/abonnements` et `GET /atelier/installations` répondent : aucun abonnement, aucune installation à ce jour ;
- le déclencheur : sa passe de 15 h 15 a reçu 503 (le gel), ce que dit `relais.declencheur` ; celle de 15 h 20 a réussi et l'a levé (statut 200). Aucun e-mail du relais : moins de 15 minutes ;
- Four Seasons Properties et `megga-estates` : la même porte, ni gel ni alerte, avant comme après ;
- dix minutes d'écoute de la porte (`wrangler tail`, de 15 h 18 à 15 h 28 UTC) : 209 événements, tous réussis, dont deux passes du déclencheur (15 h 20 et 15 h 25), la recopie de l'atelier par la réserve (80 appels, et 59 pour son bail) et nos lectures ; aucune exception, erreur ni avertissement.

**Ce qui reste chez Neon** : la base `megga_atelier`, en lecture seule (le droit d'écriture ne se rend que pour un retour arrière), et la branche `avant-cloudflare-atelier`, gardées jusqu'au retrait de Neon (plan, 6.6). Le retour arrière (déroulé 12, étape 6) est couvert par l'ordre de Julien jusqu'au 01.12.2026 à 15 h 16 UTC ; ensuite, sur son ordre.

**La surveillance** : pendant 24 heures, un relevé chaque heure, à la minute 22 (`GET /admin/atelier/base` : `alertes`, `surveillance`, `relais`, les exports ; le rattrapage ; les alertes des deux cellules) ; puis 14 jours, du 01.12 au 14.12.2026, un relevé chaque matin à 9 h 05, heure de Paris, par une tâche planifiée sur le poste de Julien (« releve-atelier-14-jours », en lecture seule ; elle ne tourne que si l'application est ouverte). Le relais des alertes et l'export de chaque nuit tournent sur la plateforme, sans ce poste.

**Ce que la migration ne prouve pas** : le traitement d'un événement de Stripe sur l'option B (aucun n'est arrivé, l'atelier n'a encore aucun abonnement), ni un relevé d'installation (aucune installation). R53 reste : l'atelier n'a pas de relevé de sa base (ni l'écart de recopie, ni la taille, ni le disque).

## 6. Ce que Julien doit décider, et l'ordre des étapes

1. **Relire la PR, puis « Fusionne et déploie »** : **fait le 30.11.2026** (5.10). Avec « remplacer » dans le flux `déployer` : la phase change le code de l'atelier et du noyau, donc l'image ; le déploiement remplace les conteneurs actifs (R45, question 20 ; aux heures creuses). Au premier démarrage, encore sur Neon, l'atelier écrit dans `megga_atelier` le propriétaire « megga », la table `megga_stripe_evenements`, la colonne `a_prevenir` de `megga_parrainages` et le repère du rattrapage (R52). Aucune autre base n'est touchée.
2. **La question 23** (le tableau de bord de Stripe) : les genres reçus par le point d'accès, sa version d'API et celle du compte, la clé de l'atelier. **Lu le 30.11.2026** : les cinq genres, en version `2026-05-27.dahlia` ; la clé ne peut pas lire les événements (R49). **Décidé** : Julien lui ajoute ce droit, puis l'atelier est relancé (5.11).
3. **La question 24** (les alertes de la base de l'atelier, R53) : une destination avant la migration, ou la surveillance à la main du déroulé 12. **Décidé le 30.11.2026** : le relais par la porte, avant la migration (5.11). **Construit** : 5.12.
4. **L'index unique des références de recharge chez Neon** ([phase-2.md](phase-2.md), constat 12) : proposé de ne pas le poser (la base quitte Neon) ; la base de l'option B l'a dès sa création, et `droits_neon.py … lire` compte les doublons avant le gel. **Décidé le 30.11.2026** : pas posé.
5. **La question 21** (l'essai sur le banc) : après la question 20 (R45) ; R46 est corrigé et déployé (PR 269). **Décidé le 30.11.2026** : oui, les 1er et 2 décembre (5.11). **Fait le 30.11.2026** (5.13) : 58,6 s de gel, 0 écart.
6. **La question 22** (la migration en production, déroulé 12) : au moins trois jours après le déploiement (R47), donc pas avant le 03.12.2026 à 10 h UTC ; la branche `avant-cloudflare-atelier` ; qui prévenir de la coupure de la console pendant le gel. **Décidé le 30.11.2026** : le jeudi 03.12, pas avant 11 h 05 UTC, vers 14 h UTC ; Thomas prévenu au moins (5.11). **Révisé le même jour** (5.15) : la migration le 30.11.2026, R47 levé par un contrôle chez Stripe ; personne n'est prévenu. La migration se fait sur l'ordre exprès de Julien, après l'annonce de ce qu'elle fera. **Fait le 30.11.2026** (5.16) : 65,1 s de la demande à la bascule, 104,3 s de gel en tout, aucun écart ; la surveillance de 24 heures, puis de 14 jours.
7. **R54** : la console n'enverra le statut que s'il a changé (phase 6).
8. **R58 et R59** (des ordres de livraison très improbables : deux abonnements payés ; ou une facture payée après la résiliation de son abonnement) : la refonte proposée par la relecture (le statut gardé par abonnement, le garde des dates seulement entre événements d'un même abonnement ou contre un geste de MEGGA, la résiliation posée avec le lien qu'elle défait), dans une PR à part après celle-ci, ou rien de plus que le journal et la console de MEGGA. **Décidé le 30.11.2026** : rien avant la migration ; revus après les 14 jours de surveillance.
