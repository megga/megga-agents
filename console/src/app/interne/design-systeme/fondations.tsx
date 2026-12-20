// Fondations (spécification, section 3) et règles (section 4). Les valeurs hexadécimales et les contrastes ne sont pas
// écrits ici : gestes.tsx les lit dans la page (getComputedStyle), dans un sous-arbre data-ds de chaque mode.
import { Ic } from "./icones";
import PROPOSITIONS from "@/design/propositions.json";
import { AGENT_ROLES, AGENTS, agent, DEGRADES, ESPACES, espace, ICONES, icone, RAYONS, rayon, role, ROLES } from "./noms";
import { Fourn, Lg } from "./pieces";
import { af, T } from "./textes";
import { DS } from "./textes-page";

type Mode = "clair" | "graphite";
/** Les valeurs proposées, écrites par design/generer.mjs depuis tokens.json : nom CSS → modes où la valeur l'est. */
const PROPOSE = PROPOSITIONS as Record<string, Mode[]>;
const proposee = (v: string, mode: Mode) => (PROPOSE[v] ?? []).includes(mode);
/** Les teintes d'agent toutes proposées dans les deux modes : une seule étiquette, sur l'intertitre. */
const NOMS_AGENTS = AGENTS.flatMap((a) => AGENT_ROLES.map((r) => agent(a, r)));
const AGENTS_PROPOSES = NOMS_AGENTS.every((v) => proposee(v, "clair") && proposee(v, "graphite"));

function Nuance({ v, mode, sansEtiquette = false }: { v: string; mode: Mode; sansEtiquette?: boolean }) {
  const etiquette = !sansEtiquette && proposee(v, mode);
  return (
    <span className="ds-nuance ds-note-13">
      <b data-ds={mode} style={{ background: `var(${v})` }} />
      <span data-ds={mode} data-hex={v} className="ds-num ds-hex" />
      {etiquette ? <span className="ds-etiquette">{DS.propose}</span> : null}
    </span>
  );
}

function Contraste({ v, fonds, mode }: { v: string; fonds: string[]; mode: Mode }) {
  return (
    <span className="ds-note-13 ds-texte-2">
      {fonds.map((f, k) => (
        <span key={f}>{k ? " ; " : ""}<span className="ds-num" data-ds={mode} data-contraste={`${v}|${role(f)}`} /> {DS.sur} {f}</span>
      ))}
    </span>
  );
}

function Ligne({ v, fonds }: { v: string; fonds: string[] }) {
  return (
    <div className="ds-rangee">
      <span className="ds-libelle-14">{v}</span>
      <Nuance v={v} mode="clair" />
      <Nuance v={v} mode="graphite" />
      {fonds.length ? <Contraste v={v} fonds={fonds} mode="clair" /> : <span />}
      {fonds.length ? <Contraste v={v} fonds={fonds} mode="graphite" /> : <span />}
    </div>
  );
}

// Chaque style : sa classe (la taille est dans le nom), sa graisse, son interligne, son approche (absente si nulle).
const TYPO: [string, string, string, string | null, string][] = [
  ["ds-titre-56", "400", "1,1", "-0,02em", T.creer],
  ["ds-titre-30", "400", "1,15", "-0,01em", T.creer],
  ["ds-code-22", "400", "1,3", "0,3em", af("code\u00A0saisi")],
  ["ds-offre-18", "400", "1,3", null, "Pro"],
  ["ds-corps-16", "400", "1,5", null, T.travailTitre],
  ["ds-corps-15", "400", "1,3", null, "Afghanistan"],
  ["ds-corps-15-lache", "400", "1,4", null, af("ses mots, repris")],
  ["ds-libelle-14", "400", "1,3", null, T.prenom],
  ["ds-libelle-14-serre", "400", "1,35", null, T.mdpCourt],
  ["ds-action-14", "500", "1", null, T.continuer],
  ["ds-action-14-forte", "600", "1", null, T.deuxMois],
  ["ds-petit-13", "400", "1,2", null, "WhatsApp"],
  ["ds-note-13", "400", "1,3", null, "283 spécialistes"],
  ["ds-petit-12", "400", "1,2", null, "Nilo"],
];

