# 20. Le learning score et le mode Learning

Écrit le 25.11.2026, à la demande de Thomas. Ce fichier pose les fondations du learning score et du mode Learning : ce qui le fait monter, comment il se calcule, l'étude de sa progression, la banque de questions qui se renouvelle, ce qui est construit dans le moteur du clone, et ce qui reste à trancher. Rien n'est fusionné ni déployé sans « Fusionne et déploie » de Julien.

## L'idée

Après la création de son compte, le titulaire rend son clone de plus en plus proche de lui : ses compétences, ses habitudes, ses expressions, ses décisions. Le **learning score** dit où en est cette ressemblance. Il part de 1 % à la création du compte, monte quand le clone apprend, et ne touche jamais 100 % : il y aura toujours un écart entre le clone et la personne. Le score est là pour donner envie de revenir.

**Deux voies le font monter** (Thomas, 25.11.2026) :

1. **Répondre à des questions**, quand le titulaire veut, sur son téléphone comme sur son ordinateur, mode Learning allumé ou non.
2. **Allumer le mode Learning**, qui laisse le clone observer le titulaire : ses comptes relus au fil de l'eau, et, s'il l'accepte, son écran.

## Les décisions de Thomas (25.11.2026)

| Sujet | Décision |
|---|---|
| Ce qui fait monter le score | **Répondre à des questions, ou allumer le mode Learning**, qui laisse le clone observer le titulaire |
| Ce que le mode Learning observe | **Les comptes en direct et l'écran** (l'écran avec un accord exprès) |
| Les questions | **Une banque qui se renouvelle** : elle ne s'épuise jamais |
| L'érosion | **Oui, lentement** : le score baisse un peu quand le clone n'apprend plus pendant longtemps |
| Le périmètre des fondations | **Le moteur et une maquette** : l'étude, le calcul, les routes et leurs essais dans `clone/`, et une maquette mobile et ordinateur ; pas encore d'écran dans `console/` |

## Première voie : les questions

Le clone pose de courtes questions et des mises en situation, cinq à la fois : « Un client vous demande un devis pour la semaine prochaine. Écrivez votre réponse comme vous l'enverriez. », « On vous propose une réunion sur un créneau déjà pris. Que faites-vous ? ».

- Elles sont ouvertes à tout moment, mode Learning allumé ou non. Chaque réponse compte comme un jour d'apprentissage.
- Une séance commence par les dimensions les moins connues, et mêle les genres : jamais cinq questions du même genre.
- Une réponse est écrite telle que le titulaire l'a dite, comme ce qu'il dit à l'accueil : confirmée, certitude 1. Écriture : un exemple de son style ; décision : une décision (situation, choix) ; connaissance : un fait ; habitude : un fait rangé à part.
- Une réponse écrite (un message) fait au moins 15 caractères : le score ne se remplit pas de « ok ».
- **15 réponses par jour au plus** : le score se mérite, et on revient le lendemain.
- Une réponse qui contient un mot de passe, un code ou une clé est refusée, et rien n'est gardé. Une réponse qui touche à une donnée sensible est gardée et marquée sensible.
- Une question passée revient en fin de file. Aucune question n'appelle de modèle : aucun crédit, rien ne sort de l'instance.

### La banque qui se renouvelle

Cinq sources, servies dans cet ordre de priorité à l'intérieur de chaque dimension. Toutes sont composées dans l'instance, sans modèle.

| Source | Ce qu'elle pose | Combien |
|---|---|---|
| **Le moment** | chaque semaine : ce qui occupe le titulaire, ses contraintes (absences, échéances) ; chaque mois : ses objectifs, son rythme, une décision récente. La réponse remplace celle de la période d'avant, et ne vaut que jusqu'à la fin de sa semaine ou de son mois : elle sort alors des consignes, puis s'efface la nuit | 2 par semaine, 3 par mois |
| **Les lacunes** | ce que le clone lit sans le comprendre : « Qui est Julie Bernard pour vous ? » pour une personne lue souvent sans lien connu ; « Écrivez un court message à Julie pour la relancer » pour les huit personnes qu'il connaît le mieux ; « « Point équipe » revient souvent dans votre agenda : de quoi s'agit-il ? » pour un rendez-vous vu trois fois | selon le modèle de soi ; jamais un rendez-vous sensible |
| **La banque fixe** | quarante questions, dix par dimension, sans sujet sensible | 40 |
| **Les rappels** | une réponse sur un fait ou une habitude, vieille de six mois : « Vous m'avez dit : « Graphiste indépendante ». Est-ce toujours vrai ? ». Le titulaire corrige (la réponse remplace l'ancienne) ou garde | chaque fait, tous les six mois |
| **Les mises en situation** | une situation fois un interlocuteur (un client, une collègue, votre responsable, un fournisseur, un ami, votre sœur) : huit messages à écrire, neuf situations à trancher | 48 messages, 42 décisions |

