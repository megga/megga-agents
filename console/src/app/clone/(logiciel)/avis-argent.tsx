"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { enteteCompte } from "@/components/clone/compte-onglet";
import { BOUTON } from "@/components/clone/styles";
import { FenetrePreuve } from "@/components/compte/preuve";
import { type Avis, adresseStripe, centimesDuCredit, type Paiement, prix } from "@/lib/clone-paiement";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { Confirmer, OCCUPE } from "./gestes";
import { dateDuJour, Fleche, lireFuseau, rien } from "./reglages/forfait";

const A = TC.attente;
const F = TC.forfait;
const FORFAIT = "/clone/reglages/forfait";
/** Forfait et crédits, la fenêtre d'achat ouverte (toile, Reglages-forfait-acheter). */
const ACHAT = `${FORFAIT}?acheter=1`;

/** Les 20 % écartés pour cette période (le bouton de fermeture), dans ce navigateur. */
const cleVingt = (fin: number | null) => `megga-avis-vingt-${fin ?? "periode"}`;
function lireEcarte(cle: string): boolean {
  try {
    return localStorage.getItem(cle) === "1";
  } catch {
    return false;
  }
}

/** Un geste de l'argent, au nom du compte de l'onglet : son statut (0 sans réponse) et son corps. */
async function poster(geste: string, corps: unknown): Promise<{ statut: number; c: Record<string, unknown> }> {
  const r = await fetch(`/api/clone/paiement/${geste}`, { method: "POST", headers: { "content-type": "application/json", ...enteteCompte() }, body: JSON.stringify(corps) }).catch(() => null);
  return { statut: r?.status ?? 0, c: ((await r?.json().catch(() => null)) ?? {}) as Record<string, unknown> };
}

/**
 * L'avis de l'argent en tête de la conversation (lot 3 de l'audit, 3.5 ; toile, Main, .avis) : ce qui se passe, et le geste
 * qui va avec. Payer (la facture de Stripe), commencer maintenant et continuer à l'usage se font ici, confirmés, avec la preuve
 * d'identité quand la porte la demande ; acheter des crédits, changer le plafond et choisir une offre mènent à Forfait et
 * crédits. Les 20 % se ferment, pour la période.
 */
