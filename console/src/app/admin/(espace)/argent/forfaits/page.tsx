import { Bandeau } from "@/components/admin/erreurs";
import { filtrerClients, peut, peutReglerForfaits } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { gardePage } from "@/lib/admin/garde";
import { bornerPayants } from "@/lib/admin/payants";
import { TA } from "@/lib/admin/textes";
import { FormAbonnement, FormRecharge } from "../../payants/forfaits/abonnement";
import { FormCatalogue } from "../../payants/forfaits/catalogue";
import { DossierArgent } from "../cadre";
import { ForfaitsClones } from "../clones";

// Le dossier des forfaits (couts.voir pour le lire, toile Console MEGGA, C-Argent) : chaque forfait, son prix, ses
// conversations, ses abonnés, sa recharge. Le catalogue se règle avec tarifs.regler sur un périmètre complet ; l'abonnement
// d'un client et ses recharges hors Stripe, avec tarifs.regler, pour les clients du périmètre.

const BLOC = "flex min-w-0 flex-col gap-1 rounded-[18px] bg-bg px-5 py-[18px] @max-[700px]:p-4";
const LIGNE = "grid min-h-11 grid-cols-[minmax(0,1fr)_120px_130px_80px] items-center gap-3 text-[14px] @max-[700px]:grid-cols-[minmax(0,1fr)_78px_92px_52px] @max-[700px]:gap-2 @max-[700px]:text-[13px]";

export default async function PageForfaits() {
  const a = await gardePage("couts.voir");
  const [lu, liste] = await Promise.all([ouRefus(atelier.payants()), ouRefus(atelier.clients())]);
  // L'atelier muet : la liste le dit (et ce dossier, sur un cadre étroit) ; les offres des clones, qui n'en dépendent pas, restent.
  if (lu instanceof RefusChamps)
    return (
      <DossierArgent icone="forfait" nom={TA.forfaits} sous="" niveau="h1">
        <div className="hidden @max-[1000px]:block">
          <Bandeau>{lu.message}</Bandeau>
        </div>
        <ForfaitsClones a={a} />
      </DossierArgent>
    );
  const v = bornerPayants(a, lu);
  const c = v.catalogue;
  const regle = peut(a, "tarifs.regler");
  const abonnements = new Map(lu.clients.map((l) => [l.client, l]));
  const abonnes = (id: string) => v.clients.filter((l) => l.abonnement.forfait === id && l.abonnement.statut !== "parti").length;
  const clients = liste instanceof RefusChamps ? [] : filtrerClients(a, liste.clients).map((x) => ({
    id: x.id, nom: x.entreprise || x.id, abonnement: abonnements.get(x.id)?.abonnement ?? null, stripeRelie: !!abonnements.get(x.id)?.stripe?.relie,
  }));
  return (
    <DossierArgent icone="forfait" nom={TA.forfaits} sous={TA.multipleVise(c.multiplicateur)} niveau="h1">
      {peutReglerForfaits(a) ? (
        <FormCatalogue catalogue={c} />
      ) : (
        <section aria-label={TA.forfaits} className={BLOC}>
          <div className={LIGNE + " min-h-[22px]! text-[12px]! text-faint"}>
            <span>{TA.forfait}</span>
            <span className="text-right">{TA.prixMensuel}</span>
            <span className="text-right">{TA.conversations}</span>
            <span className="text-right">{TA.clients}</span>
          </div>
          {c.forfaits.length ? c.forfaits.map((f) => (
            <div key={f.id} className={LIGNE}>
              <span className="flex min-w-0 flex-col">
                <b className="truncate font-[500]">{f.nom}</b>
                {f.recharge && <span className="truncate text-[12.5px] text-muted-ink">{TA.rechargeDe(f.recharge.conversations, TA.montantEn(f.recharge.prix, c.devise))}</span>}
              </span>
              <span className="text-right text-muted-ink tabular-nums">{TA.montantEn(f.prix_mensuel, c.devise)}</span>
              <span className="text-right text-muted-ink tabular-nums">{TA.nombre(f.conversations)}</span>
              <span className="text-right text-muted-ink tabular-nums">{TA.nombre(abonnes(f.id))}</span>
            </div>
          )) : <span className="text-[13px] text-muted-ink">{TA.aucunForfait}</span>}
        </section>
      )}
      {regle && liste instanceof RefusChamps && <Bandeau etat="warn">{liste.message}</Bandeau>}
      {regle && c.forfaits.length > 0 && clients.length > 0 && (
        <>
          <FormAbonnement clients={clients} forfaits={c.forfaits} />
          <FormRecharge clients={clients} />
        </>
      )}
      <ForfaitsClones a={a} />
    </DossierArgent>
  );
}

export const instant = false;
