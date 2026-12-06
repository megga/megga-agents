import Link from "next/link";
import { BarresJours } from "@/components/admin/bento";
import { Bandeau } from "@/components/admin/erreurs";
import { initiale } from "@/components/console/avatar";
import { peut, type Acces } from "@/lib/admin/acces";
import { moisArgent, type LigneArgent } from "@/lib/admin/argent";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { bornerPayants } from "@/lib/admin/payants";
import { agregerReleves } from "@/lib/admin/releves";
import { TA } from "@/lib/admin/textes";
import { jourZurich } from "@/lib/admin/usage";
import { DossierArgent, SansAtelier } from "../cadre";
import { RemboursementsDuMois } from "../clones";
import { LienPaiement } from "../paiement";
import { BoutonRecharge } from "../recharge";

// Le dossier du mois en cours (toile Console MEGGA, C-Argent) : le revenu, le coût, la marge et les conversations ; le coût
// jour par jour et par poste ; les abonnements ; les abonnés bientôt à court (recharger, avec tarifs.regler, seulement hors
// Stripe : un abonné relié à Stripe se recharge par sa carte) et ceux en retard (le lien de paiement, ou le portail s'il est
// relié à Stripe, à copier pour le lui envoyer, avec tarifs.regler) ; puis chaque abonné. La toile montre le revenu cumulé face au mois d'avant : sans historique ni revenu par jour à
// l'atelier, c'est le coût par jour du relevé.

const CASE = "flex min-w-0 flex-col gap-1 rounded-[18px] bg-bg px-[18px] py-4 @max-[700px]:px-4 @max-[700px]:py-3.5";
const BLOC = "flex min-w-0 flex-col gap-2.5 rounded-[18px] bg-bg px-5 py-[18px] @max-[700px]:p-4";
const ETIQUETTE = "text-[13px] leading-[18px] font-[500] text-muted-ink";
const CHIFFRE = "text-[26px] leading-[32px] font-[500] tracking-[-0.6px] whitespace-nowrap text-ink tabular-nums @max-[700px]:text-[23px] @max-[700px]:leading-[30px]";
const SOUS = "text-[12.5px] leading-4 text-muted-ink";
/** Un montant à deux décimales, comme sur la toile (le relevé compte au dix-millième). */
const deux = (n: number) => Math.round(n * 100) / 100;
const STATUTS = [["actif", ""], ["essai", ""], ["retard", "text-warn"], ["parti", "text-faint"]] as const;

function Case({ etiquette, valeur, unite, sous }: { etiquette: string; valeur: string; unite?: string; sous?: string }) {
  return (
    <div className={CASE}>
      <span className={ETIQUETTE}>{etiquette}</span>
      <span className={CHIFFRE}>
        {valeur}
        {unite && <span className="ml-[5px] text-[15px] tracking-normal text-muted-ink">{unite}</span>}
      </span>
      {sous && <span className={SOUS}>{sous}</span>}
    </div>
  );
}

/** Un abonné dans un bloc court : son initiale, son nom, ce qu'on en dit, un geste à droite. */
function Court({ l, children, geste }: { l: LigneArgent; children: React.ReactNode; geste?: React.ReactNode }) {
  return (
    <div className="grid min-h-[52px] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
      <span aria-hidden className="grid size-9 place-items-center rounded-full bg-ink text-[14px] font-[600] text-bg">{initiale(l.nom)}</span>
      <span className="flex min-w-0 flex-col gap-1.5">
        <Link href={`/admin/entreprises/${encodeURIComponent(l.client)}`} className="truncate text-[14px] leading-5 font-[500] text-ink hover:underline">{l.nom}</Link>
        {children}
      </span>
      {geste ?? <span />}
    </div>
  );
}

