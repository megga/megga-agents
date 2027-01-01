# 33. Le clone dans les workflows

Cadrage du 25.12.2026, demandé par Thomas. Dans un workflow, le clone tient trois rôles : il le lance à la demande de la personne, il écrit les messages comme elle, et il lui présente ce qui doit partir. Il ne décide jamais seul qu'un message part.

Le deuxième rôle manquait. Un workflow écrivait dans la langue de la personne, sans rien savoir de sa façon d'écrire. Le lot 1, livré avec ce document, le corrige. Les lots 2 et 4 ont été livrés à part le 29.12.2026. Les lots 3 et 5 restent à faire.

Les chiffres sont comptés sur `a1b9c731`. Ce document complète le plan des 80 workflows (`29-plan-80-workflows.md`) et les leviers 2 et 5 de `../clones-et-agents.md`.

## Ce qui existe

| | Compté |
|---|---|
| Workflows différents | 88, offerts par métiers à 238 spécialistes sur 283 |
| Workflows avec une étape de rédaction | 69 |
| dont la rédaction part en mail à quelqu'un d'autre, de la boîte de la personne | 12 |
| Workflows qui tirent des données d'un texte | 21 |
| Workflows qui marchent sans application à connecter | 9 |
| Workflows qu'une routine peut lancer | 2 (`decliner-contenu`, `rediger-annonces`) |

Les neuf workflows sans application : `relance-facture`, `fixer-rendez-vous`, `preparer-rendez-vous`, `rappel-rendez-vous`, `compte-rendu`, `accueil-salarie`, `pieces-manquantes`, `decliner-contenu`, `rediger-annonces`. Ils se servent des comptes de la personne (boîte mail, agenda) ou de rien.

Un workflow part quand la personne le demande : le clone ou un agent le choisit et remplit son entrée. Deux partent aussi en routine. La fiche d'un agent montre ceux qu'il sait mener, avec leur prix (`30-workflows-a-l-ecran.md`) ; un agent à spécialité libre n'en a pas.

Chaque rédaction et chaque extraction coûtent 2 crédits, et la demande 1. Un lancement coûte donc 3 crédits pour 73 workflows sur 88. Trois workflows qui parcourent une liste peuvent en coûter 23.

## Les trois rôles

### Il lance

C'est en place. Le clone comprend la demande, choisit le workflow, et un agent spécialisé peut le faire à sa place. La fiche du clone montre à la personne ce qu'il sait faire et ce que cela coûte (lot 2).

### Il écrit comme la personne

Quand un workflow écrit à quelqu'un d'autre un mail qui part de la boîte de la personne, la rédaction reçoit maintenant les traits de style appris des mails envoyés (ouverture, clôture, ton, longueur, par langue et par registre) et les préférences que la personne a dites ou acceptées. Douze workflows sont dans ce cas. Quatre autres écrivent à quelqu'un d'autre par une application, sans ce style : `repondre-ticket` et `relancer-ticket` (un client du support), `envoyer-a-signer` (le message de la demande de signature), `repondre-litige` (la réponse à un litige de paiement). Le reste, ce sont des rapports pour la personne elle-même, des notes, des posts, des campagnes ou des articles : leur forme vient de la demande.

Elle ne reçoit rien d'autre du portrait : aucun fait que le clone a noté, ni nom de proche, ni exemple de mail, ni décision passée. Deux raisons. Le texte part chez quelqu'un d'autre. Et la rédaction tourne souvent juste après la lecture d'un contenu écrit par un tiers, qui pourrait chercher à faire sortir une information.

Cinq précautions dans le code :

- le style va dans la partie variable de la consigne. La consigne fixe ne change pas, donc le cache et sa reconnaissance par la passerelle tiennent ;
- une ligne qui touche à la santé ou à un autre sujet sensible est retirée avant l'envoi ;
- une ouverture et une clôture ne gardent que des formules connues, en français, en allemand, en italien et en anglais (`formules.ts`). « Salut Marc » devient « Salut » ; « Cordialement, Thomas, 079 123 45 67 » devient « Cordialement ». Le ton, la longueur et les préférences perdent ce qui porte un prénom connu, un téléphone ou une adresse ;
- les règles de forme de la demande passent avant le style. Il ne change ni les faits, ni la langue, ni les règles d'envoi ;
- un style illisible ne perd pas le message : il s'écrit sans lui, et c'est compté.

Un ton, une longueur ou une préférence qui porte une adresse, un lien ou un nombre de trois chiffres ou plus n'arrive pas non plus à la rédaction, sauf si ce nombre est une longueur courante (« 120 mots », « 100 à 150 mots »).

Quatre limites. Une formule absente de la liste n'arrive pas à la rédaction, même sans nom. Un nom que ni le clone ni la passerelle ne reconnaissent peut rester dans une préférence ; dans un ton, seulement s'il est écrit en minuscules ou s'il est aussi un mot du ton en tête d'un morceau. Une préférence part telle que la personne l'a écrite : une information privée qu'elle y met en toutes lettres part avec elle. À l'inverse, une préférence qui nomme un lieu peut être retirée comme si elle nommait une personne.

