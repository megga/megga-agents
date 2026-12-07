import { notFound } from "next/navigation";
import { Bandeau } from "@/components/admin/erreurs";
import { Icone, IconeEntreprises } from "@/components/admin/icones";
import { peut } from "@/lib/admin/acces";
import { moisArgent } from "@/lib/admin/argent";
import { deviseDeLecture } from "@/lib/admin/argent-devises";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { atelierEntreprises } from "@/lib/admin/atelier-entreprises";
import { dateCourte, postesBruts, postesDe, prochaineFacture } from "@/lib/admin/entreprises";
import { gardePage } from "@/lib/admin/garde";
import { bornerPayants } from "@/lib/admin/payants";
import { TA } from "@/lib/admin/textes";
import { TE } from "@/lib/admin/textes-entreprises";
import { jourZurich } from "@/lib/admin/usage";
import { vueAdmin, vueAtelier } from "@/lib/parrainage";
import { LienPaiement } from "../../../argent/paiement";
import { BoutonRecharge } from "../../../argent/recharge";
import { ChangerCode } from "./code";

// L'onglet Argent d'une entreprise (toile, Entreprises.dc.html ; couts.voir, jamais pour le rôle Lecture) : le mois civil en
// cours, comme le dossier du mois d'Argent le compte (revenu de l'atelier, coût du relevé depuis le 1er, marge visée), ses
// conversations sur l'enveloppe, le paiement, le coût par poste ; puis l'abonnement, le parrainage et les recharges du mois.
// L'atelier ne garde des recharges que leur somme du mois : une ligne la dit. Les gestes demandent tarifs.regler.

const N = (n: number) => n.toLocaleString("fr-CH");
const deux = (n: number) => Math.round(n * 100) / 100;
/** Les recharges du mois, chacune dans sa devise : jamais deux devises additionnées. */
const montantsRecharges = (r: { prix: number; prix_par_devise?: Record<string, number> }, devise: string) =>
  Object.entries(r.prix_par_devise ?? { [devise]: r.prix }).map(([d, x]) => TA.montantEn(x, d)).join(" + ") || TA.montantEn(0, devise);

function Kpi({ lib, val, unite, sous }: { lib: string; val: string; unite?: string; sous?: string }) {
  return (
    <div className="ken-kpi">
      <span>{lib}</span>
      <b>
        {val}
        {unite && <small>{unite}</small>}
      </b>
      {sous && <span>{sous}</span>}
    </div>
  );
}

function Titre({ icone, children }: { icone: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="ken-ph">
      <h3 className="ken-et">
        {icone}
        {children}
      </h3>
    </div>
  );
}

function Valeurs({ lignes }: { lignes: [string, string][] }) {
  return (
    <dl className="ken-kv">
      {lignes.map(([cle, valeur]) => (
        <div key={cle} className="contents">
          <dt>{cle}</dt>
          <dd>{valeur}</dd>
        </div>
      ))}
    </dl>
  );
}

