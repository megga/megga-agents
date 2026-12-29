# 15. Déployer le clone

Écrit le 22.11.2026 (lot C1.7). Rien ne se déploie sans « Fusionne et déploie » de Julien. Aucun secret ne passe par Claude ni par le dépôt.

## Ce qui part en ligne

| Worker | Rôle | Dossier |
|---|---|---|
| `megga-clone-passerelle` | la seule sortie vers un modèle : Claude par sa clé, Workers AI par la liaison `AI` (sans jeton) ; sans adresse publique | `clone/passerelle` |
| `megga-clone-relais` | la seule sortie vers les services des titulaires (Google, lot C2.2) : le client OAuth de MEGGA par ses secrets ; sans adresse publique | `clone/relais` |
| `megga-clone` | la porte (routes publiques et internes) et une instance par titulaire, en juridiction UE | `clone` |
| `megga-clone-annuaire` | la base D1 de l'annuaire : identifiants opaques, pays, zone, offre ; jamais un nom ni un courriel en clair | `clone/migrations` |

La console (`megga-console`, déployée depuis `main`) parle à la porte avec deux clés partagées : `CLONE_JETON` (inscriptions, sessions, effacement) et `CLONE_ADMIN_JETON` (l'écran Clones de l'admin).

## Une seule fois, dans cet ordre

1. **L'annuaire, en Europe.** Fait le 22.11.2026 (juridiction `eu` vérifiée). `npx wrangler d1 create megga-clone-annuaire --jurisdiction eu`, puis son identifiant dans `clone/wrangler.jsonc` (`database_id` ; ce n'est pas un secret). Vérifier la juridiction avec `npx wrangler d1 info megga-clone-annuaire` : une autre page de Cloudflare dit encore que D1 ne l'accepte pas (docs/clone-agent/14).
2. **Les débits.** Les `namespace_id` 1001, 1002 et 1003 de `clone/wrangler.jsonc` doivent être libres dans tout le compte de MEGGA Inc. : aucun autre Worker de ce dépôt ne les prend ; le vérifier pour les autres.
3. **L'adresse de la porte.** `clone.megga.ai`, en `custom_domain` (décision de Julien du 22.11.2026), comme `api.megga.ai` pour la porte des agents ; `workers_dev` et `preview_urls` sont fermés : elle n'a pas d'autre adresse. Elle est appelée par la console, côté serveur, et par la porte des agents d'entreprise pour le pont ([pont-agent-clone.md](../pont-agent-clone.md), « La mise en service » : le secret `CLE_PONT`, que Julien pose à la main).
   Le workflow déploie depuis `main` : l'identifiant de l'annuaire (étape 1) et l'adresse (cette étape) y sont fusionnés avant l'étape 4.
4. **Le premier déploiement**, par le workflow « déployer le clone » (Actions, sur `main`, en écrivant « Fusionne et déploie ») : l'annuaire, la passerelle, le relais, puis la porte.
5. **Les secrets**, depuis le Mac, wrangler connecté au compte de MEGGA Inc. : `clone/secrets.sh`. Il tire au hasard les clés de la porte (`CLE_SESSION`, `CLE_ANNUAIRE`, `CLE_ZONE_EUROPE`, `CLE_ADMIN`, `CLE_CONSOLE`) et pose la même paire sur la console (`CLONE_JETON`, `CLONE_ADMIN_JETON`), sans rien afficher. Seule la clé de Claude (`ANTHROPIC_API_KEY`) se saisit, en masqué. `CLE_ANNUAIRE` n'est jamais remplacée : la changer perdrait l'adresse de chaque instance. `CLE_ZONE_EUROPE` ne change que par une rotation (plus bas).
6. **La console.** `CLONE_URL` (l'adresse de l'étape 3) dans les variables de `console/hebergement/wrangler.jsonc`, puis le déploiement de la console (« déployer la console », sur `main`).
7. **La vérification en ligne**, avec un vrai titulaire :
   - l'inscription sur app.megga.ai/clone/inscription, le code reçu par courriel, la double authentification ;
   - un message au clone, sa réponse, puis la conversation relue après un rechargement ;
   - l'export, puis l'effacement ;
   - dans l'admin, l'écran Clones : les totaux, la fiche par identifiant, couper puis relancer à deux.

