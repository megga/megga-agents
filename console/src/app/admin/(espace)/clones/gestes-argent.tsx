"use client";

import { useState } from "react";
import { useDemande } from "@/components/admin/demande";
import { envoyer, refusDe, refusNet } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { Bas, CHAMP, ETIQUETTE, Fenetre, Pilules, useGeste } from "@/components/admin/gestes-dossier";
import { useNote as useToast } from "@/components/admin/note";
import { BOUTON2, MenuLigne, type GesteLigne } from "@/components/admin/pieces";
import { lireMontant, montantTape, nombre, SEUIL_ACCORD, type LigneFacture } from "@/lib/admin/argent-clones-vue";
import { TAC } from "@/lib/admin/textes-argent-clones";
import { prix } from "@/lib/clone-paiement";
import { FenetreQuestion, type Question } from "./question";

// Les gestes de l'onglet Forfait d'un titulaire (toile, K-Argent ; lot 3 de l'audit, 3.6) : offrir des crédits (50, 100 ou 500,
// avec un motif), le portail de Stripe (ouvert tout de suite), et le « … » de chaque facture : la voir dans le tableau de bord
// de Stripe, la rembourser (un montant, un motif ; au-delà de 50 rendus sur la facture, la demande part à Thomas), et pour un
// remboursement ouvert, l'accorder, le reprendre ou le refuser.
//
// La clé d'un geste vit avec sa fenêtre tant que le geste n'a ni réussi ni été refusé net (400 à 499) : après une réponse
// perdue, la fenêtre rouverte garde la même clé et le même montant, et la porte rend le geste déjà fait, jamais un second.

const adresse = (titulaire: string) => `/api/admin/clones/${encodeURIComponent(titulaire)}`;

/** Une réussite part dans le toast de l'écran (la ligne relue dit le reste) ; un refus reste écrit sous son geste. */
function useNote(): [string | null, (texte: string, ok?: boolean) => void] {
  const toast = useToast();
  const [refus, setRefus] = useState<string | null>(null);
  return [
    refus,
    (texte, ok = true) => {
      setRefus(ok ? null : texte);
      if (ok) toast(texte);
    },
  ];
}

function Note({ m }: { m: string | null }) {
  return m ? <p role="alert" className="m-0 max-w-[320px] text-right text-[13px] font-[500] text-rouge">{m}</p> : null;
}

/** « Offrir des crédits » (toile) : 50, 100 ou 500, un motif ; le geste commercial, avant tout remboursement. */
export function OffrirCredits({ titulaire, nom }: { titulaire: string; nom: string }) {
  const { router } = useGeste();
  const [ouvert, setOuvert] = useState(false);
  // Le geste en cours : sa clé, le nombre et le motif ; gardé après une issue inconnue (le nombre ne change plus alors).
  const [geste, setGeste] = useState<{ cle: string; n: "50" | "100" | "500"; motif: string; reprise: boolean } | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [note, dire] = useNote();

  function ouvrir() {
    setErreur(null);
    if (!geste) setGeste({ cle: crypto.randomUUID(), n: "100", motif: "", reprise: false });
    setOuvert(true);
  }
  async function offrir(e: React.FormEvent) {
    e.preventDefault();
    if (!geste || !geste.motif.trim() || envoi) return;
    setEnvoi(true);
    setErreur(null);
    try {
      await envoyer(`${adresse(titulaire)}/credits`, "POST", { credits: Number(geste.n), motif: geste.motif.trim(), cle: geste.cle });
      setOuvert(false);
      setGeste(null);
      dire(TAC.offerts(nombre(Number(geste.n))));
    } catch (x) {
      setErreur(refusDe(x).erreur);
      // Refusé net : rien n'est donné, le prochain essai prend une autre clé ; sinon la même, et le même nombre.
      setGeste(refusNet(x) ? { ...geste, cle: crypto.randomUUID(), reprise: false } : { ...geste, reprise: true });
    } finally {
      setEnvoi(false);
      router.refresh();
    }
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" onClick={ouvrir} className={BOUTON2}>{TAC.offrirDesCredits}</button>
      <Note m={note} />
      <Fenetre ouvert={ouvert && !!geste} onFermer={() => setOuvert(false)} titre={TAC.offrirTitre(nom)} fige={envoi}>
        {geste && (
          <form onSubmit={offrir} className="flex flex-col gap-5">
            <div className="flex flex-col gap-1.5">
              <span aria-hidden className={ETIQUETTE}>{TAC.credits}</span>
              <Pilules
                nom={TAC.credits}
                valeurs={(["50", "100", "500"] as const).map((x) => ({ id: x, nom: nombre(Number(x)), eteint: geste.reprise && x !== geste.n }))}
                valeur={geste.n}
                onChoix={(n) => !geste.reprise && setGeste({ ...geste, n })}
              />
            </div>
            <label className="flex flex-col gap-1.5">
              <span className={ETIQUETTE}>{TAC.motif}</span>
              <input value={geste.motif} maxLength={200} autoComplete="off" onChange={(x) => setGeste({ ...geste, motif: x.target.value })} className={CHAMP} />
            </label>
            <ErreursChamps erreur={erreur} />
            <Bas onAnnuler={() => setOuvert(false)} bouton={TAC.offrir} pret={!!geste.motif.trim()} envoi={envoi} />
          </form>
        )}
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
  const dire = useToast();
  const [url, setUrl] = useState<string | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  if (url) {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" onClick={() => setUrl(null)} className={BOUTON2}>
        {TAC.ouvrirLePortail}
      </a>
    );
  }
  return (
    <>
      <button
        type="button"
        className={BOUTON2}
        onClick={() =>
          setQuestion({
            titre: TAC.portailTitre(nom),
            oui: TAC.ouvrir,
            faire: async () => {
              const r = await envoyer<{ url: string }>(`${adresse(titulaire)}/portail`, "POST");
              setUrl(r?.url ?? null);
              dire(TAC.lienDuPortailPret);
            },
          })
        }
      >
        {TAC.ouvrirLePortail}
      </button>
      <FenetreQuestion question={question} onFermer={() => setQuestion(null)} />
    </>
  );
}

