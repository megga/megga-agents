"use client";

import { type PointerEvent, useState } from "react";
import { type Devise, prix } from "@/lib/clone-paiement";
import { AUTRES, dateCourte, dateLongue, type Ligne, minutesRendues, nb, type Utilisation, vueDe } from "@/lib/clone-utilisation";
import { TC } from "@/lib/textes-clone";

// Utilisation (docs/clone-agent/25), d'après la toile du logiciel (Réglages, Utilisation) : le chiffre du mois et sa jauge
// partagée par couleur, les jours de la période (les jours à venir en pistes claires), puis la liste, à hauteur fixe, qui
// défile. Survoler ou toucher un jour met son détail dans la liste ; toucher une ligne la fait ressortir et la descend au
// pied de chaque jour. Le choix « Agents | Applications » n'apparaît qu'à partir de deux agents.

const U = TC.utilisation;
/** Le survol ne vient que d'une souris : au doigt, un toucher choisit, rien ne reste collé. */
const souris = (e: PointerEvent) => e.pointerType === "mouse";
/** Un focus venu du clavier (un toucher ou un clic en donnent aussi un, sans rien survoler). */
function auClavier(el: Element): boolean {
  try {
    return el.matches(":focus-visible");
  } catch {
    return true;
  }
}

/** Le logo d'une application (sa marque en fond léger), la bulle de la conversation, ou l'initiale. */
function Visuel({ l }: { l: Ligne }) {
  const [casse, setCasse] = useState(false);
  return (
    <span className="grid size-7 flex-none place-items-center rounded-[9px]" style={{ background: `color-mix(in srgb, ${l.couleur} 16%, transparent)` }}>
      {l.id === "conversation" ? (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ color: l.couleur }}>
          <path
            opacity=".4"
            d="M12.02 2C6.21 2 2 6.74 2 12c0 1.68.49 3.41 1.35 4.99.16.26.18.59.07.9l-.67 2.24c-.15.54.31.94.82.78l2.02-.6c.55-.18.98.05 1.49.36 1.46.86 3.28 1.3 4.92 1.3 4.96 0 10-3.83 10-10C22 6.65 17.7 2 12.02 2Z"
          />
          <path d="M11.98 13.29c-.71-.01-1.28-.58-1.28-1.29 0-.7.58-1.28 1.28-1.27.71 0 1.28.57 1.28 1.28 0 .7-.57 1.28-1.28 1.28Zm-4.61 0c-.7 0-1.28-.58-1.28-1.28 0-.71.57-1.28 1.28-1.28.71 0 1.28.57 1.28 1.28 0 .7-.57 1.27-1.28 1.28Zm7.94-1.28c0 .7.57 1.28 1.28 1.28.71 0 1.28-.58 1.28-1.28 0-.71-.57-1.28-1.28-1.28-.71 0-1.28.57-1.28 1.28Z" />
        </svg>
      ) : l.logo && !casse ? (
        // eslint-disable-next-line @next/next/no-img-element -- un logo copié sur notre domaine (public/logos/), petit, sans optimisation à faire
        <img
          src={l.logo}
          alt=""
          referrerPolicy="no-referrer"
          className="size-4"
          // Un logo déjà en échec avant que la page ne s'anime : son erreur ne reviendra pas, on la lit ici.
          ref={(img) => {
            if (img?.complete && !img.naturalWidth) setCasse(true);
          }}
          onError={() => setCasse(true)}
        />
      ) : (
        <span aria-hidden="true" className="text-[12px] font-extrabold" style={{ color: l.couleur }}>
          {(Array.from(l.nom)[0] ?? "").toUpperCase()}
        </span>
      )}
    </span>
  );
}

