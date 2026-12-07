import { EtatPlein } from "@/components/admin/dossiers";
import { Bandeau } from "@/components/admin/erreurs";
import { Icone } from "@/components/admin/icones";
import { filtrerClients, peut, peutReglerForfaits, type Acces } from "@/lib/admin/acces";
import { dateCourte, entonnoir, TON_PARRAINAGE, type Qui, type VueArgent } from "@/lib/admin/argent-ecran";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { parrainagesClones } from "@/lib/admin/clones";
import { bornerParrainages } from "@/lib/admin/payants";
import { TA } from "@/lib/admin/textes";
import { TCA } from "@/lib/admin/textes-clones";
import { TAG } from "@/lib/admin/textes-argent";
import { TP } from "@/lib/admin/textes-parrainage";
import { Refus } from "@/lib/agents";
import { vueAdmin, type LigneParrainage, type VueAdminParrainage } from "@/lib/parrainage";
import type { Devise } from "@/lib/admin/argent-devises";
import { EcranArgent } from "../cadre";
import { entreeArgent } from "../commun";
import { Pastille } from "../mois/pastille";
import { CodeDUnClient, Reglage, Refuser, type Produit } from "./gestes";

// Le parrainage (toile Console MEGGA, Argent.dc.html, état Parrainage ; docs/parrainage.md). En tête, l'entonnoir : codes
// partagés, inscrits, ceux qui ont payé, ce qui a été offert. Puis la liste : le nouveau client, son parrain, où il en est,
// son inscription, et « Refuser » tant qu'il n'a pas payé. Au panneau : le réglage (entreprises) et le code d'un client.
// Entreprises : couts.voir pour lire, tarifs.regler pour les gestes (le réglage, sur un périmètre complet). Clones :
// clones.voir pour lire, clones.gerer pour les gestes ; des identifiants opaques seulement, jamais un nom. L'onglet Codes
// de la toile n'est pas là : ni l'atelier ni la porte ne rendent la liste des codes (seulement leur nombre).

type Entree = { a: Acces; qui: Qui; vues: VueArgent[]; bascule: { qui: Qui; href: string }[]; devise: Devise | null };

function Etat({ l }: { l: LigneParrainage }) {
  if (!l.etat) return <EtatPlein ton="silence">{TP.etatInconnu}</EtatPlein>;
  const motif = l.etat === "refuse" && l.motif ? TAG.motifs[l.motif] : null;
  return <EtatPlein ton={TON_PARRAINAGE[l.etat]}>{motif ? `${TAG.etats[l.etat]}, ${motif}` : TAG.etats[l.etat]}</EtatPlein>;
}

/** Un client ou un titulaire de la liste : la pastille et le nom (entreprises), l'identifiant seul (clones). */
function Personne({ nom, produit }: { nom: string | null; produit: Produit }) {
  if (!nom) return <div className="ag-nl"><b className="silence">{TAG.retire}</b></div>;
  return (
    <div className="ag-nl">
      {produit === "atelier" && <Pastille nom={nom} petite />}
      <b className={produit === "clone" ? "ko-mono" : undefined} title={nom}>{nom}</b>
    </div>
  );
}

