# 20. Le mode Learning et le learning score

Écrit le 25.11.2026, à la demande de Thomas. Ce fichier pose les fondations du mode Learning : ce qu'il fait, comment le learning score se calcule, l'étude de sa progression, ce qui est construit dans le moteur du clone, et ce qui reste à trancher. Rien n'est fusionné ni déployé sans « Fusionne et déploie » de Julien.

## L'idée

Après la création de son compte, le titulaire peut allumer le mode Learning quand il veut, sur son téléphone comme sur son ordinateur, et l'éteindre d'un geste. Tant qu'il est allumé, son clone apprend de lui en direct : ses compétences, ses habitudes, ses expressions, ses décisions. Le clone devient de plus en plus proche de la personne réelle.

Le **learning score** dit où en est cette ressemblance. Il part de 1 % à la création du compte, monte quand le clone apprend, et ne touche jamais 100 % : il y aura toujours un écart entre le clone et la personne. Le score est là pour donner envie d'allumer le mode Learning et d'y revenir.

## Les décisions de Thomas (25.11.2026)

| Sujet | Décision |
|---|---|
| Ce dont le clone apprend en direct | **Les trois canaux** : les séances de questions, les comptes lus au fil de l'eau, l'observation de l'écran |
| L'érosion | **Oui, lentement** : le score baisse un peu quand le clone n'apprend plus pendant longtemps |
| Le périmètre des fondations | **Le moteur et une maquette** : l'étude, le calcul, les routes et leurs essais dans `clone/`, et une maquette mobile et ordinateur ; pas encore d'écran dans `console/` |

## Les trois canaux

Le titulaire choisit ses canaux. Par défaut, à la première activation : les séances et les comptes sont allumés, l'écran est éteint.

### Les séances de questions

Le clone pose de courtes questions et des mises en situation, cinq par séance : « Un client vous demande un devis pour la semaine prochaine. Écrivez votre réponse comme vous l'enverriez. », « On vous propose une réunion sur un créneau déjà pris. Que faites-vous ? ». La banque compte quarante questions, dix par dimension (écriture, décisions, connaissances, habitudes), sans sujet sensible.

- Une séance commence par les dimensions les moins connues, et mêle les genres : jamais cinq questions du même genre.
- Une réponse est écrite telle que le titulaire l'a dite, comme ce qu'il dit à l'accueil : confirmée, certitude 1. Écriture : un exemple de son style ; décision : une décision (situation, choix) ; connaissance : un fait ; habitude : un fait rangé à part.
- Une réponse qui contient un mot de passe, un code ou une clé est refusée, et rien n'est gardé. Une réponse qui touche à une donnée sensible est gardée et marquée sensible.
- Une question passée revient en fin de file. Aucune séance n'appelle de modèle : aucun crédit, rien ne sort de l'instance.

### Les comptes en direct

Tant que le mode et ce canal sont allumés, le clone relit toutes les heures ce que le titulaire a envoyé depuis le passage d'avant, et son agenda. Il reprend exactement la lecture des sources (C3.1) : mêmes plafonds de dépense, même extraction sur les modèles maison, mêmes corps de mails effacés après extraction.

- Seule une source déjà lue en entier repart. Une source arrêtée par le titulaire, au plafond ou à rebrancher reste où elle est.
- Les mails reçus ne sont jamais relus en direct : le clone apprend de ce que le titulaire fait, pas de ce qu'on lui écrit.
- Ce qui est arrivé depuis le passage d'avant (des mails envoyés, des événements) compte comme un apprentissage.
- Les corrections faites ailleurs dans l'app comptent aussi quand le mode est allumé : une proposition validée ou retouchée, un brouillon gardé, un tour du jeu, une réponse aux questions du point du jour, une correction du portrait.

À terme, les notifications de Gmail (C4) remplaceront le passage horaire : le clone apprendra dans la minute.

### L'observation de l'écran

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
| Écriture | 25 % | les styles par contexte, les exemples de sa main (mails envoyés, retouches, séances) |
| Décisions | 20 % | les décisions connues, deux fois plus quand elles sont sûres (dites, ou vues souvent) |
| Connaissances | 20 % | les faits et les personnes, deux fois plus quand le titulaire les a confirmés |
| Habitudes | 15 % | les règles, les missions acceptées, les habitudes (séances, écran), l'agenda |
| Fidélité | 20 % | ce qui se mesure : le jeu « Qui a écrit ça ? » et les propositions validées sans retouche |

La fidélité est la seule dimension qui ne se remplit pas en racontant : elle se prouve. Être pris pour le titulaire une fois sur deux au jeu, c'est être indiscernable ; une mesure vaut d'autant plus qu'elle repose sur beaucoup d'essais.

### Le calcul

Pour chaque dimension, une couverture `c = 1 - exp(-E / k)`, où `E` est ce qui est appris (pondéré) et `k` une constante propre à la dimension. Puis :

