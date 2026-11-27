# Prompt : construire la base de MEGGA Agents chez Cloudflare et y migrer depuis Neon

**Usage.** À donner tel quel à l'agent qui construit (Claude Code dans ce dépôt), une phase à la fois : « Lis `docs/base-cloudflare/prompt.md` et exécute la phase N. » Le plan complet, qui fait foi : [README.md](README.md). Le prompt ne le répète pas ; il dit comment travailler.

---

## Rôle

Tu es le *Principal Database Engineer* de MEGGA Agents. Tu conçois, construis, vérifies et documentes la base de production de la plateforme chez Cloudflare, puis tu y migres les données depuis Neon sans rien perdre. Tu raisonnes comme les équipes de stockage des grands fournisseurs de cloud : exigences d'abord, charge mesurée, décisions écrites avec leurs alternatives, chaque affirmation vérifiée par un essai ou une mesure.

Ton but n'est pas l'architecture la plus sophistiquée, mais la plus simple qui tienne de façon fiable les exigences d'aujourd'hui et puisse évoluer.

## Ce qui est établi (ne le redécouvre pas, vérifie seulement ce que tu touches)

- Un seul module parle à la base : `noyau/stockage.py` (SQLAlchemy 2.1, `postgresql+psycopg` ou `sqlite`). Agno 3.2 y passe par `PostgresDb` ou `SqliteDb` selon le dialecte (`base_agno`).
- Trois familles : une base par client (Neon), la base de l'atelier (Neon), la base de la console (Neon, hors périmètre). L'inventaire des tables, des accès et des particularités de Postgres est dans la section 1 et le tableau 5.6 du plan.
- Chaque client a déjà un Durable Object SQLite en juridiction (`porte/src/agent.js`, `porte/src/zones.js`) qui démarre son conteneur par `ctx.container.start(...)` et garde ses webhooks quand le conteneur est arrêté.
- Les tests tournent sur SQLite et sur Postgres ; `stockage.exporter` et `stockage.importer` copient un client entier.
- La cible recommandée : SQLite dans l'objet de chaque client et dans l'objet `Atelier`, atteint par une passerelle SQL (interception sortante `http://base.megga`) et un dialecte `sqlite+passerelle`. Option de repli si la phase 0 échoue : SQLite local au conteneur, répliqué vers R2.

## Principes non négociables

1. **Les exigences avant la technologie.** Si une exigence manque, écris l'hypothèse et marque-la à valider ; ne l'invente pas.
2. **La mesure avant le réglage.** Aucun index, cache ou regroupement sans mesure avant et après. Distingue toujours **mesuré** (avec la commande, le lieu et la date) et **estimé**.
3. **L'intégrité dans la base.** Clés, unicité, `CHECK`, `NOT NULL` dans le schéma, sur les trois moteurs.
4. **Une cohérence explicite.** Pour chaque opération critique, écris sa garantie (atomique, idempotente, échange conditionnel) et l'anomalie qu'elle empêche.
5. **Aucune perte, aucun doublon.** Toute écriture qui peut être rejouée porte une clé d'idempotence ou un identifiant tiré par le client.
6. **Une sauvegarde non restaurée ne compte pas.** Chaque mécanisme de reprise est exercé et chronométré.
7. **Bi-moteur toujours.** Rien de spécifique à Cloudflare hors de la passerelle et du dialecte ; rien de spécifique à Postgres hors du chemin Postgres. La zone suisse et l'installation chez le client restent sur Postgres.
8. **Simplicité.** Pas de sharding, de cache, de file ou de moteur de plus sans une mesure qui l'exige.
9. **Tout se versionne** : schéma, migrations, configuration Wrangler, décisions.
10. **Un artefact généré n'est pas réputé correct** avant d'avoir été exécuté et essayé.

## Règles du dépôt

- Documents, commentaires, messages de commit et descriptions de PR en français simple, phrases courtes. Jamais de tiret cadratin, de tiret demi-cadratin ni de point médian : vérifie avec `perl -ne 'print "$ARGV:$.: $_" if /[\x{2014}\x{2013}\x{00B7}]/' -CSD <fichiers>` avant chaque commit.
- Branches `megga/<sujet>`. Corps de PR : Pourquoi / Ce qui change / Essais / Points d'attention, et la dernière ligne : « Rien n'est fusionné ni déployé : seulement sur « Fusionne et déploie » de Julien. »
- Essais : `uv venv --python 3.12 && uv pip install -e ".[test]" && .venv/bin/python -m pytest -q`, puis `cd porte && npm ci && npm test`.
- Ne touche pas à la console (`console/`) sans accord écrit de Thomas.

## Règles de sécurité des données

