"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useDemande } from "@/components/admin/demande";
import { ErreursChamps, Fait } from "@/components/admin/erreurs";
import { cadre, titreBloc } from "@/components/admin/formulaire";
import { useAvecPreuve } from "@/components/clone/avec-preuve";
import { LogoFournisseur } from "@/components/connexion/fournisseurs";
import type { Fournisseur } from "@/lib/fournisseurs";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";

// Comptes liés (toile Réglages, Compte et sécurité, 29.11.2026) : se connecter aussi avec Google, Microsoft ou Apple. Lier
// passe par « Confirmez votre identité », puis la page du fournisseur, et revient ici ; délier se confirme, après la même
// preuve. Chaque geste s'écrit dans l'activité et part en alerte par e-mail (api/clone/comptes-lies).

export type CompteLie = { fournisseur: Fournisseur; adresse: string | null; lieLe: string };

const NOM: Record<Fournisseur, string> = { google: "Google", microsoft: "Microsoft", apple: "Apple" };
const petit = "h-9 rounded-full bg-hover px-3 text-[14px] font-medium text-ink hover:bg-[color-mix(in_srgb,var(--ink)_8%,transparent)] disabled:opacity-60";
const date = (iso: string) => new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", timeZone: "Europe/Zurich" }).format(new Date(iso));

export function ComptesLies({ lies, actifs, facteurs, retour }: {
  lies: CompteLie[];
  /** Les fournisseurs allumés (on ne lie qu'à eux ; un compte lié reste montré, même éteint). */
  actifs: Fournisseur[];
  facteurs: Facteurs;
  /** Le retour de la page d'un fournisseur : lié, ou la phrase d'une erreur. */
  retour?: { fait?: string; erreur?: string } | null;
}) {
  const router = useRouter();
  const { demander, fenetre: confirmation } = useDemande();
  const { poster, fenetre } = useAvecPreuve(facteurs);
  const [erreur, setErreur] = useState<string | null>(retour?.erreur ?? null);
  const [fait, setFait] = useState<string | null>(retour?.fait ?? null);
  const [envoi, setEnvoi] = useState(false);

  const geste = async (f: () => Promise<void>) => {
    setEnvoi(true);
    setErreur(null);
    setFait(null);
    try {
      await f();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : TC.erreurGenerale);
    } finally {
      setEnvoi(false);
    }
  };

  const lier = (f: Fournisseur): Promise<void> =>
    geste(async () => {
      const r = await poster("/api/clone/comptes-lies", { geste: "lier", fournisseur: f }, () => lier(f));
      if (!r) return;
      const { url } = (await r.json()) as { url?: string };
      if (url) window.location.assign(url);
    });

  const delier = (f: Fournisseur): Promise<void> =>
    geste(async () => {
      if (!(await poster("/api/clone/comptes-lies", { geste: "delier", fournisseur: f }, () => delier(f)))) return;
      setFait(TC.delieFait(NOM[f]));
      router.refresh();
    });

  const montres = (["google", "microsoft", "apple"] as Fournisseur[]).filter((f) => actifs.includes(f) || lies.some((l) => l.fournisseur === f));
  if (!montres.length) return null;

  return (
    <section className={cadre} data-testid="comptes-lies">
      {confirmation}
      {fenetre}
      <h2 className={titreBloc}>{TC.comptesLies}</h2>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {montres.map((f) => {
          const l = lies.find((x) => x.fournisseur === f);
          return (
            <li key={f} className="flex items-center gap-3 py-1.5" data-testid={`compte-${f}`}>
              <span className="trait grid size-10 flex-none place-items-center rounded-[10px] bg-white">
                <LogoFournisseur fournisseur={f} className="size-5" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[14.5px] font-semibold text-ink">{NOM[f]}</span>
                {l && <span className="truncate text-[13px] text-muted-ink">{[l.adresse, TC.lieLe(date(l.lieLe))].filter(Boolean).join(", ")}</span>}
              </span>
              {l ? (
                <button type="button" disabled={envoi} className={`${petit} text-marque`} onClick={() => demander(TC.delierConfirmer(NOM[f]), TC.delier, () => void delier(f))}>
                  {TC.delier}
                </button>
              ) : (
                <button type="button" disabled={envoi} className={petit} onClick={() => void lier(f)}>
                  {TC.lier}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <ErreursChamps erreur={erreur} />
      <Fait texte={fait} />
    </section>
  );
}
