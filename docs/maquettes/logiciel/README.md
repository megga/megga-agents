# Toile « Logiciel du clone »

Copie des fichiers de la toile de Julien, version `1796562746-7e12`, prise le 08.12.2026 depuis https://claude.ai/artifact/4S9VnkytJTYMbdjAm3iMaW. La toile fait foi pour tout écran du logiciel client (app.megga.ai) : structure, états, textes. Cette copie sert à lire la toile depuis le dépôt ; elle n'est pas servie en ligne et ne se modifie pas ici. Une nouvelle version de la toile remplace le dossier entier, avec son numéro de version dans ce fichier.

## Lire une planche

Chaque fichier `.dc.html` est une planche : son HTML et son CSS sont dans le fichier, entre `<x-dc>` et `</x-dc>`. Les styles communs sont dans `app.css` (logiciel, variables `--c-*`, clair et Graphite), `onb.css` (onboarding), `tel.css` (téléphone) et `console.css`. `canvas.json` donne le titre, la page et la taille de chaque planche, et les notes de Julien posées sur la toile (`notes`).

Les planches préfixées `O` sont l'onboarding et l'entrée sur ordinateur, `T` leurs versions téléphone, `Mail-` les e-mails. `Main`, `Rail`, `Reglages`, `Journal`, `A-valider`, `Apprendre`, `Applications`, `Marketplace`, `Nouveau`, `Recherche` et `Pastille` sont les pièces du logiciel, montées ensemble dans `Logiciel.dc.html` (ordinateur) et `T-Logiciel.dc.html` (téléphone). Des pièces montées ensemble partagent leurs styles : un sélecteur d'une pièce peut en toucher une autre.

## Planches