Le schéma des instances a des titulaires en ligne depuis le 22.11.2026 : tout changement passe par `VERSION_SCHEMA` et une migration (`MIGRATIONS` dans `clone/src/titulaire/schema.ts`), appliquée d'un bloc par chaque instance à son réveil. La version 2 (lot C2.1) ajoute les colonnes des missions et des cartes de l'accueil. La version 29 (plan 29, lot S1) ajoute `applications_defaut`, une table neuve que le schéma pose au réveil : aucune colonne d'une table d'avant, aucune ligne copiée ; une famille sans ligne prend sa première application branchée jusqu'à son premier branchement ou retrait, ou jusqu'à la première lecture de `GET /applications/defaut`.

## Ensuite, à chaque version

Le workflow « déployer le clone », depuis `main`. Il relance les essais, applique les migrations de l'annuaire avant le code, puis déploie la passerelle, le relais et la porte. Toujours le clone avant la console : la console nouvelle appelle des routes que l'ancienne porte n'a pas ; pour revenir en arrière, la console d'abord.

Avant une version qui touche les gestes des workflows (`atelier/gabarits/catalogue/_gestes.json`, `clone/commun/gestes.ts`), lancer `node outils/garde-gestes.mjs` depuis `clone/` : il compare la table aux listes d'outils vivantes du fournisseur (outil absent ou déprécié, champ inconnu, requis jamais posé, versions mêlées) et sort en 1 au moindre problème bloquant. Il lit la clé d'essai dans `CLE_ESSAI` ou dans `~/.config/megga/fournisseur-essai.env`. Depuis le lot S5 du plan 29, il tourne aussi en CI (`.github/workflows/garde-gestes.yml`) : chaque jour, et avant chaque déploiement, où un code autre que 0 arrête `deployer-clone.yml`. La clé y vient du secret `CLE_ESSAI_CONNEXIONS` de l'environnement GitHub `garde`, ouvert à la seule branche `main`. Le déploiement la passe à la garde par son nom, et elle seule : un workflow appelé reçoit vide un secret d'environnement que l'appelant ne passe pas. Le dépôt est public, donc le journal de GitHub ne montre que le code de retour : 1, un problème bloquant, dont le détail se lit en relançant la garde sur le Mac ; 2, une lecture impossible deux fois de suite à une minute d'écart (la clé absente ou refusée, le réseau, ou la table illisible). Le même déploiement vérifie que `commun/specialistes.json` suit `atelier/gabarits/catalogue/_familles.yaml` (`python -m noyau.specialistes`, comparé au fichier).

## Changer la clé de zone

En cas de fuite, ou par prudence :

1. Poser `CLE_ZONE_EUROPE` à `v2:<nouvelle clé>,v1:<clé actuelle>` (`npx wrangler secret put CLE_ZONE_EUROPE`) : la première est la courante, une clé sans version est la v1. La nouvelle clé : 32 octets tirés au hasard, en base64url, comme dans `secrets.sh`.
2. Chaque instance réenveloppe sa clé de données à sa prochaine lecture chiffrée ; les données elles-mêmes ne changent pas. Pour toutes les finir, clones coupés compris : `POST /interne/admin/reenvelopper` avec la clé d'administration et `{ "apres": "" }`, puis `{ "apres": <suivant> }` tant que `suivant` n'est pas nul. Chaque page compte les versions.
3. Quand aucune page ne compte plus de v1 ni d'« illisible », retirer l'ancienne clé : `v2:<nouvelle clé>`. Une clé mal formée est écartée, jamais prise pour la courante.

## Pour la console

