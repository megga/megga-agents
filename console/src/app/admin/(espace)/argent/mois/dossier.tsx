import { Bandeau } from "@/components/admin/erreurs";
import { peut, type Acces } from "@/lib/admin/acces";
import { moisArgent, type LigneArgent, type MoisArgent } from "@/lib/admin/argent";
import { arcsAnneau, meilleursClients, revenuParOffre, type Qui, type VueArgent } from "@/lib/admin/argent-ecran";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import type { Poste } from "@/lib/admin/entreprises";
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

// Le mois en cours dans Argent (toile Console MEGGA, Argent.dc.html, état Mois). L'atelier ne garde que ce mois-ci : ni
// onglets des mois passés, ni variation sur le mois d'avant, ni courbe du revenu jour par jour (blocs C, absents).
// Entreprises : la carte de tête (le revenu, le coût, la marge et le multiple visé, les conversations, « Coût par poste »),
// les meilleurs clients (revenu et part, sans évolution) ; au panneau, l'anneau du revenu par offre et la carte Bientôt à
// court / En retard. « Tout voir » ouvre les clients, les abonnements (leurs statuts, les recharges, les liens de paiement),
// le coût par poste. Clones : les remboursements du mois seulement (le revenu, le coût, la marge des clones : blocs C).

const deux = (n: number) => Math.round(n * 100) / 100;
const STATUTS = [["actif", ""], ["essai", ""], ["retard", "souci"], ["parti", "silence"]] as const;
/** Les meilleurs clients montrés dans la carte ; les autres dans « Tout voir ». */
const EN_CARTE = 6;

/** Un abonné près de son enveloppe vide : la jauge de ce qu'il a consommé, la recharge (ou ce qui l'empêche). */
function Court({ l, devise, recharger }: { l: LigneArgent; devise: string; recharger: boolean }) {
  const part = l.enveloppe > 0 ? Math.min(100, Math.round((l.consommees / l.enveloppe) * 100)) : 0;
  return (
    <div className="ag-court">
      <div className="txt">
        <b>{l.nom}</b>
        <div className="ag-jauge limite"><i style={{ width: `${part}%` }} /></div>
        <span className="s">{TA.conversationsSur(l.consommees, l.enveloppe)}</span>
      </div>
      {recharger && l.forfait?.recharge && !l.rechargeEnCours && !l.stripeRelie ? (
        <BoutonRecharge client={l.client} nom={l.nom} conversations={l.forfait.recharge.conversations} prix={l.forfait.recharge.prix}
          prixTexte={TA.montantEn(l.forfait.recharge.prix, devise)} />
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
          <span>{TA.montantEn(deux(p.cout), m.deviseCouts)}</span>
        </div>
      ))}
    </div>
  );
}

