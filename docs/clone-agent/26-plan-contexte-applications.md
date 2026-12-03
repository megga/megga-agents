# 26. Le plan : le clone comprend les applications du client

Écrit le 01.12.2026, d'après le code de `main` (72889f1e), le plan de C4.6 (megga/megga-agents#186) et la documentation publique du fournisseur de connexions. À relire par Julien avant tout code. Ce qui vient de la documentation n'a pas été essayé sur notre compte : le sous-lot 26.0 le vérifie.

Dans ce plan, « le fournisseur » est le fournisseur de connexions aux applications. Son nom est un secret industriel : il n'est écrit ici que dans les chemins de fichiers qui le portent déjà.

## Le but

Quand le client connecte une application, son clone comprend l'application (ce qu'elle fait, ses objets, ses outils) et le compte du client (ses projets, ses pipelines, ses listes, par leurs noms). Pour toute application du catalogue, sans rien écrire à la main par application.

Trois exigences, dans cet ordre quand elles se contredisent : **sécurisée**, **intuitive**, **facile pour le client**.

## Les choix de Julien (01.12.2026)

- Ce chantier est au cœur du projet.
- Le fournisseur n'est jamais cité : ni page de confidentialité, ni liste de fournisseurs, ni écran, ni texte.
- Les applications à clé d'API sont ouvertes dès le lancement.
- Pas de liste d'attente : ouverture directe en production, après quelques jours sur nos propres comptes (`COMPOSIO=essai`).
- La maquette fait foi : aucun écran avant que le cas soit dans la toile.
- MEGGA ne crée aucune application chez les éditeurs : le fournisseur a été choisi pour cela. Les 134 applications à bouton s'ouvrent au lancement par sa connexion gérée.
- Le métier vient des 283 agents spécialisés du catalogue (`atelier/gabarits/catalogue`), jamais d'un savoir-faire réécrit par application : aucune redondance. Le plus important : l'agent comprend ce que le client veut faire, avec les connecteurs et avec les spécialistes.
- Le dépôt reste public.
- Le moteur des entreprises passe lui aussi à tout le catalogue d'applications.

## L'état des lieux

| Constat | Où |
|---|---|
| 134 applications sur 1 841 se connectent : tout ce qui n'a pas de connexion gérée par le fournisseur est refusé | `lienComposio`, `clone/relais/src/composio.ts` |
| 1 367 applications demandent une clé d'API, 182 un OAuth sans application gérée, 111 sont des versions MCP à enregistrement automatique, 30 sont sans connexion | table publique du fournisseur, relevée le 01.12.2026 |
| Les outils sont coupés à 100, par ordre alphabétique (GitHub 905, Salesforce 595, HubSpot 355, Slack 174) | `OUTILS_MAX` |
| Ce qu'un outil renvoie, la marque « important », la description lisible : publiés, jetés | `outilsComposio` |
| Le nom court d'une application doit tomber juste, sinon « unknown app » | `proposerConnexion`, `clone/src/titulaire/tiers.ts` |
| Rien sur le compte du client | |
| Après une lecture tierce, plus aucun outil tiers n'agit seul ; un outil tiers n'agit seul qu'avec les mots du client | `aLuTiers`, `horsDemande`, `clone/src/titulaire/moteur.ts` |
| Par défaut, le fournisseur garde les arguments et les résultats de chaque appel jusqu'à un an ; l'option qui l'empêche est payante | plan de C4.6 (megga/megga-agents#186) |

## Trois pièces, un rôle chacune

| Pièce | Ce qu'elle sait | D'où elle vient |
|---|---|---|
| **Le spécialiste** | Le métier : comment bien faire (le stratège des publicités sociales connaît déjà TikTok Ads, Meta, LinkedIn) | Les 283 agents du catalogue, tels quels |
| **Le connecteur** | L'accès : pouvoir lire et agir dans le compte du client | Le fournisseur, par le sas |
| **La carte du compte** | Le terrain : ce qu'il y a chez ce client, par ses noms | L'exploration, par programme |

