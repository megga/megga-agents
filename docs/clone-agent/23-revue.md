# 23. La revue de l'architecture, et les modèles par offre

Demande de Thomas (22.11.2026) : sur quel modèle tourne le clone, peut-on donner un modèle plus ou moins puissant selon l'offre, et l'architecture prévue tient-elle (solidité, fiabilité, robustesse, rentabilité, attractivité) ?

Écrit le 22.11.2026, mis à jour le 26.11.2026 sur l'état de main : la passerelle a depuis reçu ses paliers (lot C4.4) et la réflexion approfondie. Thomas a tranché les questions de la revue le 26.11.2026 (dernière section). Il s'appuie sur [13-architecture-mondiale.md](13-architecture-mondiale.md), [10-tarifs.md](10-tarifs.md), [12-confidentialite.md](12-confidentialite.md) et sur le prototype [clone/](../../clone/README.md). Les limites et les prix des fournisseurs, et les décisions de Julien du 22.11.2026 (Workers AI pour les modèles maison, l'API directe de Claude), sont dans [14-verifications-c1.md](14-verifications-c1.md), écrit le même jour : là où les deux diffèrent, 14 fait foi. Les prix des modèles sont ceux de [passerelle/wrangler.jsonc](../../clone/passerelle/wrangler.jsonc), relevés le 23.11.2026 ; les remarques sur le marché datent de mi-2026 et sont à revérifier.

## L'architecture prévue, en un schéma

```mermaid
flowchart TB
  U[Titulaire<br/>app web, mobile, WhatsApp] --> P

  subgraph CF[Cloudflare, payé à l'usage]
    P[Porte<br/>Worker, sessions, Stripe] --> A[(Annuaire D1<br/>identifiant opaque, zone)]
    subgraph J[Juridiction UE ou US]
      T[Instance du titulaire<br/>Durable Object, SQLite<br/>moteur TypeScript, clé, alarmes]
      W[Workflows<br/>tâches longues]
      B[Navigateur à la demande]
      F[(Fichiers R2 chiffrés)]
    end
    G[Passerelle des modèles<br/>classe, pseudonymise, seule à avoir les clés]
  end

  P --> T
  T --> W
  T --> B
  T --> F
  T --> G
  G -->|données en clair| OM[Modèles maison, Workers AI<br/>gpt-oss 20B et 120B]
  G -->|texte pseudonymisé seulement| EX[Claude<br/>Haiku 5.5, Sonnet 5.5, Opus 5.5]
  T --> S[Services du titulaire<br/>Gmail, Agenda, Outlook en direct ; Composio]
```

## Sur quel modèle tourne le clone aujourd'hui

Il n'y a pas un modèle, mais un routage fait par la passerelle à chaque tour ([passerelle/src/index.ts](../../clone/passerelle/src/index.ts), [passerelle/wrangler.jsonc](../../clone/passerelle/wrangler.jsonc)) :

| Travail | Modèle | Condition |
|---|---|---|
| Trier, ingérer, extraire, transcrire | gpt-oss-20b, sur Workers AI | toujours (gamme « simple ») |
| Agir avec des outils, sur du pseudonymisé | Claude Haiku 5.5 (palier léger) | le premier palier de toute tâche qui sort |
| Écrire dans le style du titulaire, ou une tâche que le léger n'a pas su faire | Claude Sonnet 5.5, effort `medium` (palier standard) | la tâche ne redescend jamais |
| Réflexion approfondie | Claude Opus 5.5 (palier difficile), 5 crédits | Pro et Ultra, sur demande ; ailleurs la tâche se fait au standard, au poids d'une tâche |
| Même chose, données sensibles | gpt-oss-120b, sur Workers AI | classe A, niveau strict, ou fuite repérée par le sas |
| Offre Local | modèle ouvert sur la machine, renfort cloud | |

Le titulaire ne voit jamais le nom d'un modèle ([11-offre-locale.md](11-offre-locale.md)).

**Ce qui a changé depuis le 22.11.2026** : les deux constats de la première version sont réglés. L'offre compte (le difficile n'est ouvert qu'en Pro et Ultra, [moteur.ts](../../clone/src/titulaire/moteur.ts)), et Opus est appelé. Le léger (Haiku 5.5) passe avant le standard, ce que la revue ne proposait pas : il n'écrit jamais au nom du titulaire, il monte au standard dès qu'il le voudrait.

## Un modèle plus ou moins puissant selon l'offre

La proposition ci-dessous date du 22.11.2026. Le plancher commun est construit : tout texte dans le style du titulaire est écrit au standard, quelle que soit l'offre. Le reste est tranché dans la dernière section.

L'idée de Thomas est bonne, à une condition : **le plancher de rédaction est le même pour toutes les offres.** La promesse, c'est « il écrit comme vous ». Un clone Free ou Plus qui écrit mal ne convertit pas, et la rentabilité repose sur 3 à 10 % de gratuits qui passent payants (10). Ce qui change d'une offre à l'autre, c'est la profondeur, pas le plancher.

### La proposition

| Offre | Rédiger et agir | Décisions difficiles | Autres leviers |
|---|---|---|---|
| Free | Sonnet 5.5, effort `low` | non | modèle maison pour tout le reste |
| Plus | Sonnet 5.5, effort `medium` (comme aujourd'hui) | non | |
| Pro | Sonnet 5.5, effort `high` | Opus 5.5, choisi par un routeur | historique complet dans la recherche |
| Ultra | Opus 5.5 par défaut pour les contacts importants | Opus 5.5, effort `high` | tâches en parallèle |

### Ce que ça coûte

Opus 5.5 ne coûte plus que deux fois Sonnet 5.5 (4 $ et 20 $ par million de jetons, contre 2 $ et 10 $). Si Ultra rédige sur Opus par défaut, en reprenant la répartition de 10 (70 % de travail simple, le reste sur Opus) :

| | Tâche moyenne | Coût au plafond (4 500 crédits) | Marge typique (Europe) |
|---|---|---|---|
| Ultra aujourd'hui | environ 0,018 $ | 98,70 $ | environ 73 % |
| Ultra avec Opus par défaut, 1 crédit la tâche | environ 0,032 $ | environ 153 $ (95 % du revenu net) | environ 59 % |
| Ultra avec Opus par défaut, 1,5 crédit la tâche | environ 0,032 $ | environ 105 $ | environ 70 % |

**Recommandation** : Opus par défaut dans Ultra, à 1,5 crédit la tâche. C'est le mécanisme du crédit qui tient la marge, comme prévu dans 10.

### Ce qu'on exclut

- **Fable 5.2**, même pour Ultra : il exige une conservation de 30 jours chez Anthropic, ce qui contredit « sans conservation ni entraînement » de 12.
- **Les fils de messages gardés côté serveur** (`thread`) : ils ne sont pas couverts par la non-conservation.

### Ce qu'on mesure avant de construire une cascade

Opus 5.5 en effort `low` contre Sonnet 5.5 en effort `medium`, jugés par « Qui a écrit ça ? » sur les mêmes tâches. Un seul modèle avec un effort réglé par offre peut coûter autant qu'une cascade, avec un seul cache et moins de code.

### Une tension à trancher

Le produit ne nomme jamais le modèle. Ultra ne peut donc pas se vendre sur « Opus » : il se vend sur le résultat (« rédaction premium », « réflexion approfondie », heures rendues). Les utilisateurs avancés choisissent souvent sur le modèle ; c'est un argument qu'on s'interdit.

## Le challenge, axe par axe

### Solidité (sécurité)

**Ce qui tient** : une instance par titulaire, aucune base commune de contenu, une passerelle qui seule détient les clés, une sortie fermée par défaut, des canaris. Les essais ont déjà attrapé deux vraies fuites.

**Ce qui reste à traiter** :

1. **La passerelle voit en clair le texte de tous les titulaires.** L'isolation est parfaite au stockage, mais le traitement passe par un seul point. C'est la cible n°1 : revue de sécurité dédiée, déploiement à part, droits d'accès séparés.
2. **La détection du sas repose sur des règles et la liste des contacts connus.** GLiNER, prévu dans 12, ne tourne pas dans un Worker : il faudra un appel au modèle maison avant chaque appel à Claude, soit de la latence et une dépendance de plus.
3. **La clé de zone est un secret Cloudflare** : un accès au compte Cloudflare suffit à tout déchiffrer. À dire sur la page publique de sécurité, et à protéger par le bris de glace à deux personnes.
4. **Le navigateur qui agit avec les identifiants du titulaire** (C6) est l'actif le plus sensible, et le plus fragile en droit : beaucoup de banques interdisent l'accès automatisé dans leurs conditions.

### Fiabilité

1. **Les mécanismes du 99,9 % de [10-tarifs.md](10-tarifs.md) (« La disponibilité et le temps de travail ») décrivent l'ancienne architecture** : réserve de conteneurs, base de cellule qui bascule. Ils n'existent pas dans 13. À réécrire.
2. **Une tâche traverse des fournisseurs en série** : Cloudflare, la passerelle, l'hébergeur des modèles ouverts, Anthropic, Gmail. Aucun ne garantit 99,9 % à MEGGA. Comme la passerelle échoue fermée, une panne de l'hébergeur des modèles ouverts arrête le tri et toutes les tâches sensibles.
3. **Recommandation** : au lancement, un objectif de disponibilité publié, pas un engagement dédommagé ; deux hébergeurs de modèles ouverts par zone ; la mesure limitée à ce que MEGGA tient (la porte et l'instance répondent).
4. **Les secours de modèle côté serveur** (`fallbacks: "default"`) ne jouent que sur un refus pour raison de sécurité, jamais sur une panne ([14](14-verifications-c1.md), section 5). Julien a retenu l'API directe, qui les garde ; le secours en cas de panne d'Anthropic reste à écrire côté passerelle.

### Robustesse

1. **Les vecteurs en mémoire dans l'instance** : un isolat a environ 128 Mo. 50 000 morceaux de 1 024 dimensions en nombres flottants font environ 200 Mo. Pour l'historique complet de Pro et Ultra, il faut des vecteurs quantifiés (8 bits ou binaires) ou un index à part.
2. **Le navigateur à la demande** a des limites de concurrence par compte Cloudflare (à vérifier en C1) : un goulot quand beaucoup de titulaires agissent en même temps.
3. **Deux moteurs, Python et TypeScript, pour une petite équipe** : c'est la vraie fragilité, plus que la technique. La parité de configuration (13) aide, mais chaque garde-fou existe deux fois.

### Rentabilité

1. **Le crédit protège bien la marge** : c'est la bonne idée du dossier.
2. **Le coût d'une tâche n'est pas mesuré.** Les 0,05 $ d'une tâche Sonnet supposent trois appels et un cache qui sert. Le cache éphémère dure 5 minutes et le dossier de chaque titulaire est unique (avec la date du jour dans les consignes) : chaque tâche paiera une écriture de cache. Une boucle d'agent réelle fait souvent 5 à 10 appels. **À mesurer en C1, avant d'ouvrir Plus.**
3. **Les modèles maison ne coûtent pas moins cher que Haiku 5.5** (0,10 $ et 0,50 $ par million de jetons), plutôt l'inverse chez un hébergeur souverain. La confidentialité a un prix, petit mais réel.
4. **L'onboarding a un coût** que la grille ne compte pas : lire l'historique complet d'un titulaire Pro. Petit par titulaire, à ajouter au coût fixe.
5. **Les coûts fixes dominent** : validation de sécurité de Google pour Gmail, juriste, test d'intrusion, puis ISO 27001, et l'équipe. Le seuil de rentabilité est de l'ordre de 1 000 à 2 500 payants (calcul de 10, à refaire avec de vrais coûts fixes).

### Attractivité

État du marché mi-2026, à revérifier :

1. **Les grandes plateformes intègrent des agents là où sont les données** : dans la messagerie et l'agenda, pour le prix d'un abonnement que l'utilisateur paie déjà. Elles n'ont pas de validation Google à passer.
2. **Des produits vendent déjà des brouillons « dans votre ton »** autour de 30 par mois.
3. **Ce qui nous distingue** : une confidentialité prouvée par l'architecture (MEGGA est une société de cybersécurité), et un clone qui agit vraiment, sur tous les comptes. C'est ce que la page d'accueil doit dire, plus que les crédits.
4. **Plus à 20 est bien placé.** Pro à 100 et Ultra à 200 sont durs à vendre au grand public avec un modèle qu'on ne nomme pas. Un palier entre 40 et 50 serait à tester.
5. **La limite de 100 utilisateurs Gmail** avant la validation de Google plafonne mécaniquement la croissance au début : la validation est sur le chemin critique.

## En résumé

L'architecture est solide sur l'isolation et la confidentialité. Ses points faibles :

1. un engagement de disponibilité écrit pour une autre architecture ;
2. des coûts par tâche jamais mesurés ;
3. un périmètre de C1 à C9 large pour une petite équipe.

Le modèle selon l'offre s'intègre bien, à condition de garder le même plancher de rédaction pour tous et de faire passer la différence par l'effort, Opus et le poids en crédits. Depuis, le plancher et Opus en Pro et Ultra sont construits ; le coût d'une tâche est calculé sur le code dans la nouvelle grille ([10-tarifs.md](10-tarifs.md), en cours de relecture), il reste à le relever sur de vrais titulaires.

## Les décisions de Thomas (26.11.2026)

Thomas tranche les orientations techniques du clone (Thomas et Julien sont à parts égales). Pour chaque question, l'option recommandée par la revue est retenue.

| Question | Décision | Ce qui reste à faire |
|---|---|---|
| 1. Le modèle selon l'offre | **Le même plancher pour tous** : le style du titulaire s'écrit au standard (Sonnet 5.5), quelle que soit l'offre. **Opus sur demande en Pro et Ultra**, comme construit. **Pas d'Opus par défaut en Ultra ni d'effort réglé par offre** tant que « Qui a écrit ça ? » n'a pas montré un gain : l'effort reste `medium` partout. | la mesure : Opus 5.5 en effort `low` contre Sonnet 5.5 en effort `medium`, sur les mêmes tâches, avec les premiers titulaires. Si Opus gagne, Ultra rédige sur Opus à 1,5 crédit la tâche (calcul plus haut). |
| 2. Fable 5.2 | **Exclu de toutes les offres** tant qu'il exige une conservation de 30 jours. Les fils gardés côté serveur (`thread`) aussi. | rien : la passerelle ne le nomme pas. |
| 3. La disponibilité | **Un objectif publié, sans dédommagement, au lancement.** La mesure ne porte que sur ce que MEGGA tient : la porte et l'instance répondent. | aligner [10-tarifs.md](10-tarifs.md) : la nouvelle grille (relecture en cours) propose encore 99,5 et 99,9 % avec des crédits rendus. |
| 4. Le coût réel d'une tâche | **Relevé avant d'ouvrir un abonnement payant**, sur le relevé chiffré de la passerelle (appels, cache, jetons de réflexion). | comparer le relevé des premiers titulaires aux hypothèses de 10. |
| 5. La revue de sécurité de la passerelle | **Oui, en phase 1, avec le test d'intrusion** : la passerelle voit en clair le texte de tous les titulaires. Déploiement à part, droits d'accès séparés, bris de glace à deux personnes pour la clé de zone. | inscrite au test d'intrusion de la phase 1 ([08-lots.md](08-lots.md)). |

**Le secours en cas de panne d'Anthropic** (Fiabilité, point 4) : le SDK rejoue deux fois une erreur passagère ; au-delà, la tâche échoue fermée. Un second fournisseur pour Claude n'est pas retenu au lancement (Bedrock n'a pas les secours côté serveur, [14](14-verifications-c1.md)) : à revoir si les pannes se voient dans le relevé.
