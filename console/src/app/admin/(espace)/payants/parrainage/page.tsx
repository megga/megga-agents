import { Bandeau } from "@/components/admin/erreurs";
import { CodeParrain, RefuserParrainage } from "@/components/admin/gestes-parrainage";
import { Onglets } from "@/components/admin/onglets";
import { ListeParrainages, TotauxParrainage } from "@/components/admin/parrainages";
import { Tuile } from "@/components/admin/tuile";
import { filtrerClients, peut, peutReglerForfaits } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { gardePage } from "@/lib/admin/garde";
import { bornerParrainages, ONGLETS_PAYANTS } from "@/lib/admin/payants";
import { TA } from "@/lib/admin/textes";
import { TP } from "@/lib/admin/textes-parrainage";
import { vueAdmin } from "@/lib/parrainage";
import { FormReglage } from "./reglage";

// Le parrainage des entreprises (couts.voir pour le lire, docs/parrainage.md) : le réglage (tarifs.regler sur un périmètre
// complet ; sinon il se lit), les totaux, les parrainages du périmètre avec leur état ; avec tarifs.regler, refuser un
// parrainage encore inscrit et suspendre ou rétablir le code d'un client. Chaque geste se confirme et va au journal.

export default async function PageParrainagePayants() {
  const a = await gardePage("couts.voir");
  const tete = (
    <>
      <h1 className="m-0 text-[26px] font-extrabold tracking-[-0.02em]">{TA.clientsPayants}</h1>
      <Onglets onglets={ONGLETS_PAYANTS} actif="/admin/payants/parrainage" />
    </>
  );
  const [lu, liste] = await Promise.all([ouRefus(atelier.parrainages()), ouRefus(atelier.clients())]);
  if (lu instanceof RefusChamps) {
    return (
      <>
        {tete}
        <Bandeau>{lu.message}</Bandeau>
      </>
    );
  }
  const v = bornerParrainages(a, vueAdmin(lu));
  const clients = liste instanceof RefusChamps ? [] : filtrerClients(a, liste.clients).map((c) => ({ id: c.id, nom: c.entreprise || c.id }));
  const noms = new Map(clients.map((c) => [c.id, c.nom]));
  const gerer = peut(a, "tarifs.regler");
  const r = v.reglage;
  return (
    <>
      {tete}
      {r && peutReglerForfaits(a) && <FormReglage reglage={r} />}
      {r && !peutReglerForfaits(a) && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3">
          <Tuile titre={TP.actif} valeur={r.actif ? TP.oui : TP.non} etat={r.actif ? undefined : "warn"} />
          <Tuile titre={TP.conversationsParrain} valeur={TA.nombre(r.conversations_parrain)} />
          <Tuile titre={TP.conversationsFilleul} valeur={TA.nombre(r.conversations_filleul)} />
          <Tuile titre={TP.plafondAnnuel} valeur={TA.nombre(r.plafond_annuel)} />
        </div>
      )}
      <TotauxParrainage totaux={v.totaux} />
      <ListeParrainages
        lignes={v.lignes}
        nom={(id) => noms.get(id) ?? id}
        gestes={gerer ? (l) => (l.etat === "inscrit" ? <RefuserParrainage produit="atelier" filleul={l.filleul} /> : null) : undefined}
      />
      {gerer && liste instanceof RefusChamps && <Bandeau etat="warn">{liste.message}</Bandeau>}
      {gerer && clients.length > 0 && <CodeParrain produit="atelier" clients={clients} suspendus={v.suspendus} />}
    </>
  );
}

export const instant = false;
