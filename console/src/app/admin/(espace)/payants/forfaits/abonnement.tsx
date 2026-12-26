"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Confirmation } from "@/components/admin/confirmation";
import { useDemande } from "@/components/admin/demande";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { ErreursChamps, Fait } from "@/components/admin/erreurs";
import { cadre, champ, etiquette, titreBloc } from "@/components/admin/formulaire";
import { Liste } from "@/components/admin/liste";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Abonnement, Contrat, Forfait } from "@/lib/admin/atelier";
import type { ChampErreur } from "@/lib/admin/champs";
import { changeLePrix, forfaitDuContrat, prixDuForfait, SUR_CONTRAT } from "@/lib/admin/facturation";
import { TA } from "@/lib/admin/textes";
import { TE } from "@/lib/admin/textes-entreprises";

// L'abonnement d'un client (tarifs.regler) et ses recharges achetées hors Stripe. Choisir un client déjà abonné reprend son
// abonnement ; chaque envoi se confirme, l'atelier valide. Les choix se font dans nos listes dessinées (lot D6).

/** Un client à choisir ; relié à Stripe, ses recharges passent par sa carte, jamais par une recharge ajoutée à la main. */
/** devise : celle du client (GET /clients), dans laquelle part sa recharge ; absente d'un atelier d'avant le 07.12.2026. */
/** contrat : celui d'un client au palier Entreprise, pour le prix d'un autre rythme. */
type ClientChoix = { id: string; nom: string; abonnement: Abonnement | null; stripeRelie: boolean; seRetire: boolean; devise?: string; contrat?: Contrat | null };

const aujourdhui = () => new Date().toISOString().slice(0, 10);
const vide = (forfait: string): Abonnement => ({ forfait, rythme: "mensuel", statut: "essai", debut: aujourdhui(), seuil_recharge: null });
const adresse = (id: string, quoi: string) => `/api/admin/clients/${encodeURIComponent(id)}/${quoi}`;

function Champ({ id, titre, children }: { id: string; titre: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id} className={etiquette}>{titre}</Label>
      {children}
    </div>
  );
}

/**
 * Le lien de paiement Stripe (un abonné pas encore relié) ou son portail (relié) : le lien se confirme, puis se montre pour
 * être envoyé. L'atelier refuserait l'autre.
 */
