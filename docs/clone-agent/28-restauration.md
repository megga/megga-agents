# 28. Ramener un clone à un instant donné

Plan F2, 09.12.2026. Une instance de titulaire peut revenir à n'importe quelle seconde des 29 derniers jours, par une route d'administration fermée par défaut. Le retour n'a été joué que sur le banc local, qui ne sait pas le faire : le temps réel reste à mesurer sur un clone d'essai en ligne (section 5).

## 1. Ce que Cloudflare garde, et ce qui ne se rembobine pas

Chaque titulaire vit dans un Durable Object à stockage SQLite. Cloudflare garde 30 jours d'historique de ce stockage. On n'y revient que depuis le code de l'instance elle-même, en trois appels : `getBookmarkForTime(instant)` donne le signet de l'instant, `onNextSessionRestoreBookmark(signet)` arme le retour et rend le signet de l'état présent (pour annuler), puis `ctx.abort()` redémarre l'instance, qui repart de l'état armé. Aucune commande `wrangler` ne le fait de l'extérieur.

L'annuaire (D1 `megga-clone-annuaire`) a son propre retour en arrière (`wrangler d1 time-travel`), mais il porte tous les titulaires : le rembobiner pour un seul en ramènerait mille. Il n'est jamais rembobiné par cette procédure. Ce qu'il tient reste donc celui d'aujourd'hui : les sessions et leur génération, la coupure, l'offre, le statut de l'abonnement, les parrainages.

Le moteur local des Workers (workerd sous `wrangler dev` et sous les essais) répond « This Durable Object's storage back-end does not implement point-in-time recovery » aux deux premiers appels (sonde du 09.12.2026, wrangler 11.20.0).

## 2. La route

`POST /interne/admin/restaurer`, à la clé d'administration, avec `{ titulaire, quand }` (un instant en millisecondes) ou `{ titulaire, signet }` (pour annuler un retour). Code : `clone/src/porte/restauration.ts`, et dans l'instance `armerRestauration` et `redemarrer`.

| Règle | Pourquoi |
|---|---|
| `RESTAURATION` vaut `fermee` en production ; en `essai`, seuls les titulaires de `RESTAURATION_TITULAIRES` ; aucun mode ouvert à tous ; fermée, la route répond 404 | une restauration se décide titulaire par titulaire |
| le titulaire est actif dans l'annuaire et déjà coupé (`/interne/admin/couper`), sinon 409 | aucun tour ni envoi pendant le retour |
| l'instant est entre 29 jours et une minute avant maintenant, et après la naissance du titulaire | un jour de marge sur la fenêtre de Cloudflare ; avant sa naissance, l'instance serait vide alors que l'annuaire la dit active |
| le signet a la forme d'un signet de Durable Object (minuscules hexadécimales) | rien d'autre ne part au stockage |
| après le redémarrage, la porte recoupe l'instance aussitôt | l'état rendu peut dater d'avant la coupure |
| la route ne relance jamais le clone | MEGGA vérifie d'abord (section 3) |

Réponse : `{ signet, annuler, arme_ms, redemarre_ms, total_ms }`. Le signet `annuler` est à garder : il ramène l'instance à l'état d'avant le retour. Sur le moteur local, la route répond 501 et n'arme rien.

## 3. La procédure

1. Fixer l'instant : la dernière seconde où les données du titulaire étaient justes. Noter l'heure en UTC et en millisecondes.
2. Ouvrir la route pour ce titulaire seul : `RESTAURATION=essai`, `RESTAURATION_TITULAIRES=<t_…>`, puis redéployer la porte. C'est un déploiement, fait par Thomas ou Julien.
3. Couper le clone : `POST /interne/admin/couper { titulaire }`. Le titulaire reçoit « MEGGA a mis votre clone en pause. ».
4. Revenir à l'instant : `POST /interne/admin/restaurer { titulaire, quand }`. Garder `annuler` hors du dépôt, avec la date.
5. Vérifier, clone toujours coupé : la fiche (`GET /interne/admin/titulaire?id=…`), le relevé et, avec l'accord du titulaire, ce qu'il voit. Une lecture en clair prouve que la clé de l'instance s'ouvre encore (section 4, la clé de zone).
6. Réconcilier ce que le retour a fait revenir ou disparaître (section 4), avant toute relance.
7. Si le résultat est faux : `POST /interne/admin/restaurer { titulaire, signet: annuler }`, puis reprendre en 1.
8. Relancer : `POST /interne/admin/relancer { titulaire }`. Refermer la route (`RESTAURATION_TITULAIRES` vidé, porte redéployée).

## 4. Ce qu'un retour fait revenir ou disparaître

