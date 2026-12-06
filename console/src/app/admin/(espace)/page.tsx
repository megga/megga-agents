import Link from "next/link";
import { redirect } from "next/navigation";
import { BarresJours, CarteBento, Chiffre, Courbe, LigneJauge, Sous } from "@/components/admin/bento";
import { Bandeau } from "@/components/admin/erreurs";
import { ChoixPeriode } from "@/components/admin/periode";
import { ChoixPopulation } from "@/components/admin/population";
import { peut, type Acces } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps, type Jours } from "@/lib/admin/atelier";
import { totauxConsole } from "@/lib/admin/comptes";
import { gardePage } from "@/lib/admin/garde";
import { nomPays } from "@/lib/admin/pays";
import { agregerReleves, completer } from "@/lib/admin/releves";
import { joursDe } from "@/lib/admin/suivi";
import { TA } from "@/lib/admin/textes";
import { bento } from "@/lib/admin/vue";
import { pret } from "@/lib/base";
import { MarquePagePleine } from "@/components/admin/rail-dossiers";

// La Vue d'ensemble en bento (modèle Dossiers, toile Console MEGGA, lot D2) : l'activité et la santé de la période, jamais
// l'argent (Argent, page Coûts). Le moteur (clients.voir) : tout vient du relevé chiffré (une lecture pour tous les clients,
// aucun conteneur réveillé, jamais une conversation), borné au périmètre du membre ; la santé mène aux Clients, où les soucis
// passent en tête. La console (comptes.voir, jamais un externe) : une carte de plus, à la même période.

const PERIODE: Record<Jours, string> = { 1: TA.periode24h, 7: TA.periode7j, 30: TA.periode30j };
const COULEUR_ETAT = { panne: "text-rouge", silencieux: "text-faint", ecart: "text-bleu-texte", soucis: "text-warn" } as const;

