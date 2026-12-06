import { Icone } from "@/components/admin/icones";
import type { Point } from "@/lib/admin/vue";
import { TV } from "@/lib/admin/textes-vue";

// Les pièces des cartes de la Vue d'ensemble (toile, Vue.dc.html) : le gros chiffre et son trait de couleur, les barres d'une
// série (une par jour, la dernière en dégradé, un jour vide en creux), la courbe des personnes, la variation sur la période
// d'avant. Rendues au serveur : rien ne bouge ici qu'à l'arrivée (les barres poussent, kv-pousse).

export type Teinte = "violet" | "turquoise" | "orange" | "rouge" | "mauve";

export function Carte({ etiquette, precision, large = false, children }: { etiquette: string; precision?: string; large?: boolean; children: React.ReactNode }) {
  return (
    <section aria-label={etiquette} className={"kv-carte" + (large ? " kv-2" : "")}>
      {precision ? (
        <div className="kv-ph">
          <span className="kv-et">{etiquette}</span>
          <span>{precision}</span>
        </div>
      ) : (
        <span className="kv-et">{etiquette}</span>
      )}
      {children}
    </section>
  );
}

export function Gros({ teinte, valeur, unite }: { teinte: Teinte; valeur: string; unite?: string }) {
  return (
    <div className={`kv-gros kv-t-${teinte}`}>
      {valeur}
      {unite && <small>{unite}</small>}
    </div>
  );
}

/** Les barres d'une série, à la hauteur de la plus haute ; rien sous deux jours (une barre seule ne dit rien). */
export function Barres({ serie }: { serie: Point[] }) {
  if (serie.length < 2) return null;
  const max = Math.max(...serie.map((p) => p.valeur));
  return (
    <div className="kv-graph kv-barres" aria-hidden>
      {serie.map((p, i) => (
        <i
          key={p.jour}
          className={p.valeur === 0 ? "creux" : i === serie.length - 1 ? "ici" : undefined}
          style={{ height: `${Math.max(3, Math.round((p.valeur / (max || 1)) * 100))}%` }}
        />
      ))}
    </div>
  );
}

/** Le tracé de la courbe dans sa boîte de 100 sur 34 (toile) : de 7 à 31 en hauteur, le plus bas en bas. */
export function traceCourbe(valeurs: readonly number[]): string {
  if (valeurs.length < 2) return "";
  const min = Math.min(...valeurs);
  const max = Math.max(...valeurs);
  const k = valeurs.length - 1;
  return valeurs.map((v, i) => `${i ? "L" : "M"}${((i / k) * 100).toFixed(1)},${(31 - ((v - min) / (max - min || 1)) * 24).toFixed(1)}`).join(" ");
}

export function Courbe({ serie }: { serie: Point[] }) {
  const trait = traceCourbe(serie.map((p) => p.valeur));
  if (!trait) return null;
  return (
    <div className="kv-graph">
      <svg className="kv-courbe" viewBox="0 0 100 34" preserveAspectRatio="none" aria-hidden>
        <path className="aire" d={`${trait} L100,34 L0,34 Z`} />
        <path className="trait" d={trait} />
      </svg>
    </div>
  );
}

/** La variation sur la période d'avant : la flèche montante en couleur, la descendante sans ; le sens se lit à voix haute. */
export function Variation({ pourcent }: { pourcent: number }) {
  const sens = pourcent > 0 ? "hausse" : pourcent < 0 ? "baisse" : null;
  return (
    <span className={"kv-sous" + (sens ? ` ${sens}` : "")}>
      {sens && <Icone nom={sens === "hausse" ? "flHaut" : "flBas"} className="size-3.5" />}
      {sens && <span className="sr-only">{sens === "hausse" ? TV.hausse : TV.baisse}</span>}
      {TV.variation(pourcent)}
    </span>
  );
}

/** Une ligne d'un classement (outils, pays) : le drapeau s'il y en a un, le nom, le nombre. */
export function Ligne({ nom, nombre, image }: { nom: string; nombre: string; image?: string | null }) {
  return (
    <div className="kv-l">
      <span>
        {/* eslint-disable-next-line @next/next/no-img-element -- un drapeau rond de quelques octets, servi tel quel */}
        {image && <img className="kv-drap" src={image} alt="" />}
        {nom}
      </span>
      <span>{nombre}</span>
    </div>
  );
}
