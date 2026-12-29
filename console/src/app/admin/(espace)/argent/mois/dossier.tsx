import { Bandeau } from "@/components/admin/erreurs";
import { peut, voitClient, type Acces } from "@/lib/admin/acces";
import { moisArgent, moisCourant, type LigneArgent, type MoisArgent } from "@/lib/admin/argent";
import { DEVISES, montantDevise, rentrees, signe, tauxDesFactures, type Devise } from "@/lib/admin/argent-devises";
import { adresseLecture, arcsAnneau, meilleursClients, revenuParOffre, type Qui, type VueArgent } from "@/lib/admin/argent-ecran";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import type { Poste } from "@/lib/admin/entreprises";
import { SUR_CONTRAT } from "@/lib/admin/facturation";
import { bornerPayants } from "@/lib/admin/payants";
import { coutsParPoste, lireRaisonnent, postesDistincts } from "@/lib/admin/postes-modeles";
import { agregerReleves } from "@/lib/admin/releves";
import { TA } from "@/lib/admin/textes";
import { TAG } from "@/lib/admin/textes-argent";
import { TE } from "@/lib/admin/textes-entreprises";
import { jourZurich } from "@/lib/admin/usage";
import { BoutonToutVoir, EcranArgent, type PageToutVoir } from "../cadre";
import { RemboursementsDuMois } from "../clones";
import { LienPaiement } from "../paiement";
import { BoutonRecharge } from "../recharge";
import { CarteSuivre, TousLesClients } from "./listes";
import { Pastille } from "./pastille";
import { Rentrees } from "./rentrees";

// Le mois en cours dans Argent (toile Console MEGGA, Argent.dc.html, état Mois). L'atelier ne garde que ce mois-ci : ni
// onglets des mois passés, ni variation sur le mois d'avant, ni courbe du revenu jour par jour (blocs C, absents).
// Entreprises : la carte de tête (le revenu, le coût, la marge et le multiple visé, les conversations, « Coût par poste »),
// les meilleurs clients (revenu et part, sans évolution) ; au panneau, l'anneau du revenu par offre et la carte Bientôt à
// court / En retard. « Tout voir » ouvre les clients, les abonnements (leurs statuts, les recharges, les liens de paiement),
// le coût par poste. Clones : les remboursements du mois seulement (le revenu, le coût, la marge des clones : blocs C).
//
// Plusieurs devises (toile, 07.12.2026) : la devise de lecture se choisit en haut (?devise=, sinon celle du catalogue) ; les totaux
// (revenu, coût, marge, revenu par offre) s'y lisent, au taux réglé par le paiement de chaque facture (atelier, GET
// /factures) ; chaque entreprise garde la sienne dans les listes. « Rentrées », à côté de « Coût par poste », ouvre les
// factures du mois (filtre Devise, dossier d'une facture avec sa conversion et son taux). Sans taux : un tiret court.

/** Les factures lues pour les taux : trois mois, pour qu'une devise peu payée ce mois-ci ait encore un taux proche. */
const JOURS_TAUX = 92;
const deux = (n: number) => Math.round(n * 100) / 100;
const STATUTS = [["actif", ""], ["essai", ""], ["retard", "souci"], ["parti", "silence"]] as const;
/** Les meilleurs clients montrés dans la carte ; les autres dans « Tout voir ». */
const EN_CARTE = 6;

/** Un abonné près de son enveloppe vide : la jauge de ce qu'il a consommé, la recharge (ou ce qui l'empêche). */
function Court({ l, recharger }: { l: LigneArgent; recharger: boolean }) {
  const part = l.enveloppe > 0 ? Math.min(100, Math.round((l.consommees / l.enveloppe) * 100)) : 0;
  return (
    <div className="ag-court">
      <div className="txt">
        <b>{l.nom}</b>
        <div className="ag-jauge limite"><i style={{ width: `${part}%` }} /></div>
        <span className="s">{TA.conversationsSur(l.consommees, l.enveloppe)}</span>
      </div>
      {recharger && l.recharge && !l.rechargeEnCours && !l.stripeRelie ? (
        <BoutonRecharge client={l.client} nom={l.nom} conversations={l.recharge.conversations} prix={l.recharge.prix}
          prixTexte={TA.montantEn(l.recharge.prix, l.devise)} />
      ) : l.rechargeEnCours ? <span className="s">{TA.rechargeEnCours}</span> : null}
    </div>
  );
}

/** Un abonné en retard : le lien de paiement à créer puis copier (tarifs.regler). */
function Retard({ l, lien }: { l: LigneArgent; lien: boolean }) {
  return (
    <div className="ag-court">
      <div className="txt">
        <b>{l.nom}</b>
        {l.sansStripe && <span className="s souci">{TA.sansStripe}</span>}
      </div>
      {lien && <LienPaiement client={l.client} portail={l.stripeRelie} />}
    </div>
  );
}

