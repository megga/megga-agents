import { Bandeau } from "@/components/admin/erreurs";
import { peut } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { lireSuivis, modelesSansTarif } from "@/lib/admin/suivi";
import { TA } from "@/lib/admin/textes";
import { EcranArgent } from "../cadre";
import { entreeArgent } from "../commun";
import { EcranTarifs } from "./edition";

// Les tarifs des entreprises (toile Console MEGGA, Argent.dc.html ; couts.voir pour les lire, tarifs.regler pour les
// changer). Les modèles vus sans tarif dans l'activité des 30 derniers jours (ceux du périmètre) sont signalés, et proposés
// à l'ajout en modification. Côté clones, rien : la porte n'a pas de tarifs propres (commun.ts ne l'ouvre pas).

export default async function PageTarifs({ searchParams }: PageProps<"/admin/argent/tarifs">) {
  const { a, qui, vues, bascule } = await entreeArgent("tarifs", searchParams);
  const [t, lu] = await Promise.all([ouRefus(atelier.tarifs()), ouRefus(lireSuivis(a, 30, atelier))]);
  if (t instanceof RefusChamps) {
    return <EcranArgent key={qui} qui={qui} vue="tarifs" bascule={bascule} vues={vues}><Bandeau>{t.message}</Bandeau></EcranArgent>;
  }
  // L'activité illisible n'empêche pas de lire ni de changer les tarifs : rien n'est alors proposé.
  const sansTarif = lu instanceof RefusChamps ? [] : modelesSansTarif(lu.lectures).filter((m) => !Object.hasOwn(t.modeles, m));
  return (
    <EcranArgent key={qui} qui={qui} vue="tarifs" bascule={bascule} vues={vues}>
      {sansTarif.length > 0 && <Bandeau etat="warn">{TA.sansTarif(sansTarif.join(", "))}</Bandeau>}
      <EcranTarifs tarifs={t} proposes={sansTarif} regler={peut(a, "tarifs.regler")} />
    </EcranArgent>
  );
}

export const instant = false;
