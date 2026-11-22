# 15. Déployer le clone

Écrit le 22.11.2026 (lot C1.7). Rien ne se déploie sans « Fusionne et déploie » de Julien. Aucun secret ne passe par Claude ni par le dépôt.

## Ce qui part en ligne

| Worker | Rôle | Dossier |
|---|---|---|
| `megga-clone-passerelle` | la seule sortie vers un modèle : Claude par sa clé, Workers AI par la liaison `AI` (sans jeton) ; sans adresse publique | `clone/passerelle` |
| `megga-clone` | la porte (routes publiques et internes) et une instance par titulaire, en juridiction UE | `clone` |
| `megga-clone-annuaire` | la base D1 de l'annuaire : identifiants opaques, pays, zone, offre ; jamais un nom ni un courriel en clair | `clone/migrations` |

La console (`megga-console`, branche `megga/console-vitesse`) parle à la porte avec deux clés partagées : `CLONE_JETON` (inscriptions, sessions, effacement) et `CLONE_ADMIN_JETON` (l'écran Clones de l'admin).

## Une seule fois, dans cet ordre

1. **L'annuaire, en Europe.** `npx wrangler d1 create megga-clone-annuaire --jurisdiction eu`, puis son identifiant dans `clone/wrangler.jsonc` (`database_id` ; ce n'est pas un secret). Vérifier la juridiction avec `npx wrangler d1 info megga-clone-annuaire` : une autre page de Cloudflare dit encore que D1 ne l'accepte pas (docs/clone-agent/14).
2. **Les débits.** Les `namespace_id` 1001, 1002 et 1003 de `clone/wrangler.jsonc` doivent être libres dans tout le compte de MEGGA Inc. : aucun autre Worker de ce dépôt ne les prend ; le vérifier pour les autres.
3. **L'adresse de la porte.** À décider : un domaine à elle (par exemple `clone.megga.ai`, en `custom_domain`, comme `api.megga.ai` pour la porte des agents) ou l'adresse `workers.dev`. Elle n'est appelée que par la console, côté serveur. Avec un domaine à elle, poser aussi `"workers_dev": false` et `"preview_urls": false` dans `clone/wrangler.jsonc`, pour qu'aucune autre adresse ne reste ouverte.
   Le workflow déploie depuis `main` : l'identifiant de l'annuaire (étape 1) et l'adresse (cette étape) y sont fusionnés avant l'étape 4.
4. **Le premier déploiement**, par le workflow « déployer le clone » (Actions, sur `main`, en écrivant « Fusionne et déploie ») : l'annuaire, la passerelle, puis la porte.
5. **Les secrets**, depuis le Mac, wrangler connecté au compte de MEGGA Inc. : `clone/secrets.sh`. Il tire au hasard les clés de la porte (`CLE_SESSION`, `CLE_ANNUAIRE`, `CLE_ZONE_EUROPE`, `CLE_ADMIN`, `CLE_CONSOLE`) et pose la même paire sur la console (`CLONE_JETON`, `CLONE_ADMIN_JETON`), sans rien afficher. Seule la clé de Claude (`ANTHROPIC_API_KEY`) se saisit, en masqué. `CLE_ANNUAIRE` et `CLE_ZONE_EUROPE` ne sont jamais remplacées : les changer rendrait les données illisibles.
6. **La console.** `CLONE_URL` (l'adresse de l'étape 3) dans les variables de `console/hebergement/wrangler.jsonc`, puis le déploiement de la console (« déployer la console », sur `megga/console-vitesse`).
7. **La vérification en ligne**, avec un vrai titulaire :
   - l'inscription sur app.megga.ai/clone/inscription, le code reçu par courriel, la double authentification ;
   - un message au clone, sa réponse, puis la conversation relue après un rechargement ;
   - l'export, puis l'effacement ;
   - dans l'admin, l'écran Clones : les totaux, la fiche par identifiant, couper puis relancer à deux.

## Ensuite, à chaque version

Le workflow « déployer le clone », depuis `main`. Il relance les essais, applique les migrations de l'annuaire avant le code, puis déploie la passerelle et la porte.

## Ce qui reste fermé

- **WhatsApp** : mis de côté (22.11.2026). Le travail fait est sur la branche `megga/clone-c1-5c`, sans PR.
- **Stripe** : la phase 0 est gratuite seulement (docs/clone-agent/08). `STRIPE_SIGNATURE` n'est pas requis.
- **La zone États-Unis** : fermée (`ZONES_OUVERTES` vaut `europe`) ; `CLE_ZONE_ETATS_UNIS` n'est pas requis.
