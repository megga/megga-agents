# Le site public, megga.ai

Le site répond à `https://megga.ai`. Du 02.12.2026 à la bascule, il répondait à une adresse provisoire,
`https://megga-ai.api-963.workers.dev`. Elle reste ouverte et renvoie vers megga.ai. Elle sert encore elle-même les images et
les polices des e-mails déjà envoyés, et les textes légaux : rien ne casse pendant la bascule.

L'ordre de la bascule, une seule fois. Avant elle, un autre Worker, `megga-ai-coming-soon`, sert une page d'attente sur
megga.ai et www.megga.ai, par deux routes identiques aux nôtres :

1. Déployer le site (« déployer le site »). Le code part d'abord ; la pose des routes peut être refusée, parce que l'autre
   Worker les tient.
2. Dans ce cas, attribuer aussitôt les routes `megga.ai/*` et `www.megga.ai/*` au Worker `megga-ai` (zone megga.ai,
   Workers Routes), puis relancer « déployer le site ». Pas avant l'étape 1 : l'ancien code renverrait megga.ai vers l'adresse
   provisoire, et les navigateurs garderaient ce renvoi. Ne pas toucher aux enregistrements DNS.
3. Vérifier le contenu, pas seulement le code 200 : la page d'attente répond 200 à toute adresse.
   `https://megga.ai/conditions/` montre les Conditions, sans en-tête `x-robots-tag` ;
   `https://megga.ai/courriels/logo-bandeau.png` est une image (`content-type: image/png`) ; `https://www.megga.ai/` renvoie
   (301) vers megga.ai.
4. Déployer le clone, la console et la porte : leurs e-mails et leurs liens légaux mènent alors à megga.ai. Pour la porte
   (« déployer »), garder l'image suffit, sauf si elle a changé sur `main` depuis son dernier déploiement.
5. Remettre les adresses légales du portail Stripe (`clone/outils/catalogue-stripe.mjs`).

Pour revenir en arrière :

1. Défaire avec `git revert` la fusion de la bascule : le code et ses essais reviennent ensemble. Changer les adresses à la
   main ne suffit pas, les essais arrêteraient les déploiements.
2. Déployer le clone, la console et la porte, puis remettre les adresses légales du portail Stripe.
3. Rendre les deux routes à `megga-ai-coming-soon` à la main dans Cloudflare : une liste `routes` vide n'en retire aucune.
4. Déployer le site.
5. Dans la zone, envoyer `/courriels/`, `/polices/` et les quatre textes légaux de megga.ai vers l'adresse provisoire, où des
   e-mails déjà partis les cherchent : la page d'attente répondrait à leur place.

Lot 1 de l'audit du logiciel (01.12.2026) : les pages légales et la page Contact vivent sur le site, jamais dans le logiciel
ni l'application (décision de Julien). La vitrine et les pages Entreprises s'y ajoutent le 27.12.2026.

| Adresse | Ce qu'elle sert |
|---|---|
| `megga.ai/conditions/`, `/confidentialite/`, `/cookies/`, `/mentions-legales/` | les quatre pages légales |
| `megga.ai/`, `/specialistes/`, `/integrations/`, `/prix/`, `/blog/…` | la vitrine, reprise de la maquette |
| `megga.ai/entreprises/` | l'agent d'une entreprise : ce qu'il fait, ses tarifs, la mise en service |
| `megga.ai/entreprises/demande/` | la demande d'une entreprise ; son formulaire part vers support@megga.ai |
| `megga.ai/contact/` | la page Contact ; son formulaire part vers support@megga.ai |
| `megga.ai/tiers/…` | ce que la vitrine prend à d'autres, servi d'ici avec sa licence : Lenis (défilement), Font Awesome (icônes), les drapeaux |
| `megga.ai/sitemap.xml`, `/robots.txt` | pour les moteurs de recherche |
| `megga.ai/courriels/…` | les images des e-mails de MEGGA Agent (logo, mascottes, visages, en PNG) et leur police Figtree (licence SIL OFL) ; la reprise de la maquette les garde |
| `www.megga.ai/…` | un renvoi (301) vers megga.ai |
| `megga.ai/.well-known/security.txt` | le contact de sécurité (RFC 9116) |
| `megga.ai/.well-known/microsoft-identity-association.json` | la preuve du domaine d'éditeur chez Microsoft |
| toute autre adresse | la page introuvable (404) |

Aucune mesure d'audience. Le seul tiers est Cookiebot (bandeau de consentement) : le Worker ajoute son script au début du `<head>` de chaque page HTML (`avecCookiebot`, `src/index.js`) et la politique de sécurité autorise ses domaines.
Les scripts de la vitrine n'attendent pas son bandeau, parce qu'ils n'enregistrent rien chez le visiteur. La police Poppins est servie d'ici. Les journaux
d'invocation du Worker sont coupés ; il ne journalise jamais une adresse ni un message.