/**
 * Le « … » d'une facture (toile) : « Voir la facture » (dans le tableau de bord de Stripe), « Rembourser » ; pour un
 * remboursement ouvert, « Rembourser » (l'accorder, ou le reprendre après une réponse perdue), « Refuser la demande » ou,
 * pour une ligne en cours qui ne se reprendra plus, « Clore » (un superadmin).
 */
export function MenuFacture({ titulaire, f, rembourser, accorder, reprendre, refuser, clore }: {
  titulaire: string;
  f: LigneFacture;
  /** Rembourser une facture payée qui n'a pas de remboursement ouvert. */
  rembourser: boolean;
  accorder: boolean;
  reprendre: boolean;
  refuser: boolean;
  clore: boolean;
}) {
  const { router } = useGeste();
  const { demander, fenetre } = useDemande();
  const [note, dire] = useNote();
  const [occupe, setOccupe] = useState(false);
  const [ouvert, setOuvert] = useState(false);
  // Le remboursement en cours de saisie : sa clé, le montant, le motif ; gardé après une issue inconnue (figé alors).
  const [remb, setRemb] = useState<{ cle: string; montant: string; motif: string; autre: string; reprise: boolean } | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  async function decider(geste: "accorder" | "reprendre" | "refuser" | "clore") {
    if (!f.demande) return;
    setOccupe(true);
    try {
      await envoyer(`${adresse(titulaire)}/remboursements/${encodeURIComponent(f.demande.id)}`, "POST", { geste });
      // La ligne est soldée : une saisie gardée sous sa clé ne vaut plus rien.
      setRemb(null);
      dire(geste === "refuser" ? TAC.demandeRefusee : geste === "clore" ? TAC.clos : TAC.remboursementFait);
    } catch (e) {
      dire(refusDe(e).erreur, false);
    } finally {
      setOccupe(false);
      router.refresh();
    }
  }

  const elements: GesteLigne[] = [];
  const separer = () => elements.length > 0 && elements.push("separation");
  if (f.url) elements.push({ texte: TAC.voirLaFacture, icone: "facture", faire: () => window.open(f.url!, "_blank", "noopener,noreferrer") });
  if (rembourser && f.reste > 0 && !f.demande)
    elements.push({
      texte: TAC.rembourser,
      icone: "argent",
      faire: () => {
        setErreur(null);
        // Une saisie figée garde sa clé : après une réponse perdue, la renvoyer rend le remboursement déjà fait, jamais un second.
        if (!remb) setRemb({ cle: crypto.randomUUID(), montant: montantTape(f.reste), motif: "", autre: "", reprise: false });
        setOuvert(true);
      },
    });
  const geste = f.demande?.etat === "en_cours" ? "reprendre" : "accorder";
  if (f.demande && (geste === "reprendre" ? reprendre : accorder)) {
    const somme = prix(f.demande.montant, f.demande.devise);
    elements.push({ texte: TAC.rembourser, icone: "argent", faire: () => demander(TAC.accorderTitre(somme), TAC.rembourser, () => void decider(geste)) });
  }
  if (f.demande?.etat === "attente" && refuser) {
    const somme = prix(f.demande.montant, f.demande.devise);
    separer();
    elements.push({ texte: TAC.refuserDemande, icone: "interdit", rouge: true, faire: () => demander(TAC.refuserTitre(somme), TAC.refuser, () => void decider("refuser")) });
  }
  if (f.demande?.etat === "en_cours" && clore) {
    const somme = prix(f.demande.montant, f.demande.devise);
    separer();
    elements.push({ texte: TAC.clore, icone: "fermer", rouge: true, faire: () => demander(TAC.cloreTitre(somme), TAC.clore, () => void decider("clore")) });
  }

  const montant = remb ? lireMontant(remb.montant) : null;
  const motif = remb ? (remb.motif === TAC.autre ? remb.autre.trim() : remb.motif) : "";
  // Une saisie figée se renvoie telle quelle, même au-delà du reste relu (elle a peut-être déjà été rendue) : le serveur tranche.
  const pret = !!remb && !!montant && (remb.reprise || montant <= f.reste) && !!motif;
  async function confirmer(e: React.FormEvent) {
    e.preventDefault();
    if (!remb || !pret || envoi) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const r = await envoyer<{ fait: boolean }>(`${adresse(titulaire)}/rembourser`, "POST", { facture: f.id, montant: remb.montant, motif: remb.motif, autre: remb.autre, cle: remb.cle });
      setOuvert(false);
      setRemb(null);
      dire(r?.fait ? TAC.remboursementFait : TAC.demandeEnvoyee);
    } catch (x) {
      setErreur(refusDe(x).erreur);
      // Refusé net : rien n'est fait, le prochain essai prend une autre clé ; sinon la même, montant et motif figés.
      setRemb(refusNet(x) ? { ...remb, cle: crypto.randomUUID(), reprise: false } : { ...remb, reprise: true });
    } finally {
      setEnvoi(false);
      router.refresh();
    }
  }

  if (!elements.length) return null;
  return (
    <div className="flex flex-col items-end gap-1">
      {/* Pendant un accord ou une reprise, le « … » s'efface : aucun second geste sur la même ligne. */}
      {occupe ? <span aria-busy="true" className="grid size-9 place-items-center text-faint">…</span> : <MenuLigne nom={TAC.gestesFacture(f.date)} gestes={elements} />}
      <Note m={note} />
      <Fenetre ouvert={ouvert && !!remb} onFermer={() => setOuvert(false)} titre={TAC.rembourserTitre(f.date)} fige={envoi}>
        {remb && (
          <form onSubmit={confirmer} className="flex flex-col gap-5">
            <label className="flex flex-col gap-1.5">
              <span className={ETIQUETTE}>{TAC.montant}</span>
              <span className="relative">
                <input
                  inputMode="decimal"
                  autoComplete="off"
                  readOnly={remb.reprise}
                  value={remb.montant}
                  onChange={(x) => setRemb({ ...remb, montant: x.target.value })}
                  className={CHAMP + " pr-14 tabular-nums"}
                />
                <span aria-hidden className="pointer-events-none absolute top-0 right-3.5 text-[14px] leading-10 text-muted-ink">{f.devise === "chf" ? "CHF" : "€"}</span>
              </span>
            </label>
            <div className="flex flex-col gap-1.5">
              <span aria-hidden className={ETIQUETTE}>{TAC.motif}</span>
              <Pilules
                nom={TAC.motif}
                valeurs={TAC.motifs.map((m) => ({ id: m, nom: m, eteint: remb.reprise && m !== remb.motif }))}
                valeur={remb.motif}
                onChoix={(m) => !remb.reprise && setRemb({ ...remb, motif: m })}
              />
            </div>
            {remb.motif === TAC.autre && (
              <input aria-label={TAC.motif} placeholder={TAC.motif} value={remb.autre} readOnly={remb.reprise} maxLength={200} autoComplete="off" onChange={(x) => setRemb({ ...remb, autre: x.target.value })} className={CHAMP} />
            )}
            <ErreursChamps erreur={erreur} />
            <Bas onAnnuler={() => setOuvert(false)} bouton={montant && f.rembourse + montant > SEUIL_ACCORD ? TAC.demanderAThomas : TAC.rembourser} pret={pret} envoi={envoi} />
          </form>
        )}
      </Fenetre>
      {fenetre}
    </div>
  );
}
