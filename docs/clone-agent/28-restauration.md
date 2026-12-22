# 28. Ramener un clone à un instant donné

Plan F2, 09.12.2026. Une instance de titulaire peut revenir à n'importe quelle seconde des 29 derniers jours, par une route d'administration fermée par défaut. Le retour n'a été joué que sur le banc local, qui ne sait pas le faire : le temps réel reste à mesurer sur un clone d'essai en ligne (section 5). Tant que ce passage n'est pas fait, la route ne sert pas pour un vrai titulaire.

## 1. Ce que Cloudflare garde, et ce qui ne se rembobine pas

Chaque titulaire vit dans un Durable Object à stockage SQLite. Cloudflare garde 30 jours d'historique de ce stockage. On n'y revient que depuis le code de l'instance elle-même, en trois appels : `getBookmarkForTime(instant)` donne le signet de l'instant, `onNextSessionRestoreBookmark(signet)` arme le retour et rend le signet de l'état présent (pour annuler), puis `ctx.abort()` redémarre l'instance, qui repart de l'état armé. Aucune commande `wrangler` ne le fait de l'extérieur.

L'annuaire (D1 `megga-clone-annuaire`) a son propre retour en arrière (`wrangler d1 time-travel`), mais il porte tous les titulaires : le rembobiner pour un seul en ramènerait mille. Il n'est jamais rembobiné par cette procédure. Ce qu'il tient reste donc celui d'aujourd'hui : les sessions et leur génération, la coupure, l'offre, le statut de l'abonnement, les parrainages.

Le moteur local des Workers (workerd sous `wrangler dev` et sous les essais) répond « This Durable Object's storage back-end does not implement point-in-time recovery » aux deux premiers appels (sonde du 09.12.2026, wrangler 11.20.0).

## 2. La route

`POST /interne/admin/restaurer`, à la clé d'administration, avec `{ titulaire, quand }` (un instant en millisecondes) ou `{ titulaire, signet }` (pour annuler le dernier retour). Code : `clone/src/porte/restauration.ts` ; dans l'instance, `armerRestauration`, `redemarrer` et `apresRestauration` ; la garde dans `clone/src/titulaire/magasin.ts` (`enRestauration`).