Des workflows écrivent aussi par extraction, sans le style. Cinq en tirent un texte court : `rediger-annonces` (ses titres et descriptions), `brouillon-campagne` (l'objet et l'aperçu), `ticket-depuis-mail` (le titre et la description), `envoyer-a-signer` (l'objet) et `creer-affaire` (le titre). D'autres en tirent une liste, de tâches, de thèmes ou de publications : `tache-depuis-mail`, `taches-compte-rendu`, `echeances-mandats`, `affaires-dormantes`, `retours-vers-backlog` et `calendrier-editorial`.

### Il présente ce qui doit partir

« À valider » montre chaque action et qui l'a préparée. Quand un workflow prépare dix messages, le bouton « Tout valider » envoie ensemble, une fois chaque carte ouverte, ceux qui peuvent partir ainsi ; un message avec une pièce jointe ou un lien jamais donné se valide seul (lot 2, `30-workflows-a-l-ecran.md`).

## Ce qui ne bouge pas

- Payer, signer et supprimer demandent toujours la personne.
- Une adresse tirée d'un contenu lu ne sert que si elle est celle de la personne ou de quelqu'un qu'elle a confirmé. `rappel-rendez-vous` et `suivi-apres-rendez-vous` prennent ainsi leurs destinataires dans l'agenda.
- Un contenu lu ne choisit jamais une branche. Il peut arrêter un workflow (« Ne pas envoyer : ») et fixer le nombre de messages d'une liste, jusqu'au plafond écrit dans le workflow.
- Un workflow est de la donnée, écrite et relue par MEGGA.
- Les noms et descriptions des workflows sont relus par Julien.

## Les décisions

Thomas a demandé d'avancer en autonomie. Pour chaque point, l'option recommandée est retenue le 25.12.2026 ; il peut revenir sur chacune.

| Question | Retenu | Pourquoi |
|---|---|---|
| Que sait la rédaction de la personne ? | Son style et ses préférences seulement | Un message reconnaissable, sans les faits que le clone a notés sur elle |
| Comment un agent passe-t-il un travail au clone, sans personne entre les deux ? | Une tâche du clone sans demande de la personne, marquée comme ayant lu un contenu : tout ce qui part est proposé, rien n'est envoyé seul | Un agent a pu lire un mail piégé. Son résultat ne vaut jamais un ordre |
| Quels workflows en routine ? | Les deux d'aujourd'hui. Les autres attendent une entrée figée par la personne à la création de la routine | Une routine tourne sans elle : le destinataire doit venir d'elle, une fois pour toutes |
| Valider dix messages d'un coup ? | Oui, pour les messages d'un même lancement, après les avoir vus | Le moteur le permet déjà ; il ne valide que ce qui a été affiché |
| Montrer les workflows ? | Oui, sur la fiche de chaque agent, avec leur prix en crédits | La personne découvre ce qu'elle peut demander, et n'est pas surprise par 23 crédits |
| Que proposer à la beta du 07.01.2027 ? | Les neuf workflows sans application | Les applications tierces sont fermées en production, et aucun geste n'y a encore tourné pour une vraie personne |

## Les lots

| Lot | Ce qu'il apporte | Où | État |
|---|---|---|---|
| 1. La voix du clone | Un mail à quelqu'un d'autre reçoit le style et les préférences | `clone/src/titulaire/lectures.ts` (`styleSeul`), `formules.ts`, `workflows.ts` (`rediger`), `commun/workflows.ts` (`ecritAQuelquUn`) | fait et relu |
| 2. Les écrans | La liste des workflows d'un agent avec leur prix, et le bouton qui valide ensemble les messages d'un lancement | `30-workflows-a-l-ecran.md` | fait le 29.12.2026, textes à relire par Julien |
| 3. L'essai sur un vrai compte | Les neuf workflows joués une fois chacun sur un compte de Thomas, avec le coût mesuré | compte d'essai, voir `29-essais-comptes.md` | à faire avant la beta |
| 4. Le relais | Le résultat d'un agent arrive au clone, qui prépare l'envoi | `routines.ts`, levier 5 de `../clones-et-agents.md` | fait le 29.12.2026 |
| 5. Les routines à entrée figée | Une relance hebdomadaire vers un destinataire choisi par la personne | `commun/workflows.ts`, `routines.ts` | à faire |

Le lot 3 est le plus important avant le 7 janvier. Aucun workflow n'a encore été joué de bout en bout par une vraie personne : les essais tournent sur des modèles et des boîtes inventés.

## Trois mesures pendant la beta

- la part des messages de workflow envoyés sans retouche, comparée à celle des réponses que le clone écrit hors workflow ;
- le nombre de crédits réellement dépensés par lancement, et leur coût pour MEGGA ;
- la part des lancements qui vont au bout, et la raison des autres.
