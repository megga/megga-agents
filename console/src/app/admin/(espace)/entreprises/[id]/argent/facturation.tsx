"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Confirmation } from "@/components/admin/confirmation";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { Bas, CHAMP, ETIQUETTE, Fenetre, PETIT, PETIT_PLEIN, Pilules } from "@/components/admin/gestes-dossier";
import { BOUTON_LISTE, Liste } from "@/components/admin/liste";
import { useNote } from "@/components/admin/note";
import type { Abonnement, Contrat } from "@/lib/admin/atelier";
import type { ChampErreur } from "@/lib/admin/champs";
import { contratChangeLePrix, ECHEANCE_JOURS, ECHEANCE_MAX, SUR_CONTRAT } from "@/lib/admin/facturation";
import { TA } from "@/lib/admin/textes";
import { TE } from "@/lib/admin/textes-entreprises";

// Les gestes de la facturation d'une entreprise (tarifs.regler, 25.12.2026) : son contrat, le paiement sur facture, le nouveau
// prix, la résiliation et le virement reçu. Chacun dit ce qu'il entraîne avant d'agir ; l'atelier demande d'abord à Stripe,
// son refus se dit dans la fenêtre et rien ne change ici. L'onglet se relit après chaque geste.

const adresse = (id: string, quoi: string) => `/api/admin/clients/${encodeURIComponent(id)}/${quoi}`;
type Refus = { erreur: string; champs: ChampErreur[] };

/** Un envoi, l'onglet relu et sa note ; un refus revient à la fenêtre. */
function useEnvoi() {
  const router = useRouter();
  const dire = useNote();
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState<Refus | null>(null);
  async function envoyerPuis<T>(url: string, methode: "POST" | "PUT", corps: unknown, note: (r: T | null) => string): Promise<boolean> {
    setRefus(null);
    setEnvoi(true);
    try {
      dire(note(await envoyer<T>(url, methode, corps)));
      router.refresh();
      return true;
    } catch (e) {
      setRefus(refusDe(e));
      return false;
    } finally {
      setEnvoi(false);
    }
  }
  /** Le même geste depuis une question (Confirmation) : son refus s'y affiche. */
  const confirmer = <T,>(url: string, methode: "POST" | "PUT", corps: unknown, note: (r: T | null) => string) => async () => {
    let r: T | null;
    try {
      r = await envoyer<T>(url, methode, corps);
    } catch (e) {
      throw new Error(refusDe(e).erreur);
    }
    dire(note(r));
    router.refresh();
  };
  return { envoi, refus, setRefus, envoyerPuis, confirmer };
}

function Champ({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className={ETIQUETTE}>{titre}</span>
      {children}
    </label>
  );
}

const Note = ({ children }: { children: React.ReactNode }) => <p className="m-0 text-[13px] leading-5 text-muted-ink">{children}</p>;

/** « Faire payer sur facture » : l'échéance se choisit ici, ou vient du contrat (echeance). */
export function PayerSurFacture({ id, echeance }: { id: string; echeance: number | null }) {
  const [ouvert, setOuvert] = useState(false);
  const [jours, setJours] = useState(String(ECHEANCE_JOURS));
  const { envoi, refus, setRefus, envoyerPuis } = useEnvoi();
  return (
    <>
      <button type="button" className={PETIT_PLEIN} onClick={() => { setRefus(null); setOuvert(true); }}>{TE.payerSurFacture}</button>
      <Fenetre ouvert={ouvert} onFermer={() => setOuvert(false)} titre={TE.payerSurFacture}>
        <form
          className="flex flex-col gap-5"
          onSubmit={async (e) => {
            e.preventDefault();
            const corps = echeance === null ? { echeance_jours: Number(jours) } : {};
            if (await envoyerPuis<{ envoyee_a: string }>(adresse(id, "stripe/facturer"), "POST", corps, (r) => TE.factureEnvoyee(r?.envoyee_a ?? ""))) setOuvert(false);
          }}
        >
          <Note>{TE.facturerEffet}</Note>
          {echeance === null ? (
            <Champ titre={TE.echeanceJours}>
              <input type="number" inputMode="numeric" min={1} max={ECHEANCE_MAX} required value={jours} onChange={(e) => setJours(e.target.value)} className={CHAMP} />
            </Champ>
          ) : (
            <Note>{TE.echeance} : {TE.joursN(echeance)}.</Note>
          )}
          <ErreursChamps fenetre erreur={refus?.erreur ?? null} champs={refus?.champs} />
          <Bas onAnnuler={() => setOuvert(false)} bouton={TE.envoyerFacture} envoi={envoi} />
        </form>
      </Fenetre>
    </>
  );
}