Une question se reconnaît à son identifiant, qui ne porte jamais de donnée du titulaire (un numéro de ligne, une période, des rangs) : son texte se recompose à chaque fois, et seule une question ouverte maintenant peut être répondue.

Prochaine étape, hors de ces fondations : des mises en situation écrites par un modèle maison à partir de ce que le clone sait déjà, pseudonymisées comme le reste.

## Seconde voie : le mode Learning, l'observation

Le titulaire l'allume quand il veut, et l'éteint d'un geste. Il choisit ce que le clone observe ; par défaut, les comptes sont allumés, l'écran éteint.

### Les comptes en direct

Tant que le mode et ce canal sont allumés, le clone relit toutes les heures ce que le titulaire a envoyé depuis le passage d'avant, et son agenda. Il reprend la lecture des sources (C3.1) : même extraction sur les modèles maison, mêmes corps de mails effacés après extraction. Le direct a son propre budget du mois, compté à part de l'historique (`PLAFOND_DIRECT_MOIS_MICRO` dans `echeances.ts`, 0,50 $ par mois, choix de Julien du 21.12.2026).

- Une source lue en entier repart en direct, comme une source dont l'historique a pris son plafond. Une source arrêtée par le titulaire ou à rebrancher reste où elle est. Au plafond du mois, le direct s'arrête et l'état le dit (`directEtat`) ; il reprend le mois suivant où il en était. Choisie de nouveau sur une autre période, la source redevient de l'historique.
- Les mails reçus ne sont jamais relus en direct : le clone apprend de ce que le titulaire fait, pas de ce qu'on lui écrit.
- Ce qui est arrivé depuis le passage d'avant (des mails envoyés, des événements) compte comme un apprentissage.
- Les corrections faites ailleurs dans l'app comptent aussi comme des jours d'apprentissage quand le mode est allumé : une proposition validée ou retouchée, un brouillon gardé, un tour du jeu, une réponse aux questions du point du jour, une correction du portrait. Mode éteint, ce qu'elles apprennent compte dans le score, pas le temps.

À terme, les notifications de Gmail (C4) remplaceront le passage horaire : le clone apprendra dans la minute.

### L'écran

Le canal le plus intrusif, et le plus encadré.

- **Jamais sans accord exprès** : l'allumer demande un accord donné à ce moment-là, daté. L'éteindre retire l'accord ; le rallumer le redemande. Ce qui a été observé avant l'accord ne compte pas.
- **Jamais de contenu** : l'app sur l'ordinateur (C8) ou le téléphone n'envoie que des signaux, l'application au premier plan, quand, combien de minutes, sur quel appareil. Ni capture, ni texte lu à l'écran, ni adresse de page : l'instance refuse un nom d'application qui ressemble à une adresse, et n'a pas où mettre un contenu.
- **Agrégé et chiffré** : les signaux sont rangés par application, moment de la journée (matin, après-midi, soir, nuit), semaine ou week-end, et appareil ; l'agrégat est chiffré avec la clé du titulaire.
- **Une habitude, pas une surveillance** : quand une même habitude revient trois jours différents, elle devient un fait du modèle de soi (« utilise Figma le matin, en semaine, sur son ordinateur »), non confirmé, que le titulaire voit dans son portrait et corrige ou oublie.
- **Tout s'oublie d'un geste** : les signaux et les habitudes qui en sont tirées.

La capture elle-même n'est pas construite : elle viendra avec l'app ordinateur (C8) et une app mobile. Sur téléphone, les systèmes limitent ce qu'une app voit des autres (sur Android, les statistiques d'usage avec l'accord de l'utilisateur ; sur iOS, seulement le cadre de Temps d'écran, sous conditions d'Apple) : à vérifier avant de promettre ce canal sur mobile.

## Le learning score

### Ce qu'il mesure

Cinq dimensions, chacune de 0 à 100 %, à rendements décroissants : les premières choses apprises font monter vite, les suivantes de moins en moins.

