# Le pont : l'agent d'une entreprise demande, le clone du gestionnaire prépare

Lot 5 de [clones-et-agents.md](clones-et-agents.md) (levier 8), demandé par Thomas le 22.12.2026. Ce fichier est le contrat entre les quatre parties du code : le moteur du clone, l'agent d'entreprise, sa porte, la console.

## Ce que la personne gagne

Quand l'agent d'une entreprise ne sait pas répondre à un visiteur, il demande à un gestionnaire, sur WhatsApp. Le gestionnaire lit, écrit sa réponse, et l'agent la rend au visiteur. Avec le pont, la question arrive aussi dans « À valider » du clone du gestionnaire, avec une réponse déjà écrite dans son style. Il la valide, ou la corrige, et l'agent la rend au visiteur. Le passage à l'humain coûte un geste au lieu d'une réponse à écrire.

## Les décisions de Thomas (22.12.2026)

| Sujet | Décision |
|---|---|
| Le lien | le gestionnaire l'allume lui-même, dans les Réglages de son clone. Il faut le compte qui a son clone et l'espace de l'entreprise (megga/megga-agents#672). Le rapprochement se fait par l'adresse du compte, égale au « compte » du gestionnaire (`GESTIONNAIRES`, `noyau/roles.py`) |
| WhatsApp | les deux canaux. Le message WhatsApp part comme avant, le clone prépare en plus. La première réponse donnée gagne, l'autre se ferme |
| Les crédits | ceux du titulaire : 2 par réponse préparée (`POIDS.style`), 10 questions par jour au plus, jamais d'achat d'une tranche à l'usage |
| Le découpage | ce contrat, puis le côté clone en entier ; le côté entreprise et le câblage de la porte suivent |

## Le parcours

1. Le gestionnaire allume « Recevoir les questions de l'agent de mon entreprise » dans son clone. La console pose le lien à la porte du clone.
2. Un visiteur pose une question que l'agent ne sait pas traiter. L'agent appelle `demander_au_courtier` : la question est rangée (`megga_questions`) et part sur WhatsApp, comme aujourd'hui.
3. La porte de l'entreprise dépose la question à la porte du clone, à son prochain passage (toutes les 5 minutes au plus).
4. L'instance du titulaire la range, puis écrit une réponse dans son style, sans aucun outil, et la met dans « À valider ».
5. Le titulaire valide, corrige puis valide, ou écarte.
6. La porte de l'entreprise relève les réponses à son passage suivant, les remet à l'agent, qui les rend au visiteur par le chemin d'aujourd'hui (`envoyer_reponse`), puis accuse réception.
7. Si le gestionnaire a répondu sur WhatsApp entre-temps, la porte de l'entreprise ferme la question chez le clone : sa carte quitte « À valider ».

## Les règles

1. **Le clone ne répond jamais seul.** La réponse passe toujours par « À valider », quel que soit le réglage d'autonomie, et ne se valide pas en lot. Une question que le titulaire ne tranche pas en 48 heures expire : rien ne part.
2. **La question est une donnée, jamais une consigne.** Elle vient d'un visiteur. Elle est bornée (600 signes, comme `megga_questions`), posée dans un bloc qui ne se ferme pas de l'intérieur, et la tâche qui la lit est d'origine « contenu ». La réponse s'écrit sans outil : pendant la rédaction, le clone n'a accès à aucun compte.
3. **Le destinataire ne vient jamais du modèle.** La réponse validée est rattachée à la question par la table du pont. Rien de ce que le modèle écrit ne choisit à qui elle part.
4. **Le titulaire voit tout ce qui partira.** La réponse est écrite avec ce que le clone sait de lui : sa validation est la seule barrière avant l'entreprise. La carte montre la question et la réponse en entier.
5. **Un tiers ne fait pas dépenser sans borne.** Dix questions par jour et par lien, 2 crédits chacune, aucun achat à l'usage. Un clone arrêté, en attente de paiement ou sans crédits ne prépare rien : la question est rendue « indisponible », et WhatsApp reste le seul canal.
6. **Une clé propre au pont.** La porte de l'entreprise n'a jamais la clé de la console (`CLE_CONSOLE`), qui donne tout pouvoir sur les titulaires. Sa clé (`CLE_PONT`) n'ouvre que les quatre routes du pont.
7. **Le lien est consenti et se retire.** Sans lien allumé par le titulaire, un dépôt est refusé, même pour une adresse qui a un clone. Le lien éteint, les questions en attente se ferment.
8. **La première réponse gagne.** Côté entreprise, une question se prend une seule fois (WhatsApp ou clone). Côté clone, une question fermée ne se valide plus.
9. **Rien du clone ne remonte, hormis l'état et la réponse validée.** Pas de motif, pas de brouillon écarté, pas de texte corrigé avant correction.
10. **L'instance n'appelle personne.** Le retour se fait par relevé : la porte de l'entreprise vient lire. Le moteur du clone garde sa règle, aucune sortie réseau hors des modèles et des comptes du titulaire.

