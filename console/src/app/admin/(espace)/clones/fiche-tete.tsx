"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { envoyer } from "@/components/admin/envoyer";
import { EtatPlein } from "@/components/admin/dossiers";
import { Icone } from "@/components/admin/icones";
import { useNote } from "@/components/admin/note";
import { MenuLigne, type GesteLigne } from "@/components/admin/pieces";
import type { EtatClone } from "@/lib/admin/clones";
import { TA } from "@/lib/admin/textes";
import { TCA } from "@/lib/admin/textes-clones";
import { TKE } from "@/lib/admin/textes-clones-ecran";
import { TS } from "@/lib/admin/textes-securite";
import { fermerDossier } from "./ecran";
import { Visage } from "./grille";
import { FenetreQuestion, type Question } from "./question";

// La tête du dossier d'un clone (toile, .ko-dtete.kk-fiche) : le visage (les initiales de l'adresse), l'e-mail en titre, ses
// puces (le pays, le forfait, l'état : coupé par MEGGA, actif ou inactif ; la relance demandée), le « … » des gestes et la
// croix qui ferme. Les gestes, chacun derrière sa question : relancer (à deux : demander, puis une autre personne confirme),
// déconnecter partout, retirer la double authentification, suspendre (avec un motif) ou réactiver, couper, supprimer le compte
// (la fiche se ferme ensuite : le clone n'est plus). Chacun est borné
// par son droit côté serveur (clones.gerer, comptes.gerer) ; la page relue dit le nouvel état, le toast le geste fait.

export type CompteDuClone = { id: string; suspendu: boolean; sessions: number; deuxFacteurs: boolean; main: boolean; supprimer: boolean };

