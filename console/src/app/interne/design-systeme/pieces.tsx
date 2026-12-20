// Les pièces de l'onboarding, reprises des générateurs de la pré-production (C.oauth, C.pays, C.metier, C.outils, C.clone,
// C.regles, C.portrait, C.essai, PP l.407 à 466) avec les classes ds-. Composants serveur : les gestes sont dans gestes.tsx,
// qui écoute le document comme la PP. `p` est le préfixe des identifiants internes, unique par copie (PP l.538).
import type { ReactNode } from "react";
import { Ic, type NomIcone } from "./icones";
import SVGS from "./svgs.json";
import {
  AF, af, FAMILLES, INFOS, MASC, NOMBRE_INTEGRATIONS, OFFRES, OUTILS, PAYS, PP, REGLES, SURES, T, type NomLogo,
} from "./textes";

/** Un SVG officiel de la pré-production ; ses identifiants internes prennent le préfixe de la copie. */
function svg(source: string, p: string) {
  return source.replaceAll("__P__", p.replace(/[^a-zA-Z0-9]/g, ""));
}
export function Logo({ p, className = "ds-logo" }: { p: string; className?: string }) {
  return <span className="ds-svg" dangerouslySetInnerHTML={{ __html: svg(SVGS.LOGO, p).replace('class="e-logo"', `class="${className}"`) }} />;
}
export function Fourn({ n, p }: { n: "google" | "microsoft" | "apple"; p: string }) {
  return <span className="ds-svg" dangerouslySetInnerHTML={{ __html: svg(SVGS.FOURN[n], p) }} />;
}
export function Lg({ n, p }: { n: NomLogo; p: string }) {
  return <span className="ds-lg" dangerouslySetInnerHTML={{ __html: svg(SVGS.LG[n], p) }} />;
}

type Fx = { cls?: string };
const fx = (base: string, o?: Fx) => (o?.cls ? `${base} ${o.cls}` : base);

/** Une case (PP `cas`, l.407). */
export function Case({ children, on, fixe, lb, cls }: { children: ReactNode; on?: boolean; fixe?: boolean; lb?: string; cls?: string }) {
  return (
    <label className={fx("ds-case", { cls })}>
      <input type="checkbox" defaultChecked={on} disabled={fixe} aria-labelledby={lb} />
      <b><Ic n="check" /></b>
      <span>{children}</span>
    </label>
  );
}

/** Un champ libellé (PP `champ`, l.409). */
export function Champ({ lib, p, type = "text", ac, val, err, cls }: { lib: string; p: string; type?: string; ac?: string; val?: string; err?: string; cls?: string }) {
  const id = `${p}e-${lib.normalize("NFD").replace(/[^a-zA-Z]/g, "")}`;
  return (
    <>
      <label className="ds-ch">
        <span className="ds-lib">{lib}</span>
        <input
          className={fx(err ? "ds-champ erreur" : "ds-champ", { cls })}
          type={type}
          autoComplete={ac}
          defaultValue={val}
          aria-invalid={err ? true : undefined}
          aria-describedby={err ? id : undefined}
        />
      </label>
      {err ? <p className="ds-msg-err" id={id}>{err}</p> : null}
    </>
  );
}

/** Les deux accords (PP l.411) : de vrais liens, leur clic ne coche pas la case. */
export function Accords() {
  return (
    <div className="ds-lignes">
      <Case>{PP.conditions[0]}<a href="#" data-lien>{PP.conditions[1]}</a></Case>
      <Case>{PP.confidentialite[0]}<a href="#" data-lien>{PP.confidentialite[1]}</a></Case>
    </div>
  );
}

export function PucePlus({ t, cls }: { t: string; cls?: string }) {
  return <button type="button" className={fx("ds-puce plus", { cls })}><Ic n="plus" />{t}</button>;
}

/** Le mouvement de chargement (PP .mvt, l.195). */
export const Mvt = () => <span className="ds-mvt" aria-hidden="true"><i /></span>;