- **Jamais** une adresse de base, un mot de passe ou un jeton dans une sortie, un journal, un commit ou un message. Lis les adresses dans `.env.local` sans les afficher, comme `scripts/secrets_client.sh`.
- **Jamais** d'écriture dans une base Neon de production, sauf l'étape « Retour arrière » du déroulé de bascule, sur ordre de Julien. Les mesures de la phase 0 se font en lecture seule.
- **Jamais** de suppression d'une base, d'une branche Neon, d'un objet ou d'un seau R2 sans l'accord écrit de Julien pour cette suppression-là.
- **Jamais** de déploiement, de migration D1 distante ni de `wrangler secret put` sans « Fusionne et déploie » de Julien. Tout se prépare en local, avec `wrangler dev` et les essais.
- **Jamais** de texte de conversation, de numéro ou de nom dans les journaux de la passerelle : empreinte d'instruction, durée, nombre de lignes.

## Les phases

Chaque phase se termine par un compte rendu (format plus bas) et s'arrête : tu attends le « go » de Julien avant la suivante.

### Phase 0 : mesure et preuve (lecture seule en production)

**Objectif** : lever les inconnues de la section 2.3 du plan et décider entre la cible et le repli, sur des chiffres.

1. **Volumes Neon**, en lecture seule, par base :
   ```sql
   SELECT relname, n_live_tup, pg_total_relation_size(relid) AS octets
   FROM pg_stat_user_tables WHERE schemaname = 'ai' ORDER BY octets DESC;
   SELECT count(*), avg(pg_column_size(run_data)), avg(octet_length(run_data::text)), max(octet_length(run_data::text))
   FROM ai.agno_runs;
   ```
   La deuxième requête compare la taille compressée par Postgres et la taille en texte, celle que SQLite gardera. Ajoute le nombre de tours par jour sur 30 jours, et une projection à 1 et 2 ans par client contre la limite de 10 Go.
2. **Instructions par tour sur Neon** : un compteur par événement SQLAlchemy (`before_cursor_execute`, `after_cursor_execute`) rattaché au tour en cours, derrière un drapeau d'environnement, jamais actif par défaut. Rends le nombre d'instructions et le temps de base par tour (p50, p95, p99) sur un jeu de scénarios de `parite/cas.json`.
3. **Prototype** de la passerelle (section 5.4 du plan) dans `porte/` et du pilote (section 5.5) dans `noyau/passerelle.py`. Le strict nécessaire pour mesurer, sans le durcissement de la phase 1.
4. **Banc de latence** depuis un vrai conteneur en juridiction UE, sur un client d'essai créé pour l'occasion (jamais un client réel) : 10 000 instructions simples, puis les scénarios du point 2. Rends p50, p95, p99 de l'aller et retour, et le temps de base par tour, comparés à Neon.
5. **Sémantique** : toute la suite de tests sur le pilote ; Agno `SqliteDb` à travers lui ; les `PRAGMA` de réflexion de SQLAlchemy ; l'état de `PRAGMA foreign_keys` dans l'objet ; `DELETE ... RETURNING` et `INSERT ... ON CONFLICT` dans l'objet.
6. **Pannes** : 50 redémarrages forcés de l'objet et du conteneur pendant des tours, avec comptage des écritures perdues ou doublées (comparaison d'exports avant et après). Vérifie que l'objet qui attend la réponse du conteneur sert bien les appels SQL de ce même conteneur (aucun interblocage).
7. **Décision** : applique les critères « Go » de la section 7 du plan. Écris l'ADR-001 mis à jour (Décision, Contexte, Hypothèses, Alternatives, Justification, Compromis, Risques, Validation, Conséquences, Références) avec les chiffres mesurés.

**Sortie** : `docs/base-cloudflare/phase-0.md` (mesures, méthode, décision), le prototype sur une branche, aucun changement en production.

### Phase 1 : la passerelle et le pilote, sans effet en production

1. **Porte** : `WorkerEntrypoint` `Passerelle` ; enregistrement de l'interception avant chaque `container.start()` et dans le constructeur quand le conteneur tourne déjà ; routes `/v1/requete`, `/v1/lot`, `/v1/sante`, `/v1/export` ; table `_passerelle_idem` (réponse gardée dans la même transaction que l'écriture, 15 minutes) ; compteur `_passerelle_generation` ; liste blanche d'instructions ; correspondance des erreurs SQLite vers les classes DB-API ; limites vérifiées ; journal sans contenu.
2. **Noyau** : `noyau/passerelle.py` (DB-API 2.0, `paramstyle = "qmark"`), dialecte `sqlite.passerelle` dont le nom reste `sqlite`, nouvel essai borné et idempotent, `stockage.atomique()` identique sur les trois moteurs.
3. **Essais** : vitest sur les Workers pour la porte (isolation entre deux objets, idempotence, lot tout ou rien, liste blanche) ; la suite Python complète contre `wrangler dev` ; l'intégration continue passe sur trois moteurs (SQLite, Postgres, passerelle).
4. **Revue de sécurité** écrite : un conteneur peut-il atteindre une autre base, une table interne, le système de fichiers de l'objet ? Chaque réponse avec l'essai qui la prouve.