- Pour renouveler une session, la console présente la session encore valide (`POST /interne/session` avec `titulaire` et `session`). Sans elle, c'est une connexion : l'instance la note (les 1 000 dernières), et le titulaire la voit (l'export, `GET /export`). Personne n'ouvre donc sa session sans qu'il le sache. Une console qui oublierait `session` noterait chaque renouvellement.
- Pour changer le courriel d'un titulaire (docs/clone-agent/24), la console appelle `POST /interne/courriel` avec `titulaire` et `courriel`, après avoir vérifié l'adresse actuelle et la nouvelle par un code. L'annuaire change d'abord : une adresse déjà prise y est refusée (409) et rien ne change. Puis l'instance ; si elle échoue, l'annuaire reprend l'ancienne empreinte. La console révoque ensuite les sessions.
- Pour changer le prénom d'un titulaire (docs/clone-agent/24, étape 1), la console appelle `POST /interne/prenom` avec `titulaire` et `prenom`, après la preuve d'identité. Seule l'instance le garde ; le clone l'emploie dès le message suivant.
- L'activité de sécurité du compte (docs/clone-agent/24, étape 3) : la console dit chaque connexion de la personne et chaque modification du compte (`POST /interne/activite` avec `titulaire`, `genre`, `le`, `appareil`, `ville`). L'instance les garde chiffrés (les 1 000 derniers), le titulaire les lit (`GET /activite`, l'export). Un événement rejoué (même heure, même genre) ne compte qu'une fois ; au-delà de 7 jours, il est refusé. Jamais d'adresse IP.
- Le thème des e-mails : la console le lit avant d'écrire à un titulaire (`POST /interne/theme` avec `titulaire`, réponse `clair` ou `sombre`). Le titulaire le change dans l'app, par sa session (`PUT /reglages/theme`).
- La porte accepte 30 naissances par minute pour toute la console, et 5 par minute pour une même adresse de visiteur, que la console relaie signée. Sans adresse relayée, toutes les demandes se partagent une seule part de 5. La console borne déjà les codes envoyés par e-mail : 5 par heure et par adresse.

## Le client Google (lot C2.2)

Gmail et l'agenda se branchent par le titulaire lui-même, sur l'écran de consentement de Google, avec le client OAuth de MEGGA (décision de Julien du 22.11.2026 : Google en direct, pas Composio). Julien le crée, une seule fois ; Claude ne saisit jamais un identifiant.

1. Dans la console Google Cloud du compte de MEGGA : un projet « MEGGA Clone », l'écran de consentement en externe, en mode test (non vérifié, 100 utilisateurs au plus : la phase 0 de docs/clone-agent/13), avec les titulaires d'essai ajoutés comme testeurs.
2. Les accès demandés : `openid`, `email`, `gmail.readonly`, `calendar.readonly`. Lecture seule : écrire et envoyer viendront en C4, par une autorisation de plus.
3. Un identifiant client OAuth « Application Web », avec une seule adresse de redirection : `https://app.megga.ai/api/clone/google` (la console, qui remet le code et l'état à la porte).
4. L'identifiant et le secret posés sur le relais par `clone/secrets.sh` (saisie masquée). Sans eux, le relais répond « Google non disponible » et le reste du clone marche.
5. La validation de Google (accès restreints de Gmail) : en phase 1, avant d'ouvrir à plus de 100 titulaires.

## L'application Microsoft (lot C4.5)

Outlook et son agenda se branchent de la même façon, sur l'écran d'accord de Microsoft, avec l'application de MEGGA chez Microsoft Entra. Une seule boîte à la fois : Google ou Microsoft (choix de Julien du 23.11.2026). Julien la crée, une seule fois ; Claude ne saisit jamais un identifiant.

1. Dans le centre d'administration Microsoft Entra du compte de MEGGA : une inscription d'application « MEGGA Clone », ouverte aux comptes de tous les annuaires et aux comptes Microsoft personnels.
2. Une seule adresse de redirection, de type « Web » : `https://app.megga.ai/api/clone/microsoft` (la console, qui remet le code et l'état à la porte).
3. Les autorisations déléguées de Microsoft Graph : `openid`, `email`, `offline_access`, `User.Read`, `Mail.Read`, `Calendars.Read`, et pour agir `Mail.ReadWrite`, `Mail.Send`, `Calendars.ReadWrite`. Aucune ne demande l'accord d'un administrateur, mais un annuaire d'entreprise peut l'exiger.
4. Un secret client ; l'identifiant de l'application et le secret posés sur le relais par `clone/secrets.sh` (saisie masquée). Sans eux, le relais répond « Microsoft non disponible » et le reste du clone marche. Le secret expire : à renouveler avant sa date.
5. La vérification de MEGGA comme éditeur (Microsoft Partner Network) : sans elle, beaucoup d'annuaires d'entreprise refusent l'accord de leurs utilisateurs.
6. Débrancher Outlook efface les jetons sans rien demander à Microsoft : sa seule révocation déconnecte le titulaire de tous ses appareils. Le titulaire peut retirer l'accès lui-même dans son compte Microsoft.

## Ce qui reste fermé

- **WhatsApp** : mis de côté (22.11.2026). Le travail fait est sur la branche `megga/clone-c1-5c`, sans PR.
- **Stripe** : la phase 0 est gratuite seulement (docs/clone-agent/08). `STRIPE_SIGNATURE` n'est pas requis : sans lui, `/stripe` n'existe pas. Entre le premier déploiement et les secrets (étapes 4 et 5), la porte répond 503 à tout.
- **La zone États-Unis** : fermée (`ZONES_OUVERTES` vaut `europe`) ; `CLE_ZONE_ETATS_UNIS` n'est pas requis.

## Le plancher et la preuve d'identité (C4, décision de Thomas du 26.11.2026 ; Q6 de l'audit)

Un engagement attend toujours le « oui » du titulaire (tout outil tiers qui écrit en est un, sauf si MEGGA le classe autrement). Au plancher (payer, signer, supprimer, un mot de passe, un moyen de paiement, un document d'identité, ou un outil inconnu : `auPlancherModele`, dans `clone/src/titulaire/tiers.ts`), avec `PLANCHER_PREUVE` à `1` (variable de la porte, posée dans `clone/wrangler.jsonc`), ce « oui » demande en plus une preuve d'identité de moins de 10 minutes, quel que soit le motif de la proposition : la clé d'accès ou le code de l'application ; pour un compte qui n'a ni l'une ni l'autre, le code reçu à son courriel (décision de Julien du 29.11.2026, Q6 de l'audit), jamais un code de secours. La console la dit en demandant la session (`POST /interne/session`, champ `forte_le`, l'heure en millisecondes) ; la porte la garde dans la session. La carte d'À valider le dit (`plancher`) : l'écran y met le cadenas, et la preuve y tient lieu de confirmation ; un autre engagement garde sa confirmation.

Toujours la porte avant la console : sans `PLANCHER_PREUVE`, les cartes ne disent pas `plancher`, et l'écran garde la confirmation de chaque engagement. Pour revenir en arrière, la console d'abord ; ne jamais vider `PLANCHER_PREUVE` seul.

## À trancher avant d'ouvrir (revue de sécurité de C1.7b)

- **Le bris de glace** à deux personnes, notifié au titulaire (docs/clone-agent/13) : rien ne l'ouvre encore, et aucune route ne donne à MEGGA le contenu d'un titulaire.
- **`cf-connecting-ipv6`** : vérifier que Cloudflare remplace cet en-tête quand un client l'envoie lui-même ; seul le débit par adresse en dépend.
- **La conservation zéro** chez Anthropic (docs/clone-agent/14).
- **Le détecteur d'entités** des modèles maison, en plus des règles du sas (noms sans majuscule hors titre, surnoms).