Tout ce qui est dans l'instance revient à l'instant ; tout ce qui est hors d'elle reste au présent. Les écarts entre les deux sont à traiter un par un.

| Dans l'instance | Effet du retour | À faire |
|---|---|---|
| crédits, consommation, factures créditées (`stripe_vus`, `credits_vus`, compteurs) | les crédits achetés après l'instant disparaissent ; ceux consommés reviennent ; un événement de Stripe d'après l'instant est oublié et Stripe ne le relivrera pas | relire chez Stripe les factures et événements d'après l'instant et les réappliquer (aucun outil pour cela aujourd'hui) |
| jetons des comptes branchés (`comptes.jetons_c`, applications, outils tiers) | un compte débranché après l'instant revient branché ; un jeton renouvelé entre-temps revient à l'ancien, que le fournisseur peut avoir déjà invalidé | redébrancher ce que le titulaire avait retiré ; lui demander de rebrancher ce qui ne répond plus |
| mails, envois et échéances (`episodes`, `sorties`, `echeances`) | un envoi fait après l'instant est oublié ; s'il était encore une échéance à l'instant, il peut repartir à la relance. Coupé, le clone traite encore les échéances `envoi`, `expiration` et `abonnement` | lire le journal des envois d'après l'instant (chez le fournisseur de mail) et retirer les échéances déjà faites avant de relancer |
| la clé de l'instance, enveloppée par la clé de zone | si la clé de zone a tourné après l'instant et que l'ancienne a été retirée, l'instance ne s'ouvre plus | ne retirer une ancienne clé de zone que 30 jours après sa rotation, ou garder `CLE_ZONE_*` avec l'ancienne le temps du retour |
| réglages, pause, coupure, version du schéma | reviennent à l'instant ; la porte recoupe ; une instance d'avant une migration la repasse au redémarrage | rien de plus |
| connexions et activité du compte | les traces d'après l'instant disparaissent ; les sessions, elles, sont dans l'annuaire et restent valables ou révoquées comme aujourd'hui | noter dans le journal de l'équipe qu'un retour a eu lieu |

Un titulaire effacé n'est jamais ramené : l'annuaire ne le dit plus actif, la route répond 404.

## 5. Ce qui a été mesuré

Banc local, 09.12.2026, `clone/e2e/restauration.mjs` sur un titulaire d'essai (`e2e/demarrer.sh`, avec `RESTAURATION=essai` pour lui) : le script pose un repère « Avant », note l'instant, pose « Apres », coupe le clone, demande le retour, puis rend le titulaire comme il était.

| Étape | Résultat |
|---|---|
| couper | 20 ms |
| revenir à l'instant | 501, rien n'est armé : le moteur local ne sait pas le faire |
| relancer, retirer les repères | 7 ms ; titulaire relancé, plus de repère |

Les essais `clone/test/restauration.test.ts` tiennent les refus de la section 2 et le cas local (501, données et coupure intactes).

Le temps d'un vrai retour n'est donc pas mesuré. Pour le mesurer, sur un clone d'essai en ligne où la route est ouverte pour un titulaire d'essai :

```
PORTE_URL=https://… SESSION=… TITULAIRE=t_… CLE_ADMIN=… node clone/e2e/restauration.mjs
```

Le script dure un peu plus de deux minutes (deux attentes d'une minute, la route refusant un instant plus récent). Il vérifie que « Avant » est là et « Apres » absent après le retour, lus en clair, que le clone est resté coupé, puis que l'annulation rend les deux repères. Il imprime les durées : `couper_ms`, `restaurer_ms` (dont `retour_arme_ms` et `retour_redemarre_ms`), `premiere_lecture_ms`, `annuler_ms`, `relancer_ms`.

## 6. Ce qui manque

- Le passage en ligne : un clone d'essai, la route ouverte pour un titulaire d'essai, le script joué. Il dira le temps réel et deux choses que le banc local ne peut pas dire : si l'alarme de l'instance revient avec le stockage, et si une échéance due part entre le redémarrage et la recoupure (quelques millisecondes, la porte rappelant l'instance aussitôt).
- La réconciliation de l'argent : rejouer les événements de Stripe d'après l'instant. Sans elle, un retour peut faire perdre au titulaire des crédits payés.
- La liste des envois d'après l'instant, pour ne pas renvoyer un mail déjà parti.
- La règle de garde des anciennes clés de zone (30 jours après une rotation), à écrire dans la procédure de rotation.
- Un retour de l'annuaire seul, pour une panne de D1 : `wrangler d1 time-travel restore` le fait pour tous les titulaires d'un coup ; sa procédure n'est pas écrite ici.