async function MoisEntreprises({ a, qui, vues, bascule }: { a: Acces; qui: Qui; vues: VueArgent[]; bascule: { qui: Qui; href: string }[] }) {
  // 31 jours de relevé : le 1er du mois y est encore le 31.
  const [lu, liste, r, rs] = await Promise.all([
    ouRefus(atelier.payants()),
    ouRefus(atelier.clients()),
    ouRefus(atelier.releves(31)),
    ouRefus(lireRaisonnent(a, atelier)),
  ]);
  if (lu instanceof RefusChamps) {
    return (
      <EcranArgent key={qui} qui={qui} vue="mois" bascule={bascule} vues={vues}>
        <Bandeau>{lu.message}</Bandeau>
      </EcranArgent>
    );
  }
  const v = bornerPayants(a, lu);
  const noms = new Map(liste instanceof RefusChamps ? [] : liste.clients.map((c) => [c.id, c.entreprise]));
  const m = moisArgent(v, r instanceof RefusChamps ? null : r, a, noms, jourZurich(new Date()));
  const regle = peut(a, "tarifs.regler");
  // Les postes sans tarif ne sont pas comptés : le coût serait sous-estimé sans le dire.
  // Les modèles rangés en postes d'après la configuration des agents (illisible : chacun compte pour le rapide).
  const raisonnent = rs instanceof RefusChamps ? new Set<string>() : rs;
  const sansTarif = r instanceof RefusChamps ? [] : postesDistincts(agregerReleves(r, a).sansTarif, raisonnent).map((p) => TE.postes[p]);
  const postes = coutsParPoste(m.postes, raisonnent);
  const clients = meilleursClients(m.lignes);
  const offres = revenuParOffre(v);
  const arcs = arcsAnneau(offres);
  const revenu = TA.nombre(Math.round(m.revenu));
  const courts = m.courts.length
    ? m.courts.map((l) => <Court key={l.client} l={l} devise={m.devise} recharger={regle} />)
    : <p className="ag-vide">{TA.aucunACourt}</p>;
  const retards = m.retards.length
    ? m.retards.map((l) => <Retard key={l.client} l={l} lien={regle} />)
    : <p className="ag-vide">{TA.aucunEnRetard}</p>;
  const pages: Record<string, PageToutVoir> = {
    clients: { titre: TAG.meilleursClients, nombre: clients.length, contenu: <TousLesClients clients={clients} devise={m.devise} /> },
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
            <div className="centre"><b>{revenu}</b><span>{m.devise}</span></div>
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
    <EcranArgent key={qui} qui={qui} vue="mois" bascule={bascule} vues={vues} panneau={panneau} pages={pages}>
      {!v.releve_lisible && <Bandeau etat="warn">{TA.releveIllisiblePayants}</Bandeau>}
      {v.releve_lisible && m.marge === null && v.devise_couts && <Bandeau etat="warn">{TA.devisesDifferentes(v.devise, v.devise_couts)}</Bandeau>}
      {sansTarif.length > 0 && <Bandeau etat="warn">{TA.sansTarif(sansTarif.join(", "))}</Bandeau>}
      {r instanceof RefusChamps && <Bandeau etat="warn">{r.message}</Bandeau>}
      <section className="ag-hero" aria-label={m.nom}>
        <div className="ag-ht"><h2>{m.nom}</h2></div>
        <div className="ag-val"><b>{revenu}<small>{m.devise}</small></b></div>
        <div className="ag-hb">
          <span><i>{TA.cout}</i><b>{`${TA.nombre(Math.round(m.cout))} ${m.deviseCouts}`}</b></span>
          <span>
            <i>{TA.marge}</i>
            <b className={m.multiple !== null && m.multiple < m.vise ? "souci" : undefined}>
              {m.multiple === null ? TA.inconnu : TA.multipleDe(m.multiple)}
              <small>{TA.visee(m.vise)}</small>
            </b>
          </span>
          <span><i>{TA.conversations}</i><b>{TA.nombre(m.consommees)}</b></span>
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
                <span className="ag-n">{`${TA.nombre(Math.round(c.revenu))} ${m.devise}`}</span>
                <span className="ag-n">{`${TA.nombre(c.part)} %`}</span>
              </div>
            ))}
          </div>
        ) : <p className="ag-vide">{TA.videPayants}</p>}
      </section>
    </EcranArgent>
  );
}

async function MoisClones({ a, qui, vues, bascule }: { a: Acces; qui: Qui; vues: VueArgent[]; bascule: { qui: Qui; href: string }[] }) {
  return (
    <EcranArgent key={qui} qui={qui} vue="mois" bascule={bascule} vues={vues}>
      <RemboursementsDuMois a={a} jour={jourZurich(new Date())} />
    </EcranArgent>
  );
}

export async function VueMois(p: { a: Acces; qui: Qui; vues: VueArgent[]; bascule: { qui: Qui; href: string }[] }) {
  return p.qui === "clones" ? <MoisClones {...p} /> : <MoisEntreprises {...p} />;
}
