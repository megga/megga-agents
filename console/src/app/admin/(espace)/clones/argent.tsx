import { Bloc, CaseLigne, HautBloc, LigneBloc } from "@/components/admin/dossiers";
import { Bandeau } from "@/components/admin/erreurs";
import { peut, type Acces } from "@/lib/admin/acces";
import { argentClone, demandesEnAttente, nomDuTitulaire } from "@/lib/admin/argent-clones";
import { abonnement, credits, ligneFacture } from "@/lib/admin/argent-clones-vue";
import { TAC } from "@/lib/admin/textes-argent-clones";
import { TCA } from "@/lib/admin/textes-clones";
import { Refus } from "@/lib/agents";
import { pret } from "@/lib/base";
import { MenuFacture, OffrirCredits, PortailClone } from "./gestes-argent";

// L'onglet Argent de la fiche d'un titulaire (lot 3 de l'audit, 3.6 ; toile v282, C-Clients, onglet Argent ; placé dans la
// fiche de l'écran Clones, choix de Julien du 01.12.2026) : les crédits du mois et les crédits en plus (« Offrir des
// crédits ») ; l'abonnement (« Ouvrir le portail ») ; les factures de Stripe, en lecture, et leur « … » (« Voir la facture »,
// « Rembourser »). Les gestes, avec tarifs.regler ; l'accord d'un remboursement au-delà de 50, un superadmin autre que celui
// qui l'a demandé. Paiement coupé pour ce titulaire : ni abonnement ni facture à montrer, les crédits seuls.

const NOMBRE = new Intl.NumberFormat("fr-CH");

export async function ArgentDuTitulaire({ titulaire, a }: { titulaire: string; a: Acces }) {
  let argent;
  try {
    argent = await argentClone(titulaire);
  } catch (e) {
    return <Bandeau>{e instanceof Refus ? e.message : TCA.porteMuette}</Bandeau>;
  }
  if (!argent) return <Bandeau etat="faint">{TCA.introuvable}</Bandeau>;
  const b = await pret();
  const [demandes, nom] = await Promise.all([demandesEnAttente(b, titulaire), nomDuTitulaire(b, titulaire)]);
  const gerer = peut(a, "tarifs.regler");
  const c = credits(argent.abonnement.credits);
  const ab = abonnement(argent.abonnement);
  const ouvert = argent.paiement !== "coupe";
  const lignes = (argent.factures ?? []).map((f) => ligneFacture(f, demandes.find((d) => d.facture === f.id) ?? null, argent.paiement));
  return (
    <div className="flex min-w-0 flex-col gap-3.5 rounded-3xl bg-carte p-3.5 text-ink @min-[700px]:p-5">
      <Bloc>
        <HautBloc titre={TAC.creditsDuMois}>
          <span className="text-[13px] text-muted-ink tabular-nums">{TAC.sur(NOMBRE.format(c.utilises), NOMBRE.format(c.total))}</span>
        </HautBloc>
        <span className="relative h-3 overflow-hidden rounded-full bg-jauge-fond" role="meter" aria-label={TAC.creditsDuMois} aria-valuemin={0} aria-valuemax={c.total} aria-valuenow={c.utilises}>
          <i className={"absolute inset-y-0 left-0 rounded-full " + (c.limite ? "bg-avis" : "bg-bleu")} style={{ width: `${c.part}%` }} />
        </span>
        <LigneBloc gauche={<CaseLigne nom="plus" />} nom={TAC.creditsEnPlus} sous={c.enPlus ? TAC.nCredits(NOMBRE.format(c.enPlus)) : TAC.aucun}>
          {gerer && <OffrirCredits titulaire={titulaire} nom={nom} />}
        </LigneBloc>
      </Bloc>
      {ouvert && (
        <Bloc>
          <HautBloc titre={TAC.abonnement} />
          <LigneBloc gauche={<CaseLigne nom="argent" />} nom={ab.nom} sous={ab.sous ?? undefined} sousClasse={ab.souci ? "text-warn" : "text-muted-ink"}>
            {gerer && argent.stripe && <PortailClone titulaire={titulaire} nom={nom} />}
          </LigneBloc>
        </Bloc>
      )}
      {ouvert && (
        <Bloc>
          <HautBloc titre={TAC.factures} />
          {argent.factures === null && <Bandeau etat="warn">{TAC.facturesIllisibles}</Bandeau>}
          {lignes.map((f) => (
            <LigneBloc
              key={f.id}
              gauche={<CaseLigne nom="document" />}
              nom={f.montant}
              sous={f.sous}
              sousClasse={f.classe === "souci" ? "text-warn" : f.classe === "ecart" ? "text-bleu-texte" : "text-muted-ink"}
            >
              <MenuFacture
                titulaire={titulaire}
                f={f}
                rembourser={gerer}
                accorder={gerer && a.superadmin && !!f.demande && f.demande.par !== a.utilisateur}
                refuser={gerer && !!f.demande && (a.superadmin || f.demande.par === a.utilisateur)}
              />
            </LigneBloc>
          ))}
          {argent.factures !== null && lignes.length === 0 && <p className="m-0 text-[14px] text-muted-ink">{TAC.aucuneFacture}</p>}
        </Bloc>
      )}
    </div>
  );
}
