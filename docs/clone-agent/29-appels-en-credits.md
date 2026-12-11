# 29. Les minutes d'appel en crédits

Plan du 09.12.2026, accepté par Julien le même jour (« Oui, tes choix »). C'est un plan : rien n'est codé avant son accord, et rien n'est fusionné ni déployé sans « Fusionne et déploie ».

Ce plan couvre le compte des minutes d'appel dans les crédits du clone. L'appel lui-même (la voix par ElevenLabs, le numéro et la ligne par Telnyx, la fin d'appel signée) est le lot C7 ([08-lots.md](08-lots.md)) ; il passe avant, parce que sans appel il n'y a rien à compter.

## Ce qui existe

- Le moteur de crédits du clone (lots 3.1 et 3.2, [26-paiement.md](26-paiement.md)) : crédits de l'offre, paquets de 100, 500 et 1 000 à 6, 5,5 et 5 centimes, usage par tranches de 10 sous un plafond, alertes. Il est en mode `coupe` (`clone/wrangler.jsonc`, ligne 49).
- Un poids `minuteAppel: 6` dans `POIDS` (`clone/commun/offres.ts`, ligne 47), noté comme hypothèse dans [10-tarifs.md](10-tarifs.md) et utilisé par aucun code (seul `clone/test/c4-4.test.ts`, ligne 218, le vérifie).
- Le débit d'une tâche se fait d'avance, à l'entrée (`clone/src/titulaire/moteur.ts`, lignes 294 à 307). Il ne convient pas à un appel, dont la durée n'est connue qu'à la fin.
- La trésorerie de la passerelle réserve puis règle (`clone/passerelle/src/tresorerie.ts`, `reserver` et `regler`) : c'est le modèle à suivre.
- Aucun code de téléphonie, aucune table des appels, aucune grille par pays.

## Les décisions

| Question | Décision |
|---|---|
| Le moteur | Le clone (règle du moteur unique) ; l'atelier et le noyau Python ne changent pas |
| L'unité | Les crédits du clone, sans seconde jauge |
| Le poids d'une minute | Selon la zone de la ligne appelée : 6, 8, 16, 32 ou 64 crédits ; il remplace `minuteAppel: 6` |
| L'arrondi | À la minute entamée |
| La zone d'un appel | Par pays et par ligne : réseau fixe ou mobile du numéro appelé (appel passé), ou ligne de réception (appel reçu), avec la grille de ce dossier |
| Ce que voit le client | Une liste des prix par pays (réseau fixe, réseau mobile, appel entrant), sans numéro de zone, et un petit tableau de repères par prix. Les zones ne servent qu'au moteur |
| Les crédits épuisés en cours d'appel | Une réserve de 10 minutes à l'ouverture ; l'appel finit toujours ; le reste est débité à la fin, ou payé par l'usage s'il est allumé |
| La durée maximale | 30 minutes par appel ; l'agent raccroche poliment avant |
| Le report | Les règles des crédits, telles quelles |
| Les offres | Pro et Ultra seulement ([10-tarifs.md](10-tarifs.md)) |
| Le coût réel | Au relevé chiffré de MEGGA ; hors du plafond du jour des modèles (`plafondJour`), qui reste un garde-fou des modèles |
| Tania | Offre Ultra par l'accès offert (`POST /interne/admin/offert`), facture de 500 CHF à part ; ses appels sont pris dans ses 4 500 crédits (2 heures vers un fixe français font 720 crédits, vers un mobile 960) |

## La grille

La zone se fixe par ligne, et non par pays : un même pays a une zone pour le réseau fixe, une pour le mobile et une pour l'appel reçu, chacune d'après le tarif public à l'usage de Telnyx pour cette ligne, avant remises (relevé le 09.12.2026). La France est ainsi en zone 5 vers un fixe, en zone 1 vers un mobile et en zone 5 pour un appel reçu. Le coût réel d'une minute ajoute 0,112 $ à la ligne : la plateforme d'agents d'ElevenLabs (0,08 $), le modèle de langage (0,03 $, estimation) et l'API vocale de Telnyx (0,002 $).

| Zone | Ligne Telnyx | Crédits par minute | Coût réel le plus haut | Prix au client (5 à 6 centimes le crédit) | Lignes, sur 113 pays : fixe, mobile, reçu |
|---|---|---|---|---|---|
| 5 | jusqu'à 0,01 $ | 6 | 0,110 CHF | 0,30 à 0,36 | 23, 6, 62 (États-Unis, Canada, Porto Rico, Islande, Malte entiers ; fixes de la France, de l'Allemagne, de l'Italie, du Royaume-Uni) |
| 1 | jusqu'à 0,06 $ | 8 | 0,155 CHF | 0,40 à 0,48 | 28, 37, 21 |
| 2 | jusqu'à 0,22 $ | 16 | 0,30 CHF | 0,80 à 0,96 | 38, 37, 20 |
| 3 | jusqu'à 0,55 $ | 32 | 0,60 CHF | 1,60 à 1,92 | 21, 30, 8 |
| 4 | au-delà | 64 | 0,92 CHF | 3,20 à 3,84 | 3, 3, 2 (la Côte d'Ivoire, les Seychelles, la Tunisie) |

Au crédit le moins cher (5 centimes, Ultra), la marge la plus basse de la grille est de ×2,6 (la Belgique mobile, la République dominicaine, la Jamaïque, la Corée du Sud, le Pakistan et le Kosovo). La zone 5 vaut ×2,7. Quatre pays n'ont pas de tarif de réception publié (l'Arménie, l'Azerbaïdjan, le Kirghizistan, le Soudan) : l'appel reçu y prend la zone de leur ligne fixe.

Les 103 pays que Telnyx n'offre pas (Monaco, le Liechtenstein, la Slovénie, le Nigeria, le Sénégal, le Liban…) sont refusés : l'agent ne les appelle pas.

La grille complète, pays par pays, est dans [29-appels-pays.csv](29-appels-pays.csv). Hypothèses à revoir au premier relevé chiffré : 1 $ = 0,9 CHF, le modèle de langage à 0,03 $ la minute.

## Le travail

### A. La grille dans le code (`clone/commun/offres.ts`)

- `ZONES_APPEL` : le pays (code ISO) vers ses trois zones, `fixe`, `mobile` et `recu`, tirées du fichier de la grille ; un pays absent est refusé.
- `CREDITS_ZONE = { 1: 8, 2: 16, 3: 32, 4: 64, 5: 6 }` et `creditsAppel(zone, secondes)` : `ceil(secondes / 60) × CREDITS_ZONE[zone]`.
- La ligne d'un numéro appelé : `libphonenumber-js` donne son type (fixe, mobile). Un numéro de type incertain (fixe ou mobile, ou inconnu) prend la zone la plus chère des deux.
- Le pays d'un numéro par son indicatif : `libphonenumber-js` (licence MIT, métadonnées réduites), parce que l'indicatif +1 couvre plus de vingt pays (les États-Unis, le Canada, la Jamaïque, Porto Rico…) qui ne sont pas dans la même zone.
- `minuteAppel` quitte `POIDS` ; `10-tarifs.md` et l'essai `c4-4` suivent.

### B. Les appels dans l'instance (`clone/src/titulaire/schema.ts`, version 29)

- Une table `appels` : l'identifiant de l'appel chez le fournisseur (clé, pour l'idempotence), le sens, le pays, la zone, le début, la fin, les secondes, les crédits réservés, les crédits débités, l'agent, la tâche, l'état (`ouvert`, `regle`). Le numéro de l'autre partie est chiffré (`_c`), comme les autres données personnelles.
- Une clé `credits_reserves` dans `reglages`, soustraite du reste dans `Magasin.jauge()` : une tâche lancée pendant l'appel ne prend pas les crédits réservés.

### C. Le débit

- À l'ouverture : l'offre doit être Pro ou Ultra, le pays offert, et le reste doit couvrir 10 minutes de la zone ; sinon l'usage paie les tranches qu'il faut (`payerUsage`), et s'il est éteint ou au plafond, l'appel ne part pas (attente `credits`). La réserve est posée et l'appel noté `ouvert`.
- À la fin (événement de fin d'appel signé, lot C7) : les minutes entamées, bornées à 30, sont débitées (`credits_utilises`), la réserve est levée, l'appel passe à `regle`. Rejoué, l'événement ne débite rien de plus.
- Au-delà de la réserve : le reste est débité tel quel ; si la jauge ne suffit pas, l'usage paie les tranches s'il est allumé, sinon le reste passe en crédits dus, repris sur la période suivante.
- Un appel resté `ouvert` plus de 40 minutes (événement perdu) est réglé à 30 minutes et noté au journal.

### D. Le coût réel

- Des compteurs `appels_secondes` et `appels_cout` (en millionièmes de dollar) dans `compteurs` (`schema.ts`, ligne 385), lus par le relevé chiffré de MEGGA (`lectures.ts`), pour comparer la marge réelle à la grille.

### E. L'affichage

- Les appels dans la page Utilisation du titulaire (par jour et par agent) et dans la console de l'équipe. L'écran se dessine d'abord dans la toile ; le code ne fait que le migrer.

### F. Les essais

- Le poids par zone (les cinq), l'arrondi, l'indicatif +1, le type fixe ou mobile d'un numéro, un numéro de type incertain, et un pays refusé.
- La réserve : une tâche pendant l'appel ne la prend pas ; un appel sans assez de crédits ne part pas.
- La fin rejouée deux fois ne débite qu'une fois ; l'appel perdu est réglé à 30 minutes.
- L'usage allumé paie les tranches à l'ouverture et à la fin ; l'offre Plus est refusée.

## Qui fait quoi

- A, B, C : `megga-paiement`, avec `megga-base-donnees` pour la table.
- L'événement de fin d'appel et la liaison avec C7 : `megga-backend`.
- E : `megga-design-ui` dans la toile, puis `megga-frontend`.
- Relecture avant fusion : `megga-relecture-code` et `megga-securite-appli` (argent et données des titulaires).

## À trancher plus tard

- Les appels pendant l'essai de 14 jours : ce plan les ferme (risque de fraude aux appels coûteux), à confirmer par Julien.
- Le prix réel de la voix clonée chez ElevenLabs (abonnement mensuel en plus des 0,08 $), et la location du numéro Telnyx (à partir de 1 $ par mois et par numéro), à compter dans le coût de l'offre.
