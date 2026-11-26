# Maquette des écrans de connexion du clone

Prototype cliquable des écrans de connexion de app.megga.ai, en mode sombre Graphite.
C'est la référence visuelle validée par Julien le 25.11.2026, version 42 de l'artefact
https://claude.ai/artifact/6qWSP7WRnBPnZaF4vqQqXZ. Elle n'est pas servie en ligne.

## Ouvrir

```bash
cd docs/maquettes && python3 -m http.server 8000
```

Puis ouvrir http://localhost:8000/connexion/. Servir le dossier `docs/maquettes` entier : après la création du compte, la maquette passe à celle de l'onboarding (`../onboarding/`). Le bouton « Écrans », en bas à droite, mène à chaque écran et à chaque état d'erreur.

## Ce qu'elle contient

- 20 écrans : connexion, code, code de secours, appareil perdu, mot de passe oublié, inscription, double authentification, compte, déconnexion, clone effacé.
- Sur ordinateur, une mise en scène à deux mascottes par partie : l'une sur la carte, l'autre en bas à gauche, sous son regard.

| Partie | Sur la carte | En bas à gauche |
|---|---|---|
| Connexion | Nilo | Brio |
| Code | Mimo | Lumo |
| Mot de passe oublié | Kumo | Brio |
| Code d'inscription | Zéphi | Ouma |
| Double authentification | Lumo | Nilo |
| Succès | Ouma | Mimo |
| Déconnexion | Tilo | Kumo |
| Création du clone | Lumo seul | |

- Après la création du compte (code d'inscription, puis double authentification activée ou passée), on arrive sur l'onboarding du clone. Une connexion habituelle mène toujours à « Compte ».
- Sur téléphone, chaque partie garde une seule mascotte, et aucun compagnon n'apparaît.
- La liste des pays reprend tous les pays, nommés en français, avec une recherche et un drapeau rond. Elle s'ouvre vers le haut quand la place manque en bas.

## Fichiers

- `index.html` : la page entière, sans dépendance à installer (police Poppins chargée depuis Google Fonts).
- `images/` : les mascottes détourées, en WebP. Les originaux et les versions détourées en PNG sont rangés sur le Bureau de Julien, dans `Mascottes MEGGA/Connexion/`.
- `drapeaux/` : les drapeaux ronds, tirés de flag-icons 7.6.0 sous licence MIT (`LICENCE-flag-icons.txt`).
