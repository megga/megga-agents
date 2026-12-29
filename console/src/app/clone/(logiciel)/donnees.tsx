"use client";

import { useState } from "react";
import { enteteCompte } from "@/components/clone/compte-onglet";
import { Erreur } from "@/components/clone/erreur";
import { ActionsFenetre, BOUTON, BOUTON2_FEN, Fenetre } from "@/components/clone/fenetre";
import { flechesRadio } from "@/components/clone/glisse";
import { IconeClone } from "@/components/clone/icones";
import { LienReglages } from "@/components/clone/reglages";
import { direRefus, RAISONS, useSuppression } from "@/components/clone/suppression";
import { FenetrePreuve } from "@/components/compte/preuve";
import { TS } from "@/lib/admin/textes-securite";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";

// Mes données (lot C1.4c) : télécharger tout ce que le clone garde, ou supprimer le compte. Télécharger se confirme, puis
// attend la preuve d'identité, comme toute modification du compte (lot 4 de l'audit, B4) : la clé d'accès, le code de
// l'application ou un code de secours, ou un code reçu par e-mail pour un compte sans l'une ni l'autre ; jamais le mot de
// passe, qu'un compte né de Google, Microsoft ou Apple n'a pas. Supprimer (parcours de Julien du 27.11.2026) : pourquoi (un
// choix, « Autre » en dernier, et des précisions facultatives), la confirmation, puis l'identité au plancher : la clé d'accès
// ou le code de l'application (FenetrePreuve, jamais un code de secours), ou un code reçu par e-mail pour un compte qui n'a
// ni l'une ni l'autre. Fermer la preuve ramène à la confirmation. Un compte qui a une place en cours dans une entreprise
// ne supprime que son clone (décision de Julien du 22.12.2026) : la question le dit, puis la personne arrive dans l'espace de son
// entreprise. Les fenêtres s'ouvrent depuis le menu (menu.tsx).

export type GesteDonnees = "telecharger" | "effacer";