export default async function PageArgent({ params }: PageProps<"/admin/entreprises/[id]/argent">) {
  const { id } = await params;
  const a = await gardePage("couts.voir", id);
  // 31 jours de relevé : le 1er du mois y est encore le 31 (comme Argent).
  const [c, lu, r, parr, tous, liste] = await Promise.all([
    ouRefus(atelier.client(id)),
    ouRefus(atelier.payants()),
    ouRefus(atelier.releves(31)),
    ouRefus(atelierEntreprises.parrainage(id)),
    ouRefus(atelier.parrainages()),
    ouRefus(atelier.clients()),
  ]);
  if ((c instanceof RefusChamps && c.statut === 404) || (parr instanceof RefusChamps && parr.statut === 404)) notFound();
  if (lu instanceof RefusChamps) return <Bandeau>{lu.message}</Bandeau>;
  const v = bornerPayants(a, lu);
  const ligne = v.clients.find((l) => l.client === id) ?? null;
  const aujourdhui = jourZurich(new Date());
  const noms = new Map(liste instanceof RefusChamps ? [] : liste.clients.map((c) => [c.id, c.entreprise]));
  // Le mois de cette seule entreprise : le relevé ne compte qu'elle, ses postes compris.
  // Lu dans la devise de l'entreprise : sa marge se lit sans taux quand ses coûts sont dans la même devise.
  const m = moisArgent({ ...v, clients: ligne ? [ligne] : [] }, r instanceof RefusChamps ? null : r, a, noms, aujourdhui, deviseDeLecture(ligne?.devise ?? v.devise));
  const l = m.lignes[0] ?? null;
  const regler = peut(a, "tarifs.regler");
  // Les postes rangés comme la toile (Raisonnement, Rapide, Voix, Écoute), jamais un modèle nommé.
  const releve = r instanceof RefusChamps ? null : (r.clients.find((x) => x.id === id) ?? null);
  const postes = postesDe(postesBruts(releve, m.debut), c instanceof RefusChamps ? null : c.config);
  const maxPoste = Math.max(0, ...postes.map((x) => x.cout));
  const p = parr instanceof RefusChamps ? null : vueAtelier(parr);
  const filleul = tous instanceof RefusChamps ? null : (vueAdmin(tous).lignes.find((x) => x.filleul === id) ?? null);
  const parrain = filleul?.parrain ? (noms.get(filleul.parrain) || filleul.parrain) : null;
  const part = l && l.enveloppe > 0 ? Math.min(100, Math.round((l.consommees / l.enveloppe) * 100)) : 0;
  const facture = ligne ? prochaineFacture(ligne.abonnement.rythme, ligne.abonnement.debut, ligne.mois.debut, aujourdhui) : null;
  const recharge = ligne && l?.recharge && !l.stripeRelie && !l.rechargeEnCours ? l.recharge : null;
  return (
    <div className="ken-gr">
      {!v.releve_lisible && <Bandeau etat="warn">{TA.releveIllisiblePayants}</Bandeau>}
      {l ? (
        <>
          <div className="ken-kpis ken-large" data-trois="">
            <Kpi lib={TE.revenu} val={TA.montant(l.revenu)} unite={l.devise} sous={m.court} />
            <Kpi lib={TE.cout} val={TA.montant(deux(l.coutBrut))} unite={m.deviseCouts} sous={m.court} />
            <Kpi lib={TE.marge} val={l.multiple === null ? TA.inconnu : TA.multipleDe(l.multiple)} sous={TA.visee(m.vise)} />
          </div>
          <section className="ken-panneau">
            <Titre icone={<IconeEntreprises nom="message" />}>{TE.conversationsDuMois}</Titre>
            <div className="ken-gros">
              <b>{N(l.consommees)}</b>
              <span>{TE.surN(N(l.enveloppe))}</span>
            </div>
            <div
              className="ken-jauge"
              data-limite={l.proche ? "" : undefined}
              role="meter"
              aria-label={TE.conversationsDuMois}
              aria-valuemin={0}
              aria-valuemax={l.enveloppe}
              aria-valuenow={l.consommees}
              style={{ "--p": `${part}%` } as React.CSSProperties}
            >
              <i />
            </div>
          </section>
          <section className="ken-panneau">
            <Titre icone={<Icone nom="forfait" />}>{TE.paiement}</Titre>
            <Valeurs
              lignes={[
                [TE.carte, l.stripeRelie ? TE.parStripe : TA.sansStripe],
                [TE.periode, TA.rythmes[l.rythme]],
                ...(facture ? [[TE.prochaineFacture, dateCourte(facture) ?? TA.inconnu] as [string, string]] : []),
              ]}
            />
            {regler && l.statut !== "parti" && (
              <div className="ken-bas">
                <LienPaiement client={id} portail={l.stripeRelie} />
              </div>
            )}
          </section>
          <section className="ken-panneau ken-large">
            <Titre icone={<IconeEntreprises nom="camembert" />}>{TE.coutParPoste}</Titre>
            {r instanceof RefusChamps ? (
              <Bandeau etat="warn">{r.message}</Bandeau>
            ) : postes.length ? (
              postes.map((x) => (
                <div key={x.poste} className="ken-poste">
                  <span>{TE.postes[x.poste]}</span>
                  <div className="ken-jauge">
                    <i style={{ "--p": `${maxPoste > 0 ? Math.round((x.cout / maxPoste) * 100) : 0}%` } as React.CSSProperties} />
                  </div>
                  <span>{TA.montantEn(deux(x.cout), m.deviseCouts)}</span>
                </div>
              ))
            ) : (
              <p className="ken-vide">{TA.aucunPoste}</p>
            )}
          </section>
          <section className="ken-panneau">
            <Titre icone={<Icone nom="forfait" />}>{TE.abonnement}</Titre>
            <Valeurs
              lignes={[
                [TE.statut, TA.statutsAbonnement[l.statut]],
                [TE.debut, dateCourte(ligne?.abonnement.debut) ?? TA.inconnu],
                [TE.rechargeSous, ligne?.abonnement.seuil_recharge ? TE.conversationsN(ligne.abonnement.seuil_recharge) : TE.jamais],
              ]}
            />
          </section>
        </>
      ) : (
        <section className="ken-panneau ken-large">
          <Titre icone={<Icone nom="forfait" />}>{TE.abonnement}</Titre>
          <p className="ken-vide">{TE.aucunAbonnement}</p>
        </section>
      )}
      <section className="ken-panneau">
        <Titre icone={<IconeEntreprises nom="poignee" />}>{TE.parrainage}</Titre>
        {p ? (
          <>
            <Valeurs
              lignes={[
                [TE.codeParrainage, p.code ? (p.suspendu ? TE.suspendu(p.code) : p.code) : TE.aucun],
                [TE.parrain, parrain ?? TE.aucun],
                [TE.entreprisesInscrites, p.inscrits == null ? TA.inconnu : N(p.inscrits)],
                [TE.parrainagesRecompenses, p.recompenses == null ? TA.inconnu : N(p.recompenses)],
              ]}
            />
            {regler && p.code && !p.suspendu && (
              <div className="ken-bas">
                <ChangerCode id={id} />
              </div>
            )}
          </>
        ) : (
          parr instanceof RefusChamps && <Bandeau>{parr.message}</Bandeau>
        )}
      </section>
      {ligne && l && (
        <section className="ken-panneau ken-large">
          <Titre icone={<Icone nom="argent" />}>{TE.recharges}</Titre>
          {ligne.recharges.nombre > 0 ? (
            <div className="ken-l">
              <span className="ken-l-txt">
                <b>{TE.conversationsPour(ligne.recharges.conversations, montantsRecharges(ligne.recharges, l.devise))}</b>
                <span>{TE.rechargesDuMois(ligne.recharges.nombre, m.court)}</span>
              </span>
            </div>
          ) : (
            <p className="ken-vide">{TE.aucuneRecharge}</p>
          )}
          {regler && recharge && (
            <div className="ken-bas">
              <BoutonRecharge client={id} nom={l.nom} conversations={recharge.conversations} prix={recharge.prix} prixTexte={TA.montantEn(recharge.prix, l.devise)} />
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export const instant = false;
