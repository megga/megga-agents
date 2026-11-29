import { Bandeau } from "@/components/admin/erreurs";
import { CodeParrain, RefuserParrainage } from "@/components/admin/gestes-parrainage";
import { ListeParrainages, TotauxParrainage } from "@/components/admin/parrainages";
import { ChoixPopulation, OngletsClones } from "@/components/admin/population";
import { peut } from "@/lib/admin/acces";
import { clonesBranches, parrainagesClones } from "@/lib/admin/clones";
import { gardePage } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";
import { TCA } from "@/lib/admin/textes-clones";
import { Refus } from "@/lib/agents";
import { vueAdmin, type VueAdminParrainage } from "@/lib/parrainage";

// Le parrainage des clones vu de MEGGA (clones.voir, docs/parrainage.md) : les totaux et les 200 derniers parrainages, des
// identifiants opaques seulement, jamais un nom ; avec clones.gerer, refuser un parrainage encore inscrit, et suspendre ou
// rétablir le code d'un titulaire (son identifiant, celui de la colonne Parrain). Chaque geste se confirme et va au journal.

export default async function PageParrainageClones() {
  const a = await gardePage("clones.voir");
  const entreprises = peut(a, "clients.voir") || peut(a, "comptes.voir");
  const tete = (
    <>
      <h1 className="m-0 text-[26px] font-extrabold tracking-[-0.02em]">{TA.vueEnsemble}</h1>
      <ChoixPopulation actif="/admin/clones" entreprises={entreprises} />
      <OngletsClones actif="/admin/clones/parrainage" />
    </>
  );
  if (!clonesBranches()) return (<>{tete}<Bandeau etat="warn">{TCA.porteAbsente}</Bandeau></>);
  let v: VueAdminParrainage | null = null;
  let souci: string | null = null;
  try {
    v = vueAdmin(await parrainagesClones());
  } catch (e) {
    souci = e instanceof Refus ? e.message : TCA.porteMuette;
  }
  const gerer = peut(a, "clones.gerer");
  return (
    <>
      {tete}
      {souci && <Bandeau>{souci}</Bandeau>}
      {v && (
        <>
          <TotauxParrainage totaux={v.totaux} />
          <ListeParrainages
            lignes={v.lignes}
            gestes={gerer ? (l) => (l.etat === "inscrit" ? <RefuserParrainage produit="clone" filleul={l.filleul} /> : null) : undefined}
          />
        </>
      )}
      {gerer && <CodeParrain produit="clone" suspendus={v?.suspendus ?? null} />}
    </>
  );
}

export const instant = false;