export function Fondations() {
  const [couleurs, typo, espaces, rayons] = DS.fondations;
  return (
    <>
      <h3 className="ds-sous ds-offre-18" id={couleurs[0]}>{couleurs[1]}</h3>
      <div className="ds-table ds-couleurs">
        <div className="ds-rangee ds-entete ds-note-13">{DS.colonnes.map((c) => <span key={c}>{c}</span>)}</div>
        {ROLES.map(([r, f]) => <Ligne key={r} v={role(r)} fonds={f} />)}
        <div className="ds-intertitre ds-libelle-14">{DS.teintes}{AGENTS_PROPOSES ? <span className="ds-etiquette">{DS.propose}</span> : null}</div>
        {NOMS_AGENTS.map((v) => <LigneAgent key={v} v={v} />)}
        {DEGRADES.map((d) => (
          <div className="ds-rangee" key={d}>
            <span className="ds-libelle-14">{role(d)}</span>
            <span className="ds-bande" data-ds="clair" style={{ background: `var(${role(d)})` }} />
          </div>
        ))}
      </div>

      <h3 className="ds-sous ds-offre-18" id={typo[0]}>{typo[1]}</h3>
      <div className="ds-table ds-typo">
        {TYPO.map(([c, g, l, a, t]) => (
          <div className="ds-rangee" key={c}>
            <span className="ds-recette">
              <span className="ds-libelle-14">.{c}</span>
              <dl className="ds-recette-v ds-note-13">
                <div><dt>{DS.recette.graisse}</dt><dd>{g}</dd></div>
                <div><dt>{DS.recette.interligne}</dt><dd>{l}</dd></div>
                {a && <div><dt>{DS.recette.approche}</dt><dd>{a}</dd></div>}
              </dl>
            </span>
            <span className={c} style={c === "ds-action-14-forte" ? { color: "var(--ds-bouton-texte)" } : undefined}>{t}</span>
          </div>
        ))}
      </div>

      <h3 className="ds-sous ds-offre-18" id={espaces[0]}>{espaces[1]}</h3>
      <div className="ds-espaces">
        {ESPACES.map((e) => (
          <div key={e}><span className="ds-libelle-14">{espace(e)}</span><b style={{ width: `var(${espace(e)})` }} /></div>
        ))}
      </div>

      <h3 className="ds-sous ds-offre-18" id={rayons[0]}>{rayons[1]}</h3>
      <div className="ds-rayons">
        {RAYONS.map((r) => (
          <figure key={r}><b style={{ borderRadius: `var(${rayon(r)})` }} /><figcaption className="ds-note-13">{rayon(r)}</figcaption></figure>
        ))}
      </div>
      <div className="ds-rayons" style={{ marginTop: "var(--ds-espace-24)" }}>
        {ICONES.map((t) => (
          <figure key={t}><b style={{ fontSize: `var(${icone(t)})` }}><Ic n="check" /></b><figcaption className="ds-note-13">{icone(t)}</figcaption></figure>
        ))}
        <figure><b className="ds-lg-taille" style={{ fontSize: `var(${icone(18)})` }}><Fourn n="google" p="f-g-" /></b><figcaption className="ds-note-13">{icone(18)}</figcaption></figure>
        <figure><b className="ds-lg-taille" style={{ fontSize: `var(${icone(26)})` }}><Lg n="gmail" p="f-gm-" /></b><figcaption className="ds-note-13">{icone(26)}</figcaption></figure>
      </div>
    </>
  );
}

function LigneAgent({ v }: { v: string }) {
  return (
    <div className="ds-rangee">
      <span className="ds-libelle-14">{v}</span>
      <Nuance v={v} mode="clair" sansEtiquette={AGENTS_PROPOSES} />
      <Nuance v={v} mode="graphite" sansEtiquette={AGENTS_PROPOSES} />
      <span />
      <span />
    </div>
  );
}

export function Regles() {
  return (
    <ol className="ds-table ds-regles">
      {DS.regles.map((r, k) => <li key={r}><span className="ds-libelle-14">{k + 1}</span><span className="ds-corps-16">{r}</span></li>)}
    </ol>
  );
}

