"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { enteteCompte } from "@/components/clone/compte-onglet";
import { Erreur } from "@/components/clone/erreur";
import { partirVersABientot } from "@/components/clone/a-bientot";
import { oublierSaisie } from "@/components/clone/etats";
import { ActionsFenetre, BOUTON, BOUTON2_FEN, Fenetre } from "@/components/clone/fenetre";
import { flechesRadio } from "@/components/clone/glisse";
import { IconeClone } from "@/components/clone/icones";
import { LienReglages } from "@/components/clone/reglages";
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

type Raison = keyof typeof TC.raisonsDepart;
const RAISONS = Object.entries(TC.raisonsDepart) as [Raison, string][];

export function FenetresDonnees({ geste, fermer: fermerMenu, facteurs, arrete = null, cloneSeul = false }: {
  geste: GesteDonnees | null;
  fermer: () => void;
  facteurs: Facteurs;
  /** Ce qui s'arrête avec le compte (lot 3 de l'audit) : l'essai ou l'abonnement, sous la confirmation ; rien sans abonnement. */
  arrete?: string | null;
  /** Le compte a une place en cours dans une entreprise : le clone seul se supprime, le compte reste. */
  cloneSeul?: boolean;
}) {
  const router = useRouter();
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  // Supprimer le compte : l'étape, la raison choisie, les précisions.
  const [etape, setEtape] = useState<"raison" | "confirmer">("raison");
  const [raison, setRaison] = useState<Raison | null>(null);
  const [precisions, setPrecisions] = useState("");
  // La fenêtre de la preuve, et le geste qui l'attend.
  const [preuve, setPreuve] = useState<GesteDonnees | null>(null);
  const fort = facteurs.cle || facteurs.code;
  const pourquoi = cloneSeul ? TC.pourquoiSupprimerClone : TC.pourquoiPartir;
  const fermer = () => {
    fermerMenu();
    setErreur(null);
    setEtape("raison");
    setRaison(null);
    setPrecisions("");
    setPreuve(null);
  };

  /** Le refus d'une route : la fenêtre de la preuve quand elle la demande, sinon la phrase dite. */
  async function refuse(r: Response | null, g: GesteDonnees) {
    const c = ((await r?.json().catch(() => null)) as { erreur?: string; preuve?: unknown } | null) ?? {};
    if (r?.status === 403 && c.preuve === true) return setPreuve(g);
    setErreur(c.erreur ?? TC.erreurGenerale);
  }

  async function telecharger(e?: React.FormEvent) {
    e?.preventDefault();
    setEnvoi(true);
    setErreur(null);
    const r = await fetch("/api/clone/export", { method: "POST", headers: { "content-type": "application/json", ...enteteCompte() }, body: "{}" }).catch(() => null);
    setEnvoi(false);
    // Sans preuve récente : « Confirmez votre identité », puis le téléchargement repart de lui-même.
    if (!r?.ok) return refuse(r, "telecharger");
    const url = URL.createObjectURL(await r.blob());
    const lien = Object.assign(document.createElement("a"), { href: url, download: "mon-clone.json" });
    document.body.append(lien);
    lien.click();
    lien.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    fermer();
  }

  async function supprimer(e?: React.FormEvent) {
    e?.preventDefault();
    if (!raison) return;
    setEnvoi(true);
    setErreur(null);
    const corps = { raison, precisions, ...(cloneSeul ? { cloneSeul } : {}) };
    const r = await fetch("/api/clone/effacer", { method: "POST", headers: { "content-type": "application/json", ...enteteCompte() }, body: JSON.stringify(corps) }).catch(() => null);
    setEnvoi(false);
    // La place n'est plus là : la page se relit, la question redevient celle du compte.
    if (r?.status === 409) router.refresh();
    // Le plancher : la clé d'accès ou le code de l'application, puis la suppression reprend d'elle-même.
    if (!r?.ok) return refuse(r, "effacer");
    // Le clone seul : la session reste, une vraie navigation mène à l'espace de l'entreprise.
    if (r.status === 200) {
      const { suite } = ((await r.json().catch(() => null)) as { suite?: string } | null) ?? {};
      oublierSaisie();
      fermer();
      window.location.replace(suite ?? "/");
      return;
    }
    // « À bientôt », comme la toile (Réglages, supprimer), par une vraie navigation : rien du compte effacé ne reste caché
    // dans la page (cacheComponents).
    oublierSaisie();
    fermer();
    await partirVersABientot();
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
                className={`flex min-h-[42px] flex-none items-center justify-between gap-3 rounded-xl px-3.5 text-left text-[14.5px] text-c-texte hover:bg-c-champ ${raison === id ? "bg-c-champ font-medium" : ""}`}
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
              className="max-h-40 min-h-[88px] resize-none rounded-xl border-0 bg-c-champ px-3.5 py-3 text-[14px] leading-[21px] text-c-texte outline-none placeholder:text-c-texte-3 focus-visible:shadow-[inset_0_0_0_var(--fin)_var(--c-texte-3)]"
            />
          </div>
          <ActionsFenetre>
            <button type="button" className={BOUTON2_FEN} onClick={fermer}>{TC.annuler}</button>
            <button type="submit" disabled={!raison} className={BOUTON}>{TC.continuer}</button>
          </ActionsFenetre>
        </form>
      </Fenetre>

      <Fenetre ouvert={geste === "effacer" && etape === "confirmer" && preuve === null} fermer={fermer} titre={cloneSeul ? TC.supprimerCloneConfirmer : TC.supprimerConfirmer} sous={arrete}>
        <form onSubmit={supprimer} className="flex flex-col gap-[22px]">
          <Erreur texte={erreur} />
          <ActionsFenetre>
            <button type="button" className={BOUTON2_FEN} onClick={fermer}>{TC.annuler}</button>
            <button type="submit" disabled={envoi} className={BOUTON}>{TC.supprimerBouton}</button>
          </ActionsFenetre>
        </form>
      </Fenetre>

      <FenetrePreuve
        facteurs={facteurs}
        ouvert={geste === "effacer" && preuve === "effacer"}
        fermer={() => setPreuve(null)}
        fait={() => supprimer()}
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
