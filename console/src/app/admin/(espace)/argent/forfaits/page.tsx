import { Bandeau } from "@/components/admin/erreurs";
import { filtrerClients, peut, peutReglerForfaits, type Acces } from "@/lib/admin/acces";
import { PART_RECHARGE, rechargeCommune, remiseCommune, type Qui, type VueArgent } from "@/lib/admin/argent-ecran";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { bornerPayants } from "@/lib/admin/payants";
import { TA } from "@/lib/admin/textes";
import { TAC } from "@/lib/admin/textes-argent-clones";
import { TAG } from "@/lib/admin/textes-argent";
import { FormAbonnement, FormRecharge } from "../../payants/forfaits/abonnement";
import { EcranArgent } from "../cadre";
import { lireGrille, OffresClones } from "../clones";
import { entreeArgent } from "../commun";
import { ecrire, prixDe, type Devise } from "@/lib/admin/argent-devises";
import { ForfaitsEntreprises } from "./entreprises";
import Link from "next/link";
import { jourDe, seRetire } from "@/lib/admin/facturation";
import { TE } from "@/lib/admin/textes-entreprises";

// Les forfaits (toile Console MEGGA, Argent.dc.html, état Forfaits ; couts.voir pour les lire). Entreprises : la carte de
// tête et le tableau (forfaits/entreprises.tsx) ; avec tarifs.regler, sous le tableau, l'abonnement d'un client et sa
// recharge hors Stripe (gestes d'avant, que la toile ne dessine pas). Clones : l'essai en tête, puis les offres et les
// crédits en plus (clones.tsx).

type Entree = { a: Acces; qui: Qui; vues: VueArgent[]; bascule: { qui: Qui; href: string }[]; devise: Devise | null };

async function Entreprises({ a, qui, vues, bascule, devise }: Entree) {
  const [lu, liste] = await Promise.all([ouRefus(atelier.payants()), ouRefus(atelier.clients())]);
  if (lu instanceof RefusChamps) {
    return <EcranArgent key={qui} qui={qui} vue="forfaits" bascule={bascule} vues={vues} devise={devise}><Bandeau>{lu.message}</Bandeau></EcranArgent>;
  }
  const v = bornerPayants(a, lu);
  const c = v.catalogue;
  const regle = peut(a, "tarifs.regler");
  const abonnes = Object.fromEntries(c.forfaits.map((f) => [f.id, v.clients.filter((l) => l.abonnement.forfait === f.id && l.abonnement.statut !== "parti").length]));
  const remise = remiseCommune(c.forfaits);
  const recharge = rechargeCommune(c.forfaits);
  const noms = new Map(liste instanceof RefusChamps ? [] : liste.clients.map((x) => [x.id, x.entreprise]));
  const lesAbonnements = new Map(lu.clients.map((l) => [l.client, l]));
  const clients = liste instanceof RefusChamps ? [] : filtrerClients(a, liste.clients).map((x) => ({
    id: x.id, nom: x.entreprise || x.id, abonnement: lesAbonnements.get(x.id)?.abonnement ?? null, stripeRelie: !!lesAbonnements.get(x.id)?.stripe?.relie,
    seRetire: seRetire(lesAbonnements.get(x.id)?.stripe),
    devise: x.devise ?? lesAbonnements.get(x.id)?.devise, contrat: lesAbonnements.get(x.id)?.contrat ?? null,
  }));
  return (
    <EcranArgent key={qui} qui={qui} vue="forfaits" bascule={bascule} vues={vues} devise={devise}>
      {!!v.demandes?.length && (
        <section className="ag-carte ag-gestes" aria-label={TE.demandesForfait} data-testid="demandes-forfait">
          <h2 className="m-0 text-[16px] font-semibold">{TE.demandesForfait}</h2>
          <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[14px]">
            {v.demandes.map((d) => (
              <li key={d.client}>
                <Link href={`/admin/entreprises/${encodeURIComponent(d.client)}/argent`} className="font-semibold hover:underline">{noms.get(d.client) || d.client}</Link>
                {", "}
                {TE.demandeDe(c.forfaits.find((f) => f.id === d.forfait)?.nom ?? d.forfait, TA.rythmes[d.rythme].toLowerCase(), jourDe(d.quand))}
              </li>
            ))}
          </ul>
        </section>
      )}
      <ForfaitsEntreprises
        catalogue={c}
        abonnes={abonnes}
        regler={peutReglerForfaits(a)}
        resume={{
          lib: remise === null ? TA.multipleVise(c.multiplicateur) : TAG.multipleEtRemise(c.multiplicateur, remise),
          recharge: recharge ? {
            conversations: TA.nombre(recharge.conversations),
            prix: Object.fromEntries(Object.entries(prixDe(recharge, recharge.prix, c.devise)).map(([d, p]) => [d, ecrire(p, Number.isInteger(p) ? 0 : 2)])),
            sous: TAG.sousPart(PART_RECHARGE),
          } : null,
        }}
      />
      {regle && liste instanceof RefusChamps && <Bandeau etat="warn">{liste.message}</Bandeau>}
      {regle && c.forfaits.length > 0 && clients.length > 0 && (
        <section className="ag-carte ag-gestes">
          <FormAbonnement clients={clients} forfaits={c.forfaits} devise={c.devise} />
          <FormRecharge clients={clients} />
        </section>
      )}
    </EcranArgent>
  );
}

async function Clones({ a, qui, vues, bascule, devise }: Entree) {
  const g = await lireGrille(a);
  return (
    <EcranArgent key={qui} qui={qui} vue="forfaits" bascule={bascule} vues={vues} devise={devise}>
      {"erreur" in g ? (
        <Bandeau etat="warn">{g.erreur}</Bandeau>
      ) : (
        <>
          <section className="ag-hero" aria-label={TA.forfaits}>
            <div className="ag-ht"><h2>{TA.forfaits}</h2></div>
            <div className="ag-kp">
              <div className="ag-k"><span className="lib">{TAC.essai}</span><b>{TAC.jours(g.grille.essai.jours)}</b></div>
              <div className="ag-k"><span className="lib">{TAG.creditsEssai}</span><b>{TA.nombre(g.grille.essai.credits)}</b></div>
              <div className="ag-k"><span className="lib">{TAG.parPersonne}</span><b>{TAG.uneFois}</b></div>
            </div>
          </section>
          <section className="ag-carte ag-remplit" aria-label={TAC.clones}>
            <OffresClones grille={g.grille} titulaires={g.titulaires} />
          </section>
        </>
      )}
    </EcranArgent>
  );
}

export default async function PageForfaits({ searchParams }: PageProps<"/admin/argent/forfaits">) {
  const e = await entreeArgent("forfaits", searchParams);
  return e.qui === "clones" ? <Clones {...e} /> : <Entreprises {...e} />;
}

export const instant = false;
