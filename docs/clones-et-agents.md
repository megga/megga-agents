# Clones et agents

Demande de Thomas du 22.12.2026 : cadrer l'usage des clones et des agents, les distinguer sur toute la plateforme, y adapter les écrans, et nommer les gains de productivité qui naissent de leur travail commun. Ce dossier est le contrat des lots qui suivent. Il vaut pour les deux produits : le clone d'une personne et les agents d'une entreprise.

## La définition

**Un clone est un agent.** Ce qui le distingue des autres, c'est ce qu'il a appris. Il a appris de vous, là où les autres ont appris un métier, comptable par exemple (précision de Thomas, 22.12.2026). Il écrit et décide donc comme vous, dans vos comptes. Chaque personne en a un seul. Il naît à l'inscription et ne se supprime qu'avec le compte. Une exception, décision de Julien du 22.12.2026 : quand le compte a aussi une place en cours dans une entreprise, le clone se supprime seul et le compte reste ; une place dont l'accès est fini ne le retient plus, tout le compte part.

**Les autres agents ont appris un métier.** Ils travaillent pour quelqu'un : une personne, aux côtés de son clone, ou une entreprise, face à ses clients. On en a autant qu'on veut. On les choisit, on les nomme, on les supprime.

Dire « vos agents » en comptant le clone est donc juste. Ce qui doit se voir partout, c'est ce que chacun a appris : vous, ou un métier. Tout le reste de ce dossier en découle.

