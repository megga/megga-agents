import type { Mascotte } from "@/lib/clone-premiers-pas";
import brio from "./images/brio.avif";
import kumo from "./images/kumo.avif";
import lumo from "./images/lumo.avif";
import mimo from "./images/mimo.avif";
import nilo from "./images/nilo.avif";
import ouma from "./images/ouma.avif";
import tilo from "./images/tilo.avif";
import zephi from "./images/zephi.avif";
import mesures from "./mesures.json";
import type { Mesures } from "./moteur";

// Ce que le moteur demande de chaque mascotte : ses mesures, et l'image où il prend le visage, les yeux clos et les iris. La régie
// charge ce fichier avec le moteur, au premier visage qui peut vivre.

const MESURES = mesures as unknown as Record<Mascotte, Mesures>;

export const VIVANTES: Record<Mascotte, { mesures: Mesures; image: string }> = {
  Nilo: { mesures: MESURES.Nilo, image: nilo.src },
  Mimo: { mesures: MESURES.Mimo, image: mimo.src },
  Lumo: { mesures: MESURES.Lumo, image: lumo.src },
  Brio: { mesures: MESURES.Brio, image: brio.src },
  Kumo: { mesures: MESURES.Kumo, image: kumo.src },
  Tilo: { mesures: MESURES.Tilo, image: tilo.src },
  Ouma: { mesures: MESURES.Ouma, image: ouma.src },
  Zephi: { mesures: MESURES.Zephi, image: zephi.src },
};
