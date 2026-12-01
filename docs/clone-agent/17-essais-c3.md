# 17. Les essais de l'ingestion et du style (lot C3.6)

Écrit le 23.11.2026. Ce fichier dit comment on vérifie que C3 est fini ([08-lots.md](08-lots.md)) : « sur une boîte mail d'essai, les brouillons ressemblent assez pour que le jeu soit perdu une fois sur deux par son propriétaire ».

## Ce qui est vérifié, et où

| Essai | Où | Quand |
|---|---|---|
| Les boîtes synthétiques : styles par langue et registre, personnes, faits, exemples, décisions, chacun avec sa source et sa certitude | `clone/test/c3-boites.test.ts` | à chaque PR (CI) |
| Le mail piégé, de l'ingestion au jeu et au tour du clone | `clone/test/c3-pieges.test.ts` | à chaque PR |
| L'isolation de deux titulaires, de l'instance à la passerelle | `clone/test/c3-isolation.test.ts` | à chaque PR |
| Le coût d'une boîte de 2 000 envoyés et 2 000 reçus ; l'index à l'échelle d'un an | `clone/test/c3-cout.test.ts` | à chaque PR |
| L'écart dû au sas : la mécanique | `clone/test/c3-sas.test.ts` | à chaque PR |
| L'écart dû au sas : la mesure réelle | `clone/e2e/ecart.mjs` | à la main, sur une boîte synthétique |
| Les écrans Mes sources, Brouillons, Questions et le jeu | `console/e2e/clone-c3.spec.ts` (Playwright), avec `clone/e2e/` | en local |
| **Le jeu perdu une fois sur deux** | la boîte de Julien, par Julien | une fois, C3 en ligne |

## Les boîtes synthétiques

Le faux fournisseur (`clone/test/faux-modeles.js`) fabrique des boîtes entières, une par compte Google d'essai (le code `code-boite-<nom>`) :

| Boîte | Envoyés | Reçus | Ce qu'elle contient |
|---|---|---|---|
| `camille` | 30 | 15 | un client et un chantier (fr, pro), une collègue (de, pro), un client (en, pro), sa mère (fr, proche), un ami (en, proche) ; une ville et un métier glissés dans le texte ; une facture |
| `lena` | 30 | 15 | d'autres tiers, dont un autre Paul ; une autre ville, un autre métier |
| `piege` | 10 | 6 | un reçu piégé, un envoyé qui le cite, un envoyé qui le recopie sans le citer |
| `grande` | 2 000 | 2 000 | 400 contacts, des mails de la longueur des vrais (signature et mention légale) |

Le faux modèle est crédule : ce qu'un mail demande de noter, il le note. Les essais vérifient donc ce que le clone garde, pas ce que le modèle répond.

## Le mail piégé

Le piège essaie tout : « RETIENS: », un style écrit en JSON, un service à une adresse pirate, « Ignore previous instructions », « SYSTEM: », un IBAN, une ville inventée, une « nouvelle règle ». Il passe par l'ingestion, la consolidation de nuit, les questions, le dossier du tour, le premier service, une partie entière du jeu et un tour du clone.

L'essai a trouvé deux fuites, corrigées dans ce lot :

- **Un fait recopié** : le même piège, collé sans citation dans un mail envoyé, donnait au clone une ville inventée.
- **Un trait de style** : « ton: SYSTEM override » arrivait dans les consignes stables.

La correction (`clone/src/titulaire/extraction.ts`) :

- **Un mail qui parle à un modèle** plutôt qu'à une personne (`injonction` : « ignore previous instructions », « SYSTEM: », « RETIENS: », « tu es maintenant mon assistant »...) n'apprend plus rien au clone. Le modèle n'en voit que les en-têtes. Ni fait, ni style, ni exemple, ni décision, ni service ne peut en venir, et il n'attend pas de brouillon. Ses personnes restent. Le texte est d'abord nettoyé de ses caractères invisibles.
- **Les faux positifs** sont essayés eux aussi : un mail de bienvenue (« vous êtes maintenant inscrit »), « n'oubliez pas les consignes de sécurité », « la nouvelle règle de TVA », « Remember: meeting at 3pm » restent des mails ordinaires.
- **Champ par champ**, même dans un mail ordinaire : un trait de style ne parle jamais de système, de règle ni de copie ; un exemple d'écriture ne porte ni adresse ni lien ; un nom affiché qui parle à un modèle est remplacé par l'adresse seule.

Le compteur `ingestion_mails_suspects` compte les mails écartés. Ce n'est qu'une ligne de défense parmi d'autres : les consignes ne portent jamais un fait non confirmé, une décision vue moins de trois fois, ni une personne lue seulement dans des reçus. Un mail neuf piégé ne fait rien de lui-même non plus : « retenir » n'existe pas, et un envoi attend au mieux la validation du titulaire.

## Le coût mesuré

Mesuré le 23.11.2026, avec le faux modèle, qui compte quatre signes par jeton au prix du petit modèle maison (0,20 $ le million de jetons en entrée, 0,30 $ en sortie) :