/** Le coût par poste (Raisonnement, Rapide, Voix, Écoute), jamais un modèle nommé. */
function Postes({ m, postes }: { m: MoisArgent; postes: { poste: Poste; cout: number }[] }) {
  const max = Math.max(0, ...postes.map((p) => p.cout));
  if (!postes.length) return <p className="ag-pj-vide">{TA.aucunPoste}</p>;
  return (
    <div className="ag-pj-liste">
      {postes.map((p) => (
        <div key={p.poste} className="ag-poste">
          <span title={TE.postes[p.poste]}>{TE.postes[p.poste]}</span>
          <div className="ag-jauge"><i style={{ width: `${max > 0 ? Math.round((p.cout / max) * 100) : 0}%` }} /></div>
          <span>{TA.montantEn(deux(p.cout), m.postesEnLecture ? m.devise : m.deviseCouts)}</span>
        </div>
      ))}
    </div>
  );
}

type Entree = { a: Acces; qui: Qui; vues: VueArgent[]; bascule: { qui: Qui; href: string }[]; devise: Devise | null; lecture: Devise };

async function MoisEntreprises({ a, qui, vues, bascule, devise, lecture }: Entree) {
  // 31 jours de relevé : le 1er du mois y est encore le 31.
  const [lu, liste, r, rs, fa] = await Promise.all([
    ouRefus(atelier.payants()),
    ouRefus(atelier.clients()),
    ouRefus(atelier.releves(31)),
    ouRefus(lireRaisonnent(a, atelier)),
    ouRefus(atelier.factures(JOURS_TAUX)),
  ]);
  const choixLecture = { code: lecture, choix: DEVISES.map((d) => ({ code: d, href: adresseLecture(qui, d) })) };
  if (lu instanceof RefusChamps) {
    return (
      <EcranArgent key={qui} qui={qui} vue="mois" bascule={bascule} vues={vues} devise={devise} lecture={choixLecture}>
        <Bandeau>{lu.message}</Bandeau>
      </EcranArgent>
    );
  }
  const v = bornerPayants(a, lu);
  const noms = new Map(liste instanceof RefusChamps ? [] : liste.clients.map((c) => [c.id, c.entreprise]));
  const aujourdhui = jourZurich(new Date());
  // Les taux viennent de toutes les factures lues (un taux n'est pas une donnée d'un client) ; les rentrées montrées, du
  // périmètre du membre seulement.
  const factures = fa instanceof RefusChamps ? [] : fa.factures;
  const connus = tauxDesFactures(factures);
  const m = moisArgent(v, r instanceof RefusChamps ? null : r, a, noms, aujourdhui, lecture, factures, connus);
  const debutS = Date.parse(`${moisCourant(aujourdhui).debut}T00:00:00Z`) / 1000;
  const nomsForfaits = new Map([...v.catalogue.forfaits.map((f) => [f.id, f.nom] as const), [SUR_CONTRAT, TAG.contrats] as const]);
  const lesRentrees = rentrees(factures.filter((f) => voitClient(a, f.client)), debutS, lecture, connus, noms, nomsForfaits);
  const regle = peut(a, "tarifs.regler");
  // Les postes sans tarif ne sont pas comptés : le coût serait sous-estimé sans le dire.
  // Les modèles rangés en postes d'après la configuration des agents (illisible : chacun compte pour le rapide).
  const raisonnent = rs instanceof RefusChamps ? new Set<string>() : rs;
  const sansTarif = r instanceof RefusChamps ? [] : postesDistincts(agregerReleves(r, a).sansTarif, raisonnent).map((p) => TE.postes[p]);
  const postes = coutsParPoste(m.postes, raisonnent);
  const clients = meilleursClients(m.lignes);
  const offres = revenuParOffre(v, new Map(m.lignes.map((l) => [l.client, { revenu: l.revenuLecture, recharges: l.rechargesLecture }])));
  const arcs = arcsAnneau(offres);
  const revenu = m.revenu === null ? TA.inconnu : TA.nombre(Math.round(m.revenu));
  const courts = m.courts.length
    ? m.courts.map((l) => <Court key={l.client} l={l} recharger={regle} />)
    : <p className="ag-vide">{TA.aucunACourt}</p>;
  const retards = m.retards.length
    ? m.retards.map((l) => <Retard key={l.client} l={l} lien={regle} />)
    : <p className="ag-vide">{TA.aucunEnRetard}</p>;
  const pages: Record<string, PageToutVoir> = {
    clients: { titre: TAG.meilleursClients, nombre: clients.length, contenu: <TousLesClients clients={clients} lecture={lecture} devises={DEVISES} /> },
    rentrees: { titre: TAG.rentrees, nombre: lesRentrees.length, nu: true, contenu: <Rentrees lignes={lesRentrees} lecture={lecture} devises={DEVISES} /> },
    abonnements: {
      titre: TA.abonnements,
      contenu: (
        <div className="ag-pj-liste">
          <div className="ag-chips">
            {STATUTS.map(([s, ton]) => (
              <span key={s}><i>{TAG.statuts[s]}</i><b className={ton}>{TA.nombre(m.statuts[s])}</b></span>
            ))}
          </div>
          <div className="ag-bloc"><span className="ko-et">{TA.bientotACourt}</span>{courts}</div>
          <div className="ag-bloc"><span className="ko-et">{TA.enRetard}</span>{retards}</div>
        </div>
      ),
    },
    couts: { titre: TA.coutParPoste, contenu: <Postes m={m} postes={postes} /> },
  };
  const panneau = (
    <>
      {offres.length > 0 && (
        <section className="ag-carte ag-donut" aria-label={TAG.revenuParOffre}>
          <h2>{TAG.revenuParOffre}</h2>
          <div className="ag-ring">
            <svg viewBox="0 0 42 42" aria-hidden>
              {arcs.map((x, i) => (
                <circle key={i} cx="21" cy="21" r="15.9" fill="none" strokeWidth="4" strokeLinecap="round"
                  style={{ stroke: x.couleur, strokeDasharray: x.dasharray, strokeDashoffset: x.dashoffset }} />
              ))}
            </svg>
            <div className="centre"><b>{revenu}</b><span>{signe(m.devise)}</span></div>
          </div>
          <div className="ag-leg">
            {offres.map((o) => (
              <span key={o.cle}><i style={{ background: o.couleur }} />{o.nom}<b>{`${o.part} %`}</b></span>
            ))}
          </div>
        </section>
      )}
      <CarteSuivre courts={courts} retards={retards} />
    </>
  );
  return (
    <EcranArgent key={qui} qui={qui} vue="mois" bascule={bascule} vues={vues} devise={devise} panneau={panneau} pages={pages} lecture={choixLecture}>
      {!v.releve_lisible && <Bandeau etat="warn">{TA.releveIllisiblePayants}</Bandeau>}
      {fa instanceof RefusChamps && <Bandeau etat="warn">{fa.message}</Bandeau>}
      {sansTarif.length > 0 && <Bandeau etat="warn">{TA.sansTarif(sansTarif.join(", "))}</Bandeau>}
      {r instanceof RefusChamps && <Bandeau etat="warn">{r.message}</Bandeau>}
      <section className="ag-hero" aria-label={m.nom}>
        <div className="ag-ht"><h2>{m.nom}</h2></div>
        <div className="ag-val"><b>{revenu}<small>{signe(m.devise)}</small></b></div>
        <div className="ag-hb">
          <span><i>{TA.cout}</i><b>{m.cout === null ? montantDevise(Math.round(m.coutBrut), m.deviseCouts) : montantDevise(Math.round(m.cout), m.devise)}</b></span>
          <span>
            <i>{TA.marge}</i>
            <b className={m.multiple !== null && m.multiple < m.vise ? "souci" : undefined}>
              {m.multiple === null ? TA.inconnu : TA.multipleDe(m.multiple)}
              <small>{TA.visee(m.vise)}</small>
            </b>
          </span>
          <span><i>{TA.conversations}</i><b>{TA.nombre(m.consommees)}</b></span>
          <BoutonToutVoir page="rentrees" texte={TAG.rentrees} classe="ag-cout" />
          <BoutonToutVoir page="couts" texte={TA.coutParPoste} classe="ag-cout" />
        </div>
      </section>
      <section className="ag-carte ag-remplit" aria-label={TAG.meilleursClients}>
        <div className="ag-th"><h2>{TAG.meilleursClients}</h2>{clients.length > 0 && <BoutonToutVoir page="clients" />}</div>
        {clients.length ? (
          <div className="ag-tab">
            <span className="t">{TAG.entreprise}</span>
            <span className="t">{TAG.revenuDuMois}</span>
            <span className="t">{TAG.part}</span>
            {clients.slice(0, EN_CARTE).map((c) => (
              <div key={c.client}>
                <div className="ag-cl"><Pastille nom={c.nom} /><b>{c.nom}</b></div>
                <span className="ag-n">{montantDevise(Math.round(c.revenu), c.devise)}</span>
                <span className="ag-n">{c.part === null ? TA.inconnu : `${TA.nombre(c.part)} %`}</span>
              </div>
            ))}
          </div>
        ) : <p className="ag-vide">{TA.videPayants}</p>}
      </section>
    </EcranArgent>
  );
}

async function MoisClones({ a, qui, vues, bascule, devise }: Entree) {
  return (
    <EcranArgent key={qui} qui={qui} vue="mois" bascule={bascule} vues={vues} devise={devise}>
      <RemboursementsDuMois a={a} jour={jourZurich(new Date())} />
    </EcranArgent>
  );
}

export async function VueMois(p: Entree) {
  return p.qui === "clones" ? <MoisClones {...p} /> : <MoisEntreprises {...p} />;
}