/** « Résilier » : à la fin de la période déjà facturée, ou tout de suite. */
export function Resilier({ id }: { id: string }) {
  const [ouvert, setOuvert] = useState(false);
  const [quand, setQuand] = useState<"fin" | "maintenant">("fin");
  const { envoi, refus, setRefus, envoyerPuis } = useEnvoi();
  return (
    <>
      <button type="button" className={PETIT + " text-rouge"} onClick={() => { setRefus(null); setQuand("fin"); setOuvert(true); }}>{TE.resilier}</button>
      <Fenetre ouvert={ouvert} onFermer={() => setOuvert(false)} titre={TE.resilierTitre}>
        <form
          className="flex flex-col gap-5"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await envoyerPuis(adresse(id, "stripe/resilier"), "POST", { quand }, () => (quand === "fin" ? TE.finEnregistree : TE.abonnementResilie))) setOuvert(false);
          }}
        >
          <Pilules nom={TE.resilierQuand} valeur={quand} onChoix={setQuand} valeurs={[{ id: "fin", nom: TE.finPeriode }, { id: "maintenant", nom: TE.toutDeSuite }]} />
          <Note>{TE.resilierEffets[quand]} {TE.agentContinue}</Note>
          <ErreursChamps fenetre erreur={refus?.erreur ?? null} champs={refus?.champs} />
          <Bas onAnnuler={() => setOuvert(false)} bouton={TE.resilier} envoi={envoi} />
        </form>
      </Fenetre>
    </>
  );
}

export function Reprendre({ id }: { id: string }) {
  const { confirmer } = useEnvoi();
  return (
    <Confirmation titre={TE.annulerResiliationTitre} effet={TE.annulerResiliationEffet} bouton={TE.annulerResiliation}
      onConfirmer={confirmer(adresse(id, "stripe/reprendre"), "POST", undefined, () => TE.resiliationAnnulee)}>
      {TE.annulerResiliation}
    </Confirmation>
  );
}

/** Le prix du forfait a changé depuis : l'abonnement reste au sien tant que personne ne l'applique. */
export function AppliquerPrix({ id, abonnement, prix }: { id: string; abonnement: Abonnement; prix: string }) {
  const { confirmer } = useEnvoi();
  return (
    <Confirmation titre={TE.appliquerPrixTitre} effet={TE.appliquerPrixEffet(prix)} bouton={TE.appliquerPrix}
      onConfirmer={confirmer(adresse(id, "abonnement"), "PUT", { ...abonnement, confirme: true }, () => TA.abonnementEnregistre)}>
      {TE.appliquerPrix}
    </Confirmation>
  );
}

/** Un virement arrivé : la facture passe payée chez Stripe. */
export function PaiementRecu({ id, facture, nom }: { id: string; facture: string; nom: string }) {
  const { confirmer } = useEnvoi();
  return (
    <Confirmation titre={TE.paiementRecuTitre(nom)} effet={TE.paiementRecuEffet} bouton={TE.paiementRecu}
      onConfirmer={confirmer(adresse(id, `factures/${encodeURIComponent(facture)}/payee`), "POST", undefined, () => TE.paiementNote)}>
      {TE.paiementRecu}
    </Confirmation>
  );
}

type Saisie = {
  nom: string; prix: string; conversations: string; remise: string; miseEnService: string; paiement: Contrat["paiement"]; echeance: string;
  bon: string; rechargeConversations: string; rechargePrix: string; rythme: Abonnement["rythme"]; debut: string; seuil: string;
};
const saisieDe = (c: Contrat | null, a: Abonnement | null, aujourdhui: string): Saisie => ({
  nom: c?.nom ?? "Entreprise",
  prix: c ? String(c.prix_mensuel) : "",
  conversations: c ? String(c.conversations) : "",
  remise: String(c?.remise_annuelle ?? 0),
  miseEnService: String(c?.mise_en_service ?? 0),
  paiement: c?.paiement ?? "facture",
  echeance: String(c?.echeance_jours ?? ECHEANCE_JOURS),
  bon: c?.bon_de_commande ?? "",
  rechargeConversations: c?.recharge ? String(c.recharge.conversations) : "",
  rechargePrix: c?.recharge ? String(c.recharge.prix) : "",
  rythme: a?.rythme ?? "mensuel",
  debut: a?.debut ?? aujourdhui,
  seuil: a?.seuil_recharge ? String(a.seuil_recharge) : "",
});

/**
 * Le contrat du palier Entreprise : ses chiffres, le moyen de paiement et le rythme. relie : Stripe encaisse déjà ; un prix
 * changé le change aussi là-bas, et la fenêtre le dit avant d'enregistrer.
 */
