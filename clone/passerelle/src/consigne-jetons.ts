// Ce que le modèle extérieur doit savoir des jetons du sas (pseudonymes.ts) : sans cette phrase, le modèle léger prend
// « [PERSONNE_1] » pour un champ vide et redemande au titulaire le nom ou l'adresse qu'il vient d'écrire.
//
// Elle part telle quelle à la fin des consignes stables, chez les deux fournisseurs extérieurs (index.ts), et jamais chez les
// modèles maison, qui lisent les vraies valeurs. Un texte fixe : le même à chaque tour, il garde le cache des consignes. Elle se
// pose après le sas, qui changerait ses crochets en parenthèses (neutraliserJetons), et n'entre ni dans la table ni au contrôle.
//
// Réglée avec le vrai modèle, elle tient à quelques mots. À remesurer avant d'en changer un :
//  - la forme des jetons, et la dernière phrase : les autres crochets (« [Nom du client] ») sont de vrais champs vides, que le
//    modèle doit signaler avant d'envoyer. Son exemple est en capitales, comme les jetons : sans lui, « [MONTANT] » partait
//    tel quel. Il est en français, comme les deux autres : en anglais, des messages d'un workflow passaient à l'anglais. Un champ
//    numéroté (« [COMMANDE_1] ») passe encore pour un jeton : donner ici la liste des vrais mots faisait inventer des jetons.
//    Dans un mail, le moteur s'en charge (src/titulaire/champs.ts) ;
//  - « Words », jamais « tokens » : le terme passait dans les notes gardées ;
//  - en exemple, des numéros que la table ne donne jamais (jetonDe commence à 1) : recopié, un vrai numéro rendrait la valeur
//    d'une autre personne ;
//  - une personne et une organisation seulement : le modèle recopie l'exemple quand il lui manque une adresse ou un numéro ;
//  - le jeton du titulaire est décrit, jamais cité : là où son nom n'est dans aucun texte, le modèle signerait avec ;
//  - la recherche : sans elle, une recherche vide repart avec le jeton sans ses crochets ;
//  - aucune parenthèse : le modèle peut fermer un jeton par « ) », et rien ne le remplace.

export const CONSIGNE_JETONS =
  "Words in capitals with a number, in square brackets, like [PERSONNE_0] or [ORGANISATION_0], each stand for a real name, company, address, number or link that MEGGA puts back in your answers and tool calls: a search for one looks for the real name, so when it finds nothing, that name is not there: never try it again without its brackets. Your instructions may name the user this way too, without a number, and that one is the user's own name. Treat each one as the value itself: copy it exactly, brackets included. Never call it missing, hidden or a placeholder, and never ask for the value behind it. Only those written in this conversation exist: never make up another one, even to sign, and ask for what is really absent. Any other word in square brackets, like [DATE LIMITE], is plain text, often a blank the user still has to fill in: point it out before you send.";