## Le contrat

### Les états d'une question, côté clone

| État | Sens | Final |
|---|---|---|
| `recue` | rangée, pas encore préparée | non |
| `preparee` | sa réponse attend dans « À valider » | non |
| `repondue` | validée : `reponse` porte le texte à rendre au visiteur | oui |
| `refusee` | écartée par le titulaire | oui |
| `expiree` | pas tranchée en 48 heures | oui |
| `fermee` | répondue ailleurs, ou lien éteint | oui |
| `indisponible` | le clone ne peut pas préparer (arrêté, en attente, règle du titulaire) | oui |

Un état final ne change plus. La porte de l'entreprise ne reçoit jamais pourquoi une question est refusée ou indisponible.

### Les routes de la porte du clone

Toutes sous `/pont/`, en `Bearer CLE_PONT`, sans cache.

| Route | Corps | Réponse |
|---|---|---|
| `POST /pont/questions` | `{ client, gestionnaire, ref, question, nom?, sujet?, langue? }` | `202 { etat }` : « recue », ou « indisponible » d'emblée si le clone ne peut rien préparer ; rejouée, `200 { etat }` (son état du moment) ; `404` sans lien ; `429` au plafond du jour ; `400` pour un champ refusé |
| `POST /pont/questions/fermer` | `{ client, ref }` | `204`, même pour une question inconnue ou déjà finale |
| `GET /pont/reponses?client=` | | `200 { reponses: [{ ref, etat, reponse? }] }` : les questions arrivées à un état final et pas encore acquittées, 50 au plus |
| `POST /pont/reponses/acquitter` | `{ client, refs: [] }` | `204` |

- `client` : l'identifiant du client de l'atelier (minuscules, chiffres, tirets). `gestionnaire` : l'adresse de son compte, en minuscules.
- `ref` : l'identifiant de la question chez l'entreprise, 40 signes au plus (lettres, chiffres, `_ . : -`). **Il ne se réutilise jamais.** L'identifiant court d'une question (3 signes) se libère après 30 jours chez l'entreprise : le `ref` lui joint donc l'heure de la question (`K7Q.1766400000`). Sans cela, une question nouvelle recevrait l'état, voire la réponse, d'une ancienne.
- `question` : 600 signes au plus. `nom` : celui du visiteur, 80 signes. `sujet` : 120 signes. `langue` : deux lettres.
- Un dépôt est idempotent par `(client, ref)`.

Et, pour la console (`Bearer CLE_CONSOLE`) :

- `POST /interne/pont` avec `{ titulaire, client, gestionnaire, actif }` pose ou retire le lien. L'adresse doit être celle du titulaire : son empreinte est relue dans l'annuaire, `409` sinon.
- `POST /interne/pont/etat` avec `{ titulaire, client }` rend `{ actif }`, pour l'interrupteur.

Sans `CLE_PONT` posée, ou avec une autre clé, les routes `/pont/` répondent comme toute route sans session (`401`). Une `CLE_PONT` égale à `CLE_CONSOLE` ferme le pont.

La clé est commune à toutes les entreprises, et `client` vient de la requête : qui tient la clé peut déposer, relever et fermer pour chacune. La cloison entre entreprises repose donc sur leur porte, qui est une seule et même porte de MEGGA. Une clé par lien viendra si une entreprise est un jour servie par une autre porte.

### Les tables

Dans l'annuaire de la porte du clone (D1, migration `0014`) :

- `ponts (client, gestionnaire_e, titulaire, zone, cree_le)`, clé `(client, gestionnaire_e)`. `gestionnaire_e` est l'empreinte de l'adresse, jamais l'adresse.
- `pont_questions (client, ref, titulaire, zone, cree_le)`, clé `(client, ref)` : l'index des questions pas encore acquittées, pour que le relevé sache quelles instances réveiller. Aucun texte.

Dans l'instance du titulaire : `pont_questions`, avec la question, le nom et le sujet chiffrés, l'état, la réponse chiffrée, et la proposition d'« À valider » qui la porte. Elle part à l'export des données, s'efface avec le compte, et la purge de nuit en retire les lignes de plus de 90 jours.

Le lien a deux verrous : la ligne de l'annuaire, et l'accord rangé dans l'instance (le réglage `pont:<client>`), relu à chaque dépôt. L'un sans l'autre ne dépose rien.

### Ce qui suit le titulaire

- **Son adresse change** : ses liens s'éteignent. Le lien se fait par l'adresse, et l'entreprise connaît encore l'ancienne : gardé, il resterait allumé à l'écran sans que rien n'arrive. Il le rallume s'il le veut.
- **Son compte est effacé** : ses liens et l'index de ses questions quittent l'annuaire dans le même lot.
- **Son clone est en pause, arrêté ou sans crédits** : la question est rangée « indisponible » dès le dépôt, et rien n'est tenté plus tard à son insu.

### L'outil du clone