| Règle | Pourquoi |
|---|---|
| `RESTAURATION` vaut `fermee` en production ; en `essai`, seuls les titulaires de `RESTAURATION_TITULAIRES` ; aucun mode ouvert à tous ; fermée, la route répond 404 | une restauration se décide titulaire par titulaire |
| tant que `RESTAURATION` vaut `essai` et que le titulaire est dans la liste, son instance se tient pour coupée par MEGGA, dès sa construction, quel que soit l'état que le retour lui a rendu | l'état rendu peut dater d'avant la coupure : ni alarme, ni envoi, ni message ne part entre le redémarrage et la recoupure. Une liste oubliée laisse le clone coupé ; repasser à `fermee` avec la liste remplie lève cette garde. La fiche et le relevé lisent la coupure propre de l'instance et peuvent dire « non coupé » pendant que la garde coupe tout |
| le titulaire est actif dans l'annuaire et déjà coupé (`/interne/admin/couper`), sinon 409 | la coupure est notée dans l'instance et dans l'annuaire avant le retour |
| l'instant est entre 29 jours et une minute avant maintenant, et après la naissance du titulaire, dans l'annuaire comme dans l'instance | un jour de marge sur la fenêtre de Cloudflare ; avant sa naissance, l'instance serait vide alors que l'annuaire la dit active |
| un signet n'est accepté que s'il est celui que le dernier retour de ce titulaire a rendu, gardé dans son instance dès l'armement, et depuis moins de 24 heures | personne ne fait passer à un titulaire le signet d'un autre, ni un signet inventé, ni un vieux signet qui déferait des jours d'activité ; un retour armé mais pas appliqué se désarme par lui |
| un témoin est écrit dans l'instance juste après l'armement ; encore là après le redémarrage, le retour n'a pas eu lieu (502) | la route ne dit jamais « fait » sans preuve |
| après le redémarrage, l'instance écrit la trace du retour (sa date, l'instant visé, le signet d'annulation), repose le temps que le titulaire garde ses conversations, relevé à l'armement, puis se recoupe | le retour se lit dans l'instance elle-même, même si la recoupure échoue ; la nuit passe même sur un clone coupé, et efface la conversation d'après ce choix |
| l'argent de l'instance est relevé avant et après (offre, crédits achetés, jauge, nombre d'événements de Stripe et de crédits offerts déjà vus), avec ce que le retour fera oublier depuis l'instant (ou, pour une annulation, depuis le retour annulé) : les identifiants des événements de Stripe et des factures créditées, le nombre de crédits offerts | la réconciliation sait quoi rejouer ; les remboursements ne sont pas listés, l'écart des crédits achetés entre avant et après les montre |
| l'effacement d'un titulaire est refusé tant qu'un retour est armé et pas appliqué (le témoin est encore là), avant de rien toucher ; le refus va au journal de l'instance avec l'identifiant du titulaire | sinon le retour s'appliquerait au démarrage suivant, même après `deleteAll`, et ramènerait ses données. MEGGA désarme le retour, puis le titulaire peut s'effacer |
| chaque étape va au journal de la porte avec l'identifiant du titulaire, l'instant visé, les signets, l'argent et le temps de garde des conversations (`garde`), dès l'armement | la trace reste hors de l'instance |
| la route ne relance jamais le clone | MEGGA vérifie d'abord (section 3) |

Réponse : `{ signet, annuler, argent: { avant, apres, perdus }, arme_ms, redemarre_ms, total_ms }`. Le signet `annuler` ramène l'instance à l'état d'avant le retour. Un 502 « armé mais pas encore appliqué » rend aussi les deux signets, et `annuler` désarme. Un 500 (recoupure en échec) les rend, mais `annuler` peut être refusé si l'instance n'a pas pu écrire sa trace. Le temps de garde des conversations peut alors rester celui de l'état rendu, et un nouveau retour l'emporterait avec lui : la ligne `restauration-armee` du premier retour, au journal de la porte, donne le bon (`garde`), à reposer avant la nuit, qui efface d'après lui. Aucune route d'administration ne le pose : seul `PUT /reglages/conversations`, celle du titulaire, le fait. Un 502 « état incertain » (la réponse de l'instance perdue) ne les rend pas. Dans ces deux derniers cas, la sortie est un nouveau retour à l'heure de la coupure : il remplace tout retour armé, et ne fait perdre que ce que l'instance a écrit depuis la coupure (événements de Stripe, crédits offerts, gestes du titulaire dans la console), listé dans sa réponse. Sur le moteur local, la route répond 501 et n'arme rien.

## 3. La procédure

1. Fixer l'instant : la dernière seconde où les données du titulaire étaient justes. Noter l'heure en UTC et en millisecondes.
2. Ouvrir la route pour ce titulaire seul : poser son identifiant dans le secret `RESTAURATION_TITULAIRES` (`npx wrangler secret put RESTAURATION_TITULAIRES`, dans `clone/` ; jamais dans `wrangler.jsonc`, qui est public), puis `RESTAURATION=essai` dans `wrangler.jsonc` et redéployer la porte. C'est un déploiement, fait par Thomas ou Julien. Dès ce moment, le clone du titulaire est coupé.
3. Couper le clone : `POST /interne/admin/couper { titulaire }`. Le titulaire reçoit « MEGGA a mis votre clone en pause. ». Il en recevra une seconde au retour si l'état rendu n'était pas coupé.
4. Revenir à l'instant : `POST /interne/admin/restaurer { titulaire, quand }`. Garder `annuler` et `argent` hors du dépôt, avec la date. Sur un 502 ou un 500, ne rien relancer et laisser le titulaire dans la liste : désarmer par `annuler` (ou, sans lui, par un retour à l'heure de la coupure), puis reprendre en 4.
5. Vérifier, clone toujours coupé : la fiche (`GET /interne/admin/titulaire?id=…`), le relevé et, avec l'accord du titulaire, ce qu'il voit. Une lecture en clair prouve que la clé de l'instance s'ouvre encore (section 4, la clé de zone).
6. Réconcilier ce que le retour a fait revenir ou disparaître (section 4), avant toute relance.
7. Si le résultat est faux : `POST /interne/admin/restaurer { titulaire, signet: annuler }` dans les 24 heures, puis reprendre en 1.
8. Relancer : `POST /interne/admin/relancer { titulaire }`, puis retirer le secret (`npx wrangler secret delete RESTAURATION_TITULAIRES`, qui prend effet tout de suite), remettre `RESTAURATION=fermee` et redéployer la porte. Le clone ne repart vraiment qu'à ce moment.

