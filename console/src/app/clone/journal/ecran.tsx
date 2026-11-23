"use client";

import { useCallback, useEffect, useState } from "react";
import { causeEnMots, estMail, etatLigne, lienSur, type LigneJournal, phrase, quand, textePartie, texteParti } from "@/lib/clone-validation";
import { TC } from "@/lib/textes-clone";
import { ApercuFixe } from "../a-valider/ecran";
import { Confirmer, lireJson, poster } from "../gestes";

// Le journal du clone (lots C4.1 et C4.2, docs/clone-agent/05) : chaque action, du plus récent au plus ancien, avec son
// résultat et sa date ; ouverte, ce qui l'a provoquée, ce qui partait et le lien vers l'objet chez Google. Un mail encore
// dans sa fenêtre s'annule d'ici. Le texte d'un mail n'est montré que s'il est vraiment parti.

export function EcranJournal({ lignes: initiales }: { lignes: LigneJournal[] }) {
  const [lignes, setLignes] = useState<LigneJournal[]>(initiales);
  const [annuler, setAnnuler] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const relire = useCallback(async () => {
    const l = await lireJson<LigneJournal[]>("/api/clone/journal");
    if (l) setLignes(l);
  }, []);
  // Un mail dans sa fenêtre : le journal se relit quand il part, pour dire Validé (ou Échec).
  const prochain = Math.min(...lignes.flatMap((l) => (l.sortie?.etat === "en_attente" && l.sortie.part ? [Date.parse(l.sortie.part)] : [])));
  useEffect(() => {
    if (!Number.isFinite(prochain)) return;
    const t = setTimeout(() => void relire(), Math.max(0, prochain - Date.now()) + 3000);
    return () => clearTimeout(t);
  }, [prochain, relire]);
  if (!lignes.length) return <p className="text-[14px] text-muted-ink">{TC.journalVide}</p>;
  return (
    <>
      {note && (
        <p role="status" className="text-[14px] text-muted-ink">
          {note}
        </p>
      )}
      <ul className="trait m-0 flex list-none flex-col rounded-[22px] bg-bg p-0">
        {lignes.map((l) => {
          const cause = causeEnMots(l.cause, l.apercu);
          const lien = l.sortie?.etat === "parti" ? lienSur(l.sortie.lien) : null;
          return (
            <li key={l.id} className="trait-b last:border-b-0" data-testid={`journal-${l.id}`}>
              <details>
                <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-3 max-[760px]:px-3 [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0 flex-1 font-semibold max-[760px]:basis-full">{phrase(l.apercu)}</span>
                  <span className="flex-none text-[13.5px] text-muted-ink">{etatLigne(l)}</span>
                  <span className="flex-none text-[13px] text-muted-ink min-[761px]:w-32 min-[761px]:text-right" suppressHydrationWarning>
                    {quand(l.le)}
                  </span>
                </summary>
                <div className="flex flex-col gap-1.5 px-4 pb-4 max-[760px]:px-3">
                  {cause && <span className="text-[14px] text-muted-ink">{cause}</span>}
                  <ApercuFixe apercu={l.apercu} />
                  {estMail(l.apercu) && l.apercu.corps && textePartie(l) && (
                    // Parti chez Gmail, le texte avec sa signature, tel qu'il est parti.
                    <p className="m-0 whitespace-pre-wrap text-[14.5px] leading-relaxed">
                      {texteParti(l.apercu)}
                    </p>
                  )}
                  {lien && (
                    <a
                      href={lien}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`${TC.ouvrir} : ${phrase(l.apercu)}`}
                      className="self-start text-[14px] font-semibold underline underline-offset-2"
                    >
                      {TC.ouvrir}
                    </a>
                  )}
                </div>
              </details>
              {l.sortie?.etat === "en_attente" && (
                <div className="px-4 pb-3 max-[760px]:px-3">
                  <button
                    type="button"
                    aria-label={`${TC.annulerEnvoi} : ${phrase(l.apercu)}`}
                    className="text-[13.5px] font-semibold text-muted-ink"
                    onClick={() => {
                      setNote(null);
                      setAnnuler(l.id);
                    }}
                  >
                    {TC.annulerEnvoi}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <Confirmer
        question={TC.annulerEnvoiConfirmer}
        action={TC.annulerEnvoi}
        renoncer={TC.laisserPartir}
        ouvert={annuler !== null}
        fermer={() => setAnnuler(null)}
        faire={async () => {
          const r = await poster("/api/clone/journal", { geste: "annuler", id: annuler });
          setNote(r.ok ? TC.envoiAnnule : typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
          await relire();
        }}
      />
    </>
  );
}
