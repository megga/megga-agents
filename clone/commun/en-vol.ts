// Les octets des fichiers qu'un isolat, partagé entre titulaires, tient en même temps : la porte (src/porte/pieces.ts), le relais et
// le Worker d'applications ont chacun leur budget. Au-delà, l'envoi est refusé et se refait un peu plus tard.

/** Le budget d'un isolat : loin sous sa mémoire (128 Mio), un fichier y coûtant jusqu'à deux fois sa taille. */
export const EN_VOL_MAX = 50 * 1024 * 1024;

/** Un budget neuf : réserver `octets`, c'est recevoir de quoi les rendre (une fois), ou null s'il n'y a pas la place. */
export function budgetEnVol(max = EN_VOL_MAX): (octets: number) => (() => void) | null {
  let enVol = 0;
  return (octets) => {
    if (enVol + octets > max) return null;
    enVol += octets;
    let rendu = false;
    return () => {
      if (rendu) return;
      rendu = true;
      enVol -= octets;
    };
  };
}