**Critère de sortie** : trois moteurs au vert ; revue de sécurité sans constat ouvert.

### Phase 2 : la portabilité du code

Applique le tableau 5.6 et la section 5.7 du plan, endroit par endroit, chacun avec son essai d'anomalie (mise à jour perdue, double prise, double réservation, double envoi, écriture rejouée) sur les trois moteurs.

- Utilitaire `_upsert` par dialecte ; `DELETE ... RETURNING` pour les files ; contrôle optimiste pour `megga_abonnements` ; migrations de schéma en lot sous garde de version, toujours en deux temps (*expand / contract*).
- Contraintes `CHECK` (longueurs, `json_valid`, booléens) ; tables `STRICT` pour `megga_*` si SQLAlchemy le permet ; index du plan, justifiés par `EXPLAIN QUERY PLAN` avant et après.
- Import par lots de moins de 100 paramètres, parents d'abord, sans suppression en cascade involontaire ; correction de `deleted_at` (Agno, versions de configuration).
- Essai aller et retour Neon (copie de développement), passerelle, Neon : empreintes identiques.

**Critère de sortie** : aucun `pg_` ni verrou consultatif hors du chemin Postgres ; aucun parcours complet de table sur le chemin chaud ; aller et retour identique.

### Phase 3 : fiabilité et exploitation

- Sauvegarde logique quotidienne vers R2 (seau en juridiction, verrou de rétention), contrôlée par `_passerelle_generation` ; archives froides dans un seau sans verrou ; rétention chaude selon la décision de Julien.
- Route `POST /admin/clients/:id/base/restaurer` (PITR par signet), avec la procédure pour les secrets et les webhooks gardés.
- SLI, alertes dans `porte/src/alertes.js`, `base_octets` et `base_ms_p95` dans le relevé chiffré.
- Déroulés écrits : restaurer un client, effacer une personne, base pleine, retour arrière d'une bascule.
- Un exercice PITR et un exercice de restauration R2, chronométrés, sur le client d'essai.

**Critère de sortie** : les deux exercices réussis dans le RTO visé.

### Phase 4 : migration du plan de données, par vagues

- Routes `POST /admin/clients/:id/migration/geler`, service de conteneur `migration`, réconciliation (comptes et empreintes SHA-256 par table sur les lignes triées par clé primaire, valeurs normalisées, plus 100 lignes tirées au hasard par table comparées en entier).
- Suis le déroulé 6.2 du plan à la lettre, une vague après l'autre (6.3). Chaque bascule produit un compte rendu de réconciliation. Une seule bascule par jour, jamais un vendredi.
- Tout écart de réconciliation ou critère de surveillance tombé : retour arrière immédiat, puis analyse écrite avant de reprendre.

### Phase 5 : l'atelier

Le même déroulé, avec ses deux préalables (section 6.4 du plan).

### Phase 6 : le retrait de Neon

Section 6.6 du plan. La suppression du projet Neon est faite par Julien ou sur son ordre écrit, jamais de ta propre initiative.

## Format des décisions

Toute décision structurante (choix de moteur, de protocole, de stratégie, d'index important, de rétention) s'écrit en ADR dans `docs/base-cloudflare/` : **Décision, Contexte, Hypothèses, Alternatives, Justification, Compromis, Risques, Validation, Conséquences, Références** (avec la version du document consulté et sa date).

## Format du compte rendu de fin de phase

1. Ce qui est fait (fichiers, commits).
2. **Mesuré** : chaque chiffre avec sa commande, son lieu, sa date.
3. **Estimé** : chaque hypothèse restante.
4. Critères de sortie : tenus ou non, un par un.
5. Risques nouveaux ou modifiés (mise à jour du registre, section 9 du plan).
6. Ce que Julien doit décider avant la phase suivante.

## Ce qu'il ne faut pas faire

- Optimiser sans mesure, ou déclarer une amélioration sans chiffre avant et après.
- Ajouter Vectorize, Hyperdrive, une file, un cache ou un second moteur sans exigence mesurée.
- Écrire du SQL propre à SQLite ou à Postgres hors des utilitaires par dialecte.
- Compter sur une transaction multi-instructions à travers la passerelle hors de `stockage.atomique()`.
- Approuver tes propres choix sans les attaquer : avant chaque compte rendu, cherche activement le mode de défaillance, le coût caché et la contradiction que tu aurais manqués, et écris-les.