export function FenetresDonnees({ geste, fermer: fermerMenu, facteurs, arrete = null, cloneSeul = false }: {
  geste: GesteDonnees | null;
  fermer: () => void;
  facteurs: Facteurs;
  /** Ce qui s'arrête avec le compte (lot 3 de l'audit) : l'essai ou l'abonnement, sous la confirmation ; rien sans abonnement. */
  arrete?: string | null;
  /** Le compte a une place en cours dans une entreprise : le clone seul se supprime, le compte reste. */
  cloneSeul?: boolean;
}) {
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [etape, setEtape] = useState<"raison" | "confirmer">("raison");
  // La fenêtre de la preuve, et le geste qui l'attend.
  const [preuve, setPreuve] = useState<GesteDonnees | null>(null);
  const fort = facteurs.cle || facteurs.code;
  const pourquoi = cloneSeul ? TC.pourquoiSupprimerClone : TC.pourquoiPartir;
  const fermer = () => {
    fermerMenu();
    setErreur(null);
    setEtape("raison");
    suppression.oublier();
    setPreuve(null);
  };
  const suppression = useSuppression({ cloneSeul, demanderPreuve: () => setPreuve("effacer"), partir: fermer });
  const { raison, setRaison, precisions, setPrecisions } = suppression;

  async function telecharger(e?: React.FormEvent) {
    e?.preventDefault();
    setEnvoi(true);
    setErreur(null);
    const r = await fetch("/api/clone/export", { method: "POST", headers: { "content-type": "application/json", ...enteteCompte() }, body: "{}" }).catch(() => null);
    setEnvoi(false);
    // Sans preuve récente : « Confirmez votre identité », puis le téléchargement repart de lui-même.
    if (!r?.ok) {
      const refus = await direRefus(r);
      return "preuve" in refus ? setPreuve("telecharger") : setErreur(refus.erreur);
    }
    const url = URL.createObjectURL(await r.blob());
    const lien = Object.assign(document.createElement("a"), { href: url, download: "mon-clone.json" });
    document.body.append(lien);
    lien.click();
    lien.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    fermer();
  }

  return (
    <>
      <Fenetre ouvert={geste === "telecharger" && preuve === null} fermer={fermer} titre={TC.telechargerConfirmer}>
        <form onSubmit={telecharger} className="flex flex-col gap-[22px]">
          <Erreur texte={erreur} />
          <ActionsFenetre>
            <button type="button" className={BOUTON2_FEN} onClick={fermer}>{TC.annuler}</button>
            <button type="submit" disabled={envoi} className={BOUTON}>{TC.telechargerBouton}</button>
          </ActionsFenetre>
        </form>
      </Fenetre>

      <FenetrePreuve facteurs={facteurs} ouvert={geste === "telecharger" && preuve === "telecharger"} fermer={() => setPreuve(null)} fait={() => telecharger()} parCourriel />

      <Fenetre ouvert={geste === "effacer" && etape === "raison"} fermer={fermer} titre={pourquoi} large>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (raison) setEtape("confirmer");
          }}
          className="flex flex-col gap-4"
        >
          <div
            role="radiogroup"
            aria-label={pourquoi}
            className="-mx-1.5 flex max-h-[320px] flex-col gap-0.5 overflow-y-auto px-1.5"
            onKeyDown={(e) => flechesRadio(e, RAISONS.map(([id]) => id), RAISONS.findIndex(([id]) => id === raison), setRaison)}
          >
            {RAISONS.map(([id, texte]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={raison === id}
                tabIndex={id === (raison ?? RAISONS[0][0]) ? 0 : -1}
                onClick={() => setRaison(id)}
                className={`flex min-h-[42px] flex-none items-center justify-between gap-3 rounded-xl px-3.5 text-left text-[14.5px] text-c-texte ${raison === id ? "bg-c-choisi font-medium" : "hover:bg-c-survol"}`}
              >
                {texte}
                <IconeClone nom="coche" className={`size-[18px] transition-opacity ${raison === id ? "opacity-100" : "opacity-0"}`} />
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="supprimer-precisions" className="text-[13px] leading-[18px] font-medium text-c-texte-2">{TC.precisions}</label>
            <textarea
              id="supprimer-precisions"
              value={precisions}
              maxLength={2000}
              onChange={(e) => setPrecisions(e.target.value)}
              className="max-h-40 min-h-[88px] resize-none rounded-xl border-0 bg-c-creux px-3.5 py-3 text-[14px] leading-[21px] text-c-texte outline-none placeholder:text-c-texte-3 focus-visible:shadow-[inset_0_0_0_var(--fin)_var(--c-texte-3)]"
            />
          </div>
          <ActionsFenetre>
            <button type="button" className={BOUTON2_FEN} onClick={fermer}>{TC.annuler}</button>
            <button type="submit" disabled={!raison} className={BOUTON}>{TC.continuer}</button>
          </ActionsFenetre>
        </form>
      </Fenetre>

      <Fenetre ouvert={geste === "effacer" && etape === "confirmer" && preuve === null} fermer={fermer} titre={cloneSeul ? TC.supprimerCloneConfirmer : TC.supprimerConfirmer} sous={arrete}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void suppression.supprimer();
          }}
          className="flex flex-col gap-[22px]"
        >
          <Erreur texte={suppression.erreur} />
          <ActionsFenetre>
            <button type="button" className={BOUTON2_FEN} onClick={fermer}>{TC.annuler}</button>
            <button type="submit" disabled={suppression.envoi} className={BOUTON}>{TC.supprimerBouton}</button>
          </ActionsFenetre>
        </form>
      </Fenetre>

      <FenetrePreuve
        facteurs={facteurs}
        ouvert={geste === "effacer" && preuve === "effacer"}
        fermer={() => setPreuve(null)}
        fait={async () => void (await suppression.supprimer())}
        secours={false}
        parCourriel={!fort}
        sansFacteur={
          <>
            {TS.sansFacteur}{" "}
            {/* Tout se ferme en partant (la preuve et la suppression) : Next garde la section quittée, cachée, et ses fenêtres
                resteraient devant. */}
            <LienReglages href="/clone/reglages/compte" className="font-medium text-c-texte hover:underline" onClick={fermer}>
              {TC.sectionsReglages.compte}
            </LienReglages>
          </>
        }
      />
    </>
  );
}