/** Écran 1 : les fournisseurs, « ou », l'e-mail (C.oauth, l.415). */
export function Oauth({ p, charge, err, msg, fxs = {} }: { p: string; charge?: string; err?: string; msg?: string; fxs?: Record<string, string> }) {
  const b = (k: string, lg: ReactNode, nom: string, cls = "") => {
    const c = charge === k;
    const classes = ["ds-bouton second", cls, c ? "charge" : "", err === k ? "erreur" : "", fxs[k] ?? ""].filter(Boolean).join(" ");
    return (
      <button type="button" className={classes} aria-busy={c ? true : undefined} aria-label={c ? nom : undefined}>
        {c ? <Mvt /> : <>{lg}{nom}</>}
      </button>
    );
  };
  return (
    <>
      <div className="ds-fourn">
        {b("google", <Fourn n="google" p={p} />, "Google")}
        {b("microsoft", <Fourn n="microsoft" p={p} />, "Microsoft")}
        {b("apple", <Fourn n="apple" p={p} />, "Apple", "tout")}
      </div>
      {msg ? <p className="ds-msg-err" role="alert">{msg}</p> : null}
      <div className="ds-ou">{PP.ou}</div>
      {b("email", <Ic n="envelope" />, T.email, "large")}
    </>
  );
}

