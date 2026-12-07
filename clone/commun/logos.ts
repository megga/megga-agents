// Les logos des applications, servis depuis notre domaine (sous-lot 26.1 du plan 26) : copiés une fois dans la console
// (console/public/logos/) par outils/logos-applications.mjs, qui écrit aussi ce manifeste. Le navigateur du titulaire ne
// les charge jamais chez le fournisseur de connexions. Un nom absent du manifeste n'a pas de logo : la carte montre l'initiale.

import manifeste from "./logos.json";

const LOGOS = (manifeste as { logos: Record<string, string> }).logos;

/** Le chemin du logo d'une application sur notre domaine (« /logos/<fichier> »), s'il a été copié. */
export const logoCopie = (nom: string | undefined): string | undefined => (nom && Object.hasOwn(LOGOS, nom) ? `/logos/${LOGOS[nom]}` : undefined);