function Parrainage({ entree: { qui, vues, bascule, devise }, produit, v, nom, gerer, panneau }: {
  entree: Entree;
  produit: Produit;
  v: VueAdminParrainage;
  nom: (id: string) => string;
  gerer: boolean;
  panneau: React.ReactNode;
}) {
  const f = entonnoir(v.totaux);
  const etapes: [string, number][] = [
    [TAG.codesPartages, f.codes],
    [TAG.inscrits, f.inscrits],
    [TAG.ontPaye, f.ontPaye],
    [produit === "atelier" ? TAG.conversationsOffertes : TAG.creditsOfferts, f.offerts],
  ];
  return (
    <EcranArgent key={qui} qui={qui} vue="parrainage" bascule={bascule} vues={vues} devise={devise} panneau={panneau}>
      <section className="ag-hero" aria-label={TAG.parrainage}>
        <div className="ag-ht"><h2>{TAG.parrainage}</h2></div>
        <div className="ag-fn">
          {etapes.map(([lib, n], i) => (
            <div key={lib} className="contents">
              {i > 0 && <Icone nom="droite" className="ag-ar" />}
              <div className="ag-st"><span className="lib">{lib}</span><b>{TA.nombre(n)}</b></div>
            </div>
          ))}
        </div>
      </section>
      <section className="ag-carte ag-remplit" aria-label={TAG.parrainage}>
        <div className="ag-defile">
          <div className="ag-plg t">
            <span>{TAG.nouveauClient}</span>
            <span>{TAG.parrainePar}</span>
            <span>{TAG.ouIlEnEst}</span>
            <span>{TAG.inscritLe}</span>
            <span />
          </div>
          {v.lignes.map((l) => (
            <div key={l.filleul} className="ag-plg">
              <Personne nom={nom(l.filleul)} produit={produit} />
              <Personne nom={l.parrain ? nom(l.parrain) : null} produit={produit} />
              <span className="ag-etat"><Etat l={l} /></span>
              <span className="ag-d">{dateCourte(l.cree_le)}</span>
              <span className="ag-geste">{gerer && l.etat === "inscrit" && <Refuser produit={produit} filleul={l.filleul} />}</span>
            </div>
          ))}
          {!v.lignes.length && <p className="ag-vide">{TP.vide}</p>}
        </div>
      </section>
    </EcranArgent>
  );
}

async function Entreprises(e: Entree) {
  const { a, qui, vues, bascule, devise } = e;
  const [lu, liste] = await Promise.all([ouRefus(atelier.parrainages()), ouRefus(atelier.clients())]);
  if (lu instanceof RefusChamps) {
    return <EcranArgent key={qui} qui={qui} vue="parrainage" bascule={bascule} vues={vues} devise={devise}><Bandeau>{lu.message}</Bandeau></EcranArgent>;
  }
  const v = bornerParrainages(a, vueAdmin(lu));
  const clients = liste instanceof RefusChamps ? [] : filtrerClients(a, liste.clients).map((c) => ({ id: c.id, nom: c.entreprise || c.id }));
  const noms = new Map(clients.map((c) => [c.id, c.nom]));
  const gerer = peut(a, "tarifs.regler");
  const panneau = (
    <div className="ag-panneau">
      {v.reglage && <Reglage reglage={v.reglage} regler={peutReglerForfaits(a)} />}
      {gerer && clients.length > 0 && <CodeDUnClient produit="atelier" clients={clients} suspendus={v.suspendus} />}
      {gerer && liste instanceof RefusChamps && <Bandeau etat="warn">{liste.message}</Bandeau>}
    </div>
  );
  return <Parrainage entree={e} produit="atelier" v={v} nom={(id) => noms.get(id) ?? id} gerer={gerer} panneau={panneau} />;
}

async function Clones(e: Entree) {
  const { a, qui, vues, bascule, devise } = e;
  let v: VueAdminParrainage;
  try {
    v = vueAdmin(await parrainagesClones());
  } catch (x) {
    return (
      <EcranArgent key={qui} qui={qui} vue="parrainage" bascule={bascule} vues={vues} devise={devise}>
        <Bandeau>{x instanceof Refus ? x.message : TCA.porteMuette}</Bandeau>
      </EcranArgent>
    );
  }
  const gerer = peut(a, "clones.gerer");
  const panneau = gerer ? <div className="ag-panneau"><CodeDUnClient produit="clone" suspendus={v.suspendus} /></div> : undefined;
  return <Parrainage entree={e} produit="clone" v={v} nom={(id) => id} gerer={gerer} panneau={panneau} />;
}

export default async function PageParrainage({ searchParams }: PageProps<"/admin/argent/parrainage">) {
  const e = await entreeArgent("parrainage", searchParams);
  return e.qui === "clones" ? <Clones {...e} /> : <Entreprises {...e} />;
}

export const instant = false;