export function EcranUtilisation({ u, essai = false, auDela = null }: {
  u: Utilisation;
  /** L'essai en cours : « Crédits de l'essai », sur ses 50 crédits, et sa fin. */
  essai?: boolean;
  /** Ce que « Continuer à l'usage » a payé dans la période, au-delà de l'offre (des centimes), sur sa propre ligne. */
  auDela?: { credits: number; montant: number; devise: Devise } | null;
}) {
  const plusieurs = u.agents.length > 1;
  const [vue, setVue] = useState<"applications" | "agents">(plusieurs ? "agents" : "applications");
  const [jourSurvol, setJourSurvol] = useState(-1);
  const [jourFixe, setJourFixe] = useState(-1);
  const [choisi, setChoisi] = useState("");
  const [survol, setSurvol] = useState("");
  const vueMontree = plusieurs ? vue : "applications";
  const { jours, lignes, series, sansPart } = vueDe(u, vueMontree);
  const parJour = jours.map((_, i) => series.reduce((a, s) => a + s.parJour[i], 0) + sansPart[i]);
  const max = Math.max(1, ...parJour);
  const auj = jours.indexOf(u.periode.aujourdhui);
  const jour = jourSurvol >= 0 ? jourSurvol : jourFixe;
  const enAvant = survol || choisi;
  // Une ligne rangée dans « Autres » fait ressortir « Autres » dans la jauge et les jours.
  const serie = enAvant && lignes.find((l) => l.id === enAvant)?.dansAutres ? AUTRES : enAvant;
  const pale = (id: string) => (serie && serie !== id ? "ut-pale" : "");
  const total = u.jauge.inclus + u.jauge.recharges;
  const hauteur = (i: number) => (parJour[i] / max) * 88;
  const position = (i: number) => `calc((100% - var(--g) * ${jours.length - 1}) / ${jours.length} * ${i + 0.5} + var(--g) * ${i})`;
  // Ce qui se pose au-dessus d'un jour (la bulle, « Aujourd'hui ») s'y accroche à proportion : au bord gauche le premier
  // jour, centré au milieu du mois, au bord droit le dernier. Jamais hors de la carte, même sur un téléphone.
  const accroche = (i: number) => `translateX(-${(((i + 0.5) / jours.length) * 100).toFixed(2)}%)`;
  const minutes = minutesRendues(u.jauge.utilises);
  // Pendant l'essai (lot 3 de l'audit) : ses crédits, et sa fin à la place du renouvellement (la fin de la période).
  const titre = essai ? U.creditsEssai : U.creditsDuMois;
  const renouvellement = (essai ? U.finEssai : U.renouvellement)(dateCourte(u.periode.renouvellement));
  const changer = (v: "applications" | "agents") => {
    if (v === vue) return;
    setVue(v);
    setChoisi("");
    setSurvol("");
  };

  return (
    <section className="flex flex-col rounded-[18px] bg-c-carte px-[18px] pt-4 pb-3.5 text-c-texte @max-[700px]:px-3 @max-[700px]:pt-3.5 @max-[700px]:pb-3" aria-label={titre} data-testid="utilisation">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h2 className="m-0 text-[14.5px] font-medium leading-[21px]">{titre}</h2>
          <p className="m-0 mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-[14px] text-muted-ink">
            <b className="text-[28px] leading-[34px] font-bold tracking-[-0.8px] text-c-texte tabular-nums">{nb(u.jauge.utilises)}</b>
            {total > 0 && U.sur(nb(total))}
          </p>
          <p className="m-0 text-[13px] leading-[19px] text-muted-ink">
            {minutes > 0 ? `${U.rendu(minutes)}, ${renouvellement}` : `${renouvellement.charAt(0).toUpperCase()}${renouvellement.slice(1)}`}
          </p>
          {auDela && (
            <p className="m-0 text-[13px] leading-[19px] text-muted-ink" data-testid="au-dela">
              {U.auDela(nb(auDela.credits), prix(auDela.montant, auDela.devise))}
            </p>
          )}
        </div>
        {plusieurs && (
          <div role="group" aria-label={U.repartition} className="relative grid flex-none grid-cols-2 rounded-[80px] bg-c-fond p-1 @max-[700px]:w-full">
            <span
              aria-hidden="true"
              className="absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-full bg-bleu transition-transform duration-[350ms] ease-[cubic-bezier(.34,1.3,.64,1)]"
              style={{ transform: vue === "applications" ? "translateX(100%)" : "none" }}
            />
            {(["agents", "applications"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={vue === v}
                onClick={() => changer(v)}
                className={`relative z-[1] h-8 rounded-full px-4 text-[13.5px] font-medium transition-colors ${vue === v ? "text-white" : "text-c-texte-2 hover:text-c-texte"}`}
              >
                {v === "agents" ? U.agents : U.applications}
              </button>
            ))}
          </div>
        )}
      </div>

      {total > 0 && (
        <div role="img" aria-label={U.jauge(nb(u.jauge.utilises), nb(total))} className="mt-3.5 h-2 overflow-hidden rounded-full bg-c-jauge-fond">
          <div
            key={vueMontree}
            className="ut-rempli flex h-full overflow-hidden rounded-full"
            // L'écart entre deux couleurs fond avec la partie remplie : en début de mois, les couleurs restent visibles.
            style={{ width: `${Math.min(100, (u.jauge.utilises / total) * 100)}%`, gap: `min(2px, ${(25 / Math.max(1, series.length)).toFixed(2)}%)` }}
          >
            {series.map((s) => (
              <i key={s.id} className={`block h-full min-w-0 transition-opacity duration-300 ${pale(s.id)}`} style={{ flex: `${s.credits} 1 0`, background: s.couleur, order: serie === s.id ? -1 : 0 }} />
            ))}
          </div>
        </div>
      )}

      <div className="mt-[18px] flex flex-col gap-2 [--g:3px] @max-[700px]:[--g:2px]" onPointerLeave={(e) => souris(e) && setJourSurvol(-1)}>
        <div className="relative grid h-[120px] gap-[var(--g)] @max-[700px]:h-[96px]" style={{ gridTemplateColumns: `repeat(${jours.length}, minmax(0, 1fr))` }}>
          {jours.map((j, i) => {
            // Les jours à venir : une piste claire, rien à survoler.
            if (auj >= 0 && i > auj) return <span key={j} aria-hidden="true" className="h-full rounded-[5px] bg-[color-mix(in_srgb,var(--c-texte)_2.5%,transparent)]" />;
            const morceaux = series.filter((s) => s.parJour[i] > 0).reverse();
            return (
              <button
                key={j}
                type="button"
                aria-label={`${dateLongue(j)}, ${U.credits(nb(parJour[i]))}`}
                aria-pressed={jourFixe === i}
                onPointerEnter={(e) => souris(e) && setJourSurvol(i)}
                onFocus={(e) => auClavier(e.currentTarget) && setJourSurvol(i)}
                onBlur={() => setJourSurvol(-1)}
                onClick={() => setJourFixe(jourFixe === i ? -1 : i)}
                className={`flex h-full min-w-0 flex-col justify-end rounded-[5px] transition-colors ${i === jour ? "bg-[color-mix(in_srgb,var(--c-texte)_9%,transparent)]" : "bg-[color-mix(in_srgb,var(--c-texte)_4.5%,transparent)] hover:bg-[color-mix(in_srgb,var(--c-texte)_9%,transparent)]"}`}
              >
                {parJour[i] > 0 && (
                  <span
                    key={vueMontree}
                    className="ut-pile flex w-full flex-col gap-[1.5px] overflow-hidden rounded-[5px]"
                    style={{ height: `${hauteur(i)}%`, animationDelay: `${i * 22}ms` }}
                  >
                    {morceaux.map((s) => (
                      <i key={s.id} className={`block min-h-0 transition-opacity duration-300 ${pale(s.id)}`} style={{ flex: `${s.parJour[i]} 1 0`, background: s.couleur, order: serie === s.id ? 1 : 0 }} />
                    ))}
                    {/* Les crédits du jour qui ne sont à aucune application (les tâches d'avant leur suivi) : un gris neutre, au pied. */}
                    {sansPart[i] > 0 && <i className={`block min-h-0 bg-faint/45 transition-opacity duration-300 ${serie ? "ut-pale" : ""}`} style={{ flex: `${sansPart[i]} 1 0`, order: 2 }} />}
                  </span>
                )}
              </button>
            );
          })}
          {jour >= 0 && (auj < 0 || jour <= auj) && (
            <span
              className="ut-bulle pointer-events-none absolute z-[2] flex items-baseline gap-1.5 rounded-[10px] bg-c-flottant px-2.5 py-1 text-[12.5px] font-medium whitespace-nowrap text-c-texte shadow-[0_10px_28px_var(--c-ombre)]"
              // Au-dessus de la colonne, sans jamais monter sur la jauge.
              style={{ left: position(jour), bottom: `min(calc(${hauteur(jour)}% + 10px), calc(100% - 10px))`, transform: accroche(jour) }}
            >
              {dateLongue(jours[jour])}
              <span className="font-normal text-muted-ink">{U.credits(nb(parJour[jour]))}</span>
            </span>
          )}
        </div>
        <div className="relative h-[18px] text-[12px] leading-[18px] whitespace-nowrap text-faint" aria-hidden="true">
          {(auj < 0 || auj > 3) && <span className="absolute left-0">{dateCourte(jours[0])}</span>}
          {auj >= 0 && (
            <span className="absolute font-semibold text-muted-ink" style={{ left: position(auj), transform: accroche(auj) }}>
              {U.aujourdhui}
            </span>
          )}
          {(auj < 0 || auj < jours.length - 4) && <span className="absolute right-0">{dateCourte(jours[jours.length - 1])}</span>}
        </div>
      </div>

      {lignes.length > 0 && (
        <div className="mt-3.5 pt-2.5 shadow-[inset_0_var(--fin)_0_var(--trait)]">
          <div key={vueMontree} className="-mx-1.5 grid max-h-[162px] grid-cols-2 content-start gap-x-5 gap-y-0.5 overflow-y-auto px-1.5 @max-[700px]:max-h-[198px] @max-[700px]:grid-cols-1">
            {lignes.map((l, k) => {
              const valeur = jour >= 0 ? l.parJour[jour] : l.credits;
              return (
                <button
                  key={l.id}
                  type="button"
                  aria-pressed={choisi === l.id}
                  onPointerEnter={(e) => souris(e) && setSurvol(l.id)}
                  onPointerLeave={(e) => souris(e) && setSurvol("")}
                  onClick={() => setChoisi(choisi === l.id ? "" : l.id)}
                  className={`ut-ligne flex min-h-[34px] w-full items-center gap-2.5 rounded-[12px] py-[3px] pr-2.5 pl-[3px] text-left transition-[background-color,opacity] duration-200 ${
                    enAvant === l.id ? "bg-c-eleve" : "hover:bg-c-eleve"
                  } ${enAvant && enAvant !== l.id ? "opacity-[.42]" : ""}`}
                  // Les premières lignes arrivent l'une après l'autre ; au-delà de la huitième, toutes ensemble.
                  style={{ animationDelay: `${Math.min(k, 8) * 45}ms` }}
                >
                  <Visuel l={l} />
                  <span className="min-w-0 flex-1 truncate text-[13.5px] leading-[18px] font-semibold">{l.nom}</span>
                  <span className={`flex-none text-[14px] font-semibold tabular-nums ${jour >= 0 && !valeur ? "text-faint" : ""}`}>{nb(valeur)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