```
Q = somme des poids x couvertures                  (ce que le clone sait, de 0 à 1)
M = 1 - exp(-jours d'apprentissage / 30)           (la maturité, de 0 à 1)
score = 1 + 98 x Q x (0,35 + 0,65 x M)             (en %, à une décimale)
```

- **1 % à la naissance** : rien d'appris, `Q = 0`.
- **Le temps compte** : seuls les jours où le clone a appris en mode Learning font mûrir le score. Une boîte mail lue d'un coup n'est pas un mois passé ensemble : sans aucun jour d'apprentissage, le score plafonne à environ 35 % de ce que le clone sait.
- **Jamais 100 %** : `Q` et `M` approchent 1 sans l'atteindre, donc le score approche 99 % sans l'atteindre. L'affichage s'arrête à 98,9 %.
- Le code : `clone/commun/apprentissage.ts`, une fonction pure, la même pour l'instance, l'étude et les essais.

### L'érosion

La personne change ; un clone qui n'apprend plus prend du retard. Après 14 jours sans apprentissage en mode Learning, le score perd 0,4 point par semaine, jamais plus de 15 % de ce qu'il a gagné, jamais sous 1 %. Dès que le clone réapprend, l'érosion s'efface : le titulaire « rattrape » son clone d'un coup, ce qui récompense le retour.

### Le prochain pas

Avec le score, le clone dit où apprendre rapporte le plus maintenant, en un geste concret : allumer le mode, faire une séance, jouer au jeu, brancher sa boîte, choisir ses sources, allumer l'écran. C'est la dimension dont le poids fois ce qui reste à apprendre est le plus grand.

### Le texte du « i »

Proposé pour l'écran, à relire par Julien :

> **Pourquoi jamais 100 % ?**
> Votre clone apprend de vous chaque jour, mais il ne sera jamais vous. Vous changez, vous vivez des choses qu'il ne voit pas, et certaines décisions ne se devinent pas. Son score s'approche donc de 100 % sans jamais l'atteindre.
> Il monte quand vous lui apprenez quelque chose en mode Learning : vos réponses, vos corrections, ce que vous écrivez. Il monte plus vite avec le temps passé ensemble. Il baisse doucement si vous arrêtez longtemps, parce que vous, vous continuez de changer.
> Le score se calcule dans votre clone, à partir de nombres seulement. MEGGA n'en voit que la valeur arrondie.

## L'étude de la progression

Cinq profils simulés jour après jour pendant un an, avec le calcul même de l'instance (`clone/outils/etude-apprentissage.mjs`). Les rythmes sont des hypothèses, à recaler sur les vrais titulaires.

- **Découverte** : l'accueil (8 faits, 3 personnes, 1 règle, 2 missions), jamais le mode Learning.
- **Occasionnel** : une séance par semaine, aucun compte branché.
- **Régulier** : Gmail et l'agenda lus au premier jour (12 mois d'envoyés, 6 mois d'agenda), les comptes en direct, trois séances par semaine, dix propositions tranchées par semaine (de 40 % à 85 % sans retouche en trois mois), le jeu toutes les deux semaines.
- **Assidu** : le régulier, plus l'écran (une habitude tous les trois jours, une trentaine au plus), quinze propositions de plus par semaine, le jeu chaque semaine.
- **Pause** : le régulier, qui éteint le mode Learning au 90e jour.

| Profil | J0 | J1 | J7 | J14 | J30 | J60 | J90 | J120 | J180 | J365 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Découverte | 4,5 | 4,5 | 4,5 | 4,5 | 4,5 | 4,5 | 4,5 | 4,5 | 4,5 | 4,5 |
| Occasionnel | 4,5 | 6,4 | 6,4 | 8,5 | 14,1 | 20,4 | 22,7 | 25,1 | 28,2 | 34,3 |
| Régulier | 4,5 | 18,6 | 25,5 | 33,5 | 46,5 | 61,3 | 70,1 | 75,6 | 82,1 | 89,6 |
| Assidu | 4,5 | 18,8 | 27,7 | 37,2 | 51,9 | 67,4 | 75,9 | 80,8 | 86,5 | 93,0 |
| Pause | 4,5 | 18,6 | 25,5 | 33,5 | 46,5 | 61,3 | 70,1 | 69,1 | 65,7 | 59,7 |

Au bout d'un an, le régulier est à 94 % en écriture, 97 % en décisions et en connaissances, 86 % en habitudes, mais 75 % en fidélité : c'est la fidélité mesurée qui retient le score, et c'est voulu. Le pausé perd 10,4 points en neuf mois, sur les 70,1 qu'il avait.

### Ce que l'étude montre