| Dimension | Poids | Ce qui la nourrit |
|---|---|---|
| Écriture | 25 % | les styles par contexte, les exemples de sa main (mails envoyés, retouches, réponses écrites) |
| Décisions | 20 % | les décisions que le dossier du tour peut prendre (dites par le titulaire, ou vues trois fois au moins), deux fois plus quand elles sont sûres |
| Connaissances | 20 % | les faits dits ou confirmés par le titulaire, non sensibles et encore vrais, et les personnes (les déduites, 20 au plus) ; une personne confirmée compte trois fois plus qu'une déduite |
| Habitudes | 15 % | les règles et les préférences actives, les missions acceptées, les habitudes confirmées, l'agenda |
| Fidélité | 20 % | ce qui se mesure, sur les 30 jours qui finissent à la dernière mesure : le jeu « Qui a écrit ça ? » et les propositions validées une à une sans retouche (ni en lot, ni annulées) |

La fidélité est la seule dimension qui ne se remplit pas en racontant : elle se prouve. Être pris pour le titulaire une fois sur deux au jeu, c'est être indiscernable ; une mesure vaut d'autant plus qu'elle repose sur beaucoup d'essais. Les questions seules ne dépassent donc pas 80 % environ.

### Le calcul

Pour chaque dimension, une couverture `c = 1 - exp(-E / k)`, où `E` est ce qui est appris (pondéré) et `k` une constante propre à la dimension. Puis :

```
Q = somme des poids x couvertures                  (ce que le clone sait, de 0 à 1)
M = 1 - exp(-jours d'apprentissage / 30)           (la maturité, de 0 à 1)
score = 1 + 98 x Q x (0,35 + 0,65 x M)             (en %, à une décimale)
```

- **1 % à la naissance** : rien d'appris, `Q = 0`.
- **Le temps compte** : seuls les jours d'apprentissage font mûrir le score (un jour où le titulaire a répondu à une question, ou où le clone a appris en mode Learning). Une boîte mail lue d'un coup n'est pas un mois passé ensemble : sans aucun jour d'apprentissage, le score plafonne à environ 35 % de ce que le clone sait.
- **Jamais 100 %** : `Q` et `M` approchent 1 sans l'atteindre, donc le score approche 99 % sans l'atteindre. L'affichage s'arrête à 98,9 %.
- Le code : `clone/commun/apprentissage.ts`, une fonction pure, la même pour l'instance, l'étude et les essais.

### L'érosion

La personne change ; un clone qui n'apprend plus prend du retard. Après 14 jours sans apprentissage, le score perd 0,4 point par semaine, jamais plus de 15 % de ce qu'il a gagné, jamais sous 1 %. Dès que le clone réapprend (une réponse suffit), l'érosion s'efface : le titulaire « rattrape » son clone d'un coup, ce qui récompense le retour.

### Le prochain pas

Avec le score, le clone dit où apprendre rapporte le plus maintenant, en un geste concret : répondre à des questions, allumer le mode Learning, jouer au jeu, brancher sa boîte, choisir ses sources, allumer l'écran. C'est la dimension dont le poids fois ce qui reste à apprendre est le plus grand ; les questions d'abord quand elles la servent et que le plafond du jour n'est pas atteint.

La fidélité se prouve d'abord au jeu, tant qu'il reste une des trois parties du jour (lot C3.5). Le jeu fermé, n'importe quelle question la fait encore avancer ; puis le mode Learning ; puis « valider » : les propositions validées sans retouche, dans « À valider ». L'état donne aussi `jeu` : la boîte branchée, les parties restantes et le plafond du jour (27.11.2026, au branchement dans la console).

### Le texte du « i »

Proposé pour l'écran, à relire par Julien :

> **Pourquoi jamais 100 % ?**
> Votre clone apprend de vous chaque jour, mais il ne sera jamais vous. Vous changez, vous vivez des choses qu'il ne voit pas, et certaines décisions ne se devinent pas. Son score s'approche donc de 100 % sans jamais l'atteindre.
> Il monte quand vous répondez à ses questions, et quand vous le laissez vous observer en mode Learning. Il monte plus vite avec le temps passé ensemble. Il baisse doucement si vous arrêtez longtemps, parce que vous, vous continuez de changer.
> Le score se calcule dans votre clone, à partir de nombres seulement. MEGGA n'en voit que la valeur arrondie.

## L'étude de la progression

Six profils simulés jour après jour pendant un an, avec le calcul même de l'instance (`clone/outils/etude-apprentissage.mjs`). Les rythmes sont des hypothèses, à recaler sur les vrais titulaires.

