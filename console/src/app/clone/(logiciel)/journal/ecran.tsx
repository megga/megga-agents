"use client";

import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { VisageClone } from "@/components/clone/mascotte";
import { dateDe, parJour } from "@/lib/clone-fil";
import { heureLocaleEnMots, tacheDe } from "@/lib/clone-routines";
import { causeEnMots, estMail, etatLigne, lienSur, type LigneJournal, phrase, serviceDe, textePartie, texteParti } from "@/lib/clone-validation";
import { TC } from "@/lib/textes-clone";
import { ApercuFixe, LogoOutil } from "../a-valider/ecran";
import { BTN2 } from "../a-valider/styles";
import { lireFuseau, rien } from "../argent-commun";
import { Confirmer, lireJson, poster } from "../gestes";
import { JournalCible } from "./cible";

// Le journal du clone (lots C4.1 et C4.2, docs/clone-agent/05), selon la planche Journal de la toile, vue « Fait » : les
// actions rangées par journée (l'intitulé du jour, `.groupe-jour`), chacune sur une ligne avec le logo de son outil, sa
// phrase et son heure (`.fait-ligne`) ; ouverte, ce qui l'a provoquée, ce qui partait et le lien vers l'objet chez Google.
// Un mail encore dans sa fenêtre s'annule d'ici. Le texte d'un mail n'est montré que s'il est vraiment parti. La console dit
// aussi le résultat de chaque action, sous sa phrase, à la manière de l'état d'une routine de la planche (`.rt-etat`,
// caché quand la ligne est ouverte : `.fait.ouvert .rt-etat`). « Voir » d'une routine (Prévu) ouvre les lignes de sa dernière
// tâche et referme les autres (la toile n'a qu'une ligne ouverte), amène la première au milieu de la vue et lui donne le focus
// (la toile ouvre la ligne sans défiler). La tâche d'une ligne est relue à la forme du clone (`tacheDe`) avant tout usage.

/** Le résultat d'une ligne dit en rouge, comme l'état d'une routine en panne (`.rt-etat.err`). */
const ROUGES = new Set(["echec"]);

