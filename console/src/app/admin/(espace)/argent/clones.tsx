import Link from "next/link";
import { peut, type Acces } from "@/lib/admin/acces";
import { grilleClones, nomsDesMembres, peutGererArgent, remboursementsDepuis, type Grille } from "@/lib/admin/argent-clones";
import { date, ligneDemande, nombre } from "@/lib/admin/argent-clones-vue";
import { totauxClones } from "@/lib/admin/clones";
import { TAC } from "@/lib/admin/textes-argent-clones";
import { Refus } from "@/lib/agents";
import { pret } from "@/lib/base";
import { centimesDuCredit, prix } from "@/lib/clone-paiement";
import { MenuFacture } from "../clones/gestes-argent";

// L'argent des clones dans Argent (toile Console MEGGA, Argent.dc.html, côté Clones) : dans Forfaits, les offres du clone
// (Plus, Pro, Ultra, au mois et à l'année, leurs crédits et leurs titulaires avec clones.voir), l'essai et les crédits en
// plus ; dans le mois, les remboursements faits depuis la console et les demandes qui attendent Thomas. La grille vient de
// la porte (sa source unique est clone/commun/offres.ts) ; les pages ne l'appellent que la porte branchée (commun.ts).

const OFFRES = ["plus", "pro", "ultra"] as const;

/** « 100, 500 ou 1 000 ». */
function liste(n: number[]): string {
  const t = n.map(nombre);
  return t.length > 1 ? `${t.slice(0, -1).join(", ")} ou ${t.at(-1)}` : (t[0] ?? "");
}

/** La grille des clones et, avec clones.voir, le nombre de titulaires par offre ; la porte muette ou illisible : sa phrase. */
export async function lireGrille(a: Acces): Promise<{ grille: Grille; titulaires: Record<string, number> | null } | { erreur: string }> {
  try {
    const [grille, totaux] = await Promise.all([grilleClones(), peut(a, "clones.voir") ? totauxClones() : Promise.resolve(null)]);
    return { grille, titulaires: totaux ? totaux.par_offre : null };
  } catch (e) {
    if (!(e instanceof Refus)) console.error("argent des clones :", e);
    return { erreur: TAC.grilleIllisible };
  }
}

/** Les offres du clone (toile, .ko-tab.ka-c), puis les crédits en plus (.ko-ph et .ko-kv). */
export function OffresClones({ grille, titulaires }: { grille: Grille; titulaires: Record<string, number> | null }) {
  return (
    <>
      <div className="ag-defile">
        <div className="ag-tab2 ag-c">
          <span className="t">{TAC.clones}</span>
          <span className="t d">{TAC.auMoisCourt}</span>
          <span className="t d">{TAC.aLAnneeCourt}</span>
          <span className="t d">{TAC.credits}</span>
          <span className="t d">{titulaires ? TAC.titulaires : ""}</span>
          {OFFRES.map((o) => (
            <div key={o} className="contents">
              <b>{TAC.offres[o]}</b>
              <span className="d">{prix(grille.prix[o].mois, "chf")}</span>
              <span className="d">{prix(grille.prix[o].an, "chf")}</span>
              <span className="d">{nombre(grille.credits[o])}</span>
              <span className="d">{titulaires ? nombre(titulaires[o] ?? 0) : ""}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="ag-ph">
        <span className="ko-et">{TAC.creditsEnPlus}</span>
        <span>{TAC.enPlusDetail(liste(grille.paquets))}</span>
      </div>
      <div className="ag-kv">
        {OFFRES.map((o) => (
          <div key={o} className="contents">
            <span>{TAC.offres[o]}</span>
            <b>{TAC.centimesLeCredit(centimesDuCredit(grille.prixCredit[o]))}</b>
          </div>
        ))}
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
 * Les remboursements des clones du mois (toile : le titulaire, « Motif, par Julien le 24.11 », le montant) et ceux encore
 * ouverts, avec clones.voir. Le titulaire garde son identifiant opaque (règle C1.6).
 */
export async function RemboursementsDuMois({ a, jour }: { a: Acces; jour: string }) {
  if (!peut(a, "clones.voir")) return null;
  const b = await pret();
  const l = await remboursementsDepuis(b, debutDuMois(jour));
  const membres = await nomsDesMembres(b, l.flatMap((x) => [x.par, ...(x.accord ? [x.accord] : [])]));
  const clore = peutGererArgent(a) && a.superadmin;
  return (
    <section className="ag-carte ag-remplit" aria-label={TAC.remboursements}>
      <h2>{TAC.remboursements}</h2>
      <div className="ag-ls">
        {l.length ? l.map((x) => (
          <div key={x.id} className="ag-l">
            <span className="txt">
              <Link href={`/admin/clones?id=${encodeURIComponent(x.titulaire)}&onglet=argent`} className="mono">{x.titulaire}</Link>
              <span className={x.etat === "fait" ? undefined : "ouvert"}>
                {x.etat === "attente"
                  ? TAC.enAttente(x.motif)
                  : x.etat === "en_cours"
                    ? TAC.enCoursMotif(x.motif)
                    : x.accord
                      ? TAC.accordDe(x.motif, membres.get(x.accord) ?? x.accord, date(Date.parse(x.le)))
                      : TAC.parLe(x.motif, membres.get(x.par) ?? x.par, date(Date.parse(x.le)))}
              </span>
            </span>
            <span className="droite">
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
          </div>
        )) : <p className="ag-vide">{TAC.aucunRemboursement}</p>}
      </div>
    </section>
  );
}