| Page | Fichier | Titre | Taille |
|---|---|---|---|
| Maquette | `Logiciel.dc.html` | Logiciel | 1280 × 820 |
| Maquette | `T-Logiciel.dc.html` | Logiciel | 390 × 844 |
| Pièces | `Main.dc.html` | Conversations | 1280 × 820 |
| Pièces | `A-valider.dc.html` | À valider | 1280 × 820 |
| Pièces | `Journal.dc.html` | Journal | 1280 × 820 |
| Pièces | `Reglages.dc.html` | Réglages | 1280 × 820 |
| Pièces | `Marketplace.dc.html` | Marketplace | 1280 × 820 |
| Pièces | `Apprendre.dc.html` | Apprendre | 1280 × 820 |
| Pièces | `Rail.dc.html` |  | 272 × 820 |
| Pièces | `Applications.dc.html` |  | 704 × 692 |
| Pièces | `Deconnexion.dc.html` | À bientôt | 1280 × 820 |
| Pièces | `Pastille.dc.html` | Pastille d'appel | 1280 × 820 |
| Pièces | `Recherche.dc.html` | Recherche | 1280 × 820 |
| Pièces | `Nouveau.dc.html` | Nouvel agent | 1280 × 820 |
| Onboarding | `O1-Clone.dc.html` | 1. Choisir son clone | 1280 × 820 |
| Onboarding | `O2-Travail.dc.html` | 2. Votre travail | 1280 × 820 |
| Onboarding | `O3-Corvees.dc.html` | 3. Ce que vous ne voulez plus faire | 1280 × 820 |
| Onboarding | `O4-Outils.dc.html` | 4. Vos outils | 1280 × 820 |
| Onboarding | `O1b-Photo.dc.html` | 1 bis. Votre avatar | 1280 × 820 |
| Onboarding | `O5-Ecriture.dc.html` | 5. Votre façon d'écrire | 1280 × 820 |
| Onboarding | `O6-Regles.dc.html` | 6. Vos règles | 1280 × 820 |
| Onboarding | `O7-Analyse.dc.html` | 7. Le clone se construit | 1280 × 820 |
| Onboarding | `O8-Pret.dc.html` | 8. Votre clone est prêt | 1280 × 820 |
| Onboarding | `O5-Writing-EN.dc.html` | 5 bis. En anglais | 1280 × 820 |
| Onboarding | `O9-Telephone.dc.html` | 3. Ce que vous ne voulez plus faire | 390 × 844 |
| Onboarding | `T1-Clone.dc.html` | 1. Choisir son clone | 390 × 844 |
| Onboarding | `T2-Travail.dc.html` | 2. Votre travail | 390 × 844 |
| Onboarding | `T4-Outils.dc.html` | 4. Vos outils | 390 × 844 |
| Onboarding | `T5-Ecriture.dc.html` | 5. Votre façon d'écrire | 390 × 844 |
| Onboarding | `T6-Regles.dc.html` | 6. Vos règles | 390 × 844 |
| Onboarding | `T7-Analyse.dc.html` | 7. Le clone se construit | 390 × 844 |
| Onboarding | `T8-Pret.dc.html` | 8. Votre clone est prêt | 390 × 844 |
| Onboarding | `T1b-Photo.dc.html` | 1 bis. Votre avatar | 390 × 844 |
| Onboarding | `Outils.dc.html` | En-tête : langue | 56 × 56 |
| Connexion | `O1-Connexion.dc.html` | A. Connexion : Nilo et Brio | 1440 × 900 |
| Connexion | `O2-Code.dc.html` | B. Code : Mimo et Lumo | 1440 × 900 |
| Connexion | `O3-Oubli.dc.html` | C. Mot de passe oublié : Kumo et Brio | 1440 × 900 |
| Connexion | `O4-Creation.dc.html` | Création du compte : Lumo | 1440 × 900 |
| Connexion | `O5-Inscription-code.dc.html` | D. Code d'inscription : Zephi et Ouma | 1440 × 900 |
| Connexion | `O6-Securite.dc.html` | E. Double authentification : Lumo et Nilo | 1440 × 900 |
| Connexion | `O7-Succes.dc.html` | Succès : Ouma et Mimo | 1440 × 900 |
| Connexion | `O7c-Essai-Offres.dc.html` | Votre essai : l'offre et le paiement | 1440 × 900 |
| Connexion | `O4b-Presque.dc.html` | Création du compte : la suite | 1440 × 900 |
| Connexion | `O1b-Deja.dc.html` | A bis. Adresse déjà inscrite | 1440 × 900 |
| Connexion | `O1-Etats.dc.html` | A. Connexion : les états | 2072 × 1388 |
| Connexion | `O2b-Perdu.dc.html` | B bis. Appareil perdu ? : Mimo et Lumo | 1440 × 900 |
| Connexion | `O2c-Secours.dc.html` | B ter. Code de secours : Mimo et Lumo | 1440 × 900 |
| Connexion | `O2-Etats.dc.html` | B. Code de connexion : les états | 1080 × 464 |
| Connexion | `O3b-Oubli-code.dc.html` | C bis. Le code et le nouveau mot de passe : Kumo et Brio | 1440 × 900 |
| Connexion | `O3c-Oubli-fait.dc.html` | C ter. Mot de passe changé : Ouma et Mimo | 1440 × 900 |
| Connexion | `O3-Etats.dc.html` | C. Mot de passe oublié : les états | 1576 × 604 |
| Connexion | `O4c-Attente.dc.html` | D bis. Liste d'attente | 1440 × 900 |
| Connexion | `O4-Etats.dc.html` | D. Inscription : les états | 2072 × 1148 |
| Connexion | `O6a-Cle.dc.html` | E bis. Clé d'accès ajoutée : Ouma et Mimo | 1440 × 900 |
| Connexion | `O6b-Mdp.dc.html` | E ter. Application : le mot de passe : Lumo et Nilo | 1440 × 900 |
| Connexion | `O6c-QR.dc.html` | E quater. Application : le code QR | 1440 × 900 |
| Connexion | `O6d-Codes.dc.html` | E quinquies. Codes de secours | 1440 × 900 |
| Connexion | `O6-Etats.dc.html` | E. Double authentification : les états | 2072 × 740 |
| Connexion | `T-Connexion.dc.html` | Téléphone : A. Connexion | 390 × 844 |
| Connexion | `T-Code.dc.html` | Téléphone : B. Code | 390 × 844 |
| Connexion | `T-Perdu.dc.html` | Téléphone : B bis. Appareil perdu ? | 390 × 844 |
| Connexion | `T-Secours.dc.html` | Téléphone : B ter. Code de secours | 390 × 844 |
| Connexion | `T-Oubli.dc.html` | Téléphone : C. Mot de passe oublié | 390 × 844 |
| Connexion | `T-Oubli-code.dc.html` | Téléphone : C bis. Le code et le nouveau mot de passe | 390 × 844 |
| Connexion | `T-Oubli-fait.dc.html` | Téléphone : C ter. Mot de passe changé | 390 × 844 |
| Connexion | `T-Creation.dc.html` | Téléphone : Création du compte | 390 × 844 |
| Connexion | `T-Presque.dc.html` | Téléphone : Création du compte : la suite | 390 × 844 |
| Connexion | `T-Attente.dc.html` | Téléphone : D bis. Liste d'attente | 390 × 844 |
| Connexion | `T-Inscription-code.dc.html` | Téléphone : D. Code d'inscription | 390 × 844 |
| Connexion | `T-Securite.dc.html` | Téléphone : E. Double authentification | 390 × 844 |
| Connexion | `T-Cle.dc.html` | Téléphone : E bis. Clé d'accès ajoutée | 390 × 844 |
| Connexion | `T-Mdp.dc.html` | Téléphone : E ter. Application : le mot de passe | 390 × 844 |
| Connexion | `T-QR.dc.html` | Téléphone : E quater. Application : le code QR | 390 × 844 |
| Connexion | `T-Codes.dc.html` | Téléphone : E quinquies. Codes de secours | 390 × 844 |
| Connexion | `T-Succes.dc.html` | Téléphone : Succès | 390 × 844 |
| Connexion | `T-Essai.dc.html` | Téléphone : votre essai | 390 × 844 |
| E-mails | `Mail-Essai.dc.html` | E-mail : Fin de l'essai, 3 jours avant | 680 × 541 |
| E-mails | `Mail-Renouvellement.dc.html` | E-mail : Renouvellement annuel, 30 jours avant | 680 × 614 |
| E-mails | `Mail-Paiement-refuse.dc.html` | E-mail : Paiement refusé | 680 × 502 |
| E-mails | `Mail-Pause.dc.html` | E-mail : Clone en pause | 680 × 471 |
| E-mails | `Mail-Credits-20.dc.html` | E-mail : Crédits à 20 % | 680 × 460 |
| E-mails | `Mail-Credits-epuises.dc.html` | E-mail : Crédits épuisés | 680 × 460 |
| E-mails | `Mail-Plafond.dc.html` | E-mail : Plafond atteint | 680 × 429 |
| E-mails | `Mail-Veille.dc.html` | E-mail : Compte en veille, 30 jours sans visite | 680 × 471 |
| E-mails | `Mail-Effacement.dc.html` | E-mail : Effacement dans un mois, 11 mois sans abonnement | 680 × 460 |
| E-mails | `Mail-Attente.dc.html` | E-mail : Sortie de la liste d'attente | 680 × 429 |
| E-mails | `T-Mail-Essai.dc.html` | Téléphone : Fin de l'essai, 3 jours avant | 390 × 844 |
| E-mails | `T-Mail-Renouvellement.dc.html` | Téléphone : Renouvellement annuel, 30 jours avant | 390 × 844 |
| E-mails | `T-Mail-Paiement-refuse.dc.html` | Téléphone : Paiement refusé | 390 × 844 |
| E-mails | `T-Mail-Pause.dc.html` | Téléphone : Clone en pause | 390 × 844 |
| E-mails | `T-Mail-Credits-20.dc.html` | Téléphone : Crédits à 20 % | 390 × 844 |
| E-mails | `T-Mail-Credits-epuises.dc.html` | Téléphone : Crédits épuisés | 390 × 844 |
| E-mails | `T-Mail-Plafond.dc.html` | Téléphone : Plafond atteint | 390 × 844 |
| E-mails | `T-Mail-Veille.dc.html` | Téléphone : Compte en veille, 30 jours sans visite | 390 × 844 |
| E-mails | `T-Mail-Effacement.dc.html` | Téléphone : Effacement dans un mois, 11 mois sans abonnement | 390 × 844 |
| E-mails | `T-Mail-Attente.dc.html` | Téléphone : Sortie de la liste d'attente | 390 × 844 |
| Onboarding | `O7b-Echec.dc.html` | 7 bis. La construction échoue | 1280 × 820 |
| Onboarding | `T7b-Echec.dc.html` | 7 bis. La construction échoue | 390 × 844 |
