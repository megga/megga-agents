# Phase 6, lot 4 : les écritures de sécurité confirmées et le registre d'effacements

Le 01.12.2026. Branche `megga/base-phase-6-lot-4`, partie de `main` (`e1b0aad8`, la PR 301 comprise). Le plan : [phase-6.md](phase-6.md) (branche `megga/base-phase-6-console-plan`), sections 2.3, 6, 7 (essai 4), 9 (D3 et D6), 12 et 14.4. Les deux décisions de Julien du 30.11.2026 : D3, la recopie confirmée ; D6, le registre d'effacements pour la console.

Les commits : `922760a1` (le code, les essais, le flux), `79c6bab8` (ce document), puis les corrections de la relecture de la PR 315 (section 6 bis).

Rien n'est fusionné ni déployé. Aucun secret posé, aucune ressource Cloudflare créée, aucun accès à Neon : les essais tournent contre un Postgres jetable de ce poste.

## 1. Ce qui est fait

| Fichier | Ce qu'il fait |
|---|---|
| `console/src/lib/donnees/recopie.ts` | `confirmer()` : la confirmation par la recopie ; `inscrireEffacement()` : la demande au registre de l'objet |
| `console/src/lib/recopie-confirmee.ts` (neuf) | l'extension Better Auth qui confirme les gestes de sécurité de Better Auth |
| `console/src/lib/auth.ts` | un seul appel : l'extension, avant `nextCookies` ; l'option de la purge passée à `effacerCompte` |
| `console/src/app/api/clone/*` (7 routes) | la confirmation des gestes de la console hors de Better Auth |
| `console/src/lib/admin/recopie.ts` (neuf), `membres.ts`, `invitations.ts`, `roles.ts`, `comptes.ts` | la confirmation des gestes de l'administration |
| `console/src/lib/clone.ts` | `effacerCompte` : le registre d'abord, puis l'effacement, puis la confirmation |
| `console/amorce/compte.mjs` (neuf) | l'effacement d'un compte, en un seul endroit : la console, l'amorce et l'outil de la migration l'appellent |
| `console/amorce/effacements.mjs` (neuf) | le point d'accroche de l'amorce : `node effacements.mjs rejouer <base>` |
| `console/hebergement/src/index.js` | le chemin du conteneur vers le registre de l'objet (`effacements.megga.internal`) |
| `console/migration/migration.ts`, `commande.ts` | le rejeu partagé sur la copie et chez Neon ; le retour qui compare Neon à ce que l'objet garde de lui |
| `.github/workflows/console.yml` | le job `image` vérifie que la fonction d'effacement est dans l'image |
| Essais | `tests/confirmation.test.ts`, `tests/effacement-compte.test.ts`, `tests/recopie-auth.test.ts`, `tests/admin/recopie-gestes.test.ts`, `tests/recopie-aides.ts` (l'option B dans un essai de route) et un cas sous l'option B dans les essais des routes du compte, `amorce/test/confirmation.test.mjs`, `amorce/test/effacements.test.mjs`, `hebergement/test/effacements.test.js`, `migration/essais/registre-retour.test.ts` |

### 1.1 La confirmation (D3)

`confirmer()` demande `POST /sync` à la socket de contrôle de Litestream (`MEGGA_LITESTREAM_SOCKET`), avec `wait` et un délai de 9 s, et exige un TXID local non nul et un TXID recopié au moins égal. Sinon, `RecopieNonConfirmee` ; 10 s au plus de bout en bout. Une réponse sans TXID est un refus (plus strict que le noyau). Hors de `MEGGA_RECOPIE=1`, elle ne fait rien : les essais, les parcours e2e et la console sur Neon ne changent pas.

**Dans Better Auth, une extension, pas une ligne du crochet `after` de la console.** Lu dans Better Auth 1.7.25 (`api/dispatch.mjs`, `getHooks`) : les crochets `after` des extensions passent après celui de la console, donc après toutes ses écritures (le journal, l'activité, la révocation à la porte du clone). C'est ce que le plan demande : « confirmer en dernier » (section 12). Et le crochet de la console rend la main tôt sur la plupart des chemins : un appel à sa fin ne les verrait pas. Une `APIError` levée dans l'extension devient la réponse : 503, `RECOPIE_NON_CONFIRMEE`, le texte d'erreur habituel. `auth.ts` gagne un import et une ligne dans la liste des extensions ; après la relecture, aussi une option que `effacerCompteEnAttente` passe à `effacerCompte` (la purge).

**Les chemins confirmés** :
- ceux du plan : `CHEMINS_REVOCATION` (le mot de passe changé, la double authentification retirée, une clé supprimée, les sessions révoquées), `/two-factor/enable`, `/passkey/verify-registration`, `/change-email` ;
- **ajoutés**, à valider par Julien (section 7, point 1) : `/reset-password` (il change le mot de passe et ferme les sessions), `/two-factor/generate-backup-codes` (les anciens codes ne valent plus), et l'activation de la double authentification. Lu dans Better Auth : `/two-factor/enable` ne fait que garder le secret en attente ; c'est le premier code juste (`/two-factor/verify-totp`) qui allume la double authentification. Il crée alors une session neuve, efface l'ancienne et rend le jeton de l'ancienne ; une connexion par le code rend le jeton de sa session neuve ; une preuve dans une session ouverte n'en crée aucune. L'activation se reconnaît donc à ces deux jetons, jamais à un témoin du navigateur, qui peut être périmé. Ni la connexion ni la preuve ne sont confirmées. Une activation qui a reçu un 503 est retenue en mémoire : le code suivant de ce compte, qui passe alors pour une preuve, est confirmé avant d'être acquitté (section 6 bis).
- jamais : une connexion, une inscription, une preuve, un code donné, le journal, un geste refusé.

**Les gestes de la console hors de Better Auth**, confirmés après leur dernière écriture (503 sinon) : fermer une autre session (« ce n'était pas moi », « déconnecter cet appareil », « fermer toutes les autres ») ; créer un mot de passe ; changer d'adresse e-mail ; délier Google, Microsoft ou Apple ; renouveler les codes de secours ; supprimer un compte, et un compte en attente d'inscription. Dans l'administration (`exigerRecopie`, un `Refus` 503 que les routes rendent tel quel) : modifier ou retirer un membre, retirer une invitation, modifier un rôle, suspendre un compte, le déconnecter, lui retirer la double authentification. Son propre mot de passe et ses autres appareils passent par Better Auth : leur 503 reste un 503 dans les routes de l'administration (`garde.ts`), noté refusé au journal.

### 1.2 Le registre d'effacements (D6)

**Ce qui identifie une personne** : `compte:<identifiant>`, l'identifiant que Better Auth donne au compte. Il est aléatoire et jamais redonné ; jamais une adresse e-mail. Le registre de la porte (`porte/src/effacements.js`) n'en garde qu'une empreinte HMAC-SHA256 sous la clé de la cellule. Comme un identifiant n'est jamais redonné, l'heure de la demande n'y fait rien : un compte inscrit est effacé de toute base restaurée, quel que soit son âge.

**Le chemin du conteneur vers l'objet** : une interception de plus, `http://effacements.megga.internal`, posée par l'objet de la console après le démarrage de la recopie, quand le bail est connu. Ses props ne portent que ce bail, jamais le secret. L'entrée `EffacementsSortant` appelle l'objet (`inscrireEffacement`), qui vérifie la forme de la personne, le bail courant et le service normal, puis inscrit. Un conteneur périmé ou un service à part n'inscrit rien. Le journal ne dit qu'une inscription et la taille du registre, jamais la personne ni son empreinte. Sans ce chemin, la console tourne mais refuse toute suppression de compte (503), et l'alerte `recopie_effacements` le dit.

**La suppression d'un compte** (`effacerCompte`) : la demande au registre d'abord ; refusée ou injoignable, rien n'est effacé dans la base (503). Puis l'effacement dans une transaction, puis la confirmation par la recopie. Une confirmation refusée laisse le compte effacé ici mais pas acquitté : si une panne le perd, le registre le rejouera. Dans la route de suppression, le clone est effacé à la porte avant (l'ordre d'avant ce lot) : si le registre est injoignable, le clone est déjà parti, le compte reste, la personne recommence. Inscrire d'abord laisserait au contraire un clone orphelin à la porte quand c'est elle qui refuse, ce qui arrive plus souvent. Seuls les refus de l'option B donnent 503 ; une autre panne reste une erreur, avec sa trace.

**La purge des comptes pas finis**, faite au passage des pages d'entrée : le registre seul, avec un délai de 2 s, sans confirmation. Le registre suffit à rendre l'effacement durable, et une page n'attend jamais R2. « Changer de compte » efface maintenant le compte avant de fermer la session : un 503 garde la session, et un nouvel essai retrouve le compte.

**Un registre abîmé** (une entrée qui n'est pas une empreinte) est un refus du rejeu, jamais un effacement oublié sans bruit.

**Un seul contrat** (relecture de la phase 6, point 5) : `amorce/compte.mjs` tient la liste des lignes d'un compte (onze tables depuis que `main` a reçu `compte_accord`, le lot 1 de l'audit), `effacerUnCompte` et `rejouerRegistre`, écrits sur deux méthodes (`tous`, `ecrire`). La console, le point d'accroche de l'amorce (SQLite, `secure_delete`, dans l'image où `src/` n'est pas) et l'outil de la migration (la copie SQLite et Neon par `pg`) appellent les mêmes fonctions. L'empreinte de `compte.mjs` est celle de la porte, comparée au caractère près.

**Qui rejoue le registre** : l'amorce à chaque démarrage normal, avant Litestream ; le service « restauration » avant d'écrire la lignée neuve ; le service « migration » sur la copie (lot 6).

### 1.3 Le retour vers Neon (relecture de la phase 6, point 8)

`revenir` reçoit les empreintes de Neon que l'objet garde depuis la copie (`neon`). Dans une seule transaction, sous un verrou exclusif :
1. il relève les empreintes de Neon et refuse, avant toute écriture, en nommant les tables changées ; sauf si Neon est déjà exactement la base locale (le retour précédent a écrit, mais son compte rendu s'est perdu) ;
2. il remplit Neon, rejoue le registre, puis vérifie les empreintes et 100 lignes prises au hasard ;
3. un écart annule tout (ROLLBACK) : rien n'est écrit, et le compte rendu ne porte ni empreintes, ni lignes, ni effacements. Écrit, il rend les empreintes de Neon d'après l'écriture, pour qu'un retour suivant ne soit pas bloqué.

**La marque** (relecture de la PR 315) : dans la même transaction, le retour pose sur la table `user` de Neon un commentaire, le haché des empreintes qu'il vient d'écrire. Elle ne change qu'avec un COMMIT d'un retour. Si l'objet n'a pas reçu ces empreintes (l'outil tué après le COMMIT, un compte rendu perdu) et que la console a écrit depuis, le retour suivant voit un Neon qui n'est ni la copie ni la base locale, mais qui porte la marque de son propre contenu : il l'accepte. Une écriture de quelqu'un d'autre change les empreintes, pas la marque : refus. Un rôle qui ne possède pas la table ne peut pas la commenter : le retour vaut alors comme avant, sans marque (`marque: false` au compte rendu).

La commande exige les empreintes de Neon pour revenir ; sans elles, refus avant toute connexion. Le rejeu chez Neon numérote ses paramètres comme la console (`numeroter`), qui laisse les « ? » des chaînes et des noms.

## 2. Mesuré

Le 01.12.2026, sur le Mac de Julien (macOS, arm64), Node 26.13.0, sauf mention. Dans l'image : Node 24.22.1, `linux/amd64` émulé par colima, Litestream 0.5.18 de l'image. Postgres : un conteneur `postgres:17` jetable de ce poste, jamais Neon.

| Quoi | Comment | Résultat |
|---|---|---|
| **Une confirmation, le vrai Litestream** | `amorce/test/confirmation.test.mjs` dans l'image, la vraie réserve de la porte | **39 à 62 ms** (trois passages, sous l'émulation) ; le plan citait 29 à 32 ms en local (ADR-015) |
| **Une panne brutale juste après l'acquittement** | l'amorce, Litestream et la console tués d'un coup (SIGKILL), puis un conteneur neuf qui restaure depuis la réserve | la ligne confirmée est là |
| Une recopie retenue au-delà du délai | la réserve retient chaque écriture 15 s | **503 en 9,1 s** (trois passages : 9 068 à 9 129 ms ; l'essai exige entre 8 et 11 s) ; la console continue ; la recopie revenue, la confirmation suivante passe |
| **Une restauration après une suppression** | deux comptes, une ligne par table ; un instant ; Ondine supprimée par le chemin de la console ; restauration à l'instant | le service rejoue le registre par la vraie fonction avant d'écrire la lignée neuve (`effacees: 1`, puis 0 au démarrage qui suit) ; Ondine : 0 ligne sur 10 ; Paul : 10 ; la ligne d'avant l'instant gardée |
| Le registre injoignable | `MEGGA_EFFACEMENTS_URL` vers un port fermé | 503, rien n'est effacé |
| Le vrai Better Auth de la console | `tests/recopie-auth.test.ts`, une fausse socket | inscription, connexion, connexion par le code, preuve par le code : aucun appel à Litestream ; l'activation de la double authentification : une confirmation ; refusée (503), le code suivant est confirmé avant d'être acquitté ; déconnecter les autres appareils : une confirmation, après l'écriture et après la porte du clone ; une recopie en retard : 503 `RECOPIE_NON_CONFIRMEE` |
| Chaque geste confirmé, un par un | les 7 gestes de l'administration ; les routes du compte sous l'option B (une fausse socket) | chacun demande la recopie une fois, après son écriture ; en retard, 503, l'écriture faite et pas acquittée |
| **La suite de la console** | `vitest run`, SQLite puis Postgres 17 | **921 sur 921** sur SQLite, **947 sur 947** sur Postgres (3 sautés sur chacun, comme avant) ; 97 fichiers |
| La migration | `migration/essais/*.test.ts`, Postgres 17 ; puis les essais de la commande sur l'outil construit | **32 sur 32**, dont les 9 du registre et du retour (la marque, une écriture qui attend le verrou) ; la commande : 2 sur 2 |
| La porte | `npm test` | **292 sur 292** ; `porte/` n'a pas changé |
| L'hébergement | `npm test` ; `wrangler deploy --dry-run` | **50 sur 50** ; le Worker se construit (233,68 Kio), rien n'est déployé |
| **La construction de l'image** | un Dockerfile d'essai hors du dépôt, identique sauf l'étage de construction en arm64 natif (lot 2, section 3) ; refaite après les corrections de la relecture, après leur dernier changement | 143,5 s, puis 192,4 s ; 587 Mo |
| Les contrôles du job `image`, rejoués | la même image, plus ceux de ce lot | tous verts : santé, `/connexion`, Litestream 0.5.18, `/data` à `node`, la garde, la réserve muette, les versions 1, 2, 3 ; la fonction d'effacement (usage 2, un registre vide sur une base absente, puis une vraie base : le compte inscrit part, l'autre reste) ; sur ce poste en plus, hors du flux : `compte.mjs` se charge, le rejeu partagé est dans l'outil construit |
| **Toute la suite de l'amorce, dans l'image** | `node --test "amorce/test/*.test.mjs"`, le vrai Litestream, Postgres, l'outil de l'image | avant la relecture : **93 essais, 89 au passage entier** ; trois échecs verts repris seuls (deux plantages de processus sous l'émulation, un démarrage lent) ; « l'écart de recopie » en échec, Litestream planté sous l'émulation (« fatal error: found pointer to free object »), le défaut connu du lot 3 (section 7, point 12). Après la relecture, l'image refaite : **94 essais, 93 au passage entier** ; « l'écart de recopie » vert ; la migration de bout en bout en échec, la console en erreur de segmentation dès son démarrage sous l'émulation, puis **verte deux fois seule** par le chemin de l'objet, les empreintes de Neon exigées et la marque posée (retour 4,1 et 5,3 s) |
| **Les parcours de Thomas** (le clone) | `E2E_CLONE_SEUL=1 CLONE_DIR=../clone`, chaque fichier seul, la console construite à chaque fois | **9 sur 9**, sans rien changer aux parcours : `clone`, `clone-securite`, `clone-page-securite`, `clone-plancher`, `clone-compte-onglet`, `clone-connexion`, `clone-oubli`, `clone-adresse`, `clone-activite` ; `clone-connexion` vert au second passage (le premier, sous la charge de l'image émulée, attendait la conversation plus de 30 s, hors de ce lot) |
| Types et lint | `npm run typecheck` ; `eslint` | 0 erreur |

Les parcours de l'administration (`admin`, `console`) demandent le serveur d'agents et l'atelier d'essai (Python) : le flux `console.yml` les passe sur Postgres à chaque PR. Les parcours du clone, eux, ne tournent que sur ce poste (`CLONE_DIR`), un fichier à la fois : la limite de 5 codes par heure et par adresse (`clone-code.ts`) fait échouer des parcours lancés d'affilée sur le même serveur.

## 3. Estimé et à vérifier

- **Estimé** : sur la plateforme, une confirmation coûtera l'aller et retour du conteneur à R2, par la réserve que sert l'objet de la porte. Les 46 à 62 ms mesurés ici sont émulés et sans réseau. Le plan garde le recours de l'ADR-004 (D1) si la confirmation se montre trop lente : seuls des gestes rares la paient, jamais une connexion.
- **À vérifier au lot 7 (le banc)** : le coût réel d'une confirmation ; l'interception `effacements.megga.internal` sur la vraie plateforme (comme celles du lot 3) ; un R2 en erreur (essayé ici : une recopie retenue, pas une réponse 5xx de R2) ; un déploiement « remplacer » pendant une écriture de sécurité (essai 7).
- **À vérifier au lot 7** : les parcours de Thomas sur la vraie console **sous Litestream** (essai 6). Ici, ils passent sur SQLite sans recopie, et la confirmation est essayée à part (le vrai Better Auth avec une fausse socket ; le vrai Litestream avec une fausse console).

## 4. Les critères du lot

| Critère | Tenu ? |
|---|---|
| `confirmer()` sous `MEGGA_RECOPIE=1` seulement, 10 s au plus, sinon 503 | oui (essais sur une fausse socket, puis le vrai Litestream) |
| Chaque chemin confirmé | oui, un par un : les chemins de Better Auth par l'extension telle qu'`optionsAuth` la pose, l'activation par le vrai Better Auth, les 7 gestes de l'administration, les routes du compte |
| Un seul appel dans `auth.ts`, en dernier, sur les chemins du plan | oui : l'extension passe après le crochet de la console ; trois chemins ajoutés (section 7, point 1) |
| Les fonctions de la console (rôle, invitation, compte supprimé) | oui, et d'autres gestes de même gravité (section 7, point 1) |
| Jamais une connexion, une preuve, un code, le journal | oui (essayé : aucun appel à Litestream à la connexion) |
| Le registre écrit avant l'effacement, par le conteneur vers l'objet, au bail | oui |
| Ce qui identifie une personne, jamais une adresse en clair | oui : `compte:<identifiant>`, sous HMAC à clé |
| `amorce/effacements.mjs` et le crochet `rejouer` de l'outil du lot 6 | oui, sur une seule fonction |
| Une panne brutale juste après l'acquittement ne perd rien | oui (le vrai Litestream) |
| Une socket muette donne 503 | oui (fausse socket muette ; et une recopie retenue avec le vrai Litestream) |
| Une restauration après une suppression ne ramène pas le compte | oui (le vrai Litestream, la vraie réserve, la vraie fonction) |
| Le retour compare Neon à ses empreintes et refuse avant d'écrire | oui (Postgres local) |
| Les parcours de sécurité de Thomas passent tels quels | oui, 9 sur 9 sur SQLite (sans recopie ; sous Litestream au lot 7) |
| La console sur SQLite et sur Postgres | oui, 921 et 947 essais |
| Les essais de la porte inchangés et verts | oui, 292 sur 292 |
| L'image construite avant de dire le lot fini | oui |

## 5. Ce qui attend les lots 7 et 8

- **Lot 7** : la mesure du coût réel d'une confirmation sur la plateforme ; les parcours de bout en bout sous Litestream (essai 6), avec une révocation, une double authentification posée et une suppression de compte, chacune confirmée ; l'interception du registre sur la vraie plateforme ; un déploiement « remplacer » pendant une écriture de sécurité.
- **Lot 8** : le déroulé 13 doit dire qu'un R2 indisponible fait refuser les gestes de sécurité (503) sans couper les connexions ; que la suppression d'un compte dépend du registre de l'objet ; qu'après une restauration, l'amorce rejoue le registre et ferme toutes les sessions (section 7, point 4) : l'annonce d'une restauration dit que tout le monde se reconnecte. Le premier déploiement de ce lot en « remplacer » : l'image change (l'amorce, la fonction d'effacement).

## 6. Le mode de défaillance que j'aurais manqué

1. **Un essai cassait l'image.** `next build` vérifie les types de tout le dossier de la console, essais compris, mais l'image ne reçoit que `console/`. Un essai de la migration importait le registre depuis `porte/` : la construction échouait. Trouvé en construisant l'image ; le flux et wrangler l'auraient trouvé au premier déploiement. L'essai fabrique maintenant le registre avec l'empreinte de `compte.mjs`, déjà comparée à celle de la porte.
2. **Un essai du lot 2 changeait de sens sans bruit.** L'amorce cherche la fonction d'effacement dans son propre dossier. Elle y est maintenant : l'essai « refus sans la fonction » aurait rejoué le registre au lieu de refuser. Il nomme désormais un dossier vide. La suite : toute image de la console rejoue le registre ; un registre non vide n'est plus un refus.
3. **Le crochet de la console ne voit pas tout.** Il rend la main tôt (les codes, tout ce qui n'est pas une révocation), et `/two-factor/enable` n'allume rien : sans l'extension et sans l'activation par le premier code, la double authentification posée n'aurait jamais été confirmée.
4. **Postgres refusait le retour.** Les empreintes relevées dans la transaction laissent un curseur ouvert : « cannot ALTER TABLE admin_journal because it is being used by active queries ». Corrigé par `CLOSE ALL` après le relevé.
5. **Le défaut connu du plan (section 6) demeure** : la confirmation vient après l'écriture. Une panne entre les deux rend une erreur à la personne alors que le geste peut être perdu ; elle recommence. Jamais l'inverse. Pour une suppression, le registre est écrit avant : elle n'est jamais perdue.
6. **Une incertitude reste au retour** : si le COMMIT atteint Neon mais que sa réponse se perd, l'outil ne le sait pas. Le retour suivant l'accepte, parce que Neon est alors exactement la base locale, ou porte la marque de son contenu si la console a écrit depuis (essayé).
7. **Celui que j'avais vraiment manqué, trouvé par la relecture** : une activation de la double authentification refusée (503) a déjà tout écrit. Le code suivant passait alors pour une preuve et était acquitté sans confirmation : « vérifié » à l'écran pour une activation qu'une panne pouvait encore perdre. C'était l'inverse exact de ce que la confirmation promet. Corrigé et essayé par le vrai Better Auth (section 6 bis).

## 6 bis. La relecture de la PR 315 (le 01.12.2026)

Quatre relectures du code, chacune sur un angle, sans mes conclusions : D3 et Better Auth ; D6 et le registre ; le retour vers Neon ; les essais, le flux et l'image. Chaque constat est vérifié dans le code avant d'être traité.

**Corrigé** :
- l'activation de la double authentification refusée, puis acquittée au code suivant sans confirmation (section 6, point 7) ; et une activation non confirmée quand un témoin de connexion périmé restait dans le navigateur : l'activation se reconnaît maintenant aux jetons, plus au témoin ;
- la purge des comptes pas finis payait le registre et la confirmation pendant l'affichage de `/connexion` (jusqu'à 20 s si R2 ou l'objet sont en panne) : le registre seul, 2 s au plus ;
- « Changer de compte » fermait la session avant d'effacer : après un 503, un nouvel essai répondait 204 sans rien effacer ;
- les deux routes de l'administration qui passent par Better Auth rendaient 500 au lieu de 503, notées « erreur » ;
- les routes de suppression changeaient toute panne en 503 : seuls les refus de l'option B le font maintenant ;
- un retour écrit chez Neon dont l'objet n'a pas reçu les empreintes bloquait tous les retours suivants dès que la console avait écrit : la marque ;
- la commande acceptait un retour sans les empreintes de Neon, donc sans comparaison : refus ;
- le rejeu chez Neon numérotait les « ? » autrement que la console ; un retour annulé rapportait des lignes et des effacements ; un registre abîmé était ignoré sans bruit ;
- les essais : chaque geste de l'administration et chaque route du compte essayés un par un ; l'activation par le vrai Better Auth ; la confirmation après la porte du clone ; l'annulation du retour prouvée par une ligne présente des deux côtés ; une écriture chez Neon qui attend le verrou du retour ; l'ordre « rejouer avant la lignée neuve » ; l'attente du délai entier (une borne basse) ; une vraie base rejouée dans le job `image` ; le banc ferme ses processus avant d'effacer leur dossier.

**Laissé tel quel, avec la raison** :
- dans la route de suppression, le clone est effacé à la porte avant le registre (section 1.2) ;
- le défaut connu du plan, pour des gestes qu'on ne peut pas refaire à l'identique : après un 503, un changement d'adresse est à reprendre du début (409), et de nouveaux codes de secours sont écrits sans être montrés (la personne en redemande, 5 fois par heure) ; un membre retiré refusé en 503 donne 404 au nouvel essai, et le journal de l'administration ne note que le refus ;
- la fausse console du banc refait la suite de `effacerCompte` au lieu de l'appeler (elle ne charge pas les alias de `src/`) ; l'ordre est essayé sur le vrai `effacerCompte` dans `tests/effacement-compte.test.ts` ;
- pas d'essai qui montre qu'une écriture non confirmée, tuée aussitôt, est perdue : il dépendrait de la cadence de Litestream ;
- une course très rare entre la purge et la fin de « Presque fini », d'avant ce lot ; l'absence d'un second passage d'effacement, que le rejeu suivant rattrape.

## 7. Ce que Julien doit décider

1. **Les gestes ajoutés à la liste du plan.** Le plan nommait les révocations, la double authentification posée, une clé posée, l'adresse e-mail, les rôles, les invitations et la suppression d'un compte. J'ai ajouté les gestes de même gravité (section 2.3 du plan) : le mot de passe remis après un oubli, les codes de secours renouvelés, l'activation de la double authentification, et dans la console la fermeture d'une session, la création d'un mot de passe, un compte lié retiré, et dans l'administration la suspension, la déconnexion, la double authentification retirée, la modification d'un membre ou d'un rôle. Proposition : les garder. **Décidé par Julien le 01.12.2026 : oui** (« Oui, les cinq »). Rien à coder : ils sont déjà confirmés.
2. **La notification d'Apple** (`api/clone/apple`, un compte Apple délié par Apple) n'est pas confirmée : personne n'attend la réponse, et la connexion par Apple est déjà refusée par Apple. Proposition : la laisser ainsi. **Décidé par Julien le 01.12.2026 : oui** (« Oui, les cinq »). Rien à coder.
3. **Des lignes qu'un compte supprimé laisse.** `effacerCompte` ne touche pas des tables qui portent l'identifiant ou des données du compte : `clone_adresse` (sa colonne `nouvelle` est une adresse e-mail en clair), `agent` et, par ses agents, `usage_agent`, `clone_activite_attente` (l'appareil, la ville), `clone_appareil`, `admin_membre` (la suppression d'un clone n'exclut pas un membre de l'équipe), `verification` (des lignes qui expirent). C'était déjà le cas avant ce lot ; le rejeu fait pareil, puisqu'il appelle la même fonction. Proposition : les ajouter à la liste de `compte.mjs` (un seul endroit maintenant), après avoir demandé à Thomas si l'une d'elles est gardée exprès. **Décidé par Julien le 01.12.2026 : oui** (« Oui, les cinq »). Codé dans la PR 329, Thomas d'accord (aucune table gardée exprès), fusionnée et déployée le 01.12.2026 (`69f46ce`) : les sept tables, plus `admin_clone_relance` et `clone_code`, dans `console/amorce/compte.mjs`.
4. **Fermer toutes les sessions après une restauration** (la décision laissée ouverte au lot 5). La confirmation protège d'une panne, pas d'une restauration volontaire à un instant d'avant une révocation : une session révoquée après cet instant revit. Le registre ne couvre que les comptes supprimés. **Décidé par Julien le 01.12.2026 : oui** (« Oui, code-le »). Codé après le lot 4 : le service « restauration », à un instant comme depuis un export, ferme toutes les sessions après le rejeu du registre et avant d'écrire la lignée neuve (`fermerLesSessions`, `console/amorce/compte.mjs`). Il ferme aussi ce qui reviendrait de la même façon : les jetons en cours de Better Auth (table `verification` : un défi de double authentification, l'état d'une connexion par Google ou Microsoft, le jeton de remise du mot de passe) et les codes par e-mail de la console (`clone_code` : l'inscription, la preuve d'identité, le mot de passe oublié, 10 minutes). Une fermeture qui échoue est un refus : pas de lignée neuve. Un démarrage normal ne ferme rien (essayé avec le vrai Litestream). Coût : tout le monde se reconnecte, l'équipe comprise ; un code par e-mail en cours est à redemander ; un appareil vu pour la première fois après l'instant restauré redevient inconnu, et sa reconnexion envoie l'alerte « nouvel appareil ».

   **Ce que la fermeture ne couvre pas** (relecture de la PR 316) : une restauration ramène tout le reste à l'instant restauré, et le registre ne couvre que les comptes supprimés. Une clé d'accès supprimée, un mot de passe changé, la double authentification retirée ou reposée, des codes de secours renouvelés, une suspension levée ou posée, un membre retiré, un rôle changé, une invitation retirée (valable 7 jours) : tout cela revient comme avant l'instant, et peut rouvrir une session neuve. Le lot 5 le disait déjà. Le déroulé du lot 8 doit le dire dans l'annonce d'une restauration : refaire, après elle, les gestes de sécurité faits depuis l'instant choisi.
5. **Le coût sur la plateforme** : rien à décider avant la mesure du lot 7. Si elle est trop lente, le recours de l'ADR-004 (D1).
6. **Un compte défait à l'inscription sans le registre.** Quand le lien d'un clone ne s'écrit pas, l'inscription supprime le compte par Better Auth (`deleteUser`), hors du registre, et écrit son identifiant au journal. Une restauration à un instant pris dans la seconde entre les deux ramènerait un compte sans clone. Le passer par `effacerCompte` casse un essai de Thomas (il retire la table du lien pour provoquer la panne, et la suppression partagée passe par cette table) : à faire avec lui. Proposition : oui, dans une PR à part. **Décidé par Julien le 01.12.2026 : oui** (« Oui, les cinq »). Codé dans la PR 329, Thomas d'accord, fusionnée et déployée le 01.12.2026 : le registre d'abord ; refusé, le compte est noté (`clone_inscription_defaite`) et repris à la prochaine inscription à la même adresse. L'essai de Thomas n'a pas changé.
7. **La session fermée après 5 mauvais codes** n'est pas confirmée (une révocation que la console fait elle-même, pas une personne). Proposition : la confirmer aussi, dans le crochet de la console, avec l'accord de Thomas. **Décidé par Julien le 01.12.2026 : oui** (« Oui, les cinq »). Codé dans la PR 329, Thomas d'accord, fusionnée et déployée le 01.12.2026 : confirmée au code de l'application et au code par e-mail ; non confirmée, un 503.

Rien n'est fusionné ni déployé : seulement sur « Fusionne et déploie » de Julien.
