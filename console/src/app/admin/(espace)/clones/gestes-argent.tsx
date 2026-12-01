"use client";

import { useState } from "react";
import { useDemande } from "@/components/admin/demande";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { ErreursChamps, Fait } from "@/components/admin/erreurs";
import { Bas, CHAMP, Fenetre, MenuPlus, PETIT, Pilules, useGeste, type ElementMenu } from "@/components/admin/gestes-dossier";
import { Confirmation } from "@/components/admin/confirmation";
import { lireMontant, montantTape, SEUIL_ACCORD, type LigneFacture } from "@/lib/admin/argent-clones-vue";
import { TAC } from "@/lib/admin/textes-argent-clones";
import { prix } from "@/lib/clone-paiement";

// Les gestes de l'onglet Argent d'un titulaire (lot 3 de l'audit, 3.6 ; toile v282, C-Clients) : offrir des crédits (50, 100
// ou 500, avec un motif), le lien du portail de Stripe (à copier pour le lui envoyer), et le « … » de chaque facture : la voir
// chez Stripe, la rembourser (un montant, un motif ; au-delà de 50, la demande part à Thomas), et pour une demande en attente,
// l'accorder ou la refuser. Chaque fenêtre tire sa clé à l'ouverture : un double clic retombe sur le même geste.

const adresse = (titulaire: string) => `/api/admin/clones/${encodeURIComponent(titulaire)}`;
const NOMBRE = new Intl.NumberFormat("fr-CH");

/** Une ligne de message sous un geste : la réussite, ou un refus. */
function Message({ m }: { m: { texte: string; ok: boolean } | null }) {
  if (!m) return null;
  return m.ok ? <Fait texte={m.texte} /> : <p role="alert" className="m-0 max-w-[320px] text-right text-[13px] font-[500] text-rouge">{m.texte}</p>;
}

/** « Offrir des crédits » (toile) : 50, 100 ou 500, un motif ; le geste commercial, avant tout remboursement. */
export function OffrirCredits({ titulaire, nom }: { titulaire: string; nom: string }) {
  const { router } = useGeste();
  const [ouvert, setOuvert] = useState(false);
  const [n, setN] = useState<"50" | "100" | "500">("100");
  const [motif, setMotif] = useState("");
  const [cle, setCle] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);

  function ouvrir() {
    setN("100");
    setMotif("");
    setErreur(null);
    setFait(null);
    setCle(crypto.randomUUID());
    setOuvert(true);
  }
  async function offrir(e: React.FormEvent) {
    e.preventDefault();
    if (!motif.trim() || envoi) return;
    setEnvoi(true);
    setErreur(null);
    try {
      await envoyer(`${adresse(titulaire)}/credits`, "POST", { credits: Number(n), motif: motif.trim(), cle });
      setOuvert(false);
      setFait(TAC.offerts(NOMBRE.format(Number(n))));
      router.refresh();
    } catch (x) {
      setErreur(refusDe(x).erreur);
    } finally {
      setEnvoi(false);
    }
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" onClick={ouvrir} className={PETIT}>{TAC.offrirDesCredits}</button>
      <Fait texte={fait} />
      <Fenetre ouvert={ouvert} onFermer={() => setOuvert(false)} titre={TAC.offrirTitre(nom)}>
        <form onSubmit={offrir} className="flex flex-col gap-[22px]">
          <Pilules nom={TAC.credits} valeurs={(["50", "100", "500"] as const).map((x) => ({ id: x, nom: NOMBRE.format(Number(x)) }))} valeur={n} onChoix={setN} />
          <input aria-label={TAC.motif} placeholder={TAC.motif} value={motif} maxLength={200} autoComplete="off" onChange={(x) => setMotif(x.target.value)} className={CHAMP} />
          <ErreursChamps erreur={erreur} />
          <Bas onAnnuler={() => setOuvert(false)} bouton={TAC.offrir} pret={!!motif.trim()} envoi={envoi} />
        </form>
      </Fenetre>
    </div>
  );
}

/**
 * « Ouvrir le portail » (toile) : derrière une confirmation, une session du portail de Stripe du titulaire est créée ; « Lien du
 * portail prêt », puis le bouton l'ouvre dans un nouvel onglet (une session courte de Stripe : elle s'ouvre tout de suite, elle
 * ne s'envoie pas).
 */
export function PortailClone({ titulaire, nom }: { titulaire: string; nom: string }) {
  const [url, setUrl] = useState<string | null>(null);
  if (url) {
    return (
      <div className="flex flex-col items-end gap-1">
        <a href={url} target="_blank" rel="noopener noreferrer" onClick={() => setUrl(null)} className={PETIT}>
          {TAC.ouvrirLePortail}
        </a>
        <Fait texte={TAC.lienDuPortailPret} />
      </div>
    );
  }
  return (
    <Confirmation
      titre={TAC.portailTitre(nom)}
      bouton={TAC.ouvrir}
      onConfirmer={async () => {
        try {
          const r = await envoyer<{ url: string }>(`${adresse(titulaire)}/portail`, "POST");
          setUrl(r?.url ?? null);
        } catch (e) {
          throw new Error(refusDe(e).erreur);
        }
      }}
    >
      {TAC.ouvrirLePortail}
    </Confirmation>
  );
}