export function EcranJournal({ lignes: initiales, comptes = [] }: { lignes: LigneJournal[]; comptes?: readonly string[] }) {
  const [lignes, setLignes] = useState<LigneJournal[]>(initiales);
  const [annuler, setAnnuler] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // Le fuseau du titulaire, celui que son navigateur annonce : les journées et les heures sont les siennes. `lireFuseau`
  // rend « fuseau|année » : seule la première moitié est un fuseau (comme la conversation).
  const [fuseau = "UTC"] = useSyncExternalStore(rien, lireFuseau, () => "UTC").split("|");
  const { cible, publier } = useContext(JournalCible);
  const racine = useRef<HTMLDivElement>(null);
  // Les tâches de ces lignes, pour « Prévu » : « Voir » n'y paraît que si une ligne de la tâche est ici.
  useEffect(() => publier(new Set(lignes.flatMap((l) => tacheDe(l.tache) ?? []))), [lignes, publier]);
  useEffect(() => {
    if (!cible) return;
    // Comparées une à une : l'identifiant n'entre jamais dans un sélecteur.
    const toutes = [...(racine.current?.querySelectorAll("details") ?? [])];
    const visees = toutes.filter((d) => d.parentElement?.dataset.tache === cible.tache);
    if (!visees.length) return;
    for (const d of toutes) d.open = visees.includes(d);
    const premier = visees[0].querySelector<HTMLElement>("summary");
    if (!premier) return;
    premier.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    premier.focus({ preventScroll: true });
  }, [cible]);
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
  const zoneNote = note && (
    <p role="status" className="m-0 text-[14px] text-c-texte-2">
      {note}
    </p>
  );
  // Le Journal du premier jour (la toile, .vide-j) : la tête du clone et « Rien pour l'instant », au milieu de ce qui reste
  // de la colonne.
  if (!lignes.length)
    return (
      <>
        {zoneNote}
        <div className="flex flex-1 flex-col items-center justify-center gap-3 pb-16">
          <VisageClone className="size-24" />
          <p className="m-0 text-[24px] leading-[30px] font-medium text-c-texte">{TC.journalVide}</p>
        </div>
      </>
    );
  return (
    <div ref={racine} className="contents">
      {zoneNote}
      {parJour(lignes, fuseau).map((g) => (
        <section key={g.jour ?? ""} className="flex flex-col gap-0.5">
          {g.jour && (
            <h2 className="m-0 mb-1.5 ml-3 text-[13px] font-medium text-c-texte-3" suppressHydrationWarning>
              {g.jour}
            </h2>
          )}
          {g.lignes.map((l) => {
            const cause = causeEnMots(l.cause, l.apercu);
            const lien = l.sortie?.etat === "parti" ? lienSur(l.sortie.lien) : null;
            const d = dateDe(l.le);
            const etat = l.sortie && l.sortie.etat !== "parti" ? l.sortie.etat : l.resultat;
            return (
              <div key={l.id} className="rounded-[14px] text-c-texte has-[details[open]]:bg-c-carte" data-testid={`journal-${l.id}`} data-tache={tacheDe(l.tache) ?? undefined}>
                <details>
                  <summary className="flex cursor-pointer list-none items-center gap-3.5 rounded-[14px] p-3 text-[15px] leading-[22px] hover:bg-c-carte [&::-webkit-details-marker]:hidden">
                    <LogoOutil service={serviceDe(l, comptes)} petit />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="[overflow-wrap:anywhere]">{phrase(l.apercu)}</span>
                      <span className={`text-[13px] leading-[18px] in-[details[open]]:hidden ${ROUGES.has(etat) ? "text-c-rouge" : "text-c-texte-3"}`}>{etatLigne(l)}</span>
                    </span>
                    {d && (
                      <span className="flex-none text-[13px] text-c-texte-3 tabular-nums" suppressHydrationWarning>
                        {heureLocaleEnMots(d.getTime(), fuseau)}
                      </span>
                    )}
                  </summary>
                  <div className="flex flex-col gap-2 pr-4 pb-4 pl-[62px] text-[14px] leading-5 text-c-texte-2 @max-[700px]:pl-4">
                    {cause && <span>{cause}</span>}
                    <div className="flex flex-col gap-1.5 text-c-texte">
                      <ApercuFixe apercu={l.apercu} />
                    </div>
                    {estMail(l.apercu) && l.apercu.corps && textePartie(l) && (
                      // Parti chez Gmail, le texte avec sa signature, tel qu'il est parti.
                      <p className="m-0 text-[14.5px] leading-relaxed whitespace-pre-wrap text-c-texte">{texteParti(l.apercu)}</p>
                    )}
                    {lien && (
                      <a
                        href={lien}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`${TC.ouvrir} : ${phrase(l.apercu)}`}
                        className="self-start font-medium text-c-texte underline underline-offset-2"
                      >
                        {TC.ouvrir}
                      </a>
                    )}
                  </div>
                </details>
                {l.sortie?.etat === "en_attente" && (
                  // La toile, .annuler : sous la ligne, aligné sur la phrase. Il reste visible ligne fermée : la fenêtre d'un
                  // envoi ne dure que quelques secondes.
                  <button
                    type="button"
                    aria-label={`${TC.annulerEnvoi} : ${phrase(l.apercu)}`}
                    className={`${BTN2} mb-4 ml-[62px] px-3.5! text-[13px]! @max-[700px]:ml-4`}
                    onClick={() => {
                      setNote(null);
                      setAnnuler(l.id);
                    }}
                  >
                    {TC.annulerEnvoi}
                  </button>
                )}
              </div>
            );
          })}
        </section>
      ))}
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
    </div>
  );
}
