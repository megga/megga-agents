import { peut } from "@/lib/admin/acces";
import { clonesBranches, identifiant, pageClones, totauxClones, type PageDeClones, type Totaux } from "@/lib/admin/clones";
import { forfaitsDuFiltre } from "@/lib/admin/clones-ecran";
import { gardePage } from "@/lib/admin/garde";
import { TCA } from "@/lib/admin/textes-clones";
import { Refus } from "@/lib/agents";
import { pret } from "@/lib/base";
import { EcranClones, PrechargeClones } from "./ecran";
import { FicheClone } from "./fiche";

// Les clones vus de MEGGA, à l'habit de la toile (Clones.dc.html, 06.12.2026) : la grille des titulaires (9 par page : leur
// e-mail, leur inscription, leur forfait, leur pays), le résumé (Activité, Forfaits, Pays) et le dossier d'un clone, ouvert par
// son identifiant opaque (?id=t_…). Dans le dossier : Suivi (le compte, l'activité en nombres, jamais une conversation ni un
// portrait) et Forfait pour qui voit les coûts. Couper (une personne) et relancer (deux) avec clones.gerer ; les gestes sur le
// compte avec comptes.gerer ; l'argent avec tarifs.regler. Chaque route revérifie son droit.

const message = (e: unknown) => (e instanceof Refus ? e.message : TCA.porteMuette);

// Le préchargement de la barre ne voit que ce qui se rend avant la garde : PrechargeClones y fait venir le code de l'écran, rien d'autre.
// La garde et les données restent dans ClonesGardes, rendu à chaque requête (gardePage revérifie la session et le droit).
export default function PageClones({ searchParams }: PageProps<"/admin/clones">) {
  return (
    <>
      <PrechargeClones />
      <ClonesGardes searchParams={searchParams} />
    </>
  );
}

async function ClonesGardes({ searchParams }: Pick<PageProps<"/admin/clones">, "searchParams">) {
  const a = await gardePage("clones.voir");
  const gerer = peut(a, "clones.gerer");
  if (!clonesBranches()) {
    return <EcranClones totaux={null} souci={TCA.porteAbsente} grille={null} erreurGrille={null} forfaits={[]} gerer={gerer} ouvert={null} fiche={null} />;
  }
  const parametres = await searchParams;
  const id = typeof parametres.id === "string" && parametres.id ? identifiant(parametres.id) : null;
  const onglet = typeof parametres.onglet === "string" ? parametres.onglet : null;
  // Les totaux muets : la tête sans nombre et sans résumé ; la grille dit elle-même si la porte se tait. Le dossier ouvert à
  // l'arrivée : la grille derrière lui se lit au navigateur (une lecture de moins avant de le montrer).
  const [totaux, lue] = await Promise.all([
    totauxClones().catch((): Totaux | null => null),
    id
      ? null
      : pret()
          .then((b) => pageClones(b, a, { page: 1 }))
          .then((g): { grille: PageDeClones | null; erreur: string | null } => ({ grille: g, erreur: null }), (e: unknown) => ({ grille: null, erreur: message(e) })),
  ]);
  return (
    <EcranClones
      totaux={totaux}
      souci={null}
      grille={lue?.grille ?? null}
      erreurGrille={lue?.erreur ?? null}
      forfaits={forfaitsDuFiltre(totaux?.par_offre ?? null)}
      gerer={gerer}
      ouvert={id}
      fiche={id ? <FicheClone id={id} a={a} onglet={onglet} /> : null}
    />
  );
}

export const instant = false;