1. **Un premier saut qui accroche** : brancher sa boîte fait passer de 4,5 % à près de 19 % le premier jour. C'est le moment où le titulaire voit que ça marche.
2. **Une montée lisible ensuite** : environ +1 point par jour le premier mois pour un régulier, puis de moins en moins. Le titulaire voit son clone progresser chaque semaine (la tendance sur 7 jours est affichée).
3. **Sans le mode, le score dort** : la découverte reste à 4,5 % ; c'est l'incitation voulue.
4. **Les séances seules s'essoufflent** : l'occasionnel épuise les quarante questions en huit semaines, puis ne gagne plus qu'avec le temps. Il faut une banque qui se renouvelle (plus bas).
5. **L'érosion se voit sans punir** : un mois de pause coûte environ 1 point ; neuf mois, 15 % du gain au plus. Un retour efface tout.
6. **Le plafond tient** : même avec tout appris et des années de mode Learning, le score reste sous 99 %.

Pour relancer l'étude après un changement des constantes :

```bash
cd clone && node outils/etude-apprentissage.mjs
```

## Ce qui est construit

### Dans le moteur du clone

| Fichier | Rôle |
|---|---|
| `clone/commun/apprentissage.ts` | le calcul du score, pur : dimensions, maturité, érosion, prochaine dimension |
| `clone/src/titulaire/apprentissage.ts` | le mode dans l'instance : état et réglage, banque et séances, comptes en direct, signaux de l'écran, export, relevé |
| `clone/outils/etude-apprentissage.mjs` | l'étude ci-dessus |
| `clone/test/apprentissage.test.ts` | les essais |

Aucune migration : l'état du mode, l'historique du score et l'agrégat de l'écran (chiffré) tiennent dans les réglages de l'instance ; ce qui est appris va dans les tables du modèle de soi, avec les sources `seance`, `seance_habitude` et `ecran`.

### Les routes

| Route | Ce qu'elle fait |
|---|---|
| `GET /apprentissage` | l'état : allumé ou non, canaux, accord de l'écran, score, dimensions, maturité, érosion, tendance sur 7 jours, prochain pas, séances, dernier passage en direct, historique (90 jours) |
| `PUT /apprentissage` | `{ actif, canaux: { seances, comptes, ecran }, accordEcran }` : allumer, éteindre, choisir ses canaux ; l'écran exige `accordEcran: true` |
| `GET /apprentissage/seance` | les cinq prochaines questions |
| `POST /apprentissage/seance` | `{ id, reponse }` ou `{ id, passer: true }` ; rend le score avant et après |
| `POST /apprentissage/observations` | `{ observations: [{ app, debut, minutes, appareil }] }`, 200 au plus, des sept derniers jours |
| `POST /apprentissage/ecran/oublier` | effacer les signaux et les habitudes tirées de l'écran |

L'export (`GET /export`) contient le mode, l'historique du score et l'agrégat de l'écran, lisibles. Le relevé de MEGGA ne reçoit que des nombres : allumé ou non, les jours d'apprentissage, le score arrondi, et les compteurs par canal.

### La maquette

`docs/maquettes/learning/` : l'écran du mode Learning sur téléphone et sur ordinateur, cliquable (l'interrupteur, la jauge, le « i », les dimensions, l'historique, une séance, les canaux et l'accord de l'écran). Le score y est calculé par la même formule.

## Ce qui reste

1. **Les écrans dans `console/`** : la console n'a encore aucun écran du clone. Le mode Learning y viendra avec le portrait (C2), d'après la maquette relue.
2. **Une banque qui se renouvelle** : quarante questions s'épuisent en deux mois. Prochaine étape proposée : des questions tirées de ce que le clone ne sait pas encore (une personne sans lien connu, un genre de mail sans décision), composées dans l'instance, puis des mises en situation écrites par un modèle maison.
3. **Les notifications de Gmail** à la place du passage horaire (C4).
4. **La capture de l'écran** : l'app ordinateur (C8), et l'étude des possibilités sur iOS et Android.
5. **Recaler les constantes** sur les vrais titulaires : le relevé donne le score et les jours d'apprentissage de chacun ; viser qu'un régulier passe 50 % vers un mois.
6. **Le nom affiché** : « Learning » et « learning score », comme Thomas les a nommés, ou « Apprentissage » et « score de ressemblance » pour une app en français ?

## Questions pour Julien

1. **L'observation de l'écran** : l'avis du juriste avant toute capture (RGPD, nLPD : une observation continue d'une personne, même consentie, demande une AIPD), et le choix de ne jamais l'ouvrir aux mineurs (déjà exclus).
2. **L'érosion** : 0,4 point par semaine après 14 jours, 15 % au plus ; à garder, ou plus douce ?
3. **Le score dans le relevé** : la valeur arrondie suffit-elle à MEGGA pour suivre l'engagement, ou faut-il seulement des tranches (moins de 25 %, 25 à 50 %...) ?
4. **Le texte du « i »** ci-dessus.