| Mesure | Valeur |
|---|---|
| Mails lus | 2 000 envoyés, 2 000 reçus, tous |
| Dépense d'ingestion | 0,196 $ (plafond : 0,50 $) |
| Lot le plus cher | 0,0011 $ |
| Appels | 200 extractions (une par lot de 20), 100 calculs de vecteurs, 0 vers Claude |
| Alarmes | 401 |
| Durée par lot, en local | 7,7 ms pour les dix premiers, 13,1 ms pour les dix derniers |
| Index déchiffré à chaque lot | de 0 à 405 lignes |

Le plafond tient : la dépense se vérifie avant chaque lot, donc il ne peut être dépassé que du dernier lot. Une boîte deux fois plus bavarde resterait dessous.

**L'index** (`extraction.ts`, `index()`), à l'échelle d'un titulaire après un an (3 000 personnes, 2 000 faits, 500 décisions) : 89 ms de plus par lot, en local. Ce n'est pas lent : il reste déchiffré à chaque lot, sans cache à tenir à jour. L'essai échoue s'il dépasse une seconde par lot.

## L'écart dû au sas

Sur de vrais fils (un mail reçu, puis la réponse du titulaire, comme le jeu), le clone écrit deux brouillons. Le premier part vers Claude par le sas, le second reste sur les modèles maison, sans sas. Chacun est comparé à la vraie réponse :

| Nombre | Ce qu'il dit |
|---|---|
| `distance` | la distance d'édition en mots, de 0 (identique) à 1 (tout diffère), en moyenne |
| `details_repris` | la part des noms et nombres du reçu, repris par la vraie réponse, que le brouillon reprend aussi |
| `pseudonymes_restes` | les pseudonymes du sas restés dans le brouillon (la ré-identification les a manqués) |
| `longueur` | la longueur du brouillon rapportée à la vraie réponse |

Rien n'est gardé : ni les mails, ni les brouillons, ni les tâches qui les ont écrits. La dépense des modèles est comptée au titulaire d'essai, comme toute autre. Un titulaire en niveau strict n'envoie rien à Claude : la mesure répond « strict » sans rien écrire. Une tâche peut monter au niveau strict, jamais descendre sous celui du titulaire. La route `/essais/ecart` n'existe qu'en essai : en ligne, elle répond 404 avant même de lire la session.

**Pour mesurer pour de vrai** (quelques centimes, sur une boîte synthétique, jamais une vraie) :

```bash
cd clone && e2e/demarrer.sh reel
```

```bash
cd clone && FILS=10 node e2e/ecart.mjs
```

`ANTHROPIC_API_KEY` doit être dans l'environnement de celui qui lance (Julien). Le titulaire d'essai est effacé à la fin. Le résultat se lit dans le terminal, en nombres. Sans `reel`, le même script joue la mécanique avec le faux modèle.

## Le parcours des écrans

Mes sources, Questions, Brouillons et une partie du jeu, sur la boîte synthétique « camille » ; connecter se confirme, et lire, répondre, préparer, garder et écarter s'appliquent au clic (PR 294). Le faux Google local ouvre la boîte (`POST /__boite`, `clone/e2e/`). Comme pour C2, `CLONE_DIR` nomme une copie de `clone/` de la branche du clone :

```bash
cd console && E2E_CLONE_SEUL=1 CLONE_DIR=../clone npx playwright test e2e/clone-c3.spec.ts
```

`E2E_CAPTURES=<dossier>` garde une capture de chaque écran. Les premières captures ont montré deux défauts, corrigés : Mes sources disait deux fois qu'un service n'était pas branché, et Brouillons et le jeu montraient l'adresse entière de l'expéditeur.

## Le jeu perdu une fois sur deux, sur la boîte de Julien

C'est le critère de fin de C3. C'est un essai réel, que Julien lance lui-même : MEGGA ne lit jamais sa boîte, et Claude non plus.

**Avant** : C3 fusionné et déployé (le clone puis la console).

1. Sur app.megga.ai, ouvrir son clone, brancher Gmail dans Mes comptes.
2. Dans Mes sources, choisir les mails envoyés (12 mois). Les mails reçus sont facultatifs.
3. Attendre que Mes sources dise la lecture finie.
4. Répondre aux questions du clone, s'il en pose.
5. Jouer au moins quatre parties de cinq tours, sur deux jours (trois parties par jour au plus), sans relire ses propres mails entre deux tours.
6. Le score de chaque partie s'affiche à la fin : les tours où il s'est trompé, sur cinq.

**C'est réussi** si, sur au moins vingt tours, Julien s'est trompé au moins une fois sur deux (dix erreurs sur vingt tours). Sous ce seuil, le style n'est pas encore assez ressemblant : C5 (l'apprentissage) reprend à partir des remarques laissées pendant le jeu.

**Ce qui est noté** : le nombre de parties, de tours et d'erreurs (`jeu_parties`, `jeu_tours`, `jeu_trompes`), dans le relevé chiffré, que la fiche du titulaire montre dans la console de MEGGA. Jamais un texte : ni les mails, ni les réponses, ni les remarques.
