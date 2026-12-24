// Ce que le modèle extérieur doit savoir des jetons du sas (pseudonymes.ts) : sans cette phrase, le modèle léger prend
// « [PERSONNE_1] » pour un champ vide et redemande au titulaire le nom ou l'adresse qu'il vient d'écrire.
//
// Elle part telle quelle à la fin des consignes stables, chez les deux fournisseurs extérieurs (index.ts), et jamais chez les
// modèles maison, qui lisent les vraies valeurs. Un texte fixe : le même à chaque tour, il garde le cache des consignes. Elle se
// pose après le sas, qui changerait ses crochets en parenthèses (neutraliserJetons), et n'entre ni dans la table ni au contrôle.
//
// Mesurée avec le vrai modèle, elle tient à quelques mots :
//  - « Words », jamais « tokens » : le terme passait dans les notes gardées (« le jeton Paul Durand ») ;
//  - en exemple, une personne et une organisation, jamais une adresse ni un numéro : quand il en manque un, le modèle
//    écrivait celui de l'exemple, que rien ne remplace au retour ;
//  - le jeton du titulaire est décrit, jamais cité : là où son nom n'est dans aucun texte (le calcul du Portrait), le modèle
//    signait avec le jeton lu ici, et le titulaire le voyait ;
//  - la recherche : sans elle, une recherche vide repart avec le jeton sans ses crochets ;
//  - aucune parenthèse : avec elles, le modèle a fermé un jeton par « ) » deux fois sur 88, et rien ne le remplace.

export const CONSIGNE_JETONS =
  "Words in square brackets, like [PERSONNE_1] or [ORGANISATION_1], each stand for a real value, such as a name, a company, an address, a number or a link, that MEGGA puts back in your answers and tool calls: a search for [PERSONNE_1] looks for the real name, and when it finds nothing, that name is not there. Your instructions may name the user this way too, and that one is the user's own name. Treat each one as the value itself: copy it exactly, brackets included. Never call it missing, hidden or a placeholder, and never ask for the value behind it. Only those written in this conversation exist: never make up another one, and ask for what is really absent.";
