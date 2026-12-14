import { Icone } from "@/components/admin/icones";
import type { Acces } from "@/lib/admin/acces";
import { argentClone, demandesOuvertes, peutGererArgent } from "@/lib/admin/argent-clones";
import { credits, ligneDemande, ligneFacture, nombre, type Demande, type LigneFacture } from "@/lib/admin/argent-clones-vue";
import { panneauForfait } from "@/lib/admin/clones-ecran";
import { TA } from "@/lib/admin/textes";
import { TAC } from "@/lib/admin/textes-argent-clones";
import { TCA } from "@/lib/admin/textes-clones";
import { TKE } from "@/lib/admin/textes-clones-ecran";
import { Refus } from "@/lib/agents";
import { pret } from "@/lib/base";
import { MenuFacture, OffrirCredits, PortailClone } from "./gestes-argent";

// L'onglet Forfait du dossier d'un clone (toile, K-Argent ; lot 3 de l'audit, 3.6) : les crédits du mois (« 140 sur 400 », la
// jauge, les crédits en plus, « Offrir des crédits ») ; le forfait (le paiement, le renouvellement, « Ouvrir le portail ») ; les
// factures de Stripe et leur « … » (« Voir la facture », « Rembourser », et pour un remboursement ouvert l'accorder, le reprendre,
// le refuser ou le clore). Les gestes : tarifs.regler sur un périmètre complet ; l'accord d'un remboursement au-delà de 50, un
// superadmin autre que celui qui l'a demandé. Paiement coupé pour ce titulaire : ni forfait ni facture, les crédits seuls.

/**
 * Qui peut quoi sur un remboursement ouvert : l'accorder, le reprendre (la même règle s'il a eu besoin d'un accord), le refuser ;
 * clore une ligne en cours qui ne se reprendra plus (un superadmin).
 */
function droits(d: Demande | null, a: Acces, gerer: boolean) {
  const autreSuperadmin = gerer && a.superadmin && !!d && d.par !== a.utilisateur;
  return {
    accorder: d?.etat === "attente" && autreSuperadmin,
    reprendre: d?.etat === "en_cours" && (d.accord ? autreSuperadmin : gerer),
    refuser: d?.etat === "attente" && gerer && (a.superadmin || d.par === a.utilisateur),
    clore: d?.etat === "en_cours" && gerer && a.superadmin,
  };
}

export async function ArgentDuTitulaire({ titulaire, nom, a }: { titulaire: string; nom: string; a: Acces }) {
  let argent;
  try {
    argent = await argentClone(titulaire);
  } catch (e) {
    return <p className="ko-texte-2">{e instanceof Refus ? e.message : TCA.porteMuette}</p>;
  }
  if (!argent) return <p className="ko-texte-2">{TCA.introuvable}</p>;
  const demandes = await demandesOuvertes(await pret(), titulaire);
  const gerer = peutGererArgent(a);
  const c = credits(argent.abonnement.credits);
  const forfait = panneauForfait(argent.abonnement);
  const ouvert = argent.paiement !== "coupe";
  const factures = argent.factures ?? [];
  const lignes: LigneFacture[] = [
    ...factures.map((f) => ligneFacture(f, demandes.find((d) => d.facture === f.id) ?? null, argent.paiement)),
    // Un remboursement ouvert dont la facture n'est pas dans la liste lue : sa ligne à lui, pour le décider quand même.
    ...demandes.filter((d) => !factures.some((f) => f.id === d.facture)).map((d) => ligneDemande(d, argent.paiement)),
  ];
  return (
    <div className="ko-pile ko-entre kk-fo">
      <div className="ko-panneau">
        <span className="ko-et kk-ei">
          <Icone nom="argent" className="ko-ic" />
          {TAC.creditsDuMois}
        </span>
        <div className="kk-gros">
          <b>{nombre(c.utilises)}</b>
          <span>{TKE.surN(nombre(c.total))}</span>
        </div>
        <div className={"ko-jauge" + (c.limite ? " limite" : "")} role="meter" aria-label={TAC.creditsDuMois} aria-valuemin={0} aria-valuemax={c.total} aria-valuenow={c.utilises}>
          <i style={{ width: `${c.part}%` }} />
        </div>
        <div className="ko-kv kk-kv">
          <span>{TAC.creditsEnPlus}</span>
          <b>{c.enPlus ? TAC.nCredits(nombre(c.enPlus)) : TAC.aucun}</b>
        </div>
        {gerer && (
          <div className="kk-pied">
            <OffrirCredits titulaire={titulaire} nom={nom} />
          </div>
        )}
      </div>
      {ouvert && (
        <div className="ko-panneau">
          <span className="ko-et kk-ei">
            <Icone nom="forfait" className="ko-ic" />
            {TA.forfait}
          </span>
          <div className="ko-kv kk-kv">
            <span>{TA.paiement}</span>
            <b>{forfait.paiement}</b>
            {forfait.renouvellement && (
              <>
                <span>{TKE.renouvellement}</span>
                <b>{forfait.renouvellement}</b>
              </>
            )}
          </div>
          {forfait.sous && <p className={"ko-texte-2" + (forfait.souci ? " kk-erreur" : "")}>{forfait.sous}</p>}
          {gerer && argent.stripe && (
            <div className="kk-pied">
              <PortailClone titulaire={titulaire} nom={nom} />
            </div>
          )}
        </div>
      )}
      {(ouvert || lignes.length > 0) && (
        <div className="ko-panneau kk-large">
          <div className="ko-ph">
            <span className="ko-et kk-ei">
              <Icone nom="facture" className="ko-ic" />
              {TAC.factures}
            </span>
            {lignes.length > 0 && <span>{nombre(lignes.length)}</span>}
          </div>
          {argent.factures === null && <p className="ko-texte-2 kk-erreur">{TAC.facturesIllisibles}</p>}
          <div>
            {lignes.map((f) => (
              <div key={f.id} className="ko-l">
                <span className="txt">
                  <b>{f.montant}</b>
                  <span className={f.classe}>{f.sous}</span>
                </span>
                <MenuFacture titulaire={titulaire} f={f} rembourser={gerer} {...droits(f.demande, a, gerer)} />
              </div>
            ))}
          </div>
          {argent.factures !== null && lignes.length === 0 && <p className="ko-texte-2">{TAC.aucuneFacture}</p>}
        </div>
      )}
    </div>
  );
}
