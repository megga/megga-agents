import Link from "next/link";
import { Bandeau } from "@/components/admin/erreurs";
import { peut, type Acces } from "@/lib/admin/acces";
import { grilleClones, nomsDesMembres, peutGererArgent, remboursementsDepuis } from "@/lib/admin/argent-clones";
import { date, ligneDemande, nombre } from "@/lib/admin/argent-clones-vue";
import { clonesBranches, totauxClones } from "@/lib/admin/clones";
import { TAC } from "@/lib/admin/textes-argent-clones";
import { Refus } from "@/lib/agents";
import { pret } from "@/lib/base";
import { centimesDuCredit, prix } from "@/lib/clone-paiement";
import { MenuFacture } from "../clones/gestes-argent";

// L'argent des clones dans la page Argent (lot 3 de l'audit, 3.6 ; toile v282, C-Argent) : dans Forfaits, les offres du clone
// (Plus, Pro, Ultra, au mois et à l'année, leurs crédits et leurs titulaires), l'essai et les crédits en plus ; dans le mois,
// les remboursements faits depuis la console et les demandes qui attendent Thomas. La grille vient de la porte (sa source
// unique est clone/commun/offres.ts) ; sans porte branchée, rien ne s'affiche.

const BLOC = "flex min-w-0 flex-col gap-1 rounded-[18px] bg-bg px-5 py-[18px] @max-[700px]:p-4";
const ETIQUETTE = "text-[13px] leading-[18px] font-[500] text-muted-ink";
const OFFRE = "grid min-h-11 grid-cols-[minmax(0,1fr)_110px_110px_100px_90px] items-center gap-3 text-[14px] @max-[700px]:grid-cols-[minmax(0,1fr)_62px_70px_56px_44px] @max-[700px]:gap-2 @max-[700px]:text-[13px]";
const OFFRES = ["plus", "pro", "ultra"] as const;

/** « 100, 500 ou 1 000 ». */
function liste(n: number[]): string {
  const t = n.map(nombre);
  return t.length > 1 ? `${t.slice(0, -1).join(", ")} ou ${t.at(-1)}` : (t[0] ?? "");
}