Tout existe déjà. Ce plan n'ajoute pas de pièce : il rend leur assemblage solide.

## La compatibilité : deux moteurs, un contrat

Le système a deux moteurs, qui lisent la même configuration (`noyau/config_clone.py` : un schéma exporté, vérifié des deux côtés sur les mêmes cas).

| | Le moteur des entreprises | Le moteur du clone |
|---|---|---|
| Code | `noyau/`, `atelier/` (Python, Agno) | `clone/` (TypeScript) |
| Les 283 spécialistes | Oui (`atelier/gabarits/catalogue`) | Non |
| Les connecteurs | `noyau/composio.py` : des outils choisis un par un dans l'offre de MEGGA, 40 au plus | `clone/relais/src/composio.ts` : toute application, 100 outils par ordre alphabétique |
| Avant une action | Rien : MEGGA ne donne que des outils qu'on peut laisser faire | Le sas : genre, plancher, validation |
| Le client chez le fournisseur | Son identifiant de client | Un identifiant tiré au hasard |
| Ce que le rôle sait de ses outils | Le socle lui dit qu'il n'a peut-être pas les logiciels dont son rôle parle | Sans objet |

Les mêmes connecteurs sont donc écrits deux fois, avec deux jeux de règles. C'est là que la compatibilité est fragile.

La règle de ce plan, reprise de la configuration : **une seule définition, vérifiée des deux côtés**. Le lien spécialiste, application, le choix des outils montrés, la forme de la carte du compte et les règles du sas sont écrits une fois, exportés (`clone/commun/`), et joués par la CI sur les mêmes cas dans les deux moteurs. Une règle qui ne passe pas des deux côtés ne se fusionne pas.

## Le secret : où le nom fuit déjà

| Fuite | Parade |
|---|---|
| Le dépôt `megga-agents` est public : 72 fichiers portent le nom | Accepté par Julien : le secret porte sur ce que voit un client, pas sur le code |
| Les logos se chargent depuis le domaine du fournisseur, dans le navigateur du client, déjà en production sur la page Utilisation | Les logos servis depuis notre domaine, copiés une fois |
| L'adresse de retour porte un paramètre au nom du fournisseur | Un nom neutre |
| L'écran de connexion du fournisseur : d'après sa documentation, il prend nos couleurs mais reste sur son domaine | Limite connue pour les 134 applications à bouton, à confirmer par 26.0 ; Julien tranche avant l'ouverture. Pour une clé d'API, voir plus bas |
| Pour les 134 applications à bouton, l'écran d'accord de l'éditeur affiche le nom du fournisseur : c'est son application qui demande l'accès | Accepté par Julien : aucune application de MEGGA chez les éditeurs. D'après la documentation du fournisseur, cet écran ne change pas sans une application à nous chez l'éditeur : le nom y reste. 26.0 le confirme |
| Pour une clé d'API, la page du fournisseur | La clé saisie sur une page de MEGGA (sous-lot 26.4) |
| Les messages d'erreur et les journaux vus par le client | Relus : aucun nom |

## Le principe : rien de neuf n'entre dans les consignes

Le sas de C4.6 reste entier. Ce plan ajoute quatre choses, chacune avec sa parade.

