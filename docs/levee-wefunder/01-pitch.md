# Le pitch : phrase d'accroche, points forts, diapositives, vidéo, image

Les textes en anglais sont ceux de la page Wefunder. Les passages `[À FOURNIR : ...]` attendent un fait que seuls les fondateurs connaissent. La liste complète est dans le [README](README.md).

## 1. Le pitch en dix secondes

Critères du playbook : 3 à 7 mots simples, 80 caractères au plus, compris par un enfant de dix ans, sans jargon ni nom de société, une phrase qu'on dirait à voix haute et que cinq personnes hors du métier savent répéter.

Version retenue :

> AI that answers your clients and email

Sept mots, 38 caractères. La phrase couvre les deux produits par ce qu'ils font aujourd'hui : les agents répondent aux clients d'une entreprise, le clone s'occupe de la messagerie d'une personne.

Les deux autres angles, à essayer auprès des cinq mêmes personnes :

| Angle | Version | Mots |
|---|---|---|
| Ce que c'est | AI that answers your clients and email | 7 |
| Qui cela aide | Your busywork done, at work and home | 7 |
| Comparaison | A tireless assistant that sounds like you | 7 |

Une phrase qui porte deux produits est plus difficile à répéter qu'une phrase qui en porte un. Si le test des cinq personnes échoue, les phrases par produit sont `AI agents that answer your clients` et `An AI clone that handles your email`, et il faut choisir laquelle ouvre la page.

## 2. Les points forts