| | Le clone | Un autre agent d'une personne | L'agent d'une entreprise |
|---|---|---|---|
| Ce qu'il a appris | vous | un métier | un métier, et l'entreprise |
| Pour qui il travaille | la personne | la personne | l'entreprise |
| À qui il parle | à la personne, et au monde en son nom | à la personne et à son clone | aux clients de l'entreprise |
| Combien | un par personne | 99 au plus | un par entreprise aujourd'hui |
| D'où il vient | de l'inscription | du catalogue des 283 métiers, ou des mots de la personne | d'un modèle de l'atelier (les mêmes 283, plus le généraliste et l'immobilier) |
| Ce qu'il sait | le portrait, qu'il construit | le même portrait, qu'il lit | la présentation de l'entreprise et ses données |
| Ce qu'il peut faire | tout ce que la personne a permis | une partie de ce que le clone peut faire, jamais plus | ce que sa configuration lui donne |
| Par où il passe | l'app, puis WhatsApp et la voix | l'app | WhatsApp, la voix, l'API |
| Ce qui se vend | des crédits | les crédits du même abonnement | des conversations |
| Où on le règle | Réglages (Portrait, Autonomie, Applications) | sa fiche | l'espace de l'entreprise |

## Ce qui se décide le 22.12.2026

Choix de Thomas : ses réponses à quatre questions, et une précision donnée en cours de travail (ce qu'est un clone).

| Sujet | Décision |
|---|---|
| Périmètre | les deux étages : dans le logiciel du clone (le clone et les agents de la personne) et entre les deux produits (le clone d'une personne et l'agent d'une entreprise), avec la même définition |
| Le mot | « agent » partout, pour une personne comme pour une entreprise. « Spécialiste » et « équipe » n'en sont plus des synonymes |
| Ce qu'est un clone | un agent, que l'on distingue parce qu'il a appris de la personne et non un métier |
| Qui agit | comme aujourd'hui : un agent agit au nom de la personne dans la limite de ses droits. « Seul le clone agit » et « l'agent signe sous son nom » sont écartés |
| Profondeur | tout : le cadrage, les mots, les écrans qui manquent, et le moteur |

## Les règles

1. **Le clone est un agent, et il se reconnaît.** Partout où des agents sont listés, il vient le premier, et la ligne qui dit le métier des autres dit pour lui « Votre clone ». Quand un texte parle de lui seul, il dit « votre clone », jamais « votre agent » : le mot précis d'abord. Un autre agent n'est jamais présenté comme la personne.
2. **Un seul mot par chose.** « Agent » remplace « spécialiste » et « équipe » dès qu'on parle de ceux que la personne a ajoutés. « Métier » reste le mot de ce qu'un agent a appris : un agent a un métier, il n'est pas un métier.
3. **Un clone par personne.** Une entreprise n'a pas de clone : ses agents parlent en son nom, son patron a le sien.
4. **Un agent n'a jamais plus de droits que le clone.** C'est déjà la règle du moteur quand le clone confie une tâche (`clone/src/titulaire/delegation.ts`).
5. **Tout ce qui est fait dit par qui.** L'autonomie, la file « À valider », le Journal et les crédits restent communs à la personne ; chaque ligne nomme le clone ou l'agent qui l'a produite.
6. **Le clone est l'entrée par défaut.** On lui parle sans se demander qui fera le travail : il répond, ou il confie. On s'adresse à un agent quand on veut son métier.
7. **Un compte, deux espaces.** Une personne qui a son clone et une entreprise garde un seul compte (décision de Julien du 21.11.2026, `clone-agent/11-espace-client.md`) et passe de l'un à l'autre sans se reconnecter. Un clone ouvert depuis le compte d'une entreprise demande une clé d'accès ou l'application d'authentification (décision de Julien du 22.12.2026) ; la première clé vient avec des codes de secours, comme l'application ; pour les autres clones, elle reste facultative.

## Quand prendre le clone, quand prendre un agent

| Le travail | Qui | Pourquoi |
|---|---|---|
| Répondre à vos e-mails, tenir votre agenda, décider à votre place dans ce que vous avez permis | le clone | il faut que ce soit vous |
| Une demande dont vous ne savez pas à qui elle revient | le clone | il confie à l'agent qu'il faut |
| Un travail de métier qui revient : la relance des factures le lundi, la veille d'un marché, le rapport du mois | un agent, par une routine | il a la méthode et les applications de son métier |
| Une analyse, une relecture, un dossier à préparer | un agent, dans sa conversation | il garde ses documents et son fil à part |
| Répondre aux clients d'une entreprise, jour et nuit | l'agent de l'entreprise | il parle au nom de l'entreprise, sur son numéro |

## L'état des lieux

Relevé le 22.12.2026 sur `c5c3d7ee`.

### Les mots

« Agent » désigne l'agent d'une entreprise, celui qu'une personne ajoute dans son logiciel, et le clone lui-même. C'est juste, puisque le clone en est un, mais rien ne dit ce qui le distingue. L'e-mail de bienvenue l'appelle « Votre agent {prénom} », les conditions « un agent d'IA personnel ». Aucun écran n'écrit qu'il a appris de la personne quand les autres ont appris un métier. Pour ceux qu'une personne ajoute, cinq mots tournent : agent, spécialiste, métier, spécialité, équipe.

### Le logiciel du clone

| Constat | Où |
|---|---|
| Un agent n'a pas de conversation à l'écran : un clic ouvre sa fiche. Le moteur la sert pourtant (`GET /agents/:id/conversation`) | `coquille.tsx` |
| Aucune fiche ne dit ce que l'agent a appris : la personne pour le clone, un métier pour les autres | `fiche-agent.tsx` |
| « À valider » ne dit pas qui a préparé l'action | `GET /a-valider` ne rend pas l'agent |
| Le Journal ne montre l'agent que sur la tâche en cours. Le Journal par jour du moteur (lot J2, `GET /journal/taches`) rend déjà l'agent de chaque ligne : son écran le montrera | `journal/ecran.tsx` |
| Le catalogue s'appelle « Marketplace » et parle de « spécialistes » et d'« équipe » | `marketplace/` |

### Le moteur du clone

Ce qui existe : le clone confie une tâche à un agent (outil `confier`, trois fois par demande au plus), l'agent lit le portrait du clone, une routine appartient à un agent, l'utilisation se détaille par agent.

Ce qui manque :

- un agent ne peut rien demander au clone, ni à un autre agent ;
- une mission que les premiers pas attribuent à un agent n'arrive jamais à cet agent : `missions.agent` est écrit et jamais relu ;
- une suite d'actions prête à l'emploi ne passe jamais d'un agent à l'autre ;
- un agent qui a pris une spécialité libre n'a aucune application.

### Entre les deux produits

Aucun lien n'est codé. L'espace d'une entreprise ne dit jamais « clone ». Une personne qui a les deux arrive toujours sur son clone, sans bascule vers son entreprise. Le lien « Créer mon compte » de la connexion ouvre l'inscription d'un clone sans le dire. Quand l'agent d'une entreprise passe la main à un humain (`transmettre_contact`, `demander_au_courtier`), la demande part sur le WhatsApp du gestionnaire : elle n'arrive jamais à son clone.

## Les leviers de productivité

Chaque levier dit ce que la personne gagne, ce qui existe et ce qui reste à construire.

### Dans le logiciel d'une personne

**1. Une seule entrée, le bon exécutant.** La personne parle à son clone ; il confie à l'agent qu'il faut et rend le résultat. Elle n'a pas à savoir qui sait faire quoi. Le moteur le fait déjà, et le fil de l'app le montre : une ligne pendant que l'agent travaille, avec « Arrêter », puis la même au passé, qui s'ouvre sur l'échange (`console/src/components/clone/confiee.tsx`). Pendant le travail, `GET /taches/en-cours` donne l'agent et l'objet de la tâche (`confiee`), et depuis combien de millisecondes la demande tourne (`depuis`) : l'écran ne montre pas une demande qui tournait avant l'envoi de son message. Une demande partie d'ailleurs (un autre appareil, WhatsApp) et encore dans la file à cet instant peut passer pour la sienne. Ensuite, une carte par tâche confiée reste avec la réponse du clone, avec son agent, son état (finie, arrêtée, interrompue), la demande et la réponse (`clone/src/titulaire/confiee.ts`). L'état dit comment le travail de l'agent s'est terminé ; une demande arrêtée après lui marque sa dernière carte arrêtée, et la réponse déjà rendue reste lisible, sauf si un mail de la demande a été annulé : aucune de ses cartes ne garde alors de réponse. La carte ne va ni sur WhatsApp, ni au modèle, ni dans la recherche. Elle s'efface avec son échange. Supprimer un agent ou un document retire toutes les cartes des demandes où l'agent a travaillé, ou qui ont lu le document ; une copie faite par le clone dans une demande suivante reste. La réponse n'est gardée que d'un agent qui a fini. Quand une boîte est branchée et que l'agent a lu un contenu (mail, agenda, document, application), sa réponse n'y est pas gardée.

**2. Le métier de l'agent, la voix du clone.** Un agent prépare le fond avec la méthode de son métier, le clone l'écrit comme la personne et l'envoie de ses comptes. Le comptable liste les factures en retard, le clone écrit les relances que chaque client reconnaîtra. Le relais n'existait que dans un sens, du clone vers l'agent. Dans l'autre, la personne reste dans la boucle : « Transmettre » pose la réponse de l'agent dans la saisie du clone, elle dit ce qu'elle en attend et l'envoie elle-même. Un agent ne commande jamais le clone seul : il lit des contenus écrits par d'autres et a moins de droits que lui, un ordre direct serait une élévation de droits.

**3. On ne s'explique qu'une fois.** Ce que le clone a appris de la personne (son portrait, ses règles, ses proches, son style) vaut pour chaque agent dès sa création. Un agent ajouté le matin connaît déjà les clients de la personne. C'est codé. Aucun écran ne le dit : la fiche d'un agent doit l'écrire.

**4. Le premier service rendu par le bon agent.** Les premiers pas proposent des agents et leur attribuent des missions. Si la mission arrive à l'agent sous la forme d'une routine à accepter, la personne voit un travail fait dès le premier jour. Le moteur écrit l'attribution et ne la relit pas : c'est le premier correctif.

**5. La routine à relais.** Une routine d'agent dont le résultat part chez le clone : le lundi, l'agent prépare, le clone propose l'envoi, la personne valide d'un geste. Dans le Journal, une routine confiée à un agent porte l'option « Passer le relais » ; son détail dit ce que le clone a fait de la remise. Les règles (`clone/src/titulaire/routines.ts`, `relayer`) :

- Le moteur traite ce que l'agent remet comme un contenu lu, jamais comme une demande de la personne. Un mail piégé que l'agent résume ne peut donc rien faire partir : toute action du clone attend dans « À valider », même quand son curseur est sur « agir ». La remise n'écrit rien en mémoire et ne se délègue pas.
- La carte « À valider » dit de quel agent vient le travail et ce qu'il faut vérifier : le destinataire, les liens, les montants. Dans toute proposition, elle signale aussi un destinataire ou un lien nouveau pour le clone, sauf si la demande le nomme, ou la consigne de la routine quand la personne l'a écrite elle-même ; une suite d'actions les signale toujours. Pour un message, un commentaire, une invitation, un accès ou une publication dans une application dont le clone ne sait pas lire les destinataires, elle le dit aussi.
- Dans ces routines, l'agent n'envoie ni mail ni invitation, et ne lance aucune suite d'actions qui en envoie, pour que le même envoi ne soit pas proposé deux fois. Ses applications lui restent : ce qu'il y propose attend aussi un « oui ».
- Un travail coupé avant sa fin, vide ou qui porte un secret n'est pas remis. Le Journal le dit, et la deuxième tâche n'est pas comptée.
- Une remise restée sur les modèles de MEGGA (une donnée sensible) y reste pendant le relais.
- Le relais est une tâche de plus, à son prix, et l'écran le dit. Il passe les mêmes gardes que la routine (pause, plafond, attente), s'arrête avec elle et ne repart pas seul après une panne. L'état de l'agent et celui du clone sont gardés à part.

Le clone ne se passe pas le relais à lui-même, et une routine proposée en conversation naît sans relais. Choix faits sur délégation de Thomas le 29.12.2026, à relire par Julien.

**6. Valider par auteur.** Quand « À valider » dit qui a préparé chaque action, la personne traite d'un coup tout ce qui vient d'un agent en qui elle a confiance. Plus tard, l'autonomie pourra se régler par agent ; aujourd'hui elle est commune, et ce dossier ne la change pas.

**7. Savoir ce que chaque agent rapporte.** L'utilisation par agent existe. Avec la pause d'un agent (branche `megga/moteur-barre-m1`, non fusionnée), la personne arrête celui qui coûte sans servir, sans le perdre.

### Entre le clone d'une personne et l'agent de son entreprise

**8. Le passage à l'humain arrive au clone.** Quand l'agent d'une entreprise ne sait pas répondre, il demande au gestionnaire. Si ce gestionnaire a un clone, la question lui arrive dans « À valider » avec une réponse déjà écrite dans son style ; il valide, l'agent la rend au client. Le passage à l'humain coûte un geste au lieu d'une réponse à écrire. Il faut relier le gestionnaire d'une entreprise à un compte, puis ouvrir une entrée de l'atelier vers le moteur du clone.

**9. Un compte, deux espaces.** La personne passe de son clone à son entreprise d'un geste, avec la même session. C'est la décision du 21.11.2026 ; il manque la bascule.

**10. Le point du jour commun.** Le clone rapporte chaque matin ce que l'agent de l'entreprise a fait : les conversations de la veille, les alertes, les demandes en attente. La personne lit un seul compte rendu. Il repose sur le lien du levier 8.

**11. Un catalogue, deux usages.** Les 283 métiers sont écrits une fois et servent des deux côtés. Une méthode corrigée pour l'un l'est pour l'autre. C'est en place ; les suites d'actions, elles, ne tournent encore que dans le moteur du clone.

### Ce qui n'est pas retenu

- Un agent qui donne un ordre au clone sans que la personne le relise (voir le levier 2).

- Un agent qui confie à un autre agent sans passer par le clone : la profondeur reste à deux (`PROFONDEUR_MAX`), pour que chaque action remonte à une demande de la personne.
- Un clone pour une entreprise, ou deux clones pour une personne. La ligne « Deux clones séparés (pro et perso) » de l'offre Ultra (`clone-agent/10-tarifs.md`) contredit la règle 3 : à trancher avant qu'un écran la promette.
- L'autonomie par agent (levier 6), remise à plus tard.

## Les lots

| Lot | Ce qu'il apporte | Où | État au 27.12.2026 |
|---|---|---|---|
| 1. Les mots | « clone » dans le lexique ; « votre clone » quand on parle de lui seul (l'e-mail de bienvenue) ; « agent » à la place de « spécialiste » et d'« équipe » ; « métier » pour ce qu'un agent a appris | `docs/VOIX.md`, console, e-mails | fait |
| 2. Le logiciel | la conversation de chaque agent, comme le clone a la sienne ; la fiche qui dit ce que chacun a appris ; « Préparé par » dans « À valider » ; trois textes des premiers pas | console, et `GET /a-valider` dans le moteur | fait |
| 3. Les deux espaces | la bascule entre le clone et l'espace de l'entreprise, dans les deux sens | console | fait ; un client membre d'une seule entreprise ouvre son clone depuis son compte |
| 4. Le moteur | la mission confiée qui arrive à son agent (levier 4) ; « Transmettre » de l'agent au clone (levier 2) | `clone/`, console | fait |
| 5. Le pont | le passage à l'humain qui arrive au clone du gestionnaire (levier 8) : son contrat est dans [pont-agent-clone.md](pont-agent-clone.md) | atelier, porte, `clone/`, console | les quatre parties sont faites ; reste la mise en service (le secret `CLE_PONT`, posé par Julien) |
| 6. La routine à relais | l'agent prépare, le clone propose, la personne valide (levier 5) | `clone/`, console | fait le 29.12.2026 ; le moteur se déploie avant la console |

Ce qui reste, par ordre d'utilité :

1. **La mise en service du pont** (lot 5), dans l'ordre donné par son contrat. Les tâches en plusieurs étapes d'une entreprise passeront par lui, dans le clone relié de son gestionnaire : le moteur de l'agent d'entreprise n'en exécute aucune (décision de Thomas du 27.12.2026).
2. **Les textes légaux.** Les conditions du site appellent le clone « un agent d'IA personnel ». C'est juste, et elles ne changent pas ici : leur empreinte est suivie (`site/empreintes.json`), les modifier redemanderait l'accord des titulaires.
3. **L'entrée, dans l'inscription.** La connexion nomme maintenant les deux entrées : « Créer votre clone », et « Un agent pour vos clients », qui ouvre la demande du site (une entreprise n'a pas d'inscription libre). Il reste à dire « Votre clone » au-dessus de « Créer mon compte », une fois l'onboarding de la PR #785 fusionné.

Chaque lot passe par la relecture à l'aveugle, et par la relecture de sécurité pour ce qui touche les droits, la session ou les consignes des modèles (lots 2 à 4 et 6). Rien n'est fusionné sans elles, ni déployé sans « Fusionne et déploie » de Julien.

## Les textes de référence

À reprendre tels quels, ou à faire relire par Julien avant d'en changer.

| Où | Texte |
|---|---|
| Le clone, là où les autres agents disent leur métier | « Votre clone » |
| Le clone, sous son visage dans sa fiche | « Il a appris de vous. » |
| Un autre agent, sous son visage dans sa fiche | « Il connaît son métier, et ce que votre clone sait de vous. » |
| La barre, le clone compris | « Vos agents » |
| L'entrée d'une personne, au-dessus de « Créer mon compte » (le bouton garde ce nom, `docs/VOIX.md`) | « Votre clone » |
| L'entrée d'une entreprise | « Un agent pour vos clients » |
