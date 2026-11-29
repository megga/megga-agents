import { CarteClone } from "@/components/clone/carte";
import { facteursDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { courrielDe, gardeClone } from "@/lib/clone-garde";
import { TC } from "@/lib/textes-clone";
import { ChangerAdresse } from "./changer";

// Changer le courriel d'un clone (docs/clone-agent/24) : depuis Sécurité, dans la carte des écrans hors de l'espace.
export default async function PageChangerAdresse() {
  const e = await gardeClone();
  const db = await pret();
  return (
    <CarteClone titre={TC.adresseTitre}>
      <ChangerAdresse actuelle={await courrielDe(db, e.utilisateur)} facteurs={await facteursDe(db, e.utilisateur)} />
    </CarteClone>
  );
}

export const instant = false;