- **Découverte** : l'accueil (8 faits, 3 personnes, 1 règle, 2 missions), ni questions ni mode Learning.
- **Questions seules** : une séance de cinq questions chaque jour ouvré, mode éteint, aucun compte branché.
- **Occasionnel** : une séance par semaine, mode éteint, aucun compte branché.
- **Régulier** : Gmail et l'agenda lus au premier jour (12 mois d'envoyés, 6 mois d'agenda), le mode Learning et les comptes en direct, trois séances par semaine, dix propositions tranchées par semaine (de 40 % à 85 % sans retouche en trois mois), le jeu toutes les deux semaines.
- **Assidu** : le régulier, plus l'écran (une habitude tous les trois jours, une trentaine au plus), quinze propositions de plus par semaine, le jeu chaque semaine.
- **Pause** : le régulier, qui arrête tout au 90e jour.

| Profil | J0 | J1 | J7 | J14 | J30 | J60 | J90 | J120 | J180 | J365 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Découverte | 4,5 | 4,5 | 4,5 | 4,5 | 4,5 | 4,5 | 4,5 | 4,5 | 4,5 | 4,5 |
| Questions seules | 4,5 | 6,4 | 14,1 | 23,6 | 42,2 | 62,1 | 71,2 | 75,5 | 78,6 | 79,4 |
| Occasionnel | 4,5 | 6,4 | 6,4 | 8,5 | 14,1 | 21,7 | 28,8 | 36,7 | 47,0 | 66,8 |
| Régulier | 4,5 | 15,9 | 22,6 | 30,5 | 47,0 | 67,3 | 78,5 | 84,2 | 89,2 | 90,7 |
| Assidu | 4,5 | 16,1 | 24,7 | 34,1 | 52,1 | 73,1 | 84,1 | 89,5 | 93,5 | 94,3 |
| Pause | 4,5 | 15,9 | 22,6 | 30,5 | 47,0 | 67,3 | 78,5 | 77,5 | 74,1 | 66,9 |

Au bout d'un an, le régulier a couvert l'écriture, les décisions, les connaissances et les habitudes, mais reste à 58 % en fidélité : c'est la fidélité mesurée qui retient le score, et c'est voulu. Elle ne lit que les 30 jours qui finissent à la dernière mesure, donc le pausé garde celle de son dernier mois actif : il perd 1 point le premier mois, puis 11,6 points en neuf mois, sur les 78,5 qu'il avait, par l'érosion seule.

### Ce que l'étude montre

1. **Un premier saut qui accroche** : brancher sa boîte fait passer de 4,5 % à près de 16 % le premier jour. C'est le moment où le titulaire voit que ça marche.
2. **Les questions suffisent pour commencer** : sans rien brancher, une séance par jour ouvré mène à 42 % en un mois. C'est la porte d'entrée de ceux qui hésitent à laisser le clone les observer.
3. **L'observation fait la différence ensuite** : les questions seules plafonnent vers 80 %, faute de fidélité prouvée ; le mode Learning et les validations mènent au-delà de 90 %.
4. **La banque ne s'épuise plus** : l'occasionnel progresse toute l'année (67 % à un an), là où quarante questions fixes l'arrêtaient vers 34 %.
5. **Sans rien faire, le score dort** : la découverte reste à 4,5 % ; c'est l'incitation voulue.
6. **L'érosion se voit sans punir** : un mois d'arrêt coûte environ 1 point ; neuf mois, 15 % du gain au plus. Un retour efface tout.
7. **Le plafond tient** : même avec tout appris et des années d'apprentissage, le score reste sous 99 %.

Pour relancer l'étude après un changement des constantes :

```bash
cd clone && node outils/etude-apprentissage.mjs
```

## Ce qui est construit

### Dans le moteur du clone

| Fichier | Rôle |
|---|---|
| `clone/commun/apprentissage.ts` | le calcul du score, pur : dimensions, maturité, érosion, prochaine dimension |
| `clone/src/titulaire/banque.ts` | la banque qui se renouvelle : banque fixe, moment, lacunes, rappels, mises en situation ; où va chaque réponse |
| `clone/src/titulaire/apprentissage.ts` | le score dans l'instance, les questions et leur plafond du jour, le mode Learning (état, comptes en direct, signaux de l'écran), l'export, le relevé |
| `clone/outils/etude-apprentissage.mjs` | l'étude ci-dessus |
| `clone/test/apprentissage.test.ts` | les essais |