## 4. Ce qu'un retour fait revenir ou disparaître

Tout ce qui est dans l'instance revient à l'instant ; tout ce qui est hors d'elle reste au présent. Les écarts entre les deux sont à traiter un par un.

| Dans l'instance | Effet du retour | À faire |
|---|---|---|
| crédits achetés, consommation, factures créditées (`stripe_vus`, `credits_vus`) | les crédits achetés après l'instant disparaissent ; ceux consommés reviennent ; un événement de Stripe d'après l'instant est oublié et Stripe ne le relivrera pas | réappliquer les événements et les factures listés dans `argent.perdus` (aucun outil pour cela aujourd'hui) |
| remboursements (`retirerAchetes`) | un remboursement d'après l'instant est défait : le titulaire garde l'argent rendu et retrouve les crédits | retirer de nouveau les crédits remboursés |
| crédits offerts par l'équipe ou le parrainage (`credits_vus`) | ceux d'après l'instant disparaissent alors que l'annuaire les dit donnés ; leur empreinte disparaît aussi, donc un nouvel octroi passerait | les offrir de nouveau, une fois chacun |
| jetons des comptes branchés (`comptes.jetons_c`, applications, outils tiers) | un compte débranché après l'instant revient branché, jetons valables s'il n'a pas été révoqué chez le fournisseur (les comptes Microsoft sont seulement oubliés en local) ; un jeton renouvelé entre-temps revient à l'ancien, que le fournisseur peut avoir invalidé | redébrancher ce que le titulaire avait retiré, avant la relance, sinon l'ingestion reprend ; lui demander de rebrancher ce qui ne répond plus |
| ce que le titulaire a supprimé après l'instant : documents, agents, ce que l'écran a observé, outils retirés | revient, sans qu'il le sache | le supprimer de nouveau, ou le lui dire |
| mails, envois et échéances (`episodes`, `sorties`, `echeances`) | un envoi d'après l'instant est oublié. S'il était encore en attente à l'instant, son échéance passe pendant que le clone est coupé : le mail est annulé et le titulaire lit « Un mail n'est pas parti : votre clone est arrêté par MEGGA. », alors qu'il est parti | lire chez le fournisseur de mail les envois d'après l'instant et prévenir le titulaire |
| la clé de l'instance, enveloppée par la clé de zone | si la clé de zone a tourné après l'instant et que l'ancienne a été retirée, l'instance ne s'ouvre plus ; la recoupure échoue (500, signets rendus) | ne retirer une ancienne clé de zone que 30 jours après sa rotation, ou remettre l'ancienne dans `CLE_ZONE_*` le temps du retour |
| réglages, pause, coupure, version du schéma | reviennent à l'instant, sauf le temps de garde des conversations, reposé tel qu'il était avant le retour ; la porte recoupe ; une instance d'avant une migration la repasse au redémarrage | rien de plus |
| connexions et activité du compte | les traces d'après l'instant disparaissent ; les sessions, elles, sont dans l'annuaire et restent valables ou révoquées comme aujourd'hui | rien ; le retour est tracé dans l'instance et au journal de la porte |