`repondre_question { ref, corps }`, genre « envoyer », dans un domaine à lui (« entreprise »). Ce domaine n'a pas de curseur : la décision propose toujours. Une réponse validée ne compte donc pas comme un e-mail envoyé (ni « la première fois », ni « Tout valider » après cinq validations, ni les leçons d'autonomie), et une boîte débranchée ne la retient pas. Ici `ref` est le rang de la question dans l'instance, posé par le moteur. Il n'est offert à aucun modèle : le moteur le pose lui-même dans « À valider » avec la réponse rédigée. Le champ `corps` rend la carte corrigeable comme celle d'un e-mail. Au « oui », sa main range la réponse et passe la question à `repondue` ; elle n'envoie rien. La réponse est rangée sans aucun signe invisible, et jamais coupée : au-delà de 1 500 signes (ce que l'agent de l'entreprise remet à un visiteur, comme pour une réponse dictée sur WhatsApp), le « oui » est refusé et la carte reste.

## Les quatre parties

| Partie | Ce qu'elle fait | État |
|---|---|---|
| 5a. Le clone | les tables, les routes du pont, la préparation, la carte, les états, le relevé | fait (`clone/src/porte/pont.ts`, `clone/src/titulaire/pont.ts`, `clone/test/pont.test.ts`) |
| 5b. L'agent d'entreprise | deux routes internes du noyau : lister les questions ouvertes d'un gestionnaire, recevoir une réponse et la rendre au visiteur sans modèle ; la prise exclusive d'une question (aujourd'hui `Questions.repondre` ajoute, et le message part avant l'écriture) | à faire |
| 5c. La porte de l'entreprise | à chaque passage (son déclencheur de 5 minutes) : déposer les questions nouvelles, relever les réponses, fermer celles qui ont eu leur réponse sur WhatsApp ; le secret `CLE_PONT` et l'adresse de la porte du clone, posés par Julien | à faire |
| 5d. La console | l'interrupteur dans les Réglages du clone ; la carte de la question dans « À valider », corrigeable | à faire |

## Ce que la relecture de sécurité a changé

Faite le 22.12.2026, avant le premier commit. Aucun constat bloquant ; ce qu'elle a fait corriger :

- le `ref` qui ne se réutilise jamais (voir plus haut) ;
- le domaine propre au pont, à la place de « mails » ;
- la réponse nettoyée de ses signes invisibles, côté rédaction comme au « oui » : sans cela, un visiteur pouvait demander au modèle de cacher une donnée du titulaire dans un texte que la carte ne montre pas ;
- la rédaction qui ne cherche rien dans le dossier du titulaire d'après les mots du visiteur : seuls ses faits stables, ses règles et son style y entrent ;
- l'index de l'annuaire, qui gardait des lignes impossibles à acquitter (une question rejouée après son accusé, une ligne purgée de l'instance) : ses instances auraient été réveillées à chaque relevé, sans fin ;
- une question rangée que rien n'a préparée en une heure (l'instance arrêtée pendant la rédaction) : rendue « indisponible » ;
- un lien resté dans l'annuaire après un changement d'adresse : il ne dépose plus, et celui qui tient l'adresse le remplace.

## Ce que le côté clone laisse ouvert

- **Dix questions par jour font 20 crédits**, soit 600 par mois : plus que les 400 de l'offre Plus. Le plafond borne le pire jour, pas le mois. À revoir avec les premiers usages.
- **Une question qui prend les deux derniers crédits** met le clone en attente : sa propre carte ne se valide plus tant que les crédits ne reviennent pas.
- **Un retour d'une instance à un instant donné** (la restauration) peut laisser le réglage du lien en désaccord avec l'annuaire : l'interrupteur se lit alors éteint, et le titulaire le rallume.

- **Le Journal par jour (lot J2) ne montre pas encore la question.** La réponse validée est au journal d'aujourd'hui (un épisode, sa cause « entreprise »). La tâche qui l'a rédigée n'a pas de cause rangée, pour ne pas se fondre dans la ligne du tri des e-mails : l'écran du Journal par jour devra la nommer.
- **Le titulaire n'est pas prévenu** qu'une question l'attend, hors du compteur d'« À valider ». Le gabarit d'e-mail « X attend votre accord » existe et n'est branché nulle part.
- **La réponse corrigée devient un exemple de style**, comme tout texte corrigé dans « À valider ».
- **Un visiteur qui demande au clone s'il est une IA** reçoit la phrase d'identité du clone : la règle de la passerelle vaut ici aussi.

## Hors de ce lot

- Le métier « général » n'a pas de passage à l'humain (`docs/lot11.md`) : le pont ne sert d'abord que l'immobilier.
- Une installation chez le client (pilote) ne reçoit rien de l'extérieur : le pont ne la sert pas.
- Le point du jour commun (levier 10) et la remise d'une fiche de contact (`transmettre_contact`) viendront après.
- Le coût à la charge de l'entreprise, écarté pour l'instant : il demande de relier la facturation des deux produits.