function Paiement({ id, relie }: { id: string; relie: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [copie, setCopie] = useState(false);
  const geste = (quoi: "lien" | "portail") => async () => {
    const r = await envoyer<{ url: string }>(adresse(id, `stripe/${quoi}`), "POST");
    setCopie(false);
    setUrl(r?.url ?? null);
  };
  return (
    <div className="flex flex-col gap-2">
      <span className={etiquette}>{TA.paiement}</span>
      <div className="flex flex-wrap gap-2">
        {relie ? (
          <Confirmation titre={TA.portailPaiementTitre} bouton={TA.portailPaiement} onConfirmer={geste("portail")}>
            {TA.portailPaiement}
          </Confirmation>
        ) : (
          <Confirmation titre={TA.lienPaiementTitre} bouton={TA.lienPaiement} onConfirmer={geste("lien")}>
            {TA.lienPaiement}
          </Confirmation>
        )}
      </div>
      {url && (
        <div className="flex min-w-0 flex-col gap-2">
          <p role="status" className="m-0 text-[13.5px] font-semibold text-ok">{TA.lienPret}</p>
          <p className="trait m-0 rounded-xl bg-side px-3.5 py-2.5 text-[13.5px] font-semibold break-all text-ink select-all">{url}</p>
          <div>
            <button type="button" className="trait rounded-full bg-bg px-4 py-2 text-[14px] font-semibold text-ink hover:bg-hover"
              onClick={() => { navigator.clipboard.writeText(url).then(() => setCopie(true), () => {}); }}>
              {copie ? TA.copie : TA.copier}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function FormAbonnement({ clients, forfaits, devise }: { clients: ClientChoix[]; forfaits: Forfait[]; devise: string }) {
  const router = useRouter();
  const { avant, fenetre } = useDemande();
  const [client, setClient] = useState("");
  const [a, setA] = useState<Abonnement>(() => vide(forfaits[0]?.id ?? ""));
  const [seuil, setSeuil] = useState("");
  const [refus, setRefus] = useState<{ erreur: string; champs: ChampErreur[] } | null>(null);
  const [fait, setFait] = useState<string | null>(null);
  const choisi = clients.find((c) => c.id === client) ?? null;
  // Relié à Stripe : un autre forfait ou un autre rythme change aussi ce que Stripe encaisse. La question dit le montant, l'envoi
  // le redit ; sans prix dans la devise du client, l'atelier refuse.
  const saDevise = choisi?.devise ?? devise;
  const choisiForfait = a.forfait === SUR_CONTRAT ? (choisi?.contrat ? forfaitDuContrat(choisi.contrat) : null) : forfaits.find((f) => f.id === a.forfait);
  const prix = choisi?.stripeRelie && changeLePrix(choisi.abonnement, a) ? prixDuForfait(choisiForfait, a.rythme, saDevise, devise) : null;
  // Un client sous contrat garde le choix de son contrat ; les autres ne voient que le catalogue (le contrat s'établit dans l'onglet Argent).
  const choix = [...forfaits.map((f) => ({ valeur: f.id, nom: f.nom })), ...(choisi?.abonnement?.forfait === SUR_CONTRAT ? [{ valeur: SUR_CONTRAT, nom: TE.contrat }] : [])];

  function choisir(id: string) {
    setClient(id);
    const existant = clients.find((c) => c.id === id)?.abonnement ?? null;
    setA(existant ?? vide(forfaits[0]?.id ?? ""));
    setSeuil(existant?.seuil_recharge == null ? "" : String(existant.seuil_recharge));
    setRefus(null);
    setFait(null);
  }

  async function enregistrer() {
    setRefus(null);
    setFait(null);
    try {
      await envoyer(adresse(client, "abonnement"), "PUT", { ...a, seuil_recharge: seuil.trim() === "" ? null : Number(seuil), ...(prix === null ? {} : { vu: { prix } }) });
      setFait(TA.abonnementEnregistre);
      router.refresh();
    } catch (e) {
      setRefus(refusDe(e));
    }
  }

  return (
    <section className={cadre}>
      <h2 className={titreBloc}>{TA.abonnerClient}</h2>
      <form onSubmit={avant(prix === null ? TA.abonnementQuestion : TA.abonnementPrixQuestion(TE.prixPeriode[a.rythme](TA.montantEn(prix, saDevise))), TA.enregistrer, enregistrer)} className="flex flex-col gap-3">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3">
          <Champ id="abonnement-client" titre={TA.client}>
            <Liste id="abonnement-client" bouton={"trait " + champ} placeholder={TA.choisirClient} valeur={client || null}
              choix={clients.map((c) => ({ valeur: c.id, nom: c.nom }))} onChoix={(v) => v && choisir(v)} />
          </Champ>
          <Champ id="abonnement-forfait" titre={TA.forfait}>
            <Liste id="abonnement-forfait" bouton={"trait " + champ} valeur={a.forfait}
              choix={choix} onChoix={(v) => setA({ ...a, forfait: v })} />
          </Champ>
          <Champ id="abonnement-rythme" titre={TA.rythme}>
            <Liste id="abonnement-rythme" bouton={"trait " + champ} valeur={a.rythme}
              choix={(["mensuel", "annuel"] as const).map((r) => ({ valeur: r, nom: TA.rythmes[r] }))} onChoix={(v) => setA({ ...a, rythme: v })} />
          </Champ>
          <Champ id="abonnement-statut" titre={TA.statut}>
            <Liste id="abonnement-statut" bouton={"trait " + champ} valeur={a.statut}
              choix={(["essai", "actif", "retard", "parti"] as const).map((s) => ({ valeur: s, nom: TA.statutsAbonnement[s] }))}
              onChoix={(v) => setA({ ...a, statut: v })} />
          </Champ>
          <Champ id="abonnement-debut" titre={TA.debutAbonnement}>
            <Input id="abonnement-debut" type="date" value={a.debut} onChange={(e) => setA({ ...a, debut: e.target.value })} className={champ} />
          </Champ>
          <Champ id="abonnement-seuil" titre={TA.seuilRecharge}>
            <Input id="abonnement-seuil" type="number" inputMode="numeric" min={0} value={seuil} onChange={(e) => setSeuil(e.target.value)} className={champ} />
          </Champ>
        </div>
        <ErreursChamps erreur={refus?.erreur ?? null} champs={refus?.champs} />
        <Fait texte={fait} />
        {choisi?.abonnement && !choisi.seRetire && <p className="m-0 text-[13px] text-muted-ink">{choisi.stripeRelie ? TA.abonnementEncaisse : TA.abonnementFacture}</p>}
        <div className="ko-fin flex-wrap">
          {choisi?.abonnement && choisi.seRetire && (
            <Confirmation
              titre={TA.retirerAbonnementTitre}
              bouton={TA.retirer}
              rouge
              onConfirmer={async () => {
                await envoyer(adresse(client, "abonnement"), "DELETE");
                setFait(TA.abonnementRetire);
                router.refresh();
              }}
            >
              {TA.retirer}
            </Confirmation>
          )}
          <button type="submit" disabled={!client} className="ko-btn">
            {TA.enregistrer}
          </button>
        </div>
      </form>
      {choisi?.abonnement && <Paiement key={client} id={client} relie={choisi.stripeRelie} />}
      {fenetre}
    </section>
  );
}

export function FormRecharge({ clients }: { clients: ClientChoix[] }) {
  const router = useRouter();
  const { avant, fenetre } = useDemande();
  const [client, setClient] = useState("");
  const [conversations, setConversations] = useState("");
  const [prix, setPrix] = useState("");
  const [refus, setRefus] = useState<{ erreur: string; champs: ChampErreur[] } | null>(null);
  const [fait, setFait] = useState<string | null>(null);
  const devise = clients.find((c) => c.id === client)?.devise;

  async function ajouter() {
    setRefus(null);
    setFait(null);
    try {
      await envoyer(adresse(client, "recharges"), "POST", { conversations: Number(conversations), prix: Number(prix) });
      setFait(TA.rechargeAjoutee);
      setConversations("");
      setPrix("");
      router.refresh();
    } catch (e) {
      setRefus(refusDe(e));
    }
  }

  return (
    <section className={cadre}>
      <h2 className={titreBloc}>{TA.ajouterRecharge}</h2>
      <form onSubmit={avant(TA.rechargeQuestion, TA.ajouterRecharge, ajouter)} className="flex flex-col gap-3">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3">
          <Champ id="recharge-client" titre={TA.client}>
            <Liste id="recharge-client" bouton={"trait " + champ} placeholder={TA.choisirClient} valeur={client || null}
              choix={clients.filter((c) => c.abonnement && !c.stripeRelie).map((c) => ({ valeur: c.id, nom: c.nom }))} onChoix={(v) => v && setClient(v)} />
          </Champ>
          <Champ id="recharge-conversations" titre={TA.conversations}>
            <Input id="recharge-conversations" type="number" inputMode="numeric" min={1} required value={conversations}
              onChange={(e) => setConversations(e.target.value)} className={champ} />
          </Champ>
          <Champ id="recharge-prix" titre={TA.rechargePrix}>
            {/* Le prix part dans la devise du client : elle se lit à côté. */}
            <div className="flex items-center gap-2">
              <Input id="recharge-prix" type="number" inputMode="decimal" step="any" min={0} required value={prix}
                onChange={(e) => setPrix(e.target.value)} className={champ} />
              {devise && <span className={"shrink-0 " + etiquette}>{devise}</span>}
            </div>
          </Champ>
        </div>
        <ErreursChamps erreur={refus?.erreur ?? null} champs={refus?.champs} />
        <Fait texte={fait} />
        <div className="ko-fin">
          <button type="submit" disabled={!client} className="ko-btn">
            {TA.ajouterRecharge}
          </button>
        </div>
      </form>
      {fenetre}
    </section>
  );
}