/**
 * Le « … » d'une facture (toile) : « Voir la facture » (sa page chez Stripe), « Rembourser » ; pour une demande qui attend
 * Thomas, « Rembourser » (l'accord, un superadmin autre que celui qui l'a demandée) et « Refuser la demande ».
 */
export function MenuFacture({ titulaire, f, rembourser, accorder, refuser }: {
  titulaire: string;
  f: LigneFacture;
  /** tarifs.regler : rembourser une facture payée qui n'est pas déjà en demande. */
  rembourser: boolean;
  accorder: boolean;
  refuser: boolean;
}) {
  const { router } = useGeste();
  const { demander, fenetre } = useDemande();
  const [message, setMessage] = useState<{ texte: string; ok: boolean } | null>(null);
  const [remb, setRemb] = useState<{ cle: string; montant: string; motif: string; autre: string } | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  async function decider(geste: "accorder" | "refuser") {
    if (!f.demande) return;
    setMessage(null);
    try {
      await envoyer(`${adresse(titulaire)}/remboursements/${encodeURIComponent(f.demande.id)}`, "POST", { geste });
      setMessage({ texte: geste === "accorder" ? TAC.remboursementFait : TAC.demandeRefusee, ok: true });
    } catch (e) {
      setMessage({ texte: refusDe(e).erreur, ok: false });
    } finally {
      router.refresh();
    }
  }

  const elements: ElementMenu[] = [];
  if (f.url) elements.push({ texte: TAC.voirLaFacture, faire: () => window.open(f.url!, "_blank", "noopener,noreferrer") });
  if (rembourser && f.reste > 0 && !f.demande)
    elements.push({
      texte: TAC.rembourser,
      faire: () => {
        setMessage(null);
        setErreur(null);
        setRemb({ cle: crypto.randomUUID(), montant: montantTape(f.reste), motif: "", autre: "" });
      },
    });
  if (f.demande && accorder) {
    const somme = prix(f.demande.montant, f.demande.devise);
    elements.push({ texte: TAC.rembourser, faire: () => demander(TAC.accorderTitre(somme), TAC.rembourser, () => void decider("accorder")) });
  }
  if (f.demande && refuser) {
    const somme = prix(f.demande.montant, f.demande.devise);
    elements.push({ texte: TAC.refuserDemande, rouge: true, separe: elements.length > 0, faire: () => demander(TAC.refuserTitre(somme), TAC.refuser, () => void decider("refuser")) });
  }

  const montant = remb ? lireMontant(remb.montant) : null;
  const motif = remb ? (remb.motif === TAC.autre ? remb.autre.trim() : remb.motif) : "";
  const pret = !!remb && !!montant && montant <= f.reste && !!motif;
  async function confirmer(e: React.FormEvent) {
    e.preventDefault();
    if (!remb || !pret || envoi) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const r = await envoyer<{ fait: boolean }>(`${adresse(titulaire)}/rembourser`, "POST", { facture: f.id, montant: remb.montant, motif: remb.motif, autre: remb.autre, cle: remb.cle });
      setRemb(null);
      setMessage({ texte: r?.fait ? TAC.remboursementFait : TAC.demandeEnvoyee, ok: true });
      router.refresh();
    } catch (x) {
      setErreur(refusDe(x).erreur);
    } finally {
      setEnvoi(false);
    }
  }

  if (!elements.length) return null;
  return (
    <div className="flex flex-col items-end gap-1">
      <MenuPlus nom={TAC.gestesFacture(f.date)} elements={elements} />
      <Message m={message} />
      <Fenetre ouvert={!!remb} onFermer={() => setRemb(null)} titre={TAC.rembourserTitre(f.date)}>
        {remb && (
          <form onSubmit={confirmer} className="flex flex-col gap-[22px]">
            <div className="relative">
              <input
                aria-label={TAC.montant}
                inputMode="decimal"
                autoComplete="off"
                value={remb.montant}
                onChange={(x) => setRemb({ ...remb, montant: x.target.value })}
                className={CHAMP + " pr-[58px] tabular-nums"}
              />
              <span aria-hidden className="pointer-events-none absolute top-0 right-[18px] text-[15px] leading-[46px] text-muted-ink">{f.devise === "chf" ? "CHF" : "€"}</span>
            </div>
            <Pilules nom={TAC.motif} valeurs={TAC.motifs.map((m) => ({ id: m, nom: m }))} valeur={remb.motif} onChoix={(m) => setRemb({ ...remb, motif: m })} />
            {remb.motif === TAC.autre && (
              <input aria-label={TAC.motif} placeholder={TAC.motif} value={remb.autre} maxLength={200} autoComplete="off" onChange={(x) => setRemb({ ...remb, autre: x.target.value })} className={CHAMP} />
            )}
            <ErreursChamps erreur={erreur} />
            <Bas onAnnuler={() => setRemb(null)} bouton={montant && montant > SEUIL_ACCORD ? TAC.demanderAThomas : TAC.rembourser} pret={pret} envoi={envoi} />
          </form>
        )}
      </Fenetre>
      {fenetre}
    </div>
  );
}