export function TeteFiche({ titulaire, courriel, pays, forfait, etat, relance, gerer, compte }: {
  titulaire: string;
  courriel: string | null;
  pays: string | null;
  forfait: string | null;
  /** null : la porte n'a pas rendu la fiche (l'état ne se sait pas). */
  etat: EtatClone | null;
  /** Une relance demandée : par qui (« vous » ou son nom), et si c'est par soi. */
  relance: { qui: string; parMoi: boolean } | null;
  /** clones.gerer : couper, relancer. */
  gerer: boolean;
  /** Les gestes sur le compte du titulaire (comptes.gerer), null sans compte ou sans geste permis. */
  compte: CompteDuClone | null;
}) {
  const router = useRouter();
  const dire = useNote();
  const [question, setQuestion] = useState<Question | null>(null);
  const nom = courriel ?? titulaire;
  const clone = `/api/admin/clones/${encodeURIComponent(titulaire)}`;
  const fait = (texte: string | null) => {
    router.refresh();
    if (texte) dire(texte);
  };

  const gestes: GesteLigne[] = [];
  if (gerer && etat === "coupe" && !relance?.parMoi) {
    const confirmer = !!relance;
    gestes.push({
      texte: TCA.relancer,
      icone: "relancer",
      faire: () =>
        setQuestion(
          confirmer
            ? {
                titre: TCA.confirmerRelanceTitre,
                apercu: TCA.confirmerRelanceEffet,
                oui: TCA.confirmerRelance,
                faire: async () => {
                  await envoyer(`${clone}/relancer`, "POST", { geste: "confirmer" });
                  fait(null);
                },
              }
            : {
                titre: TCA.relancerTitre,
                apercu: TCA.relancerEffet,
                oui: TCA.relancer,
                faire: async () => {
                  await envoyer(`${clone}/relancer`, "POST", { geste: "demander" });
                  fait(TKE.relanceDemandee);
                },
              },
        ),
    });
  }
  if (compte) {
    const adresse = `/api/admin/comptes/${encodeURIComponent(compte.id)}`;
    /** Un geste sur le compte : un avertissement rendu par la route remplace le toast de la réussite. */
    const agir = async (url: string, methode: "POST" | "DELETE", corps: unknown, texte: string) => {
      const r = await envoyer<{ avertissement?: unknown }>(url, methode, corps);
      fait(typeof r?.avertissement === "string" ? r.avertissement : texte);
    };
    if (compte.main && compte.sessions > 0)
      gestes.push({
        texte: TA.deconnecterPartout,
        icone: "sortir",
        faire: () =>
          setQuestion({ titre: TKE.deconnecterTitre(nom), oui: TKE.deconnecter, faire: () => agir(`${adresse}/sessions`, "DELETE", undefined, TKE.deconnecte(nom)) }),
      });
    if (compte.deuxFacteurs)
      gestes.push({
        texte: TS.retirerDoubleAuthentification,
        icone: "bouclier",
        faire: () =>
          setQuestion({ titre: TS.retirerPour(nom), oui: TS.retirer, faire: () => agir(`${adresse}/double-authentification`, "DELETE", undefined, TKE.doubleRetiree) }),
      });
    if (compte.main)
      gestes.push(
        compte.suspendu
          ? {
              texte: TA.reactiver,
              icone: "cerclePause",
              rouge: true,
              faire: () => setQuestion({ titre: TKE.reactiverTitre(nom), oui: TA.reactiver, faire: () => agir(`${adresse}/suspension`, "DELETE", undefined, TKE.reactive(nom)) }),
            }
          : {
              texte: TA.suspendre,
              icone: "cerclePause",
              rouge: true,
              faire: () =>
                setQuestion({ titre: TKE.suspendreTitre(nom), oui: TA.suspendre, motif: true, faire: (motif) => agir(`${adresse}/suspension`, "POST", { motif }, TKE.suspendu(nom)) }),
            },
      );
  }
  // Les gestes rouges qui défont le clone (couper, supprimer le compte), après une séparation.
  if (gestes.length && ((gerer && etat && etat !== "coupe") || compte?.supprimer)) gestes.push("separation");
  if (gerer && etat && etat !== "coupe") {
    gestes.push({
      texte: TCA.couper,
      icone: "alimentation",
      rouge: true,
      faire: () =>
        setQuestion({
          titre: TCA.couperTitre,
          apercu: TCA.couperEffet,
          oui: TCA.couper,
          faire: async () => {
            await envoyer(`${clone}/couper`, "POST", {});
            fait(TCA.coupe);
          },
        }),
    });
  }
  if (compte?.supprimer)
    gestes.push({
      texte: TA.supprimerCompte,
      icone: "corbeille",
      rouge: true,
      faire: () =>
        setQuestion({
          titre: TA.supprimerCompteTitre(nom),
          apercu: TA.effetSupprimerCompte,
          oui: TA.supprimer,
          faire: async () => {
            await envoyer(`${clone}/supprimer`, "POST", {});
            fermerDossier();
            fait(TA.compteSupprime);
          },
        }),
    });

  return (
    <header className="kk-dtete">
      <Visage courriel={courriel} />
      <div className="txt">
        <h2>{nom}</h2>
        {(pays || forfait || etat || relance) && (
          <div className="kk-puces">
            {pays && <span className="kk-puce">{pays}</span>}
            {forfait && <span className="kk-forf">{TKE.forfaitDe(forfait)}</span>}
            {etat === "coupe" ? (
              <EtatPlein ton="souci">
                <Icone nom="alimentation" className="ko-ic" />
                {TCA.coupe}
              </EtatPlein>
            ) : etat ? (
              <EtatPlein ton={etat === "actif" ? "bon" : "silence"}>{etat === "actif" ? TCA.actif : TKE.inactif}</EtatPlein>
            ) : null}
            {relance && <span className="kk-puce">{TCA.demandeePar(relance.qui)}</span>}
          </div>
        )}
      </div>
      <div className="actions">
        {gestes.length > 0 && <MenuLigne nom={TA.plusDeGestes} gestes={gestes} />}
        <button type="button" className="ko-rond kk-fermer" aria-label={TA.fermerDossier} onClick={fermerDossier}>
          <Icone nom="fermer" className="size-[16px]" />
        </button>
      </div>
      <FenetreQuestion question={question} onFermer={() => setQuestion(null)} />
    </header>
  );
}