/** Pays, liste dessinée ouverte avec recherche (C.pays, l.424), ou fermée (C.paysFerme, l.427). */
export function Pays({ p, ferme, fxBouton, fxCherche, survol, actif, choisi, vide }: {
  p: string; ferme?: boolean; fxBouton?: string; fxCherche?: string; survol?: number; actif?: number; choisi?: number; vide?: string;
}) {
  const indice = choisi === undefined ? T.choisir : PAYS[choisi];
  const bouton = (
    <button
      type="button"
      className={["ds-champ", ferme ? "" : "ouvert", fxBouton ?? ""].filter(Boolean).join(" ")}
      aria-labelledby={`${p}pays ${p}choix`}
      aria-haspopup="listbox"
      aria-expanded={!ferme}
      aria-controls={ferme ? undefined : `${p}pl`}
      data-pays-bouton={ferme ? undefined : ""}
    >
      <span className={choisi === undefined ? "ds-indice" : "ds-indice choisi"} id={`${p}choix`}>{indice}</span>
      <Ic n="chevron-down" className="ds-chev" />
    </button>
  );
  if (ferme) {
    return <div className="ds-ch"><span className="ds-lib" id={`${p}pays`}>{T.pays}</span>{bouton}</div>;
  }
  return (
    <div className="ds-ch" data-pays>
      <span className="ds-lib" id={`${p}pays`}>{T.pays}</span>
      {bouton}
      <div className="ds-liste-d">
        <label className={["ds-champ chercher", fxCherche ?? ""].filter(Boolean).join(" ")}>
          <Ic n="magnifying-glass" />
          <input
            type="search"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls={`${p}pl`}
            placeholder={T.rechercherPays}
            aria-label={T.rechercherPays}
            spellCheck={false}
            autoComplete="off"
            defaultValue={vide}
            data-pays-cherche=""
          />
        </label>
        <div className="ds-opts-w">
          <div className="ds-opts" role="listbox" id={`${p}pl`} aria-labelledby={`${p}pays`} data-defile="">
            {PAYS.map((n, k) => (
              <div
                key={n}
                role="option"
                id={`${p}po${k}`}
                aria-selected={k === choisi}
                className={k === survol ? "survol" : k === actif ? "actif" : undefined}
                hidden={vide ? true : undefined}
              >
                <span>{n}</span>
                <b className="ds-o-coche" aria-hidden="true"><Ic n="check" /></b>
              </div>
            ))}
          </div>
          <p className="ds-vide-res" role="status" hidden={!vide}>{T.aucunResultat}</p>
          <span className="ds-pouce" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}

// Les hauteurs des barres (PP l.433) ; leurs durées sont les jetons --ds-mouvement-onboarding-egaliseur-barre-1 à 4.
const BARRES: [number, number, string][] = [1, 2, 3, 4].map((k, i) => [[0.5, 1, 0.7, 0.35][i], [1, 0.45, 0.95, 0.75][i], `var(--ds-mouvement-onboarding-egaliseur-barre-${k})`]);

/** Écran 3 : la dictée (C.metier, l.432). v : pret, ecoute, transcription, corrige, refuse. */
export function Dictee({ v = "pret", cls, fxMicro }: { v?: "pret" | "ecoute" | "transcription" | "corrige" | "refuse"; cls?: string; fxMicro?: string }) {
  const ecoute = v === "ecoute" || v === "transcription";
  const ic: NomIcone = v === "refuse" ? "microphone-slash" : "microphone";
  const texte =
    v === "transcription" ? <>{af("ses mots, dictés")} <span className="ds-prov">{af("mots en cours")}</span></>
    : v === "corrige" ? <>{af("ses mots, dictés")}<span className="ds-curseur" aria-hidden="true" /></>
    : null;
  const zone = v === "pret"
    ? <textarea className="ds-dictee-texte" aria-label={T.travail} />
    : <div className="ds-dictee-texte" role="textbox" aria-multiline="true" aria-label={T.travail} aria-live="polite" aria-readonly={ecoute ? true : undefined}>{texte}</div>;
  return (
    <div className={fx("ds-champ ds-dictee", { cls })}>
      {zone}
      <div className="ds-dictee-bas">
        <button
          type="button"
          className={fx("ds-micro", { cls: fxMicro })}
          aria-label={T.dicter}
          aria-pressed={ecoute}
          aria-disabled={v === "refuse" ? true : undefined}
          data-micro={v === "pret" ? "" : undefined}
        >
          <b>
            <Ic n={ic} />
            <span className="ds-barres" aria-hidden="true">
              {BARRES.map(([h, h2, d], k) => <i key={k} style={{ "--h": h, "--h2": h2, "--d": d } as React.CSSProperties} />)}
            </span>
          </b>
        </button>
      </div>
    </div>
  );
}

/** La recherche des intégrations (l.444 à 446). */
export function Recherche({ saisie, cls }: { saisie?: string; cls?: string }) {
  const lib = T.chercherParmi(NOMBRE_INTEGRATIONS);
  return (
    <label className={fx("ds-champ", { cls })}>
      <Ic n="magnifying-glass" />
      <input type="search" spellCheck={false} autoComplete="off" defaultValue={saisie} placeholder={saisie ? undefined : lib} aria-label={lib} />
      {saisie ? <button type="button" className="ds-efface" aria-label={T.effacer}><Ic n="xmark" /></button> : null}
    </label>
  );
}

/** Une tuile d'outil (l.447 à 450). */
export function Outil({ n, lg, p, on, cls }: { n: string; lg: NomLogo; p: string; on?: boolean; cls?: string }) {
  return (
    <button type="button" className={fx("ds-outil", { cls })} role="checkbox" aria-checked={!!on} data-choix="">
      <Lg n={lg} p={p} />
      <span className="ds-nom" data-t={n}><span>{n}</span></span>
    </button>
  );
}

/** Écran 4 : recherche, familles, outils (C.outils, l.442). */
export function Outils({ p, on = [], saisie, filtre, vide }: { p: string; on?: string[]; saisie?: string; filtre?: string[]; vide?: boolean }) {
  const actif = saisie ? -1 : 0;
  return (
    <>
      <Recherche saisie={saisie} />
      <div className="ds-familles" role="radiogroup" aria-label={PP.familles} data-radio="">
        {FAMILLES.map((f, i) => <button key={f} type="button" className="ds-puce" role="radio" aria-checked={i === actif}>{f}</button>)}
      </div>
      {vide ? <p className="ds-vide-res">{T.aucunResultat}</p> : (
        <div className={filtre ? "ds-outils filtre" : "ds-outils"}>
          {OUTILS.filter(([n]) => !filtre || filtre.includes(n)).map(([n, lg]) => <Outil key={n} n={n} lg={lg} p={p} on={on.includes(n)} />)}
        </div>
      )}
    </>
  );
}

/** Une mascotte à choisir (l.454). */
export function Mascotte({ m, on, cls }: { m: string; on?: boolean; cls?: string }) {
  return (
    <button type="button" className={fx("ds-mascotte", { cls })} role="radio" aria-checked={!!on}>
      <span className="ds-place"><span className="ds-coche" aria-hidden="true"><Ic n="check" /></span></span>{m}
    </button>
  );
}

/** Écran 5 (C.clone, l.454). */
export function Clone({ p }: { p: string }) {
  return (
    <>
      <div className="ds-masc" role="radiogroup" aria-label={T.choisirClone} data-radio="">
        {MASC.map((m) => <Mascotte key={m} m={m} />)}
      </div>
      <Champ lib={T.sonPrenom} p={p} />
    </>
  );
}

/** Écran 6 (C.regles, l.455). */
export function Regles({ fams = [] }: { fams?: string[] }) {
  return (
    <>
      <div className="ds-lignes">
        {REGLES.filter(([, f]) => !f || f.some((x) => fams.includes(x))).map(([r], i) => (
          <Case key={r} on={i < SURES} fixe={i < SURES}>{r}</Case>
        ))}
      </div>
      <div><PucePlus t={T.autreRegle} /></div>
    </>
  );
}

/** Écran 7 (C.portrait, l.457 à 463). */
export function Portrait({ p }: { p: string }) {
  return (
    <>
      <div className="ds-resume">
        <span className="ds-lib" id={`${p}tr`}>{T.travail}</span>
        <p>{af("ses mots, repris")}</p>
        <button type="button" className="ds-lien" aria-describedby={`${p}tr`}>{T.corriger}</button>
      </div>
      <span className="ds-lib">{af("équipe proposée")}</span>
      <div className="ds-lignes">
        {[1, 2, 3].map((k) => (
          <div className="ds-spec" key={k}>
            <span className="ds-tuile" aria-hidden="true" />
            <span className="ds-spec-t"><span id={`${p}sp${k}`}>{af("spécialité")}</span><small>{af("tâche repérée")}</small></span>
            <Case lb={`${p}aj${k} ${p}sp${k}`}><span className="ds-cache" id={`${p}aj${k}`}>{T.ajouter}</span></Case>
          </div>
        ))}
        <div>
          <button type="button" className="ds-spec ajout">
            <span className="ds-tuile" aria-hidden="true"><Ic n="plus" /></span>
            <span className="ds-spec-t"><span>{T.ajouter}</span><small>{PP.specialistes}</small></span>
          </button>
        </div>
      </div>
      <span className="ds-lib ds-accroche a1">{af("tâches repérées")}</span>
      <div className="ds-puces">
        {[1, 2].map((k) => <button key={k} type="button" className="ds-puce" aria-pressed="false" data-bascule="">{af("tâche repérée")}</button>)}
        <PucePlus t={T.autreChose} />
      </div>
      <span className="ds-lib ds-accroche a2" id={`${p}lv`}>{af("livrable")}</span>
      <div className="ds-preuve">
        <button type="button" className="ds-lien" aria-describedby={`${p}lv`}>{T.corriger}</button>
        {["92%", "78%", "64%", "40%"].map((l) => <span key={l} className="ds-sq" style={{ "--l": l } as React.CSSProperties} />)}
      </div>
    </>
  );
}

/** La bascule de facturation (l.464). */
export function Bascule({ annee, fx: f }: { annee?: boolean; fx?: [number, string] }) {
  const cls = (k: number) => (f && f[0] === k ? f[1] : undefined);
  return (
    <div className="ds-bascule" role="group" aria-label={PP.facturation}>
      <span className="ds-bascule-pastille" />
      <button type="button" className={cls(0)} aria-pressed={!annee} data-t={T.auMois}><span>{T.auMois}</span></button>
      <button type="button" className={cls(1)} aria-pressed={!!annee} data-t={T.aLAnnee}><span>{T.aLAnnee}</span></button>
    </div>
  );
}

/** Une carte d'offre (l.465). */
export function Offre({ i, p, on, cls }: { i: number; p: string; on?: boolean; cls?: string }) {
  const [n, l] = OFFRES[i];
  return (
    <button
      type="button"
      className={fx("ds-offre", { cls })}
      role="radio"
      aria-checked={!!on}
      aria-labelledby={`${p}on${i} ${p}op${i}`}
      aria-describedby={`${p}os${i} ${p}ou${i}`}
      data-offre={n}
    >
      <span className="ds-offre-haut">
        <span className="ds-offre-nom" id={`${p}on${i}`}>{n}</span>
        <span className="ds-offre-prix" id={`${p}op${i}`}>{AF}</span>
        <small id={`${p}os${i}`}>{l[0][0]}</small>
      </span>
      <ul id={`${p}ou${i}`}>
        {l.slice(1).map(([t, ok]) => (
          <li key={t}><Ic n={ok ? "check" : "xmark"} />{t}{ok ? null : <span className="ds-cache">{PP.nonCompris}</span>}</li>
        ))}
      </ul>
    </button>
  );
}

/** Écran 8 (C.essai, l.464 à 466). */
export function Essai({ p }: { p: string }) {
  return (
    <>
      <div className="ds-essai-tete"><Bascule /><span className="ds-offert">{T.deuxMois}</span></div>
      <div className="ds-offres" role="radiogroup" aria-label={PP.offres} data-radio="" data-offres="">
        {OFFRES.map(([n], i) => <Offre key={n} i={i} p={p} on={i === 1} />)}
      </div>
      <div className="ds-lignes ds-infos">
        {INFOS.map(([ic, t, m]) => (
          <div className="ds-rang" key={t}><Ic n={ic as NomIcone} /><span>{t}</span>{m ? <small>{m}</small> : null}</div>
        ))}
      </div>
    </>
  );
}