export async function DossierMois({ a, niveau }: { a: Acces; niveau: "h1" | "h2" }) {
  // 31 jours de relevé : le 1er du mois y est encore le 31.
  const [lu, liste, r] = await Promise.all([ouRefus(atelier.payants()), ouRefus(atelier.clients()), ouRefus(atelier.releves(31))]);
  if (lu instanceof RefusChamps) return <SansAtelier message={lu.message} />;
  const v = bornerPayants(a, lu);
  const noms = new Map(liste instanceof RefusChamps ? [] : liste.clients.map((c) => [c.id, c.entreprise]));
  const m = moisArgent(v, r instanceof RefusChamps ? null : r, a, noms, jourZurich(new Date()));
  const recharge = peut(a, "tarifs.regler");
  const maxPoste = Math.max(0, ...m.postes.map((p) => p.cout));
  // Les postes sans tarif ne sont pas comptés : le coût serait sous-estimé sans le dire (comme la page Coûts d'avant, lot D2).
  const sansTarif = r instanceof RefusChamps ? [] : agregerReleves(r, a).sansTarif;
  return (
    <DossierArgent icone="calendrier" nom={m.nom} sous={TA.enCoursJours(m.jour, m.jours)} niveau={niveau}>
      {!v.releve_lisible && <Bandeau etat="warn">{TA.releveIllisiblePayants}</Bandeau>}
      {v.releve_lisible && m.marge === null && v.devise_couts && <Bandeau etat="warn">{TA.devisesDifferentes(v.devise, v.devise_couts)}</Bandeau>}
      {sansTarif.length > 0 && <Bandeau etat="warn">{TA.sansTarif(sansTarif.map(TA.nomPoste).join(", "))}</Bandeau>}
      <div className="grid grid-cols-4 gap-2.5 @max-[1300px]:grid-cols-2">
        <Case etiquette={TA.revenu} valeur={TA.montant(m.revenu)} unite={m.devise} />
        <Case etiquette={TA.cout} valeur={TA.montant(m.cout)} unite={m.deviseCouts}
          sous={m.parConversation === null ? undefined : TA.parConversationEn(TA.montant(m.parConversation), m.deviseCouts)} />
        <Case etiquette={TA.marge} valeur={m.multiple === null ? TA.inconnu : TA.multipleDe(m.multiple)} sous={TA.visee(m.vise)} />
        <Case etiquette={TA.conversations} valeur={TA.nombre(m.consommees)} sous={TA.surVendues(m.vendues)} />
      </div>
      {r instanceof RefusChamps ? (
        <Bandeau etat="warn">{r.message}</Bandeau>
      ) : (
        <section aria-label={TA.coutParJourCourt} className={BLOC}>
          <div className="flex items-center justify-between gap-3">
            <span className={ETIQUETTE}>{TA.coutParJourCourt}</span>
            <span className="text-[13px] text-faint">{m.deviseCouts}</span>
          </div>
          <div className="flex h-[150px] flex-col @max-[700px]:h-auto">
            <BarresJours serie={m.coutParJour} format={(n) => TA.montantEn(n, m.deviseCouts)} nom={TA.coutParJourCourt} />
          </div>
        </section>
      )}
      <div className="grid grid-cols-2 gap-3.5 @max-[1100px]:grid-cols-1">
        <section aria-label={TA.coutParPoste} className={BLOC}>
          <span className={ETIQUETTE}>{TA.coutParPoste}</span>
          {m.postes.length ? (
            <div className="grid grid-cols-[minmax(0,max-content)_minmax(64px,1fr)_max-content] items-center gap-x-3 gap-y-1 text-[14px] @max-[700px]:gap-x-2.5 @max-[700px]:text-[13px]">
              {m.postes.map((p) => (
                <div key={p.poste} className="contents">
                  <span className="flex min-h-7 max-w-[240px] items-center truncate" title={TA.nomPoste(p.poste)}>{TA.nomPoste(p.poste)}</span>
                  <span className="relative h-2 overflow-hidden rounded-full bg-jauge-fond">
                    <i className="absolute inset-y-0 left-0 rounded-full bg-bleu" style={{ width: `${maxPoste > 0 ? Math.round((p.cout / maxPoste) * 100) : 0}%` }} />
                  </span>
                  <span className="text-right text-muted-ink tabular-nums">{TA.montantEn(deux(p.cout), m.deviseCouts)}</span>
                </div>
              ))}
            </div>
          ) : (
            <span className={SOUS}>{TA.aucunPoste}</span>
          )}
        </section>
        <section aria-label={TA.abonnements} className={BLOC}>
          <span className={ETIQUETTE}>{TA.abonnements}</span>
          {STATUTS.map(([s, classe]) => (
            <div key={s} className="flex min-h-8 items-center justify-between gap-3 text-[14px]">
              <span className={classe}>{TA.statutsAbonnement[s]}</span>
              <b className="font-[500] tabular-nums">{TA.nombre(m.statuts[s])}</b>
            </div>
          ))}
        </section>
      </div>
      <div className="grid grid-cols-2 gap-3.5 @max-[1100px]:grid-cols-1">
        <section aria-label={TA.bientotACourt} className={BLOC}>
          <span className={ETIQUETTE}>{TA.bientotACourt}</span>
          {m.courts.length ? m.courts.map((l) => (
            <Court
              key={l.client}
              l={l}
              geste={recharge && l.forfait?.recharge && !l.rechargeEnCours && !l.stripeRelie ? (
                <BoutonRecharge client={l.client} nom={l.nom} conversations={l.forfait.recharge.conversations} prix={l.forfait.recharge.prix}
                  prixTexte={TA.montantEn(l.forfait.recharge.prix, m.devise)} />
              ) : l.rechargeEnCours ? <span className="text-[12.5px] text-muted-ink">{TA.rechargeEnCours}</span> : undefined}
            >
              <span className="relative h-1.5 overflow-hidden rounded-full bg-jauge-fond">
                <i className="absolute inset-y-0 left-0 rounded-full bg-avis" style={{ width: `${l.enveloppe > 0 ? Math.min(100, Math.round((l.consommees / l.enveloppe) * 100)) : 0}%` }} />
              </span>
              <span className="text-[12.5px] leading-4 text-faint tabular-nums">{TA.conversationsSur(l.consommees, l.enveloppe)}</span>
            </Court>
          )) : <span className={SOUS}>{TA.aucunACourt}</span>}
        </section>
        <section aria-label={TA.enRetard} className={BLOC}>
          <span className={ETIQUETTE}>{TA.enRetard}</span>
          {m.retards.length ? m.retards.map((l) => (
            <Court key={l.client} l={l} geste={recharge ? <LienPaiement client={l.client} portail={l.stripeRelie} /> : undefined}>
              {l.sansStripe && <span className="text-[12.5px] leading-4 text-warn">{TA.sansStripe}</span>}
            </Court>
          )) : <span className={SOUS}>{TA.aucunEnRetard}</span>}
        </section>
      </div>
      <RemboursementsDuMois a={a} jour={jourZurich(new Date())} />
      <section aria-label={TA.clientsPayants} className={BLOC}>
        <div className="grid grid-cols-[minmax(0,1.6fr)_repeat(4,minmax(0,1fr))] gap-3 text-[12px] text-faint @max-[700px]:grid-cols-[minmax(0,1fr)_auto_auto]">
          <span>{TA.clientsPayants}</span>
          <span className="text-right @max-[700px]:hidden">{TA.conversations}</span>
          <span className="text-right">{TA.revenu}</span>
          <span className="text-right @max-[700px]:hidden">{TA.coutEn(m.deviseCouts)}</span>
          <span className="text-right">{TA.multiple}</span>
        </div>
        {m.lignes.length ? m.lignes.map((l) => (
          <div key={l.client} className="grid min-h-11 grid-cols-[minmax(0,1.6fr)_repeat(4,minmax(0,1fr))] items-center gap-3 text-[14px] @max-[700px]:grid-cols-[minmax(0,1fr)_auto_auto]">
            <span className="flex min-w-0 flex-col">
              <Link href={`/admin/entreprises/${encodeURIComponent(l.client)}`} className="truncate font-[500] text-ink hover:underline">{l.nom}</Link>
              <span className={"truncate text-[12.5px] " + (l.forfait ? "text-muted-ink" : "text-warn")}>
                {l.forfait ? `${l.forfait.nom}, ${TA.rythmes[l.rythme].toLowerCase()}, ${TA.statutsAbonnement[l.statut].toLowerCase()}` : TA.forfaitRetire}
              </span>
            </span>
            <span className="text-right text-muted-ink tabular-nums @max-[700px]:hidden">{TA.conversationsSur(l.consommees, l.enveloppe)}</span>
            <span className="text-right text-muted-ink tabular-nums">{TA.montant(l.revenu)}</span>
            <span className="text-right text-muted-ink tabular-nums @max-[700px]:hidden">{TA.montant(l.cout)}</span>
            <span className={"text-right tabular-nums " + (l.multiple !== null && l.multiple < m.vise ? "text-warn" : "text-muted-ink")}>
              {l.multiple === null ? TA.inconnu : TA.multipleDe(l.multiple)}
            </span>
          </div>
        )) : <span className={SOUS}>{TA.videPayants}</span>}
      </section>
    </DossierArgent>
  );
}