| Ajout | Risque | Parade |
|---|---|---|
| **Le lien spécialiste, application** : pour chaque spécialiste, les familles d'applications avec lesquelles il travaille | Un spécialiste qui reçoit des outils sans rapport avec son rôle ; un texte piégé du catalogue du fournisseur qui atteint tous les clones | Une table de MEGGA, calculée une fois (le rôle du spécialiste d'un côté, la catégorie de l'application de l'autre), relue, versionnée dans le dépôt. Aucun texte du fournisseur n'y entre, aucun modèle ne l'écrit à la volée. Elle oriente, elle n'autorise rien : le sas décide toujours |
| **Tous les outils**, cherchés par le sens | Un outil dangereux remonte par sa description | L'empreinte couvre la liste entière ; le genre et le plancher de chaque outil ne changent pas, à une précision près pour les applications du fournisseur, où sa marque de lecture compte aujourd'hui : une lecture se décide par plusieurs conditions de MEGGA, jamais par cette marque seule ; la recherche se fait chez nous (le modèle d'embedding maison), jamais chez le fournisseur : les mots du client n'y partent pas |
| **La carte du compte** | Une consigne cachée dans un nom d'objet ; une exploration qui coûte ou ne finit pas ; des données du client gardées en clair | **Aucun modèle ne lit le compte** : l'exploration est un programme, qui n'appelle que des outils en lecture seule, sans argument libre, et ne garde, chez MEGGA, que des noms et des identifiants d'après le schéma de la réponse ; ce que le fournisseur garde de ces appels dépend de la question 1, à trancher avant 26.5. Noms bornés à 60 caractères, nettoyés, rendus au modèle comme une donnée reçue, jamais comme une consigne. Chiffrée dans l'instance, dans sa table ; jamais dans les faits ni les consignes. Un plafond d'appels. Effacée avec l'application |
| **La clé d'API** | La clé lue par le modèle, gardée, journalisée | Saisie dans une fenêtre de l'app, jamais dans la conversation ; elle traverse l'instance et le relais sans y être gardée ni journalisée ; le modèle ne la voit jamais ; `contientSecret` la refuse partout ailleurs |

Et une règle, la seule qui desserre un garde-fou (sous-lot 26.7) :

> Un identifiant de la carte peut repartir, sans validation, vers la **même** application, pour **lire** seulement, tant que la tâche n'a lu aucun contenu venu d'ailleurs (un e-mail, une autre application).

Sans la dernière condition, le choix des identifiants relus pourrait faire sortir, bit par bit, ce qu'un e-mail contenait. Écrire, payer, supprimer : rien ne change.

## Le parcours du client

1. Le client dit ce qu'il veut, ou nomme une application.
2. Le clone pose la carte « Connecter », avec le vrai logo.
3. Le client se connecte : un bouton, ou sa clé dans la fenêtre.
4. La tâche reprend seule.
5. Le clone parle avec les noms du compte (« Ventes Genève ou Partenaires ? »). Les validations montrent des noms, jamais des codes.
6. Dans Réglages, le client voit ce que son clone connaît de chaque application, et peut le supprimer.

Une application qui ne peut pas se connecter le dit, sans carte.

## Les sous-lots

Une PR par sous-lot, petite, sur `main`. Le code de chaque PR est relu avant fusion.

| Sous-lot | Contenu |
|---|---|
| **26.0 Vérifier** | Sur un compte d'essai : les champs réels des outils (ce qu'ils renvoient, « important », lecture seule), l'épinglage d'une version, la création d'un compte connecté par clé d'API **par l'API** (sans la page du fournisseur), les 111 versions MCP, l'option sans conservation des données et son prix, une marque propre sur l'écran de connexion et le domaine qu'il garde, l'écran d'accord des éditeurs ; l'étanchéité entre titulaires ; la version réellement servie à l'exécution ; un balayage du catalogue entier. Un court relevé ; ce qui contredit ce plan le corrige |
| **26.0b Durcir l'existant** | Avant 26.1 : un durcissement de ce qui est déjà en place, et un interrupteur par application, pour en fermer une sans toucher aux autres |
| **26.1 Le secret** | Les logos depuis notre domaine, le paramètre de retour renommé, les erreurs et les journaux relus. Livrable tout de suite : la page Utilisation fuit déjà |
| **26.2 Tous les outils** | La fin de la coupe alphabétique ; l'empreinte sur la liste entière, à une version fixée ; à l'ouverture d'un service, les outils importants et une recherche par le sens dans ce service ; la taille de `serveurs.outils` pour 900 outils |
| **26.3 Le lien** | Dans le moteur du clone seulement ; le moteur des entreprises le reçoit avec 26.E. La table spécialiste, familles d'applications. Avec elle : la demande du client mène au bon spécialiste et à la bonne application ; un spécialiste qui a besoin d'une application non connectée pose la carte « Connecter » ; une application connectée donne ses outils au spécialiste concerné, dont le socle ne dit plus qu'il n'a pas le logiciel. Aucun savoir-faire réécrit par application |
| **26.4 Connecter plus** | Après la réponse à la question 2. L'application cherchée par son nom, sur une copie du catalogue gardée chez nous ; la clé d'API par la fenêtre de l'app. Les versions MCP restent hors du lancement |
| **26.5 La carte du compte** | Après la réponse à la question 1. L'exploration par programme, la table chiffrée, le plafond, l'effacement |
| **26.6 Le parcours** | La reprise seule après la connexion ; les choix et les validations par les noms |
| **26.E Le moteur des entreprises** | À décider avant 26.2 : un seul sas appelé par les deux moteurs, plutôt que deux copies des règles (proposition de Thomas). Tout le catalogue ne s'y ouvre qu'avec les règles du sas : la validation avant d'agir, le plancher, la liste figée, l'identifiant au hasard chez le fournisseur (les comptes déjà connectés sous l'identifiant du client sont à reprendre). Tant que ce n'est pas fait, ce moteur garde l'offre choisie par MEGGA. Le socle des spécialistes ne dit plus qu'ils n'ont pas le logiciel quand son connecteur est là |
| **26.7 La règle étroite** | Inchangé. Après les essais d'attaque, avec l'accord de Thomas : elle touche le plancher qu'il a décidé |
| **26.8 Les écrans** | En dernier, quand la toile les montre : la fenêtre de la clé, « ce que le clone connaît » dans Réglages |

**L'ordre** : 26.0, puis 26.0b, puis 26.1 et 26.2 (aucun ne dépend de la toile ; la forme du sas de 26.E se décide avant 26.2), puis 26.3 à 26.6 (26.4 après la question 2, 26.5 après la question 1), puis 26.E, puis 26.7 et 26.8. Tout fonctionne avant 26.7, avec les garde-fous d'aujourd'hui : le client valide seulement plus souvent.

## Les essais d'attaque

Par sous-lot, des essais qui reproduisent l'attaque sur un clone d'essai, jamais une lecture du code :

- une consigne dans un nom d'objet du compte, dans une description d'outil, dans un résultat ;
- une donnée du client qui sort par les arguments d'une lecture, bit par bit compris ;
- une application qui change ses outils entre deux appels ;
- une exploration qui ne finit pas, ou des réponses énormes ;
- un catalogue piégé qui vise la fiche commune ;
- une clé d'API retrouvée dans un journal, un fil, une réponse du modèle ;
- le nom du fournisseur retrouvé dans une page, une adresse, une requête du navigateur.

## La mesure

Une vingtaine d'applications, de 5 à 900 outils. Les mêmes demandes avant et après : la bonne application proposée, le bon outil trouvé, la tâche faite, le nombre de validations, le coût.

## Les interdits

- Le banc `megga-console-banc` est gelé : essais sur un clone d'essai.
- Rien sur four-seasons-properties ni sur un client réel.
- Aucune table dans la base de la console.
- Le WhatsApp du clone reste de côté.
- Aucun résultat d'essai d'attaque, aucune clé, aucun nom de partenaire dans un dépôt public.
- Les textes vus par le client : courts, sans phrase d'aide ; Julien les relit.

## Questions pour Julien

1. **La conservation des données.** Avec la carte du compte, plus de données du client passent chez le fournisseur. L'option sans conservation est payante : la prendre avant d'ouvrir ? À trancher avant 26.5.
2. **La page de confidentialité.** Le fournisseur décrit par sa catégorie (« prestataire technique de connexion aux applications »), sans son nom : à confirmer avec la personne qui relit vos pages légales, avant 26.4.
3. **Le plafond** d'appels d'une exploration, et **quand la carte se rafraîchit** : à l'usage, ou chaque nuit.
