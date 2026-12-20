// Les huit écrans de l'onboarding (table K de la pré-production, l.470 à 479), la liste des étapes (`liste`, l.513), le pied
// (`pied`, l.529), l'écran (`ecran`, l.536) et le cadre réduit (`cadre`, l.540), avec les classes ds-.
import type { ReactNode } from "react";
import { Ic } from "./icones";
import { Case, Clone, Essai, Logo, Oauth, Outils, Pays, Portrait, Regles, Accords, Dictee } from "./pieces";
import { AF, LISTE_K, PP, T } from "./textes";

export type Ecran = {
  id: string;
  n: string;
  t: string;
  c: (p: string) => ReactNode;
  pied: [string | 0, 0 | 1, string | null];
  p?: "rose" | "eau" | "lilas";
  haute?: boolean;
  off?: boolean;
  requis?: "presque" | "metier";
  piedCase?: string;
  annot?: string;
  renvoyer?: boolean;
  i: number;
  survol?: number;
  focus?: number;
  passees?: number[];
};

const BRUT: Omit<Ecran, "i">[] = [
  { id: "pp-1", n: "Créer mon compte", t: T.creer, c: (p) => <Oauth p={p} />, pied: [T.deja, 0, null] },
  { id: "pp-2", n: "Presque fini", t: T.presqueFini, c: (p) => <><Pays p={p} /><Accords /></>, pied: [0, 0, T.continuer], off: true, requis: "presque" },
  { id: "pp-3", n: "Votre métier", t: T.travailTitre, c: () => <Dictee />, pied: [0, 1, T.continuer], p: "eau", haute: true, off: true, requis: "metier" },
  { id: "pp-4", n: "Vos outils", t: T.outilsTitre, c: (p) => <Outils p={p} />, pied: [0, 1, T.continuer], p: "lilas" },
  { id: "pp-5", n: "Votre clone", t: T.choisirClone, c: (p) => <Clone p={p} />, pied: [T.importer, 0, T.continuer], p: "lilas" },
  { id: "pp-6", n: "Ses limites", t: T.reglesTitre, c: () => <Regles fams={["agenda"]} />, pied: [0, 1, T.continuer], annot: PP.annot6 },
  { id: "pp-7", n: "Portrait", t: AF, c: (p) => <Portrait p={p} />, pied: [0, 0, T.continuer] },
  {
    id: "pp-8", n: "Votre essai", t: T.essai, c: (p) => <Essai p={p} />, pied: [0, 0, T.essayer("Pro")],
    piedCase: T.toutDeSuite.replace("service commence", "service\u00A0commence"), p: "eau", annot: PP.annot8,
  },
];
export const K: Ecran[] = BRUT.map((e, i) => ({ ...e, i }));

/** La liste des étapes ; à 390 (tel), masquée pour l'œil et sans boutons (l.512 à 527). */
export function Etapes({ s, tel }: { s: Pick<Ecran, "i" | "survol" | "focus" | "passees">; tel?: boolean }) {
  return (
    <nav aria-label={PP.etapes}>
      <ol className="ds-etapes">
        {LISTE_K.map((n, k) => {
          const passee = (s.passees ?? []).includes(k);
          const ic = k === s.i ? "arrow-right" : k < s.i && !passee ? "check" : "minus";
          const i = <Ic n={ic} />;
          if (k === s.i) return <li key={n}><span className="ici" aria-current="step">{i}{n}</span></li>;
          if (k < s.i) {
            const etat = <> <span className="ds-cache">{passee ? PP.passee : PP.fait}</span></>;
            if (tel) return <li key={n}><span>{i}{n}{etat}</span></li>;
            const f = k === s.survol ? " survol" : k === s.focus ? " focus" : "";
            return <li key={n}><button type="button" className={`fait${f}`} data-va={`pp-${k + 1}`}>{i}{n}{etat}</button></li>;
          }
          return <li key={n}><span>{i}{n}</span></li>;
        })}
      </ol>
    </nav>
  );
}

/** Le pied : [lien à gauche, Passer, bouton] (l.529). */
export function Pied({ s, vivant }: { s: Pick<Ecran, "pied" | "piedCase" | "renvoyer" | "off" | "requis">; vivant?: boolean }) {
  const [g, pass, d] = s.pied;
  const lien = (t: string) => <button type="button" className="ds-lien">{t}</button>;
  const cls = ["ds-pied", s.piedCase ? "avec-case" : "", s.renvoyer ? "renvoi" : ""].filter(Boolean).join(" ");
  return (
    <div className={cls}>
      {s.piedCase ? <Case>{s.piedCase}</Case> : null}
      {g ? lien(g) : null}
      <span className="groupe">
        {s.renvoyer ? lien(T.renvoyer) : null}
        {pass ? lien(T.passer) : null}
        {d ? (
          <button
            type="button"
            className="ds-bouton"
            aria-disabled={s.off ? true : undefined}
            data-essayer={s.piedCase ? "" : undefined}
            data-requis={s.requis && vivant ? s.requis : undefined}
          >{d}</button>
        ) : null}
      </span>
    </div>
  );
}

/** Un écran (l.536). */
export function EcranOb({ s, w, p, vivant }: { s: Ecran; w: number; p: string; vivant?: boolean }) {
  return (
    <div className="ds-ecran">
      <div className="ds-ecran-corps">
        <div className={`ds-panneau ${s.p ?? "rose"}`}><Logo p={p} /></div>
        <Etapes s={s} tel={w < 600} />
        <div className={s.haute ? "ds-col haute" : "ds-col"}>
          <h3 className="ds-ecran-titre ds-titre-56" tabIndex={-1}>{s.t}</h3>
          <div className="ds-carte-ob">
            <div className="ds-contenu" data-defile="">{s.c(p)}</div>
            <span className="ds-pouce" aria-hidden="true" />
            <Pied s={s} vivant={vivant} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Le cadre réduit à l'échelle de la page (l.540) ; vide de toute taille tant que gestes.tsx ne l'a pas mesuré. */
export function Cadre({ s, w, h, vivant = true }: { s: Ecran; w: number; h: number; vivant?: boolean }) {
  return (
    <div className="ds-cadre-out" data-w={w} data-h={h} data-voir={`${s.id}-${w}`} role="group" aria-label={`${w} × ${h}`}>
      <div className="ds-cadre" style={{ width: w, height: h }} inert={!vivant}>
        <EcranOb s={s} w={w} p={`${s.id}-${w}-`} vivant={vivant} />
      </div>
    </div>
  );
}

/** Un article : légende, puis les deux cadres côte à côte (l.545). */
export function Article({ s }: { s: Ecran }) {
  return (
    <article className="ds-art" id={s.id}>
      <div className="ds-leg">
        <span className="ds-n">{s.i + 1}</span>
        <b>{s.n}</b>
        {s.annot ? <span className="ds-etiquette">{s.annot}</span> : null}
      </div>
      <div className="ds-paire" data-paire="">
        <Cadre s={s} w={1440} h={900} />
        <Cadre s={s} w={390} h={844} />
      </div>
    </article>
  );
}
