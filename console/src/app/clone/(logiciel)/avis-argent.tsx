"use client";

import { estConversation } from "@/lib/clone-agents";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AvisHorsLigne } from "@/components/clone/etats";
import { BOUTON } from "@/components/clone/styles";
import { FenetrePreuve } from "@/components/compte/preuve";
import { type Avis, adresseStripe, centimesDuCredit, type Paiement, prix } from "@/lib/clone-paiement";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { dateDuJour, droits, Fleche, lireFuseau, nombre, poster, rien } from "./argent-commun";
import { Confirmer, lireJson, OCCUPE } from "./gestes";

const A = TC.attente;
const F = TC.forfait;
const FORFAIT = "/clone/reglages/forfait";
/** Forfait et crédits, la fenêtre d'achat ouverte (toile, Reglages-forfait-acheter). */
const ACHAT = `${FORFAIT}?acheter=1`;
/** Faute des facteurs du compte (la page ne les lit pas), la fenêtre de la preuve prend ceux que la route rend avec le refus. */
const SANS_FACTEURS: Facteurs = { cle: false, code: false };

/** Les 20 % écartés pour cette période (le bouton de fermeture), dans ce navigateur. */
const cleVingt = (fin: number | null) => `megga-avis-vingt-${fin ?? "periode"}`;
function lireEcarte(cle: string): boolean {
  try {
    return localStorage.getItem(cle) === "1";
  } catch {
    return false;
  }
}

/**
 * L'avis de l'argent en tête de la conversation (lot 3 de l'audit, 3.5 ; toile, Main, .avis) : ce qui se passe, et le geste
 * qui va avec, seulement s'il est permis (les mêmes droits que Forfait et crédits). Payer (la facture de Stripe), commencer
 * maintenant et continuer à l'usage se font ici, confirmés après une relecture de l'abonnement (un prix changé ailleurs), avec
 * la preuve d'identité quand la porte la demande ; acheter des crédits, changer le plafond et choisir une offre mènent à
 * Forfait et crédits. Revenu des Réglages ou de Stripe, l'écran se relit (un achat, l'usage allumé débloquent la saisie).
 */