/** Les cartes du moteur ; carteConsole : la carte de la console prendra place au bas, à côté des outils et des pays. */
async function CartesMoteur({ jours, a, carteConsole: avecConsole }: { jours: Jours; a: Acces; carteConsole: React.ReactNode }) {
  // Le relevé et la liste des clients partent ensemble ; chacun garde son refus, lu ci-dessous comme avant.
  const [r, liste] = await Promise.all([ouRefus(atelier.releves(jours)), ouRefus(atelier.clients())]);
  if (r instanceof RefusChamps) {
    return (
      <>
        <Bandeau>{r.message}</Bandeau>
        {avecConsole && <div className="grid grid-cols-12 gap-3.5 @max-[1000px]:grid-cols-2 @max-[700px]:grid-cols-1">{avecConsole}</div>}
      </>
    );
  }
  // Les clients en service que le relevé ne porte pas (installations hors Cloudflare, absents de l'annuaire) : la liste de
  // l'atelier, qui ne réveille aucun conteneur non plus. Si elle ne répond pas, la vue reste, avec un bandeau.
  const illisible = liste instanceof RefusChamps;
  const v = illisible ? agregerReleves(r, a) : completer(agregerReleves(r, a), r, liste.clients, a);
  const b = bento(v, r, illisible ? null : liste.clients, a);
  const maxOutil = Math.max(0, ...b.outils.map((o) => o.appels));
  const maxPays = Math.max(0, ...(b.pays?.pays ?? []).map((p) => p.clients));
  const bas = avecConsole ? "col-span-4" : "col-span-6";
  return (
    <>
      {illisible && <Bandeau etat="warn">{TA.clientsIllisibles}</Bandeau>}
      <div className="kd-entre grid min-h-0 flex-1 grid-cols-12 grid-rows-[minmax(0,1.15fr)_minmax(0,1fr)_auto] gap-3.5 *:@max-[1000px]:col-span-1 *:@max-[1000px]:min-h-[190px] @max-[1000px]:flex-none @max-[1000px]:grid-flow-dense @max-[1000px]:grid-cols-2 @max-[1000px]:grid-rows-none @max-[700px]:grid-cols-1 @max-[700px]:gap-2.5 *:@max-[700px]:min-h-0">
        <CarteBento etiquette={TA.sante} className="col-span-4">
          <span className="flex flex-wrap items-baseline gap-x-2.5">
            <Chiffre valeur={TA.nombre(b.sante.enForme)} grand />
            <span className="text-[14px] text-muted-ink">{TA.surEnForme(b.sante.enService)}</span>
          </span>
          {b.sante.etats.length > 0 && (
            <div className="mt-auto flex flex-wrap gap-1.5 pt-2">
              {b.sante.etats.map((e) => (
                <Link key={e.sante} href="/admin/entreprises" className="inline-flex h-[30px] items-center gap-1.5 rounded-full bg-bg px-3 text-[13px] text-muted-ink transition-colors hover:bg-champ">
                  <b className={"font-[600] tabular-nums " + COULEUR_ETAT[e.sante]}>{TA.nombre(e.nombre)}</b>
                  {TA.etatsVue[e.sante](e.nombre)}
                </Link>
              ))}
            </div>
          )}
        </CarteBento>
        <CarteBento etiquette={TA.conversations} precision={PERIODE[jours]} className="col-span-5 @max-[1000px]:col-span-2! @max-[700px]:col-span-1!">
          <Chiffre valeur={TA.nombre(b.conversations.total)} />
          <BarresJours serie={b.conversations.serie} format={TA.nombre} nom={TA.conversationsParJour} />
        </CarteBento>
        <CarteBento etiquette={TA.personnes} precision={TA.parJour} className="col-span-3">
          <Chiffre valeur={TA.nombre(b.personnes.parJour)} />
          <Courbe serie={b.personnes.serie} />
        </CarteBento>

        <CarteBento etiquette={TA.echecs} className="col-span-3">
          <Chiffre valeur={TA.nombre(b.echecs.total)} />
          {b.echecs.taux !== null && <Sous>{TA.tauxDesTours(b.echecs.taux)}</Sous>}
          <Sous className="mt-auto">{TA.passesAuSecours(b.echecs.secours)}</Sous>
        </CarteBento>
        <CarteBento etiquette={TA.reponseMoyenne} precision={b.reponse.lente === null ? undefined : TA.casLents(b.reponse.lente)} className="col-span-3">
          <Chiffre valeur={b.reponse.moyenne === null ? TA.inconnu : TA.nombre(b.reponse.moyenne)} unite={b.reponse.moyenne === null ? undefined : "s"} />
          <BarresJours serie={b.reponse.serie} format={TA.secondes} nom={TA.reponseMoyenne} />
        </CarteBento>
        <CarteBento etiquette={TA.vocaux} className="col-span-3">
          <div className="mt-auto grid grid-cols-2 gap-2.5">
            {[[TA.entendus, b.vocaux.entendus], [TA.dits, b.vocaux.dits]].map(([nom, n]) => (
              <div key={nom} className="flex flex-col gap-0.5">
                <b className="text-[24px] leading-[30px] font-[500] tracking-[-0.6px] tabular-nums">{TA.nombre(n as number)}</b>
                <span className="text-[12.5px] text-muted-ink">{nom}</span>
              </div>
            ))}
          </div>
          <Sous>{TA.caracteresDits(b.vocaux.caracteres)}</Sous>
        </CarteBento>
        <CarteBento etiquette={TA.enServiceCourt} className="col-span-3">
          <Chiffre valeur={TA.nombre(b.service.enService)} />
          {b.service.clients !== null && <Sous>{TA.surClients(b.service.clients)}</Sous>}
        </CarteBento>

        <CarteBento etiquette={TA.outilsAppeles} precision={TA.appels} className={bas + " @max-[1000px]:col-span-2! @max-[700px]:col-span-1!"}>
          {b.outils.length ? (
            <div className={"grid gap-x-7 gap-y-1 " + (avecConsole ? "" : "grid-cols-2 @max-[700px]:grid-cols-1")}>
              {b.outils.map((o) => (
                <LigneJauge key={o.nom} nom={o.nom} valeur={o.appels} max={maxOutil}
                  precision={o.echecs > 0 ? <span className="text-[12px] text-rouge">{TA.echecsN(o.echecs)}</span> : undefined} />
              ))}
            </div>
          ) : (
            <Sous>{TA.videOutils}</Sous>
          )}
        </CarteBento>
        {b.pays && (
          <CarteBento etiquette={TA.pays} precision={TA.clients} className={bas + " @max-[1000px]:col-span-2! @max-[700px]:col-span-1!"}>
            {b.pays.pays.length ? (
              <div className="flex max-h-[220px] flex-col gap-1 overflow-y-auto [scrollbar-width:thin]">
                {b.pays.pays.map((p) => <LigneJauge key={p.code} nom={nomPays(p.code)} valeur={p.clients} max={maxPays} />)}
              </div>
            ) : (
              <Sous>{TA.videMonde}</Sous>
            )}
            {b.pays.pays.length > 0 && b.pays.sansPays > 0 && <Sous className="mt-auto">{TA.sansPays(b.pays.sansPays)}</Sous>}
          </CarteBento>
        )}
        {avecConsole}
      </div>
    </>
  );
}