export function AvisArgent({ avis, paiement: p, nom, facteurs }: { avis: Avis; paiement: Paiement; nom: string; facteurs: Facteurs }) {
  const router = useRouter();
  const [fuseau, anneeEnCours = null] = useSyncExternalStore(rien, lireFuseau, () => "UTC").split("|");
  const date = (ms: number | null) => (ms ? dateDuJour(ms, fuseau, anneeEnCours) : null);
  const cle = cleVingt(avis.genre === "vingt" ? avis.fin : null);
  const ecarteGarde = useSyncExternalStore(rien, () => lireEcarte(cle), () => false);
  const [ecarte, setEcarte] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  const [confirmer, setConfirmer] = useState<"maintenant" | "usage" | null>(null);
  const [preuve, setPreuve] = useState<{ facteurs: Facteurs; refaire: () => Promise<void> } | null>(null);

  const offre = p.offre;
  const montant = offre ? prix(p.prix[offre][p.rythme ?? "mois"], p.devise) : "";
  const nomOffre = offre ? TC.essai.noms[offre] : "";

  /** Un geste : la preuve demandée une fois puis le geste repart, l'écran relu sur un refus de l'état, la phrase sinon. */
  async function geste(nomGeste: "facture" | "maintenant" | "usage", corps: Record<string, unknown>, apresPreuve = false): Promise<void> {
    if (occupe && !apresPreuve) return;
    setSouci(null);
    setOccupe(true);
    const { statut, c } = await poster(nomGeste, corps);
    if (statut === 200 && nomGeste === "facture") {
      const url = adresseStripe(c.url);
      if (url) return window.location.assign(url);
    }
    setOccupe(false);
    if (statut === 200) return router.refresh();
    if (statut === 401) return window.location.reload();
    if (statut === 403 && c.preuve === true && !apresPreuve) {
      const f = c.facteurs as Partial<Facteurs> | undefined;
      return setPreuve({ facteurs: f && typeof f.cle === "boolean" && typeof f.code === "boolean" ? { cle: f.cle, code: f.code } : facteurs, refaire: () => geste(nomGeste, corps, true) });
    }
    // Plus de facture à payer, ou l'abonnement a changé : Forfait et crédits dit où il en est.
    if (statut === 409) return nomGeste === "facture" ? router.push(FORFAIT) : router.refresh();
    setSouci(typeof c.erreur === "string" ? c.erreur : TC.erreurGenerale);
  }

  type Bouton = { libelle: string; agir?: () => void; vers?: string; externe?: boolean };
  let texte = "";
  let second: string | null = null;
  // Acheter : un abonné à jour seulement (la porte le refuse en impayé et en pause).
  const achat = p.etat === "actif" && p.paquets.length > 0 && p.prixCredit !== null ? ACHAT : null;
  let bouton: Bouton | null = null;
  const continuer: Bouton | null = p.usage.actif || p.prixCredit === null || !p.plafonds.length ? null : { libelle: F.continuerUsage, agir: () => setConfirmer("usage") };
  switch (avis.genre) {
    case "vingt":
      texte = A.vingt(String(avis.reste), date(avis.fin) ?? "");
      second = achat;
      bouton = continuer;
      break;
    case "credits":
      texte = A.credits(date(avis.fin));
      second = achat;
      bouton = continuer;
      break;
    case "plafond":
      texte = A.plafond(avis.plafond === null ? null : prix(avis.plafond, p.devise));
      second = achat;
      bouton = { libelle: A.changerPlafond, vers: FORFAIT };
      break;
    case "essai":
      texte = A.essai(p.essai.credits);
      bouton = offre ? { libelle: F.commencerMaintenant, agir: () => setConfirmer("maintenant") } : null;
      break;
    case "impaye":
      texte = A.impaye(montant, date(avis.le));
      bouton = { libelle: F.payer, externe: true, agir: () => void geste("facture", {}) };
      break;
    case "pause":
      texte = A.pause(nom, montant, date(avis.le));
      bouton = { libelle: F.payer, externe: true, agir: () => void geste("facture", {}) };
      break;
    case "abonnement":
      texte = A.abonnement;
      bouton = { libelle: A.choisirOffre, vers: FORFAIT };
      break;
  }
  if (avis.genre === "vingt" && (ecarte || ecarteGarde || !avis.fin)) return null;
  const plafondDit = p.usage.plafond === null ? null : prix(p.usage.plafond, p.devise);

  return (
    <div className="flex-none px-6 pt-3 @max-[700px]:px-4" data-testid="avis-argent">
      <div role="status" className="mx-auto flex max-w-[720px] flex-wrap items-center gap-x-3.5 gap-y-2 rounded-2xl bg-c-souci py-3 pr-3 pl-[18px] text-c-texte">
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className="size-[22px] flex-none text-c-avis">
          <path d="M2.723,18.167H2.684a2.828,2.828,0,0,1-2.476-3.89L7.529,1.45a2.83,2.83,0,0,1,4.946.009l7.273,12.728A2.872,2.872,0,0,1,20,15.194a2.829,2.829,0,0,1-2.681,2.972H2.723Z" transform="translate(2 3.001)" opacity="0.4" />
          <path d="M0,7.124A.875.875,0,1,1,.875,8,.879.879,0,0,1,0,7.124ZM0,3.7V.875a.875.875,0,0,1,1.75,0V3.7A.875.875,0,1,1,0,3.7Z" transform="translate(11.125 9.146)" />
        </svg>
        <p className="m-0 min-w-0 flex-1 text-[14.5px] leading-[21px]">{souci ?? texte}</p>
        {second && (
          <Link href={second} className="inline-flex h-9 flex-none items-center px-1.5 text-[14px] font-medium whitespace-nowrap text-c-texte-2 no-underline hover:text-c-texte">
            {F.acheterDesCredits}
          </Link>
        )}
        {bouton?.vers ? (
          <Link href={bouton.vers} className={`${BOUTON} inline-flex flex-none items-center no-underline`}>
            {bouton.libelle}
          </Link>
        ) : bouton ? (
          <button type="button" aria-disabled={occupe} onClick={() => !occupe && bouton.agir?.()} className={`${BOUTON} inline-flex flex-none items-center gap-1.5 ${OCCUPE}`}>
            {bouton.libelle}
            {bouton.externe && <Fleche />}
          </button>
        ) : null}
        {avis.genre === "vingt" && (
          <button
            type="button"
            aria-label={A.fermer}
            onClick={() => {
              setEcarte(true);
              try {
                localStorage.setItem(cle, "1");
              } catch {
                // le stockage refusé : fermé pour cette page
              }
            }}
            className="-ml-1.5 grid size-8 flex-none place-items-center rounded-[10px] text-c-texte-2 hover:text-c-texte"
          >
            <svg viewBox="0 0 24 24" aria-hidden className="size-4">
              <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
        )}
      </div>
      {offre && (
        <Confirmer
          question={F.commencerConfirmer(nomOffre, montant)}
          action={F.payerMontant(montant)}
          ouvert={confirmer === "maintenant"}
          fermer={() => setConfirmer(null)}
          faire={() => geste("maintenant", {})}
        />
      )}
      {p.prixCredit !== null && (
        <Confirmer
          question={F.usageConfirmer(centimesDuCredit(p.prixCredit), plafondDit)}
          action={TC.continuer}
          ouvert={confirmer === "usage"}
          fermer={() => setConfirmer(null)}
          faire={() => geste("usage", { actif: true })}
        />
      )}
      <FenetrePreuve
        facteurs={preuve?.facteurs ?? facteurs}
        ouvert={preuve !== null}
        fermer={() => setPreuve(null)}
        fait={async () => {
          const f = preuve?.refaire;
          setPreuve(null);
          await f?.();
        }}
        secours={false}
        parCourriel
      />
    </div>
  );
}