L'état du mode, les questions répondues, l'historique du score et l'agrégat de l'écran (chiffré) tiennent dans les réglages de l'instance ; ce qui est appris va dans les tables du modèle de soi, avec les sources `seance`, `seance_habitude` et `ecran`. La migration 34 de l'instance (choix de Julien du 21.12.2026) y ajoute la fin de période d'une réponse du moment (`faits.expire_le`, `decisions.expire_le`), la décision dite ou confirmée par le titulaire et les leçons qui la contredisent à la suite (`decisions.dit`, `decisions.contraires`), l'épisode d'une leçon (`lecons.episode`), le registre d'une préférence et celle qu'elle remplacerait (`regles.registre`, `regles.contredit`), et la source relue en direct (`sources.direct`) ; les décisions de séance déjà écrites y deviennent dites. Une réponse du moment d'avant la migration n'a pas de fin de période et reste.

### Les routes

| Route | Ce qu'elle fait |
|---|---|
| `GET /apprentissage` | l'état : mode allumé ou non, canaux, accord de l'écran, score, dimensions, maturité, érosion, tendance sur 7 jours, prochain pas, questions (répondues, ouvertes, réponses du jour et plafond), jeu (boîte branchée, parties restantes aujourd'hui), ce que l'écran a déjà appris (`ecranObserve`), dernier passage en direct, état du direct (`directEtat` : `actif`, `plafond`, ou `null` quand le mode ou les comptes sont éteints), historique (90 jours) |
| `PUT /apprentissage` | `{ actif, canaux: { comptes, ecran }, accordEcran }` : allumer, éteindre, choisir ce que le mode observe ; l'écran exige `accordEcran: true` |
| `GET /apprentissage/questions` | les cinq prochaines questions (identifiant, dimension, origine, texte, longueur minimale, et pour un rappel l'ancienne réponse), à tout moment |
| `POST /apprentissage/questions` | `{ id, reponse }`, `{ id, passer: true }`, ou pour un rappel `{ id, garder: true }` ; rend le score avant et après |
| `POST /apprentissage/observations` | `{ observations: [{ app, debut, minutes, appareil }] }`, 200 au plus, des sept derniers jours |
| `POST /apprentissage/ecran/oublier` | effacer les signaux et les habitudes tirées de l'écran |

L'export (`GET /export`) contient le mode, les questions répondues, l'historique du score et l'agrégat de l'écran, lisibles. Le relevé de MEGGA ne reçoit que des nombres : mode allumé ou non, les jours d'apprentissage, le score arrondi, et les compteurs par voie.

### La maquette

`docs/maquettes/learning/` : l'écran du learning score sur téléphone et sur ordinateur, cliquable (la jauge, le « i », les dimensions, l'historique, les questions, l'interrupteur du mode Learning, ce qu'il observe et l'accord de l'écran). Le score y est calculé par la même formule.

## Ce qui reste

1. **Les écrans dans `console/`** : la console n'a encore aucun écran du clone. Le learning score y viendra avec le portrait (C2), d'après la maquette relue.
2. **Des mises en situation écrites par un modèle maison**, à partir de ce que le clone sait déjà, pour des questions encore plus proches de la vie du titulaire.
3. **Les notifications de Gmail** à la place du passage horaire (C4).
4. **La capture de l'écran** : l'app ordinateur (C8), et l'étude des possibilités sur iOS et Android.
5. **Recaler les constantes** sur les vrais titulaires : le relevé donne le score et les jours d'apprentissage de chacun ; viser qu'un régulier passe 50 % vers un mois.
6. **Le nom affiché** : « Learning » et « learning score », comme Thomas les a nommés, ou « Apprentissage » et « score de ressemblance » pour une app en français ?

## Questions pour Julien

1. **L'observation de l'écran** : l'avis du juriste avant toute capture (RGPD, nLPD : une observation continue d'une personne, même consentie, demande une AIPD), et le choix de ne jamais l'ouvrir aux mineurs (déjà exclus).
2. **L'érosion** : 0,4 point par semaine après 14 jours, 15 % au plus ; à garder, ou plus douce ?
3. **Le plafond du jour** : 15 réponses par jour ; assez pour avancer vite, pas assez pour remplir le score d'un coup ?
4. **Le score dans le relevé** : la valeur arrondie suffit-elle à MEGGA pour suivre l'engagement, ou faut-il seulement des tranches (moins de 25 %, 25 à 50 %...) ?
5. **Le texte du « i »** ci-dessus.