export function GesteContrat({ id, devise, contrat, abonnement, relie, aujourdhui }: {
  id: string;
  devise: string;
  contrat: Contrat | null;
  abonnement: Abonnement | null;
  relie: boolean;
  aujourdhui: string;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [s, setS] = useState<Saisie>(() => saisieDe(contrat, abonnement, aujourdhui));
  const { envoi, refus, setRefus, envoyerPuis } = useEnvoi();
  const mettre = (x: Partial<Saisie>) => setS({ ...s, ...x });
  const changePrix = relie && (abonnement?.forfait !== SUR_CONTRAT || abonnement.rythme !== s.rythme
    || contratChangeLePrix(contrat, { prix_mensuel: Number(s.prix), remise_annuelle: Number(s.remise) }));
  const nombre = (cle: "prix" | "conversations" | "remise" | "miseEnService" | "echeance" | "rechargeConversations" | "rechargePrix" | "seuil", titre: string,
    autres: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Champ titre={titre}>
      <input type="number" inputMode="decimal" min={0} value={s[cle]} onChange={(e) => mettre({ [cle]: e.target.value })} className={CHAMP} {...autres} />
    </Champ>
  );

  async function enregistrer(e: React.FormEvent) {
    e.preventDefault();
    const recharge = s.rechargeConversations && s.rechargePrix ? { conversations: Number(s.rechargeConversations), prix: Number(s.rechargePrix) } : null;
    const corps = {
      contrat: {
        nom: s.nom.trim(), prix_mensuel: Number(s.prix), conversations: Number(s.conversations), remise_annuelle: Number(s.remise || 0),
        mise_en_service: Number(s.miseEnService || 0), paiement: s.paiement, echeance_jours: Number(s.echeance || ECHEANCE_JOURS),
        bon_de_commande: s.bon.trim() || null, recharge,
      },
      abonnement: { rythme: s.rythme, statut: abonnement?.statut ?? "essai", debut: s.debut, seuil_recharge: s.seuil ? Number(s.seuil) : null },
      confirme: changePrix,
    };
    if (await envoyerPuis(adresse(id, "contrat"), "PUT", corps, () => TE.contratEnregistre)) setOuvert(false);
  }

  return (
    <>
      <button type="button" className={PETIT} onClick={() => { setS(saisieDe(contrat, abonnement, aujourdhui)); setRefus(null); setOuvert(true); }}>
        {contrat ? TE.modifierContrat : TE.etablirContrat}
      </button>
      <Fenetre large ouvert={ouvert} onFermer={() => setOuvert(false)} titre={TE.contrat}>
        <form className="flex flex-col gap-5" onSubmit={enregistrer}>
          <Note>{TE.contratEffet}</Note>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-x-4 gap-y-4">
            <Champ titre={TE.nomContrat}>
              <input required maxLength={60} value={s.nom} onChange={(e) => mettre({ nom: e.target.value })} className={CHAMP} />
            </Champ>
            {nombre("prix", TE.prixMois(devise), { required: true, step: "any" })}
            {nombre("conversations", TE.conversationsMois, { required: true, min: 1, inputMode: "numeric" })}
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor={`contrat-rythme-${id}`} className={ETIQUETTE}>{TE.rythme}</label>
              <Liste id={`contrat-rythme-${id}`} bouton={BOUTON_LISTE} valeur={s.rythme} onChoix={(rythme) => mettre({ rythme })}
                choix={(["mensuel", "annuel"] as const).map((r) => ({ valeur: r, nom: TA.rythmes[r] }))} />
            </div>
            {s.rythme === "annuel" && nombre("remise", TE.remiseAnnee, { max: 50, step: "any" })}
            {nombre("miseEnService", TE.miseEnService(devise), { step: "any" })}
            <Champ titre={TE.debut}>
              <input type="date" required value={s.debut} onChange={(e) => mettre({ debut: e.target.value })} className={CHAMP} />
            </Champ>
            {nombre("rechargeConversations", TE.rechargeContrat, { inputMode: "numeric", required: !!s.rechargePrix })}
            {nombre("rechargePrix", TE.prixRecharge(devise), { step: "any", required: !!s.rechargeConversations })}
            {nombre("seuil", TE.rechargeSous, { inputMode: "numeric" })}
          </div>
          <div className="flex flex-col gap-1.5">
            <span className={ETIQUETTE}>{TE.moyenPaiement}</span>
            <Pilules nom={TE.moyenPaiement} valeur={s.paiement} onChoix={(paiement) => mettre({ paiement })}
              valeurs={(["facture", "carte"] as const).map((x) => ({ id: x, nom: TE.encaissements[x] }))} />
          </div>
          {s.paiement === "facture" && (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
              {nombre("echeance", TE.echeanceJours, { required: true, min: 1, max: ECHEANCE_MAX, inputMode: "numeric" })}
              <Champ titre={TE.bonDeCommande}>
                <input maxLength={60} value={s.bon} onChange={(e) => mettre({ bon: e.target.value })} className={CHAMP} />
              </Champ>
            </div>
          )}
          {changePrix && <p role="status" className="m-0 text-[13px] leading-5 font-[500] text-ink">{TE.contratChangePrix}</p>}
          <ErreursChamps fenetre erreur={refus?.erreur ?? null} champs={refus?.champs.map((c) => ({ ...c, champ: TE.champsContrat[c.champ] ?? c.champ }))} />
          <Bas onAnnuler={() => setOuvert(false)} bouton={TA.enregistrer} envoi={envoi} />
        </form>
      </Fenetre>
    </>
  );
}
