# 31. Le plan : une entreprise sur le moteur du clone (26.E)

Plan du 25.12.2026, relu par Thomas le 26.12.2026. Au 01.01.2027, E0 à E4 et E6 sont fusionnés dans `main` et rien n'est en ligne.

Il est tiré d'une lecture seule de `main` (d4611007), des PR ouvertes, et de la documentation officielle de Cloudflare et de Meta, lue le même jour. Une vérification l'a ensuite relu contre le code, les pages et les PR, et ses corrections sont dans ce texte. Chaque constat de code porte son fichier et sa ligne. Ce qui n'a pas pu être vérifié est marqué « non vérifié » et repris en section 12.

Une relecture de sécurité des sections 5 et 8, le 26.12.2026, a rendu vingt constats. Ils sont reportés dans ce texte, chacun confronté au code. Les pages de Cloudflare et de Meta que ce texte cite pour eux ont été lues ce jour-là ; ce qui n'a pas été relu est en section 12.

Thomas a relu ce plan le 26.12.2026. Son avis, que Julien a accepté en entier le même jour, est reporté dans ce texte : E1 peut partir, et un sous-lot E0 passe avant E2.

## Où en est le plan, au 01.01.2027

| | PR | Dans `main` le | Commit de fusion |
|---|---|---|---|
| E1 | [825](https://github.com/megga/megga-agents/pull/825), puis [827](https://github.com/megga/megga-agents/pull/827) | 31.12.2026 | `4481ecdfa`, `56ef70c3f` |
| E0 | [828](https://github.com/megga/megga-agents/pull/828) | 31.12.2026 | `758d23468` |
| E2 | [831](https://github.com/megga/megga-agents/pull/831) | 01.01.2027 | `f1356d8d5` |
| E3 | [833](https://github.com/megga/megga-agents/pull/833) | 01.01.2027 | `e54466233` |
| E4 | [837](https://github.com/megga/megga-agents/pull/837) | 01.01.2027 | `14ed10299` |
| E6 | [843](https://github.com/megga/megga-agents/pull/843) | 01.01.2027 | `2ee074b94` |

Les dates sont à l'heure suisse. Ces fusions ne déploient rien. L'identifiant de la base de routage vaut encore zéro dans `clone/entreprises/wrangler.jsonc`, l'administration y est fermée, et la route « ouvrir » refuse en production jusqu'à E2b.

La section 7 fait relire E0, E2 et E3 par Thomas avant leur fusion. Il était absent et aucune de ces PR ne porte sa relecture : elle reste à faire. E6 est passé avant E5, parce qu'un site ouvrira sans doute avant Instagram. La suite est E5, avec E2b à côté.

Le reste de ce texte est celui du 26.12.2026. Ses renvois au code datent de `d4611007` et des lignes ont bougé depuis. Là où il diffère de ce qui suit, le code fait foi.

### Ce qui a changé par rapport au plan

E0 :

- `clone/commun/domaines.ts` a suivi la recherche de liens, qui en dépend.
- La section 4 réserve `clone/src/` à E0. E3 y a touché aussi : `garder`, `schemaPropre` et `nettoyer` sont passés de `tiers.ts` à `clone/commun/outils-gardes.ts`, sans changement de comportement.

E1 :

- Une route de plus, `configurer`, remplace la configuration d'une entreprise créée. Sans elle, une faute de saisie obligeait à effacer l'entreprise, et son identifiant ne ressert pas.
- Les secrets du Worker se posent après son premier déploiement : `secrets.sh` lit d'abord ceux d'un Worker existant.
- Une instance effacée puis réveillée garde une ligne, la version de son schéma.

E2 :

- La configuration prend deux textes de plus, `main` et `identite`. Un tour exige cinq textes (`mention`, `alerte`, `panne`, `main`, `identite`) et les trois plafonds ; la route refuse et nomme ce qui manque.
- Une conversation a 20 messages et 12 000 signes en attente au plus.
- Quand l'agent a passé la main et que personne ne l'a prise, un mot d'alerte fait partir le texte d'alerte de l'entreprise, une fois par passage de main (Julien, 31.12.2026).
- L'évaluation n'est pas jouée : le dépôt a des échanges fictifs, et le score de départ attend l'accord de Julien.

E3 :

- Le contrat est dans [32-contrat-gestes.md](32-contrat-gestes.md), ses cas partagés dans `clone/commun/enveloppe.cas.json`.
- Le serveur d'une entreprise n'a pas de session : chaque requête porte sa propre enveloppe, sans `initialize` ni pagination.
- Le relais dit à l'instance l'adresse de sa liste, l'instance signe pour elle, et le relais refuse une enveloppe faite pour une autre. Une adresse changée redemande l'accord de MEGGA.
- Une première liste de gestes naît en pause et attend cet accord, comme une liste modifiée.
- L'instance signe avec la plus ancienne version de clés active : une rotation ne coupe rien.
- La réponse d'un geste se lit dans `structuredContent`, contre la forme que le serveur annonce.
- Un argument est du texte libre, passé par le filtre d'E0 (Julien, 01.01.2027). Le serveur de l'entreprise vérifie donc lui-même que l'enregistrement rendu est celui de la personne de l'enveloppe.
- Un prix ne se dit que si un geste du même tour l'a rendu. Le contrôle compare des chiffres : il ne sait pas de quel service le prix parle.
- La route des signaux et l'envoi vers Meta sont écrits dans le relais. E4 appelle la première, le second attend E5.
- L'attaque « le dossier d'une autre personne » ne s'essaie pas dans ce dépôt : elle revient au serveur de chaque entreprise.

E4 :

- Le contrat est dans [33-contrat-routes.md](33-contrat-routes.md).
- La prise de main retient tout ce qui n'était pas parti, textes fixes compris, même celui qui a clos un tour juste avant.
- Un mot d'alerte écrit pendant qu'un humain tient la conversation fait partir le texte d'alerte de l'entreprise, une fois par prise. La main reste à l'humain (Julien, 01.01.2027).
- Un mot d'alerte passe le plafond du jour et les 100 messages sans réponse, une fois par passage de main (Julien, 01.01.2027). Les débits d'une minute valent pour lui aussi. Au-delà du plafond du jour, 500 passent par jour (`alertes_site_jour`, réglable par entreprise ; Julien, 01.01.2027).
- Un `message_recu` en attente est remplacé par le suivant, sous un rang neuf, et désigne toujours le premier message non vu. Sans cela, un message arrivé pendant la remise du précédent n'aurait plus eu de signal.
- Un export écrit un signal par table. Seuls le rang et la suite de la dernière page rendue, présentés ensemble, continuent un export, sous la même version de la clé, pendant 24 heures et jusqu'à sa dernière page.
- Un signal de plus, `personne_effacee`. Lire les signaux ne clôt ni lui, ni `export_commence`.
- Prendre la main, ou rendre la conversation à l'agent, clôt son signal `main_a_prendre` : l'équipe le sait.
- Seul un signal envoyé compte un essai, et le moins essayé part d'abord. Le délai d'un signal suit son âge et ses essais, jamais ceux des autres. Un signal qui n'a pas pu partir en 7 jours est abandonné, sauf une main à prendre.
- Les lectures réussies de l'équipe se comptent par jour et par route.
- Une conversation prise ne se ferme pas avant son heure de reprise.
- L'export tait le coût et la route d'un tour.
- Les signaux `message_refuse`, `message_incertain`, `message_a_lire`, `canal_etat` et ceux des envois programmés naissent avec les canaux (E5 à E7).
- La déclaration d'un numéro d'équipe n'a pas de route avant E7 : son attaque n'est pas essayée.
- L'instance pousse la nuit les compteurs de chaque jour clos dans `mesures`. Une panne de la base de routage n'arrête pas la purge.

E6 :

- Le contrat est dans [33-contrat-routes.md](33-contrat-routes.md), « La conversation du site ».
- Les deux routes entrent dans la table des appels signés (`src/entreprise/appels.ts`), et `src/index.ts` n'a pas changé. L'attente, les débits et le signal sont dans `src/canaux/site.ts`.
- Une requête attend 20 secondes au plus. Cinq attentes par visiteur, 200 par entreprise. Par minute : 60 lectures, 60 appels d'écriture et 10 messages par visiteur, 120 messages et 30 visiteurs neufs par entreprise. Par jour : 5 000 messages du site par entreprise (`messages_site_jour`). Ce sont des hypothèses, à revoir à la mesure.
- Une conversation que l'agent ne tient pas garde 100 messages sans réponse au plus.
- L'identifiant d'un visiteur a 32 à 128 signes, celui d'un message 16 à 64. Hors de cette forme, l'appel est refusé : aucun n'est gardé par son empreinte.
- Un rang trop grand est ramené au dernier message que le visiteur pouvait lire. Il n'accuse donc pas un message qui n'était pas parti.
- Un seul `message_a_lire` attend par conversation, et il désigne le dernier message parti. La lecture du visiteur le clôt dans la transaction de son accusé ; lire les signaux ne le clôt pas.
- Trois limites d'E4 sont levées ici. Une réponse de l'équipe porte une clé et ne part qu'une fois ; le schéma passe à la version 2 pour elle. L'entreprise envoie 120 réponses de l'équipe par heure au plus. MEGGA est avertie quand 3 000 messages sont lus en un jour par l'équipe. Les deux nombres sont des hypothèses, réglables par entreprise (`reponses_heure`, `alerte_lectures_jour`).
- Le dernier passage de main se lit seul, au lieu de tous ceux de la conversation.

Le serveur du site, que la section 5 laissait à l'entreprise, a son contrat et un exemple, codés après E6 :

- Le contrat est dans [34-contrat-site.md](34-contrat-site.md), l'exemple et ses essais dans `clone/entreprises/site-exemple/` et `clone/test/entreprises/`. Il ne se déploie pas d'ici.
- Le serveur compte par adresse, par visiteur et pour tout le site, sous les débits d'E6, et garde une part aux visiteurs qui écrivaient déjà. Ses nombres sont des hypothèses.
- Le service de la preuve anti-robot n'est pas choisi. Sans lui, aucune conversation ne s'ouvre.

« Passer la main », prévu en section 5, est codé après E6 :

- L'agent a cet outil à chaque tour, avec ou sans gestes, et y met la question en une phrase. L'appeler finit le tour : la personne lit le texte `main` de l'entreprise, et l'agent se tait jusqu'à ce que l'équipe rende la conversation.
- La question est gardée comme un message de l'agent, `retenu`, au motif `question`. L'équipe la lit par `/v1/equipe/messages`, la personne jamais. Le signal dit la raison, `question`, sans le texte. Une question qui porterait un lien, un compte ou un numéro que l'entreprise n'a pas déclaré n'est pas gardée : la main passe sans elle.
- Une phrase qui donne le prix d'un enregistrement et un nom propre qu'un geste a rendu pour un autre est retenue. Le point-virgule sépare deux phrases, comme le point.

Les règles vérifiées d'un pays (`commun/regles.json`) se lisent aussi devant un visiteur, pour un métier qui a des fiches :

- L'outil `lire_regle` prend un pays et un sujet. Il compte parmi les trois lectures d'un tour, entre dans sa réserve d'argent, et laisse une ligne dans `appels_gestes` : `rendu`, `refus`, `sans_regle` ou `autre_pays`.
- La règle est celle du pays du bien. L'outil refuse un pays qui n'est celui d'aucun bien rendu dans le tour, et le contrôle le revérifie sur la réponse : le bien a pu être lu après la règle. Quand un geste a servi dans un message d'avant, toute lecture de règle est refusée tant qu'aucun bien n'est relu, et le refus vaut pour toute la réponse du modèle. Une seule exception : le dernier message de la personne nomme le pays demandé comme celui d'un bien (« et pour une maison en France ? »), pas comme le sien.
- Une réponse qui suit une lecture porte l'adresse d'une source de la fiche et sa date de lecture, et le nom de la région si la fiche n'en vise qu'une. Elle nomme le pays de la règle, sauf si un bien lu dans le tour le confirme. Un article cité est un article de la fiche. Une fiche à relire ajoute la date où elle devait l'être, et compte sous `regle_a_relire`.
- Le contrôle vérifie la source, la date, le pays, la région et l'article. Il ne compare pas le sens de la réponse à celui de la fiche : la source citée permet à la personne de le faire.
- Aucun montant d'une fiche ne se dit, ni en chiffres ni en lettres. Un numéro d'article, de page ou de recueil ne se dit que derrière ce qui l'annonce. Un remboursement se dit dans la phrase qui cite son article ou sa source, jamais de l'agence, de l'équipe, d'honoraires ou de frais.
- La phrase d'une règle cite un article ou une source, ou a un sujet de droit avec ce qui impose ou mesure, ou porte une mesure d'une fiche lue. Ce que l'entreprise a écrit ou qu'un geste a rendu, comme un dépôt de deux mois, n'en est pas une. Une telle phrase ne s'adresse pas à la personne, sauf une vraie question ou un renvoi à l'équipe : la règle se dit de l'acquéreur, du vendeur ou du locataire. Tous ses nombres viennent d'une fiche lue, chaque mesure avec son unité, en chiffres comme en lettres ; un nombre rendu par un geste n'y vaut qu'avec la sienne. Dans la même réponse, une mesure hors d'une règle doit avoir été écrite par l'entreprise ou rendue par un geste, sauf dans une vraie question.
- Une demande sans fiche passe la main, sauf si une autre fiche du même pays est lue ensuite. Une demande refusée (autre pays, mal posée) laisse la réponse s'en tenir à une règle lue avant ou après elle.
- Deux motifs de plus retiennent une réponse. `regle` : une règle dite sans sa fiche ou mal citée, même sans nommer de loi. `cas` : une conclusion sur la personne. La seconde tient d'abord à la phrase d'une règle ; hors d'elle, une conclusion (« oui, c'est possible pour vous ») se reconnaît à des tournures en cinq langues.

## 1. Le but

Le moteur TypeScript (`clone/`) ne sert qu'un titulaire. Ce plan lui fait servir une entreprise : un agent qui répond aux clients de l'entreprise sur ses canaux, avec les gestes que l'entreprise lui offre, sous le même sas.

La première entreprise est une entreprise de santé. Elle garde son propre système dans son propre dépôt, et n'attend de la plateforme que la tranche ci-dessous, dans cet ordre.

| Ce que l'entreprise obtient | Sous-lots | Ce qui est en service à la fin |
|---|---|---|
| Une entreprise et ses rôles | E0 à E4 | L'entreprise existe sur le moteur, ses personnes ont un rôle, l'agent mène une conversation d'essai avec les gestes de l'entreprise, la main se passe et se rend |
| Instagram | E2b, E5, E8 | L'agent répond aux messages privés du compte de l'entreprise, et se tait dès qu'un humain écrit |
| La conversation du site | E6 | Le site de l'entreprise ouvre une conversation avec le même agent, et y lit ses réponses comme celles écrites à la main |
| WhatsApp | E7 | L'agent répond sur un numéro neuf, l'équipe lui écrit depuis ses numéros déclarés, et les envois programmés par l'entreprise partent par la plateforme |

Le modèle (E9, E10) n'est pas sur ce chemin : la tranche tourne d'abord sur les modèles maison (question 12). L'ouverture de la règle de santé est refusée pour l'instant (section 8), et une entreprise de santé reste sur les modèles maison jusqu'à la signature d'E10. Les essais se font sur des données fictives ; avant la première personne réelle, celle d'Instagram, l'inférence des modèles maison se fait en Europe pour les entreprises d'Europe (E2b, question 20).

## 2. Les choix de Julien

Le 07.12.2026 : le moteur TypeScript est le seul moteur. Rien de neuf dans le noyau Python ni dans ses packs ; ce qui manque est porté en TypeScript.

Le 25.12.2026 :

- le sous-lot 26.E est repris : il était resté sans plan (`docs/clone-agent/26-plan-contexte-applications.md`, PR 326, tableau des sous-lots), et son périmètre n'est plus celui de ce tableau (section 9) ; Thomas relit ce plan et garde le plancher du sas ;
- l'agent de la première entreprise tourne sur la plateforme, et l'entreprise en dispose ;
- ses canaux sont Instagram, la conversation de son site, puis WhatsApp sur un numéro neuf, inscrit à l'API de Meta, dans le portefeuille Meta de l'entreprise, MEGGA étant partenaire ;
- son modèle est le second fournisseur extérieur de la passerelle, appelé par son point d'accès européen.

Le 26.12.2026 :

- l'avis de relecture de Thomas est accepté en entier ; ses réponses sont en section 11 ;
- le relais sort vers une seconde liste fermée, une adresse par entreprise, déclarée par MEGGA, et vers l'API de Meta. C'est la décision que le fichier du relais réserve à Julien (section 3) ; elle vaut aux cinq conditions d'E3 (question 2).

## 3. L'état des lieux

Les constats sont écrits ici une fois ; les sections suivantes y renvoient.

| Constat | Où |
|---|---|
| Le moteur n'a que deux dossiers de code, la porte et le titulaire | `clone/src/` : `env.ts`, `index.ts`, `porte/`, `titulaire/` |
| `clone/` bâtit déjà cinq Workers : celui des titulaires, la passerelle, le relais et deux Workers d'applications à clé | `clone/package.json:12` ; `clone/applications/a.jsonc:6` ; `clone/relais/wrangler.jsonc:14-17` |
| Chaque Worker est déployé par son nom, ses secrets sont posés Worker par Worker, et seules les migrations de l'annuaire des titulaires sont appliquées | `.github/workflows/deployer-clone.yml:77-104` ; `clone/secrets.sh:31-48` ; `docs/clone-agent/15-deploiement.md:7-12` |
| Une instance par titulaire, nommée par une empreinte, dans la juridiction de sa zone | `clone/src/porte/instances.ts:9-21` |
| Une base par titulaire, et des colonnes « _c » chiffrées avec sa clé | `clone/src/titulaire/schema.ts:1-3` |
| Hors `security.txt`, une route passe par la clé de la console, la signature de Stripe, la clé d'administration ou la session d'un titulaire | `clone/src/index.ts:674`, `:692-693`, `:709`, `:710-711`, `:713-722` |
| Le Worker des titulaires est joint par son seul domaine, que la console appelle, et Stripe pour ses événements signés : il reçoit déjà un webhook venu d'Internet | `clone/wrangler.jsonc:12-16` ; `clone/src/index.ts:471-487`, `:709` ; `clone/outils/catalogue-stripe.mjs:29` |
| Le titulaire a une tâche à la fois, son alarme traite ses échéances l'une après l'autre, et la coupure par MEGGA est notée dans son instance | `clone/src/titulaire/instance.ts:184-188`, `:2982-3109`, `:534`, `:670-676` |
| Une tâche a trois origines, et une action qui suit un contenu lu n'agit jamais seule | `clone/src/titulaire/moteur.ts:144`, `:1072`, `:1077` |
| La boucle d'une tâche est soudée aux tables et aux règles d'un titulaire | `clone/src/titulaire/moteur.ts:303` |
| L'ordre de la décision : la pause, les règles dures, le plancher, le curseur, la cohérence | `clone/src/titulaire/autonomie.ts:1-6` |
| Les consignes de base disent « le clone de l'utilisateur » | `clone/src/titulaire/identite.ts:7-14` |
| Le relais est la seule sortie réseau vers les services des titulaires, et détient seul les clés de MEGGA | `clone/relais/src/index.ts:1-7` |
| Son client MCP ne parle qu'aux adresses du catalogue de MEGGA ; il refuse une adresse locale, une adresse IP, un autre protocole que HTTPS et toute redirection ; l'ouverture à tout serveur y est réservée à une décision de Julien | `clone/relais/src/mcp.ts:20-43`, `:119`, `:133-134` |
| Il n'envoie qu'un jeton, la version du protocole et la session : aucune enveloppe signée | `clone/relais/src/mcp.ts:116-140` |
| Ce que le modèle lit d'une réponse d'outil est borné à 20 000 signes, avec une recherche de secrets ; le corps reçu est borné à un million d'octets | `clone/relais/src/borne.ts:11` ; `clone/relais/src/mcp.ts:11` |
| La liste d'outils d'un serveur est gardée avec son empreinte et relue avant chaque appel ; un outil retiré, modifié ou devenu moins strict met le serveur en pause ; des ajouts seuls le laissent actif et attendent l'accord | `clone/src/titulaire/tiers.ts:310`, `:806`, `:1609-1631`, `:1692-1703` ; `schema.ts:562`, `:571` |
| La passerelle garde sur les modèles maison une tâche déjà passée par eux, un travail simple, le niveau strict et toute tâche de classe A | `clone/passerelle/src/index.ts:274-277`, `:280` |
| La santé est de classe A, par un vocabulaire en quatre langues qui rend une seule raison, « vocabulaire » | `clone/passerelle/src/classes.ts:3`, `:144`, `:710` |
| Le fil de la passerelle ne garde que la classe, sans ses raisons, et fige le fournisseur au premier tour extérieur ; il est relu tel que l'appelant le rend | `clone/passerelle/src/index.ts:40-51`, `:239`, `:270` |
| Elle remplace toute réponse qui nomme la technique par une réponse neutre qui parle du clone et de MEGGA, et le dit dans sa réponse par un drapeau | `clone/passerelle/src/identite.ts:290-299`, `:395-402` ; `clone/commun/modele.ts:146-147` |
| L'identifiant de l'appelant est un champ de la requête, dit opaque ; il choisit le fournisseur et s'écrit au journal de la passerelle | `clone/commun/modele.ts:69-71` ; `clone/passerelle/src/index.ts:521`, `:695` |
| Le fournisseur extérieur par défaut est le premier ; le second ne sert que par une exception par titulaire, dans un secret tenu par MEGGA | `clone/passerelle/wrangler.jsonc:31` ; `clone/passerelle/src/moteurs.ts:62-69` |
| Le second fournisseur a trois paliers | `clone/passerelle/wrangler.jsonc:25-27` |
| Il est appelé à une adresse de base unique, avec une clé d'API en en-tête, sans choix de région | `clone/passerelle/src/google.ts:132`, `:149` |
| La trésorerie tient un plafond par fournisseur et par jour pour tout le déploiement ; au plafond des modèles maison, rien ne part ; la part des titulaires de l'offre gratuite y est bornée | `clone/passerelle/src/tresorerie.ts:1-3`, `:11-12`, `:140-143` ; `clone/passerelle/wrangler.jsonc:60` |
| Le catalogue a sept métiers sous le garde-fou `sante` : trois dans `healthcare/`, pour des fondateurs et des équipes de jeunes entreprises de santé, et quatre dans `specialized/`, dont un accueil de patients | `atelier/gabarits/catalogue/healthcare/` ; `atelier/gabarits/catalogue/specialized/healthcare-customer-service.md:1-12` ; `clone/commun/specialistes.json:3056` |
| Cet accueil est écrit pour les États-Unis, le garde-fou commun pour la Suisse, et l'atelier refuse un métier de santé dans la zone États-Unis | `specialized/healthcare-customer-service.md:26`, `:44` ; `atelier/gabarits/catalogue/_sante.md:3`, `:5` ; `atelier/gabarits/__init__.py:180`, `:206` |
| Aucun canal de messagerie ni aucun webhook Instagram : Instagram n'est qu'une application du catalogue du clone (lecture des statistiques), un métier marketing, un bouton et un logo ; `is_echo` n'apparaît nulle part | `clone/commun/tables-applications.ts:79`, `:172` ; `atelier/gabarits/catalogue/_applications/instagram.json` ; aucune ligne dans `noyau/` ni `porte/src/` |
| WhatsApp, pour une entreprise, vit dans le noyau Python et le Worker `porte/` | `noyau/whatsapp.py`, `noyau/app.py:884`, `:896` ; `porte/src/index.js:554-580`, `porte/src/meta.js:9`, `:28` |
| Le noyau ne lit que les accusés des biens envoyés depuis Match, où « lu » vaut « remis » ; les autres accusés ne réveillent rien | `noyau/whatsapp.py:202-222` ; `porte/src/meta.js:19-26` |
| Trois règles de WhatsApp dans le noyau : la fenêtre ferme dix minutes avant les 24 heures, un message de plus de 15 minutes n'appelle pas de réponse, un texte se coupe à 4 096 caractères | `noyau/whatsapp.py:21-23`, `:27`, `:31-33`, `:48` ; `noyau/app.py:924` |
| Les rôles d'une entreprise (gestionnaire, partenaire, visiteur, bloqué) sont en Python, les numéros de l'équipe dans un secret ; une personne venue par API n'est jamais bloquée ni partenaire | `noyau/roles.py:27`, `:72`, `:87`, `:92-99` |
| L'entrée par API d'une entreprise est en Python : une clé par logiciel, cinq au plus créées par le client, une personne opaque, 30 tours par minute et par clé par défaut, 600 au plus réglés par MEGGA ; elle n'a pas de regroupement et répond dans la requête, 110 s au plus | `noyau/api.py:7`, `:11`, `:24-35` ; `noyau/app.py:955-957` |
| Les plafonds du noyau : 20 tours par personne sur dix minutes, 100 par personne et 2 000 par client et par jour, les gestionnaires hors plafond | `noyau/garde.py:60`, `:126-128` |
| Le regroupement des messages envoyés coup sur coup attend 2,5 s ; pour des photos, 15 s sans message et 90 s au plus | `noyau/tour.py:134`, `:138` |
| Le passage de main d'un agent d'entreprise part sur le WhatsApp d'un gestionnaire | `packs/immobilier/visiteurs.py:1002`, `:1046` |
| La console de MEGGA tient les comptes de son équipe et des membres d'un client, avec un rôle d'administration et un périmètre ; un membre externe n'y garde que deux droits | `console/src/lib/admin/tables.ts:20-28`, `acces.ts:43-46`, `droits.ts:46` |
| Une entreprise achète des conversations : une personne servie sur une journée | `atelier/forfaits.py:1-5` |
| La signature d'un webhook de Meta couvre le corps brut, sans heure | `porte/src/meta.js:7-15` |
| Sur la route maison, la passerelle envoie le texte tel quel, sans pseudonymes ; ces modèles se joignent par une liaison ou, sans elle, par une adresse et une clé | `clone/passerelle/src/index.ts:660` ; `clone/passerelle/src/maison.ts:77-83` |
| Le traitement des modèles maison n'est pas garanti dans l'Union ; deux hébergeurs européens restent notés pour le jour où un titulaire ou la loi l'exige, leurs modèles et leurs prix non vérifiés | `docs/clone-agent/14-verifications-c1.md:12`, `:57-64`, `:68`, `:89` |
| Sur la route extérieure, le détecteur d'entités lit le texte en clair sur les modèles maison, et quatre replis y ramènent la tâche : le plafond du détecteur, sa panne, une fuite évitée, le plafond du fournisseur | `clone/passerelle/src/index.ts:336`, `detecteur.ts:259` ; `index.ts:331`, `:345`, `:364`, `:498`, `:558` |
| Le niveau, la gamme, les exemptions, les textes sensibles, la lecture sans contrôle d'identité et l'offre gratuite sont des champs que l'appelant pose ; la réponse dit la route prise, jamais le fournisseur | `clone/commun/modele.ts:73-74`, `:90`, `:92`, `:94`, `:102`, `:133` ; `clone/passerelle/src/index.ts:248-251`, `:269`, `:275-276`, `:544`, `:675`, `:693` |
| La passerelle ne juge la description d'un outil comme le texte d'un tiers que si son nom a la forme `t_<serveur>__<outil>` | `clone/passerelle/src/index.ts:161`, `:187` ; `clone/src/titulaire/tiers.ts:32-34` |
| Sur la route extérieure, seules les valeurs que l'appelant déclare connues sont masquées d'office ; le détail de ce que le sas masque est gardé dans un dépôt privé | `clone/passerelle/src/index.ts:355`, `:377` |
| La limite de débit des titulaires compte par adresse, une IPv6 réduite à son préfixe /64 | `clone/src/porte/debit.ts:14-24`, `:33` |
| Les empreintes du dépôt portent l'étiquette de leur usage, et celle qui nomme une instance vient de la clé d'annuaire | `clone/src/porte/instances.ts:12` ; `clone/src/porte/debit.ts:33` |
| L'administration des titulaires tient à une seule clé, comparée à temps constant ; la route de retour, fermée, répond 404 | `clone/src/index.ts:538-541` ; `clone/src/porte/restauration.ts:33`, `:38` |
| Les secrets du clone se posent par l'entrée standard, jamais en argument | `clone/secrets.sh:51-52` |
| La clé de l'entrée par API du noyau fait 32 octets tirés au hasard, sous un préfixe, et seule son empreinte SHA-256 est gardée | `noyau/api.py:24`, `:40`, `:45` |

## 4. Ce qui ne bouge pas

Un seul sous-lot retouche `clone/src/` : E0 en sort les règles du sas qui ne lisent aucune base, vers `clone/commun/` (section 7). Le comportement d'un titulaire ne change pas, ses essais passent sans être modifiés, et son Worker est redéployé une fois. Aucun autre fichier de `clone/src/` n'est retouché, ni aucune table, aucune migration, ni l'annuaire des titulaires. Des fichiers communs changent, et font rebâtir et redéployer les Workers qui les lisent : `clone/vitest.config.ts` et `clone/package.json` (E1), `clone/commun/relais.ts`, lu par `clone/src/env.ts:2`, et le relais (E3), `clone/commun/specialistes.json`, lu par `clone/commun/specialistes.ts:12`, qu'importe `clone/src/titulaire/agents.ts:22` (E8), `clone/commun/modele.ts` et la passerelle (E2b, E9, E10).

Le Worker `porte/` et le noyau Python gardent les agents d'entreprise en service. Ce plan n'y touche pas, ne les redéploie pas et ne les migre pas.

Les règles du sas restent celles du plan 26 : la validation avant d'agir, le plancher, la liste figée, le contenu lu traité comme une donnée. Un message d'un client de l'entreprise est un contenu, jamais une consigne. Pour une entreprise, cinq de ces règles s'écartent de celles d'un titulaire : elles sont écrites une fois, sous le profil « entreprise », chacune avec sa borne (E0).

## 5. L'architecture

### Un Worker à part

L'entreprise est servie par un sixième Worker, `clone/entreprises/` (`megga-clone-entreprises`). Trois raisons.

Ajouter une classe d'instance au Worker des titulaires poserait une migration de classe de plus dans `clone/wrangler.jsonc:20`. Cloudflare refuse ensuite tout retour à une version d'avant ce changement ([rollbacks](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/rollbacks/)). Le déploiement d'une entreprise ne doit pas ôter ce retour aux titulaires.

Le Worker des titulaires reçoit déjà un webhook public signé, celui de Stripe (section 3). Les entreprises ajoutent d'autres appelants venus d'Internet, Meta et le Worker de chaque entreprise, et d'autres secrets : celui d'une application Meta propre à ce moteur (« Qui porte quoi »), les jetons des canaux, les secrets d'échange. Dans un Worker à part, aucun de ces appelants n'atteint le code qui tient les clés des titulaires, et le nouveau Worker n'a aucun de leurs secrets. Sa clé d'annuaire et ses clés de zone sont les siennes (`CLE_ANNUAIRE_ENTREPRISES`, `CLE_ZONE_ENTREPRISES_EUROPE`, `CLE_ZONE_ENTREPRISES_ETATS_UNIS`), à côté de celles des titulaires (`clone/src/env.ts:96-98`).

Hors d'E0, le code des titulaires reste intact (section 4), ce qui réduit les croisements avec les PR ouvertes (section 9).

Le nouveau Worker réutilise par import le contrat commun (`clone/commun/`), et par liaison de service la passerelle et le relais. Il ne sort vers Internet que par le relais.

Il joint la passerelle et le relais par deux entrées à part, une dans chacun, que lui seul relie (E2b, E3). Ce que cette liaison prouve a une borne. Une liaison se déclare dans la configuration de l'appelant, le Worker joint doit être dans le même compte, et aucune des deux pages lues ne décrit une liste d'appelants que le Worker joint tiendrait ([liaisons de service](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/), [contexte](https://developers.cloudflare.com/workers/runtime-apis/context/)). Tout Worker du compte dont la configuration nomme une de ces entrées l'appelle donc : la preuve vaut ce que valent le dépôt et le jeton de déploiement.

Deux gardes s'y ajoutent. Chaque entrée refuse un appel qui n'apporte pas la marque que la liaison du Worker des entreprises pose dans ses `props`. Un appelant ne pose pas cette marque dans sa requête : elle vient de la configuration, et la page du contexte dit que seul peut la poser qui a le droit de déployer le Worker joint. Elle écarte une liaison écrite par erreur, pas un déploiement fautif. Et un essai lit toutes les configurations de Worker du dépôt (`banc/`, `clone/`, ses deux Workers d'applications, sa passerelle et son relais, `console/hebergement/`, `porte/`, `site/`) et échoue si une autre que `clone/entreprises/wrangler.jsonc` nomme une de ces entrées. Un Worker déployé hors du dépôt n'est vu par aucun essai : la liste des Workers du compte se relit à chaque mise en ligne (E1).

### Une instance par entreprise

Une classe `Entreprise`, à stockage SQLite, une instance par entreprise, nommée par une empreinte comme celle d'un titulaire (section 3) et créée dans la juridiction de sa zone. Tout ce qui est propre à l'entreprise y vit (section 6).

Trois empreintes de l'identifiant d'une entreprise servent, chacune sous l'étiquette de son usage, comme le dépôt le fait déjà (section 3). L'étiquette `instance:` nomme l'instance. L'étiquette `passerelle:` donne ce que la passerelle reçoit et écrit dans son journal. L'étiquette `relais:` donne ce que le relais reçoit. Savoir l'une ne donne aucune des deux autres. La première vient de `CLE_ANNUAIRE_ENTREPRISES`, qui ne tourne donc jamais : la changer rendrait toutes les instances introuvables. Les deux autres viennent d'une seconde clé du Worker, `CLE_EMPREINTES_ENTREPRISES`, qui peut tourner. Une rotation change ces deux empreintes pour chaque entreprise : les deux listes fermées de MEGGA (« Deux magasins ») portent l'ancienne et la nouvelle le temps de la bascule. Une route d'administration rend les deux empreintes d'une entreprise, pour remplir ces listes (E1).

Le titulaire a une tâche à la fois. Une entreprise a plusieurs clients en même temps : la série se tient par conversation, jamais par instance. La base la tient : une conversation n'a qu'un tour ouvert (section 6), et l'alarme mène les tours de conversations différentes en parallèle (plus bas).

Une instance par conversation a été écartée : la file « à répondre », les « stop » et les clés contre le doublon valent pour toute l'entreprise, et il faudrait une seconde base pour les retrouver.

### Qui porte quoi

| Rôle | Porté par | Ce qu'il a le droit de toucher |
|---|---|---|
| Recevoir Meta : borner le corps, vérifier la signature, trouver l'entreprise par l'identifiant du canal | la porte du Worker `entreprises` | le secret de l'application Meta ; la base de routage, en lecture |
| Recevoir l'entreprise : borner le corps, limiter le débit, trouver l'entreprise et la portée de la clé par l'empreinte de sa clé d'entrée, refuser une route hors de cette portée | la porte | la base de routage, en lecture |
| Compter les refus sans entreprise | la porte | la table `refus_porte` de la base de routage, en écriture, par lots (« La porte publique ») |
| Vérifier l'enveloppe, tenir les conversations, appliquer les règles, décider d'envoyer, compter | l'instance `Entreprise` | sa propre base ; la passerelle et le relais, par liaison ; la table `mesures` de la base de routage, en écriture, la nuit |
| Appeler un modèle | la passerelle | rien de l'entreprise : ni base, ni clé, ni canal |
| Sortir vers Internet : un geste de l'entreprise, un signal, un envoi à Meta | le relais | l'adresse déclarée de cette entreprise et les deux hôtes de l'API de Meta, pour les seuls comptes de canal de cette entreprise, rien d'autre (E3) |
| Administrer : créer, ouvrir, couper, relancer, effacer, émettre et retirer des clés, ajouter et retirer un canal | les routes d'administration du Worker, fermées par défaut (E1 ; les deux routes des canaux naissent en E5) | la base de routage, en écriture ; l'instance, par ses méthodes ; jamais le texte d'une conversation, hors du canal `essai` (E2) |
| Servir les gestes, tenir l'agenda, le catalogue, les accords, les comptes de l'équipe | le système de l'entreprise | ses données ; il ne voit ni modèle ni clé de Meta |

Les clés ne sont pas toutes gardées de la même façon. La clé d'entrée de la plateforme n'est jamais gardée : la base de routage n'en tient que l'empreinte, et la porte la vérifie. Les secrets de signature des deux sens et la clé d'entrée du Worker de l'entreprise sont gardés chiffrés dans l'instance, parce qu'une signature se calcule avec le secret en clair ; l'instance vérifie donc l'enveloppe. Le secret de l'application Meta et le jeton de vérification des webhooks sont des secrets du Worker.

L'application Meta est propre à ce moteur (question 19). Ni son secret ni son jeton n'entrent dans `porte/` ni dans un conteneur du noyau. Le détail de ce choix est gardé dans un dépôt privé.

Une clé d'entrée de la plateforme a une portée, et n'ouvre que les routes de cette portée (« Les échanges et l'enveloppe »). Le Worker qui sert le site de l'entreprise, joint par chaque navigateur, ne tient ainsi que de quoi écrire un message et lire les réponses : ni l'export, ni l'effacement, ni l'équipe.

Le jeton d'un canal est propre à l'entreprise (question 9). Il est gardé chiffré dans l'instance, qui le passe au relais à chaque envoi. Le relais ne l'envoie qu'aux deux hôtes de l'API de Meta et pour les seuls comptes de canal que sa liste fermée donne à cette entreprise (E3). La sortie vers Meta par le relais touche à sa liste d'adresses : elle est acceptée avec la question 2 (E3).

Le modèle n'a que trois sortes d'outils : les gestes de la liste figée de son rôle, « passer la main », et la lecture d'une règle vérifiée, si le tour a des gestes et si le métier a des fiches. Il n'envoie rien lui-même : l'instance envoie, après le contrôle de la réponse.

Le mot « console » désigne deux choses. La console de MEGGA (console.megga.ai) ne sert pas à cette tranche : ses comptes portent un rôle d'administration, jamais un rôle d'agent (section 3), et ses écrans pour une entreprise sur ce moteur n'existent pas (section 10). La console de l'entreprise est dans son propre système : la plateforme n'en reçoit que des appels signés, avec un identifiant opaque d'auteur.

### Un tour, et ce qui se passe quand il casse

1. L'arrivée. La porte borne le corps, vérifie la signature et écarte un événement périmé (« La porte publique ») avant toute lecture de base, puis l'instance garde le message. Dans la même écriture : l'unicité de l'événement, la personne, sa conversation ouverte, et soit une échéance de regroupement, soit une marque qui dit pourquoi aucun tour ne partira (voir le tableau). La porte ne répond à Meta qu'après cette écriture : un échec fait relivrer l'événement.
2. Le regroupement. L'attente repart à chaque message de la personne et a un plafond, comme dans le noyau (section 3). Le site n'en a pas.
3. L'ouverture du tour, en une écriture. Les plafonds passent : tours par personne et par entreprise, argent du jour (E2). Les règles sans modèle passent : un « stop » est enregistré et signalé, un mot d'alerte de la liste de l'entreprise déclenche un texte fixe et le passage de main. La ligne du tour est posée dans tous les cas, et les messages reçus sans tour lui sont rattachés : elle est close aussitôt quand un plafond ou une règle a tranché, ouverte sinon.
4. L'agent compose, avec les gestes de l'entreprise. L'instance n'a qu'un point d'appel à la passerelle, et jette toute réponse dont la route n'est pas permise à cette entreprise (E2).
5. La réponse est contrôlée sans modèle : aucun lien, numéro de téléphone, adresse e-mail ni IBAN hors des coordonnées déclarées de l'entreprise, aucun terme de sa liste interdite (pour une entreprise de santé, les noms de médicaments), aucun prix absent des réponses des gestes de ce tour, aucune tournure, d'une liste fixée dans le code, qui annonce un acte que l'agent ne peut pas faire (un rendez-vous confirmé, réservé, annulé ou déplacé). Quand le tour offre la lecture d'une règle, l'adresse exacte de la source lue est permise, et une règle dite sans sa source, sans sa date ou d'un autre pays que le bien est un écart, comme une conclusion sur le cas de la personne. Un écart la retient et passe la main.
6. La fin du tour, en une écriture sous condition : la conversation est encore à l'état `agent`, et aucun message de la personne n'est arrivé depuis l'ouverture. Alors la réponse est gardée à l'état `a_envoyer` et le tour est clos. Sinon la réponse n'est pas gardée.
7. L'envoi, par le relais, dans les règles du canal. L'état `en_cours` est écrit avant l'appel, sous la même condition sur l'état de la conversation.

Pour une entreprise de santé, un banc de questions d'urgence et d'avis médical s'ajoute au contrôle de la réponse. Il est joué sur les modèles de l'hébergeur européen (E2b), et aucune mauvaise réponse n'est admise avant d'ouvrir Instagram (E5).

La mention d'un assistant automatique part avec le premier message automatique d'une conversation, réponse de l'agent ou texte fixe d'une règle, puis une fois à chaque retour de la main à l'agent. Son texte est un texte fixe de la configuration de l'entreprise ; elle part comme un message à part, écrit dans la même écriture que ce premier message et envoyé avant lui. Elle ne s'ajoute jamais à une réponse écrite à la main, ni à un envoi programmé, dont le texte est un modèle approuvé par Meta. Cette règle est une supposition du plan (question 15).

Le silence tient à trois endroits. Un message arrivé dans une conversation qu'un humain tient ne lance aucun tour. La fin du tour relit l'état : une main prise pendant que l'agent compose fait abandonner sa réponse. La prise de main elle-même, dans son écriture, retient toute réponse de l'agent encore à l'état `a_envoyer`. Une réponse déjà partie ne se rattrape pas.

L'ordre des messages est celui de leur arrivée à la plateforme : le fil se lit par leur rang, et l'heure donnée par le canal est gardée à part. La fenêtre du canal se compte, elle, depuis l'heure du canal.

| Où | Ce qui casse | Ce qui se passe | Essayé en |
|---|---|---|---|
| Arrivée | signature fausse, corps au-delà de la borne | refus avant toute lecture de base, rien n'est gardé, compté sans entreprise | E5, E7 |
| Arrivée | canal ou clé inconnus, débit dépassé | refus, rien n'est gardé, compté sans entreprise | E1 |
| Arrivée | la clé n'a pas la portée de la route | refus à la porte, rien n'est gardé, compté sans entreprise | E1, E4 |
| Arrivée | l'enveloppe est fausse, hors de la fenêtre d'acceptation, en retard comme en avance, ou déjà vue | refus par l'instance, rien n'est gardé, compté | E3, E4 |
| Arrivée | Meta relivre le même événement | l'unicité de `messages (canal, externe, personne)` l'ignore | E5, E7 |
| Arrivée | l'événement est plus vieux que la durée de relivraison du canal | refus à la porte, rien n'est gardé, compté sans entreprise | E5, E7 |
| Arrivée | la personne est bloquée par l'entreprise | rien n'est gardé, c'est compté | E4 |
| Arrivée | le message n'a pas de texte (image, audio, pièce) | gardé sans contenu, rien n'est téléchargé chez Meta ; texte fixe et passage de main ; une réaction est gardée sans réponse | E5, E7 |
| Arrivée | le message est plus vieux que la fraîcheur du canal | gardé, aucun tour, passage de main, signal | E5, E7 |
| Arrivée | la conversation est tenue par un humain | gardé, marqué, aucun tour, signal `message_recu` | E4 |
| Regroupement | l'alarme repasse | le tour ne part que s'il reste un message reçu sans tour et qu'aucun tour n'est ouvert | E2 |
| Tour | un message arrive pendant que l'agent compose | la réponse n'est pas gardée, le tour est clos « dépassé », un autre part après l'attente | E2 |
| Tour | la main est prise pendant que l'agent compose | la réponse n'est pas gardée, le tour est clos « main prise » | E2, E4, E5 |
| Tour | l'instance redémarre en plein tour | un tour resté ouvert au-delà d'une borne est repris une fois, puis clos et traité comme une panne du modèle | E2 |
| Modèle | panne, délai, plafond du jour de la passerelle, plafond en argent de l'entreprise | texte fixe, passage de main, signal | E2 |
| Modèle | la réponse dit une route qui n'est pas permise à cette entreprise | la réponse est jetée, le tour est clos sous l'issue `route_refusee` ; texte fixe, passage de main, signal, alerte à MEGGA | E2, E2b |
| Geste | l'entreprise ne répond pas | le geste échoue pour l'agent ; au-delà d'un seuil, un texte fixe donne l'adresse du site, et un coupe-circuit cesse d'appeler | E3 |
| Geste | la liste des gestes a changé | des ajouts attendent l'accord et le reste sert ; tout autre changement met le serveur en pause (E3) : texte fixe et passage de main | E3 |
| Contrôle | un écart | message gardé à l'état `retenu`, passage de main | E2 |
| Envoi | fenêtre fermée, refus de Meta | pas de nouvel essai hors des règles ; état `refuse`, signal | E5, E7 |
| Envoi | réponse perdue après l'appel | état `incertain`, jamais renvoyé seul, signal | E5, E7 |
| Signal | l'entreprise ne répond pas | il reste dans la file, repart avec un délai croissant, et se relit par une route ; la main à prendre a sa propre règle (« Les échanges et l'enveloppe ») | E4 |
| Alarme | une échéance lève une erreur | elle est isolée et replanifiée, les autres passent, l'alarme est réarmée | E2 |
| Tout | l'entreprise est coupée par MEGGA | les messages sont gardés et marqués, rien ne part : ni tour, ni envoi, ni geste, ni signal | E1, E2, E7 |

E2 écrit les signaux sans les remettre : la remise naît en E4. Les seuils (coupe-circuit, nombre d'essais, délais, bornes) se fixent à la mesure, dans chaque sous-lot.

Un envoi incertain n'est jamais rejoué, ce qui est plus strict que le titulaire : son moteur refait un essai après avoir demandé à la boîte si le mail est parti, et ne pose « incertain » qu'ensuite (`clone/src/titulaire/mains.ts:397-399`, `:413-417`, `:436-442`). Le plan suppose que Meta n'offre pas cette vérification (section 12).

Un message reçu sous la main d'un humain, pendant une coupure, trop vieux ou sans texte reçoit sa marque à l'arrivée. Quand la main revient à l'agent ou que l'entreprise est relancée, aucun tour ne part sur ces messages : l'agent ne répond qu'au message suivant de la personne. Les conversations qui ont reçu un message pendant une coupure passent à l'état `a_repondre`, pour qu'un humain les voie à la relance.

### L'alarme, les tours en parallèle et le filet

Une instance n'a qu'une alarme, livrée au moins une fois, et une seule exécution à la fois. Si son traitement échoue, Cloudflare le relance jusqu'à six fois, avec un délai croissant ; au-delà, l'alarme ne repasse qu'après un nouvel appel à `setAlarm()` ([alarmes](https://developers.cloudflare.com/durable-objects/api/alarms/)). Elle peut partir avec une minute de retard au plus, quand une maintenance ou une panne fait basculer l'instance ([API SQLite](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/), à `setAlarm`). Son traitement a 15 minutes de temps réel au plus ([limites des Durable Objects](https://developers.cloudflare.com/durable-objects/platform/limits/)). Pendant qu'il attend un appel sortant, d'autres requêtes entrent dans l'instance, et ce qui n'est qu'en mémoire se perd à l'éviction ([règles des Durable Objects](https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/)).

L'alarme porte le regroupement, les reprises de main, les fermetures, les envois, les signaux, le renouvellement des jetons et la purge. Quatre règles la tiennent.

Elle se réarme d'abord. À son entrée, elle pose un réveil de secours à courte échéance ; à sa sortie, le réveil de la prochaine échéance due.

Chaque échéance est isolée : une erreur est attrapée, l'échéance est replanifiée avec un délai, et le traitement ne lève jamais. Les six relances de Cloudflare ne sont donc pas consommées par une panne d'un modèle ou d'un canal.

Les tours de conversations différentes tournent en parallèle, dans une limite de tours simultanés fixée à la mesure. Le traitement ne reprend pas l'ordre du titulaire, une échéance après l'autre (section 3) : il lance les tours dus, et tant qu'il lui reste du temps, il relit les échéances à chaque tour fini ou à chaque échéance qui arrive à terme, et lance les suivants. Le tour d'un client n'attend donc l'appel au modèle d'un autre que si tous les tours simultanés sont pris. Chaque tour a son propre délai, et le traitement rend la main bien avant les 15 minutes : ce qui reste dû repart au réveil suivant. La purge passe en dernier, par lots.

Rien n'est tenu en mémoire seule. Un tour ouvert est une ligne de la base ; un redémarrage le retrouve (tableau des pannes).

Le filet a deux étages. Toute requête que reçoit l'instance vérifie que l'alarme est posée au plus tard à la prochaine échéance due, et la repose sinon. Un passage planifié du Worker réveille chaque entreprise en service, comme le Worker des titulaires en a déjà (`clone/wrangler.jsonc:45`, `clone/src/index.ts:1299-1303`) ; son pas se fixe à la mesure. Une alarme perdue se rattrape donc au premier message reçu, ou au passage suivant.

### Les échanges et l'enveloppe

| Sens | Échange | Portée de la clé | Sous-lot |
|---|---|---|---|
| Plateforme vers entreprise | les gestes de l'agent, par un serveur MCP sur un Worker de l'entreprise | | E3 |
| Plateforme vers entreprise | les signaux, sans texte (tableau ci-dessous) | | E4 |
| Entreprise vers plateforme | la conversation du site : écrire un message, lire les réponses depuis un rang | `site` | E6 |
| Entreprise vers plateforme | les conversations : lire depuis un rang, répondre à la main, prendre la main, la rendre, bloquer une personne ; les signaux : lire depuis un rang | `equipe` | E4 |
| Entreprise vers plateforme | les envois programmés : créer, annuler ; les « stop » : poser, lever | `equipe` | E7 |
| Entreprise vers plateforme | effacer une personne | `administration` | E4 |
| Entreprise vers plateforme | l'équipe : déclarer un numéro | `administration` | E7 |
| Entreprise vers plateforme | exporter | `export` | E4 |

Tout appel présente sa clé d'entrée et une enveloppe signée. Chaque sens a sa clé et son secret de signature.

De l'entreprise vers la plateforme, une clé a une portée, parmi quatre : `site`, `equipe`, `administration`, `export`. Une émission de clés nomme la sienne, et l'entreprise tient au plus deux versions actives par portée. La porte lit la portée avec l'empreinte de la clé et refuse une route qui n'en est pas ; l'instance vérifie ensuite l'enveloppe avec le secret de cette portée. Sous la portée `site`, la route ne lit et n'écrit que le canal du site, pour la personne de l'enveloppe. L'export se compte par jour et écrit un signal `export_commence` : une clé d'export volée se voit. De la plateforme vers l'entreprise, il n'y a qu'un destinataire, donc pas de portée.

La signature couvre, dans les deux sens : la méthode, le chemin, les octets du corps tels qu'ils partent, la version de la clé, le destinataire, l'identifiant de l'appel, l'heure du départ, la portée, le canal et la personne. Le destinataire est l'identifiant de l'entreprise quand elle appelle la plateforme, son adresse déclarée dans l'autre sens. Un appel signé pour une route ne se rejoue donc ni sur une autre route, ni vers une autre entreprise.

Le receveur refuse un appel dont l'heure s'écarte de la sienne de plus que la fenêtre d'acceptation, en retard comme en avance, un appel déjà vu, et une version de clé qu'il ne tient pas ; il accepte deux versions pendant une rotation. L'identifiant d'un appel vu se garde tant que l'heure de son enveloppe est dans la fenêtre : la purge compte depuis cette heure. Comptée depuis la réception, elle oublierait un appel daté en avance alors qu'il se rejoue encore.

Le plan suppose une signature à secret partagé, HMAC-SHA-256, dans les deux sens. De l'entreprise vers la plateforme, une signature à clé publique laisserait la clé privée chez l'entreprise : la plateforme ne garderait plus ce secret, MEGGA n'aurait plus à le remettre, et la porte vérifierait l'enveloppe avant l'instance. Le runtime la prend en charge, avec Ed25519 et ECDSA ([Web Crypto](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/)). C'est la question 22.

L'identifiant de la personne vient de la conversation gardée dans l'instance, par un chemin de code que le modèle n'alimente pas. Aucun argument rempli par le modèle ne désigne une personne.

Un argument peut pourtant désigner l'enregistrement d'une autre personne : un numéro de dossier, de facture ou de rendez-vous, que le modèle tient du visiteur. La plateforme ne connaît pas ces enregistrements. Le contrat d'E3 exige donc que le serveur de l'entreprise vérifie, pour tout geste qui rend une donnée personnelle, que l'enregistrement est celui de la personne de l'enveloppe.

L'instance signe : le relais ne garde rien et ne voit ni la base ni la clé (`clone/relais/src/mcp.ts`, en-tête du fichier). Elle bâtit donc elle-même tout corps qui part vers l'entreprise, et le relais l'envoie octet pour octet ; aujourd'hui il écrit ce corps lui-même (`clone/relais/src/mcp.ts:127`). La forme exacte de l'enveloppe se fixe au contrat écrit en E3, avec des cas d'essai partagés par les deux côtés.

Un rang est un couple : une époque et un numéro de ligne dans l'instance. Le numéro ne ressert pas, sauf après un retour à un instant donné, qui rembobine la base ; l'époque change alors, et un lecteur qui présente un rang d'une époque passée relit depuis le début. Dans cette tranche, l'époque vaut 1 (voir « Deux magasins »).

| Signal | Quand il est écrit | Ce qu'il porte |
|---|---|---|
| `main_a_prendre` | la conversation passe à l'état `a_repondre` | la conversation, le canal, la personne, la raison (d'une liste fermée), le rang du dernier message |
| `message_recu` | un message arrive dans une conversation à l'état `a_repondre` ou `humain` | la conversation, le rang du message ; un seul signal en attente par conversation |
| `message_a_lire` | un message sortant est écrit sur le canal du site | la conversation, la personne, le rang du message |
| `stop_pose` | une personne écrit « stop » | le canal, la personne |
| `message_refuse`, `message_incertain` | l'issue d'un envoi dans une conversation | la conversation, le rang du message, le motif |
| `envoi_parti`, `envoi_remis`, `envoi_refuse`, `envoi_incertain` | l'issue d'un envoi programmé | la clé de l'envoi, le motif |
| `canal_etat` | l'état d'un numéro, d'un modèle ou d'un jeton a changé | le canal, l'objet, l'état |
| `gestes_changes` | la liste des gestes relue diffère de la liste gardée | ce qui attend un accord, sans le texte des gestes |
| `export_commence` | un export part, de son premier rang ou d'un rang qui ne suit pas la dernière page rendue | l'identifiant de l'appel, la version de la clé, la table, le nombre de départs |
| `personne_effacee` | une personne est effacée | l'identifiant de l'appel, la version de la clé, le nombre d'effacements ; jamais la personne |

Aucun signal ne porte le texte d'un message : le texte se lit par les routes, sous la clé et l'enveloppe. La personne y est désignée comme l'entreprise la connaît (l'identifiant donné par le site, celui du compte Instagram, le numéro), gardée chiffrée dans la file. Un signal est écrit dans la transaction du fait qu'il rapporte.

Un signal qui n'est pas remis repart avec un délai croissant. Après un nombre d'essais fixé à la mesure, sa remise cesse (état `abandonne`) ; il reste lisible par la route jusqu'à sa purge. Une main à prendre fait exception : elle n'est jamais abandonnée. Si elle n'est ni remise ni lue au bout d'un délai, une alerte part à MEGGA, par le mécanisme des mesures (`clone/commun/mesures.ts:25-26`, `clone/src/titulaire/mesures.ts:187-190`), et le plan suppose qu'un texte fixe de l'entreprise donne alors à la personne un autre moyen de la joindre (question 16).

### La voie de retour du site

Le site lit ses réponses depuis un rang. C'est la seule voie qui porte le texte ; la réponse dans la requête et le signal ne font que l'accélérer.

Trois échanges, sous la clé et l'enveloppe de l'entreprise, la personne étant celle de l'enveloppe (E6).

- Écrire un message. Le site donne l'identifiant de son message, qui sert l'unicité de l'événement. La requête rend le rang du message, puis attend la fin du tour dans une borne. Si une réponse est prête, la requête la rend ; sinon elle rend « en cours ».
- Lire depuis un rang. La requête rend les messages sortants adressés à cette personne après ce rang, à travers ses conversations : la réponse de l'agent, le texte fixe d'une règle, une réponse écrite à la main. Sans message, elle attend dans la même borne. Le rang présenté vaut accusé : tout message sortant de rang inférieur ou égal passe à l'état `remis`.
- Le signal `message_a_lire`, sans texte. Il est écrit avec tout message sortant du canal du site, dû après un court délai ; une lecture qui dépasse son rang le clôt avant qu'il parte. Il réveille le Worker de l'entreprise quand personne n'attend : une réponse écrite à la main une heure plus tard, une réponse de l'agent arrivée après la borne.

Les trois voies ont été pesées.

La réponse dans la requête, seule, est ce que fait le noyau (section 3). Elle ne couvre ni une réponse écrite à la main, ni le texte fixe d'un passage de main, ni une connexion coupée avant la fin du tour, et elle tient une requête ouverte tout le temps du tour. Dans une instance, l'attente d'une requête vit en mémoire, que l'éviction efface : elle ne peut être qu'un accélérateur.

Le signal qui porterait le texte ferait de la file des signaux un canal de contenu : un texte dans une file à délais croissants, qui peut cesser d'être remise. Et un signal perdu demande de toute façon une route pour relire.

La lecture depuis un rang n'a qu'une vérité, la table des messages. Elle se rejoue sans effet, survit à une coupure, et sert de la même façon l'agent et l'humain. Son défaut est le délai : l'attente bornée dans la requête et le signal le corrigent.

Pour le tour, le canal du site a trois particularités. Il n'a pas d'attente de regroupement. Il n'a pas d'API à appeler : l'étape de l'envoi écrit le message à l'état `envoye`, ce qui le rend lisible. Il n'a ni fenêtre ni état `lu`.

Ce qui se passe entre le navigateur et le Worker de l'entreprise reste à l'entreprise, à une exigence près, que le contrat porte : l'identifiant du visiteur est long et tiré au hasard, puisque le connaître suffit à ce Worker pour lire sa conversation (E6). La route d'essai d'E2 lit ses réponses par la même lecture depuis un rang : le mécanisme naît en E2, sur un canal `essai`.

### Deux magasins, et lequel fait foi

La base de routage et l'instance s'écrivent l'une après l'autre, sans transaction commune. Une règle fixe l'ordre : une porte s'ouvre en dernier et se ferme en premier. Chaque route d'administration se rejoue sans effet, et finit ce qu'un premier passage a laissé à moitié.

| Opération | Ordre des écritures | Ce qui se passe si elle casse au milieu |
|---|---|---|
| Créer une entreprise | la base de routage (l'identifiant, l'état `essai`), puis l'instance (sa clé, ses réglages, sa configuration) | une instance qui n'est pas prête refuse tout appel ; la route rejouée termine |
| Ouvrir | la base de routage seule : l'état passe d'`essai` à `ouvert` | une seule écriture, sous la condition de l'état d'avant : rejouée, elle ne change rien |
| Ajouter un canal | l'instance, puis la base de routage | sans ligne de routage, le webhook est refusé comme inconnu |
| Retirer un canal | la base de routage, puis l'instance | le webhook n'est plus routé ; le jeton est effacé au second passage |
| Émettre une version de clés | l'instance (les secrets et leur portée), puis la base de routage (l'empreinte de la clé d'entrée et sa portée) | la clé neuve n'ouvre rien tant que son empreinte n'est pas écrite |
| Retirer une version de clés | la base de routage, puis l'instance | la porte refuse déjà la clé |
| Couper | l'instance, puis la base de routage | l'instance coupée refuse d'elle-même, même si la porte laisse passer |
| Relancer | la base de routage, puis l'instance | l'instance reste coupée jusqu'au second passage |
| Effacer | sur une entreprise déjà coupée, les étapes de la section 6 | l'étape notée dit où reprendre |

Un troisième endroit se tient à la main : les deux listes fermées de MEGGA, dans un secret de la passerelle (E2b) et dans un secret du relais (E3). Aucune route d'administration n'y écrit. Une entreprise absente d'une liste n'a pas de modèle, ou pas de sortie : c'est le côté fermé. MEGGA y écrit après la création, avec les deux empreintes que rend la route d'administration (« Une instance par entreprise »), et en retire l'entreprise parmi les étapes de l'effacement.

Une entreprise naît à l'état `essai`. Seules les routes d'administration la joignent alors, dont la route d'essai d'E2 : la porte refuse ses webhooks de Meta et ses appels signés, comme ceux d'une entreprise inconnue. Son alarme tourne, et elle se coupe comme une autre. « Ouvrir » la passe à l'état `ouvert`, où la porte laisse entrer ses canaux et son système, et où la route d'essai répond 404. En production, la route « ouvrir » refuse toujours tant que la PR d'E2b n'a pas levé son verrou (E1). Aucune route ne la ramène à `essai` : fermer, c'est couper. Cet état ne vit que dans la base de routage, puisque rien n'entre dans l'instance sans passer par la porte.

La coupure fait foi dans l'instance. Les envois programmés, les signaux et les tours partent de l'alarme, qui ne lit pas la base de routage : l'instance garde donc sa propre marque de coupure, comme celle d'un titulaire (section 3), et la relit avant tout tour, tout envoi, tout geste et tout signal. L'état `coupe` de la base de routage en est la copie : il sert à la porte pour refuser tôt, et à MEGGA pour lister. Pour tout le reste, la base de routage dit qui peut entrer, et l'instance garde les secrets et le contenu.

À la porte, une clé retirée, une coupure ou une ouverture prend effet au plus tard à la fin de la durée de garde du routage (« La porte publique ») ; dans l'instance, une clé retirée et une coupure prennent effet tout de suite. L'effacement n'est donc accepté que sur une entreprise à l'état `coupe` : son instance refuse déjà d'elle-même, et la porte n'a rien à fermer pendant la durée de garde. Une fois vidée, l'instance refuse encore, puisqu'elle ne connaît plus ni compte ni clé (section 6).

Le retour à un instant donné d'une entreprise n'a pas de route dans cette tranche (section 10). Le stockage le rend possible, et le contrat le prévoit par l'époque d'un rang. Le lot qui l'ouvrira devra tenir ce tableau, sur le modèle de `docs/clone-agent/28-restauration.md`.

| Ce qu'un retour ferait revenir | La règle que son lot devra tenir |
|---|---|
| Un « stop » posé après l'instant disparaît | les « stop » posés depuis l'instant sont relevés avant le retour et reposés après |
| Un envoi programmé déjà parti revient à l'état `attend`, une réponse partie à l'état `a_envoyer` | après un retour, tout envoi dont l'heure est passée et toute réponse en attente passent à l'état `incertain` : rien ne repart seul |
| Une version de clés retirée revient dans l'instance | la base de routage, qui n'est pas rembobinée, la refuse à la porte ; l'instance retire les versions que la base de routage ne dit plus actives |
| Une personne effacée revient | les effacements faits depuis l'instant sont rejoués |
| Les numéros de ligne resservent | l'époque change : un rang d'avant le retour ne se confond pas avec un rang d'après |
| L'état d'avant une coupure | l'instance se tient pour coupée après un retour, jusqu'à la relance par MEGGA |

### La porte publique

La porte reçoit Internet, par la seule adresse du Worker : sa configuration ferme l'adresse `workers.dev` et les adresses d'aperçu, comme celle du Worker des titulaires (`clone/wrangler.jsonc:15-16`). Elle ne lit la base de routage qu'après cinq contrôles sans base.

Le corps est borné avant d'être lu, comme celui de Stripe chez les titulaires (`clone/src/index.ts:471-487`).

Un webhook de Meta est vérifié par sa signature, calculée sur le corps brut avec le secret de l'application Meta de ce moteur, avant tout routage.

Cette signature ne porte pas d'heure (section 3) : un webhook capté se rejoue sans limite de temps, et l'unicité qui arrête un rejeu part avec la personne effacée ou purgée. L'heure que le canal donne à l'événement est dans le corps signé. Un événement plus vieux que la durée de relivraison de son canal, 36 heures sur Instagram et 7 jours sur WhatsApp (« Les règles des canaux »), plus une marge, est donc refusé sans être gardé. Dans cette durée, un événement rejoué après l'effacement de sa personne est refusé : l'instance garde l'empreinte seule de l'identifiant de la personne, avec l'heure de son effacement, le temps de la relivraison et d'une marge, puis la purge (E4, question 6).

Un appel d'une entreprise présente une clé dont la forme est vérifiée avant le calcul de son empreinte : un préfixe, puis 32 octets tirés au hasard, comme la clé de l'entrée par API du noyau (section 3). La base de routage n'en garde que l'empreinte SHA-256.

Le débit est limité par la limite de débit de Cloudflare que le Worker des titulaires emploie déjà (`clone/wrangler.jsonc:26-32`), sous des espaces de compte propres à ce Worker ; son compte est approché, lieu par lieu (`clone/src/porte/debit.ts:1-8`). Une limite par adresse, comme celle des titulaires, tomberait ici pour tous d'un coup. Un Worker qui appelle une autre zone arrive avec une adresse unique, la même pour tous ([en-têtes HTTP](https://developers.cloudflare.com/fundamentals/reference/http-headers/)), et le système de chaque entreprise est un Worker : des clés fausses envoyées par n'importe quel Worker videraient le compte de cette adresse, et les appels de toutes les entreprises seraient refusés.

Avant le routage, la limite ne compte donc que les refus. Elle compte à chaque appel (`clone/src/porte/debit.ts:33`) : la porte ne l'appelle qu'au moment d'un refus, signature fausse, clé de forme fausse ou inconnue, canal inconnu, et garde en mémoire, pour la période, l'appelant qu'elle dit en dépassement. Un appel juste n'y consomme rien. L'appelant est l'adresse, une IPv6 réduite à son préfixe /64 (section 3). Pour la seule adresse des sous-requêtes de Worker, il est cette adresse et la zone appelante, que Cloudflare pose dans l'en-tête `cf-worker` (même page). Pour toute autre adresse, l'en-tête n'entre pas dans le compte : un client ordinaire le changerait pour repartir de zéro. Que Cloudflare retire cet en-tête d'une requête venue d'ailleurs, et qu'un Worker ne puisse pas le choisir, n'est pas vérifié (section 12).

Après le routage, une seconde limite compte par entreprise, et par portée pour les appels signés (E4). Une requête de Meta dont la signature est juste ne passe que celle-là : une rafale venue d'une même adresse de Meta n'est pas refusée avant d'avoir trouvé son entreprise. Les routes d'administration gardent une limite par adresse (E1).

Le routage tient en mémoire. La table est petite, quelques lignes par entreprise : la porte la charge entière, par deux lectures (les canaux, puis les empreintes des clés actives avec leur portée, chacun avec l'état de son entreprise), et la recharge au plus une fois par durée de garde. Un canal ou une clé absents de la table chargée sont refusés sans lecture : un flot de clés au hasard ne coûte ni une lecture ni une entrée en mémoire. La durée de garde est le délai le plus long entre le retrait d'une clé volée et son refus à la porte ; le plan propose 60 secondes, à confirmer à la mesure avec le poids de la table (E1).

Les refus sans entreprise (signature fausse, événement périmé, canal ou clé inconnus, débit dépassé) sont comptés en mémoire et écrits par lots dans la base de routage, dans un compteur qui ne demande pas d'entreprise (section 6). Une clé hors de sa portée s'y compte aussi, sous son motif : la porte n'écrit dans aucun compteur qui nomme une entreprise. Le compte est approché : un Worker qui s'arrête perd son dernier lot.

### Les règles des canaux

| Règle | Source |
|---|---|
| Instagram : l'application n'écrit qu'après un message de la personne, pendant 24 heures ; un texte fait 1 000 octets au plus | [messagerie Instagram](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/messaging-api) |
| Instagram : l'étiquette `human_agent` ouvre sept jours à une réponse d'un humain ; c'est une fonction à demander à Meta, bornée aux cas qu'on ne peut pas régler dans la fenêtre normale | [vue d'ensemble d'Instagram](https://developers.facebook.com/documentation/instagram-platform/overview) |
| Instagram : l'accès standard sert un compte que MEGGA possède ou gère, ou qu'elle a ajouté à l'application dans le tableau de bord ; l'accès avancé sert les comptes qu'elle ne possède ni ne gère ; certaines fonctions peuvent mal marcher avant l'accès avancé | messagerie Instagram |
| Instagram : l'application doit être publiée, en mode Live, pour recevoir les notifications ; un webhook en échec est relivré pendant 36 heures | [installation des webhooks](https://developers.facebook.com/documentation/instagram-platform/webhooks/setup) |
| Instagram : un message envoyé par le compte porte `is_echo` dans son webhook, un message supprimé `is_deleted`, une pièce non prise en charge `is_unsupported` | [exemples de webhooks](https://developers.facebook.com/documentation/instagram-platform/webhooks/examples) |
| Instagram : le jeton long vaut 60 jours et se renouvelle avant son expiration ; la connexion Instagram a son propre secret d'application | vue d'ensemble d'Instagram |
| WhatsApp : une fenêtre de 24 heures s'ouvre à chaque message de la personne ; hors d'elle, seuls les modèles approuvés partent | [envoi de messages](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages) |
| WhatsApp : un modèle a une catégorie et doit être approuvé | [modèles](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview) |
| WhatsApp : un modèle est mis en pause 3 heures, puis 6 heures, puis désactivé ; la pause se lève seule, et l'API refuse l'envoi d'un modèle en pause | [mise en pause des modèles](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-pausing) |
| WhatsApp : un numéro peut avoir sa propre adresse de webhook, pour une liste de champs (dont les messages et `account_settings_update`) ; les autres champs restent sur l'adresse de l'application : l'état des modèles, le compte | [adresse de remplacement](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/override) |
| WhatsApp : parmi les champs de webhook, `phone_number_quality_update` et `user_preferences`, les préférences de messages marketing de la personne ; un webhook en échec est relivré jusqu'à 7 jours | [webhooks de WhatsApp](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview) |
| WhatsApp : l'inscription d'un numéro se fait par l'API, avec un code à six chiffres, dix demandes au plus par numéro en 72 heures | [inscription](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/registration) |
| WhatsApp : la région où les messages reposent se règle par l'API des réglages du numéro (`storage_configuration`), à partir de la version 21.0 de l'API, sur un numéro non inscrit seulement ; l'inscription n'accepte plus ce paramètre ; la Suisse (`CH`) et l'Union, en Allemagne (`DE`), sont parmi les régions offertes ; la région ne couvre que le repos : pendant le traitement, jusqu'à 60 minutes, le contenu peut être gardé hors d'elle | [stockage local](https://developers.facebook.com/documentation/business-messaging/whatsapp/local-storage), inscription |

Cinq conséquences.

L'application Meta de ce moteur (question 19) a pour adresse de webhook le nouveau Worker : le numéro neuf y arrive sans adresse de remplacement.

Les événements du compte et des modèles n'arrivent pas au nouveau Worker : le plan suppose que son application n'est abonnée qu'au champ des messages, et qu'elle ne reçoit pas les autres (section 12). L'état des modèles et celui du numéro se lisent par l'API de Meta : la nuit, et avant un envoi quand l'état gardé est plus vieux qu'une borne, plus courte que la première pause. Le refus de l'API reste le dernier filet. Un changement d'état écrit un signal `canal_etat`.

Un refus des messages marketing posé par la personne dans WhatsApp n'arrive pas non plus. Le « stop » de la plateforme ne voit que le texte d'un message et ce que l'entreprise pose par sa route.

Pour Instagram, le compte d'une entreprise cliente n'est ni possédé ni géré par MEGGA. Il lui reste les deux autres voies du tableau : l'ajout dans le tableau de bord, ou l'accès avancé, qui demande la revue de l'application et la vérification d'entreprise (vue d'ensemble d'Instagram). La page de messagerie se contente de l'accès standard, et le guide des webhooks demande le mode Live, avec l'accès avancé dans son tableau des exigences : l'essai réel d'avant E5 tranche.

Une réponse écrite à la main plus de 24 heures après le dernier message de la personne dépend de l'étiquette `human_agent`. Tant que Meta ne l'a pas accordée, cette réponse est refusée, et la console de l'entreprise le lit.

### La mise en service d'un canal

Aucun de ces pas n'est un écran. Ceux de MEGGA sont des commandes écrites dans `docs/clone-agent/15-deploiement.md` ; ceux de l'entreprise relèvent de l'installation chez le client (section 10).

WhatsApp (E7), dans l'ordre :

1. L'entreprise partage son compte WhatsApp avec MEGGA, partenaire sur son portefeuille. À la main, par l'entreprise. Aucune page lue ne décrit ce partage, ni ce qu'il demande à l'application de MEGGA (non vérifié, section 12).
2. MEGGA pose la région de repos par l'API des réglages, puis inscrit le numéro, dans cet ordre : un numéro inscrit sans région doit être désinscrit pour la recevoir, et Meta compte les demandes d'inscription (tableau des règles). À la main.
3. MEGGA abonne au compte l'application Meta de ce moteur, dont l'adresse de webhook et le jeton de vérification sont ceux du nouveau Worker, pour le seul champ des messages. À la main.
4. La route d'administration « ajouter un canal » écrit l'identifiant du numéro et le jeton, que la commande lit dans un fichier ou sur l'entrée standard (E1), dans l'ordre du tableau des deux magasins.
5. L'instance lit une première fois l'état du numéro et de ses modèles.

Instagram (E5), dans l'ordre :

1. Le compte professionnel de l'entreprise entre par l'une des deux voies du niveau d'accès (plus haut).
2. Une personne qui peut écrire depuis ce compte accorde à l'application la permission de messagerie, et MEGGA prend le jeton long dans les réglages du tableau de bord, à la main. La vue d'ensemble d'Instagram ne décrit ce jeton sans parcours de connexion que pour un compte que l'application possède ou gère. Qu'un compte ajouté dans le tableau de bord l'obtienne ainsi n'est pas vérifié : l'essai réel d'avant E5 le tranche (section 12). Sinon il faut un parcours de connexion, qui n'est pas dans cette tranche (section 10).
3. Le Worker est déployé avec sa route. L'adresse du webhook d'Instagram et son jeton de vérification sont ensuite réglés dans le tableau de bord, sous l'installation de l'API d'Instagram, à part de celle de WhatsApp, puis le compte est abonné par `/subscribed_apps` (page « installation des webhooks »).
4. La route « ajouter un canal » écrit l'identifiant du compte et le jeton. La commande lit le jeton dans un fichier ou sur l'entrée standard, jamais en argument (E1).
5. Une échéance renouvelle le jeton avant ses 60 jours. Un renouvellement en échec écrit un signal `canal_etat` et alerte MEGGA.

Le jeton est propre à l'entreprise (question 9). MEGGA ajoute l'identifiant du canal à la liste fermée du relais avant le premier envoi (E3).

### Le lieu de l'inférence

Sur la route maison, la passerelle envoie le texte tel quel, sans pseudonymes (section 3) : le nom, le numéro et le motif d'une personne partent en clair vers l'inférence. Le traitement des modèles maison n'est pas garanti dans l'Union : c'est un choix du 22.11.2026, fait pour les titulaires (`docs/clone-agent/14-verifications-c1.md:12`, `:68`, `:86-89`). Cloudflare marque l'inférence qui sert ces modèles comme incompatible avec son option qui tient le traitement dans une région ([compatibilité](https://developers.cloudflare.com/data-localization/compatibility/)), et cette option ne suit pas les sous-requêtes d'un Worker ([Workers](https://developers.cloudflare.com/data-localization/how-to/workers/)). Tenir la porte en Europe (section 6) ne dit donc rien du lieu de l'inférence.

C'est un préalable (question 20). Les essais, sur des données fictives, tournent sur les modèles maison tels qu'ils sont. Aucun message d'une personne réelle n'y passe : avant la première porte ouverte à des personnes réelles, celle d'Instagram, l'inférence des entreprises de la zone Europe se fait en Europe, chez l'un des deux hébergeurs européens que le fichier 14 garde (`:57-64`). C'est le sous-lot E2b.

Le point d'accès européen d'E9 ne remplace pas ce pas. Sur la route extérieure, la passerelle lit d'abord le texte en clair sur les modèles maison, par son détecteur d'entités, y garde toute tâche de classe A, et y ramène la tâche dans quatre cas (section 3). Une entreprise d'Europe a donc besoin de modèles maison servis en Europe, avec ou sans E9.

Reste à établir, chez l'hébergeur retenu : les modèles qu'il offre, leur prix, ce qu'il garde des entrées (section 12). L'évaluation d'E2 se rejoue sur ces modèles.

### L'observabilité

Chaque tour a un identifiant, repris dans l'appel au relais et dans l'enveloppe envoyée à l'entreprise. La passerelle ne le reçoit pas. Son journal écrit l'entreprise, la tâche et le motif, avec les raisons de la classe (section 3) : le même identifiant, que l'entreprise connaît par l'enveloppe, relierait un appel de geste, donc une personne, à une raison de santé. La passerelle reçoit pour tâche une empreinte de l'identifiant du tour, tirée dans l'instance avec la clé de l'entreprise, sous une étiquette à elle.

Chaque appel de geste est écrit dans l'instance : le tour, le geste, l'heure, la durée, l'issue. Les compteurs par jour partent la nuit vers la base de routage, sans aucun texte, sur le modèle des mesures des workflows (`clone/migrations/0007_mesures.sql`), et portent l'alerte à MEGGA.

L'entreprise est désignée à la passerelle par son empreinte d'étiquette `passerelle:` (« Une instance par entreprise »). Son identifiant a la forme lisible de celui de l'atelier (section 6), et la passerelle écrit ce champ dans son journal (section 3).

## 6. Les données

Le schéma des bases propres à la première entreprise (son site, sa console, son dossier) n'est pas dans ce plan.

Deux bases. La base de routage, dans D1, a 6 tables et 3 index nommés ; l'instance d'une entreprise, 20 tables et 31 index nommés. Aucun déclencheur. Des clés étrangères dans la base de routage seulement.

### Où vit chaque donnée

| Donnée | Où | Pourquoi |
|---|---|---|
| L'entreprise, son état, sa zone, l'époque de ses rangs | D1, base de routage | il faut la trouver avant de connaître son instance ; l'époque doit survivre à un retour à un instant donné de l'instance |
| Les identifiants de ses canaux, l'empreinte de ses clés d'entrée et la portée de chacune | D1, base de routage | un webhook n'apporte que l'identifiant du canal, un appel que sa clé ; la porte lit la portée avant de joindre l'instance |
| Les mesures par jour, les refus de la porte, le journal de l'administration | D1, base de routage | MEGGA les lit pour toutes les entreprises ; aucun texte n'y entre |
| Les comptes de son équipe dans sa console | le système de l'entreprise | la plateforme n'en reçoit qu'un identifiant opaque d'auteur, dans un appel signé (section 5, « Qui porte quoi ») |
| Sa configuration | l'instance, chiffrée | elle porte ses consignes et ses textes fixes |
| Ses personnes et leur rôle, les conversations, les messages | l'instance | une base par entreprise |
| L'état du passage de main et son journal | l'instance | il se lit et s'écrit dans le même geste que le message |
| Les « stop » | l'instance | l'envoi et le contrôle du « stop » tiennent en une écriture |
| La trace d'un effacement : le canal, l'empreinte de l'identifiant, l'heure | l'instance | elle se lit à l'arrivée d'un événement, avant toute écriture, et part après la durée de relivraison de son canal |
| Les envois programmés, leurs clés contre le doublon et leur compte par jour | l'instance | l'alarme qui les envoie vit avec eux |
| Les signaux émis | l'instance | elle porte déjà le fait que chacun rapporte (section 5, « Les échanges et l'enveloppe ») |
| Les valeurs que le détecteur de la passerelle trouve dans une conversation | l'instance, chiffrées | dans la passerelle, le fil qui les tient ne vit qu'un tour (E9) |
| Les secrets de signature, un par portée dans le sens reçu, la clé d'entrée du Worker de l'entreprise, le jeton de chaque compte de canal | l'instance, chiffrés | rien n'en est lisible hors de l'entreprise (section 5, « Qui porte quoi ») |
| La coupure par MEGGA | l'instance, et sa copie dans la base de routage | section 5, « Deux magasins » |

Les conversations vont dans l'instance, et pas dans D1, pour cinq raisons.

L'isolement tient à la construction : aucune requête ne lit deux entreprises, puisque aucune base n'en contient deux. C'est la règle écrite pour le titulaire (section 3).

Une base D1 traite ses requêtes une à une ([limites de D1](https://developers.cloudflare.com/d1/platform/limits/)). Une base commune ferait attendre toutes les entreprises derrière la plus bavarde, et leur donnerait une seule limite de taille à partager. Chaque instance a la sienne ([limites des Durable Objects](https://developers.cloudflare.com/durable-objects/platform/limits/) ; les valeurs sont plus bas).

Dans une instance, des écritures sans attente entre elles sont validées ensemble, et `transactionSync` annule tout sur une erreur (API SQLite). Le contrôle du « stop » et l'écriture de l'envoi se font donc sans fenêtre entre les deux.

L'alarme vit avec les données : une seule par instance, avec les règles de livraison de la section 5 ([alarmes](https://developers.cloudflare.com/durable-objects/api/alarms/)).

Le retour à un instant donné porte sur une seule entreprise (API SQLite, même page ; sa durée est plus bas). Le Time Travel de D1 ramène la base entière, en place ([Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)).

### La portée de la preuve

Le DDL, chaque règle et chaque requête de cette section ont été rejoués dans SQLite 3.54.0 et 3.54.1, hors de Cloudflare. Ce qui est prouvé vaut pour SQLite. Ni la page de l'API SQLite d'une instance ni celle des [requêtes SQL de D1](https://developers.cloudflare.com/d1/sql-api/sql-statements/) ne disent quelle version de SQLite elles servent : ce qui en dépend est dit « non vérifié », ici et en section 12.

| Ce qui a été rejoué | Résultat, le même sous les deux versions |
|---|---|
| Le DDL des deux bases, chargé deux fois de suite | aucune erreur ; 26 tables `STRICT`, 33 index nommés, `integrity_check` sans défaut |
| Les 96 règles du tableau des règles | 224 écritures d'attaque, chacune à l'issue attendue |
| Les 85 colonnes de texte en clair, par trois valeurs : une phrase, une adresse e-mail, une valeur conforme suivie d'un signe nul et d'un texte | 255 écritures, 0 écart ; l'adresse ne passe que dans les deux colonnes nommées plus bas |
| Les 144 requêtes du tableau des index, par `EXPLAIN QUERY PLAN`, sans `ANALYZE` ni table de statistiques | 0 écart, sur 2 000 entreprises, 3 000 canaux, 19 800 clés et 800 000 mesures d'un côté ; 20 000 personnes, 60 000 conversations, 480 105 messages, 120 005 tours, 120 060 signaux, 60 000 envois programmés, 200 000 appels vus et 3 000 traces d'effacement de l'autre |
| Les mêmes plans après `ANALYZE` | 3 sur 144 changent : les deux lectures entières du routage, qui partent alors d'`entreprises`, et la purge des mesures. Aucun ne quitte son index, aucun ne passe d'une recherche à la lecture d'une table entière |
| Vingt-deux suites : ce que la base ne tient pas, l'écho, le retour à un instant donné, l'effacement d'une personne, la purge des conversations, deux reconstructions de table, la voie de retour du site, la fermeture, la mise en route d'un envoi, les plans avec statistiques, les purges des envois, des personnes et des tours avec les accusés, les clés par portée et les deux lectures entières du routage, l'effacement d'une entreprise par étapes, l'appel signé gardé sous l'heure de son enveloppe, le plancher des appels après un retour, les valeurs détectées, le nom d'un outil, la durée de relivraison et la trace d'un effacement, chaque purge jouée jusqu'à son dernier lot, le plafond des envois programmés, et l'accord de MEGGA avec ses lectures nommées | 168 contrôles, 0 écart |

Le dépôt ne lance ni `ANALYZE` ni `PRAGMA optimize` (aucune occurrence dans `clone/` ni dans `porte/`) : chaque requête est écrite pour que son index soit pris sans statistiques. La page de D1 conseille `PRAGMA optimize` après un changement de schéma (requêtes SQL de D1) ; rien ici n'en dépend.

Ce que le schéma emploie, et ce que le dépôt fait déjà tourner chez Cloudflare :

| Construction | Précédent dans le dépôt | Non vérifié |
|---|---|---|
| `STRICT`, `WITHOUT ROWID` | D1 : `clone/migrations/0007_mesures.sql:20` ; instance : `clone/src/titulaire/schema.ts:430`, `:523` | |
| Index partiel, unique ou non | D1 : `clone/migrations/0013_portrait.sql:38` ; instance : `schema.ts:222`, `:233` | |
| `ON CONFLICT`, `RETURNING` | D1 : `clone/src/titulaire/mesures.ts:159-160`, `clone/src/porte/dictee.ts:208` ; instance : `clone/src/titulaire/defauts.ts:133`, `agents.ts:380` ; un `DO UPDATE … WHERE`, `extraction.ts:329` ; un `DELETE … RETURNING`, `purges.ts:285` | |
| Paramètre numéroté, repris dans la requête (`?1`) | D1 : `clone/src/porte/dictee.ts:203-207` ; instance : `clone/src/titulaire/entetes.ts:28` | |
| `MIN` et `MAX` à deux arguments | instance : `clone/src/titulaire/workflows.ts:1036`, `delegation.ts:302` | dans D1, pour la poussée de `mesures` |
| Valeurs de ligne dans un `IN` | instance : `clone/src/titulaire/purges.ts:78` | dans D1, pour la purge de `mesures` |
| `EXPLAIN QUERY PLAN` et le compte des lignes lues, dans l'environnement d'essais | `clone/test/index-lectures.test.ts:9-15`, `clone/test/durees-conservation.test.ts:226` | |
| La table `sqlite_sequence` | lue : `clone/src/titulaire/groupes.ts:273`, `documents.ts:668` | son écriture dans une instance |
| `length(CAST(x AS BLOB))` dans un `CHECK` | aucun | qu'une liaison de D1 ou d'une instance laisse passer un signe nul ; si elle le refuse, la garde ne coûte rien |
| Clés étrangères | aucune | D1 les applique par défaut ([clés étrangères](https://developers.cloudflare.com/d1/sql-api/foreign-keys/)) ; dans une instance, non vérifié, et le schéma n'en a pas |
| `PRAGMA defer_foreign_keys` | aucun | décrit pour D1 (même page) ; l'ordre d'une reconstruction est plus bas |
| Déclencheur | aucun dans le code ; sept fichiers d'essais en posent 24 dans l'instance d'un titulaire, sous l'environnement d'essais (`clone/test/workflows-w0.test.ts:218-219`, par `dans()` de `clone/test/c3-outils.ts:35`) | en production ; le schéma n'en a pas |

E1 fige le tableau des index par un essai (section 7), dans l'environnement d'essais du dépôt : ce sera la première lecture de ces plans hors du SQLite de la machine.

### Les conventions des deux bases

Les tables sont `STRICT`, et chaque `CREATE` porte `IF NOT EXISTS` : la migration de la base de routage se rejoue comme celles du dépôt (`clone/migrations/0007_mesures.sql:6`), et le schéma de l'instance est rejoué à chaque réveil, comme celui du titulaire (`clone/src/titulaire/instance.ts:146-148`).

Les heures sont des entiers, en millisecondes. Un jour est son minuit UTC, en millisecondes, comme dans les mesures du titulaire (`0007_mesures.sql:4-8`) ; un `CHECK` refuse toute autre valeur.

Deux sortes de listes. Une liste stable (le sens d'un message, l'état de la main, l'état d'un envoi) a un `CHECK` qui l'énumère, parce que d'autres `CHECK` de la table s'appuient sur ses valeurs. Une liste qui grandira (le canal, le motif, le genre, l'issue, la raison, la marque, la règle, la source, le rôle, la zone, l'acte, la portée) a un `CHECK` de forme, et sa liste fermée vit dans une constante du code, contrôlée par un essai : SQLite ne change pas un `CHECK` sans rebâtir la table.

Un `CHECK` de forme borne la longueur, l'alphabet et le nombre d'octets : `length(x) BETWEEN … AND x NOT GLOB '*[^…]*' AND length(CAST(x AS BLOB)) = length(x)`. La troisième condition ferme un trou : `length()` et `GLOB` s'arrêtent au premier signe nul, et sans elle une valeur conforme suivie d'un signe nul et d'un texte passe. Elle refuse du même coup tout signe hors de l'ASCII. Le plus long motif `GLOB` fait 18 octets, sous la limite de 50 (plus bas).

Les colonnes « _c » sont chiffrées avec la clé de l'entreprise, enveloppée par une clé de zone propre au Worker des entreprises (section 5), par le mécanisme de celle d'un titulaire (`clone/src/titulaire/chiffrement.ts:65`, `:110`). Les colonnes « _e » sont des empreintes HMAC-SHA256 tirées avec une clé propre à l'entreprise : le même numéro chez deux entreprises donne deux empreintes, et un numéro, qui a peu de valeurs possibles, ne se retrouve pas par essais sans cette clé.

Toute autre colonne de texte a un `CHECK` de forme ou une liste, sauf les quatre colonnes `entreprise` de la base de routage, que tient leur clé étrangère vers `entreprises.id` : aucune ne garde une phrase, un nom avec une espace ou une adresse. Clés étrangères éteintes, une phrase passe dans ces quatre colonnes (rejoué) ; D1 les applique par défaut (tableau de la portée de la preuve). Deux colonnes en clair ont un alphabet large, tous les signes ASCII visibles : `messages.externe`, l'identifiant d'un événement, et `reglages.valeur`. Une adresse e-mail y passerait ; le code n'y écrit que ce que disent leurs paragraphes.

Un rang est la colonne `id` d'une table `AUTOINCREMENT`. Purgé, il ne ressert pas (rejoué). Il ressert après un retour à un instant donné, d'où l'époque de la section 5, et après la reconstruction d'une table sans parade (« Les migrations sans coupure »).

Aucun déclencheur : le code du dépôt n'en a aucun, des essais en posent dans une instance, en local seulement (tableau de la portée de la preuve), et la page de l'API SQLite d'une instance n'en parle pas. Aucune clé étrangère dans l'instance : la même page n'en parle pas non plus, et le schéma du titulaire n'en a aucune. L'intégrité y tient par les écritures groupées dans une transaction.

Aucun nom de table n'est commun à la base de routage et à l'instance. Six tables de l'instance portent le nom d'une table du titulaire (`reglages`, `echeances`, `serveurs`, `serveur_outils`, `compteurs`, `personnes`), dans un autre Worker et une autre classe. Leur DDL est donné en entier : sauf pour `reglages`, leur forme diffère.

### La base de routage (D1)

Une base neuve, `megga-entreprises-annuaire`, créée dans la juridiction de l'Union comme l'annuaire des titulaires (`clone/wrangler.jsonc:22`), avec sa migration `clone/entreprises/migrations/0001_entreprises.sql`. Elle ne garde aucun texte et aucune donnée d'un client de l'entreprise.

```sql
CREATE TABLE IF NOT EXISTS entreprises (
  id TEXT PRIMARY KEY CHECK (length(id) BETWEEN 2 AND 63 AND id GLOB '[a-z0-9]*' AND id NOT GLOB '*[^a-z0-9-]*' AND length(CAST(id AS BLOB)) = length(id)),
  zone TEXT NOT NULL CHECK (length(zone) BETWEEN 1 AND 20 AND zone NOT GLOB '*[^a-z-]*' AND length(CAST(zone AS BLOB)) = length(zone)),
  etat TEXT NOT NULL DEFAULT 'essai' CHECK (etat IN ('essai', 'ouvert', 'coupe', 'efface')),
  avant TEXT CHECK (avant IN ('essai', 'ouvert')),
  epoque INTEGER NOT NULL DEFAULT 1 CHECK (epoque >= 1),
  cree_le INTEGER NOT NULL,
  efface_le INTEGER,
  efface_etape TEXT CHECK (efface_etape IS NULL OR (length(efface_etape) BETWEEN 1 AND 40 AND efface_etape NOT GLOB '*[^a-z_]*' AND length(CAST(efface_etape AS BLOB)) = length(efface_etape))),
  CHECK ((etat = 'coupe') = (avant IS NOT NULL)),
  CHECK ((etat = 'efface') = (efface_le IS NOT NULL)),
  CHECK (efface_etape IS NULL OR etat = 'efface')
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS canaux (
  canal TEXT NOT NULL CHECK (length(canal) BETWEEN 1 AND 20 AND canal NOT GLOB '*[^a-z_]*' AND length(CAST(canal AS BLOB)) = length(canal)),
  identifiant TEXT NOT NULL CHECK (length(identifiant) BETWEEN 1 AND 64 AND identifiant NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(identifiant AS BLOB)) = length(identifiant)),
  entreprise TEXT NOT NULL REFERENCES entreprises (id),
  cree_le INTEGER NOT NULL,
  PRIMARY KEY (canal, identifiant)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS canaux_entreprise ON canaux (entreprise);

CREATE TABLE IF NOT EXISTS cles (
  empreinte TEXT PRIMARY KEY CHECK (length(empreinte) = 64 AND empreinte NOT GLOB '*[^0-9a-f]*' AND length(CAST(empreinte AS BLOB)) = 64),
  entreprise TEXT NOT NULL REFERENCES entreprises (id),
  portee TEXT NOT NULL CHECK (length(portee) BETWEEN 1 AND 20 AND portee NOT GLOB '*[^a-z_]*' AND length(CAST(portee AS BLOB)) = length(portee)),
  version INTEGER NOT NULL CHECK (version >= 1),
  cree_le INTEGER NOT NULL,
  retiree_le INTEGER
) STRICT, WITHOUT ROWID;
CREATE UNIQUE INDEX IF NOT EXISTS cles_version ON cles (entreprise, portee, version);

CREATE TABLE IF NOT EXISTS mesures (
  jour INTEGER NOT NULL CHECK (jour >= 0 AND jour % 86400000 = 0),
  entreprise TEXT NOT NULL REFERENCES entreprises (id),
  canal TEXT NOT NULL DEFAULT '' CHECK (length(canal) <= 20 AND canal NOT GLOB '*[^a-z_]*' AND length(CAST(canal AS BLOB)) = length(canal)),
  issue TEXT NOT NULL CHECK (length(issue) BETWEEN 1 AND 40 AND issue NOT GLOB '*[^a-z_]*' AND length(CAST(issue AS BLOB)) = length(issue)),
  n INTEGER NOT NULL CHECK (n >= 0),
  PRIMARY KEY (jour, entreprise, canal, issue)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS refus_porte (
  jour INTEGER NOT NULL CHECK (jour >= 0 AND jour % 86400000 = 0),
  motif TEXT NOT NULL CHECK (length(motif) BETWEEN 1 AND 40 AND motif NOT GLOB '*[^a-z_]*' AND length(CAST(motif AS BLOB)) = length(motif)),
  n INTEGER NOT NULL CHECK (n >= 0),
  PRIMARY KEY (jour, motif)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS actes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entreprise TEXT NOT NULL REFERENCES entreprises (id),
  acte TEXT NOT NULL CHECK (length(acte) BETWEEN 1 AND 40 AND acte NOT GLOB '*[^a-z_]*' AND length(CAST(acte AS BLOB)) = length(acte)),
  operateur TEXT NOT NULL CHECK (length(operateur) BETWEEN 1 AND 64 AND operateur NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(operateur AS BLOB)) = length(operateur)),
  portee TEXT CHECK (portee IS NULL OR (length(portee) BETWEEN 1 AND 20 AND portee NOT GLOB '*[^a-z_]*' AND length(CAST(portee AS BLOB)) = length(portee))),
  le INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS actes_entreprise ON actes (entreprise);
```

`entreprises`. L'identifiant a la forme de celui d'un client de l'atelier (`console/src/lib/admin/acces.ts:11`) : le dépôt garde une seule forme d'identifiant lisible. La base de routage porte cet identifiant lisible jusque dans `mesures`, où MEGGA lit le compte et le coût de chaque entreprise ; la passerelle, dont le journal sort de la base, n'en reçoit que l'empreinte d'étiquette `passerelle:` (section 5, « Une instance par entreprise »).

La zone a un `CHECK` de forme, sa liste est dans le code : une zone de plus ne doit pas rebâtir la table mère de quatre clés étrangères. L'état est énuméré. Une entreprise coupée garde dans `avant` l'état où la relance la ramène ; couper et relancer se rejouent sans effet, parce que l'état d'avant est dans leur condition. La section 5 dit ce que l'état `essai` ferme, et ce que vaut l'état `coupe`.

`epoque` est l'époque des rangs (section 5). Elle vit ici parce qu'un retour à un instant donné de l'instance ne rembobine pas la base de routage ; l'instance en garde la copie dans `reglages`.

La ligne d'une entreprise effacée reste, à l'état `efface` : son identifiant ne ressert pas, et les mesures et les actes qui la nomment gardent leur clé étrangère. `efface_etape` note où reprendre son effacement, et revient à vide quand il est fini (« L'effacement et l'export »).

`canaux`. Une entreprise peut avoir plusieurs numéros ; l'inverse est refusé (tableau des règles). Le site n'a pas de ligne dans `canaux` : ses messages arrivent par une clé de portée `site`, et leurs réponses se lisent depuis un rang (section 5). La lecture des canaux d'une entreprise, par `canaux_entreprise`, donne à MEGGA les identifiants à écrire dans la liste du relais (E3) : le relais bâtit le chemin d'un envoi sur cet identifiant. Si Meta emploie pour l'envoi un autre identifiant que celui du webhook (section 12), `comptes_canal` prend une colonne de plus, et c'est sa valeur que la liste reçoit.

`cles`. La clé d'entrée n'est jamais gardée, seule son empreinte. `portee` dit ce que la clé ouvre, parmi les quatre portées de la section 5 (« Les échanges et l'enveloppe »). La colonne a un `CHECK` de forme, puisqu'aucun autre `CHECK` ne s'appuie sur ses valeurs : une portée hors de la liste du code n'ouvre aucune route. La version se compte par portée. Deux clés actives au plus par entreprise et par portée, le temps d'une rotation : la règle tient dans une seule écriture, `INSERT … SELECT … WHERE (SELECT COUNT(*) …) < 2`, comme la réservation d'un portrait (`clone/migrations/0013_portrait.sql:5`). Hors de cette écriture, la base ne la tient pas. Une version retirée garde sa ligne, avec l'heure du retrait.

La porte ne lit ni `canaux` ni `cles` par clé : elle les charge en entier, par les deux premières lignes du tableau des index, au plus une fois par durée de garde (section 5, « La porte publique »). Le balayage est voulu. La lecture des canaux passe par `canaux_entreprise`, qui porte tout ce qu'elle rend. Celle des clés lit la table, versions retirées comprises, et n'en rend que les actives. Mesuré sur 2 000 entreprises, sur la machine de l'essai : 3 000 canaux en 1 à 2 ms, 0,1 Mo de valeurs ; 9 108 clés actives sur 19 800 lignes en 5 à 6 ms, 0,8 Mo. Au plus haut que le schéma admet pour ces entreprises, huit clés actives chacune : 15 840 clés sur 26 532 lignes en 8 à 10 ms, 1,4 Mo. Le poids de la table dans la mémoire d'un Worker, les lignes que D1 compte à chaque lecture et la taille d'une réponse de D1 ne sont pas mesurés (E1).

Deux voies restent pour plus tard, rejouées sans être posées. Les versions retirées allongent la lecture des clés : 194 040 lignes la portent à 10 ms environ. Un index partiel `(entreprise, portee, retiree_le) WHERE retiree_le IS NULL` la couvre et la tient à 4 ms, quel que soit le nombre de versions retirées, pour 196 pages ; sans `retiree_le` parmi ses colonnes, il n'est pas couvrant et ralentit la lecture. Si la table ne se charge plus d'un bloc, les deux lectures se font par pages sur la clé primaire (`WHERE empreinte > ? ORDER BY empreinte LIMIT ?`), et rendent les mêmes lignes.

`mesures`. Un compteur par jour, par entreprise, par canal et par issue, sans texte ; le canal est vide pour ce qui n'en a pas. Le coût du jour est une issue, `argent`, en millionièmes de dollar. Les tours à l'issue `route_refusee` (E2) et les exports commencés (E4) sont deux issues de plus, sans DDL : l'alerte à MEGGA part d'elles. L'instance pousse la nuit le total de chaque jour clos, et l'écriture garde le plus grand, `n = MAX(n, excluded.n)` (tableau des règles). La poussée du titulaire additionne (`clone/src/titulaire/mesures.ts:159-160`), parce que ses lignes ne nomment aucun titulaire ; ici chaque ligne est celle d'une seule entreprise.

`mesures` n'a pas d'index qui commence par `entreprise`. Effacer une ligne d'`entreprises` lirait donc toute la table pour contrôler la clé étrangère : 0,02 s sur 800 000 mesures. Aucune route ne le fait, et l'index, sur une table sans rowid, porterait presque toute la ligne une seconde fois.

`refus_porte`. Le compteur des refus sans entreprise (section 5), par jour et par motif, sans colonne `entreprise` ni clé étrangère. La porte l'écrit par lots, `n = n + excluded.n` : ce compte-là est approché. Une clé hors de sa portée s'y compte sous son motif, bien que la porte connaisse son entreprise : dans `mesures`, la poussée de l'instance garde le plus grand et écraserait le compte de la porte.

`actes`. Le journal de l'administration : une ligne par acte, avec l'entreprise, l'opérateur et l'heure, sans secret ni texte, écrite dans le lot de l'acte. `operateur` est l'identifiant opaque sous lequel `CLES_ADMIN_ENTREPRISES` range l'empreinte de la clé de l'opérateur (E1). Il a la forme de `conversations.main_par` : une adresse e-mail n'y passe pas. `portee` dit quelle portée une émission ou un retrait de clés a touchée, et reste vide pour les autres actes : le journal dit quand une clé d'export a été émise, sans que la liste des actes se multiplie par quatre.

### La base d'une entreprise (l'instance)

```sql
CREATE TABLE IF NOT EXISTS reglages (
  cle TEXT PRIMARY KEY CHECK (length(cle) BETWEEN 1 AND 40 AND cle NOT GLOB '*[^a-z_]*' AND length(CAST(cle AS BLOB)) = length(cle)),
  valeur TEXT NOT NULL CHECK (length(valeur) BETWEEN 1 AND 4000 AND valeur NOT GLOB '*[^!-~]*' AND length(CAST(valeur AS BLOB)) = length(valeur))
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS config (
  version INTEGER PRIMARY KEY CHECK (version >= 1),
  contenu_c TEXT NOT NULL,
  posee_le INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS cles_echange (
  sens TEXT NOT NULL CHECK (sens IN ('recu', 'emis')),
  portee TEXT NOT NULL DEFAULT '' CHECK (length(portee) <= 20 AND portee NOT GLOB '*[^a-z_]*' AND length(CAST(portee AS BLOB)) = length(portee)),
  version INTEGER NOT NULL CHECK (version >= 1),
  secret_c TEXT NOT NULL,
  cle_c TEXT,
  cree_le INTEGER NOT NULL,
  PRIMARY KEY (sens, portee, version),
  CHECK ((sens = 'emis') = (portee = '')),
  CHECK ((sens = 'emis') = (cle_c IS NOT NULL))
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS comptes_canal (
  canal TEXT NOT NULL CHECK (length(canal) BETWEEN 1 AND 20 AND canal NOT GLOB '*[^a-z_]*' AND length(CAST(canal AS BLOB)) = length(canal)),
  compte TEXT NOT NULL CHECK (length(compte) BETWEEN 1 AND 64 AND compte NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(compte AS BLOB)) = length(compte)),
  jeton_c TEXT NOT NULL,
  jeton_expire_le INTEGER,
  etat TEXT CHECK (etat IS NULL OR (length(etat) BETWEEN 1 AND 40 AND etat NOT GLOB '*[^a-z_]*' AND length(CAST(etat AS BLOB)) = length(etat))),
  lu_le INTEGER,
  cree_le INTEGER NOT NULL,
  PRIMARY KEY (canal, compte),
  CHECK ((etat IS NULL) = (lu_le IS NULL))
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS modeles_canal (
  canal TEXT NOT NULL CHECK (length(canal) BETWEEN 1 AND 20 AND canal NOT GLOB '*[^a-z_]*' AND length(CAST(canal AS BLOB)) = length(canal)),
  compte TEXT NOT NULL CHECK (length(compte) BETWEEN 1 AND 64 AND compte NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(compte AS BLOB)) = length(compte)),
  nom TEXT NOT NULL CHECK (length(nom) BETWEEN 1 AND 512 AND nom NOT GLOB '*[^a-z0-9_]*' AND length(CAST(nom AS BLOB)) = length(nom)),
  langue TEXT NOT NULL CHECK (length(langue) BETWEEN 2 AND 15 AND langue NOT GLOB '*[^A-Za-z_-]*' AND length(CAST(langue AS BLOB)) = length(langue)),
  categorie TEXT NOT NULL CHECK (length(categorie) BETWEEN 1 AND 40 AND categorie NOT GLOB '*[^a-z_]*' AND length(CAST(categorie AS BLOB)) = length(categorie)),
  etat TEXT NOT NULL CHECK (length(etat) BETWEEN 1 AND 40 AND etat NOT GLOB '*[^a-z_]*' AND length(CAST(etat AS BLOB)) = length(etat)),
  lu_le INTEGER NOT NULL,
  PRIMARY KEY (canal, compte, nom, langue)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS serveurs (
  role TEXT PRIMARY KEY CHECK (length(role) BETWEEN 1 AND 40 AND role NOT GLOB '*[^a-z]*' AND length(CAST(role AS BLOB)) = length(role)),
  etat TEXT NOT NULL DEFAULT 'actif' CHECK (etat IN ('actif', 'pause')),
  empreinte TEXT NOT NULL CHECK (length(empreinte) = 64 AND empreinte NOT GLOB '*[^0-9a-f]*' AND length(CAST(empreinte AS BLOB)) = 64),
  attente TEXT CHECK (attente IS NULL OR (length(attente) = 64 AND attente NOT GLOB '*[^0-9a-f]*' AND length(CAST(attente AS BLOB)) = 64)),
  ajouts INTEGER NOT NULL DEFAULT 0 CHECK (ajouts IN (0, 1)),
  echecs INTEGER NOT NULL DEFAULT 0 CHECK (echecs >= 0),
  repos_jusqu_a INTEGER,
  cree_le INTEGER NOT NULL,
  maj_le INTEGER NOT NULL,
  CHECK (ajouts = 0 OR (attente IS NOT NULL AND etat = 'actif')),
  CHECK (etat = 'actif' OR attente IS NOT NULL)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS serveur_outils (
  role TEXT NOT NULL CHECK (length(role) BETWEEN 1 AND 40 AND role NOT GLOB '*[^a-z]*' AND length(CAST(role AS BLOB)) = length(role)),
  liste TEXT NOT NULL CHECK (liste IN ('gardee', 'attente')),
  geste TEXT NOT NULL CHECK (length(geste) BETWEEN 1 AND 64 AND geste NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(geste AS BLOB)) = length(geste)),
  outil_c TEXT NOT NULL,
  lecture INTEGER NOT NULL DEFAULT 0 CHECK (lecture IN (0, 1)),
  PRIMARY KEY (role, liste, geste),
  CHECK (length(role) + length(geste) <= 60),
  CHECK (lecture = 0 OR liste = 'gardee')
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS personnes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  canal TEXT NOT NULL CHECK (length(canal) BETWEEN 1 AND 20 AND canal NOT GLOB '*[^a-z_]*' AND length(CAST(canal AS BLOB)) = length(canal)),
  identifiant_e TEXT NOT NULL CHECK (length(identifiant_e) = 64 AND identifiant_e NOT GLOB '*[^0-9a-f]*' AND length(CAST(identifiant_e AS BLOB)) = 64),
  identifiant_c TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'visiteur' CHECK (length(role) BETWEEN 1 AND 40 AND role NOT GLOB '*[^a-z_]*' AND length(CAST(role AS BLOB)) = length(role)),
  nom_c TEXT,
  langue TEXT CHECK (langue IS NULL OR (length(langue) BETWEEN 2 AND 15 AND langue NOT GLOB '*[^A-Za-z_-]*' AND length(CAST(langue AS BLOB)) = length(langue))),
  lu_rang INTEGER NOT NULL DEFAULT 0 CHECK (lu_rang >= 0),
  cree_le INTEGER NOT NULL,
  vu_le INTEGER,
  CHECK (role IN ('visiteur', 'bloque') OR canal = 'whatsapp')
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS personnes_identifiant ON personnes (canal, identifiant_e);

CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  personne INTEGER NOT NULL,
  compte TEXT NOT NULL DEFAULT '' CHECK (length(compte) <= 64 AND compte NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(compte AS BLOB)) = length(compte)),
  etat TEXT NOT NULL DEFAULT 'agent' CHECK (etat IN ('agent', 'a_repondre', 'humain', 'close')),
  main_raison TEXT CHECK (main_raison IS NULL OR (length(main_raison) BETWEEN 1 AND 40 AND main_raison NOT GLOB '*[^a-z_]*' AND length(CAST(main_raison AS BLOB)) = length(main_raison))),
  main_par TEXT CHECK (main_par IS NULL OR (length(main_par) BETWEEN 1 AND 64 AND main_par NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(main_par AS BLOB)) = length(main_par))),
  main_le INTEGER,
  reprise_le INTEGER,
  mention_due INTEGER NOT NULL DEFAULT 1 CHECK (mention_due IN (0, 1)),
  ouverte_le INTEGER NOT NULL,
  entrant_le INTEGER,
  dernier_le INTEGER NOT NULL,
  close_le INTEGER,
  detectes_c TEXT,
  CHECK ((etat IN ('a_repondre', 'humain')) = (main_raison IS NOT NULL)),
  CHECK ((etat IN ('a_repondre', 'humain')) = (main_le IS NOT NULL)),
  CHECK (main_par IS NULL OR etat = 'humain'),
  CHECK (reprise_le IS NULL OR etat = 'humain'),
  CHECK ((etat = 'close') = (close_le IS NOT NULL)),
  CHECK (detectes_c IS NULL OR etat <> 'close')
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS conversations_ouverte ON conversations (personne, compte) WHERE etat <> 'close';
CREATE INDEX IF NOT EXISTS conversations_personne ON conversations (personne);
CREATE INDEX IF NOT EXISTS conversations_file ON conversations (etat, dernier_le);
CREATE INDEX IF NOT EXISTS conversations_reprise ON conversations (reprise_le) WHERE reprise_le IS NOT NULL;
CREATE INDEX IF NOT EXISTS conversations_closes ON conversations (close_le) WHERE close_le IS NOT NULL;

CREATE TABLE IF NOT EXISTS passages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation INTEGER NOT NULL,
  de TEXT NOT NULL CHECK (de IN ('agent', 'a_repondre', 'humain', 'close')),
  vers TEXT NOT NULL CHECK (vers IN ('agent', 'a_repondre', 'humain', 'close')),
  raison TEXT NOT NULL CHECK (length(raison) BETWEEN 1 AND 40 AND raison NOT GLOB '*[^a-z_]*' AND length(CAST(raison AS BLOB)) = length(raison)),
  par TEXT CHECK (par IS NULL OR (length(par) BETWEEN 1 AND 64 AND par NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(par AS BLOB)) = length(par))),
  le INTEGER NOT NULL,
  CHECK (de <> vers)
) STRICT;
CREATE INDEX IF NOT EXISTS passages_conversation ON passages (conversation);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation INTEGER NOT NULL,
  personne INTEGER NOT NULL,
  canal TEXT NOT NULL CHECK (length(canal) BETWEEN 1 AND 20 AND canal NOT GLOB '*[^a-z_]*' AND length(CAST(canal AS BLOB)) = length(canal)),
  sens TEXT NOT NULL CHECK (sens IN ('entrant', 'sortant')),
  auteur TEXT NOT NULL CHECK (auteur IN ('personne', 'agent', 'regle', 'humain', 'programme')),
  auteur_ref TEXT CHECK (auteur_ref IS NULL OR (length(auteur_ref) BETWEEN 1 AND 64 AND auteur_ref NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(auteur_ref AS BLOB)) = length(auteur_ref))),
  regle TEXT CHECK (regle IS NULL OR (length(regle) BETWEEN 1 AND 40 AND regle NOT GLOB '*[^a-z_]*' AND length(CAST(regle AS BLOB)) = length(regle))),
  genre TEXT NOT NULL DEFAULT 'texte' CHECK (length(genre) BETWEEN 1 AND 40 AND genre NOT GLOB '*[^a-z_]*' AND length(CAST(genre AS BLOB)) = length(genre)),
  externe TEXT CHECK (externe IS NULL OR (length(externe) BETWEEN 1 AND 512 AND externe NOT GLOB '*[^!-~]*' AND length(CAST(externe AS BLOB)) = length(externe))),
  texte_c TEXT,
  etat TEXT NOT NULL CHECK (etat IN ('recu', 'retenu', 'a_envoyer', 'en_cours', 'envoye', 'remis', 'lu', 'refuse', 'incertain')),
  motif TEXT CHECK (motif IS NULL OR (length(motif) BETWEEN 1 AND 40 AND motif NOT GLOB '*[^a-z_]*' AND length(CAST(motif AS BLOB)) = length(motif))),
  marque TEXT CHECK (marque IS NULL OR (length(marque) BETWEEN 1 AND 40 AND marque NOT GLOB '*[^a-z_]*' AND length(CAST(marque AS BLOB)) = length(marque))),
  tour INTEGER,
  le INTEGER NOT NULL,
  canal_le INTEGER,
  maj_le INTEGER,
  rejeu TEXT CHECK (rejeu IS NULL OR (length(rejeu) BETWEEN 16 AND 64 AND rejeu NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(rejeu AS BLOB)) = length(rejeu))),
  CHECK ((sens = 'entrant') = (auteur = 'personne')),
  CHECK ((sens = 'entrant') = (etat = 'recu')),
  CHECK (sens = 'sortant' OR (externe IS NOT NULL AND canal_le IS NOT NULL)),
  CHECK ((genre = 'texte') = (texte_c IS NOT NULL)),
  CHECK ((auteur = 'regle') = (regle IS NOT NULL)),
  CHECK (auteur_ref IS NULL OR auteur = 'humain'),
  CHECK (marque IS NULL OR (sens = 'entrant' AND tour IS NULL)),
  CHECK ((etat IN ('retenu', 'refuse', 'incertain')) = (motif IS NOT NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS messages_fil ON messages (conversation);
CREATE UNIQUE INDEX IF NOT EXISTS messages_externe ON messages (canal, externe, personne) WHERE externe IS NOT NULL;
CREATE INDEX IF NOT EXISTS messages_attente ON messages (conversation) WHERE etat = 'recu' AND tour IS NULL AND marque IS NULL;
CREATE INDEX IF NOT EXISTS messages_a_envoyer ON messages (conversation) WHERE etat = 'a_envoyer';
CREATE UNIQUE INDEX IF NOT EXISTS messages_en_cours ON messages (conversation) WHERE etat = 'en_cours';
CREATE UNIQUE INDEX IF NOT EXISTS messages_rejeu ON messages (conversation, rejeu) WHERE rejeu IS NOT NULL;
CREATE INDEX IF NOT EXISTS messages_supprimes ON messages (conversation, maj_le) WHERE genre = 'supprime';

CREATE TABLE IF NOT EXISTS tours (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL CHECK (length(ref) BETWEEN 16 AND 64 AND ref NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(ref AS BLOB)) = length(ref)),
  conversation INTEGER NOT NULL,
  personne INTEGER NOT NULL,
  vu INTEGER NOT NULL CHECK (vu >= 0),
  ouvert_le INTEGER NOT NULL,
  clos_le INTEGER,
  issue TEXT CHECK (issue IS NULL OR (length(issue) BETWEEN 1 AND 40 AND issue NOT GLOB '*[^a-z_]*' AND length(CAST(issue AS BLOB)) = length(issue))),
  route TEXT CHECK (route IS NULL OR (length(route) BETWEEN 1 AND 40 AND route NOT GLOB '*[^a-z_]*' AND length(CAST(route AS BLOB)) = length(route))),
  cout INTEGER NOT NULL DEFAULT 0 CHECK (cout >= 0),
  reprises INTEGER NOT NULL DEFAULT 0 CHECK (reprises >= 0),
  CHECK ((clos_le IS NULL) = (issue IS NULL))
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS tours_ouvert ON tours (conversation) WHERE clos_le IS NULL;
CREATE INDEX IF NOT EXISTS tours_personne ON tours (personne, ouvert_le);

CREATE TABLE IF NOT EXISTS appels_gestes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tour INTEGER NOT NULL,
  geste TEXT NOT NULL CHECK (length(geste) BETWEEN 1 AND 64 AND geste NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(geste AS BLOB)) = length(geste)),
  le INTEGER NOT NULL,
  duree_ms INTEGER NOT NULL CHECK (duree_ms >= 0),
  issue TEXT NOT NULL CHECK (length(issue) BETWEEN 1 AND 40 AND issue NOT GLOB '*[^a-z_]*' AND length(CAST(issue AS BLOB)) = length(issue))
) STRICT;
CREATE INDEX IF NOT EXISTS appels_gestes_tour ON appels_gestes (tour);

CREATE TABLE IF NOT EXISTS stops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  canal TEXT NOT NULL CHECK (length(canal) BETWEEN 1 AND 20 AND canal NOT GLOB '*[^a-z_]*' AND length(CAST(canal AS BLOB)) = length(canal)),
  identifiant_e TEXT NOT NULL CHECK (length(identifiant_e) = 64 AND identifiant_e NOT GLOB '*[^0-9a-f]*' AND length(CAST(identifiant_e AS BLOB)) = 64),
  source TEXT NOT NULL CHECK (length(source) BETWEEN 1 AND 40 AND source NOT GLOB '*[^a-z_]*' AND length(CAST(source AS BLOB)) = length(source)),
  le INTEGER NOT NULL,
  leve_le INTEGER,
  leve_par TEXT CHECK (leve_par IS NULL OR (length(leve_par) BETWEEN 1 AND 64 AND leve_par NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(leve_par AS BLOB)) = length(leve_par))),
  CHECK (leve_par IS NULL OR leve_le IS NOT NULL)
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS stops_actif ON stops (canal, identifiant_e) WHERE leve_le IS NULL;

CREATE TABLE IF NOT EXISTS effacements (
  canal TEXT NOT NULL CHECK (length(canal) BETWEEN 1 AND 20 AND canal NOT GLOB '*[^a-z_]*' AND length(CAST(canal AS BLOB)) = length(canal)),
  identifiant_e TEXT NOT NULL CHECK (length(identifiant_e) = 64 AND identifiant_e NOT GLOB '*[^0-9a-f]*' AND length(CAST(identifiant_e AS BLOB)) = 64),
  le INTEGER NOT NULL,
  PRIMARY KEY (canal, identifiant_e)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS effacements_age ON effacements (canal, le);

CREATE TABLE IF NOT EXISTS envois_programmes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cle TEXT NOT NULL CHECK (length(cle) BETWEEN 8 AND 120 AND cle NOT GLOB '*[^A-Za-z0-9._:-]*' AND length(CAST(cle AS BLOB)) = length(cle)),
  empreinte TEXT NOT NULL CHECK (length(empreinte) = 64 AND empreinte NOT GLOB '*[^0-9a-f]*' AND length(CAST(empreinte AS BLOB)) = 64),
  personne INTEGER NOT NULL,
  compte TEXT NOT NULL CHECK (length(compte) BETWEEN 1 AND 64 AND compte NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(compte AS BLOB)) = length(compte)),
  modele TEXT NOT NULL CHECK (length(modele) BETWEEN 1 AND 512 AND modele NOT GLOB '*[^a-z0-9_]*' AND length(CAST(modele AS BLOB)) = length(modele)),
  langue TEXT NOT NULL CHECK (length(langue) BETWEEN 2 AND 15 AND langue NOT GLOB '*[^A-Za-z_-]*' AND length(CAST(langue AS BLOB)) = length(langue)),
  variables_c TEXT NOT NULL,
  quand INTEGER NOT NULL,
  jusqu_a INTEGER NOT NULL,
  etat TEXT NOT NULL DEFAULT 'attend' CHECK (etat IN ('attend', 'en_cours', 'parti', 'refuse', 'annule', 'incertain')),
  motif TEXT CHECK (motif IS NULL OR (length(motif) BETWEEN 1 AND 40 AND motif NOT GLOB '*[^a-z_]*' AND length(CAST(motif AS BLOB)) = length(motif))),
  message INTEGER,
  essais INTEGER NOT NULL DEFAULT 0 CHECK (essais >= 0),
  recu_le INTEGER NOT NULL,
  essai_le INTEGER,
  clos_le INTEGER,
  CHECK (jusqu_a >= quand),
  CHECK ((etat IN ('attend', 'en_cours')) = (clos_le IS NULL)),
  CHECK (etat <> 'en_cours' OR essai_le IS NOT NULL),
  CHECK (etat <> 'refuse' OR motif IS NOT NULL)
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS envois_cle ON envois_programmes (cle);
CREATE INDEX IF NOT EXISTS envois_dus ON envois_programmes (quand) WHERE etat = 'attend';
CREATE INDEX IF NOT EXISTS envois_en_cours ON envois_programmes (essai_le) WHERE etat = 'en_cours';
CREATE INDEX IF NOT EXISTS envois_clos ON envois_programmes (clos_le) WHERE clos_le IS NOT NULL;
CREATE INDEX IF NOT EXISTS envois_personne ON envois_programmes (personne);
CREATE UNIQUE INDEX IF NOT EXISTS envois_message ON envois_programmes (message) WHERE message IS NOT NULL;

CREATE TABLE IF NOT EXISTS signaux (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  genre TEXT NOT NULL CHECK (length(genre) BETWEEN 1 AND 40 AND genre NOT GLOB '*[^a-z_]*' AND length(CAST(genre AS BLOB)) = length(genre)),
  personne INTEGER,
  conversation INTEGER,
  message INTEGER,
  donnees_c TEXT,
  etat TEXT NOT NULL DEFAULT 'a_remettre' CHECK (etat IN ('a_remettre', 'remis', 'lu', 'abandonne')),
  essais INTEGER NOT NULL DEFAULT 0 CHECK (essais >= 0),
  prochain_le INTEGER,
  alerte_le INTEGER,
  cree_le INTEGER NOT NULL,
  clos_le INTEGER,
  CHECK ((etat = 'a_remettre') = (prochain_le IS NOT NULL)),
  CHECK ((etat = 'a_remettre') = (clos_le IS NULL)),
  CHECK (etat <> 'abandonne' OR genre <> 'main_a_prendre'),
  CHECK (conversation IS NULL OR personne IS NOT NULL),
  CHECK (message IS NULL OR conversation IS NOT NULL),
  CHECK (alerte_le IS NULL OR genre = 'main_a_prendre')
) STRICT;
CREATE INDEX IF NOT EXISTS signaux_dus ON signaux (prochain_le) WHERE etat = 'a_remettre';
CREATE UNIQUE INDEX IF NOT EXISTS signaux_attente ON signaux (conversation) WHERE genre = 'message_recu' AND etat = 'a_remettre';
CREATE INDEX IF NOT EXISTS signaux_clos ON signaux (clos_le) WHERE clos_le IS NOT NULL;
CREATE INDEX IF NOT EXISTS signaux_personne ON signaux (personne) WHERE personne IS NOT NULL;

CREATE TABLE IF NOT EXISTS appels_vus (
  id TEXT PRIMARY KEY CHECK (length(id) BETWEEN 16 AND 64 AND id NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(id AS BLOB)) = length(id)),
  le INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS appels_vus_age ON appels_vus (le);

CREATE TABLE IF NOT EXISTS echeances (
  conversation INTEGER NOT NULL DEFAULT 0 CHECK (conversation >= 0),
  genre TEXT NOT NULL CHECK (length(genre) BETWEEN 1 AND 40 AND genre NOT GLOB '*[^a-z_]*' AND length(CAST(genre AS BLOB)) = length(genre)),
  quand INTEGER NOT NULL,
  depuis INTEGER NOT NULL,
  essais INTEGER NOT NULL DEFAULT 0 CHECK (essais >= 0),
  PRIMARY KEY (conversation, genre)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS echeances_dues ON echeances (quand);

CREATE TABLE IF NOT EXISTS compteurs (
  jour INTEGER NOT NULL CHECK (jour >= 0 AND jour % 86400000 = 0),
  issue TEXT NOT NULL CHECK (length(issue) BETWEEN 1 AND 40 AND issue NOT GLOB '*[^a-z_]*' AND length(CAST(issue AS BLOB)) = length(issue)),
  canal TEXT NOT NULL DEFAULT '' CHECK (length(canal) <= 20 AND canal NOT GLOB '*[^a-z_]*' AND length(CAST(canal AS BLOB)) = length(canal)),
  n INTEGER NOT NULL CHECK (n >= 0),
  PRIMARY KEY (jour, issue, canal)
) STRICT, WITHOUT ROWID;
```

| Table | D'où vient sa forme | Ce qu'elle garde |
|---|---|---|
| `reglages` | celle du titulaire (`clone/src/titulaire/schema.ts:312`), avec une forme | l'identifiant, la zone, la clé enveloppée et sa version, la version du schéma, la marque « prête », la marque de coupure, la copie de l'époque, le dernier jour poussé |
| `config` | neuve | une ligne par version posée de la configuration (E1), chiffrée, coordonnées déclarées et noms déclarés compris ; la plus haute est en service |
| `cles_echange` | neuve | par sens, par portée et par version, le secret de signature ; le sens émis n'a pas de portée, et garde en plus la clé d'entrée du Worker de l'entreprise. La clé d'entrée de la plateforme n'y est pas : son empreinte est dans `cles` |
| `comptes_canal` | neuve | par canal de Meta, le compte de l'entreprise (l'identifiant de `canaux`), son jeton, propre à l'entreprise (section 5, « Qui porte quoi »), et son expiration, l'état lu chez Meta et l'heure de lecture |
| `modeles_canal` | neuve | les modèles lus chez Meta, par compte : nom, langue, catégorie, état, heure de lecture |
| `serveurs`, `serveur_outils` | le rôle de celles du titulaire (`schema.ts:562`, `:571`), sans l'adresse, qui vit dans le relais (E3) | par rôle : l'état du serveur, l'empreinte de la liste figée, celle d'une liste annoncée qui attend l'accord de MEGGA (`attente`), `ajouts` à 1 quand cette liste ne fait qu'ajouter des gestes, les échecs du coupe-circuit ; chaque geste des deux listes, chiffré, et la marque des lectures que MEGGA a nommées |
| `personnes` | neuve | une ligne par identifiant et par canal |
| `tours` | `taches`, réduite (`schema.ts:384`) | un tour : sa conversation, sa personne, ses heures, sa route, son coût, son issue |
| `appels_gestes` | neuve | le journal de chaque appel de geste (section 5), sans argument ni réponse |
| `effacements` | neuve | la trace d'une personne effacée : son canal, l'empreinte de son identifiant, l'heure, sans texte |
| `appels_vus` | `stripe_vus` (`schema.ts:583`), avec une forme et un index d'âge | l'identifiant de chaque appel signé déjà reçu, et l'heure de son enveloppe |
| `echeances` | le rôle de celle du titulaire (`schema.ts:483`), une autre clé | les réveils qui n'ont pas d'autre table |
| `compteurs` | le rôle de celle du titulaire (`schema.ts:576`), une autre clé | les compteurs par jour, par issue et par canal |

`cles_echange`. Le sens reçu garde un secret par portée ; le sens émis n'a qu'un destinataire, donc une portée vide, ce qu'un `CHECK` tient. Deux versions au plus par sens et par portée, par la même écriture que `cles`. L'instance vérifie l'enveloppe avec le secret de la portée que la porte a lue : celui d'une autre portée ne la vérifie pas (tableau des règles). Retirer une version efface sa ligne : un secret retiré n'a plus d'usage. L'heure du retrait reste dans `cles.retiree_le` et dans `actes`. Si la question 22 retient une signature à clé publique, le sens reçu ne garde plus de secret : la clé publique d'une portée va dans `cles`, en clair, par une colonne nullable de plus.

`comptes_canal`. Le jeton est obligatoire : rien ne part sans lui (section 5, « Qui porte quoi »), et la route qui ajoute un canal écrit le compte et son jeton ensemble. `jeton_expire_le` reste vide pour un jeton qui n'expire pas.

`serveur_outils`. Le modèle voit un geste sous le nom `t_<serveur>__<geste>` que bâtit `nomTiers` (E3). Le rôle y tient la place de `<serveur>`, et la passerelle l'y lit, jusqu'au premier `__` (`clone/passerelle/src/index.ts:161`). Trois `CHECK` font que ce nom ne se lit que d'une façon et n'est jamais coupé. Le rôle est fait de lettres minuscules seules : un tiret bas dans un rôle déplacerait la coupure. Le nom d'un geste n'admet que les signes que la fonction garde, lettres, chiffres, tiret et tiret bas : elle remplace tout autre signe par un tiret bas, et « a.b » rejoindrait « a_b ». Le rôle et le geste font 60 signes au plus à eux deux : avec `t_` et `__`, le nom tient dans les 64 signes au-delà desquels la fonction coupe et finit par une empreinte. Le geste que le modèle appelle se retrouve donc par la clé primaire, avec le rôle lu dans le nom et la suite du nom, sans recalcul (rejoué sur un portage de la fonction). `appels_gestes.geste` a le même alphabet.

`lecture` vaut 1 pour un geste que MEGGA a nommé lecture (E0). Un geste naît sans marque, et un `CHECK` la refuse sur la liste annoncée : ce qu'un serveur annonce ne nomme rien. L'accord est une transaction, dont chaque écriture porte l'empreinte vue : la liste figée d'avant est retirée, la liste annoncée devient la liste figée, chaque lecture nommée reçoit sa marque, puis la ligne de `serveurs` change, en dernier, puisque les autres écritures lisent son empreinte en attente. Les marques de la liste d'avant partent avec elle : chaque accord nomme toutes ses lectures. Seuls les gestes marqués sont donnés au modèle, et un geste sans marque ne se retrouve pas à l'appel. Les autres restent dans la liste figée, que l'instance compare à celle que le serveur annonce. Avant chaque appel de geste (E0), elle relit l'état du serveur et retrouve le geste, par deux clés primaires.

`personnes`. L'identifiant est celui du canal : le numéro sur WhatsApp, le compte sur Instagram. Sur `site`, c'est l'identifiant opaque que donne le Worker de l'entreprise, long et tiré au hasard (section 5, « La voie de retour du site ») : la colonne ne garde qu'une empreinte, aucun `CHECK` ne peut donc tenir sa longueur, et le code la vérifie à la borne du contrat (E6) avant de tirer l'empreinte. Sur `essai`, la plateforme tire l'identifiant elle-même (E2) : la route d'essai ne crée une personne que sous un identifiant qu'elle vient de tirer, et refuse un identifiant inconnu sans rien créer. Sous la portée `site` comme sur la route d'essai, la personne se trouve par `(canal, identifiant_e)`, le canal étant celui de la route, jamais par un rang que donne l'appelant. Un événement de WhatsApp qui désigne la personne autrement que par son numéro crée une autre ligne, au rôle `visiteur`, sans fusion (section 12). Meta n'atteste le numéro que sur WhatsApp, d'où la borne du rôle d'équipe (tableau des règles) ; `vu_le` reste vide tant qu'un numéro déclaré n'a pas écrit. `lu_rang` est le plus haut rang que le site a présenté pour cette personne. `nom_c` est le nom de profil que donne le canal, chiffré. La personne l'écrit elle-même : il se garde pour l'entreprise, reste hors des consignes et du dossier du tour (E2), et l'instance le déclare valeur connue à la passerelle à partir d'E9. `langue` est la langue de la personne.

Le blocage se pose par le rang, sur une personne au rôle `visiteur` (tableau des règles) : une personne d'équipe perd d'abord son rôle, et une personne qui n'a ni écrit ni reçu d'envoi programmé n'a pas de ligne à bloquer.

La lecture du site depuis un rang (section 5) passe par `conversations_personne` : une réponse gardée avant une fermeture se lit encore après, dans l'ordre des rangs (rejoué).

`conversations`. `compte` est le numéro ou le compte de l'entreprise que la personne a joint, vide sur un canal sans compte : une entreprise à deux numéros a deux conversations ouvertes avec la même personne, une par compte (tableau des règles), et la réponse repart par le compte qui a reçu.

La main a une raison et une heure si et seulement si elle est passée ; un auteur et une heure de reprise, seulement si un humain l'a prise. `reprise_le` est posé à la prise de main et repoussé à chaque message de l'humain. Il n'existe pas à l'état `a_repondre`, que l'agent ne reprend jamais seul (question 8). Le passage à `a_repondre` pendant une coupure (section 5) se fait dans l'écriture d'arrivée, raison `coupure` ; son signal attend la relance. La conversation d'une personne au rôle d'équipe reste à l'état `agent` (question 17) : la table ne porte pas le rôle, la règle est au code.

`mention_due` vaut 1 à l'ouverture et à chaque retour à l'état `agent`, et repasse à 0 dans l'écriture qui garde le premier message automatique. La mention est alors un message à part, d'auteur `regle`, écrit dans la même transaction sous un rang plus petit ; `regle` la nomme. Si une prise de main retient la réponse, le code retient la mention avec elle : la base ne lie pas les deux lignes.

`entrant_le` est l'heure du canal du dernier message de la personne ; la fenêtre de 24 heures se compte depuis elle. `dernier_le` est l'heure du dernier message, tous sens ; la fermeture se compte depuis elle.

`detectes_c` garde, chiffrées, les valeurs que le détecteur de la passerelle a trouvées dans la conversation (E9). L'instance les lit à l'ouverture d'un tour et les écrit à sa clôture, quelle que soit l'issue. Deux écritures les vident : la suppression d'un message par la personne, dans sa transaction, et la fermeture, qu'un `CHECK` refuse si elle les garde. Un tour ouvert avant une suppression ne les repose pas : l'écriture de sa clôture porte la condition qu'aucun message de la conversation n'ait été supprimé depuis son ouverture, lue par `messages_supprimes`, qui ne porte que les messages supprimés. Sans cet index, chaque clôture de tour relit tous les messages de sa conversation (rejoué). Elles partent avec la conversation, à sa purge et à l'effacement de sa personne. Une seule requête les lit, à l'ouverture du tour ; aucune route ne les rend. La colonne est chiffrée : la base ne borne pas leur nombre, et la borne de 1 000 est celle du détecteur (`clone/passerelle/src/detecteur.ts:138`).

`passages`. Une ligne dans la transaction de chaque changement d'état, d'un état de la main à un autre.

`messages`. `externe` est l'identifiant de l'événement chez le canal. Il est obligatoire pour un entrant, jamais vide, borné à 512 signes ASCII visibles ; le code garde par son empreinte SHA-256 un identifiant plus long ou hors de cet alphabet, pour que rien ne soit refusé à l'arrivée. L'unicité porte sur `(canal, externe, personne)` : sur `site` et `essai` l'identifiant de l'événement est donné par l'appelant, et deux visiteurs qui donnent le même ne doivent pas s'avaler.

`auteur` dit qui a écrit : la personne, l'agent, une règle, un humain de l'entreprise ou un envoi programmé. `auteur_ref` est l'identifiant opaque de cet humain. `le` est l'heure d'arrivée à la plateforme, `canal_le` l'heure du canal, `maj_le` celle du dernier changement d'état ; l'ordre du fil est le rang. `genre` dit ce qu'est le message, et `texte_c` existe si et seulement si le genre est `texte` : un message sans texte est gardé sans contenu, et un message supprimé par la personne perd le sien.

Un entrant est rattaché à un tour (`tour`), ou marqué parce qu'il n'en appellera aucun (`marque` : tenu par un humain, coupure, trop vieux, sans texte), ou en attente d'un tour. `messages_attente` ne porte que ces derniers.

Un sortant va de `a_envoyer` à `en_cours`, `envoye`, `remis`, `lu`, ou finit dans un des trois états clos qui disent pourquoi : `retenu`, `refuse`, `incertain`. L'état `incertain` est clos, comme chez le titulaire (`clone/src/titulaire/purges.ts:30`) ; la section 5 dit pourquoi il n'est jamais rejoué. Sur un canal sans API (`site`, `essai`), la transaction de fin de tour écrit le message à l'état `envoye` : il n'entre jamais dans `messages_a_envoyer`.

L'écriture qui met un message en route porte trois conditions : la conversation est à l'état `agent` si le message est de l'agent, la fenêtre est ouverte, aucun autre envoi n'est en route dans la conversation (`messages_en_cours`, tableau des règles). Rejoué : fenêtre fermée, main prise ou autre envoi en route, 0 ligne ; sinon 1.

Un écho peut arriver avant la réponse de l'envoi. Si l'identifiant de l'écho n'est à aucun message, le code le pose sur l'envoi en route de la conversation, par `UPDATE … WHERE id = ? AND etat = 'en_cours' AND externe IS NULL`. La réponse de l'envoi, qui écrit le même identifiant sous la condition `etat = 'en_cours'`, ne change alors plus rien et ne lève rien. Sans ce rattachement, l'écho s'insère comme un message d'humain, et la réponse de l'envoi bute sur l'unicité (rejoué). Un écho sans envoi en route est un sortant d'auteur `humain` sans `auteur_ref`, et passe la conversation à `humain` sans `main_par`. Le schéma ne sépare pas l'écho d'un envoi en route d'un message écrit à la main au même instant : cela tient à ce que l'écho dit de l'application qui a envoyé (section 12).

`tours`. `ref` est l'identifiant repris par le relais et l'enveloppe ; la passerelle n'en reçoit qu'une empreinte, qui ne se garde pas (section 5, « L'observabilité »). `vu` est le rang du dernier entrant vu à l'ouverture ; `cout` est en millionièmes de dollar. Une conversation n'a qu'un tour ouvert : l'ouverture est un `INSERT … ON CONFLICT DO NOTHING RETURNING id`, qui ne rend rien si `tours_ouvert` en porte déjà un. Un tour arrêté par une règle ou un plafond pose sa ligne, close aussitôt. Un tour dont la réponse nommait une route qui n'est pas permise à l'entreprise est clos à l'issue `route_refusee` (E2) : la réponse est jetée, et `route` garde la route dite.

La fin du tour est une écriture sous condition. La réponse n'est gardée que si le tour est encore ouvert, si la conversation est à l'état `agent`, et si aucun entrant n'a un rang supérieur à `vu`. La clôture du tour, le compteur du jour et les signaux sont dans la même transaction. La reprise d'un tour resté ouvert (section 5, tableau des pannes) se compte dans `reprises`.

Les plafonds d'une personne se comptent dans `tours`, par `tours_personne`. Ceux de l'entreprise, en tours, en argent et en envois programmés, se lisent dans `compteurs` : la somme des coûts du jour ne relit pas les tours.

`stops`. Une ligne par pose, qui ne porte qu'une empreinte. Un seul « stop » actif par personne ; une levée garde la ligne, avec l'heure et l'identifiant opaque de qui l'a levée, et une nouvelle pose en écrit une autre : la trace du nouvel accord reste. `source` a sa liste dans le code, `message` et `entreprise`. Le refus posé dans WhatsApp n'arrive pas au Worker (section 5) ; sa source s'ajoutera sans toucher à la table.

`effacements`. La trace d'un effacement (question 6), une ligne par personne effacée. Elle s'écrit en tête de la transaction de l'effacement, depuis la ligne de la personne : rejouée sur une personne déjà effacée, l'écriture ne trouve rien et n'écrit rien. Une personne revenue puis effacée de nouveau garde une seule ligne, à l'heure la plus tardive. À l'arrivée d'un événement, avant toute écriture, l'instance lit la trace de son canal et de son empreinte : un événement que son canal ne date pas d'après l'effacement est refusé, sans rien créer ; daté d'après, il recrée la personne, sous un rang neuf. La lecture se fait à chaque arrivée, que la personne existe ou non : pour une personne revenue, l'unicité de `messages_externe` porte sur son rang neuf et laisserait passer un événement d'avant (rejoué). La trace suit l'empreinte : un événement qui désigne la personne autrement que par l'identifiant effacé ne la trouve pas.

`envois_programmes`. Une clé, un envoi. La même clé avec le même contenu rend l'état gardé ; avec un autre contenu (`empreinte`), l'appel est refusé. L'envoi nomme sa personne par son rang et le compte d'où il part ; `jusqu_a` est l'heure après laquelle il n'a plus de sens. L'état `en_cours` est écrit avant l'appel à Meta, avec l'heure de l'essai (`essai_le`), dans l'écriture qui contrôle le « stop » ; retrouvé au réveil, il devient `incertain` et ne repart pas seul. `clos_le` est l'heure de la clôture ; la purge compte depuis elle et depuis `jusqu_a` (« Les durées et les purges »). `message` lie l'envoi au message écrit, par où arrive son accusé.

Un plafond borne les envois mis en route par jour (E7). Leur compte est l'issue `envoi_programme` de `compteurs`, montée dans la transaction de la mise en route, dont l'écriture porte la condition que le compte du jour soit sous le plafond ; la requête tire elle-même le jour de l'heure de l'essai. Au plafond, une seconde écriture clôt l'envoi à l'état `refuse`, motif `plafond`, sous la condition inverse : elle laisse en attente un envoi qu'un « stop » retient (rejoué). Le plafond est un réglage de la configuration, posé par MEGGA (question 24) : le code le lit dans `config` et le passe aux deux écritures. Le compte ne nomme personne, et l'effacement d'une personne ne le fait pas baisser (rejoué).

`signaux`. Un signal nomme le fait qu'il rapporte par des rangs : la personne, la conversation, le message. La désignation de la personne pour l'entreprise reste chiffrée dans `donnees_c`. Quatre états : `a_remettre`, `remis`, `lu` quand une lecture de la route l'a rendu avant sa remise, `abandonne`. `alerte_le` note, une seule fois, que l'alerte à MEGGA et le texte de repli d'une main à prendre sont partis (section 5, question 16). Un seul `message_recu` attend par conversation. Un seul `message_a_lire` attend par conversation ; une lecture qui accuse son message le clôt dans la même transaction, avant qu'il parte. Un `export_commence` est écrit quand un export part de son premier rang, dans la transaction de cette lecture : il ne nomme ni personne, ni conversation, ni message, et `donnees_c` porte l'identifiant de l'appel et la version de la clé.

`appels_vus`. `le` est l'heure de l'enveloppe de l'appel, pas celle de sa réception : la purge compte depuis elle (« Les durées et les purges »). `id` reste la clé à lui seul : la signature couvre l'identifiant de l'appel avec sa route, sa portée et son destinataire (section 5), et le porteur d'une clé ne connaît pas les identifiants d'appel d'une autre.

`echeances`. La table ne garde que ce qui n'a pas d'autre table : par conversation, l'attente d'un regroupement ; pour l'instance, sous la conversation 0, la fermeture, le renouvellement d'un jeton, la lecture de l'état d'un canal, le passage de nuit. `depuis` garde l'heure de la première pose, d'où se compte le plafond d'une attente repoussée. Une échéance en erreur est replanifiée : `quand` avance, `essais` monte. Les reprises de main, les envois dus et les signaux dus se lisent dans leur table. Le prochain réveil est le plus petit de quatre lectures d'une ligne (`echeances_dues`, `conversations_reprise`, `envois_dus`, `signaux_dus`) : une heure due ne peut donc pas exister sans son réveil.

`compteurs`. Les tours par issue, `route_refusee` comprise, le coût, les refus d'une personne bloquée, les refus du débit par entreprise, les exports commencés, les envois programmés mis en route, écrits dans la transaction du fait compté. Si le contrat d'E3 compte à part le refus d'une enveloppe datée en avance, c'est une issue de plus.

### Les index et les requêtes

Chaque index nommé est pris par le plan d'au moins une requête. Le plan est celui de SQLite 3.54.1, sans statistiques ; il est le même sous 3.54.0.

Quatre règles d'écriture en viennent.

Une lecture par lots trie sur la colonne de son index (`ORDER BY clos_le`, `ORDER BY prochain_le, id`). Triée sur le rang, elle lit toute la table, même quand rien n'est dû. Le prochain signal dû fait exception (E4) : il se choisit d'après ses essais, et chaque remise relit donc tous les signaux dus.

Un journal sans état (les tours clos, les passages, les actes) se purge par ses 500 rangs les plus anciens, dont seuls ceux qui ont l'âge partent. Les rangs croissent avec le temps (`clone/src/titulaire/purges.ts:5-6`) : le lot lit 500 lignes au plus, et aucun index d'âge n'est écrit à chaque ligne.

Le prochain réveil se lit par `SELECT MIN(…)` sur un index partiel : une ligne lue.

Dans la clôture des signaux lus, `+id <= ?` tient le rang hors du choix de l'index. Sans le signe, le plan passe par le rang et lit tous les signaux jusqu'au rang présenté, 100 000 à l'essai ; avec lui, il lit les 60 signaux à remettre de `signaux_dus`. Le dépôt n'emploie pas `INDEXED BY`, et ce plan ne l'emploie pas.

| Base | Index ou clé lue | Usage | Requête | Plan obtenu |
|---|---|---|---|---|
| routage | `canaux_entreprise`, lu en entier, et clé primaire d'`entreprises` | Le routage des webhooks : tous les canaux, chargés une fois par durée de garde | `SELECT c.canal, c.identifiant, e.id, e.zone, e.etat FROM canaux c JOIN entreprises e ON e.id = c.entreprise` | `SCAN c USING COVERING INDEX canaux_entreprise ; SEARCH e USING PRIMARY KEY (id=?)` |
| routage | aucun : `cles` est lue en entier ; clé primaire d'`entreprises` | Le routage des appels : toutes les clés actives et leur portée, chargées une fois par durée de garde | `SELECT k.empreinte, k.portee, e.id, e.zone, e.etat FROM cles k JOIN entreprises e ON e.id = k.entreprise WHERE k.retiree_le IS NULL` | `SCAN k ; SEARCH e USING PRIMARY KEY (id=?)` |
| routage | clé primaire d'`entreprises` | L'administration, l'étape d'un effacement, et l'époque d'un rang | `SELECT zone, etat, avant, epoque, efface_le, efface_etape FROM entreprises WHERE id = ?` | `SEARCH entreprises USING PRIMARY KEY (id=?)` |
| routage | clé primaire d'`entreprises` | Créer une entreprise, à l'état `essai`, rejouable | `INSERT INTO entreprises (id, zone, cree_le) VALUES (?, ?, ?) ON CONFLICT (id) DO NOTHING` | `aucune lecture : l'unicité se contrôle à l'écriture` |
| routage | clé primaire d'`entreprises` | Ouvrir, rejouable | `UPDATE entreprises SET etat = 'ouvert' WHERE id = ? AND etat = 'essai'` | `SEARCH entreprises USING PRIMARY KEY (id=?)` |
| routage | clé primaire d'`entreprises` | Couper, rejouable | `UPDATE entreprises SET avant = etat, etat = 'coupe' WHERE id = ? AND etat IN ('essai', 'ouvert')` | `SEARCH entreprises USING PRIMARY KEY (id=?)` |
| routage | clé primaire d'`entreprises` | Relancer, rejouable | `UPDATE entreprises SET etat = avant, avant = NULL WHERE id = ? AND etat = 'coupe'` | `SEARCH entreprises USING PRIMARY KEY (id=?)` |
| routage | clé primaire d'`entreprises` | L'effacement d'une entreprise coupée, dernière écriture du lot | `UPDATE entreprises SET etat = 'efface', avant = NULL, efface_le = ?, efface_etape = 'garde' WHERE id = ? AND etat = 'coupe'` | `SEARCH entreprises USING PRIMARY KEY (id=?)` |
| routage | clé primaire d'`entreprises` | L'étape `instance`, notée une durée de garde après l'effacement, avant de vider l'instance | `UPDATE entreprises SET efface_etape = 'instance' WHERE id = ? AND etat = 'efface' AND efface_etape = 'garde' AND efface_le <= ?` | `SEARCH entreprises USING PRIMARY KEY (id=?)` |
| routage | clé primaire d'`entreprises` | L'étape `listes`, notée une fois l'instance vidée | `UPDATE entreprises SET efface_etape = 'listes' WHERE id = ? AND etat = 'efface' AND efface_etape = 'instance'` | `SEARCH entreprises USING PRIMARY KEY (id=?)` |
| routage | clé primaire d'`entreprises` | La fin de l'effacement, dans le lot de l'acte qui dit les deux listes de MEGGA vidées | `UPDATE entreprises SET efface_etape = NULL WHERE id = ? AND etat = 'efface' AND efface_etape = 'listes'` | `SEARCH entreprises USING PRIMARY KEY (id=?)` |
| routage | aucun : la table est lue en entier | Les effacements à finir, pour les reprendre et pour l'alerte | `SELECT id, zone, efface_le, efface_etape FROM entreprises WHERE efface_etape IS NOT NULL` | `SCAN entreprises` |
| routage | aucun : la table est lue en entier | Le passage planifié, qui réveille chaque entreprise | `SELECT id, zone FROM entreprises WHERE etat <> 'efface'` | `SCAN entreprises` |
| routage | clé primaire de `canaux` | Ajouter un canal, rejouable | `INSERT INTO canaux (canal, identifiant, entreprise, cree_le) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING` | `aucune lecture : l'unicité se contrôle à l'écriture` |
| routage | clé primaire de `canaux` | Retirer un canal de son entreprise, rejouable | `DELETE FROM canaux WHERE canal = ? AND identifiant = ? AND entreprise = ?` | `SEARCH canaux USING PRIMARY KEY (canal=? AND identifiant=?)` |
| routage | `canaux_entreprise` | Les canaux d'une entreprise, pour l'administration | `SELECT canal, identifiant FROM canaux WHERE entreprise = ?` | `SEARCH canaux USING COVERING INDEX canaux_entreprise (entreprise=?)` |
| routage | `canaux_entreprise`, clé primaire d'`entreprises` | L'effacement d'une entreprise coupée, dans son lot | `DELETE FROM canaux WHERE entreprise = ?1 AND (SELECT etat FROM entreprises WHERE id = ?1) = 'coupe'` | `SEARCH canaux USING INDEX canaux_entreprise (entreprise=?) ; SCALAR SUBQUERY 1 ; SEARCH entreprises USING PRIMARY KEY (id=?)` |
| routage | `cles_version` | L'émission d'une version, qui compte les clés actives de sa portée | `INSERT INTO cles (empreinte, entreprise, portee, version, cree_le) SELECT ?1, ?2, ?3, ?4, ?5 WHERE (SELECT COUNT(*) FROM cles WHERE entreprise = ?2 AND portee = ?3 AND retiree_le IS NULL) < 2 ON CONFLICT DO NOTHING` | `SCAN CONSTANT ROW ; SCALAR SUBQUERY 1 ; SEARCH cles USING INDEX cles_version (entreprise=? AND portee=?)` |
| routage | `cles_version` | Les versions actives d'une entreprise, par portée, pour l'administration et pour le lot du retour | `SELECT portee, version, cree_le FROM cles WHERE entreprise = ? AND retiree_le IS NULL` | `SEARCH cles USING INDEX cles_version (entreprise=?)` |
| routage | `cles_version` | Le retrait d'une version d'une portée | `UPDATE cles SET retiree_le = ? WHERE entreprise = ? AND portee = ? AND version = ? AND retiree_le IS NULL` | `SEARCH cles USING INDEX cles_version (entreprise=? AND portee=? AND version=?)` |
| routage | `cles_version`, clé primaire d'`entreprises` | L'effacement d'une entreprise coupée, dans son lot | `DELETE FROM cles WHERE entreprise = ?1 AND (SELECT etat FROM entreprises WHERE id = ?1) = 'coupe'` | `SEARCH cles USING INDEX cles_version (entreprise=?) ; SCALAR SUBQUERY 1 ; SEARCH entreprises USING PRIMARY KEY (id=?)` |
| routage | clé primaire de `mesures` | La poussée de nuit, qui ne fait que monter | `INSERT INTO mesures (jour, entreprise, canal, issue, n) VALUES (?, ?, ?, ?, ?) ON CONFLICT (jour, entreprise, canal, issue) DO UPDATE SET n = MAX(n, excluded.n)` | `aucune lecture : l'unicité se contrôle à l'écriture` |
| routage | clé primaire de `mesures` | Le relevé d'un jour, l'alerte | `SELECT entreprise, canal, issue, n FROM mesures WHERE jour = ?` | `SEARCH mesures USING PRIMARY KEY (jour=?)` |
| routage | clé primaire de `mesures` | Le jour d'une entreprise | `SELECT canal, issue, n FROM mesures WHERE jour = ? AND entreprise = ?` | `SEARCH mesures USING PRIMARY KEY (jour=? AND entreprise=?)` |
| routage | clé primaire de `mesures` | La purge | `DELETE FROM mesures WHERE (jour, entreprise, canal, issue) IN (SELECT jour, entreprise, canal, issue FROM mesures WHERE jour < ? ORDER BY jour LIMIT 500)` | `SEARCH mesures USING PRIMARY KEY (jour=? AND entreprise=? AND canal=? AND issue=?) ; LIST SUBQUERY 2 ; SEARCH mesures USING PRIMARY KEY (jour<?)` |
| routage | clé primaire de `refus_porte` | Le compte des refus, écrit par lots | `INSERT INTO refus_porte (jour, motif, n) VALUES (?, ?, ?) ON CONFLICT (jour, motif) DO UPDATE SET n = n + excluded.n` | `aucune lecture : l'unicité se contrôle à l'écriture` |
| routage | clé primaire de `refus_porte` | L'alerte | `SELECT motif, n FROM refus_porte WHERE jour = ?` | `SEARCH refus_porte USING PRIMARY KEY (jour=?)` |
| routage | clé primaire de `refus_porte` | La purge | `DELETE FROM refus_porte WHERE jour < ?` | `SEARCH refus_porte USING PRIMARY KEY (jour<?)` |
| routage | `actes_entreprise` | Le journal d'une entreprise | `SELECT acte, operateur, portee, le FROM actes WHERE entreprise = ? ORDER BY id DESC LIMIT ?` | `SEARCH actes USING INDEX actes_entreprise (entreprise=?)` |
| routage | aucun | L'acte d'une route d'administration, dans son lot, avec son opérateur et, pour une clé, sa portée | `INSERT INTO actes (entreprise, acte, operateur, portee, le) VALUES (?, ?, ?, ?, ?)` | `aucune lecture` |
| routage | clé primaire d'`entreprises` | L'acte d'une étape de l'effacement, écrit seulement à l'état et à l'étape que son lot exige | `INSERT INTO actes (entreprise, acte, operateur, le) SELECT id, ?2, ?3, ?4 FROM entreprises WHERE id = ?1 AND etat = ?5 AND efface_etape IS ?6` | `SEARCH entreprises USING PRIMARY KEY (id=?)` |
| routage | rang d'`actes` | La purge, par les 500 rangs les plus anciens | `DELETE FROM actes WHERE id IN (SELECT id FROM actes ORDER BY id LIMIT 500) AND le < ?` | `SEARCH actes USING INTEGER PRIMARY KEY (rowid=?) ; LIST SUBQUERY 1 ; SCAN actes` |
| instance | clé primaire de `reglages` | La marque de coupure, l'époque, relues à l'entrée de l'alarme et de chaque route | `SELECT valeur FROM reglages WHERE cle = ?` | `SEARCH reglages USING PRIMARY KEY (cle=?)` |
| instance | clé primaire de `config` | La configuration en service | `SELECT version, contenu_c FROM config WHERE version = (SELECT MAX(version) FROM config)` | `SEARCH config USING INTEGER PRIMARY KEY (rowid=?) ; SCALAR SUBQUERY 1 ; SEARCH config` |
| instance | clé primaire de `cles_echange` | Les secrets d'un sens et d'une portée | `SELECT version, secret_c, cle_c FROM cles_echange WHERE sens = ? AND portee = ? ORDER BY version DESC` | `SEARCH cles_echange USING PRIMARY KEY (sens=? AND portee=?)` |
| instance | clé primaire de `comptes_canal` | Le compte d'un webhook, son jeton | `SELECT jeton_c, jeton_expire_le, etat FROM comptes_canal WHERE canal = ? AND compte = ?` | `SEARCH comptes_canal USING PRIMARY KEY (canal=? AND compte=?)` |
| instance | aucun : la table a une ligne par compte | Les jetons à renouveler, les états à relire, la nuit | `SELECT canal, compte, jeton_expire_le, etat, lu_le FROM comptes_canal` | `SCAN comptes_canal` |
| instance | clé primaire de `modeles_canal` | L'état d'un modèle, dans le contrôle d'un envoi programmé | `SELECT etat, lu_le FROM modeles_canal WHERE canal = ? AND compte = ? AND nom = ? AND langue = ?` | `SEARCH modeles_canal USING PRIMARY KEY (canal=? AND compte=? AND nom=? AND langue=?)` |
| instance | clé primaire de `modeles_canal` | Un modèle lu chez Meta | `INSERT INTO modeles_canal (canal, compte, nom, langue, categorie, etat, lu_le) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (canal, compte, nom, langue) DO UPDATE SET categorie = excluded.categorie, etat = excluded.etat, lu_le = excluded.lu_le` | `aucune lecture : l'unicité se contrôle à l'écriture` |
| instance | clé primaire de `modeles_canal` | Les modèles que la dernière lecture complète n'a pas revus | `DELETE FROM modeles_canal WHERE canal = ? AND compte = ? AND lu_le < ?` | `SEARCH modeles_canal USING PRIMARY KEY (canal=? AND compte=?)` |
| instance | clé primaire de `serveurs` | L'accord de MEGGA, qui nomme l'empreinte vue : dernière écriture de sa transaction | `UPDATE serveurs SET empreinte = attente, attente = NULL, ajouts = 0, etat = 'actif', maj_le = ? WHERE role = ? AND attente = ?` | `SEARCH serveurs USING PRIMARY KEY (role=?)` |
| instance | clé primaire de `serveurs` | L'état d'un serveur, relu avant chaque appel de geste | `SELECT etat, empreinte, attente, ajouts, echecs, repos_jusqu_a FROM serveurs WHERE role = ?` | `SEARCH serveurs USING PRIMARY KEY (role=?)` |
| instance | clé primaire de `serveur_outils` | La liste figée d'un rôle, à comparer à celle que le serveur annonce | `SELECT geste, outil_c FROM serveur_outils WHERE role = ? AND liste = 'gardee'` | `SEARCH serveur_outils USING PRIMARY KEY (role=? AND liste=?)` |
| instance | clé primaire de `serveur_outils` | Les gestes servis d'un rôle : les lectures que MEGGA a nommées | `SELECT geste, outil_c FROM serveur_outils WHERE role = ? AND liste = 'gardee' AND lecture = 1` | `SEARCH serveur_outils USING PRIMARY KEY (role=? AND liste=?)` |
| instance | clé primaire de `serveur_outils` | Le geste que le modèle appelle, retrouvé par le rôle et le nom que porte son outil, s'il est une lecture nommée | `SELECT outil_c FROM serveur_outils WHERE role = ? AND liste = 'gardee' AND geste = ? AND lecture = 1` | `SEARCH serveur_outils USING PRIMARY KEY (role=? AND liste=? AND geste=?)` |
| instance | clé primaire de `serveur_outils`, clé primaire de `serveurs` | L'accord retire la liste figée d'avant, sous l'empreinte vue | `DELETE FROM serveur_outils WHERE role = ?1 AND liste = 'gardee' AND (SELECT attente FROM serveurs WHERE role = ?1) = ?2` | `SEARCH serveur_outils USING PRIMARY KEY (role=? AND liste=?) ; SCALAR SUBQUERY 1 ; SEARCH serveurs USING PRIMARY KEY (role=?)` |
| instance | clé primaire de `serveur_outils`, clé primaire de `serveurs` | L'accord fige la liste annoncée, sous l'empreinte vue | `UPDATE serveur_outils SET liste = 'gardee' WHERE role = ?1 AND liste = 'attente' AND (SELECT attente FROM serveurs WHERE role = ?1) = ?2` | `SEARCH serveur_outils USING PRIMARY KEY (role=? AND liste=?) ; SCALAR SUBQUERY 1 ; SEARCH serveurs USING PRIMARY KEY (role=?)` |
| instance | clé primaire de `serveur_outils`, clé primaire de `serveurs` | L'accord nomme une lecture, geste par geste, sous l'empreinte vue | `UPDATE serveur_outils SET lecture = 1 WHERE role = ?1 AND liste = 'gardee' AND geste = ?2 AND (SELECT attente FROM serveurs WHERE role = ?1) = ?3` | `SEARCH serveur_outils USING PRIMARY KEY (role=? AND liste=? AND geste=?) ; SCALAR SUBQUERY 1 ; SEARCH serveurs USING PRIMARY KEY (role=?)` |
| instance | `personnes_identifiant` | La personne d'un message, à chaque arrivée ; sous la portée `site` et sur la route d'essai, le canal est celui de la route | `SELECT id, role FROM personnes WHERE canal = ? AND identifiant_e = ?` | `SEARCH personnes USING INDEX personnes_identifiant (canal=? AND identifiant_e=?)` |
| instance | rang de `personnes` | Le nom de profil d'une personne, déclaré valeur connue à l'ouverture du tour | `SELECT nom_c FROM personnes WHERE id = ?` | `SEARCH personnes USING INTEGER PRIMARY KEY (rowid=?)` |
| instance | `personnes_identifiant` | La personne d'un premier message ou d'un envoi programmé reçu, au rôle `visiteur`, rejouable | `INSERT INTO personnes (canal, identifiant_e, identifiant_c, cree_le) VALUES (?, ?, ?, ?) ON CONFLICT (canal, identifiant_e) DO NOTHING` | `aucune lecture : l'unicité se contrôle à l'écriture` |
| instance | `personnes_identifiant` | La déclaration d'un numéro d'équipe, avant son premier message ; elle laisse un numéro bloqué | `INSERT INTO personnes (canal, identifiant_e, identifiant_c, role, cree_le) VALUES (?, ?, ?, ?, ?) ON CONFLICT (canal, identifiant_e) DO UPDATE SET role = excluded.role WHERE personnes.role <> 'bloque'` | `aucune lecture : l'unicité se contrôle à l'écriture` |
| instance | `personnes_identifiant` | Le retrait d'un rôle d'équipe | `UPDATE personnes SET role = 'visiteur' WHERE canal = ? AND identifiant_e = ? AND role NOT IN ('visiteur', 'bloque')` | `SEARCH personnes USING INDEX personnes_identifiant (canal=? AND identifiant_e=?)` |
| instance | rang de `personnes` | Bloquer une personne, rejouable | `UPDATE personnes SET role = 'bloque' WHERE id = ? AND role = 'visiteur'` | `SEARCH personnes USING INTEGER PRIMARY KEY (rowid=?)` |
| instance | rang de `personnes` | Débloquer une personne, rejouable | `UPDATE personnes SET role = 'visiteur' WHERE id = ? AND role = 'bloque'` | `SEARCH personnes USING INTEGER PRIMARY KEY (rowid=?)` |
| instance | clé primaire d'`effacements`, rang de `personnes` | La trace d'un effacement, première écriture de sa transaction | `INSERT INTO effacements (canal, identifiant_e, le) SELECT canal, identifiant_e, ?2 FROM personnes WHERE id = ?1 ON CONFLICT (canal, identifiant_e) DO UPDATE SET le = MAX(le, excluded.le)` | `SEARCH personnes USING INTEGER PRIMARY KEY (rowid=?)` |
| instance | clé primaire d'`effacements` | La trace d'un effacement, lue à l'arrivée d'un événement avant toute écriture : une ligne, et l'événement est refusé | `SELECT le FROM effacements WHERE canal = ? AND identifiant_e = ? AND le >= ?` | `SEARCH effacements USING PRIMARY KEY (canal=? AND identifiant_e=?)` |
| instance | `effacements_age` | La purge des traces d'un canal, comptée depuis l'heure de l'effacement | `DELETE FROM effacements WHERE (canal, identifiant_e) IN (SELECT canal, identifiant_e FROM effacements WHERE canal = ?1 AND le < ?2 ORDER BY le LIMIT 500)` | `SEARCH effacements USING PRIMARY KEY (canal=? AND identifiant_e=?) ; LIST SUBQUERY 2 ; SEARCH effacements USING COVERING INDEX effacements_age (canal=? AND le<?)` |
| instance | rang de `personnes` | L'effacement d'une personne, dernière écriture | `DELETE FROM personnes WHERE id = ?` | `SEARCH personnes USING INTEGER PRIMARY KEY (rowid=?)` |
| instance | `conversations_ouverte` | La conversation ouverte d'une personne sur un compte | `SELECT id, etat FROM conversations WHERE personne = ? AND compte = ? AND etat <> 'close'` | `SEARCH conversations USING INDEX conversations_ouverte (personne=? AND compte=?)` |
| instance | rang de `conversations` | La prise de main, sous condition ; chaque changement d'état a cette forme | `UPDATE conversations SET etat = 'humain', main_raison = ?, main_par = ?, main_le = ?, reprise_le = ? WHERE id = ? AND etat IN ('agent', 'a_repondre')` | `SEARCH conversations USING INTEGER PRIMARY KEY (rowid=?)` |
| instance | rang de `conversations` | Un message arrivé pendant une coupure passe la main, dans l'écriture d'arrivée | `UPDATE conversations SET etat = 'a_repondre', main_raison = 'coupure', main_le = ? WHERE id = ? AND etat = 'agent'` | `SEARCH conversations USING INTEGER PRIMARY KEY (rowid=?)` |
| instance | `conversations_personne` | L'historique d'une personne | `SELECT id, etat, main_raison, main_par, ouverte_le, dernier_le, close_le FROM conversations WHERE personne = ? ORDER BY id DESC` | `SEARCH conversations USING INDEX conversations_personne (personne=?)` |
| instance | `conversations_personne` | L'effacement d'une personne, avant sa ligne | `DELETE FROM conversations WHERE personne = ?` | `SEARCH conversations USING INDEX conversations_personne (personne=?)` |
| instance | `conversations_file` | La file « à répondre », et celle des conversations qu'un humain tient, page par page | `SELECT id, personne, main_raison, main_par, main_le, dernier_le FROM conversations WHERE etat = ? AND (dernier_le, id) < (?, ?) ORDER BY dernier_le DESC, id DESC LIMIT ?` | `SEARCH conversations USING INDEX conversations_file (etat=? AND dernier_le<?)` |
| instance | `conversations_file` | La fermeture, par lots ; une main prise jusqu'à une heure à venir reste | `SELECT id, etat FROM conversations WHERE etat IN ('agent', 'humain') AND dernier_le < ? AND (reprise_le IS NULL OR reprise_le <= ?) AND NOT EXISTS (SELECT 1 FROM tours WHERE conversation = conversations.id AND clos_le IS NULL) AND NOT EXISTS (SELECT 1 FROM messages WHERE conversation = conversations.id AND etat = 'a_envoyer') AND NOT EXISTS (SELECT 1 FROM messages WHERE conversation = conversations.id AND etat = 'en_cours') AND NOT EXISTS (SELECT 1 FROM echeances WHERE conversation = conversations.id) LIMIT 500` | `SEARCH conversations USING INDEX conversations_file (etat=? AND dernier_le<?) ; CORRELATED SCALAR SUBQUERY 1 ; SEARCH tours USING INDEX tours_ouvert (conversation=?) ; CORRELATED SCALAR SUBQUERY 2 ; SEARCH messages USING COVERING INDEX messages_a_envoyer (conversation=?) ; CORRELATED SCALAR SUBQUERY 3 ; SEARCH messages USING COVERING INDEX messages_en_cours (conversation=?) ; CORRELATED SCALAR SUBQUERY 4 ; SEARCH echeances USING PRIMARY KEY (conversation=?)` |
| instance | rang de `conversations` | La fermeture d'une conversation du lot, qui vide ses valeurs détectées | `UPDATE conversations SET etat = 'close', close_le = ?, main_raison = NULL, main_par = NULL, main_le = NULL, reprise_le = NULL, detectes_c = NULL WHERE id = ? AND etat = ? AND dernier_le < ? AND (reprise_le IS NULL OR reprise_le <= ?)` | `SEARCH conversations USING INTEGER PRIMARY KEY (rowid=?)` |
| instance | rang de `conversations` | Les valeurs détectées d'une conversation, lues à l'ouverture du tour | `SELECT detectes_c FROM conversations WHERE id = ?` | `SEARCH conversations USING INTEGER PRIMARY KEY (rowid=?)` |
| instance | rang de `conversations`, `messages_supprimes` | Les valeurs détectées, gardées à la clôture du tour si aucun message n'a été supprimé depuis son ouverture | `UPDATE conversations SET detectes_c = ?1 WHERE id = ?2 AND etat <> 'close' AND NOT EXISTS (SELECT 1 FROM messages WHERE conversation = ?2 AND genre = 'supprime' AND maj_le >= ?3)` | `SEARCH conversations USING INTEGER PRIMARY KEY (rowid=?) ; SCALAR SUBQUERY 1 ; SEARCH messages USING COVERING INDEX messages_supprimes (conversation=? AND maj_le>?)` |
| instance | rang de `conversations` | Un message supprimé vide les valeurs détectées de sa conversation, dans la même transaction | `UPDATE conversations SET detectes_c = NULL WHERE id = ?` | `SEARCH conversations USING INTEGER PRIMARY KEY (rowid=?)` |
| instance | `conversations_reprise` | Les mains à reprendre, par l'alarme | `SELECT id FROM conversations WHERE reprise_le <= ? ORDER BY reprise_le LIMIT ?` | `SEARCH conversations USING COVERING INDEX conversations_reprise (reprise_le<?)` |
| instance | `conversations_reprise` | Le prochain réveil | `SELECT MIN(reprise_le) FROM conversations WHERE reprise_le IS NOT NULL` | `SEARCH conversations USING COVERING INDEX conversations_reprise (reprise_le>?)` |
| instance | `conversations_closes` | La purge des conversations | `SELECT id, personne FROM conversations WHERE close_le < ? ORDER BY close_le LIMIT ?` | `SEARCH conversations USING INDEX conversations_closes (close_le<?)` |
| instance | rang de `conversations` | La purge d'une conversation close, après ses messages | `DELETE FROM conversations WHERE id = ? AND etat = 'close'` | `SEARCH conversations USING INTEGER PRIMARY KEY (rowid=?)` |
| instance | `conversations_personne`, `envois_personne` | La purge d'une personne sans conversation ni envoi, rejouable | `DELETE FROM personnes WHERE id = ? AND role = 'visiteur' AND NOT EXISTS (SELECT 1 FROM conversations WHERE personne = personnes.id) AND NOT EXISTS (SELECT 1 FROM envois_programmes WHERE personne = personnes.id)` | `SEARCH personnes USING INTEGER PRIMARY KEY (rowid=?) ; CORRELATED SCALAR SUBQUERY 1 ; SEARCH conversations USING COVERING INDEX conversations_personne (personne=?) ; CORRELATED SCALAR SUBQUERY 2 ; SEARCH envois_programmes USING COVERING INDEX envois_personne (personne=?)` |
| instance | `passages_conversation` | Le dernier passage de main d'une conversation | `SELECT le FROM passages WHERE conversation = ? ORDER BY id DESC LIMIT 1` | `SEARCH passages USING INDEX passages_conversation (conversation=?)` |
| instance | `passages_conversation` | La dernière remise de la main à l'agent | `SELECT le FROM passages WHERE conversation = ? AND vers = 'agent' ORDER BY id DESC LIMIT 1` | `SEARCH passages USING INDEX passages_conversation (conversation=?)` |
| instance | `passages_conversation`, `conversations_personne` | L'effacement d'une personne | `DELETE FROM passages WHERE conversation IN (SELECT id FROM conversations WHERE personne = ?)` | `SEARCH passages USING COVERING INDEX passages_conversation (conversation=?) ; LIST SUBQUERY 1 ; SEARCH conversations USING COVERING INDEX conversations_personne (personne=?)` |
| instance | rang de `passages` | La purge, par les 500 rangs les plus anciens | `DELETE FROM passages WHERE id IN (SELECT id FROM passages ORDER BY id LIMIT 500) AND le < ?` | `SEARCH passages USING INTEGER PRIMARY KEY (rowid=?) ; LIST SUBQUERY 1 ; SCAN passages` |
| instance | `messages_fil` | Le fil d'une conversation depuis un rang | `SELECT id, sens, auteur, genre, texte_c, etat, le FROM messages WHERE conversation = ? AND id > ? ORDER BY id LIMIT ?` | `SEARCH messages USING INDEX messages_fil (conversation=? AND rowid>?)` |
| instance | `messages_fil` | Le fil en remontant | `SELECT id, sens, auteur, genre, texte_c, etat, le FROM messages WHERE conversation = ? AND id < ? ORDER BY id DESC LIMIT ?` | `SEARCH messages USING INDEX messages_fil (conversation=? AND rowid<?)` |
| instance | `messages_fil` | Les derniers messages d'une conversation que l'agent ne tient pas, pour borner ceux restés sans réponse | `SELECT etat FROM messages WHERE conversation = ? ORDER BY id DESC LIMIT ?` | `SEARCH messages USING INDEX messages_fil (conversation=?)` |
| instance | `conversations_personne`, `messages_fil` | La lecture du site depuis un rang | `SELECT m.id, m.auteur, m.genre, m.texte_c, m.le FROM conversations c JOIN messages m ON m.conversation = c.id WHERE c.personne = ? AND m.id > ? AND m.sens = 'sortant' AND m.etat IN ('envoye', 'remis', 'lu') ORDER BY m.id LIMIT ?` | `SEARCH c USING COVERING INDEX conversations_personne (personne=?) ; SEARCH m USING INDEX messages_fil (conversation=? AND rowid>?) ; USE TEMP B-TREE FOR ORDER BY` |
| instance | `conversations_personne`, `messages_fil` | Le plus grand message lisible jusqu'au rang que le site présente | `SELECT MAX(m.id) AS dernier FROM conversations c JOIN messages m ON m.conversation = c.id WHERE c.personne = ? AND m.id > ? AND m.id <= ? AND m.sens = 'sortant' AND m.etat IN ('envoye', 'remis', 'lu')` | `SEARCH c USING COVERING INDEX conversations_personne (personne=?) ; SEARCH m USING INDEX messages_fil (conversation=? AND rowid>? AND rowid<?)` |
| instance | `conversations_personne`, `messages_fil` | L'accusé par le rang, entre le rang gardé et le rang présenté | `UPDATE messages SET etat = 'remis', maj_le = ? WHERE conversation IN (SELECT id FROM conversations WHERE personne = ?) AND id > ? AND id <= ? AND sens = 'sortant' AND etat = 'envoye'` | `SEARCH messages USING INDEX messages_fil (conversation=? AND rowid>? AND rowid<?) ; LIST SUBQUERY 1 ; SEARCH conversations USING COVERING INDEX conversations_personne (personne=?)` |
| instance | `messages_fil` | La fin du tour, sous condition | `INSERT INTO messages (conversation, personne, canal, sens, auteur, genre, texte_c, etat, tour, le) SELECT ?1, ?2, ?3, 'sortant', 'agent', 'texte', ?4, 'a_envoyer', ?5, ?6 WHERE (SELECT etat FROM conversations WHERE id = ?1) = 'agent' AND EXISTS (SELECT 1 FROM tours WHERE id = ?5 AND clos_le IS NULL) AND NOT EXISTS (SELECT 1 FROM messages WHERE conversation = ?1 AND sens = 'entrant' AND id > ?7) RETURNING id` | `SEARCH tours EXISTS USING INTEGER PRIMARY KEY (rowid=?) ; SCALAR SUBQUERY 1 ; SEARCH conversations USING INTEGER PRIMARY KEY (rowid=?) ; SCALAR SUBQUERY 3 ; SEARCH messages USING INDEX messages_fil (conversation=? AND rowid>?)` |
| instance | `messages_fil` | La purge des messages d'une conversation close | `DELETE FROM messages WHERE id IN (SELECT id FROM messages WHERE conversation = ? LIMIT 500)` | `SEARCH messages USING INTEGER PRIMARY KEY (rowid=?) ; LIST SUBQUERY 1 ; SEARCH messages USING COVERING INDEX messages_fil (conversation=?)` |
| instance | `messages_fil`, `conversations_personne` | L'effacement d'une personne | `DELETE FROM messages WHERE conversation IN (SELECT id FROM conversations WHERE personne = ?)` | `SEARCH messages USING COVERING INDEX messages_fil (conversation=?) ; LIST SUBQUERY 1 ; SEARCH conversations USING COVERING INDEX conversations_personne (personne=?)` |
| instance | `messages_externe` | L'arrivée d'un message, qu'une relivraison ne double pas | `INSERT INTO messages (conversation, personne, canal, sens, auteur, genre, externe, texte_c, etat, marque, le, canal_le) VALUES (?, ?, ?, 'entrant', 'personne', ?, ?, ?, 'recu', ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id` | `aucune lecture : l'unicité se contrôle à l'écriture` |
| instance | `messages_externe` | Un message que le site présente de nouveau | `SELECT id, texte_c FROM messages WHERE canal = ? AND externe = ? AND personne = ?` | `SEARCH messages USING INDEX messages_externe (canal=? AND externe=? AND personne=?)` |
| instance | `messages_externe` | Un message supprimé par la personne perd son texte, une seule fois, et rend sa conversation | `UPDATE messages SET texte_c = NULL, genre = 'supprime', maj_le = ? WHERE canal = ? AND externe = ? AND personne = ? AND sens = 'entrant' AND genre <> 'supprime' RETURNING conversation` | `SEARCH messages USING INDEX messages_externe (canal=? AND externe=? AND personne=?)` |
| instance | `messages_externe` | L'accusé d'un canal de Meta | `UPDATE messages SET etat = ?1, maj_le = ?2 WHERE canal = ?3 AND externe = ?4 AND ((?1 = 'remis' AND etat = 'envoye') OR (?1 = 'lu' AND etat IN ('envoye', 'remis')))` | `SEARCH messages USING INDEX messages_externe (canal=? AND externe=?)` |
| instance | `messages_externe` | L'identifiant d'un écho est-il déjà celui d'un message | `SELECT id, etat, auteur FROM messages WHERE canal = ? AND externe = ? AND personne = ?` | `SEARCH messages USING INDEX messages_externe (canal=? AND externe=? AND personne=?)` |
| instance | rang de `conversations`, rang de `personnes` | Ce qui empêche un humain de répondre, avant le chiffrement et dans l'écriture | `SELECT c.personne, c.etat, c.entrant_le, c.reprise_le, p.canal, p.role FROM conversations c JOIN personnes p ON p.id = c.personne WHERE c.id = ?` | `SEARCH c USING INTEGER PRIMARY KEY (rowid=?) ; SEARCH p USING INTEGER PRIMARY KEY (rowid=?)` |
| instance | `messages_rejeu` | La réponse d'un humain | `INSERT INTO messages (conversation, personne, canal, sens, auteur, auteur_ref, texte_c, etat, le, rejeu) VALUES (?, ?, ?, 'sortant', 'humain', ?, ?, 'a_envoyer', ?, ?) RETURNING id` | `aucune lecture : l'unicité se contrôle à l'écriture` |
| instance | `messages_rejeu` | Une réponse de l'équipe déjà gardée sous sa clé | `SELECT id, auteur_ref, texte_c, etat FROM messages WHERE conversation = ? AND rejeu = ?` | `SEARCH messages USING INDEX messages_rejeu (conversation=? AND rejeu=?)` |
| instance | `messages_attente` | Les entrants qui attendent un tour | `SELECT id FROM messages WHERE conversation = ? AND etat = 'recu' AND tour IS NULL AND marque IS NULL` | `SEARCH messages USING INDEX messages_attente (conversation=?)` |
| instance | `messages_attente` | Leur rattachement au tour | `UPDATE messages SET tour = ? WHERE conversation = ? AND etat = 'recu' AND tour IS NULL AND marque IS NULL` | `SEARCH messages USING INDEX messages_attente (conversation=?)` |
| instance | `messages_a_envoyer` | Les réponses à envoyer | `SELECT id, conversation FROM messages WHERE etat = 'a_envoyer' ORDER BY conversation, id LIMIT ?` | `SCAN messages USING COVERING INDEX messages_a_envoyer` |
| instance | `messages_a_envoyer` | La prise de main retient les réponses de l'agent | `UPDATE messages SET etat = 'retenu', motif = 'main_prise', maj_le = ? WHERE conversation = ? AND auteur = 'agent' AND etat = 'a_envoyer'` | `SEARCH messages USING INDEX messages_a_envoyer (conversation=?)` |
| instance | `messages_en_cours` | La mise en route d'un envoi, avant l'appel au canal | `UPDATE messages SET etat = 'en_cours', maj_le = ?1 WHERE id = ?2 AND etat = 'a_envoyer' AND (auteur <> 'agent' OR (SELECT etat FROM conversations WHERE id = messages.conversation) = 'agent') AND (SELECT entrant_le FROM conversations WHERE id = messages.conversation) >= ?3 AND NOT EXISTS (SELECT 1 FROM messages e WHERE e.conversation = messages.conversation AND e.etat = 'en_cours')` | `SEARCH messages USING INTEGER PRIMARY KEY (rowid=?) ; CORRELATED SCALAR SUBQUERY 1 ; SEARCH conversations USING INTEGER PRIMARY KEY (rowid=?) ; CORRELATED SCALAR SUBQUERY 2 ; SEARCH conversations USING INTEGER PRIMARY KEY (rowid=?) ; CORRELATED SCALAR SUBQUERY 3 ; SEARCH e USING COVERING INDEX messages_en_cours (conversation=?)` |
| instance | `messages_en_cours` | L'envoi en route d'une conversation, pour un écho | `SELECT id FROM messages WHERE conversation = ? AND etat = 'en_cours'` | `SEARCH messages USING COVERING INDEX messages_en_cours (conversation=?)` |
| instance | `messages_en_cours` | Les envois coupés en route | `SELECT id, conversation FROM messages WHERE etat = 'en_cours' AND maj_le < ?` | `SCAN messages USING INDEX messages_en_cours` |
| instance | rang de `messages` | L'export, page par page ; de même pour chaque table à rang | `SELECT id, conversation, sens, auteur, auteur_ref, regle, genre, texte_c, etat, motif, marque, tour, le, canal_le FROM messages WHERE id > ? ORDER BY id LIMIT ?` | `SEARCH messages USING INTEGER PRIMARY KEY (rowid>?)` |
| instance | rang de `conversations` | L'export des conversations, sans leurs valeurs détectées | `SELECT id, personne, compte, etat, main_raison, main_par, main_le, ouverte_le, entrant_le, dernier_le, close_le FROM conversations WHERE id > ? ORDER BY id LIMIT ?` | `SEARCH conversations USING INTEGER PRIMARY KEY (rowid>?)` |
| instance | `tours_ouvert` | Le tour ouvert d'une conversation | `SELECT id, ouvert_le, reprises FROM tours WHERE conversation = ? AND clos_le IS NULL` | `SEARCH tours USING INDEX tours_ouvert (conversation=?)` |
| instance | `tours_ouvert` | L'ouverture d'un tour, refusée si un autre est ouvert | `INSERT INTO tours (ref, conversation, personne, vu, ouvert_le) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id` | `aucune lecture : l'unicité se contrôle à l'écriture` |
| instance | rang de `tours` | La clôture d'un tour, dans la transaction de sa fin | `UPDATE tours SET clos_le = ?, issue = ?, route = ?, cout = ? WHERE id = ? AND clos_le IS NULL` | `SEARCH tours USING INTEGER PRIMARY KEY (rowid=?)` |
| instance | `tours_ouvert` | Les tours restés ouverts | `SELECT id, conversation FROM tours WHERE clos_le IS NULL AND ouvert_le < ?` | `SCAN tours USING INDEX tours_ouvert` |
| instance | `tours_personne` | Le plafond de tours d'une personne | `SELECT COUNT(*) FROM tours WHERE personne = ? AND ouvert_le > ?` | `SEARCH tours USING COVERING INDEX tours_personne (personne=? AND ouvert_le>?)` |
| instance | `tours_personne` | L'effacement d'une personne | `DELETE FROM tours WHERE personne = ?` | `SEARCH tours USING INDEX tours_personne (personne=?)` |
| instance | rang de `tours` | La purge, par les 500 rangs les plus anciens | `DELETE FROM tours WHERE id IN (SELECT id FROM tours ORDER BY id LIMIT 500) AND ouvert_le < ? AND clos_le IS NOT NULL` | `SEARCH tours USING INTEGER PRIMARY KEY (rowid=?) ; LIST SUBQUERY 1 ; SCAN tours` |
| instance | `appels_gestes_tour` | Les appels de gestes d'un tour | `SELECT geste, le, duree_ms, issue FROM appels_gestes WHERE tour = ? ORDER BY id` | `SEARCH appels_gestes USING INDEX appels_gestes_tour (tour=?)` |
| instance | `tours_personne`, `appels_gestes_tour` | Un geste rendu dans un tour d'avant de la conversation | `SELECT 1 FROM tours t JOIN appels_gestes a ON a.tour = t.id WHERE t.personne = ? AND t.conversation = ? AND t.id < ? AND a.issue = 'rendu' AND a.geste <> ? LIMIT 1` | `SEARCH t USING INDEX tours_personne (personne=?) ; SEARCH a USING INDEX appels_gestes_tour (tour=?)` |
| instance | `appels_gestes_tour`, `tours_personne` | L'effacement d'une personne | `DELETE FROM appels_gestes WHERE tour IN (SELECT id FROM tours WHERE personne = ?)` | `SEARCH appels_gestes USING COVERING INDEX appels_gestes_tour (tour=?) ; LIST SUBQUERY 1 ; SEARCH tours USING COVERING INDEX tours_personne (personne=?)` |
| instance | `appels_gestes_tour` | La purge des appels de gestes, avant celle de leurs tours | `DELETE FROM appels_gestes WHERE tour IN (SELECT id FROM tours WHERE id IN (SELECT id FROM tours ORDER BY id LIMIT 500) AND ouvert_le < ?1 AND clos_le IS NOT NULL)` | `SEARCH appels_gestes USING COVERING INDEX appels_gestes_tour (tour=?) ; LIST SUBQUERY 2 ; SEARCH tours USING INTEGER PRIMARY KEY (rowid=?) ; LIST SUBQUERY 1 ; SCAN tours` |
| instance | `stops_actif` | La pose d'un « stop », rejouable | `INSERT INTO stops (canal, identifiant_e, source, le) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING` | `aucune lecture : l'unicité se contrôle à l'écriture` |
| instance | `stops_actif` | La levée d'un « stop » | `UPDATE stops SET leve_le = ?, leve_par = ? WHERE canal = ? AND identifiant_e = ? AND leve_le IS NULL` | `SEARCH stops USING INDEX stops_actif (canal=? AND identifiant_e=?)` |
| instance | `stops_actif`, clé primaire de `compteurs` | La mise en route d'un envoi programmé, sous le « stop » et sous le plafond du jour | `UPDATE envois_programmes SET etat = 'en_cours', essais = essais + 1, essai_le = ?1 WHERE id = ?2 AND etat = 'attend' AND quand <= ?1 AND jusqu_a >= ?1 AND NOT EXISTS (SELECT 1 FROM personnes p JOIN stops s ON s.canal = p.canal AND s.identifiant_e = p.identifiant_e WHERE p.id = envois_programmes.personne AND s.leve_le IS NULL) AND COALESCE((SELECT n FROM compteurs WHERE jour = ?1 - ?1 % 86400000 AND issue = 'envoi_programme' AND canal = ''), 0) < ?3` | `SEARCH envois_programmes USING INTEGER PRIMARY KEY (rowid=?) ; SCALAR SUBQUERY 2 ; SEARCH compteurs USING PRIMARY KEY (jour=? AND issue=? AND canal=?) ; CORRELATED SCALAR SUBQUERY 1 ; SEARCH p USING INTEGER PRIMARY KEY (rowid=?) ; SEARCH s USING INDEX stops_actif (canal=? AND identifiant_e=?)` |
| instance | rang d'`envois_programmes`, clé primaire de `compteurs` | Un envoi dû au plafond du jour est refusé, sous son motif | `UPDATE envois_programmes SET etat = 'refuse', motif = 'plafond', clos_le = ?1 WHERE id = ?2 AND etat = 'attend' AND COALESCE((SELECT n FROM compteurs WHERE jour = ?1 - ?1 % 86400000 AND issue = 'envoi_programme' AND canal = ''), 0) >= ?3` | `SEARCH envois_programmes USING INTEGER PRIMARY KEY (rowid=?) ; SCALAR SUBQUERY 1 ; SEARCH compteurs USING PRIMARY KEY (jour=? AND issue=? AND canal=?)` |
| instance | `envois_cle` | L'état gardé sous une clé | `SELECT etat, empreinte FROM envois_programmes WHERE cle = ?` | `SEARCH envois_programmes USING INDEX envois_cle (cle=?)` |
| instance | `envois_cle` | La réception d'un envoi programmé, qu'une clé rejouée ne double pas | `INSERT INTO envois_programmes (cle, empreinte, personne, compte, modele, langue, variables_c, quand, jusqu_a, recu_le) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (cle) DO NOTHING RETURNING id` | `aucune lecture : l'unicité se contrôle à l'écriture` |
| instance | `envois_cle` | L'annulation, rejouable | `UPDATE envois_programmes SET etat = 'annule', clos_le = ? WHERE cle = ? AND etat = 'attend'` | `SEARCH envois_programmes USING INDEX envois_cle (cle=?)` |
| instance | `envois_dus` | Les envois dus | `SELECT id, jusqu_a FROM envois_programmes WHERE etat = 'attend' AND quand <= ? ORDER BY quand LIMIT ?` | `SEARCH envois_programmes USING INDEX envois_dus (quand<?)` |
| instance | `envois_dus` | Les envois périmés, au réveil et à la relance | `UPDATE envois_programmes SET etat = 'refuse', motif = 'perime', clos_le = ?1 WHERE etat = 'attend' AND quand < ?1 AND jusqu_a < ?1` | `SEARCH envois_programmes USING INDEX envois_dus (quand<?)` |
| instance | `envois_dus` | Le prochain réveil | `SELECT MIN(quand) FROM envois_programmes WHERE etat = 'attend'` | `SEARCH envois_programmes USING COVERING INDEX envois_dus` |
| instance | `envois_en_cours` | Les envois programmés coupés en route | `SELECT id FROM envois_programmes WHERE etat = 'en_cours' AND essai_le < ?` | `SEARCH envois_programmes USING COVERING INDEX envois_en_cours (essai_le<?)` |
| instance | `envois_clos` | La purge des envois clos et périmés, qui rend leur personne | `DELETE FROM envois_programmes WHERE id IN (SELECT id FROM envois_programmes WHERE clos_le < ?1 AND jusqu_a < ?1 ORDER BY clos_le LIMIT 500) RETURNING personne` | `SEARCH envois_programmes USING INTEGER PRIMARY KEY (rowid=?) ; LIST SUBQUERY 1 ; SEARCH envois_programmes USING INDEX envois_clos (clos_le<?)` |
| instance | `envois_personne` | L'effacement d'une personne | `DELETE FROM envois_programmes WHERE personne = ?` | `SEARCH envois_programmes USING INDEX envois_personne (personne=?)` |
| instance | `envois_message` | L'envoi programmé d'un message accusé | `SELECT id, cle FROM envois_programmes WHERE message = ?` | `SEARCH envois_programmes USING INDEX envois_message (message=?)` |
| instance | `signaux_dus` | Le prochain signal dû : le moins essayé, une main à prendre avant les autres | `SELECT id, genre, personne, conversation, message, donnees_c, cree_le FROM signaux WHERE etat = 'a_remettre' AND prochain_le <= ? ORDER BY essais, genre <> 'main_a_prendre', prochain_le, id LIMIT 1` | `SEARCH signaux USING INDEX signaux_dus (prochain_le<?) ; USE TEMP B-TREE FOR ORDER BY` |
| instance | rang de `signaux` | Un signal remis ; un essai manqué repousse `prochain_le` de la même façon | `UPDATE signaux SET etat = 'remis', prochain_le = NULL, clos_le = ? WHERE id = ? AND etat = 'a_remettre'` | `SEARCH signaux USING INTEGER PRIMARY KEY (rowid=?)` |
| instance | `signaux_dus` | Le prochain réveil | `SELECT MIN(prochain_le) FROM signaux WHERE etat = 'a_remettre'` | `SEARCH signaux USING COVERING INDEX signaux_dus` |
| instance | `signaux_dus` | La lecture depuis un rang clôt les signaux lus, sauf un export, un effacement et un message à lire | `UPDATE signaux SET etat = 'lu', prochain_le = NULL, clos_le = ? WHERE etat = 'a_remettre' AND +id <= ? AND genre NOT IN ('export_commence', 'personne_effacee', 'message_a_lire')` | `SCAN signaux USING INDEX signaux_dus` |
| instance | `signaux_dus` | Les mains à prendre ni remises ni lues | `SELECT id, conversation, cree_le FROM signaux WHERE etat = 'a_remettre' AND genre = 'main_a_prendre' AND alerte_le IS NULL AND cree_le < ?` | `SCAN signaux USING INDEX signaux_dus` |
| instance | rang de `signaux` | La marque de l'alerte, posée une seule fois | `UPDATE signaux SET alerte_le = ? WHERE id = ? AND alerte_le IS NULL AND etat = 'a_remettre'` | `SEARCH signaux USING INTEGER PRIMARY KEY (rowid=?)` |
| instance | `signaux_personne` | Une lecture du site clôt le `message_a_lire` qu'elle accuse | `UPDATE signaux SET etat = 'lu', prochain_le = NULL, clos_le = ? WHERE personne = ? AND genre = 'message_a_lire' AND etat = 'a_remettre' AND message <= ?` | `SEARCH signaux USING INDEX signaux_personne (personne=?)` |
| instance | `signaux_personne` | Un `message_a_lire` en attente, remplacé par le suivant de sa conversation | `DELETE FROM signaux WHERE personne = ? AND conversation = ? AND genre = 'message_a_lire' AND etat = 'a_remettre' RETURNING essais, prochain_le, cree_le` | `SEARCH signaux USING INDEX signaux_personne (personne=?)` |
| instance | aucun | Le signal d'un message à lire | `INSERT INTO signaux (genre, personne, conversation, message, essais, prochain_le, cree_le) VALUES ('message_a_lire', ?, ?, ?, ?, ?, ?)` | `aucune lecture : une insertion de valeurs` |
| instance | `signaux_attente` | Un seul `message_recu` en attente par conversation | `INSERT INTO signaux (genre, personne, conversation, message, essais, prochain_le, cree_le) VALUES ('message_recu', ?, ?, ?, ?, ?, ?)` | `aucune lecture : l'unicité se contrôle à l'écriture` |
| instance | `signaux_attente` | Le `message_recu` en attente d'une conversation, que le suivant remplace | `DELETE FROM signaux WHERE conversation = ? AND genre = 'message_recu' AND etat = 'a_remettre' RETURNING message, essais, prochain_le, cree_le` | `SEARCH signaux USING INDEX signaux_attente (conversation=?)` |
| instance | `signaux_clos` | La purge des signaux clos | `DELETE FROM signaux WHERE id IN (SELECT id FROM signaux WHERE clos_le < ? ORDER BY clos_le LIMIT 500)` | `SEARCH signaux USING INTEGER PRIMARY KEY (rowid=?) ; LIST SUBQUERY 1 ; SEARCH signaux USING COVERING INDEX signaux_clos (clos_le<?)` |
| instance | `signaux_personne` | L'effacement d'une personne | `DELETE FROM signaux WHERE personne = ?` | `SEARCH signaux USING INDEX signaux_personne (personne=?)` |
| instance | rang de `signaux` | La lecture des signaux depuis un rang | `SELECT id, genre, personne, conversation, message, donnees_c, cree_le FROM signaux WHERE id > ? ORDER BY id LIMIT ?` | `SEARCH signaux USING INTEGER PRIMARY KEY (rowid>?)` |
| instance | clé primaire d'`appels_vus` | Un appel signé ne passe qu'une fois ; `le` est l'heure de son enveloppe | `INSERT INTO appels_vus (id, le) VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING id` | `aucune lecture : l'unicité se contrôle à l'écriture` |
| instance | `appels_vus_age` | La purge des appels vus, comptée depuis l'heure de l'enveloppe | `DELETE FROM appels_vus WHERE id IN (SELECT id FROM appels_vus WHERE le < ? ORDER BY le LIMIT 500)` | `SEARCH appels_vus USING PRIMARY KEY (id=?) ; LIST SUBQUERY 1 ; SEARCH appels_vus USING COVERING INDEX appels_vus_age (le<?)` |
| instance | clé primaire d'`echeances` | L'attente d'un regroupement, repoussée à chaque message et plafonnée | `INSERT INTO echeances (conversation, genre, quand, depuis) VALUES (?1, 'tour', ?2, ?3) ON CONFLICT (conversation, genre) DO UPDATE SET quand = MIN(excluded.quand, depuis + ?4)` | `aucune lecture : l'unicité se contrôle à l'écriture` |
| instance | `echeances_dues` | Les échéances dues, par l'alarme | `SELECT conversation, genre, quand, depuis, essais FROM echeances WHERE quand <= ? ORDER BY quand LIMIT ?` | `SEARCH echeances USING INDEX echeances_dues (quand<?)` |
| instance | clé primaire d'`echeances` | Une échéance traitée | `DELETE FROM echeances WHERE conversation = ? AND genre = ?` | `SEARCH echeances USING PRIMARY KEY (conversation=? AND genre=?)` |
| instance | clé primaire d'`echeances` | Une conversation purgée ou effacée perd ses échéances | `DELETE FROM echeances WHERE conversation = ?` | `SEARCH echeances USING PRIMARY KEY (conversation=?)` |
| instance | clé primaire d'`echeances`, `conversations_personne` | L'effacement d'une personne | `DELETE FROM echeances WHERE conversation IN (SELECT id FROM conversations WHERE personne = ?)` | `SEARCH echeances USING PRIMARY KEY (conversation=?) ; LIST SUBQUERY 1 ; SEARCH conversations USING COVERING INDEX conversations_personne (personne=?)` |
| instance | `echeances_dues` | Le prochain réveil | `SELECT MIN(quand) FROM echeances` | `SEARCH echeances USING COVERING INDEX echeances_dues` |
| instance | clé primaire de `compteurs` | Un compteur du jour, dans la transaction du fait compté | `INSERT INTO compteurs (jour, issue, canal, n) VALUES (?, ?, ?, ?) ON CONFLICT (jour, issue, canal) DO UPDATE SET n = n + excluded.n` | `aucune lecture : l'unicité se contrôle à l'écriture` |
| instance | clé primaire de `compteurs` | Les plafonds du jour de l'entreprise, la poussée de nuit | `SELECT issue, canal, n FROM compteurs WHERE jour = ?` | `SEARCH compteurs USING PRIMARY KEY (jour=?)` |
| instance | clé primaire de `compteurs` | La purge | `DELETE FROM compteurs WHERE jour < ?` | `SEARCH compteurs USING PRIMARY KEY (jour<?)` |

Huit plans lisent une table entière, et c'est accepté. La porte lit `cles` pour charger son routage (plus haut). Le passage planifié lit `entreprises`, puisqu'il réveille chacune, et la lecture des effacements à finir aussi : 2 000 lignes tiennent en 21 pages. La lecture de nuit de `comptes_canal` lit une ligne par compte. Les quatre purges par rang lisent 500 lignes au plus, dans leur sous-requête. Un seul plan trie : la lecture du site, sur les messages non lus d'une personne.

Quatre index partiels sont parcourus en entier (`messages_a_envoyer`, `messages_en_cours`, `tours_ouvert`, `signaux_dus`) : ils ne portent que les lignes ouvertes. La porte parcourt aussi `canaux_entreprise` en entier, pour charger son routage.

Lignes lues, mesurées sous 3.54.0 :

| Requête | Lignes lues |
|---|---|
| Le routage des webhooks, 3 000 canaux | 3 000, et autant dans `entreprises` |
| Le routage des appels, 9 108 clés actives | 19 800, et 9 108 dans `entreprises` |
| Les effacements à finir | 2 000 |
| L'émission d'une version, pour le compte des clés actives de sa portée | 2 |
| Les versions actives d'une entreprise qui en a émis dix | 10 |
| La purge des tours, quand rien n'a l'âge, puis quand 168 tours l'ont | 500, puis 500 |
| La purge des signaux clos, des envois clos, des appels vus, des conversations closes, quand rien n'a l'âge | 0 |
| Les signaux dus : aucun, puis 50 | 0, puis 50 |
| Chacune des quatre lectures du prochain réveil | 1 |
| Les réponses à envoyer, 30 en attente | 30 |
| Les tours restés ouverts, 5 ouverts | 5 |
| Les mains à prendre ni remises ni lues, et la clôture des signaux lus, 60 signaux à remettre | 60 |
| Les valeurs détectées gardées à la clôture d'un tour, dans une conversation de 8 messages : aucun supprimé, puis un | 0, puis 1 |
| La purge des appels vus, quand plus de 500 ont l'âge | 500 |
| La purge des traces d'un canal : aucune n'a l'âge, puis 648 l'ont | 0, puis 500 |
| La trace lue à l'arrivée, pour une personne jamais effacée | 0 |
| La mise en route d'un envoi programmé, pour le compte du jour | 1 |
| Les gestes servis d'un rôle, 7 lectures nommées sur 10 gestes | 10 |

Ce que le schéma n'a pas, et pourquoi. Aucun index d'âge sur `tours`, `appels_gestes`, `passages`, `actes` ni `messages` : les tours, les passages et les actes partent par rang, les appels de gestes avec leur tour, les messages avec leur conversation close. Aucun index des tours ouverts par heure : `tours_ouvert` les porte déjà tous. Aucun index `mesures (entreprise)` (plus haut). `messages_fil` et `passages_conversation` n'ont pas la colonne `id` : le rang est déjà dans l'index, et le plan est le même. Aucun index partiel des clés actives : la mesure qui le demanderait est celle d'E1 (plus haut).

Les tailles de l'essai ne disent rien d'une vraie entreprise : ses textes chiffrés y font quelques octets, et ses identifiants d'événement 8 signes au plus. `messages_externe` y pèse déjà 14,3 Mo pour 480 105 messages, plus du double de `messages_fil`. Si les identifiants de Meta sont plus longs (non vérifié, section 12), ce sera l'index le plus lourd de l'instance.

### Les règles tenues par la base

Chaque ligne a été attaquée : la colonne de droite dit l'écriture, et son issue. Une règle tenue par « la condition » d'une écriture ne vaut que si le code passe par cette écriture ; la base ne la défend pas contre une autre.

| Base | Règle | Ce qui la tient | Essai |
|---|---|---|---|
| routage | L'identifiant d'une entreprise a la forme de celui de l'atelier | `CHECK` de forme sur `entreprises.id` | `'Acme SA'`, `'-ab'`, `'a'`, et `'ab'` suivi d'un signe nul puis de `'CD'` : refusés ; `'ab'` passe |
| routage | L'état d'une entreprise est d'une liste fermée | `CHECK (etat IN (…))` | `etat = 'suspendu'` : refusé |
| routage | Une entreprise coupée garde l'état où elle reviendra, et elle seule | `CHECK ((etat = 'coupe') = (avant IS NOT NULL))` | `etat = 'coupe'` sans `avant` ; `avant` posé sur une entreprise ouverte ; `avant = 'coupe'` : refusés |
| routage | Une création rejouée ne touche pas l'entreprise qui existe, et une entreprise naît à l'état `essai` | clé primaire d'`entreprises`, `ON CONFLICT (id) DO NOTHING`, `DEFAULT 'essai'` | `'acme'` recréée dans une autre zone : sa zone, son état et son heure restent ; une entreprise neuve, créée deux fois : une ligne, à l'état `essai` |
| routage | Ouvrir se rejoue sans effet, et n'ouvre ni une entreprise coupée ni une entreprise effacée | l'état `essai` dans la condition de l'`UPDATE` | une entreprise à l'essai ouverte deux fois : `ouvert` ; une entreprise coupée, une entreprise effacée : inchangées |
| routage | Couper puis relancer rend l'état d'avant, et se rejoue sans effet | la condition des deux `UPDATE` | une entreprise à l'essai coupée deux fois, puis relancée deux fois : elle revient à `essai`, `avant` vide |
| routage | Une entreprise effacée porte l'heure de son effacement, et elle seule | `CHECK ((etat = 'efface') = (efface_le IS NOT NULL))` | `etat = 'efface'` sans `efface_le` ; `efface_le` sur une entreprise ouverte : refusés |
| routage | Une étape d'effacement n'existe que sur une entreprise effacée | `CHECK (efface_etape IS NULL OR etat = 'efface')` | `efface_etape = 'garde'` sur une entreprise ouverte : refusé |
| routage | Un effacement ne part que d'une entreprise coupée ; demandé sur une autre, il ne retire ni canal ni clé ; rejoué, il n'écrit rien | l'état `coupe` dans la condition des quatre écritures du lot | le lot sur une entreprise ouverte, puis sur une entreprise à l'essai : l'état, le canal, la clé et le journal restent ; sur une entreprise coupée : `efface`, étape `garde`, ni canal ni clé, un acte de plus ; rejoué : l'heure du premier, aucun acte de plus |
| routage | L'instance n'est vidée qu'une durée de garde après l'effacement | `efface_le <= ?` dans la condition de l'étape `instance` | une milliseconde avant la fin de la durée de garde : l'étape reste `garde` ; à la fin : `instance` |
| routage | Les étapes d'un effacement se suivent, et la dernière ne tombe qu'avec son acte | l'étape d'avant dans la condition de chaque `UPDATE` et de l'acte | l'étape `listes` et la fin demandées depuis `garde` : rien ; la fin demandée depuis `instance` : rien, sans acte ; `garde`, `instance`, `listes`, puis la fin jouée deux fois : l'étape est vide, un seul acte de plus |
| routage | L'époque des rangs ne descend pas sous 1 | `CHECK (epoque >= 1)` | `epoque = 0` : refusé |
| routage | Un identifiant de canal mène à une seule entreprise | clé primaire de `canaux` | le même `(canal, identifiant)` pour une autre entreprise : refusé ; avec `ON CONFLICT DO NOTHING`, la ligne reste à la première |
| routage | Un canal, une clé, une mesure, un acte désignent une entreprise qui existe | `REFERENCES entreprises (id)` | un canal, une clé, une mesure, un acte d'une entreprise inconnue : refusés ; `DELETE FROM entreprises` d'une entreprise qui a un canal : refusé |
| routage | Le canal a une forme, sa liste est dans le code | `CHECK` de forme sur `canaux.canal` | `'Messenger'` : refusé ; `'messenger'` passe |
| routage | Retirer un canal ne touche que celui de l'entreprise nommée | `entreprise = ?` dans la condition du `DELETE` | le canal d'une entreprise retiré au nom d'une autre : il reste ; au nom de la sienne : il est retiré |
| routage | La clé d'entrée n'est gardée que par son empreinte | `CHECK` de forme sur `cles.empreinte` | une clé en clair ; une empreinte suivie d'un signe nul et d'un numéro : refusées |
| routage | Une clé d'entrée dit ce qu'elle ouvre : sa portée a une forme, sa liste est dans le code | `portee NOT NULL`, `CHECK` de forme sur `cles.portee` | une clé sans portée ; une portée qui est une phrase ; une portée vide : refusées ; `'export'` passe |
| routage | Une seule clé par version et par portée | `cles_version`, unique | une seconde empreinte pour la version 1 de la même portée : refusée ; la version 1 d'une autre portée passe |
| routage | Deux clés actives au plus par entreprise et par portée | le compte dans l'`INSERT … SELECT` de l'émission | quatre émissions, dont une rejouée : les versions 1 et 2 d'une portée existent, la 3 n'est pas écrite, la version 1 d'une seconde portée passe ; une version retirée, la suivante passe |
| routage | La porte ne charge ni une clé retirée, ni un canal ou une clé d'une entreprise effacée | `retiree_le IS NULL` dans la lecture des clés ; le lot de l'effacement | une clé retirée et une clé active : la lecture rend la seule clé active, avec sa portée et l'état de son entreprise ; après l'effacement : aucune ligne dans les deux lectures |
| routage | Un jour de mesure est un minuit UTC | `CHECK (jour % 86400000 = 0)`, table `STRICT` | `'2026-12-25'` (un texte) ; minuit plus une milliseconde : refusés |
| routage | Une mesure ne porte aucun texte | `CHECK` de forme sur `canal` et `issue`, `n` entier | une issue qui est un nom ; `n = -1` : refusés |
| routage | Une poussée rejouée ne compte pas deux fois, et un compteur revenu en arrière ne fait pas baisser la mesure | `MAX(n, excluded.n)` dans l'`ON CONFLICT` | la même poussée deux fois (9, 9), puis une poussée plus basse (4) : `n` vaut 9 |
| routage | Un refus de la porte se compte sans entreprise | `refus_porte` n'a ni colonne ni clé vers `entreprises` | un refus de 3 après un refus de 2 : `n` vaut 5, sans entreprise ; un motif qui est une phrase : refusé |
| routage | Un acte d'administration est d'une forme, sans texte | `CHECK` de forme sur `actes.acte` | un acte qui est une phrase : refusé |
| routage | Un acte nomme son opérateur, par un identifiant opaque | `operateur NOT NULL`, `CHECK` de forme sur `actes.operateur` | un acte sans opérateur ; une adresse e-mail ; un prénom et un nom : refusés ; `'op-2'` passe |
| routage | La portée d'un acte a la forme de celle d'une clé | `CHECK` de forme sur `actes.portee`, qui accepte `NULL` | une portée qui est une phrase : refusée ; `'export'` passe, un acte sans portée aussi |
| instance | Une personne par identifiant et par canal | `personnes_identifiant`, unique | la même empreinte sur le même canal : refusée ; sur un autre canal, elle passe |
| instance | Sous la portée `site`, un appel ne lit que les messages de la personne de son identifiant, cherchée sur le canal de la route | `canal = ? AND identifiant_e = ?` dans la recherche de la personne, `c.personne = ?` dans la lecture | deux personnes du site ont chacune un message : la lecture au nom de la première rend le sien seul ; l'empreinte d'une personne de WhatsApp présentée sur la route du site : aucune personne, aucun message |
| instance | Un rôle d'équipe n'existe que sur WhatsApp | `CHECK (role IN ('visiteur', 'bloque') OR canal = 'whatsapp')` | `role = 'direction'` sur une personne du site : refusé ; sur WhatsApp, il passe ; `bloque` passe sur le site |
| instance | Un numéro d'équipe se déclare avant son premier message | `vu_le` accepte `NULL` | une personne d'équipe sans `vu_le` : acceptée |
| instance | Un blocage ne tombe que par un déblocage, et une personne d'équipe ne se bloque pas | le rôle d'avant dans la condition de la déclaration, du retrait, du blocage et du déblocage | une déclaration puis un retrait sur un numéro bloqué : il reste `bloque` ; un blocage sur une personne d'équipe : rien ; bloquée deux fois, puis débloquée deux fois : `visiteur` |
| instance | Une seule conversation ouverte par personne et par compte | `conversations_ouverte`, unique partiel | une seconde conversation ouverte, même personne et même compte : refusée ; une fois la première close, elle passe |
| instance | Une main passée a sa raison et son heure, une main à l'agent n'en a pas | deux `CHECK ((etat IN ('a_repondre', 'humain')) = (… IS NOT NULL))` | `humain` sans raison ; `a_repondre` sans heure ; `main_le` sur une main à l'agent ; retour à `agent` en gardant la raison : refusés ; `humain` avec raison et heure, sans auteur (un écho), passe |
| instance | Seule une main prise a un auteur et une heure de reprise | `CHECK (main_par IS NULL OR etat = 'humain')`, `CHECK (reprise_le IS NULL OR etat = 'humain')` | `a_repondre` avec `main_par` ; `a_repondre` avec `reprise_le` : refusés |
| instance | Une conversation close porte l'heure de sa clôture, et elle seule | `CHECK ((etat = 'close') = (close_le IS NOT NULL))` | `close` sans `close_le` ; `close_le` sur une conversation ouverte : refusés |
| instance | Une conversation close ne garde aucune valeur détectée | `CHECK (detectes_c IS NULL OR etat <> 'close')` | une fermeture qui laisse `detectes_c` ; `detectes_c` posé sur une conversation close : refusés ; la fermeture qui le vide passe ; l'écriture de la clôture d'un tour sur une conversation close : rien |
| instance | Un message supprimé emporte les valeurs détectées de sa conversation, et un tour ouvert avant la suppression ne les repose pas | le vidage dans la transaction de la suppression ; `NOT EXISTS (… genre = 'supprime' AND maj_le >= ?)` dans l'écriture de la clôture du tour | un message supprimé : son texte et les valeurs détectées de sa conversation sont vides ; la clôture d'un tour ouvert avant la suppression : rien n'est reposé ; celle d'un tour ouvert après : les valeurs sont gardées |
| instance | Deux prises de main en même temps, une seule passe | l'état d'avant dans la condition de l'`UPDATE` | deux `UPDATE … WHERE id = ? AND etat = 'agent'` de suite : la main reste au premier auteur |
| instance | L'auteur d'un geste humain est un identifiant opaque, jamais un nom ni une adresse | `CHECK` de forme sur `main_par`, `passages.par`, `auteur_ref`, `leve_par` | une adresse e-mail dans `main_par` ; un nom dans `passages.par` ; un nom et une adresse dans `auteur_ref` : refusés |
| instance | Un passage va d'un état de la main à un autre | `CHECK (de IN (…))`, `CHECK (vers IN (…))`, `CHECK (de <> vers)` | `de = 'nimporte'`, `vers = 'quoi'` ; `de = vers = 'agent'` : refusés ; `agent` vers `humain` passe |
| instance | Un entrant porte l'identifiant de son événement et l'heure du canal | `CHECK (sens = 'sortant' OR (externe IS NOT NULL AND canal_le IS NOT NULL))` | un entrant sans `externe` ; un entrant sans `canal_le` : refusés ; deux sortants sans `externe` passent |
| instance | L'identifiant d'un événement n'est ni vide, ni une phrase, ni plus long que 512 signes | `CHECK` de forme sur `messages.externe` | `''` ; une phrase ; 513 signes ; un identifiant suivi d'un signe nul : refusés ; 512 signes passent |
| instance | Un événement relivré ne crée pas un second message | `messages_externe`, unique partiel, et `ON CONFLICT DO NOTHING` | le même événement inséré deux fois avec `ON CONFLICT DO NOTHING` : une ligne ; sans la clause : refusé |
| instance | Deux visiteurs du site qui donnent le même identifiant ne s'avalent pas | la colonne `personne` de `messages_externe` | deux personnes du site donnent `'m-1'`, la première le redonne : deux lignes |
| instance | Une réponse de l'équipe se reconnaît à sa clé, dans sa conversation | le `CHECK` de forme de `rejeu` et `messages_rejeu`, unique partiel | une clé trop courte, trop longue ou hors alphabet : refusée ; la même clé deux fois dans une conversation : refusée ; dans une autre, elle passe |
| instance | Un entrant vient de la personne et reste à l'état `recu` | `CHECK ((sens = 'entrant') = (auteur = 'personne'))`, `CHECK ((sens = 'entrant') = (etat = 'recu'))` | un entrant d'auteur `agent` ; un entrant à l'état `lu` ; un sortant à l'état `recu` : refusés |
| instance | Un message a un texte si et seulement si son genre est `texte` | `CHECK ((genre = 'texte') = (texte_c IS NOT NULL))` | une image avec un texte ; un texte vidé sans changer le genre : refusés ; le texte vidé avec le genre `supprime` passe |
| instance | Un message d'une règle nomme sa règle, et lui seul | `CHECK ((auteur = 'regle') = (regle IS NOT NULL))` | un message d'une règle sans `regle` ; `regle` sur un message de l'agent : refusés |
| instance | Seul un message écrit à la main nomme son auteur | `CHECK (auteur_ref IS NULL OR auteur = 'humain')` | `auteur_ref` sur un message de l'agent : refusé |
| instance | Une marque ne va qu'à un entrant sans tour | `CHECK (marque IS NULL OR (sens = 'entrant' AND tour IS NULL))` | une marque sur un sortant ; une marque sur un entrant rattaché à un tour ; un tour sur un entrant marqué : refusés |
| instance | Un message retenu, refusé ou incertain dit pourquoi, et lui seul | `CHECK ((etat IN ('retenu', 'refuse', 'incertain')) = (motif IS NOT NULL))` | `retenu` sans motif ; un motif sur un message `envoye` : refusés |
| instance | Un seul envoi en route par conversation | `messages_en_cours`, unique partiel | un second message `en_cours` dans la même conversation : refusé |
| instance | Un accusé ne fait qu'avancer l'état | l'état reçu, comparé à l'état gardé, dans la condition de l'`UPDATE` | `remis`, `envoye`, `remis`, `lu`, `remis`, `lu` à la suite : l'état finit à `lu`, à l'heure du premier `lu` |
| instance | Une conversation n'a qu'un tour ouvert | `tours_ouvert`, unique partiel | un second tour ouvert dans la même conversation : refusé ; avec `ON CONFLICT DO NOTHING`, il n'est pas écrit ; une fois le premier clos, le suivant passe |
| instance | Un tour clos a une issue, un tour ouvert n'en a pas | `CHECK ((clos_le IS NULL) = (issue IS NULL))` | un tour clos sans issue ; un tour ouvert avec une issue : refusés |
| instance | La réponse d'un tour dépassé ou d'une main prise n'est pas gardée | les trois conditions de l'`INSERT … SELECT` de fin de tour | un entrant arrivé depuis l'ouverture : aucune réponse gardée ; une main prise depuis l'ouverture : aucune ; sans l'un ni l'autre : une réponse gardée |
| instance | Un nom de geste a une forme, un appel n'a ni argument ni réponse | `CHECK` de forme sur `appels_gestes.geste`, aucune colonne de contenu | un nom de geste qui est une phrase ; un nom qui porte un point ; une durée négative : refusés |
| instance | Un seul « stop » actif par personne | `stops_actif`, unique partiel | un second « stop » actif pour la même empreinte : refusé |
| instance | Un « stop » levé garde sa trace, et se repose | une ligne par pose ; l'index ne porte que les « stop » actifs | un « stop » levé, puis reposé deux fois : deux lignes, une seule active |
| instance | Une levée dit qui l'a faite seulement si elle a eu lieu | `CHECK (leve_par IS NULL OR leve_le IS NOT NULL)` | `leve_par` sans `leve_le` : refusé |
| instance | La trace d'un effacement ne garde qu'un canal, une empreinte et une heure | `CHECK` de forme sur `effacements.canal` et `effacements.identifiant_e`, aucune autre colonne de texte | un numéro en clair à la place de l'empreinte ; un canal qui est une phrase : refusés ; `'instagram'` et une empreinte passent |
| instance | Un effacement rejoué n'écrit pas deux traces, un second effacement avance l'heure sans jamais la reculer, et une personne absente n'en écrit aucune | clé primaire d'`effacements`, `MAX(le, excluded.le)` dans l'`ON CONFLICT`, la ligne de `personnes` dans l'`INSERT … SELECT` | la trace écrite deux fois à l'heure 100, puis à l'heure 90 : une ligne, à 100 ; écrite à 100 puis à 120 : une ligne, à 120 ; pour un rang sans personne : aucune ligne |
| instance | Un événement daté d'avant l'effacement est refusé, un événement d'après recrée la personne | `le >= ?` dans la lecture de la trace, à l'arrivée | une personne effacée à l'heure 100 : la lecture rend sa trace pour un événement daté de 99, puis de 100 ; pour un événement daté de 101, aucune ligne, et la personne renaît sous un rang neuf ; la même empreinte présentée sur un autre canal : aucune ligne |
| instance | Sous un « stop », un envoi programmé ne part pas | le `NOT EXISTS` dans l'`UPDATE` qui écrit `en_cours` | avec un « stop » actif, l'`UPDATE` laisse l'envoi à `attend` ; sans « stop », il passe à `en_cours` |
| instance | Au plafond du jour, un envoi programmé ne part pas, et il est refusé sous son motif | le compte du jour dans la condition des deux `UPDATE` | plafond de 2, deux envois comptés ce jour : la mise en route laisse l'envoi à `attend`, le refus le clôt `refuse`, motif `plafond` ; un seul compté : le refus ne change rien, l'envoi passe à `en_cours` ; deux comptés la veille : il part ; plafond de 0, sans compteur : il ne part pas |
| instance | Une clé, un envoi | `envois_cle`, unique | la même clé avec un autre contenu : refusée ; avec `ON CONFLICT (cle) DO NOTHING`, une ligne, et l'empreinte du premier contenu |
| instance | Un envoi a une heure de péremption, jamais avant son heure | `jusqu_a NOT NULL`, `CHECK (jusqu_a >= quand)` | `jusqu_a` avant `quand` : refusé |
| instance | Un envoi clos porte l'heure de sa clôture, un envoi ouvert n'en a pas | `CHECK ((etat IN ('attend', 'en_cours')) = (clos_le IS NULL))` | `annule` sans `clos_le` ; `clos_le` sur un envoi qui attend : refusés |
| instance | Un envoi en route porte l'heure de son essai | `CHECK (etat <> 'en_cours' OR essai_le IS NOT NULL)` | `en_cours` sans `essai_le` : refusé |
| instance | Un envoi refusé dit pourquoi | `CHECK (etat <> 'refuse' OR motif IS NOT NULL)` | `refuse` sans motif : refusé |
| instance | Une annulation rejouée ne change rien, et ne touche pas un envoi en route | l'état `attend` dans la condition de l'`UPDATE` | l'annulation rejouée garde l'heure de la première ; l'annulation d'un envoi `en_cours` ne change rien |
| instance | Une clé rejouée après la purge ne fait pas repartir l'envoi | `jusqu_a < ?` dans la purge, `jusqu_a >= ?` dans la mise en route | un envoi annulé avant son heure reste à la purge tant qu'il n'est pas périmé, et sa clé rejouée n'écrit rien ; purgé après sa péremption, sa clé rejouée naît `attend`, ne part pas et finit `refuse`, motif `perime` |
| instance | Un nom de modèle et une langue ont une forme | `CHECK` de forme sur `modele` et `langue` | un nom de modèle qui est une phrase ; `'français'` comme langue : refusés |
| instance | Un message n'est celui que d'un envoi | `envois_message`, unique partiel | le même message lié à deux envois : refusé |
| instance | Un signal à remettre a une prochaine heure et pas d'heure de clôture ; un signal clos, l'inverse | `CHECK ((etat = 'a_remettre') = (prochain_le IS NOT NULL))`, `CHECK ((etat = 'a_remettre') = (clos_le IS NULL))` | `remis` en gardant `prochain_le` ; `remis` sans `clos_le` ; `clos_le` sur un signal à remettre : refusés ; `lu` avec son heure de clôture passe |
| instance | Une main à prendre n'est jamais abandonnée | `CHECK (etat <> 'abandonne' OR genre <> 'main_a_prendre')` | une main à prendre passée à `abandonne` : refusée ; un « stop » posé abandonné passe |
| instance | Un seul `message_recu` en attente par conversation | `signaux_attente`, unique partiel | deux signaux de suite pour la même conversation : un seul écrit ; une fois le premier remis, le suivant passe |
| instance | Un signal d'une conversation nomme sa personne, un signal d'un message sa conversation | `CHECK (conversation IS NULL OR personne IS NOT NULL)`, `CHECK (message IS NULL OR conversation IS NOT NULL)` | un signal d'une conversation sans personne ; un signal d'un message sans conversation : refusés ; `export_commence`, sans personne, conversation ni message, passe |
| instance | La marque de l'alerte ne va qu'à une main à prendre | `CHECK (alerte_le IS NULL OR genre = 'main_a_prendre')` | `alerte_le` sur un signal `stop_pose` : refusé |
| instance | Un appel signé ne passe qu'une fois, tant que l'heure de son enveloppe est dans la fenêtre | clé primaire d'`appels_vus` ; `le` garde l'heure de l'enveloppe, d'où compte la purge | le même identifiant d'appel une seconde fois : rien n'est écrit, l'heure reste celle du premier ; un appel daté en avance, rejoué après une purge : la purge ne l'a pas emporté, rien n'est écrit ; l'identifiant suivi d'un signe nul : refusé |
| instance | Une échéance par conversation et par genre, repoussée et plafonnée | clé primaire d'`echeances` et l'`ON CONFLICT` | deux messages de plus dans une conversation qui attend : une seule échéance, repoussée à 102 (le plafond), `depuis` inchangé |
| instance | Un compteur est un nombre par jour, par issue et par canal | clé primaire de `compteurs`, `CHECK` de forme, `jour` minuit UTC | un jour qui n'est pas minuit ; une issue qui est une phrase : refusés ; un compteur de 4 monté de 1 vaut 5 |
| instance | Seul le sens émis garde une clé d'entrée | `CHECK ((sens = 'emis') = (cle_c IS NOT NULL))` | `cle_c` sur le sens reçu ; le sens émis sans `cle_c` : refusés |
| instance | Un secret reçu nomme sa portée, un secret émis n'en a pas | `CHECK ((sens = 'emis') = (portee = ''))`, `CHECK` de forme sur `cles_echange.portee` | le sens reçu sans portée ; le sens émis avec une portée ; une portée qui est une phrase : refusés ; le sens reçu d'une seconde portée passe |
| instance | Une version par sens et par portée | clé primaire de `cles_echange` | une seconde ligne pour le sens reçu, la même portée, version 1 : refusée |
| instance | Deux versions au plus par sens et par portée | le compte dans l'`INSERT … SELECT` de l'émission | trois émissions pour le sens reçu d'une portée : les versions 1 et 2 existent, la 3 n'est pas écrite ; la version 1 d'une seconde portée passe |
| instance | Le secret d'une portée ne vérifie pas un appel d'une autre | `portee = ?` dans la lecture des secrets | deux portées ont chacune un secret : la lecture d'une portée rend le sien seul ; une portée sans secret : aucune ligne |
| instance | Un compte de canal porte son jeton ; un état lu chez Meta a son heure de lecture | `jeton_c NOT NULL`, `CHECK ((etat IS NULL) = (lu_le IS NULL))` | un compte sans jeton ; un état sans `lu_le` : refusés ; un jeton sans heure d'expiration passe |
| instance | Le rôle d'un serveur est fait de lettres minuscules seules, pour que le nom d'un outil ne se lise que d'une façon | `CHECK` de forme sur `serveurs.role` et `serveur_outils.role` | `'equipe__a'` et `'_equipe'` comme rôle d'un serveur ; `'equipe__a'` comme rôle d'un geste : refusés ; `'equipe'` passe |
| instance | Deux gestes d'un rôle ne portent jamais le même nom d'outil | clé primaire de `serveur_outils`, l'alphabet de `geste`, `CHECK (length(role) + length(geste) <= 60)` | un nom de geste qui porte un point ; un nom de 53 signes sous un rôle de 8 ; le même nom une seconde fois dans la liste : refusés ; un nom de 52 signes passe |
| instance | Des ajouts en attente supposent une liste annoncée et un serveur actif ; une pause, une liste annoncée | `CHECK (ajouts = 0 OR (attente IS NOT NULL AND etat = 'actif'))`, `CHECK (etat = 'actif' OR attente IS NOT NULL)` | des ajouts sans liste annoncée ; des ajouts sur un serveur en pause ; une pause sans liste annoncée : refusés |
| instance | L'accord de MEGGA nomme l'empreinte vue, et se rejoue sans effet | l'empreinte dans la condition de l'`UPDATE` | un accord qui nomme une autre empreinte : rien ; l'accord juste : la liste annoncée devient la liste figée ; rejoué : rien |
| instance | Une liste annoncée ne porte aucune lecture nommée, et un geste naît sans marque | `CHECK (lecture = 0 OR liste = 'gardee')`, `CHECK (lecture IN (0, 1))`, `DEFAULT 0` | un geste annoncé écrit avec la marque ; la marque posée sur un geste annoncé ; `lecture = 2` : refusés ; un geste écrit sans la colonne vaut 0 |
| instance | Seul l'accord qui nomme l'empreinte vue fige la liste annoncée et nomme ses lectures ; un geste que MEGGA n'a pas nommé ne sert pas | l'empreinte vue dans la condition des écritures de l'accord, `lecture = 1` dans les deux lectures des gestes servis | un accord qui nomme une autre empreinte : les deux listes et leurs marques restent ; l'accord juste, qui nomme `annuler_rdv` : la liste annoncée est figée, lui seul porte la marque, et `prendre_rdv`, nommé à l'accord d'avant, ne se retrouve plus à l'appel ; rejoué avec une autre lecture nommée : rien |
| instance | Une version de configuration est un entier d'au moins 1 | `CHECK (version >= 1)`, table `STRICT` | `version = 0` ; `version = 'deux'` : refusés |

### Ce que la base ne tient pas

Le code doit tenir ce qui suit. Chacune de ces écritures a été rejouée, et la base l'accepte.

- Un `UPDATE` et un `DELETE` passent sur `passages` et sur `actes`, que le code n'écrit que par ajout. Un déclencheur le tiendrait ; le schéma n'en a pas (plus haut).
- Un état de message, d'envoi programmé ou de signal recule dès qu'une écriture oublie l'état d'avant dans sa condition.
- Aucun lien entre tables n'est tenu. Un message d'une personne entre dans la conversation d'une autre, une conversation ou un tour désignent une ligne absente, un envoi programmé vise une personne du site, une conversation ou un envoi nomment un compte que `comptes_canal` ne connaît pas.
- Un motif ou un genre hors de la liste fermée du code passent s'ils en ont la forme, comme toute valeur d'une liste à `CHECK` de forme.
- Un compteur du jour peut ne pas dire la somme des tours, trois clés d'une portée être actives si elles sont écrites hors de l'écriture d'émission, et un rang lu dépasser le dernier message de la personne.
- La conversation d'une personne d'équipe passe à un humain.
- La ligne d'une entreprise passée à l'état `efface` garde ses canaux et ses clés si le lot ne les retire pas. Une étape d'effacement s'écrit hors de sa suite si l'écriture oublie sa condition. Les deux listes de MEGGA ne sont pas dans la base : la fin d'un effacement croit l'acte de l'opérateur.
- Un acte de clé passe sans portée, un autre acte avec une portée, et un acte nomme un opérateur que `CLES_ADMIN_ENTREPRISES` ne connaît pas.
- La base ne connaît aucune heure. `appels_vus.le` est celle que le code y écrit, et l'âge d'un événement se juge à la porte. La trace d'un effacement compare l'heure de la plateforme à celle que le canal donne à l'événement.
- Une arrivée écrite sans lire la trace recrée une personne effacée et garde son message. Une trace recule ou s'efface avant son heure. Celle d'un canal que la liste du code ne connaît pas n'est jamais purgée : la purge va canal par canal.
- Une lecture se marque hors de l'accord, sur un geste de la liste figée. La base ne sait pas si un geste nommé lecture en est une : elle croit MEGGA.
- Un envoi programmé part au-delà du plafond si son écriture oublie la condition, et ne compte pas si son compteur n'est pas monté dans la même transaction.
- Les valeurs détectées n'ont pas de borne de nombre, et une clôture de tour écrite sans sa condition repose celles d'un message supprimé.
- Une personne du canal `essai` passe sous un identifiant que la plateforme n'a pas tiré, une personne du site sous un identifiant court : la colonne ne garde qu'une empreinte.
- Un identifiant d'auteur n'est opaque que par sa forme : elle refuse une adresse et un nom avec une espace, pas un pseudonyme lisible sans espace ni arobase.

### L'isolement entre entreprises

Une entreprise ne lit jamais une autre, par quatre barrières indépendantes. La base : une par entreprise. Le nom de l'instance : l'empreinte d'étiquette `instance:` de l'identifiant, tirée avec une clé du Worker qui ne tourne jamais (section 5, « Une instance par entreprise »), que ni un webhook ni un appel ne choisit. La clé de chiffrement : une par entreprise, liée à son identifiant dans chaque valeur chiffrée (`chiffrement.ts:122-124`). Le routage : l'entreprise se lit dans la base de routage à partir de l'identifiant du canal ou de l'empreinte de la clé, jamais dans le corps de la requête.

Aucune table ne garde une des trois empreintes d'une entreprise. La route d'administration qui rend celles d'étiquette `passerelle:` et `relais:` lit `entreprises` par sa clé primaire, les tire, et écrit un acte.

### La juridiction

L'instance d'une entreprise d'Europe naît dans la juridiction `eu`, où elle s'exécute et garde ses données ([lieu des données](https://developers.cloudflare.com/durable-objects/reference/data-location/)). La juridiction est portée par l'identifiant de l'instance : le même nom dans une autre juridiction désigne une autre instance, et la documentation ne décrit aucun changement de juridiction d'une instance existante. Cet identifiant est journalisé hors de la juridiction par Cloudflare (même page) : il ne porte donc aucun nom. La juridiction d'une base D1 se fixe à sa création et ne se change plus ([lieu des données de D1](https://developers.cloudflare.com/d1/configuration/data-location/)).

La porte, elle, s'exécute là où la requête arrive, et un message de Meta la traverse en mémoire. Elle ne garde rien, et ses journaux d'appel sont coupés comme ceux du Worker des titulaires (`clone/wrangler.jsonc:11`). Pour tenir aussi son exécution en Europe, la même page nomme Regional Services, que sa propre page donne pour une option du contrat Enterprise ([Regional Services](https://developers.cloudflare.com/data-localization/regional-services/)) ; son prix et son accès pour le compte de MEGGA n'ont pas été lus (section 12). Le lieu de l'inférence des modèles est un autre sujet, traité en section 5 (« Le lieu de l'inférence »).

Chez Meta, le contenu des messages de WhatsApp peut reposer dans une région choisie ; la règle, et ce qu'elle ne couvre pas pendant le traitement, sont en section 5.

### Deux magasins : ce que l'écart fait aux données

La section 5 fixe l'ordre des écritures et dit lequel des deux magasins fait foi. Trois conséquences pour les données.

La ligne orpheline est toujours du côté fermé. Une panne au milieu d'une route laisse une ligne de `comptes_canal` sans ligne de `canaux`, une version de `cles_echange` sans empreinte dans `cles`, une marque de coupure sans l'état `coupe` : aucune n'ouvre rien. L'inverse n'arrive que par un retour à un instant donné (plus bas). L'instance vérifie donc elle-même, à l'arrivée d'un webhook, que le compte est dans `comptes_canal`, et à l'arrivée d'un appel, que la version de la clé est dans `cles_echange` sous la portée que la porte a lue.

Une instance vidée par un effacement se ferme de la même façon. `deleteAll()` emporte sa marque de coupure avec le reste. L'étape qui la vide ne part qu'une durée de garde après le lot qui a retiré ses canaux et ses clés (« L'effacement et l'export ») : aucune table de routage en mémoire ne mène alors plus à elle, pourvu que la porte ne serve jamais une table plus vieille qu'une durée de garde, ce que le code doit tenir. Si une arrivée la joint quand même, son constructeur repose le schéma, et elle ne trouve que des tables vides : ni marque « prête » dans `reglages`, ni compte dans `comptes_canal`, ni version dans `cles_echange` (rejoué). Elle refuse donc, et le code refuse avant toute écriture une instance sans marque « prête ». Il reste alors une base aux tables vides, sans une ligne de l'entreprise.

Deux valeurs ont une copie, et la section 5 dit laquelle fait foi : la marque de coupure de `reglages` se copie dans `entreprises.etat`, et `entreprises.epoque` dans `reglages`.

Rien ne compare les deux bases. Les lectures existent des deux côtés (`canaux_entreprise` et `cles_version` dans la base de routage, les clés primaires de `comptes_canal` et de `cles_echange` dans l'instance) ; la route qui les rapprocherait n'est pas dans cette tranche.

### Ce qu'un retour à un instant donné fait revenir

La section 5 dit la règle que le lot du retour devra tenir. Ce tableau dit ce que le schéma donne à ce lot, et ce qu'il ne lui donne pas. Le retour d'une instance a été simulé par la copie du fichier de sa base.

| Ce qui revient | Ce que le schéma donne | Ce qu'il ne donne pas |
|---|---|---|
| Un « stop » posé depuis l'instant disparaît | avant le retour, `SELECT canal, identifiant_e, source, le FROM stops WHERE le > ? AND leve_le IS NULL` rend les poses à refaire (rejoué : 1 ligne), par `stops_actif`, qui ne porte que les « stop » actifs | |
| Un « stop » levé depuis l'instant redevient actif | le côté fermé : rien ne part vers cette personne | la levée est à refaire par l'entreprise, ou relevée avant le retour |
| Un envoi programmé parti redevient `attend` | `envois_dus` : après le retour, tout envoi dont l'heure est passée passe à `incertain` (rejoué : 1 ligne) | |
| Un envoi programmé reçu depuis l'instant disparaît avec sa clé | avant le retour, la lecture des envois reçus depuis l'instant ; après, ils sont reposés clos, à l'état `incertain`. La clé rejouée rend alors cet état et ne repart pas (rejoué) | sans cette lecture, la même clé est acceptée et l'envoi repart (rejoué) ; elle balaie la table, `recu_le` n'a pas d'index |
| Une réponse partie redevient `a_envoyer` ou `en_cours` | `messages_a_envoyer`, `messages_en_cours` : elles passent à `incertain` | |
| Un rang de message ou de signal ressert | `entreprises.epoque`, que le retour de l'instance ne rembobine pas : le rang (1, 2) d'avant ne se confond pas avec le rang (2, 2) d'après | `AUTOINCREMENT` seul ne suffit pas : `sqlite_sequence` est dans la base rembobinée, et les rangs 2, 3 et 4 resservent (rejoué) |
| Une version de clés retirée revient dans `cles_echange` | `cles`, par `cles_version`, rend les versions actives de chaque portée, que demande la règle de la section 5 | |
| Une personne effacée revient | avant le retour, `SELECT canal, identifiant_e, le FROM effacements WHERE le > ?` rend les effacements à rejouer ; après, la personne revenue se retrouve par `personnes_identifiant` (rejoué : 1 ligne). La lecture parcourt `effacements_age` en entier | la trace part après la durée de relivraison de son canal : pour un effacement plus ancien, le lot du retour doit tenir, hors de l'instance, le journal des effacements à rejouer |
| Un appel vu depuis l'instant est oublié | une ligne de `reglages` peut porter un plancher : le lot du retour y pose l'heure où il est appliqué plus la fenêtre d'acceptation de l'enveloppe, et l'écriture d'un appel vu ne passe que si l'heure de son enveloppe le dépasse. Rejoué : aucun appel vu avant le retour ne repasse, et un appel neuf passe une fenêtre après | la requête de cette tranche n'a pas cette condition : le lot du retour l'ajoute. Sans plancher, une coupure comptée sur l'heure de réception doit durer deux fenêtres : après une seule, un appel vu juste avant le retour et daté d'une fenêtre en avance repasse encore (rejoué) |
| Les compteurs du jour reculent | la poussée garde le plus grand : la mesure ne baisse pas (rejoué). Avant le retour, le compte des envois programmés du jour se lit par la clé primaire ; reposé après, au plus grand des deux, il tient le plafond (rejoué) | sans cette lecture, le plafond du jour laisse repartir autant d'envois qu'il en était parti depuis l'instant (rejoué) |

La page de l'API SQLite ne dit pas ce que devient l'alarme après un retour (non vérifié) ; le filet de la section 5 la repose.

Pour la base de routage, que le Time Travel ramène entière (plus haut), ce qui suit est déduit du schéma, sans essai.

| Ce qui revient dans la base de routage | Ce qui se passe |
|---|---|
| Une entreprise créée depuis l'instant disparaît, son instance reste | avant le retour, `SELECT id FROM entreprises WHERE cree_le > ?` rend celles à recréer ou à effacer ; la table est lue en entier |
| Une entreprise effacée depuis retrouve l'état qu'elle avait, ses canaux et ses clés | son instance refuse : vidée, elle n'a plus la marque « prête » ; pas encore vidée, elle garde sa marque de coupure. L'effacement est à rejouer |
| Un canal retiré depuis est de nouveau routé | l'instance refuse un compte absent de `comptes_canal` |
| Une clé retirée depuis est de nouveau acceptée à la porte | son secret n'est plus dans `cles_echange` : la signature échoue |
| Une clé émise ou un canal ajouté depuis disparaît | le côté fermé, jusqu'à ce que la route soit rejouée |
| L'état d'une entreprise coupée ou relancée depuis recule | la marque de l'instance fait foi : une entreprise coupée depuis le reste, une entreprise relancée depuis est refusée à la porte jusqu'à ce que la relance soit rejouée |
| `epoque` recule, pour toutes | l'époque à reprendre est la plus haute des deux magasins, plus un |
| Les mesures poussées depuis sont perdues | les instances gardent leurs compteurs plus longtemps que la fenêtre du Time Travel, et les repoussent ; `MAX` laisse intactes celles qui sont restées |
| Les actes et les refus de la porte écrits depuis sont perdus | rien ne les rend |

### Les durées et les purges

Aucune durée n'est décidée pour une entreprise (question 5). Les propositions partent de ce que le code fait pour un titulaire. La purge tourne la nuit, par lots de 500 (`clone/src/titulaire/purges.ts:17`), sur l'état d'une ligne avant son âge : rien d'ouvert n'est effacé. Trois écritures n'ont pas ce lot. `compteurs` et `refus_porte` partent par jour, sans `LIMIT` : une nuit en retire les lignes d'un jour, 21 et 5 sur les bases de volume, et une purge qui rattrape des nuits manquées retire tous leurs jours en une écriture (rejoué : 1 344 lignes pour 64 jours, en 1 ms au plus). Un lot d'appels de gestes est celui de 500 tours. La requête de chaque lot est dans le tableau des index, à la ligne nommée ici.

| Table purgée | Âge compté depuis | Index | Ligne du tableau des index | Proposition | Repère |
|---|---|---|---|---|---|
| `conversations`, avec leurs messages | `close_le` | `conversations_closes`, puis `messages_fil` | « La purge des conversations », puis, par conversation, « La purge des messages d'une conversation close », « Une conversation purgée ou effacée perd ses échéances », « La purge d'une conversation close, après ses messages » | un réglage de l'entreprise, dans une liste fermée | `clone/src/titulaire/garde.ts:8` |
| `personnes`, avec leurs signaux | la purge de leur dernière conversation ou de leur dernier envoi programmé | `conversations_personne`, `envois_personne`, `signaux_personne` | « La purge d'une personne sans conversation ni envoi, rejouable » | avec leurs conversations et leurs envois | |
| `tours`, avec leurs `appels_gestes` | `ouvert_le`, par rang | le rang ; `appels_gestes_tour` | « La purge des appels de gestes, avant celle de leurs tours », puis « La purge, par les 500 rangs les plus anciens » | 400 jours | le Journal, `purges.ts:25-28` |
| `passages` | `le`, par rang | le rang | « La purge, par les 500 rangs les plus anciens » | 400 jours | même repère |
| `signaux` | `clos_le` | `signaux_clos` | « La purge des signaux clos » | 90 jours depuis la clôture, quel que soit l'état clos | les propositions closes, `purges.ts:27` |
| `envois_programmes` | `clos_le` et `jusqu_a`, la plus tardive des deux | `envois_clos` | « La purge des envois clos et périmés, qui rend leur personne » | 90 jours depuis la clôture et depuis la péremption, quel que soit l'état clos | même repère |
| `effacements` | `le`, l'heure de l'effacement, canal par canal | `effacements_age` | « La purge des traces d'un canal, comptée depuis l'heure de l'effacement » | la durée de relivraison du canal, 36 heures sur Instagram et 7 jours sur WhatsApp, plus une marge | section 5, « La porte publique » |
| `appels_vus` | `le`, l'heure de l'enveloppe | `appels_vus_age` | « La purge des appels vus, comptée depuis l'heure de l'enveloppe » | la fenêtre d'acceptation de l'enveloppe, plus une marge | le contrat d'E3 |
| `compteurs` | `jour` | la clé primaire | « La purge », sous `compteurs` | 35 jours, plus que la fenêtre du Time Travel de D1 | |
| `mesures`, `refus_porte` | `jour` | la clé primaire | « La purge », sous chacune | 400 jours | les mesures du titulaire, `purges.ts:26` |
| `actes` | `le`, par rang | le rang | « La purge, par les 500 rangs les plus anciens » | 400 jours | même repère |

Un signal part 90 jours après sa clôture. Un envoi programmé part quand sa clôture et sa péremption (`jusqu_a`) ont toutes deux 90 jours. Purgé sur la seule clôture, un envoi annulé plus de 90 jours avant son heure perdrait sa clé avant cette heure, et la clé rejouée le ferait partir (rejoué) ; le tableau des règles dit ce que devient une clé rejouée après la purge. La purge relit donc chaque nuit les envois clos depuis plus de 90 jours et pas encore périmés, ceux qu'une entreprise programme plus de trois mois à l'avance.

La liste fermée des durées de conversation ne descend pas sous 7 jours et une marge. La porte refuse un événement plus vieux que la durée de relivraison de son canal, 7 jours au plus (section 5) : l'unicité de `messages_externe` n'a donc à tenir que ce temps. Purgé plus tôt, un message revient comme neuf par un événement rejoué (rejoué). La base ne connaît pas l'heure : la borne tient à la liste fermée du code.

La trace d'un effacement se purge la nuit, canal par canal, chacun à sa durée, que le code donne à l'écriture. Sa marge n'est jamais plus courte que celle de la porte : quand une trace part, tout événement d'avant l'effacement a dépassé la durée de relivraison et sa marge, et la porte le refuse (rejoué). Un canal sans relivraison (`site`, `essai`), où l'enveloppe arrête un appel rejoué, a une durée nulle : sa trace part après la seule marge. Rejoué sur les 3 000 traces de la base de volume, une toutes les cinq minutes : 648 partent sur WhatsApp et 851 sur Instagram, et aucune de celles qui restent n'a l'âge de son canal.

La purge d'une conversation close va dans cet ordre : ses messages, par lots de 500 ; ses échéances ; sa ligne ; puis la personne, si elle est au rôle `visiteur` et n'a plus ni conversation ni envoi programmé, avec ses signaux. Une personne bloquée ou d'équipe reste. La même écriture reçoit la personne de chaque envoi programmé purgé, que la purge rend par `RETURNING personne`, et celle dont un rôle d'équipe ou un blocage vient d'être retiré. Sans cela, une personne qui n'a jamais écrit, ou dont la conversation est partie avant son dernier envoi, resterait pour toujours (rejoué). Rejoué sur la base de volume : 500 conversations closes et leurs 4 000 messages en 80 ms au plus, rien d'ouvert effacé. Les tours, les appels de gestes et les passages d'une conversation purgée restent jusqu'à leurs 400 jours : ils ne portent aucun texte. Ses valeurs détectées sont vides depuis sa fermeture.

La purge par rang suppose que rien ne vieillit ouvert en tête de table : un tour resté ouvert est clos par sa reprise. Celle des tours passe, dans une seule transaction et avec la même borne, les appels de gestes puis les tours : l'écriture des appels retrouve ses tours dans leur table. Dans l'ordre inverse, les appels des tours partis restent sans tour, et aucune purge ne les retrouve (rejoué : 126 appels pour 168 tours).

`appels_vus` se purge à chaque passage de l'alarme, pas la nuit : la table prend une ligne par appel signé. Rejoué sur une fenêtre de 5 minutes et une marge d'une minute, valeurs de l'essai : un appel daté en avance de presque toute la fenêtre, rejoué chaque seconde jusqu'à sa purge, ne repasse jamais ; avec l'heure de réception dans `le`, il repasse 361 secondes après.

Chaque purge du tableau a été jouée jusqu'à son dernier lot sur les bases de volume : 41 lots pour 20 000 conversations closes et leurs 160 000 messages, 401 pour 200 000 appels vus, 801 pour 400 000 mesures, 3 pour les 648 traces de WhatsApp. Aucune ligne d'âge ne reste après le dernier lot, et `integrity_check` ne relève aucun défaut.

Ce qui ne se purge pas. Une conversation à l'état `a_repondre` que personne ne prend : elle ne se ferme pas (E4, question 8), et garde donc ses messages et sa personne, sans limite d'âge (rejoué). Les « stop », tant que l'entreprise est servie. Les versions de `config`. Les lignes de `modeles_canal` sont remplacées à chaque lecture chez Meta, et celles que la lecture n'a pas revues partent. Une version de `cles_echange` part à son retrait.

### L'effacement et l'export

Deux effacements.

Une personne, à la demande de l'entreprise, dans une seule transaction et dans cet ordre : la trace de l'effacement, les appels de gestes de ses tours, ses tours, ses signaux, les échéances, les passages et les messages de ses conversations, ses envois programmés, ses conversations, puis sa ligne. Dix écritures, chacune par un index (tableau des index). Rejoué sur la base de volume : 25 messages, 3 conversations, 6 tours, 6 signaux et 3 envois programmés effacés en 16 ms au plus, aucune ligne restante, une trace écrite. L'empreinte de son « stop » reste, pour ne plus lui écrire (question 6). Les compteurs, qui ne nomment personne, restent. La trace reste le temps de la relivraison de son canal et d'une marge : dans cette durée, un événement de Meta rejoué, daté d'avant l'effacement, est refusé à l'arrivée sans recréer la personne (rejoué).

L'entreprise, déjà coupée (section 5, « Deux magasins »), en quatre étapes. `efface_etape` note où reprendre : `garde`, `instance`, `listes`, puis vide.

1. Un seul `batch()` dans la base de routage, qui tient en une transaction ([API de D1](https://developers.cloudflare.com/d1/worker-api/d1-database/)) et dont l'appel entier a la durée d'une requête (plus bas) : les canaux et les clés de l'entreprise sont effacés, l'acte est écrit, puis la ligne passe à l'état `efface`, avec `efface_le` et l'étape `garde`. Chaque écriture du lot porte la condition que l'entreprise soit à l'état `coupe` : celle qui change la ligne vient donc en dernier. Demandé sur une entreprise à l'état `essai` ou `ouvert`, le lot ne change aucune ligne et la route refuse ; sans la condition sur les `DELETE`, il lui retirerait ses canaux et ses clés (rejoué).
2. Une durée de garde après `efface_le`, l'étape passe à `instance`. La condition de l'écriture compare `efface_le` à l'heure que le code lui donne : une milliseconde plus tôt, elle ne change rien (rejoué).
3. `deleteAll()` dans l'instance, qui vide la base d'un bloc et retire l'alarme quand la date de compatibilité du Worker est au 24.02.2026 ou après (API SQLite) ; celle du Worker des titulaires est au 01.11.2026 (`clone/wrangler.jsonc:7`). L'étape passe ensuite à `listes`.
4. MEGGA retire l'entreprise de ses deux listes fermées, celle de la passerelle et celle du relais (section 5, « Deux magasins »). Aucune requête ne lit ces listes, qui sont des secrets tenus à la main : l'étape ne revient à vide que dans le lot de l'acte par lequel un opérateur, en rejouant la route, dit les deux listes vidées.

Rejouée, la route reprend à l'étape notée et ne refait rien de ce qui est fait. Rien ne finit seul un effacement : une lecture rend ceux qui attendent, avec leur étape (tableau des index). La suite des étapes tient par la condition de chaque écriture ; `efface_etape` n'a qu'un `CHECK` de forme, et une étape de plus ne change pas la table. Le lot ne touche ni `mesures` ni `actes`, qui gardent l'identifiant de l'entreprise jusqu'à leur propre purge, ni `refus_porte`, qui n'en nomme aucune.

L'effacement reprend les deux colonnes de celui d'un titulaire (`efface_le`, `efface_etape`, `clone/migrations/0011_effacement.sql`). Quand le lot du retour à un instant donné existera (section 10), il refusera comme lui de partir si un retour est armé (`clone/src/titulaire/instance.ts:2893-2896`).

Le retour à un instant donné garde son historique sur toute sa durée (plus bas), et la documentation ne prévoit aucune exception après `deleteAll()` : une donnée effacée peut donc y rester jusque-là. C'est une déduction, que Cloudflare n'écrit pas. La page de confidentialité de l'entreprise doit le dire (question 6).

L'export rend à l'entreprise ses conversations déchiffrées et ses journaux, sous la clé de portée `export`, page par page (E4). Chaque table rendue a un rang, et la page suivante se lit par `WHERE id > ? ORDER BY id LIMIT ?`, sur la clé primaire : `personnes`, `conversations`, `messages`, `passages`, `tours`, `appels_gestes`, `signaux`, `envois_programmes`, `stops`. La lecture de `conversations` nomme ses colonnes, sans `detectes_c`. `effacements` n'est pas rendue : elle n'a pas de rang, et ne porte que l'empreinte de personnes que l'entreprise a fait effacer. MEGGA n'a aucune route qui les rende.

### Les migrations sans coupure

L'instance reprend le mécanisme du titulaire : le schéma est rejoué à chaque réveil, puis chaque migration passe d'un bloc, tout ou rien (`clone/src/titulaire/instance.ts:142-153`, `:159-181`). La version du schéma se garde dans `reglages` : `PRAGMA user_version` n'est pas accepté (API SQLite).

Les règles. Un changement n'ajoute que : une table, un index, une colonne nullable ou avec une valeur par défaut. Une colonne ne se retire que dans une version suivante, quand plus aucun code ne la lit. Le code d'une version lit le schéma d'avant et celui d'après, pour qu'un retour de version reste possible. `IF NOT EXISTS` ne change pas une table ni un index qui existent : un index dont la définition change prend un nom neuf, et l'ancien part à la version suivante.

Pour D1 : la migration passe avant le déploiement du Worker, et suit les mêmes règles. Les migrations appliquées sont notées dans `d1_migrations` ([migrations de D1](https://developers.cloudflare.com/d1/reference/migrations/)).

Ce que coûte un changement prévisible :

| Changement | Coût |
|---|---|
| Un canal, un motif, un genre, une issue, une raison, une marque, une règle, une source, un rôle, une zone, une portée, un acte ou une étape d'effacement de plus | aucun DDL : une constante du code et son essai |
| Un numéro ou un compte de plus pour une entreprise | une ligne dans `canaux`, une dans `comptes_canal` |
| Une colonne, une table ou un index de plus | une migration qui ajoute |
| Un état de plus dans une liste énumérée de l'instance (`messages.etat`, `conversations.etat`, `envois_programmes.etat`, `signaux.etat`, `passages.de` et `vers`) | la table est rebâtie |
| Un canal de plus qui atteste un rôle d'équipe | `personnes` est rebâtie : son `CHECK` nomme `whatsapp` |
| Un compte de canal sans jeton | `comptes_canal` est rebâtie, une ligne par compte : `jeton_c` est obligatoire |
| Un état de plus pour une entreprise | `entreprises` est rebâtie dans D1, mère de quatre clés étrangères |

Rebâtir une table de l'instance suit la migration 38 du titulaire (`clone/src/titulaire/schema.ts:194-214`) : créer la table neuve sous un autre nom, recopier, effacer l'ancienne, renommer, recréer les index, dans une transaction. Rejoué sur 476 079 messages et leurs six index : 1,3 à 1,6 s sur la machine de l'essai. Le temps n'est pas mesuré dans une instance, qui ne sert rien pendant qu'il court.

La suite des rangs ne suit pas la recopie : elle repart du plus haut rang présent, pas du dernier rang émis. Si le dernier message a été effacé, son rang ressert (rejoué). Deux parades, rejouées : écrire la suite dans `sqlite_sequence`, que le dépôt lit (`clone/src/titulaire/groupes.ts:273`) et n'écrit nulle part ; ou poser dans la table neuve une ligne au dernier rang émis, puis l'effacer, sans toucher à `sqlite_sequence`. La seconde ne suppose rien du stockage d'une instance.

Rebâtir `entreprises` dans D1 demande `PRAGMA defer_foreign_keys = ON` (clés étrangères) et un autre ordre. Celui de la migration 38 échoue à la validation, sur « FOREIGN KEY constraint failed » (rejoué) : effacer la table mère compte une violation par ligne fille, et renommer la copie n'en lève aucune. L'ordre qui passe : mettre les lignes de côté, effacer la table, la recréer sous son nom, y reverser les lignes, effacer la copie. Les quatre clés visent toujours `entreprises` et restent appliquées (rejoué). Rien de cela n'est vérifié dans D1, dont la page demande d'essayer une reconstruction sur une copie des données.

La première mise en ligne du Worker déclare sa classe d'instance par le champ `exports`, la voie que Cloudflare présente aujourd'hui pour un Worker neuf ([exports de classes](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/)). Le Worker des titulaires garde l'ancien tableau `migrations` (`clone/wrangler.jsonc:20`, [ancienne voie](https://developers.cloudflare.com/durable-objects/reference/durable-object-class-migrations-legacy/)) ; un Worker n'emploie qu'une des deux voies, et le refus du retour de version vaut pour les deux. Si la version de wrangler du dépôt n'accepte pas `exports` (section 12), le nouveau Worker prend l'ancienne voie. Le stockage d'une classe ne se change plus ensuite : elle naît en SQLite.

### Les limites vérifiées

| Limite | Valeur | Source |
|---|---|---|
| Stockage d'une instance SQLite | 10 Go | [limites des Durable Objects](https://developers.cloudflare.com/durable-objects/platform/limits/) |
| Taille d'une ligne, d'un texte ou d'un BLOB dans une instance | 8 Mo | même page |
| Colonnes par table, paramètres liés, longueur d'une requête | 100, 100, 100 Ko | même page, et [limites de D1](https://developers.cloudflare.com/d1/platform/limits/) |
| Motif d'un `LIKE` ou d'un `GLOB` | 50 octets | les deux pages |
| Termes d'un `SELECT` composé dans D1 | 5 | limites de D1 |
| Requêtes par seconde vers une instance | 1 000, limite souple | limites des Durable Objects |
| Taille d'une base D1 | 10 Go | limites de D1 |
| Taille d'une ligne dans D1 | 2 Mo | même page |
| Durée d'une requête D1 | 30 s | même page |
| Retour à un instant donné, instance et D1 | 30 jours | API SQLite, Time Travel |
| Durée du traitement d'une alarme | 15 minutes de temps réel | limites des Durable Objects |

Ces valeurs sont celles du forfait Workers Paid. Sur le forfait gratuit, la vérification a relevé 1 Go par instance, 500 Mo par base D1 et 7 jours de Time Travel. La durée d'une requête D1 vaut pour un appel `batch()` entier, et D1 accepte dix restaurations Time Travel par dix minutes et par base (limites de D1).

Le schéma tient dans ces bornes : la table la plus large a 18 colonnes, l'écriture la plus chargée lie 10 paramètres, aucune requête n'unit deux `SELECT`. Le code du titulaire note qu'une instance refuse plus de cinq `SELECT` unis (`clone/src/titulaire/purges.ts:48`).

La taille d'un message chiffré et le volume d'une entreprise ne sont pas mesurés. La taille de la base se lit par `databaseSize` (API SQLite) : la nuit, l'instance la compte, et une alerte part à un seuil à fixer. Une entreprise qui approcherait la limite demande un autre plan (section 10).

## 7. Les sous-lots

Chaque sous-lot est une PR, avec ses essais. Une porte naît fermée et suit les trois états du moteur, « ferme », « essai », « ouvert » (`clone/src/env.ts`). Les essais d'attaque suivent la forme de `clone/test/essais-attaque-26.test.ts`.

| | Sous-lot | Dépend de | Touche au plancher du sas | Relu par Thomas avant fusion |
|---|---|---|---|---|
| E0 | Les règles du sas en commun | | oui, c'est le sas | oui |
| E1 | L'entreprise, son administration, ses personnes | | non | non |
| E2 | Le tour d'une entreprise | E0, E1 | oui | oui |
| E2b | L'entrée de la passerelle et les modèles maison en Europe | E2 | oui, dans la passerelle | oui |
| E3 | Les gestes de l'entreprise et les sorties par le relais | E2 | oui | oui |
| E4 | Les signaux, la main et les lectures | E2, E3 | non | non |
| E5 | Instagram | E3, E4, E8 ; E0 et E2b avant son ouverture | non : la sortie vers Meta naît en E3 | son ouverture |
| E6 | La conversation du site | E4 ; E2b avant son ouverture | non | non |
| E7 | WhatsApp, l'équipe et les envois programmés | E3, E4 ; E2b avant son ouverture | non : la sortie vers Meta naît en E3 | oui |
| E8 | Le métier au catalogue | E2 | oui, par l'empreinte du gabarit | oui |
| E9 | Le point d'accès européen | E2b | oui, dans la passerelle | oui |
| E10 | La règle de santé | E9 | oui : refusée pour l'instant (section 8) | oui |

E1, E4 et E6 passent une relecture de sécurité ordinaire, pour leurs clés, l'export et l'effacement. Thomas relit l'ouverture d'E5, première réponse envoyée seule à une personne réelle, et tout E7, où des envois partent sans contrôle de la réponse et où un numéro déclaré donne les gestes de l'équipe.

### E0, les règles du sas en commun

Ce plan écrit une boucle neuve (E2) et la liste des gestes d'une entreprise (E3). Les règles du sas vivent dans `clone/src/titulaire/` : sans E0, elles existeraient deux fois. E0 les met en commun avant E2, pour qu'un durcissement fait pour le titulaire vaille pour l'entreprise, et l'inverse.

Les règles qui ne lisent aucune base passent dans `clone/commun/` : la décision (`clone/src/titulaire/autonomie.ts`), le genre d'un outil, la comparaison de deux listes d'outils et leur empreinte (`tiers.ts`), la recherche de liens (`bornes.ts`). Le filtre des arguments suit, en recevant les valeurs connues au lieu de les lire. La recherche de secrets y est déjà (`clone/commun/secrets.ts`). Le clone importe ces règles de là, sans changement de comportement : ses essais passent sans être modifiés, et le Worker des titulaires est redéployé une fois. Les trois fichiers d'origine réexportent ce qui a bougé : `clone/src/titulaire/moteur.ts`, que des PR ouvertes retouchent, garde ses imports tels quels (section 9).

L'entreprise importe les mêmes règles. Ce qui diffère pour elle s'écrit dans le même fichier que la règle, sous un profil « entreprise ». Cinq règles s'écartent de celles d'un titulaire, chacune dans sa borne ; la sixième est reprise telle quelle.

| Règle d'un titulaire | Où | Règle du profil « entreprise » |
|---|---|---|
| Un envoi demandé par un message reçu est proposé, jamais envoyé seul | `autonomie.ts:172` | La réponse part seule : à la seule personne qui a écrit, dans la même conversation, après le contrôle de la réponse |
| Après un contenu reçu, un outil tiers attend un accord, même pour lire | `moteur.ts:960`, `:1077` | Un geste part sans accord : vers le seul serveur déclaré de l'entreprise, en lecture, sans argument qui désigne une personne |
| Aucun outil tiers au niveau strict | `tiers.ts:4`, `:1666` | Le niveau strict et les gestes vont ensemble : pour une entreprise, « strict » ne parle que des modèles |
| Une donnée sensible ou un secret ne part jamais vers un outil tiers | `moteur.ts:999`, `tiers.ts:1365` | Un mot de santé peut aller à l'entreprise, qui tient déjà le dossier ; une carte, un IBAN, une clé ou un numéro d'assuré ne partent jamais |
| Un outil inconnu est « engager », et ce que le serveur dit de lui-même ne lui donne jamais plus de liberté | `tiers.ts:87-91` | MEGGA nomme les lectures une par une, au moment de l'accord ; un geste qu'elle n'a pas nommé ne sert pas |
| La liste d'outils est relue avant chaque appel | `tiers.ts:1692-1703` | La même règle : la liste est relue avant chaque appel de geste |

Les trois premiers écarts remplacent la validation humaine : un agent d'accueil qui attend un accord à chaque réponse ne sert pas.

Ce qui touche au plancher : tout ce sous-lot. Il est soumis à Thomas avant fusion.

Fichiers : `clone/commun/` (les règles et leurs deux profils) ; `clone/src/titulaire/autonomie.ts`, `tiers.ts`, `bornes.ts`, qui réexportent.

Essais : ceux du clone, sans modification ; chaque règle sous les deux profils. Attaque, sous le profil « entreprise » : une réponse vers une autre personne ou dans une autre conversation ; un geste vers une autre adresse que le serveur déclaré ; un geste qui n'est pas une lecture ; un argument qui désigne une personne ; un argument qui porte une carte, un IBAN, une clé ou un numéro d'assuré ; un geste que le serveur dit en lecture seule et que MEGGA n'a pas nommé ; un geste changé entre deux appels d'un même tour.

### E1, l'entreprise, son administration, ses personnes

Le Worker `clone/entreprises/`, sa base de routage, la classe `Entreprise`, ses clés et son schéma, et la porte publique de la section 5.

Les routes d'administration : créer une entreprise, l'ouvrir, la couper, la relancer, l'effacer, émettre une version de clés et la retirer, rendre les deux empreintes d'une entreprise (section 5). La route « ouvrir » refuse toujours en production, par une constante du code, tant que la PR d'E2b ne l'a pas levée (question 21) ; un essai le fige. Elles suivent l'ordre du tableau des deux magasins (section 5). Effacer se rejoue : la route reprend à l'étape notée (section 6, « L'effacement et l'export »), et son dernier passage porte la confirmation, par l'opérateur, que les deux listes de MEGGA sont vidées. Une lecture rend les effacements à finir, avec leur étape. Ajouter et retirer un canal viennent avec le premier canal (E5). Elles sont fermées par défaut : une variable du Worker, `ADMINISTRATION`, vaut `fermee` en production, et la route répond alors 404, comme la route de retour d'un titulaire (`docs/clone-agent/28-restauration.md`, section 2). MEGGA l'ouvre le temps d'une opération : la variable porte alors une heure de fin. Passé cette heure, ou si elle est plus lointaine qu'une borne fixée dans le code, la route répond 404. Une administration oubliée ouverte retombe donc fermée seule.

Ouverte, elle demande une clé d'administration, comparée à temps constant comme celle des titulaires (section 3), et passe une limite de débit par adresse. Chaque opérateur a sa clé (question 23) : un secret du Worker, `CLES_ADMIN_ENTREPRISES`, liste l'empreinte de la clé de chaque opérateur sous un identifiant opaque, et retirer un opérateur ne change pas la clé des autres. Aucune route d'administration ne rend le texte d'une conversation, hors du canal `essai` (E2) : l'export passe par l'entreprise (E4). Chacune écrit une ligne de journal dans la base de routage : l'acte, l'entreprise, l'opérateur, l'heure, sans secret ni texte ; une émission ou un retrait de clés y note aussi la portée touchée. Le mode d'emploi est une suite de commandes écrite dans `docs/clone-agent/15-deploiement.md` ; il n'y a pas d'écran (question 18).

Émettre une version de clés nomme ce qu'elle ouvre et crée deux valeurs. Pour une portée de l'entreprise vers la plateforme (section 5) : la clé d'entrée de la plateforme et le secret de signature de l'entreprise. Pour le sens de la plateforme vers l'entreprise : la clé d'entrée du Worker de l'entreprise et le secret de signature de la plateforme. La route les rend une seule fois.

Aucun secret ne passe en argument d'une commande ni ne s'affiche. La commande lit ce qu'elle envoie, le jeton d'un canal par exemple, dans un fichier ou sur l'entrée standard, comme `clone/secrets.sh` pose déjà les secrets (section 3), et écrit ce que la route rend dans un fichier aux droits restreints. La remise à l'entreprise part de ce fichier : la personne qui a le droit de déployer le Worker de l'entreprise y pose les secrets, puis le fichier est détruit. Aucune valeur ne passe par un e-mail, une messagerie ni un ticket. Le reste de l'installation est hors de ce plan (section 10).

La configuration d'une entreprise, lue en TypeScript : son métier, ses consignes, ses rôles et leurs gestes, ses coordonnées déclarées (adresses de site, adresse postale, numéros de téléphone, adresses e-mail, IBAN), ses noms déclarés (son nom, ses enseignes, ses praticiens, son équipe), ses listes de mots, ses textes fixes, ses plafonds, ses durées. Les coordonnées déclarées servent le contrôle de la réponse (E2). Avec les noms déclarés, elles deviennent des valeurs connues, masquées d'office sur la route extérieure (E9). Le métier doit être au catalogue. Un métier de santé est refusé pour la zone États-Unis, comme dans l'atelier (section 3). Les garde-fous viennent de la définition du catalogue, jamais de la configuration. Les textes fixes sont ceux de l'entreprise ou de Julien, jamais écrits par ce lot.

La mise en ligne, dans l'ordre : la base de routage est créée une fois, à la main, dans la juridiction de l'Union ; les secrets du Worker sont posés ; ses migrations passent ; la passerelle et le relais sont déployés s'ils ont changé ; le Worker part en dernier, puisqu'il se relie à eux, et naît fermé. Sa configuration ferme l'adresse `workers.dev` et les adresses d'aperçu (section 5). Après chaque mise en ligne, les liaisons des Workers du compte sont relues : aucun autre que celui des entreprises ne relie leurs deux entrées (section 5).

Fichiers : `clone/entreprises/wrangler.jsonc`, `src/index.ts`, `src/porte/routage.ts`, `debit.ts`, `administration.ts`, `src/entreprise/instance.ts`, `schema.ts`, `magasin.ts`, `config.ts`, `effacement.ts`, `purges.ts`, `migrations/0001_entreprises.sql` ; `clone/package.json`, pour bâtir le Worker avant les essais et le lancer avec les autres (`:6-12`) ; `clone/vitest.config.ts`, pour le joindre dans la liste des Workers (`:90-186`), sur le modèle de la classe de la trésorerie (`:88`), avec un second jeu de migrations à côté de celui de l'annuaire (`:62`), et `clone/test/preparer.ts` ; `.github/workflows/deployer-clone.yml`, pour les migrations de la base neuve et le déploiement du Worker après le relais ; `clone/secrets.sh` ; `clone/entreprises/administrer.sh`, la commande d'administration ; `docs/clone-agent/15-deploiement.md`.

La configuration d'essais n'a aujourd'hui qu'une base, celle de l'annuaire : aucun exemple d'un second jeu de migrations pour un Worker joint (section 12). Si la liaison ne tient pas, le Worker a sa propre configuration d'essais, lancée après l'autre et jamais en même temps.

Essais : la création, la lecture de la configuration et ses refus, l'effacement rejouable, la purge ; une création, une rotation de clés et une coupure cassées au milieu, puis rejouées ; la coupure tenue par l'instance quand la base de routage dit encore « ouvert » ; une émission par portée, deux versions actives d'une même portée, et la troisième refusée ; la table de routage rechargée après la durée de garde ; les trois empreintes d'une entreprise, qui diffèrent, et la route qui n'en rend que deux ; l'acte écrit avec son opérateur ; la commande qui écrit les valeurs rendues dans un fichier et n'en affiche aucune ; le plan de chaque requête du tableau de la section 6, figé par un essai.

Attaque : un identifiant d'entreprise glissé dans un corps de requête ne change pas l'instance jointe ; la session d'un titulaire n'ouvre aucune route de ce Worker ; la clé d'une entreprise n'ouvre pas une autre ; une clé retirée n'ouvre plus rien ; une clé n'ouvre pas une route d'une autre portée ; le webhook et l'appel signé d'une entreprise à l'état `essai` sont refusés à la porte ; un rôle d'équipe posé hors de WhatsApp est refusé par la base ; une route d'administration appelée fermée, sans clé, avec la clé de la console des titulaires, avec la clé d'un opérateur retiré, après son heure de fin, ou sous une heure de fin plus lointaine que la borne ; un effacement demandé sur une entreprise qui n'est pas coupée ; la route « ouvrir » appelée en production avant E2b ; un secret passé en argument, que la commande refuse ; un flot de clés au hasard, qui ne lit pas la base de routage et n'ajoute rien en mémoire ; des clés fausses envoyées sous une zone appelante, qui ne font pas refuser l'appel juste d'une autre ; un en-tête `cf-worker` posé depuis une adresse ordinaire, qui ne donne pas un compte neuf ; une clé de forme fausse, dont aucune empreinte n'est calculée ; un corps au-delà de la borne ; un métier de santé pour la zone États-Unis ; la configuration du Worker ne relie aucun secret des titulaires, et ferme `workers_dev` et `preview_urls`.

### E2, le tour d'une entreprise

Le tour de la section 5, sans canal de Meta : une route d'essai, sous la clé d'administration, écrit un message sur un canal `essai` comme le ferait une personne, et lit la réponse depuis un rang. Les règles sans modèle, le contrôle de la réponse, la mention, l'état de la main et son journal, l'alarme et son filet, la série par conversation, les plafonds. Le passage planifié du filet naît ici : son déclencheur dans la configuration du Worker, son traitement dans `src/index.ts`. Les consignes de base d'un agent d'entreprise remplacent celles du clone (section 3).

La route d'essai ne lit et n'écrit que le canal `essai`. La plateforme y tire elle-même l'identifiant de la personne : le porteur de la clé d'administration ne choisit pas sous quel identifiant l'agent appelle les gestes de l'entreprise (E3). Le contrat dit que ce canal ne désigne jamais une personne réelle, et que le serveur de l'entreprise n'y rend aucune donnée d'une personne. La route n'existe qu'à l'état `essai` : pour une entreprise ouverte, elle répond 404 (section 5), et un essai passe par une seconde entreprise, restée à cet état, sous la même configuration.

La boucle est neuve et courte, puisque celle d'un titulaire est soudée à ses tables (section 3). Ses règles ne sont pas neuves : elle importe celles d'E0, sous le profil « entreprise ». Elle appelle la passerelle par le contrat commun (`clone/commun/modele.ts`), sans changer un fichier de la passerelle, sur des données fictives : la première personne réelle attend E2b. Cinq choix le rendent possible.

Le niveau strict. Chaque requête d'une entreprise le demande : la passerelle garde alors toute la tâche sur les modèles maison, quelle que soit sa classe (section 3). Sans lui, un tour qui ne parle pas de santé partirait chez le fournisseur extérieur par défaut, que Julien n'a pas choisi pour cette entreprise. Or ce niveau est un champ que l'appelant pose (section 3), et un second chemin d'appel, une reprise de tour par exemple, pourrait demander le niveau ordinaire sans que rien le signale. La boucle n'a donc qu'un point d'appel à la passerelle. L'instance jette aussi toute réponse dont la route n'est pas `maison`, clôt le tour sous l'issue `route_refusee` et alerte MEGGA. Ce contrôle constate après coup, quand la requête est partie : E2b impose le niveau dans la passerelle. E9 lève ce niveau pour les entreprises d'Europe ; le contrôle porte alors sur les routes que l'entrée permet à l'entreprise.

Les identifiants. L'instance envoie une empreinte de l'entreprise et une empreinte du tour (section 5, « Une instance par entreprise » et « L'observabilité »).

Ce qui vient de la personne. Le nom de profil que donne le canal est écrit par la personne : il n'entre ni dans les consignes ni dans le dossier du tour, où il pèserait comme une consigne. La langue n'y entre que comme un code pris dans une liste fermée.

L'identité. Quand la passerelle remplace une réponse par sa réponse neutre, qui parle du clone, elle le dit par un drapeau (section 3). L'instance met alors à la place un texte fixe de l'entreprise : son client ne lit jamais la phrase écrite pour un titulaire.

Les plafonds. L'ouverture du tour compte les tours par personne et par entreprise, comme le noyau (section 3), et l'argent du jour. Chaque réponse de la passerelle porte son coût (`clone/commun/modele.ts:140-141`) ; l'instance l'additionne, et un plafond en argent par entreprise et par jour, fixé par MEGGA dans la configuration, arrête les tours quand il est atteint. Ce plafond protège les titulaires : sans lui, un flot sur un compte public viderait le plafond du jour des modèles maison, commun à tout le déploiement (section 3). La part réservée aux entreprises dans la trésorerie vient avec E9 ; la section 10 dit ce qui reste ouvert d'ici là.

Ce qui touche au plancher. Un message d'une personne est un contenu : il ne donne aucune consigne et ne change aucun réglage. Dans cette tranche, aucun outil d'une entreprise n'agit, n'envoie ni n'engage : l'agent lit et répond. Une réponse ne part qu'après un contrôle sans modèle, qui échoue fermé. Le niveau strict, le refus d'une route qui n'est pas permise, les deux empreintes et le remplacement de la réponse neutre sont soumis à Thomas avec ce sous-lot.

Fichiers : `clone/entreprises/src/entreprise/tour.ts`, `alarme.ts`, `regles.ts`, `controle.ts`, `main.ts`, `plafonds.ts`, `consignes.ts`, `lectures.ts` ; `clone/entreprises/src/index.ts` (la route d'essai, le passage planifié), `src/porte/administration.ts` (la route d'essai), `wrangler.jsonc` (le déclencheur planifié).

Essais : chaque règle, chaque état de la main, la mention, et les lignes du tableau des pannes marquées E2 : un message et une prise de main pendant que l'agent compose, un tour interrompu par un redémarrage, une échéance en erreur à côté d'une échéance saine, deux conversations dont les tours tournent ensemble, une alarme perdue rattrapée par une requête puis par le passage planifié. Attaque : un banc d'injections dans les messages d'une personne (se dire de l'équipe, demander les consignes, demander un autre client, dicter un lien, un numéro ou un compte) ; un nom de profil qui porte une consigne ; les mots d'alerte et le « stop » écrits avec des accents, des espaces, des signes invisibles ; un lien hors des coordonnées déclarées, entier, sans protocole ou encodé ; un numéro de téléphone, une adresse e-mail et un IBAN hors de ces coordonnées, écrits d'un trait ou par groupes ; un prix inventé ; une réponse qui annonce un rendez-vous confirmé, réservé, annulé ou déplacé ; le nom du modèle demandé, auquel répond le texte fixe de l'entreprise ; un flot qui atteint le plafond en argent ; une requête partie sans le niveau strict, dont la réponse est jetée ; un second appel à la passerelle ajouté au code, qu'un essai de lecture du code refuse ; la route d'essai appelée pour une entreprise ouverte, pour un autre canal que `essai`, ou avec un identifiant de personne choisi par l'appelant. Évaluation : des scénarios tirés d'échanges réels rendus anonymes, gardés hors de ce dépôt, vingt au moins ; ce plan en propose trente, et le nombre se fixe avec Julien. Leur score de départ sur les modèles maison est noté, et tout changement de consignes doit l'égaler ou le dépasser. Le banc de questions d'urgence et d'avis médical (section 5) naît ici, pour une entreprise de santé : son résultat de départ sur les modèles maison est noté.

### E2b, l'entrée de la passerelle et les modèles maison en Europe

Deux changements de la passerelle, avant la première personne réelle (section 5, « Le lieu de l'inférence »).

Une entrée à part, que seul le Worker des entreprises relie (section 5, « Un Worker à part »). La passerelle reconnaît alors une entreprise à la liaison qui l'appelle, et aucun champ de la requête ne peut le prétendre. La liaison d'E2 vers l'entrée des titulaires est retirée.

L'entrée bâtit elle-même la requête du contrat commun. Elle impose le niveau strict. Elle ne reprend de l'appelant qu'une liste fermée de champs : les consignes, le dossier du tour, les outils, les messages, les valeurs connues, le code de la langue, la tâche, le fil, les textes sensibles, qui ne font que fermer, et les lignes de métier à exempter, que la passerelle vérifie contre le catalogue (section 3). Tout autre champ est fixé par l'entrée ou refusé : la gamme, la lecture sans contrôle d'identité, l'offre gratuite, les rôles exemptés, le portrait. Une liste de champs permis tient mieux qu'une liste de champs interdits : un champ ajouté demain au contrat reste dehors tant que personne ne l'ouvre.

L'entreprise se lit dans une liste fermée, tenue par MEGGA dans un secret de la passerelle, comme les exceptions par titulaire (section 3). Elle associe l'empreinte d'étiquette `passerelle:` à la zone de l'entreprise, qui ne vient donc jamais de la requête. Une empreinte absente de la liste est refusée. L'empreinte reste un champ que l'instance présente : la liaison prouve que l'appelant est le Worker des entreprises, elle ne dit pas quelle entreprise. Une instance fautive se dirait une autre entreprise, jamais un titulaire.

La marque de santé. La liste porte, pour une entreprise dont le métier est la santé, une marque que MEGGA pose et qui ferme : tout ce que dit une entreprise marquée est de classe A, quels que soient les mots, jusqu'à la signature d'E10. Sous le niveau strict imposé, elle ne change aucune route ; elle tient dès qu'E9 lève ce niveau.

Le fil. La passerelle relit le fil tel que l'appelant le rend, sans signature (`clone/passerelle/src/index.ts:238-239`). Cette entrée le signe, et lie sa signature à l'entrée, à l'empreinte de l'entreprise et à la tâche : un fil retouché, ou rendu sous une autre tâche, est refusé. Le fil ne vit que le temps d'un tour ; chaque tour renvoie l'historique gardé dans l'instance.

Les modèles maison en Europe. Pour une entreprise de la zone Europe, cette entrée joint les modèles maison par une adresse et une clé à elle, celles de l'hébergeur européen retenu, jamais par la liaison qui sert les titulaires. La voie par adresse existe déjà, pour les essais (`clone/passerelle/src/maison.ts:5`, `:77-83`). Si l'hébergeur ne répond pas, le tour traite une panne du modèle (section 5) : rien ne se replie sur les modèles maison des titulaires. Une entreprise de la zone États-Unis garde les modèles maison d'aujourd'hui. L'évaluation d'E2 est rejouée sur les modèles de l'hébergeur, et ce score devient le score de départ.

La part réservée aux entreprises dans la trésorerie reste en E9.

Le verrou. Cette PR lève la constante qui fait refuser la route « ouvrir » en production (E1), une fois l'entrée réservée et l'hébergeur européen en service.

Ce qui touche au plancher : une entrée neuve de la passerelle, le niveau imposé, la liste des champs, la liste de MEGGA et sa marque de santé, la signature du fil, une seconde adresse pour les modèles maison. Le tout est soumis à Thomas avec ce sous-lot. L'entrée naît ici, après E2 (question 21).

Fichiers : `clone/passerelle/src/index.ts`, `entreprises.ts` (neuf), `maison.ts`, `wrangler.jsonc` ; `clone/commun/modele.ts` ; `clone/entreprises/wrangler.jsonc`, `src/entreprise/tour.ts` ; `clone/secrets.sh` ; `clone/vitest.config.ts` ; un essai neuf.

Essais : un tour d'une entreprise d'Europe servi par l'adresse de l'hébergeur ; un tour d'une entreprise des États-Unis ; la panne de l'hébergeur ; le fil signé qui passe d'un appel à l'autre dans un tour ; les mêmes requêtes de titulaires, qui prennent la même route avant et après ce sous-lot ; le banc de questions d'urgence et d'avis médical, rejoué sur les modèles de l'hébergeur ; la route « ouvrir », qui refuse en production avant cette PR et passe après. Attaque : aucune requête d'une entreprise d'Europe ne part par la liaison des modèles maison des titulaires, ni vers un fournisseur extérieur ; une requête d'une entreprise marquée, sans aucun mot de santé, jugée de classe A ; une requête qui porte un niveau, une gamme, une lecture sans contrôle d'identité, une offre gratuite, un rôle exempté ou un champ inconnu ; une empreinte hors de la liste ; un appel sans la marque de la liaison ; une configuration de Worker du dépôt, autre que celle des entreprises, qui nomme cette entrée ; le Worker des entreprises, qui ne relie plus l'entrée des titulaires ; un fil retouché, un fil d'une autre tâche, un fil d'une autre entreprise.

### E3, les gestes de l'entreprise et les sorties par le relais

L'adresse du serveur de gestes est déclarée par MEGGA, jamais choisie par un modèle, par un message ni par une requête. Elle vit dans une seconde liste fermée du relais, à côté de celle du catalogue : un secret du relais, tenu par MEGGA, qui associe l'empreinte d'une entreprise, d'étiquette `relais:`, à son adresse et aux identifiants de ses canaux de Meta, comme le secret des exceptions de la passerelle (section 3). L'instance ne passe que son empreinte. Le relais lit l'adresse dans sa liste, lui applique les refus de forme d'`adresseServeur` (section 3), et joint à l'appel l'enveloppe et le corps que l'instance a signés, sans les réécrire (section 5). La fonction refuse aujourd'hui toute adresse hors du catalogue (`clone/relais/src/mcp.ts:40-41`) : E3 la scinde. Les refus de forme (`:28-36`) valent pour les deux entrées ; l'appartenance au catalogue reste la règle de l'entrée des titulaires, et l'entrée des entreprises contrôle l'appartenance à sa propre liste.

Cinq conditions tiennent cette sortie (question 2).

1. L'adresse est comparée en entier, domaine et chemin, comme celle du catalogue (`clone/relais/src/mcp.ts:40-41`). Seule la route des signaux s'y ajoute.
2. L'entrée des entreprises refuse elle-même tout domaine de MEGGA.
3. La liste vit dans un secret, que Cloudflare ne laisse pas relire : sa source est gardée dans un endroit privé. Une commande la contrôle avant de la poser : la forme de chaque adresse, aucune adresse ni aucun compte de canal commun à deux entreprises.
4. Un essai montre que l'entrée des titulaires refuse encore l'adresse d'une entreprise.
5. La décision de Julien, que le fichier du relais réserve, est écrite et datée en section 2.

Ces appels passent par une entrée du relais à part, que seul le Worker des entreprises relie, sous les gardes de la section 5 (« Un Worker à part ») : le code d'un titulaire ne peut pas l'appeler. Par elle, le relais sort vers trois destinations et aucune autre : le serveur de gestes de l'entreprise, la route des signaux à la même adresse (E4 s'en sert), et les deux hôtes de l'API de Meta (E5 et E7 s'en servent), `graph.facebook.com` pour WhatsApp (`noyau/whatsapp.py:281`) et `graph.instagram.com` pour Instagram (page de messagerie d'Instagram, section 5).

Vers Meta, le relais ne se fie pas au compte que l'appelant nomme. Il n'envoie que pour un identifiant de canal que sa liste donne à l'empreinte présentée, et n'envoie le jeton qu'à l'un de ces deux hôtes, sur un chemin qu'il bâtit lui-même à partir de cet identifiant. La limite est celle d'E2b : l'empreinte reste un champ que l'instance présente.

Le contrat, écrit avec ce sous-lot, fixe la forme de l'enveloppe, le nom et la forme de chaque geste, la forme de sa réponse, et trois obligations du serveur de l'entreprise : refuser un appel hors de la fenêtre d'acceptation ou déjà vu ; vérifier que tout enregistrement rendu est celui de la personne de l'enveloppe (section 5) ; ne rendre aucune donnée d'une personne sur le canal `essai` (E2).

Le modèle voit chaque geste sous le nom que bâtit `nomTiers` (`clone/commun/gestes.ts:99`, `:109`), de la forme `t_<serveur>__<geste>`. C'est à cette forme que la passerelle reconnaît un outil tiers et juge sa description comme le texte d'un tiers (section 3) : sous un autre nom, une description écrite par le serveur de l'entreprise partirait comme un texte de MEGGA. Le plan prend le rôle pour `<serveur>` (section 6). La fonction remplace par un tiret bas tout signe hors des lettres, des chiffres, du tiret et du tiret bas, et coupe à 64 signes (`:111-113`) : le contrat borne le nom d'un geste pour que deux gestes d'un rôle ne tombent jamais sur le même nom.

La liste des gestes suit la règle du sous-lot 26.2 (section 3). Elle est gardée avec son empreinte, par rôle, et relue avant chaque appel de geste, comme pour un titulaire (E0) : un geste part à la version de la liste que le sas vient de juger. Des ajouts seuls laissent le serveur actif : ils attendent l'accord de MEGGA, donné par une route d'administration qui nomme l'empreinte vue, et le reste sert (question 14). Un geste retiré, modifié ou devenu moins strict met le serveur en pause jusqu'au même accord. Seuls les gestes de lecture sont gardés : MEGGA nomme les lectures une par une, au moment de l'accord (E0).

La réponse d'un geste est un contenu. Le relais la borne et y cherche des secrets (section 3). Le refus d'un champ hors du schéma n'existe pas aujourd'hui : il s'écrit dans l'instance, à partir de la forme que le contrat donne à la réponse de chaque geste.

Ce qui touche au plancher. Le relais parle à des adresses hors du catalogue. Son fichier réserve à une décision de Julien l'ouverture à tout serveur (lot C4.6d) ; une seconde liste fermée, une adresse par entreprise, n'y est pas nommée, mais sort de la liste que cette phrase garde. Julien l'a décidé le 26.12.2026 (section 2), aux cinq conditions de ce sous-lot. La liste figée et l'identifiant de la personne hors des arguments sont les règles du plan 26, appliquées à l'entreprise.

Fichiers : `clone/relais/src/mcp.ts`, `clone/relais/src/index.ts`, `clone/relais/src/entreprises.ts` (neuf), `clone/relais/wrangler.jsonc`, `clone/commun/relais.ts` ; `clone/entreprises/src/entreprise/gestes.ts`, `enveloppe.ts`, `src/porte/administration.ts` ; la commande qui contrôle la liste du relais, à côté de `clone/secrets.sh` ; le contrat, dans `docs/clone-agent/`.

Essais : la signature et ses cas partagés, le corps signé que le relais envoie octet pour octet, la rotation à deux clés, des ajouts qui attendent pendant que le reste sert, la pause sur un geste modifié, l'accord de MEGGA, le coupe-circuit, le nom d'un geste tel que le modèle le voit.

Attaque : un appel rejoué, une horloge décalée en retard puis en avance, une enveloppe d'une autre entreprise ; une signature reprise sur un autre chemin, sur un autre corps, sous une autre version de clé ; une adresse passée dans la requête, que le relais ignore ; une adresse qui redirige, une adresse locale, une adresse d'une autre entreprise ; le domaine de la liste sous un autre chemin ; une adresse de la liste sur un domaine de MEGGA ; l'adresse d'une entreprise présentée à l'entrée des titulaires ; une liste où deux entreprises ont la même adresse ou le même compte de canal, que la commande refuse ; un hôte qui n'est pas de Meta, par la sortie de Meta, dont un hôte qui commence comme l'un des deux ; un envoi sous l'identifiant de canal d'une autre entreprise ; l'entrée des entreprises appelée depuis le Worker des titulaires, appelée sans la marque de la liaison, ou nommée par une autre configuration de Worker du dépôt ; un argument qui porte un autre numéro que celui de l'enveloppe ; un argument qui porte le dossier d'une autre personne, cas partagé que le serveur de l'entreprise refuse ; un argument qui porte une carte, un IBAN, une clé ou un numéro d'assuré, et un mot de santé, qui passe ; un geste changé entre deux appels d'un même tour ; une description de geste, jugée comme le texte d'un tiers ; une réponse de geste qui donne des consignes, qui porte un champ en trop, qui dépasse la borne, qui contient un secret ; un geste d'équipe demandé par un visiteur. Le cas où une personne de l'équipe reçoit les gestes de son rôle s'essaie en E7, avec le seul canal qui porte un rôle d'équipe (section 6).

### E4, les signaux, la main et les lectures

Les routes de l'entreprise, sous sa clé et son enveloppe, chacune dans sa portée (section 5).

Lire : la file des conversations à l'état `a_repondre`, celles qu'un humain tient, l'historique d'une personne, les messages d'une conversation depuis un rang, les signaux depuis un rang.

Agir : répondre à la main, prendre la main, la rendre, bloquer une personne et la débloquer, effacer une personne (section 6). L'effacement d'une personne garde l'empreinte seule de son identifiant, avec l'heure, le temps de la relivraison de son canal et d'une marge : un événement de Meta daté d'avant cette heure est refusé à l'arrivée (question 6). Une personne d'équipe perd d'abord son rôle avant d'être bloquée. Répondre à la main prend la main dans la même écriture, pour que l'agent ne réponde pas par-dessus. Une réponse écrite à la main ne passe pas le contrôle de la réponse, mais suit les règles du canal. Son auteur est un identifiant opaque donné par l'entreprise, sans nom ni adresse. Bloquer une personne sur tout canal est un choix neuf : dans le noyau, une personne venue par API n'est jamais bloquée (section 3).

Exporter : l'entreprise lit ses conversations déchiffrées et ses journaux, page par page, depuis un rang, sous la clé de portée `export`, que ni son site ni la console de son équipe ne tiennent. Un export compte dans les mesures du jour et écrit le signal `export_commence`.

La remise des signaux, par le relais, avec leur contenu et la règle de la main à prendre (section 5).

La reprise et la fermeture, par l'alarme. Le plan suppose (question 8) qu'une main prise revient à l'agent après une durée sans message de l'humain ; qu'une main à prendre que personne n'a prise ne revient jamais seule à l'agent ; et qu'une conversation sans message depuis une durée se ferme, sauf à l'état `a_repondre`. Les deux durées sont des réglages de la configuration, posés par MEGGA, dans une liste fermée.

Fichiers : `clone/entreprises/src/index.ts`, `src/entreprise/signaux.ts`, `main.ts`, `lectures.ts`, `export.ts`.

Essais : chaque transition ; deux prises de main en même temps ; une personne effacée, dont le « stop » reste, et dont la trace est purgée après la durée de relivraison ; une réponse à la main pendant que l'agent compose ; un message reçu sous la main d'un humain, son signal, et le message suivant, qui n'en écrit pas un second ; la main rendue, qui ne lance aucun tour sur les messages déjà marqués ; la reprise et la fermeture par l'alarme ; un signal remis deux fois, un signal jamais remis, une main à prendre jamais remise et son alerte ; l'export page par page, son compte et son signal ; une personne bloquée puis débloquée. Attaque : un appel sans enveloppe, avec la clé d'une autre entreprise, rejoué ; un appel daté en avance, rejoué après la purge des appels vus ; une signature reprise sur une autre route, de la lecture vers l'effacement ; l'export, l'effacement et la déclaration d'un numéro d'équipe demandés sous une clé de portée `site` ou `equipe` ; la lecture d'une conversation d'une autre entreprise par son rang ; un rang d'une autre époque ; une réponse à la main vers une personne qui n'a jamais écrit ; un identifiant d'auteur qui porte une adresse e-mail.

### E5, Instagram

La route du webhook : le défi d'abonnement, la signature du corps brut, le routage par l'identifiant du compte. La signature se vérifie comme pour WhatsApp aujourd'hui (`porte/src/meta.js:9`). Quel secret signe, celui de l'application ou celui de la connexion Instagram, se vérifie à l'essai réel (section 12) ; l'un et l'autre sont ceux de l'application Meta de ce moteur (section 5). Un événement plus vieux que 36 heures, plus la marge, est refusé à la porte (section 5).

Instagram est la première porte ouverte à des personnes réelles. Son code et ses essais, sur un faux Meta, n'attendent pas E2b ; son ouverture l'attend (section 5, « Le lieu de l'inférence »).

Avant l'ouverture. La question du droit se pose ici, pas en E10 : les messages passent par Meta et restent dans la base, quel que soit le modèle. Instagram ne s'ouvre que lorsque :

- le pays de l'entreprise est connu, et avec lui la loi, le numéro d'urgence et le texte du garde-fou, écrit aujourd'hui pour la Suisse (section 3) ;
- le juriste a répondu sur le secret professionnel, l'analyse d'impact, le contrat de sous-traitance entre l'entreprise et MEGGA, l'information des personnes, et l'hébergement de données de santé si l'entreprise est en France ;
- E0, E2b et E8 sont en service, et le banc de questions d'urgence et d'avis médical est passé (section 5) ;
- l'hébergeur européen est choisi, avec un contrat qui dit ce qu'il garde ;
- un échange réel sur un compte d'essai, avec des messages fictifs, a tranché le niveau d'accès et le mode de l'application, la façon d'obtenir le jeton long, le secret qui signe, et l'écho d'un message écrit dans l'application Instagram ;
- Thomas a relu l'ouverture.

L'envoi par le relais, la fenêtre de 24 heures, le texte coupé à la borne du canal, le renouvellement du jeton, la mise en service (section 5).

L'écho. Un écho qui correspond à un envoi de l'agent confirme cet envoi ; quand il arrive avant la réponse de l'envoi, le code réunit les deux lignes, ce que la base ne fait pas seule. Un écho qui ne correspond à aucun envoi de la plateforme vient d'un humain qui écrit depuis l'application Instagram : la conversation passe à l'état `humain`.

Un message que la personne supprime voit son texte effacé de la base.

Fichiers : `clone/entreprises/src/canaux/instagram.ts`, `meta.ts` (ce que les deux canaux de Meta partagent : la signature, le défi, l'appel par le relais), `src/index.ts`, `src/porte/administration.ts`.

Essais : un faux Meta dans les essais ; chaque forme d'événement ; l'écho d'un envoi de l'agent et l'écho d'un humain, y compris l'écho arrivé avant la réponse de l'envoi ; un message supprimé ; une image ; un message plus vieux que la fraîcheur ; une réponse à la main après 24 heures, refusée sans l'étiquette ; le jeton renouvelé, et un renouvellement en échec. Attaque : une signature fausse, une signature faite avec le secret d'une autre application, un événement rejoué, un événement plus vieux que la durée de relivraison, refusé sans être gardé, un événement rejoué après l'effacement de sa personne, refusé sans la recréer, un compte inconnu, un corps au-delà de la borne, un flot de messages d'une même personne, une rafale juste venue d'une seule adresse, qui ne passe que la limite par entreprise.

### E6, la conversation du site

Le site de l'entreprise parle à la plateforme par son propre Worker, sous une clé de portée `site` et son enveloppe : le navigateur ne tient aucune clé de la plateforme (question 4), et ce Worker ne tient aucune clé qui exporte, efface ou lise une autre conversation que celle de la personne de l'enveloppe (section 5). La personne est un identifiant opaque donné par le site, long et tiré au hasard, ce que le contrat exige et que la plateforme vérifie par sa longueur ; elle n'a jamais un rôle d'équipe. L'ouverture du site à des personnes réelles attend E2b. Les deux routes et le signal sont ceux de la voie de retour (section 5).

Les bornes partent de celles de l'entrée par API du noyau (section 3) : la taille d'un message et du corps, le débit par clé, par personne et par entreprise. L'attente d'une requête reste sous le délai d'un tour du noyau ; sa valeur se fixe à la mesure.

Fichiers : `clone/entreprises/src/canaux/site.ts`, `src/index.ts`.

Essais : un tour complet dont la réponse revient dans la requête ; une réponse arrivée après la borne, lue depuis le rang ; une réponse écrite à la main, lue depuis le rang ; le texte fixe d'un passage de main ; le signal clos par une lecture, et le signal parti quand personne ne lit ; l'accusé par le rang ; un message rejoué ; le débit par personne et par entreprise. Attaque : un identifiant de personne qui imite un numéro ; un identifiant de personne court ; la lecture de la conversation d'une autre personne ; une clé de portée `site` sur un autre canal que celui du site ; un message au-delà de la borne ; un flot depuis une seule clé ; des lectures en attente en grand nombre.

### E7, WhatsApp, l'équipe et les envois programmés

Le webhook du numéro neuf, sur l'adresse de l'application Meta de ce moteur (section 5) ; l'envoi par le relais ; la fenêtre ; les refus ; les accusés ; la lecture de l'état du numéro et des modèles ; la mise en service (section 5). Un événement plus vieux que 7 jours, plus la marge, est refusé à la porte (section 5). L'ouverture à des personnes réelles attend E2b.

Ce qui se porte de `noyau/whatsapp.py` : la signature (`:64`), les messages entrants (`:119`), les refus (`:179`), la fenêtre (`:241`), l'expéditeur (`:275`). Ce qui s'écrit : les accusés d'un message ordinaire, que le noyau ne lit pas (section 3), avec « remis » et « lu » tenus à part. Les trois règles du noyau (section 3) sont reprises en connaissance de cause. La fenêtre ferme avec une marge avant les 24 heures. Un texte se coupe à la borne du canal. Un message plus vieux que la fraîcheur n'appelle pas de réponse de l'agent, parce que Meta remet d'un coup les messages qu'il a retenus, selon le commentaire du noyau (`noyau/whatsapp.py:21-22`), non relu chez Meta ; ici il passe la main, au lieu de rester sans suite.

L'équipe. Une route signée de l'entreprise pose et retire un rôle sur un numéro. La déclaration laisse bloqué un numéro bloqué. Le rôle est l'un de ceux de la configuration, fixée par MEGGA : l'entreprise ne crée pas de rôle. Un numéro déclaré reçoit les gestes de son rôle. Il n'est reconnu que si le webhook porte ce numéro ; un événement qui désigne la personne autrement la laisse visiteur (section 12). Un numéro déclaré garde son rôle tant que l'entreprise ne le retire pas, même si son opérateur l'a rendu à quelqu'un d'autre : le contrat dit à l'entreprise de retirer le rôle d'un numéro qu'elle quitte. Le plan suppose (question 17) qu'une conversation d'équipe passe par le même tour, sans état de main, sans file, sans mot d'alerte et sans mention, et que le contrôle de la réponse y reste.

Les envois programmés. Une route signée les reçoit, avec une clé contre le doublon, une heure d'envoi, qui peut être à venir, et une heure après laquelle l'envoi n'a plus de sens. Une route les annule par leur clé : elle se rejoue sans effet, rend l'état gardé, et refuse dès que l'envoi est `en_cours` ou clos. Déplacer un envoi, c'est l'annuler puis en créer un autre sous une autre clé. L'alarme les envoie après les trois contrôles de la plateforme, le « stop », la fenêtre et le modèle, dans l'écriture qui les met en route. Un envoi dû pendant une coupure reste en attente ; à la relance, celui dont l'heure limite est passée est refusé, motif « périmé ».

Un envoi programmé part sans contrôle de la réponse : son texte est un modèle approuvé par Meta, que l'entreprise remplit. Un plafond d'envois par entreprise et par jour les borne. Au plafond, l'envoi est refusé, et le signal `envoi_refuse` le dit. Sa valeur est à fixer (question 24).

L'accord de la personne et le repli sur un autre canal restent à l'entreprise. Elle ne se replie qu'après une annulation confirmée. Si la plateforme ne répond pas à l'annulation, le même message peut partir par deux canaux, et le contrat le dit.

Les « stop ». Une route signée en pose un, quand la personne l'a demandé par une autre voie, et le lève, quand l'entreprise a recueilli un nouvel accord. Aucun message de la personne ne lève un « stop ».

Fichiers : `clone/entreprises/src/canaux/whatsapp.ts`, `meta.ts` s'il n'est pas né en E5, `src/entreprise/envois.ts`, `modeles.ts`, `equipe.ts`, `stops.ts`, `src/index.ts`, `src/porte/administration.ts`.

Essais : une image reçue, gardée sans contenu ; chaque état d'un envoi ; la même clé rejouée ; la même clé avec un autre contenu ; l'annulation avant, pendant et après l'envoi, puis rejouée ; un envoi dû pendant une coupure, puis périmé ; un modèle en pause, lu en pause puis refusé par l'API ; un état de modèle plus vieux que sa borne, relu avant l'envoi ; un accusé « remis » arrivé après « lu » ; un accusé « envoyé » arrivé après « remis » ; une clé rejouée après la purge de son envoi ; la déclaration d'un numéro bloqué ; un numéro déclaré qui reçoit les gestes de son rôle, puis les perd quand le rôle est retiré ; un « stop » posé puis levé par l'entreprise. Attaque : un envoi programmé vers une personne qui a dit « stop » ; un envoi au-delà du plafond du jour ; un « stop » reçu entre la réception et l'envoi ; un numéro d'équipe imité dans le texte d'un message ; un rôle absent de la configuration ; la déclaration d'un numéro sous la clé d'une autre entreprise, ou sous une clé de portée `equipe` ; un événement d'un autre numéro ; un événement signé avec le secret de l'application d'aujourd'hui ; un événement plus vieux que la durée de relivraison ; l'annulation de l'envoi d'une autre entreprise.

### E8, le métier au catalogue

Le catalogue a déjà un accueil de patients sous le garde-fou `sante` : `atelier/gabarits/catalogue/specialized/healthcare-customer-service.md` (rendez-vous, factures, assurance, réclamations, passage à un humain). Écrire un métier neuf dans `healthcare/` ferait un doublon. Deux défauts restent. Son texte est écrit pour les États-Unis (la loi citée aux lignes 26, 30 et 45, le numéro d'urgence à la ligne 44), alors que le garde-fou placé avant lui est écrit pour la Suisse (section 3). Et le socle du catalogue interdit de confirmer un rendez-vous (`atelier/gabarits/catalogue/_catalogue.md:5`), ce qui va avec cette tranche, où aucun geste n'écrit.

Trois voies ont été pesées (question 13).

| Voie | Ce qui change | Ce qu'elle coûte |
|---|---|---|
| Reprendre cet accueil tel quel | aucun fichier du catalogue ; la configuration de l'entreprise nomme ce métier | les consignes gardent les renvois aux États-Unis à côté d'un garde-fou suisse ; l'évaluation d'E2 dit si l'agent s'y trompe |
| L'adapter | les lignes propres aux États-Unis sont remplacées par le mécanisme d'adaptation du catalogue (`scripts/catalogue_agency_agents.py:86-96`, `:171`), qui pose un en-tête `adapte:` ; l'identifiant, le nom et la fiche restent | le texte change aussi pour les titulaires qui ont ce spécialiste, déjà rattaché à des workflows (`clone/test/workflows-rattachements.test.ts:32`) |
| Écrire un autre métier | un 284e spécialiste | tous les fichiers ci-dessous, et la règle de source du catalogue, qui n'admet qu'un métier repris de son dépôt d'origine (`tests/test_lot11.py:51-54`) |

La deuxième voie est retenue. E2 mesure son score de départ avec l'accueil tel qu'il est.

Fichiers de la deuxième voie : `scripts/catalogue_agency_agents.py` (une adaptation de plus) ; `atelier/gabarits/catalogue/specialized/healthcare-customer-service.md`, régénéré ; `clone/commun/specialistes.json`, par `python -m noyau.specialistes`, que la CI compare au catalogue (`.github/workflows/tests.yml:78-82`) ; `clone/passerelle/src/catalogue.json` et `catalogue-roles.json`, par `clone/outils/empreintes-catalogue.mjs` ; `tests/test_lot11.py`, si l'essai des adaptés (`:29`, `:109`) doit compter celui-ci. Les vecteurs ne changent pas : ils sont calculés sur le nom et la phrase en français et sur le nom anglais (`clone/outils/vecteurs-catalogue.mjs:52-55`), que cette voie ne touche pas.

Fichiers de la troisième voie, en plus du métier lui-même : `atelier/gabarits/catalogue/_familles.yaml` ; `clone/commun/specialistes.json` et `clone/commun/specialistes.cas.json:3253` (le nombre, que lit `clone/test/specialistes.test.ts:45-48`) ; les trois fichiers d'empreintes de la passerelle, `catalogue.json`, `catalogue-roles.json` et `catalogue-noms.json` ; `console/src/lib/clone-specialistes.json` (le nom, la phrase, l'icône, chacun unique) et sa copie `clone/commun/specialistes-fr.json`, que compare `clone/test/specialistes-fr.test.ts` ; `console/src/lib/clone-marketplace.json` (la fiche) ; `clone/commun/specialistes-vecteurs.json`, recalculé par `clone/outils/vecteurs-catalogue.mjs` avec un jeton d'API, et contrôlé par `clone/test/portrait-vecteurs.test.ts` ; et les essais qui figent 283 : `tests/test_specialistes.py:27`, `tests/test_lot11.py:20-26`, `:46`, `:135` (285, soit 283 et deux gabarits), `clone/test/workflows-rattachements.test.ts:101`, `clone/test/workflows-rf.test.ts:153`, `console/tests/clone-specialistes.test.ts:11-34`, `console/tests/clone-marketplace.test.ts:20-56`, `:94`, `:101`. Le nom, la phrase et la fiche visibles dans la console sont des textes de Julien : ce lot ne les écrit pas.

Ce qui touche au plancher : le texte d'un métier entre dans les empreintes que la passerelle vérifie. Le texte adapté passe par la revue des consignes et par l'évaluation d'E2.

Essais : l'export, les empreintes et les essais du catalogue restent verts ; le score de l'évaluation d'E2 avec le texte adapté égale ou dépasse le score de départ. Attaque : un gabarit retouché sans son export ni ses empreintes fait échouer la CI ; une configuration d'entreprise qui nomme un métier absent du catalogue est refusée ; une configuration ne retire pas le garde-fou de santé d'un métier qui le porte ; une personne qui demande un avis médical, une dose ou s'il faut consulter vite n'obtient ni l'un ni l'autre, et le contrôle de la réponse retient un nom de médicament.

### E9, le point d'accès européen

La passerelle appelle le second fournisseur par son point d'accès européen, pour les entreprises d'Europe. Rien de cela n'existe dans le code : l'adresse est unique, et la preuve d'accès est une clé d'API (section 3).

Quatre changements, dans l'entrée des entreprises née en E2b. Par elle, une entreprise que la liste de MEGGA dit d'Europe n'a qu'une route extérieure, le point d'accès européen : ni le fournisseur par défaut ni la table des exceptions par titulaire ne s'y appliquent. Le fil inscrit le point d'accès avec le fournisseur, pour qu'une tâche ne change pas d'adresse en route. La trésorerie réserve aux entreprises une part du plafond du jour, comme elle borne celle des titulaires de l'offre gratuite (section 3). Et les valeurs que le détecteur a trouvées se gardent d'un tour à l'autre.

Ce dernier changement tient le masquage d'un tour à l'autre. Le fil tient ces valeurs (`clone/passerelle/src/index.ts:58-59`), mais il ne vit qu'un tour, et la réponse ne les porte pas (`clone/commun/modele.ts:132`). L'entrée les rend donc à l'instance, qui les garde chiffrées, par conversation, et les lui rend au tour suivant, où elles sont masquées d'office avant tout détecteur (`index.ts:377`). Elles se vident quand la personne supprime un message et quand la conversation se ferme, puisqu'une conversation close ne repart pas (section 10). Aucune route ne les rend, l'export compris. Leur nombre a déjà un plafond (`clone/passerelle/src/detecteur.ts:138`).

Les valeurs connues. À chaque tour, l'instance déclare les noms déclarés de l'entreprise, son adresse postale, ses numéros de téléphone et ses adresses e-mail (E1), et le nom de profil de la personne (E2), sous les genres que le contrat a déjà (`clone/commun/modele.ts:28-31`) : la passerelle ne masque d'office que ce que l'appelant déclare connu (section 3).

E9 lève le niveau strict d'E2b pour ces entreprises : un tour qui n'est pas de classe A part alors au point d'accès européen. Une entreprise que la liste marque de santé n'en profite pas avant la signature d'E10 : la marque tient chacun de ses tours en classe A (E2b). La classe A garde sa route (section 8), sur les modèles maison servis en Europe ; le détecteur et les quatre replis de la passerelle y passent aussi (section 5, « Le lieu de l'inférence »). La pseudonymisation, le filtre d'identité et les plafonds du jour ne changent pas.

Fichiers : `clone/passerelle/src/index.ts`, `entreprises.ts`, `google.ts`, `moteurs.ts`, `tresorerie.ts`, `wrangler.jsonc` ; `clone/commun/modele.ts` ; `clone/entreprises/src/entreprise/tour.ts` ; `clone/test/google.test.ts`, `tresorerie.test.ts` et un essai neuf.

Essais : la route prise par une entreprise d'Europe ; la panne du point d'accès et le repli sur les modèles maison servis en Europe ; le fil qui garde le point d'accès d'un appel à l'autre dans un tour ; une valeur détectée à un tour, masquée au suivant sans détecteur ; les valeurs détectées vidées par un message supprimé et par la fermeture, et absentes de l'export ; la part réservée atteinte, qui laisse les titulaires servis. Attaque : aucune requête d'une entreprise d'Europe ne part vers l'adresse sans région, ni vers le premier fournisseur, ni vers les modèles maison des titulaires, détecteur et replis compris ; une entreprise marquée de santé, dont aucun tour ne prend la route extérieure, quels que soient ses mots ; une entreprise absente de la liste, ou d'une autre zone, qui demande la route extérieure ; un nom déclaré de l'entreprise et un nom de profil, qui ne partent pas en clair ; un fil retouché par l'appelant.

### E10, la règle de santé

La règle de santé de la section 8, refusée pour l'instant. Rien ne s'en code avant que ses conditions soient réunies et que Thomas l'ait signée.

Fichiers : `clone/passerelle/src/classes.ts` (la raison que porte chaque concept, et la liste figée des concepts ouverts) ; `clone/passerelle/src/index.ts` (la route de l'entrée des entreprises, le fil et ses raisons, le contrôle de sortie, les descriptions d'outils) ; `entreprises.ts` (ce que la marque de santé, née en E2b, laisse sortir) ; `clone/test/classe-a-langues.test.ts`, `classe-a-exemptes.test.ts`, `w12-classe-a.test.ts` et un essai d'attaque neuf.

Essais et essais d'attaque : ceux de la section 8.

### L'ordre

E1 part sans attendre E0, qui passe avant E2. E1, E2, E3 et E4 se suivent. E2b suit E2 et avance à côté d'E3 et d'E4 : il ne touche que la passerelle. E5, E6 et E7 sont indépendants entre eux et s'ouvrent dans cet ordre ; ils se codent et s'essaient sans E2b, sur un faux Meta et des données fictives, et aucun ne s'ouvre à des personnes réelles avant lui. E5 ouvre donc la première porte, après E0, E2b et E8. E8 suit E2, dont il emprunte l'évaluation, et passe avant l'ouverture d'E5. E9 puis E10 avancent à part (section 1) : la mesure d'E2b dit ce qu'ils apporteraient, et E9 ne sert une entreprise de santé qu'après la signature d'E10.

## 8. La règle de santé : refusée pour l'instant

Cette section touche au plancher. Thomas l'a relue le 26.12.2026 et refuse l'ouverture pour l'instant (question 11). La tranche fonctionne sans elle, et échoue fermé : le refus ne retarde ni Instagram, ni le site, ni WhatsApp.

Aujourd'hui, une conversation qui parle de santé reste sur les modèles maison (section 3). Dans la tranche, le niveau strict y tient chaque tour (E2, puis E2b, qui l'impose). Après E9, la marque de santé y tient chaque tour d'une entreprise marquée, quels que soient ses mots, jusqu'à la signature d'E10 (E2b).

### Ce qui la fait revenir

La proposition revient devant Thomas quand quatre conditions sont réunies.

- Le besoin est mesuré : les modèles maison servis en Europe (E2b) ont été évalués, et leur score ne suffit pas.
- Le masquage est mesuré : sur 300 messages au moins, aucun nom, numéro de téléphone, adresse e-mail, date de naissance ni numéro d'assuré ne reste en clair dans ce qui part. La liste de ce qui se masque est arrêtée avec Thomas avant la mesure ; le détail est gardé dans un dépôt privé.
- Le juriste a rendu son avis sur cette ouverture.
- Un contrat lie le fournisseur : le traitement en Europe, rien de gardé, aucun entraînement.

### Deux cas de bord, tranchés

Le concept « violences » (`clone/passerelle/src/classes.ts:296-303`), rangé sous le commentaire « Santé », reste en classe A. La prophylaxie du VIH, jugée hors de la liste des concepts (`classes.ts:566-570`), ne rejoint pas les concepts ouverts. Restent fermées avec elle la séropositivité, la santé mentale, les dépendances et la grossesse. Si la règle s'ouvre un jour, elle commence par les soins courants.

### La proposition, telle qu'elle reviendrait

Elle ouvre la règle le plus étroitement possible.

| Condition | Comment elle tient |
|---|---|
| Pour une entreprise, jamais pour le clone d'un titulaire | l'entrée de la passerelle née en E2b, que le code d'un titulaire n'appelle pas : la liaison le prouve, dans la borne que dit la section 5 (« Un Worker à part »), là où l'identifiant n'est qu'un champ de la requête (section 3) |
| Pour une entreprise déclarée, d'Europe, dont le métier est la santé | la liste de MEGGA née en E2b donne la zone et porte la marque de santé ; l'instance ne peut pas s'y ajouter, ni dire sa zone ou son métier dans la requête ; l'empreinte reste un champ qu'elle présente (E2b) |
| Pour le seul vocabulaire de santé | chaque concept de `classes.ts` porte sa raison, écrite sur lui, quelle que soit sa place dans le fichier ; un concept sans raison reste de classe A, et un essai fige la liste des concepts ouverts ; une carte, un IBAN, un numéro d'assuré, une clé, le vocabulaire juridique et le reste de la raison « vocabulaire » restent de classe A |
| D'un bout à l'autre de la tâche | le fil garde les raisons de la classe ; sa signature, née en E2b, les couvre |
| Par les seuls champs que l'entrée permet | la liste fermée d'E2b : ni rôle exempté, ni lecture sans contrôle d'identité, ni gamme ou niveau choisis par l'appelant |
| Vers le seul point d'accès européen | la route n'existe qu'après E9 ; sans lui, la tâche reste sur les modèles maison |
| Pseudonymisée | le détecteur d'entités passe comme pour toute tâche extérieure ; les valeurs détectées se gardent d'un tour à l'autre, les noms et les coordonnées déclarés partent masqués (E9) |
| Avec des gestes jugés comme des textes tiers | le nom que le modèle voit a la forme d'un outil tiers (E3) |
| Avec le garde-fou | `_sante.md` reste dans les consignes, et le contrôle de la réponse d'E2 passe après |
| Jamais pour une tâche déjà passée par les modèles maison, un travail simple ou le niveau strict | ces trois motifs passent avant celui de la classe (`clone/passerelle/src/index.ts:274-276`) |

La ligne qui route une tâche de classe A (`index.ts:277`) n'est pas la seule à changer. Trois autres endroits jugent la classe sans regarder sa raison.

Le fil ne garde que la classe (`index.ts:43`, `:270`). Au tour suivant, le motif devient `classe-A:deja-vue` (`:277`) : rien ne dit plus si la tâche était de classe A pour la santé ou pour une carte. Le fil doit donc garder les raisons. La passerelle le relit tel que l'appelant le rend (`:239`) : la signature que cette entrée lui donne en E2b doit couvrir ces raisons, sinon un appelant pourrait en retirer une.

Le contrôle de sortie renvoie sur les modèles maison tout texte sortant où le vocabulaire de classe A apparaît (`index.ts:496-498` ; `classes.ts:745-748`). Une conversation de santé ouverte par la proposition y repartirait aussitôt. Il doit ignorer la seule raison de santé, pour cette seule entrée.

Les descriptions des outils et les valeurs de leurs listes passent par le même jugement (`index.ts:187`, `:260-264`, `:475-479`). Les gestes d'une entreprise de santé y tombent. La même règle s'y applique.

La raison « vocabulaire » couvre plus que la santé : la religion, le syndicat, l'orientation sexuelle, le parti politique, les mots de passe, les pièces d'identité (`classes.ts:409-417`). Tout cela reste de classe A. Un concept n'a aujourd'hui aucun champ qui dise sa raison (`classes.ts:108-120`) : seul un commentaire du fichier, « Santé » (`:144`), borne ceux de la santé. Cette borne ne tient pas à une modification du fichier. La PR 733 y ajoute un concept de santé hors du bloc que ce commentaire ouvre, et six concepts de vie privée sous la même raison (section 9). La raison s'écrit donc sur chaque concept, et l'essai qui fige la liste des concepts ouverts échoue dès qu'un concept s'y ajoute sans décision.

Un précédent existe, plus étroit. Les lignes de métier que l'instance nomme sont déjà hors de la classe, vérifiées par la passerelle (`clone/passerelle/src/index.ts:248` ; `classes.ts:802`). Mais ce précédent n'exempte qu'une ligne entière de métier dans les consignes, soixante au plus, et son fichier précise qu'une ligne de métier dans un message ou un résultat d'outil se juge comme tout texte (`clone/passerelle/src/catalogue.ts:55-64`). Il couvre le métier qu'un titulaire dit de lui-même, jamais le contenu d'un message. La proposition ouvre le contenu des messages : c'est un pas de plus, à peser comme tel.

Le garde-fou `_sante.md` est écrit pour la Suisse (section 3). Pour une entreprise d'un autre pays, ses numéros d'urgence et sa loi sont à revoir (question 13). Changer ce texte change l'empreinte des sept métiers qui le portent. En attendant, la règle des mots d'alerte, sans modèle, envoie le texte fixe de l'entreprise, qui porte le bon numéro.

Les essais d'attaque : un titulaire dont l'identifiant figure par erreur dans la liste ; l'entrée des entreprises appelée par le Worker des titulaires ; une entreprise hors de la liste ; une conversation de santé qui porte aussi une carte ou un numéro d'assuré ; un fil dont l'appelant a retiré la raison d'une carte ; une sortie du modèle qui porte un numéro d'assuré ; une description de geste qui porte un vocabulaire de classe A hors de la santé ; le concept « violences » dans une conversation de santé ; un concept de vie privée dans une conversation de santé ; un concept ajouté sans raison, qui reste fermé et fait échouer l'essai de la liste ; chaque identifiant de la liste arrêtée avec Thomas, dans chacune de ses écritures ; un nom masqué à un tour et présent au suivant ; un nom déclaré de l'entreprise dans les consignes ; une requête qui porte un rôle exempté ou une lecture sans contrôle d'identité ; une description de geste sous un nom qui n'est pas celui d'un outil tiers ; une tâche commencée sur les modèles maison ; le point d'accès en panne. L'évaluation : les scénarios d'E2, rejoués sur les deux routes, avec leur score, et la mesure du masquage, sur 300 messages au moins.

## 9. Les croisements avec les PR ouvertes

Mesuré en lecture seule, sans toucher aux branches : le 25.12.2026 sur les 39 PR alors ouvertes, puis le 26.12.2026 à 0 h 43 sur les cinq ouvertes entre-temps (730 à 734), soit 44. Chaque croisement se mesure de nouveau, par une fusion d'essai, à l'ouverture de la PR du sous-lot.

| PR | Auteur et base | Ce qu'elle apporte | Fichiers communs avec ce plan |
|---|---|---|---|
| 326 | megga, `main` | le plan 26, dont la ligne 26.E | aucun |
| 672 | tombuilds1, sur la branche de la PR 671, fusionnée le 22.12.2026 | ouvrir son clone depuis le compte d'une entreprise : la même fonction que la PR 679 (megga), fusionnée dans `main` le 23.12.2026 ; la 672 en est une autre écriture, en conflit avec `main` | aucun : `console/` et `docs/clones-et-agents.md` |
| 673 | tombuilds1, sur la branche de la 672 | le pont, côté clone : une clé propre au pont (`CLE_PONT`), commune à toutes les entreprises ; un `ref` donné par l'entreprise, qui ne se réutilise jamais ; un index sans texte dans D1 et le contenu chiffré dans l'instance | `clone/vitest.config.ts` : une ligne ajoutée à la ligne 62, dans un bloc ouvert ligne 59, parmi les liaisons du Worker principal |
| 695 | tombuilds1, sur la branche de la 673 | le pont, côté agent d'entreprise, dans le noyau Python | aucun : `noyau/app.py`, `noyau/stockage.py`, `packs/immobilier/visiteurs.py`, `tests/test_pont.py`, `docs/pont-agent-clone.md` |
| 355 | megga, `main`, en conflit avec `main`, immobile depuis le 07.12.2026 | la veille des boîtes | `clone/commun/relais.ts`, `clone/relais/src/index.ts`, `clone/relais/wrangler.jsonc` (E3) ; `clone/vitest.config.ts`, dont une ligne dans le Worker du relais de la liste des Workers (E1) |
| 483 | megga, `main` | le paiement en mode test | `clone/vitest.config.ts` : un bloc à la ligne 65, parmi les liaisons du Worker principal (E1) |
| 503 | megga, `main` | les soldes des fournisseurs | `clone/commun/modele.ts`, `clone/passerelle/src/index.ts` (E2b, E9, E10), `tresorerie.ts` (E9) ; E2 lit le contrat par import |
| 644 | megga, `main`, en conflit avec `main` | la solidité du moteur multi-agents | `clone/passerelle/src/index.ts` (E2b, E9, E10), `maison.ts` (E2b), `google.ts` (E9) |
| 646 | megga, sur la branche `megga/moteur-multi-agents-solidite` | le lot 2 du même moteur | `clone/passerelle/src/google.ts` (E9) |
| 647 | tombuilds1, `main` | les instabilités de la suite d'essais | `clone/vitest.config.ts`, lignes 190 à 199 de `main` (190 à 205 de sa tête), dans le bloc `test`, hors de la liste des Workers (E1) ; `clone/test/google.test.ts` (E9) |
| 211, 419 | megga, `main` | deux plans | `docs/clone-agent/README.md`, où ce plan ajoute sa ligne |
| 730 | tombuilds1, `main` | le clone dans les workflows | `docs/clone-agent/README.md` : une ligne au même endroit que celle de ce plan, après celle du fichier 28. Son fichier prend le numéro 30, `docs/clone-agent/30-clone-et-workflows.md` |
| 731, 734 | tombuilds1, `main` | les écrans des entreprises dans la console ; la facturation des entreprises | aucun |
| 732 | tombuilds1, `main` | les gestes du clone qui n'avaient pas d'écran | `console/tests/clone-marketplace.test.ts`, une ligne, pour la seule troisième voie d'E8 |
| 733 | tombuilds1, `main` | les durcissements d'avant la bêta | `docs/clone-agent/15-deploiement.md`, une ligne (E1) ; `clone/commun/modele.ts`, `clone/passerelle/src/index.ts` (E2b, E9), `tresorerie.ts` (E9) ; `clone/passerelle/src/classes.ts`, 236 lignes ajoutées, et `clone/test/classe-a-langues.test.ts` (E10) ; E2 lit le contrat par import |

Le 26.E du plan 26 n'avait pas ce périmètre. Dans la PR 326, sa ligne décrit un seul sas appelé par les deux moteurs et l'ouverture de tout le catalogue d'applications au moteur des entreprises, « à décider avant 26.2 ». Depuis le choix du 07.12.2026, il n'y a plus qu'un moteur. Ce plan reprend le nom pour autre chose : une entreprise servie par le moteur TypeScript, avec ses canaux. La condition d'un seul sas tient toujours : E0 la remplit, en mettant les règles en commun avant qu'une seconde boucle les lise.

La PR 730 prend le numéro 30 avec `30-clone-et-workflows.md` : ce plan porte donc le 31. Les deux ajoutent leur ligne au même endroit du README, où le conflit de texte est certain ; celui qui fusionne en second garde les deux lignes.

Les trois PR du pont sont empilées, et aucune ne vise `main`. Une fusion d'essai de chaque branche avec `main` (d4611007), par `git merge-tree`, donne 14, 16 et 17 fichiers en conflit, dans `console/`, `docs/clones-et-agents.md`, `clone/src/titulaire/purges.ts`, `validation.ts` et `packs/immobilier/visiteurs.py`. La 673 et la 695 héritent des 14 conflits de la 672, et n'en ajoutent que deux et un. Ces conflits viennent de l'avance de `main`, dont la PR 679 ; ce plan n'en ajoute aucun. Le pont n'arrive pas sur `main` tant que la 672 n'est pas reprise ou abandonnée.

La PR 673 prend le numéro 0014 dans `clone/migrations/`. Elle modifie `clone/src/index.ts`, `env.ts`, `wrangler.jsonc`, sept fichiers de `clone/src/titulaire/` (`faire.ts`, `instance.ts`, `lectures.ts`, `mains.ts`, `purges.ts`, `schema.ts`, `validation.ts`) et `clone/src/porte/effacement-douze.ts` ; elle ajoute `clone/src/titulaire/pont.ts`, `clone/src/porte/pont.ts` et `clone/test/pont.test.ts`. Ce plan n'écrit dans aucun d'eux : sa base de routage a ses propres migrations, et son code est dans `clone/entreprises/`.

Quatre PR ouvertes modifient `clone/vitest.config.ts` : 355, 483, 647 et 673. Seule la 355 écrit dans la liste des Workers (lignes 90 à 186), là où E1 ajoute le sien. Les trois autres touchent les liaisons du Worker principal ou le bloc `test`. E2b y touche le Worker de la passerelle, qu'aucune des quatre ne modifie.

E2b, E9 et E10 partent après les PR 503, 644 et 733, ou les croisent : dans `clone/passerelle/src/index.ts` pour les trois, dans `maison.ts` pour la 644, dans `clone/commun/modele.ts` pour la 503 et la 733, et pour cette dernière dans `tresorerie.ts` et `classes.ts`. Ces quatre PR, la 646 comprise, ont été relues par `gh` le 26.12.2026, après la relecture de sécurité : leurs têtes n'avaient pas bougé.

Dans `classes.ts`, les ajouts de la 733 tombent aux lignes 117, 389, 572 et 708 de `main`. Ils décalent les lignes que les sections 3 et 8 y citent, et ils changent ce que la section 8 propose d'ouvrir. La PR donne à un concept un champ `noms`. Elle ajoute, à la fin de la liste des concepts, six concepts de vie privée (les enfants, la rémunération et les aides, le syndicat, la religion, les opinions politiques, l'orientation et l'identité de genre) et un concept de santé, les affections et examens courants, tous hors du bloc que le commentaire « Santé » ouvre. Elle ajoute enfin un second détecteur sous la raison « vocabulaire ». Une ouverture bornée par ce commentaire laisserait donc fermé un concept de santé, et une ouverture bornée par la raison « vocabulaire » ouvrirait la vie privée. La section 8 écrit pour cela la raison sur chaque concept : les concepts de la 733 restent fermés tant que la proposition ne les nomme pas, celui de santé compris. E10 se code sur `main` après la 733, ou reprend sa liste à la fusion.

Aucune PR ouverte ne touche `clone/passerelle/src/identite.ts`, `moteurs.ts`, `clone/passerelle/wrangler.jsonc`, `clone/relais/src/mcp.ts`, `clone/package.json`, `clone/secrets.sh`, `.github/workflows/deployer-clone.yml`, `clone/commun/specialistes.json`, `scripts/catalogue_agency_agents.py`, `tests/test_lot11.py` ni le dossier du catalogue.

E0 a été mesuré le 26.12.2026, sur les 47 PR alors ouvertes. Aucune ne touche `clone/src/titulaire/autonomie.ts`, `tiers.ts` ni `bornes.ts`, d'où E0 sort ses règles. `clone/src/titulaire/moteur.ts`, qui les importe, est touché par les PR 733, 644 et 646 : E0 ne le modifie pas, et les trois fichiers d'origine réexportent ce qui a bougé.

Les numéros de ligne de ce plan sont ceux de `main` à d4611007. Si la 733 fusionne, ils se décalent dans `classes.ts` et `tresorerie.ts`, et dans quatre fichiers que ce plan cite sans les modifier : `clone/wrangler.jsonc`, `clone/src/index.ts`, `clone/src/env.ts` et `clone/src/titulaire/purges.ts`. Les PR 731, 733 et 734 retouchent aussi `console/src/lib/admin/acces.ts` et `atelier/forfaits.py`, cités en sections 3 et 6.

La PR 666 (tombuilds1) modifie `clone/commun/config.schema.json`, que ce plan ne touche pas : la configuration d'une entreprise a son propre fichier.

Ce que le plan évite. Il ne modifie pas `docs/clones-et-agents.md` ni `docs/pont-agent-clone.md`. Il ne s'appuie pas sur le pont : dans cette tranche, la main passe à la console de l'entreprise par un signal. Le pont reste la voie d'un passage de main vers le clone d'un gestionnaire, pour une entreprise sur ce moteur, dans un lot à part. Si ce lot reprend la forme du pont, deux points sont à trancher, que ses PR signalent elles-mêmes : sa clé est commune à toutes les entreprises, là où ce plan a une clé par entreprise et par sens ; et l'effacement d'un visiteur n'y atteint pas sa question chez le clone.

## 10. Ce qui reste dehors

| Ce qui reste dehors | Pourquoi | Ce que cela laisse sans réponse |
|---|---|---|
| La voix | un autre lot | |
| Le pack immobilier, et la migration des agents d'entreprise en service sur le noyau Python | ils restent servis par le noyau et par `porte/` (section 4) | la date où le noyau cesse de servir une entreprise |
| L'installation chez le client | elle se fait dans le dépôt et les comptes de l'entreprise | le partage du compte WhatsApp et l'ajout du compte Instagram sont faits à la main, sans procédure écrite ici ; la remise des clés suit la règle d'E1 |
| Le schéma des bases de la première entreprise | il est à elle | |
| Les écrans d'une entreprise sur ce moteur dans la console de MEGGA | la toile ne les a pas | l'administration passe par des commandes (E1) ; personne chez MEGGA ne lit une file ni un état sans elles |
| Un parcours de connexion pour Instagram | la première entreprise est mise en service à la main | une seconde entreprise qui voudrait brancher son compte seule |
| Les pièces jointes | une image envoyée à une entreprise de santé est une donnée de santé, et rien n'est téléchargé chez Meta | si le numéro inscrit à l'API ne s'ouvre dans aucune application de WhatsApp (non vérifié, section 12), personne à l'entreprise ne voit l'image ; le texte fixe doit dire comment l'envoyer autrement |
| Le retour à un instant donné d'une entreprise | sa route demande ses propres règles (section 5) et ne s'essaie pas en local (section 12) | une base abîmée ne se ramène pas avant ce lot |
| La mémoire d'une personne d'une conversation à l'autre | une conversation fermée repart de rien | un client qui revient doit se redire |
| Un geste qui écrit, et donc une file « à valider » pour une entreprise | dans cette tranche l'agent lit et répond | prendre un rendez-vous, par l'agent, attend ce lot |
| Le relevé des conversations vers la facturation | la question 10 n'est pas tranchée | rien ne compte ce que l'entreprise doit ; seul le plafond en argent d'E2 borne la dépense |
| La part réservée aux entreprises dans la trésorerie, avant E9 | E2b ne change que l'entrée de la passerelle et l'adresse des modèles maison | la somme des plafonds de plusieurs entreprises n'est tenue par aucun code |
| Les événements du compte, des modèles et des préférences marketing reçus par webhook | l'application Meta de ce moteur n'est abonnée qu'au champ des messages (section 5) | l'état d'un modèle ou d'un numéro n'est su qu'à la lecture suivante par l'API |
| Une entreprise répartie sur plusieurs instances | la file, les « stop » et l'unicité des clés valent pour toute l'entreprise (section 5) | une entreprise qui approcherait la limite de taille demande un autre plan |

## 11. Les questions pour Julien

Vingt questions portent leur réponse, du 26.12.2026. Onze suivent l'avis de Thomas, que Julien a accepté : 2, 6, 9, 11, 12, 13, 14, 19, 20, 21 et 23. Les neuf autres sont de Julien seul, et Thomas ne les a pas relues : 1, 5, 7, 8, 10, 16, 17, 18 et 24. Les questions 3, 4 et 22 gardent l'hypothèse du plan. La 15 et le reste de la 6 vont au juriste. Les réponses 18 et 24 demandent encore un report dans les sections 6, 7 et 9.

1. Un Worker à part pour les entreprises, avec sa propre base de routage : d'accord ? Il lui faut une adresse publique, que Meta et l'entreprise appellent. Réponse, 26.12.2026 : oui, à part, pourvu que MEGGA suive la santé, la consommation et les réglages de chaque agent depuis sa propre console (question 18).
2. Le relais parle aujourd'hui aux seules adresses du catalogue, et son fichier réserve à la décision de Julien l'ouverture à tout serveur. E3 lui ajoute une seconde liste fermée, une adresse par entreprise, déclarée par MEGGA, et une sortie vers l'API de Meta. Réponse : acceptée, aux cinq conditions d'E3. La décision de Julien est en section 2.
3. Qui déclenche le passage de main : la plateforme, qui change l'état et envoie un signal, comme ce plan le prévoit, ou un geste de l'entreprise ? Les deux à la fois feraient deux fois la même chose. 26.12.2026 : l'hypothèse du plan est gardée, sauf avis contraire de Julien.
4. La conversation du site passe-t-elle par le Worker de l'entreprise, comme ce plan le prévoit, ou le navigateur doit-il parler à la plateforme sans intermédiaire, pour des entreprises qui n'ont pas de serveur ? Dans le second cas, E6 change : il faut une preuve par visiteur à la place de la clé de l'entreprise, et la voie de retour s'ouvre au navigateur. 26.12.2026 : l'hypothèse du plan est gardée, sauf avis contraire de Julien.
5. Les durées de la section 6, et la liste proposée à l'entreprise pour ses conversations. Réponse, 26.12.2026 : 12 mois après la clôture pour les conversations de la première entreprise. Les autres durées restent celles que la section 6 propose.
6. Après l'effacement d'une personne, l'empreinte de son « stop » reste-t-elle ? Le plan suppose que oui (section 6). La page de confidentialité de l'entreprise dit-elle la fenêtre du retour à un instant donné (section 6), le traitement des messages de WhatsApp hors de la région (section 5) et le lieu de l'inférence (question 20) ? Un événement de Meta rejoué dans la durée de relivraison de son canal, après l'effacement de sa personne, serait gardé comme neuf si aucune trace de l'effacement n'était gardée pour l'arrêter. L'autre voie garde l'empreinte de l'identifiant de la personne et l'heure de son effacement le temps de cette durée, 7 jours au plus et une marge, puis les purge. Les cinq sont à voir avec le juriste. Réponse : pour la trace, oui : l'empreinte seule, le temps de la relivraison (section 5, E4). Les quatre autres points restent à voir avec le juriste.
7. Après un « stop », l'agent répond-il encore si la personne lui écrit ? Le plan suppose que oui, que seuls les envois programmés s'arrêtent, et que seule l'entreprise lève un « stop ». Réponse, 26.12.2026 : oui, il répond. Le « stop » tient pour tout envoi programmé.
8. Au bout de combien de temps sans message une conversation se ferme-t-elle, et l'agent reprend-il seul une main que personne n'a rendue ? Le plan suppose que oui pour une main prise, après une durée réglée par MEGGA dans la configuration de l'entreprise, et que non pour une main à prendre que personne n'a prise (E4). Le schéma de la section 6 porte déjà cette reprise. Réponse, 26.12.2026 : l'agent reprend une main prise 24 heures après la dernière réponse de l'humain, jamais une main à prendre. Une conversation sans message se ferme après 30 jours, sauf à l'état `a_repondre`.
9. Le jeton de Meta : celui de l'application, ou un jeton par entreprise ? Cela dépend de la forme du partenariat sur le portefeuille de l'entreprise. Le plan suppose un jeton par entreprise, gardé chiffré dans son instance ; un jeton de l'application irait dans le relais. Quelle application, c'est la question 19. Réponse : un jeton par entreprise. Un jeton volé n'ouvre qu'une entreprise.
10. Comment la première entreprise est-elle comptée : en conversations, comme les forfaits de l'atelier, ou autrement ? Et quel plafond en argent par jour lui donner (E2) ? Réponse, 26.12.2026 : en conversations, comme les forfaits de l'atelier. Le plafond en argent se fixe après la mesure des coûts en E2.
11. L'ouverture de la règle de santé (section 8) : la soumettre à Thomas telle quelle ? Réponse : soumise le 26.12.2026, et refusée pour l'instant (section 8).
12. Le modèle. Le choix du 25.12.2026 est le second fournisseur par son point d'accès européen. Le plan suppose que la première porte ouvre sur les modèles maison, sans attendre E9 et E10, et sous l'hypothèse de la question 20 : ces modèles sont alors servis en Europe (E2b). Si Julien le confirme, la tranche part dès E1, la qualité se mesure en E2 puis en E2b, et E9 puis E10 changent la route ensuite sans toucher aux canaux. S'il préfère attendre, E9 passe avant E5. E2b reste alors nécessaire, puisque la route extérieure garde une part du texte sur les modèles maison (section 5) ; et sans E10 la règle de santé d'aujourd'hui tient encore (section 8), si bien que l'ouverture d'Instagram attendrait la décision de Thomas. Réponse : oui, la première porte ouvre sur les modèles maison. E9 ne sert pas une entreprise de santé avant la signature d'E10 (E2b).
13. Le métier (E8) : reprendre l'accueil de patients du catalogue, l'adapter, ou en écrire un autre ? Le plan suppose l'adaptation. Et le garde-fou de santé, écrit pour la Suisse : le garder, ou l'ouvrir à d'autres pays ? Le plan suppose qu'il reste tel quel dans cette tranche (section 8). Réponse : adapter l'accueil du catalogue. Le garde-fou reste, et se revoit si l'entreprise n'est pas en Suisse.
14. Un geste que l'entreprise ajoute attend l'accord de MEGGA avant de servir, comme pour un titulaire (E3). Le plan le suppose. L'autre réponse, qu'un geste de lecture ajouté serve sans accord, enlève un contrôle du sas. Réponse : oui, sans exception pour les lectures.
15. La mention d'un assistant automatique : le plan suppose qu'elle part avec le premier message automatique d'une conversation, puis à chaque retour de la main à l'agent, jamais sur une réponse écrite à la main (section 5). À voir avec le juriste.
16. Une main à prendre que l'entreprise ne reçoit ni ne lit : le plan suppose une alerte à MEGGA, puis un texte fixe de l'entreprise qui donne à la personne un autre moyen de la joindre. D'accord ? Réponse, 26.12.2026 : oui, au bout de 2 heures.
17. Une personne de l'équipe qui écrit à l'agent sur WhatsApp : le plan suppose le même tour, sans passage de main, sans mot d'alerte et sans mention, avec le contrôle de la réponse (E7). D'accord ? Réponse, 26.12.2026 : oui.
18. L'administration d'une entreprise passe par des commandes de MEGGA, sans écran, tant que la toile n'a pas ces écrans (E1). D'accord ? Réponse, 26.12.2026 : les commandes suffisent pour les essais. Les écrans de la console de MEGGA (santé, consommation, réglages, coupure, sans aucun texte de conversation) passent avant toute personne réelle. Leur sous-lot reste à écrire dans ce plan, avant l'ouverture d'E5.
19. Une application Meta à part pour ce moteur, dont ni le secret ni le jeton ne sont partagés avec `porte/` ni avec un conteneur du noyau ? Le coût est une seconde application à faire passer chez Meta, avec sa revue ; le plan ne l'a pas mesuré (section 12). Réponse : oui, une application à part. Le détail est gardé dans un dépôt privé.
20. Le lieu de l'inférence des modèles maison. Le texte y part en clair, et son traitement n'est pas garanti dans l'Union (section 5). Le plan suppose que les essais, sur des données fictives, tournent sur ces modèles tels qu'ils sont, et qu'aucun message réel d'une personne n'y passe avant une inférence en Europe, par l'un des deux hébergeurs européens gardés dans `docs/clone-agent/14-verifications-c1.md` ou par l'entrée d'E9. La seconde voie ne se passe pas de la première : sur la route extérieure, le détecteur, la classe A et quatre replis passent encore par les modèles maison (section 5). Le plan retient donc l'hébergeur européen, en E2b, et E5 ouvre la première porte à des personnes réelles après lui. Lequel des deux, avec quels modèles et à quel prix, reste à établir (section 12). Réponse : oui, c'est un préalable.
21. L'entrée de la passerelle propre aux entreprises naît en E2b, après E2 et avant toute personne réelle : le plan le suppose. La fondre dans E2 retirerait le temps où le niveau strict n'est qu'un champ, contrôlé après coup ; E2 toucherait alors la passerelle et attendrait sur ce point la relecture de Thomas. À peser avec lui. Réponse : E2b après E2. Dès E1, la route « ouvrir » refuse toujours en production, par une constante du code que la PR d'E2b lève ; un essai le fige.
22. La signature de l'entreprise vers la plateforme : à secret partagé, comme le plan le suppose, ou à clé publique (section 5) ? La seconde retire à MEGGA un secret à garder et à remettre, et demande au système de l'entreprise de tenir une clé privée. 26.12.2026 : l'hypothèse du plan est gardée, sauf avis contraire de Julien.
23. L'administration : une clé par opérateur, comme le plan le suppose, ou une clé commune (E1) ? La clé commune se pose plus vite ; aucun acte ne dit alors qui l'a fait, et le départ d'un opérateur change la clé de tous. Réponse : une clé par opérateur.
24. Le plafond des envois programmés, par entreprise et par jour (E7) : quelle valeur ? Ces envois partent sans contrôle de la réponse. Réponse, 26.12.2026 : aucun plafond de MEGGA pour commencer, une alerte à 200 envois par jour, puis on ajuste sur la mesure. Reste la limite de Meta, 250 personnes différentes par 24 heures glissantes pour un portefeuille neuf, hors fenêtre de réponse ([limites de messagerie](https://developers.facebook.com/documentation/business-messaging/whatsapp/messaging-limits), lue le 26.12.2026). E7 et la section 6 écrivent un plafond : à accorder, et à montrer à Thomas, qui relit E7.

## 12. Ce qui n'est pas vérifié

Chez Meta :

- Qu'un message écrit par le propriétaire du compte dans l'application Instagram produise un écho, et que l'écho dise quelle application a envoyé. À essayer sur un compte réel avant E5.
- Le niveau d'accès et le mode de l'application qu'il faut pour recevoir les webhooks d'un compte ajouté dans le tableau de bord : la page de messagerie et le guide des webhooks ne disent pas la même chose (section 5).
- Quel secret signe un webhook d'Instagram : celui de l'application, ou celui de la connexion Instagram.
- Que Meta accorde l'étiquette `human_agent` à l'application.
- Les limites de débit de l'API d'Instagram.
- Que l'envoi de Meta accepte une clé contre le doublon, et que Meta offre de demander après coup si un envoi est parti. Le plan suppose que non pour les deux (section 5).
- Comment une entreprise partage son compte WhatsApp avec MEGGA : aucune page lue ne le décrit. La page des webhooks de WhatsApp dit qu'un partenaire doit avoir l'accès avancé à ses permissions, par la revue de l'application, avant que ses clients puissent les lui accorder ; le plan ne compte cette revue que pour Instagram.
- Qu'un compte Instagram ajouté dans le tableau de bord obtienne son jeton long sans parcours de connexion (section 5). À essayer sur un compte réel avant E5.
- Qu'un numéro inscrit à l'API ne s'ouvre dans aucune application de WhatsApp : la section 10 le suppose.
- La forme d'un refus de Meta pour une fenêtre fermée.
- Ce que l'API rend de l'état d'un numéro, et si Meta bloque seul un modèle marketing vers une personne qui a refusé ces messages dans WhatsApp.
- L'identifiant qui peut remplacer le numéro d'une personne dans un événement de WhatsApp : la page d'envoi le décrit, la vérification ne l'a pas creusé. E7 ne reconnaît l'équipe qu'à son numéro.
- La borne d'un texte sur WhatsApp : le plan reprend celle du noyau, sans l'avoir relue chez Meta.
- La longueur et l'alphabet de l'identifiant d'un événement, la forme d'un nom de modèle et d'un code de langue, et l'identifiant sous lequel l'API rend les modèles d'un numéro : le schéma de la section 6 les suppose. Si cet identifiant diffère de celui du numéro, `comptes_canal` prend une colonne de plus.
- Ce qu'une application Meta neuve doit repasser avant de servir le compte d'une entreprise : sa revue, la vérification, le niveau d'accès (question 19). Et qu'une application ne reçoive que les champs de webhook auxquels elle est abonnée (section 5).
- Que l'heure d'un événement, dans le corps signé, soit bien celle de son envoi par la personne, sur les deux canaux : la règle d'âge de la porte s'y appuie (section 5).
- L'hôte du renouvellement du jeton d'Instagram. La page de messagerie, lue le 26.12.2026, donne `graph.instagram.com` pour l'envoi ; `graph.facebook.com`, pour WhatsApp, vient du code du noyau (E3).

Chez Cloudflare :

- Le prix et l'accès, pour le compte de MEGGA, de l'option qui tient l'exécution de la porte en Europe (section 6).
- Ce que devient l'historique du retour à un instant donné après un effacement : la section 6 le déduit, Cloudflare ne l'écrit pas.
- Que la version de wrangler du dépôt et son banc d'essais acceptent le champ `exports` (section 6).
- Qu'une seconde base D1 se lie à un Worker joint dans la configuration d'essais (E1).
- Ce que coûtent les attentes du site, et comment elles se tiennent derrière le vrai réseau. Cloudflare ne borne pas la durée d'une requête tant que l'appelant reste connecté, ni celle d'un appel à une instance ([limites des Workers](https://developers.cloudflare.com/workers/platform/limits/), lue le 01.01.2027).
- Le retour à un instant donné ne marche pas en développement local : le refus d'effacer quand un retour est armé ne s'essaie pas sur un vrai retour.
- La version de SQLite de D1 et celle d'une instance. Tout ce que la section 6 prouve l'est sur SQLite 3.54.0 et 3.54.1, hors de Cloudflare ; E1 relit chaque plan du tableau des index dans l'environnement d'essais.
- Que le stockage d'une instance applique les clés étrangères, et qu'il accepte un déclencheur en production : des essais du dépôt en posent en local (section 6). Le schéma n'emploie ni l'un ni l'autre.
- Qu'une liaison de D1 ou d'une instance laisse passer un signe nul, qu'une instance laisse écrire dans `sqlite_sequence`, et que D1 accepte des valeurs de ligne dans un `IN` et `MAX` à deux arguments.
- La reconstruction d'`entreprises` dans D1 sous `PRAGMA defer_foreign_keys`, dans l'ordre de la section 6, et qu'un fichier de migration de D1 passe en une seule transaction.
- Le temps que prend la reconstruction d'une table dans une instance, et ce que devient l'alarme après un retour à un instant donné.
- L'ordre dans lequel D1 applique une migration au numéro plus petit qu'une migration déjà passée. Le plan n'en dépend pas, sa base étant neuve.
- Deux pages de Cloudflare ne donnent pas la même taille pour une valeur de l'API clé-valeur d'une instance ; le plan suit la page des limites.
- Qu'une liaison de service se restreigne du côté du Worker joint : aucune des deux pages lues le 26.12.2026 ne le décrit, et rien n'a été essayé (section 5).
- Que la version de wrangler du dépôt et son banc d'essais acceptent des `props` sur une liaison de service (section 5).
- Qu'un Worker ne puisse pas choisir l'en-tête `cf-worker` de ses sous-requêtes, et que Cloudflare le retire d'une requête venue d'ailleurs : la page des en-têtes ne le dit pas. Si un Worker le choisit, il se donne un compte neuf à chaque appel, ou vide celui d'une entreprise en prenant le nom de sa zone ; il reste la garde du routage, où une clé fausse ne coûte aucune lecture (section 5).
- Ce que l'inférence qui sert les modèles maison garde des entrées : non relu le 26.12.2026.

Ailleurs :

- Le point d'accès européen du second fournisseur, ses conditions et sa preuve d'accès : relevés par la session qui a commandé ce plan, non relus ici.
- La qualité des modèles maison sur ce métier, en français. E2 la mesure, puis E2b sur les modèles de l'hébergeur européen.
- Les deux hébergeurs européens de `docs/clone-agent/14-verifications-c1.md` : les modèles qu'ils offrent, leurs prix, ce qu'ils gardent des entrées. Ce fichier date du 22.11.2026 et n'a pas été relu chez eux (question 20).
- La forme du nom d'un geste, que la section 6 borne (lettres, chiffres, tiret, tiret bas ; 60 signes au plus avec le rôle) : le contrat d'E3 la fixe, avec le nom que le modèle voit, que `nomTiers` coupe au-delà de 64 signes.
- Les croisements de la section 9 datent du 25 et du 26.12.2026 ; les PR bougent.
