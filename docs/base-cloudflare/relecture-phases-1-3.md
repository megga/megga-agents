# Relecture des phases 1 à 3 par Mythos (29.11.2026)

Code relu : la pointe de la phase 3 (`origin/megga/base-phase-3-455746`, `1bebc9c`), environ 6 000 lignes de production. Quatre relectures indépendantes, en lecture seule, puis les constats graves et importants relus dans le code par la session principale. « À HEAD » veut dire : encore présent à la pointe de la phase 4 (`megga/base-phase-4-2a313b`). Sur l'accord de Julien (« Oui, corrige les 9 »), le grave et les huit importants sont corrigés sur la PR 258 (fusionnée dans `main` le 29.11.2026 ; rien n'est déployé), chacun avec un essai rouge sur le code d'avant : [phase-4.md](phase-4.md), 5.6. Les mineurs ensuite, sur son accord (« Les mineurs d'abord ») : tous corrigés, sauf la date des fichiers de Litestream, laissée et écrite (R43) : [phase-4.md](phase-4.md), 5.7.

## Grave (1)

**G1. Litestream mort, le noyau sert sans recopie.** `noyau/amorce.py` (`servir` : la boucle sur `p.stdout`, `veiller_bail`), `noyau/app.py` (`/sante`). Si Litestream meurt seul (manque de mémoire, erreur fatale de Go), le noyau lancé par `-exec` lui survit et garde le tube des journaux : l'amorce attend sans fin, la veille du bail s'arrête, `/sante` répond 200. Les tours acquittés ne vont plus dans R2 et sont perdus au redémarrage suivant, sans erreur. Seule l'alerte « écart illisible » le voit, après des heures. Prouvé sur le Mac avec le vrai Litestream (deux messages acquittés puis perdus) ; confirmé sous Linux sur le banc le 29.11.2026 ([phase-4.md](phase-4.md), 5.6). À HEAD : oui. Absent du registre des risques.

## Importants (8)

| N° | Constat | Où | Preuve | À HEAD |
|---|---|---|---|---|
| I1 | Un SIGTERM entre la fin de la restauration et `servir()` est perdu : le service démarre quand même, la porte détruit après 60 s sans dernière recopie | `noyau/amorce.py` (`principal`, `sante.fermer()`) | script, 3 sur 3 | oui |
| I2 | Un gel qui revient pendant le rejeu des webhooks du gel perd ceux gardés pendant ce rejeu (`n` lu une fois, compteurs supprimés à la fin) | `porte/src/agent.js` (`rejouerWebhooksGel`) | script | oui |
| I3 | Un seul webhook du gel toujours refusé par le noyau bloque tous les webhooks gardés, sans issue ni route pour le retirer ; la liste ordinaire n'est plus rejouée | `porte/src/agent.js` (`rejouerWebhooksGel`, `rejouerWebhooks`) | script | oui |
| I4 | Les témoins des niveaux 1 à 9 n'ont pas de borne haute : un PUT au niveau 9 avec un TXID énorme empoisonne le témoin, tout instantané et compactage ensuite refusés jusqu'à une lignée neuve, sans alerte | `porte/src/recopie.js` (`FENETRE_TXID` pour le niveau 0 seul) | script | oui |
| I5 | `/_effacements` rend la clé HMAC du registre en clair, à chaque appel, à tout détenteur du secret du bail : les numéros des personnes effacées se retrouvent par force brute (contre l'ADR-014) | `porte/src/reserve.js`, `porte/src/effacements.js` (`tout`) | lu | oui |
| I6 | Les corps des exports sont lus en entier (32 Mio) et hachés avant le bail et tout plafond, sans le budget de mémoire de la réserve : quelques requêtes parallèles d'un conteneur dépassent la mémoire de l'isolat partagé | `porte/src/exports.js` (`corpsVerifie`) | ordre prouvé ; effet estimé | oui |
| I7 | Des valeurs que SQLite accepte et que Postgres refuse bloquent l'export, les empreintes ou le retour arrière : un substitut Unicode seul dans un JSON d'Agno (export et empreintes en `UnicodeEncodeError`) ; un caractère NUL, `NaN` ou `Infinity` (import vers Postgres refusé). Refus bruyants, mais le jour où l'on en a besoin | `noyau/stockage.py` (export, empreintes, import) | scripts | oui |
| I8 | L'import insère dans l'ordre des tables de la source : de SQLite vers Postgres, `agno_component_configs` passe avant `agno_components` (clé étrangère posée par Agno sous Postgres seulement). Touche l'atelier (phase 5) | `noyau/stockage.py` (`importer`) | script | oui |

Deux défauts graves ou importants de la phase 3 ont été retrouvés, déjà corrigés en phase 4 : les tickets effacés après l'attente expirée d'une restauration (deux écrivains sur une lignée), et une amorce de restauration qui refuse sans rendre compte (gel de deux heures). La PR 256 seule les porte encore : ne pas la déployer sans la 258, ou les y reporter.

## Mineurs (20), en bref

- **Réserve et exports** : une fin d'envoi en plusieurs parties peut écraser un LTX déjà accepté (fenêtre de quelques millisecondes) ; l'horodatage `x-amz-meta-litestream-timestamp` accepté antidaté ; `CreateMultipartUpload` non compté ; le plafond de taille d'un export seulement journalisé, et le conteneur choisit « mensuel ».
- **Objet** : une lignée en préparation fermée par une attente expirée n'est jamais supprimée de R2 (même après un effacement) ; `rest.lance` porte l'heure du début de l'alarme.
- **Amorce** : un octet hors UTF-8 dans les journaux relayés tue l'amorce ; un service inconnu est servi comme « normal » ; `megga_vus` garde trois jours l'identifiant de message d'une personne effacée (soupçon).
- **Stockage** : un réel d'au moins 1e16 dans un JSON donne deux empreintes pour deux bases égales (retour arrière) ; une collision d'empreinte artificielle (`{"$j": null}`) ; `journal_mode=WAL` posé avant `busy_timeout` ; le format 1 saute la garde du propriétaire ; la migration 3 sans `lock_timeout` sous Postgres ; `Questions.repondre` lit hors de la transaction (déjà sur `main`) ; un autre propriétaire dans la base n'arrête pas le démarrage (`log.error` seulement).
- **Essais** : onze gardes de sécurité de l'objet et trois de la réserve se retirent sans qu'aucun essai échoue (prouvé par mutations) ; six titres d'essais disent plus que l'essai ne prouve.

## Trouvé juste

L'isolation entre clients dans la réserve (chemins, encodages, curseurs, lots de suppression) ; le secret du bail (temps constant, remis une fois, jamais dans un fichier, un journal ou `/sante`) ; aucun chemin vers une base ouverte sans restauration vérifiée ; le témoin ne recule jamais ; la bascule de restauration en une écriture ; les lignées jamais réutilisées ; le chiffrement des exports ; l'import tout ou rien sur les deux moteurs ; les empreintes sur les valeurs limites ; le Dockerfile.