## D'où viennent les pages

Aucune page de `public/` ne se modifie à la main. Trois sources :

| Pages | Source | Commande |
|---|---|---|
| Légales, introuvable, polices, mascottes | la maquette du site, telle quelle (`FICHIERS`) | `node reprendre-maquette.mjs <dossier>` |
| Vitrine et Contact | la maquette du site, corrigée par le script (`VITRINE`) | `node reprendre-vitrine.mjs <dossier>` |
| Entreprises et Demande | `pages/`, dans ce dossier (`ENTREPRISES`) | `node reprendre-vitrine.mjs` |

Puis `npm test`. Les deux scripts refusent une page qui appellerait un tiers ou garderait une marque de travail, et écrivent
dans `empreintes.json` l'empreinte de chaque script écrit dans une page : la politique de sécurité (`src/index.js`) n'en
accepte aucun autre, sauf ceux servis par le site lui-même (`/tiers/lenis.min.js`).

**À reporter dans la maquette avant la prochaine reprise** : les 25, 27 et 29.12.2026, des faits ont été corrigés directement
dans `conditions/`, `confidentialite/` et `cookies/`. Une reprise faite sans ce report les effacerait.

- Conditions : la bêta gratuite, les devises, les 18 ans, le renvoi à la section 8 de la Confidentialité.
- Confidentialité : la dictée, les fournisseurs d'IA au pluriel, Apple retiré, Intercom pour le support, ce qui est lu au
  départ, le Journal à 13 mois, les sauvegardes de 36 et 366 jours, l'empreinte contre un second essai, Cookiebot ;
  le 29.12.2026, les questions de l'agent d'une entreprise (sections 2, 3, 6, 8, 10 et 11, dont le titre change).
- Cookies : la ligne du bandeau Cookiebot et les choix de cookies.
- Conditions, le 27.12.2026 : le lien « Offres », qui mène à `/prix/`.
- La date des trois pages.

`reprendre-vitrine.mjs` change la maquette sur trois points, et s'arrête si un passage à remplacer a bougé :

- les images écrites dans la page deviennent des fichiers, et les ressources prises sur des CDN sont servies d'ici ;
- les textes que la maquette laisse à écrire sont dans `REPONSES`, ceux qui ne sont plus justes dans `CORRECTIONS` ;
- « Entreprises » entre dans les menus, et « Support » en sort : ses articles n'ont pas encore de texte.

Les pages Entreprises prennent leur en-tête, leur pied et leurs styles à la page Prix de `public/`. Les prix affichés sont
ceux de l'étude tarifaire (`docs/etude-tarifaire.md`, dans la pull request 668), écrits à la main dans `pages/entreprises.html` et
`pages/demande.html`. Le « Dès 149 CHF » est aussi dans `CORRECTIONS` (page Prix) et dans la description de `pages/entreprises.html`.
Les essais échouent si ces endroits ne disent pas la même chose.

## Les deux formulaires

`POST /contact/envoyer` et `POST /entreprises/demande/envoyer` (JSON) : depuis l'adresse du site seulement (`SITE_HOTE`, sinon
`https://megga.ai`), trois messages par minute et par adresse IP, cent par jour pour tous (`PLAFOND_JOUR`), un champ piège pour
les robots. Les deux partagent ces limites. Le message part de `contact@notifications.megga.ai` vers `support@megga.ai`, la
réponse allant à l'adresse donnée. La liaison d'envoi ne permet que cet expéditeur et ce destinataire (`wrangler.jsonc`).

Une demande d'entreprise ne crée rien : MEGGA la lit, crée l'entreprise dans la console d'administration (« Nouvelle
entreprise », dont l'e-mail suit l'ordre), puis l'invite. L'agent d'accueil prend la suite (`docs/atelier.md`).

Les pages envoient quelle que soit l'adresse du site, et le bouton ne dit « Envoyé » qu'après une réponse réussie. La reprise
s'arrête en erreur, et les essais échouent, si le script d'une page lit l'adresse du site (`location.hostname` et ses
variantes courantes).

## Déployer

Le flux « déployer le site » (`.github/workflows/deployer-site.yml`), à la main, depuis `main`, en écrivant
« Fusionne et déploie » : les essais, puis `wrangler deploy`. Jamais sans l'accord de Julien.

Le Worker répond par des routes (`megga.ai/*`, `www.megga.ai/*`), sans toucher aux enregistrements DNS. Une règle de la
zone megga.ai qui renvoie le domaine vers un autre site passe avant le Worker : elle doit être retirée pour que megga.ai
serve ces pages.

Après un déploiement, sans compte :

```bash
curl -sI https://megga.ai/conditions/
```

`200`, et les en-têtes `content-security-policy` et `strict-transport-security`.
