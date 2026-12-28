import { Bandeau } from "@/components/admin/erreurs";
import { peutReglerTarifs } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { lireRaisonnent, posteDuModele, postesDistincts } from "@/lib/admin/postes-modeles";
import { lireSuivis, modelesSansTarif } from "@/lib/admin/suivi";
import { TA } from "@/lib/admin/textes";
import { TE } from "@/lib/admin/textes-entreprises";
import { EcranArgent } from "../cadre";
import { entreeArgent } from "../commun";
import { ReglerDepassement } from "./depassement";
import { EcranTarifs } from "./edition";

// Les tarifs des entreprises (toile Console MEGGA, Argent.dc.html ; couts.voir pour les lire, tarifs.regler pour les
// changer). Les modèles vus sans tarif dans l'activité des 30 derniers jours (ceux du périmètre) sont signalés, et proposés
// à l'ajout en modification. Côté clones, rien : la porte n'a pas de tarifs propres (commun.ts ne l'ouvre pas). Aucun modèle
// n'est nommé : chacun prend le nom de son poste (lib/admin/postes-modeles.ts), d'après la configuration des agents.

export default async function PageTarifs({ searchParams }: PageProps<"/admin/argent/tarifs">) {
  const { a, qui, vues, bascule, devise } = await entreeArgent("tarifs", searchParams);
  const [t, lu, rs, dep] = await Promise.all([ouRefus(atelier.tarifs()), ouRefus(lireSuivis(a, 30, atelier)), ouRefus(lireRaisonnent(a, atelier)), ouRefus(atelier.depassement())]);
  if (t instanceof RefusChamps) {
    return <EcranArgent key={qui} qui={qui} vue="tarifs" bascule={bascule} vues={vues} devise={devise}><Bandeau>{t.message}</Bandeau></EcranArgent>;
  }
  // L'activité illisible n'empêche pas de lire ni de changer les tarifs : rien n'est alors proposé.
  const sansTarif = lu instanceof RefusChamps ? [] : modelesSansTarif(lu.lectures).filter((m) => !Object.hasOwn(t.modeles, m));
  // Les configurations illisibles : chaque modèle compte alors pour le rapide, et les tarifs se lisent sans se changer
  // (une ligne de poste fausse donnerait son prix à des modèles d'un autre poste).
  const raisonnent = rs instanceof RefusChamps ? new Set<string>() : rs;
  const postes = Object.fromEntries([...Object.keys(t.modeles), ...sansTarif].map((m) => [m, posteDuModele(m, raisonnent)]));
  const sansTarifPostes = postesDistincts(sansTarif, raisonnent).map((p) => TE.postes[p]);
  return (
    <EcranArgent key={qui} qui={qui} vue="tarifs" bascule={bascule} vues={vues} devise={devise}>
      {sansTarifPostes.length > 0 && <Bandeau etat="warn">{TA.sansTarif(sansTarifPostes.join(", "))}</Bandeau>}
      <EcranTarifs tarifs={t} proposes={sansTarif} postes={postes} regler={peutReglerTarifs(a) && !(rs instanceof RefusChamps)} />
      {!(dep instanceof RefusChamps) && <ReglerDepassement reglage={dep} regler={peutReglerTarifs(a)} />}
    </EcranArgent>
  );
}

export const instant = false;