export function AvisArgent({ avis, paiement, nom }: { avis: Avis; paiement: Paiement; nom: string }) {
  const router = useRouter();
  const chemin = usePathname();
  // L'abonnement relu avant une confirmation ; celui de la page dès qu'elle le relit elle-même (jamais un ancien).
  const [relu, setRelu] = useState<{ de: Paiement; v: Paiement } | null>(null);
  const p = relu && relu.de === paiement ? relu.v : paiement;
  const [fuseau, anneeEnCours = null] = useSyncExternalStore(rien, lireFuseau, () => "UTC").split("|");
  const date = (ms: number | null) => (ms ? dateDuJour(ms, fuseau, anneeEnCours) : null);
  const cle = cleVingt(avis.genre === "vingt" ? avis.fin : null);
  const ecarteGarde = useSyncExternalStore(rien, () => lireEcarte(cle), () => false);
  const [ecarte, setEcarte] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  const [confirmer, setConfirmer] = useState<"maintenant" | "usage" | null>(null);
  const [preuve, setPreuve] = useState<{ facteurs: Facteurs; refaire: () => Promise<void> } | null>(null);

  // Revenu à la conversation depuis les Réglages (un achat, l'usage allumé, un plafond changé) : l'écran se relit.
  const dernier = useRef(chemin);
  useEffect(() => {
    if (dernier.current === chemin) return;
    dernier.current = chemin;
    if (estConversation(chemin)) router.refresh();
  }, [chemin, router]);
  // Revenu de Stripe par « Retour » (la page reprise du cache) : le bouton se rallume, l'écran se relit.
  useEffect(() => {
    const reprise = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      setOccupe(false);
      router.refresh();
    };
    window.addEventListener("pageshow", reprise);
    return () => window.removeEventListener("pageshow", reprise);
  }, [router]);

  const offre = p.offre;
  const montant = offre ? prix(p.prix[offre][p.rythme ?? "mois"], p.devise) : "";
  const d = droits(p);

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
      return setPreuve({ facteurs: f && typeof f.cle === "boolean" && typeof f.code === "boolean" ? { cle: f.cle, code: f.code } : SANS_FACTEURS, refaire: () => geste(nomGeste, corps, true) });
    }
    // Plus de facture à payer, ou l'abonnement a changé : Forfait et crédits dit où il en est.
    if (statut === 409) return nomGeste === "facture" ? router.push(FORFAIT) : router.refresh();
    setSouci(typeof c.erreur === "string" ? c.erreur : TC.erreurGenerale);
  }

  /** Ouvrir une confirmation qui fait payer : l'abonnement relu d'abord, et seulement si le geste est encore permis. */
  async function confirmerApresRelecture(quoi: "maintenant" | "usage"): Promise<void> {
    if (occupe) return;
    setOccupe(true);
    const q = (await lireJson<Paiement>("/api/clone/paiement")) ?? p;
    setOccupe(false);
    setRelu({ de: paiement, v: q });
    const dq = droits(q);
    if (quoi === "maintenant" ? dq.essaiEpuise : dq.peutUsage && q.etat === "actif" && !q.usage.actif) setConfirmer(quoi);
    else router.refresh();
  }

  type Bouton = { libelle: string; agir?: () => void; vers?: string; externe?: boolean };
  let texte = "";
  let second: string | null = null;
  let bouton: Bouton | null = null;
  // Acheter : un abonné à jour ; continuer à l'usage : un abonné à jour, l'usage éteint (sinon il ne débloque rien).
  const achat = d.peutAcheter ? ACHAT : null;
  const continuer: Bouton | null = d.peutUsage && p.etat === "actif" && !p.usage.actif ? { libelle: F.continuerUsage, agir: () => void confirmerApresRelecture("usage") } : null;
  const payer: Bouton = { libelle: F.payer, externe: true, agir: () => void geste("facture", {}) };
  switch (avis.genre) {
    case "vingt":
      texte = A.vingt(avis.reste, nombre(avis.reste), date(avis.fin) ?? "");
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
      bouton = d.essaiEpuise && offre ? { libelle: F.commencerMaintenant, agir: () => void confirmerApresRelecture("maintenant") } : null;
      break;
    case "impaye":
      texte = A.impaye(montant, date(avis.le));
      bouton = payer;
      break;
    case "pause":
      texte = A.pause(nom, montant, date(avis.le));
      bouton = payer;
      break;
    case "abonnement":
      texte = A.abonnement;
      bouton = { libelle: A.choisirOffre, vers: FORFAIT };
      break;
  }
  // Les 20 % écartés : la place revient à « Hors ligne », le seul avis qui vient après l'argent dans le bandeau unique.
  if (avis.genre === "vingt" && (ecarte || ecarteGarde || !avis.fin)) return <AvisHorsLigne />;
  const plafondDit = p.usage.plafond === null ? null : prix(p.usage.plafond, p.devise);

  return (
    <div className="flex-none px-6 pt-3 @max-[700px]:px-3 @max-[700px]:pt-2" data-testid="avis-argent">
      <div role="status" className="mx-auto flex max-w-[720px] flex-wrap items-center gap-x-3.5 gap-y-2 rounded-[16px] bg-c-souci py-3 pr-3 pl-[18px] text-c-texte @max-[700px]:gap-y-1.5 @max-[700px]:pr-2.5 @max-[700px]:pb-2.5 @max-[700px]:pl-3.5">
        {/* Le texte prend sa ligne quand la place manque ; le lien et le bouton se rangent alors à droite, dessous (la toile). */}
        <div className="flex min-w-0 flex-[1_1_260px] items-center gap-3.5">
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className="size-[22px] flex-none text-c-avis">
            <path d="M2.723,18.167H2.684a2.828,2.828,0,0,1-2.476-3.89L7.529,1.45a2.83,2.83,0,0,1,4.946.009l7.273,12.728A2.872,2.872,0,0,1,20,15.194a2.829,2.829,0,0,1-2.681,2.972H2.723Z" transform="translate(2 3.001)" opacity="0.4" />
            <path d="M0,7.124A.875.875,0,1,1,.875,8,.879.879,0,0,1,0,7.124ZM0,3.7V.875a.875.875,0,0,1,1.75,0V3.7A.875.875,0,1,1,0,3.7Z" transform="translate(11.125 9.146)" />
          </svg>
          <p className="m-0 min-w-0 flex-1 text-[14.5px] leading-[21px]">{souci ?? texte}</p>
        </div>
        {(second || bouton || avis.genre === "vingt") && (
          <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-x-3.5 gap-y-2 @max-[700px]:gap-y-1.5">
            {second && (
              <Link href={second} className="inline-flex h-9 flex-none items-center px-1.5 text-[14px] font-medium whitespace-nowrap text-c-texte-2 no-underline hover:text-c-texte">
                {F.acheterDesCredits}
              </Link>
            )}
            {bouton?.vers ? (
              <Link href={bouton.vers} className={`${BOUTON} inline-flex items-center no-underline`}>
                {bouton.libelle}
              </Link>
            ) : bouton ? (
              <button type="button" aria-disabled={occupe} onClick={() => !occupe && bouton.agir?.()} className={`${BOUTON} inline-flex items-center gap-1.5 ${OCCUPE}`}>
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
                className="-ml-1.5 grid size-8 flex-none place-items-center rounded-[10px] text-c-texte-2 hover:bg-[color-mix(in_srgb,var(--c-texte)_7%,var(--c-souci))] hover:text-c-texte"
              >
                <svg viewBox="0 0 24 24" aria-hidden className="size-4">
                  <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              </button>
            )}
          </div>
        )}
      </div>
      {offre && (
        <Confirmer
          question={F.commencerConfirmer(TC.essai.noms[offre], montant)}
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
        facteurs={preuve?.facteurs ?? SANS_FACTEURS}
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
