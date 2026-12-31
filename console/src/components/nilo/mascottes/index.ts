import type { Mascotte } from "@/lib/clone-premiers-pas";
import { BRIO } from "./brio";
import type { Fiche } from "./fiche";
import { KUMO } from "./kumo";
import { LUMO } from "./lumo";
import { MIMO } from "./mimo";
import { NILO } from "./nilo";
import { OUMA } from "./ouma";
import { TILO } from "./tilo";
import { ZEPHI } from "./zephi";

// Les huit mascottes qui vivent dans le panneau, un fichier chacune : sa fiche et son jeu. Toutes ont le même moteur (moteur.js) ;
// ses données sont dans donnees/, ses deux images dans images/, produites par le même script que lui : on n'y retouche rien.
// En changer une : ses données, ses deux images, son fichier, une ligne ici ; ni vivant.ts ni les autres ne changent.

export type { Fiche };
export { NILO };

export const FICHES: Record<Mascotte, Fiche> = { Nilo: NILO, Kumo: KUMO, Brio: BRIO, Lumo: LUMO, Mimo: MIMO, Ouma: OUMA, Tilo: TILO, Zephi: ZEPHI };
