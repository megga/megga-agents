import { CorpsEcran, EnTeteEcran } from "@/components/clone/en-tete";
import { CARTE } from "@/components/clone/styles";
import { facteursDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { courrielDe, gardeClone } from "@/lib/clone-garde";
import { TC } from "@/lib/textes-clone";
import { ChangerAdresse } from "./changer";

// Changer le courriel d'un clone (docs/clone-agent/24) : un sous-écran de Sécurité, dans la coquille du logiciel.
export default async function PageChangerAdresse() {
  const e = await gardeClone();
  const db = await pret();
  return (
    <>
      <EnTeteEcran titre={TC.adresseTitre} retour={{ href: "/clone/securite", nom: TC.securite }} />
      <CorpsEcran>
        <section className={CARTE}>
          <ChangerAdresse actuelle={await courrielDe(db, e.utilisateur)} facteurs={await facteursDe(db, e.utilisateur)} />
        </section>
      </CorpsEcran>
    </>
  );
}

export const instant = false;