Un titulaire effacé n'est jamais ramené : l'annuaire ne le dit plus actif, la route répond 404, et l'effacement attend qu'aucun retour ne soit armé.

## 5. Ce qui a été mesuré

Banc local, 09.12.2026, `clone/e2e/restauration.mjs` sur un titulaire d'essai (`e2e/demarrer.sh`, avec `RESTAURATION=essai` pour lui) : le script pose un repère « Avant », note l'instant à l'heure de la porte, pose « Apres », coupe le clone, demande le retour, puis rend le titulaire comme il était.

| Étape | Résultat |
|---|---|
| couper | 15 ms |
| revenir à l'instant | 501, rien n'est armé : le moteur local ne sait pas le faire |
| relancer, retirer les repères | 6 ms ; plus de repère ; le clone reste coupé tant que le titulaire est dans la liste |

Les essais `clone/test/restauration.test.ts` tiennent les refus de la section 2, la garde de la liste (l'instance se dit coupée, un message ne fait rien tourner), le témoin, le signet gardé et le cas local (501, données et coupure intactes), le signet refusé après 24 heures, l'effacement refusé tant qu'un témoin d'armement est là, le temps de garde des conversations porté de l'armement à la trace.

Le temps d'un vrai retour n'est donc pas mesuré. Pour le mesurer, sur un clone d'essai en ligne où la route est ouverte pour un titulaire d'essai, avec la session et la clé dans un fichier hors du dépôt (`umask 077`, par exemple `~/.config/megga/restauration.env`), jamais sur la ligne de commande ni dans le dossier du dépôt :

```
set -a; . ~/.config/megga/restauration.env; set +a   # PORTE_URL, SESSION, TITULAIRE, CLE_ADMIN
node clone/e2e/restauration.mjs
```

Le script dure un peu plus de deux minutes (deux attentes d'une minute, la route refusant un instant plus récent). Il vérifie que « Avant » est là et « Apres » absent après le retour, lus en clair, que le clone est resté coupé, puis que l'annulation rend les deux repères. Sur un 500, un 502 ou une coupure de la connexion pendant le retour, il ne relance rien, laisse les repères et affiche les signets reçus. Il imprime les durées : `couper_ms`, `restaurer_ms` (dont `retour_arme_ms` et `retour_redemarre_ms`), `premiere_lecture_ms`, `annuler_ms`, `relancer_ms`.

## 6. Ce qui manque

- Le passage en ligne : un clone d'essai, la route ouverte pour un titulaire d'essai, le script joué. Il dira le temps réel, et si l'alarme de l'instance revient avec le stockage (la garde de la liste la neutralise de toute façon).
- La réconciliation de l'argent : rejouer les événements de Stripe, les remboursements et les crédits offerts d'après l'instant. Sans elle, un retour fait perdre au titulaire des crédits payés, ou lui rend des crédits remboursés.
- La liste des envois d'après l'instant, pour prévenir le titulaire d'un mail marqué « pas parti » alors qu'il est parti.
- La règle de garde des anciennes clés de zone (30 jours après une rotation), à écrire dans la procédure de rotation.
- Le geste dans la console de MEGGA, avec son journal des gestes : la route s'appelle aujourd'hui à la clé, hors de la console.
- Un verrou entre `restaurer` et les autres gestes : un `relancer` croisé laisserait l'annuaire relancé et l'instance coupée (la garde de la liste garde le clone coupé jusqu'au vidage de la liste) ; un effacement croisé avec un retour peut laisser la trace du retour dans une instance vidée, sans données du titulaire.
- Un retour de l'annuaire seul, pour une panne de D1 : `wrangler d1 time-travel restore` le fait pour tous les titulaires d'un coup ; sa procédure n'est pas écrite ici.