/** La console (comptes.voir) : comptes et agents en tout, messages et inscriptions de la période, les messages jour par jour. */
async function CarteConsole({ jours, seule }: { jours: Jours; seule: boolean }) {
  const t = await totauxConsole(await pret(), jours);
  const inscriptions = t.parJour.reduce((n, j) => n + j.inscriptions, 0);
  return (
    <CarteBento etiquette={TA.console} precision={PERIODE[jours]} className={(seule ? "col-span-12" : "col-span-4") + " @max-[1000px]:col-span-2! @max-[700px]:col-span-1!"}>
      <div className="grid grid-cols-3 gap-2.5">
        {[[TA.comptes, t.comptes], [TA.agents, t.agents], [TA.messages, t.messages]].map(([nom, n]) => (
          <div key={nom} className="flex min-w-0 flex-col gap-0.5">
            <b className="text-[24px] leading-[30px] font-[500] tracking-[-0.6px] tabular-nums">{TA.nombre(n as number)}</b>
            <span className="truncate text-[12.5px] text-muted-ink">{nom}</span>
          </div>
        ))}
      </div>
      <Sous>{TA.inscriptionsN(inscriptions)}</Sous>
      <BarresJours serie={t.parJour.map((j) => ({ jour: j.jour, valeur: j.messages }))} format={TA.nombre} nom={TA.messages} />
    </CarteBento>
  );
}

export default async function VueEnsemble({ searchParams }: PageProps<"/admin">) {
  const a = await gardePage();
  const titre = <h1 className="m-0 min-w-0 flex-1 text-[28px] leading-[35px] font-[500] tracking-[-0.84px] whitespace-nowrap @max-[1000px]:basis-full @max-[700px]:text-[24px] @max-[700px]:leading-[30px]">{TA.vueEnsemble}</h1>;
  const moteur = peut(a, "clients.voir");
  const comptes = peut(a, "comptes.voir"); // jamais à un externe (droitsEffectifs)
  const clones = peut(a, "clones.voir");
  // Rien côté entreprises, mais les clones : leur écran directement.
  if (!moteur && !comptes) return clones ? redirect("/admin/clones") : titre;
  // 30 jours d'abord, comme la toile ; ?jours=1, 7 ou 30 garde le choix, autre chose revient à 30.
  const choix = (await searchParams).jours;
  const jours: Jours = ["1", "7", "30"].includes(String(Array.isArray(choix) ? choix[0] : choix)) ? joursDe(choix) : 30;
  const carteConsole = comptes ? <CarteConsole jours={jours} seule={!moteur} /> : null;
  return (
    // Toute la largeur, et le bento tient dans l'écran (la toile) ; plus étroit, il passe en deux colonnes puis en une, et défile.
    <div className="flex min-h-0 w-full flex-1 flex-col gap-3.5 overflow-y-auto px-6 pt-[22px] pb-6 [scrollbar-width:thin] @max-[1000px]:block @max-[1000px]:*:mb-3.5 @max-[700px]:px-3.5 @max-[700px]:pt-3.5 @max-[700px]:pb-4">
      <div className="flex flex-none flex-wrap items-center gap-3 @max-[700px]:gap-y-2.5 @max-[700px]:pr-[52px]">
        {titre}
        {clones && <ChoixPopulation actif="/admin" />}
        <ChoixPeriode jours={jours} chemin="/admin" glisse />
      </div>
      {moteur ? (
        <CartesMoteur jours={jours} a={a} carteConsole={carteConsole} />
      ) : (
        <div className="kd-entre grid grid-cols-12 gap-3.5 @max-[1000px]:grid-cols-2 @max-[700px]:grid-cols-1">{carteConsole}</div>
      )}
      <MarquePagePleine />
    </div>
  );
}

export const instant = false;