Critères du playbook : 3 à 8 faits prouvables, une ligne chacun, un chiffre ou un nom dans chaque ligne, les quatre meilleurs en tête (la page n'en montre que quatre avant « Show more »), la traction d'abord, aucun doublon, et une preuve pour chaque « first », « only » ou « best ».

Dans l'ordre proposé :

1. A real-estate agency in Geneva, Dubai and Marbella has run its client conversations on MEGGA since November 16, 2026
2. `[À FOURNIR : le meilleur chiffre de traction, par exemple « N conversations handled for clients in N weeks » ou « N people use their clone every week »]`
3. Two products on one platform: agents for businesses on WhatsApp and voice, and Clone for individuals
4. Clone reads Gmail, Google Calendar and Outlook, and writes replies in its owner's style
5. Clone plans at 20, 100 and 200 a month, billed in advance, after a 14-day trial
6. One isolated instance and one encryption key per Clone user, with data stored in Europe
7. Your clone asks you before it pays, signs or deletes anything
8. `[À FOURNIR : une ligne sur l'équipe, avec un nom ou un chiffre, par exemple « Founders previously built X at Y »]`

À vérifier avant publication :

- Le point 1 nomme le client seulement avec son accord écrit. Sans accord, la ligne reste telle quelle, sans nom.
- Le point 3 contient un chiffre (deux produits, une plateforme) mais aucune preuve d'usage : il cède sa place dès qu'un deuxième chiffre de traction existe.
- Le point 5 suppose que le paiement est ouvert le jour du lancement. Il est coupé aujourd'hui (`clone/wrangler.jsonc`). Tant qu'il l'est, écrire « Clone plans priced at 20, 100 and 200 a month ».
- Les prix des agents pour professionnels ne sont pas dans le dépôt (le catalogue des forfaits est vide par défaut, `atelier/forfaits.py`). Ils n'apparaissent donc pas ici.
- Les actions construites pour 63 applications n'ont encore tourné pour aucun vrai titulaire (`docs/clone-agent/29-plan-80-workflows.md`). Elles ne figurent pas dans les points forts.
- Le catalogue de 283 agents spécialistes vient d'un dépôt open source sous licence MIT. Il n'y figure pas non plus.

## 3. Les diapositives

Critères du playbook : l'arc accroche, problème, solution, preuve, vision, équipe, demande ; une idée par diapositive ; le texte le plus important est le plus gros ; un visuel par diapositive ; cinq lignes de texte au plus ; des mots que tout le monde comprend. S'y ajoutent, quand la matière existe, le modèle économique, la taille du marché, des citations de clients, la presse et l'emploi des fonds. La dernière diapositive dit comment investir et pourquoi cela compte pour vous.

Format : 1920 x 1080, fond `#F7FAFE`, texte `#010714`, bleu d'action `#0866FF`, police Poppins. Les mascottes de `site/public/img/` peuvent servir de visuel.

| N° | Rôle | Titre | Texte | Visuel |
|---|---|---|---|---|
| 1 | Accroche | AI that answers your clients and email | MEGGA builds AI agents that work for you. Some answer a business's clients. One, your clone, handles your own email. | Deux captures côte à côte : un agent sur WhatsApp, le clone qui propose une réponse |
| 2 | Problème | A client writes at 10 pm. Who answers? | A small team can't reply to every message, call and request at every hour. The client who waits goes elsewhere. | Photo d'un téléphone avec des messages restés sans réponse |
| 3 | Problème | At home, the chores stay with you | Replies to write. Meetings to move. Forms to fill in. Small tasks nobody else can do, because they have to sound like you. | Photo d'une boîte de réception réelle, floutée |
| 4 | Solution | For a business: agents that answer your clients | They reply on WhatsApp and by voice, remember each conversation, and follow the rules you set. Each agent is configured for one trade, starting with real estate. | Capture d'une conversation entre un agent et un client |
| 5 | Solution | For you: a clone that handles your email | You create it by talking to it. It reads your mail and calendar, learns your style, and prepares replies. You choose whether it watches, proposes or acts, and it asks before it pays, signs or deletes. | Capture du réglage d'autonomie |
| 6 | Solution | One platform, two audiences | The agents and the clone share the same platform. What we build for one serves the other. | Schéma : un socle, deux produits |
| 7 | Preuve | Running for a real business since November 16, 2026 | `[À FOURNIR : nom du client avec son accord]`, a real-estate agency in Geneva, Dubai and Marbella, runs its client conversations on MEGGA. | Logo du client avec son accord, sinon une capture anonymisée |
| 8 | Preuve | `[À FOURNIR : le chiffre d'usage]` | `[À FOURNIR : conversations traitées pour le client, comptes de clone ouverts, part des comptes actifs chaque semaine]` | Courbe par semaine |
| 9 | Modèle | Businesses pay per conversation. People pay per month. | Businesses: a monthly allowance of conversations, `[À FOURNIR : prix]`. Clone: Plus 20, Pro 100, Ultra 200 a month, in euros or Swiss francs, paid in advance. | Tableau à deux colonnes |
| 10 | Marché | `[À FOURNIR : taille du marché, avec sa source]` | `[À FOURNIR]` | Schéma simple, un chiffre |
| 11 | Vision | More trades, more of your computer work | For businesses: a new trade after real estate, `[À FOURNIR : lequel]`. For people: from email to the apps you use every day, then your voice. Each step opens when the one before has paying users. | Frise en deux lignes |
| 12 | Équipe | Two founders, equal partners | Julien Gauthier, `[À FOURNIR : titre et une ou deux références]`. Thomas Taillefer, `[À FOURNIR : titre et une ou deux références]`. | Photos des deux fondateurs |
| 13 | Témoignage | `[À FOURNIR : citation du client en service ou d'un utilisateur du clone]` | Nom, photo, une phrase. | Photo de la personne |
| 14 | Emploi des fonds | What this round pays for | `[À FOURNIR : montants ou parts]` Google's security review, an independent penetration test, opening in the United States, `[À FOURNIR : le poste des agents pour professionnels]`. | Diagramme en barres |
| 15 | Demande | Own a part of MEGGA | Invest on this page from `[À FOURNIR : minimum]`. `[À FOURNIR : deux phrases des fondateurs, à la première personne, sur ce que ce projet représente pour eux]` | Photo des fondateurs au travail |

Notes :

- La diapositive 2 ne cite aucun chiffre sur les clients perdus : le dépôt n'en mesure pas.
- La diapositive 6 repose sur `README.md` (un noyau commun, des packs métier, une configuration par client) et sur le fait que le clone est construit sur ce même dépôt. À confirmer par Julien avant de l'écrire en gros.
- La diapositive 10 reste hors du dossier tant qu'aucune source ne chiffre le marché. Wefunder demande d'écarter les affirmations sans preuve.
- La diapositive 11 reprend, pour le clone, les déclencheurs de `docs/clone-agent/13-architecture-mondiale.md`. Le dépôt ne documente pas de deuxième métier pour les agents : la ligne est à fournir ou à retirer.
- Les trois premiers postes de la diapositive 14 sont ceux de la phase 1 du même document, qui ne concerne que le clone. Le poste des agents pour professionnels est à fournir.
- La presse n'a pas de diapositive : aucune parution n'est documentée.
- Aucune diapositive ne décrit comment le clone apprend ni comment il contrôle ses actions. Voir la question du brevet dans le README.

## 4. La vidéo

Critères du playbook : 1 à 5 minutes, paysage 16:9, 1080p au moins, les fondateurs face caméra, des images réelles du produit, ni images d'archives ni dessins animés, des sous-titres (la plupart des gens regardent sans le son). Le script répond aux quatre questions de Y Combinator : que construisez-vous et pour qui, pourquoi cela n'a-t-il pas été fait, pourquoi est-ce difficile, pourquoi ne faut-il pas le manquer.

Durée visée : deux minutes et demie, environ 350 mots. Tournage au téléphone ou à la webcam, dans le lieu où vous travaillez, avec quatre captures d'écran des produits en incrustation.

```text
THOMAS
Hi, I'm Thomas.

JULIEN
And I'm Julien. We're the founders of MEGGA.

JULIEN
We build AI agents that work for you. For a business, our agents
answer clients on WhatsApp and by voice. They remember each
conversation and follow the rules the business sets.

[Screen: an agent answers a client on WhatsApp]

THOMAS
For a person, we build a clone. You create it by talking to it.
It reads your mail and your calendar, learns how you write and
how you decide, and prepares your replies for you.

[Screen: the clone proposes a reply, the owner approves it]

JULIEN
Why hasn't it been done? Some assistants can talk, but they act
on nothing. Other tools can act, but they know nothing about the
person or the business they work for. We put the three together:
knowing you, sounding like you, and acting for you.

THOMAS
It's hard because an agent that speaks in your name, or acts in
your accounts, has to be trusted. So a business sets the rules
its agents follow. Each clone runs in its own isolated instance,
with its own encryption key. You choose, task by task, whether it
watches, proposes or acts. And it always asks before it pays,
signs or deletes anything.

[Screen: the autonomy setting]

JULIEN
This is running today. Since November 16, 2026, a real-estate
agency has run its client conversations on our platform.
[À FOURNIR : une phrase sur l'usage, avec son chiffre]

THOMAS
We're raising on Wefunder because the people who rely on our
agents, at work or at home, should be able to own part of the
company that runs them.

JULIEN
This round lets us pass Google's security review, commission an
independent penetration test, and open in the United States.

THOMAS
Read our page, ask us anything, and join us.
```

Avant de publier :

- Sous-titrer avec Descript, Veed ou Kapwing.
- La phrase sur l'emploi des fonds se dit dans la vidéo de la page Wefunder. Elle est coupée dans toute version diffusée ailleurs après le dépôt du Form C, car l'emploi des fonds fait partie des conditions de l'offre.
- Pendant le test de marché, remplacer « join us » par « reserve your spot » et afficher la mention légale en fin de vidéo.

## 5. L'image principale

Critères du playbook : paysage, plus large que haute, nette et en haute résolution, sans texte ni logo ajouté (le nom figure déjà sur la carte), lisible à toutes les tailles.

Proposition : Julien et Thomas devant deux écrans, un téléphone où un agent répond à un client et un ordinateur où le clone propose une réponse, photographiés dans leur lieu de travail, en lumière naturelle. Format 16:9, 2400 x 1350 au moins, le sujet au centre pour supporter les recadrages.

Solution de repli si la photo ne peut pas être prise : une capture propre d'un agent en conversation avec un client, sur fond `#F7FAFE`, sans donnée personnelle réelle.

## 6. La demande de retour sur le pitch

Critères du playbook : 5 à 10 contacts proches au regard exigeant (investisseurs providentiels, conseillers, clients, amis francs), un message court et personnel avec le lien d'aperçu, trois questions. Ce qui revient deux fois se corrige. Ceux qui disent qu'ils investiraient sont notés dans le tableau de suivi.

En français :

```text
Bonjour [prénom],

Nous préparons une levée de fonds participative pour MEGGA sur Wefunder. Avant de l'ouvrir, j'aimerais votre regard sur notre page : [lien d'aperçu]

Trois questions. L'histoire est-elle claire ? Qu'est-ce qui manque ou prête à confusion ? Est-ce que vous investiriez ? Une réponse franche m'aide plus qu'une réponse aimable.

Merci,
[prénom]
```

En anglais :

```text
Hi [name],

We're about to open a Community Round for MEGGA on Wefunder. Before it goes live, I'd value your eye on our pitch: [preview link]

Three questions. Is the story clear? Is anything confusing or missing? Would you invest? A frank answer helps me more than a kind one.

Thank you,
[name]
```

Ce qu'il faut surveiller dans les réponses : deux points forts qui disent la même chose, la meilleure traction reléguée sous le quatrième rang, un mot qu'une personne hors du métier ne comprend pas, une affirmation sans chiffre.
