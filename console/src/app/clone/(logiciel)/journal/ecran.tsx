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
      <ul className="m-0 flex list-none flex-col gap-0.5 rounded-[18px] bg-c-carte p-1.5 text-c-texte">
        {lignes.map((l) => {
          const cause = causeEnMots(l.cause, l.apercu);
          const lien = l.sortie?.etat === "parti" ? lienSur(l.sortie.lien) : null;
          return (
            <li key={l.id} className="rounded-xl has-[details[open]]:bg-c-eleve" data-testid={`journal-${l.id}`}>
              <details>
                <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-0.5 rounded-xl px-3 py-3 hover:bg-c-eleve [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0 flex-1 text-[15px] font-medium @max-[700px]:basis-full">{phrase(l.apercu)}</span>
                  <span className="flex-none text-[13.5px] text-c-texte-2">{etatLigne(l)}</span>
                  <span className="flex-none text-[13px] text-c-texte-3 @min-[701px]:w-32 @min-[701px]:text-right" suppressHydrationWarning>
                    {quand(l.le)}
                  </span>
                </summary>
                <div className="flex flex-col gap-1.5 px-3 pb-4">
                  {cause && <span className="text-[14px] text-c-texte-2">{cause}</span>}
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
                      className="self-start text-[14px] font-medium text-c-texte underline underline-offset-2"
                    >
                      {TC.ouvrir}
                    </a>
                  )}
                </div>
              </details>
              {l.sortie?.etat === "en_attente" && (
                <div className="px-3 pb-3">
                  <button
                    type="button"
                    aria-label={`${TC.annulerEnvoi} : ${phrase(l.apercu)}`}
                    className="text-[14px] font-medium text-c-texte hover:underline"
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