/** Les offres du clone, l'essai et les crédits en plus (Argent › Forfaits). */
export async function ForfaitsClones({ a }: { a: Acces }) {
  if (!clonesBranches()) return null;
  let grille, totaux;
  try {
    [grille, totaux] = await Promise.all([grilleClones(), peut(a, "clones.voir") ? totauxClones() : Promise.resolve(null)]);
  } catch (e) {
    // La porte muette ou illisible : un bandeau, jamais la page entière en erreur.
    if (!(e instanceof Refus)) console.error("argent des clones :", e);
    return <Bandeau etat="warn">{TAC.grilleIllisible}</Bandeau>;
  }
  return (
    <>
      <section aria-label={TAC.clones} className={BLOC + " overflow-x-auto [scrollbar-width:none]"}>
        <div className={OFFRE + " min-h-[22px]! text-[12px]! text-faint"}>
          <span>{TAC.clones}</span>
          <span className="text-right">{TAC.auMoisCourt}</span>
          <span className="text-right">{TAC.aLAnneeCourt}</span>
          <span className="text-right">{TAC.credits}</span>
          <span className="text-right">{totaux ? TAC.titulaires : ""}</span>
        </div>
        {OFFRES.map((o) => (
          <div key={o} className={OFFRE}>
            <b className="truncate font-[500]">{TAC.offres[o]}</b>
            <span className="text-right text-muted-ink tabular-nums">{prix(grille.prix[o].mois, "chf")}</span>
            <span className="text-right text-muted-ink tabular-nums">{prix(grille.prix[o].an, "chf")}</span>
            <span className="text-right text-muted-ink tabular-nums">{nombre(grille.credits[o])}</span>
            <span className="text-right text-muted-ink tabular-nums">{totaux ? nombre(totaux.par_offre[o] ?? 0) : ""}</span>
          </div>
        ))}
      </section>
      <div className="grid grid-cols-2 gap-3.5 @max-[1100px]:grid-cols-1">
        <section aria-label={TAC.essai} className={BLOC + " gap-2.5!"}>
          <span className={ETIQUETTE}>{TAC.essai}</span>
          <div className="flex min-h-14 items-center gap-3.5">
            <span className="flex min-w-0 flex-1 flex-col">
              <b className="text-[15px] leading-[22px] font-[500]">{TAC.jours(grille.essai.jours)}</b>
              <span className="text-[13px] leading-[18px] text-muted-ink">{TAC.essaiSous(grille.essai.credits)}</span>
            </span>
          </div>
        </section>
        <section aria-label={TAC.creditsEnPlus} className={BLOC + " gap-2.5!"}>
          <div className="flex min-h-6 flex-wrap items-center justify-between gap-3">
            <span className={ETIQUETTE}>{TAC.creditsEnPlus}</span>
            <span className="text-[13px] text-muted-ink">{TAC.enPlusDetail(liste(grille.paquets))}</span>
          </div>
          {OFFRES.map((o) => (
            <div key={o} className="flex min-h-8 items-center justify-between gap-3 text-[14px]">
              <span>{TAC.offres[o]}</span>
              <b className="font-[500] tabular-nums">{TAC.centimesLeCredit(centimesDuCredit(grille.prixCredit[o]))}</b>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}

/** Minuit, le 1er du mois de Zurich du jour donné (AAAA-MM-JJ), en ISO. */
export function debutDuMois(jour: string): string {
  const [an, mois] = jour.split("-").map(Number);
  const midi = Date.UTC(an, mois - 1, 1, 12);
  const heure = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Zurich", hour: "2-digit", hourCycle: "h23" }).format(new Date(midi)));
  return new Date(Date.UTC(an, mois - 1, 1) - (heure - 12) * 3600_000).toISOString();
}

/**
 * Les remboursements des clones du mois (toile : le titulaire, le montant, « Motif, par Julien le 24.11 ») et ceux encore
 * ouverts, avec clones.voir. Le titulaire garde son identifiant opaque (règle C1.6).
 */
export async function RemboursementsDuMois({ a, jour }: { a: Acces; jour: string }) {
  if (!peut(a, "clones.voir")) return null;
  const b = await pret();
  const l = await remboursementsDepuis(b, debutDuMois(jour));
  const membres = await nomsDesMembres(b, l.flatMap((x) => [x.par, ...(x.accord ? [x.accord] : [])]));
  const clore = peutGererArgent(a) && a.superadmin;
  return (
    <section aria-label={TAC.remboursements} className={BLOC + " gap-2.5!"}>
      <span className={ETIQUETTE}>{TAC.remboursements}</span>
      {l.length ? l.map((x) => (
        <div key={x.id} className="grid min-h-[52px] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 text-[14px]">
          <Link href={`/admin/clones?id=${encodeURIComponent(x.titulaire)}&onglet=argent`} className="truncate font-[500] text-ink hover:underline">{x.titulaire}</Link>
          <span className="flex items-center justify-end gap-1 text-right tabular-nums">
            {prix(x.montant, x.devise)}
            {/* Une ligne en cours dont la fiche ne s'ouvre plus (le titulaire effacé) : un superadmin la clôt d'ici aussi. */}
            {x.etat === "en_cours" && clore && (
              <MenuFacture
                titulaire={x.titulaire}
                f={ligneDemande({ id: x.id, facture: x.facture, montant: x.montant, devise: x.devise, motif: x.motif, par: x.par, etat: "en_cours", accord: x.accord, le: Date.parse(x.le) || 0 }, "coupe")}
                rembourser={false}
                accorder={false}
                reprendre={false}
                refuser={false}
                clore
              />
            )}
          </span>
          <small className={"col-span-full text-[12.5px] leading-4 " + (x.etat === "fait" ? "text-muted-ink" : "text-bleu-texte")}>
            {x.etat === "attente"
              ? TAC.enAttente(x.motif)
              : x.etat === "en_cours"
                ? TAC.enCoursMotif(x.motif)
                : x.accord
                  ? TAC.accordDe(x.motif, membres.get(x.accord) ?? x.accord, date(Date.parse(x.le)))
                  : TAC.parLe(x.motif, membres.get(x.par) ?? x.par, date(Date.parse(x.le)))}
          </small>
        </div>
      )) : <span className="text-[12.5px] leading-4 text-muted-ink">{TAC.aucunRemboursement}</span>}
    </section>
  );
}
