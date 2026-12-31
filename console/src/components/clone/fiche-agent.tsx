"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Confirmer } from "@/app/clone/(logiciel)/gestes";
import { type AgentVu, COULEURS, couleurDe, specialiteDe } from "@/lib/clone-agents";
import { MASCOTTES } from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";
import { useAgents, VisageAgent } from "./agents";
import { rebrousser, useGardeFiche } from "./garde-fiche";
import { usePastilleConv } from "./pastille-conv";
import { visageMascotte } from "./mascotte";
import { SavoirFaire } from "./savoir-faire";
import { LigneVoix } from "./voix-agent";

// La fiche d'un agent (toile « Logiciel du clone », Main, .fiche ; décisions de Julien du 03.12.2026) : elle naît de la
// pastille de l'agent, s'élargit puis descend, et repart par le chemin inverse. Son visage, puis Renommer, Image (les
// mascottes et votre galerie), Couleur (huit teintes), Voix (voix-agent.tsx) et Supprimer, en rouge, confirmé. Un réglage
// s'applique au clic. Le clone n'y a que sa couleur et sa voix : son prénom et son image sont ceux du profil, et il ne se
// supprime pas. Groupe, Épingler, la pause, les documents et l'ancrage viendront avec leur moteur.

const A = TC.agents;
type Panneau = "" | "nom" | "image" | "couleur" | "voix";

const CHEVRON = (
  <span className="fl" aria-hidden>
    <svg width="16" height="16" viewBox="0 0 24 24">
      <g transform="translate(8.5 19) rotate(-90)">
        <path d="M14,0,7,7,0,0" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeMiterlimit="10" strokeWidth="2px" />
      </g>
    </svg>
  </span>
);
const ICONE_IMAGE = (taille: number) => (
  <svg width={taille} height={taille} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <g transform="translate(2 2)">
      <path d="M14.333,20H5.666C2.277,20,0,17.623,0,14.084V5.917C0,2.378,2.277,0,5.666,0h8.668C17.723,0,20,2.378,20,5.917v8.168C20,17.623,17.723,20,14.333,20" opacity="0.4" />
      <path d="M2.515,13.567a4.184,4.184,0,0,1-2.177-.558.736.736,0,0,1-.165-1.1c.47-.57.934-1.142,1.4-1.719.892-1.1,1.492-1.424,2.161-1.143a5.581,5.581,0,0,1,.823.475,2.807,2.807,0,0,0,3.149.436A5.617,5.617,0,0,0,9.664,7.8c.194-.311.378-.621.592-.9a1.585,1.585,0,0,1,2.111-.553A10.687,10.687,0,0,1,14.229,7.9a2.181,2.181,0,0,1,.509.76,3.564,3.564,0,0,1-.2,2.656,3.635,3.635,0,0,1-2.247,2.046,4.585,4.585,0,0,1-1.4.207ZM1.1,2.486A2.485,2.485,0,1,1,3.588,4.971,2.488,2.488,0,0,1,1.1,2.486Z" transform="translate(3.172 4.189)" />
    </g>
  </svg>
);
const ICONE_REFUSER = (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M14.34,0H5.67C2.28,0,0,2.38,0,5.92v8.17C0,17.62,2.28,20,5.67,20h8.67C17.73,20,20,17.62,20,14.09V5.92C20,2.38,17.73,0,14.34,0" transform="translate(2 2)" opacity="0.4" />
    <path d="M6.29,5.052,4.511,3.274,6.289,1.5A.875.875,0,0,0,5.052.258L3.273,2.036,1.494.256A.875.875,0,1,0,.256,1.494l1.78,1.78L.26,5.049A.875.875,0,0,0,1.5,6.287L3.273,4.511,5.053,6.29A.875.875,0,0,0,6.29,5.052" transform="translate(8.726 8.719)" />
  </svg>
);

/** Une photo de la galerie, ramenée à un rond de 200 px (la toile, la fiche : choisirPhoto) ; ses octets PNG en base64. */
async function rondDe(f: File): Promise<string | null> {
  if (!/^image\//.test(f.type || "")) return null;
  const url = URL.createObjectURL(f);
  try {
    const im = new Image();
    im.src = url;
    await im.decode();
    const n = 200;
    const c = document.createElement("canvas");
    c.width = n;
    c.height = n;
    const x = c.getContext("2d");
    if (!x) return null;
    x.beginPath();
    x.arc(n / 2, n / 2, n * 0.46, 0, Math.PI * 2);
    x.closePath();
    x.clip();
    const k = Math.max((n * 0.92) / im.naturalWidth, (n * 0.92) / im.naturalHeight);
    const w = im.naturalWidth * k;
    const h = im.naturalHeight * k;
    x.drawImage(im, (n - w) / 2, (n - h) / 2, w, h);
    return c.toDataURL("image/png").replace(/^data:image\/png;base64,/, "");
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function FicheAgent() {
  const { agents, fiche, fermerFiche } = useAgents();
  const pastilleEnTete = usePastilleConv();
  const agent = fiche ? agents?.find((a) => a.id === fiche.id) : undefined;
  if (!fiche || !agent) return null;
  // Une autre ouverture : tout repart de zéro (panneau, saisie, animation) ; le minuteur d'une fermeture en cours meurt avec
  // l'ancienne et ne referme jamais la nouvelle.
  return <Fiche key={fiche.n} agent={agent} depart={fiche.depart} fermer={() => fermerFiche(fiche.n)} pastilleEnTete={pastilleEnTete} renommer={!!fiche.renommer && !agent.premier} />;
}

function Fiche({ agent, depart, fermer, pastilleEnTete, renommer: surNom }: { agent: AgentVu; depart: { bw: number; bh: number; by: number }; fermer: () => void; pastilleEnTete: boolean; /** Ouverte sur son nom à changer. */ renommer: boolean }) {
  const { modifier, supprimer, versions } = useAgents();
  const [sort, setSort] = useState(false);
  const [voile, setVoile] = useState(true);
  const [panneau, setPanneau] = useState<Panneau>(surNom ? "nom" : "");
  const [nom, setNom] = useState(agent.prenom);
  const [souci, setSouci] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [confirmer, setConfirmer] = useState(false);
  const fin = useRef<ReturnType<typeof setTimeout>>(undefined);
  const enSortie = useRef(false);
  const photo = useRef<HTMLInputElement>(null);
  const fiche = useRef<HTMLElement>(null);
  useEffect(() => () => clearTimeout(fin.current), []);
  useEffect(() => {
    // Ouverte sur son nom : le champ a déjà le focus (autoFocus), il le garde.
    if (!fiche.current?.contains(document.activeElement)) fiche.current?.focus({ preventScroll: true });
  }, []);
  // Le message tient au bas de la fiche (.ag-souci) : ses défilements le comptent, et il ne couvre pas ce qui a le focus.
  useLayoutEffect(() => {
    const f = fiche.current;
    if (!f) return;
    const message = f.querySelector<HTMLElement>(".ag-souci");
    f.style.scrollPaddingBottom = message ? `${message.offsetHeight}px` : "";
    const vise = message && f.querySelector(":focus");
    if (!vise) return;
    const [v, m] = [vise.getBoundingClientRect(), message.getBoundingClientRect()];
    if (v.bottom > m.top && v.top < m.bottom) vise.scrollIntoView({ block: "nearest" });
  }, [souci]);

  // La fiche se referme en sens inverse : elle remonte, se resserre, puis redevient la pastille.
  const fermerDoux = () => {
    if (enSortie.current) return;
    enSortie.current = true;
    setVoile(false);
    const retour = rebrousser(fiche.current);
    if (retour === null) setSort(true);
    fiche.current?.style.setProperty("--defile", `${fiche.current.scrollTop}px`);
    // Mouvements réduits : rien ne s'anime (globals.css), donc rien à attendre.
    const duree = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 430;
    fin.current = setTimeout(fermer, retour ?? duree);
  };
  // Le nom du clone est écrit par la pastille de l'en-tête, posée sur sa fiche.
  const sousEnTete = agent.premier && pastilleEnTete;
  useGardeFiche(fiche, voile, sousEnTete, enSortie, fermerDoux);
  const basculer = (p: Panneau) => {
    setSouci(null);
    setPanneau((x) => (x === p ? "" : p));
  };
  const regler = async (corps: Record<string, unknown>, apres?: Panneau) => {
    if (envoi) return;
    setEnvoi(true);
    setSouci(null);
    const r = await modifier(agent.id, corps);
    setEnvoi(false);
    if (!r.ok) setSouci(r.erreur);
    // Un autre panneau, ouvert entre-temps, reste ouvert.
    else if (apres !== undefined) setPanneau((x) => (x === panneau ? apres : x));
  };
  const renommer = () => {
    const t = nom.trim();
    if (!t || t === agent.prenom) return setPanneau("");
    void regler({ prenom: t }, "");
  };
  const couleur = couleurDe(agent);
  const nomCouleur = COULEURS.find(([, c]) => c === couleur)?.[0] ?? COULEURS[0][0];
  const mascotte = agent.image && "mascotte" in agent.image ? agent.image.mascotte : null;
  const importee = !!agent.image && "importee" in agent.image;
  // La ligne sous le nom, quand la fiche le porte elle-même : la spécialité d'un agent, « Votre clone » pour le clone,
  // qui n'a pas de spécialité (`specialiteDe` rend "" pour lui) et que la pastille nomme ainsi.
  const sous = agent.premier ? TC.votreClone : specialiteDe(agent);

  const carte = (
    <div className="ag-zone" style={{ "--bw": `${depart.bw}px`, "--bh": `${depart.bh}px`, "--by": `${depart.by}px` } as React.CSSProperties}>
      <aside
        ref={fiche}
        tabIndex={-1}
        className={`ag-fiche outline-none${sort ? " sort" : ""}`}
        aria-label={agent.prenom}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !confirmer) {
            e.preventDefault();
            fermerDoux();
          }
        }}
      >
        {/*
          Le nom en tête de la fiche, dans la bande que son fond réserve. On le laisse de côté dans un seul cas : la fiche
          du clone, ouverte sur la conversation, où la pastille de l'en-tête vient s'y poser, comme dans la toile
          (.tete-conv au-dessus de .fiche, qui n'écrit pas de nom). Partout ailleurs la fiche le porte elle-même : pour un
          agent, dont la pastille reste sous la fiche (fil.tsx, EnTeteAgent), et pour le clone sur un autre écran, car la
          fiche ne se referme pas quand on change d'écran et qu'aucune pastille ne l'y attend.
        */}
        {!sousEnTete && (
          <div className="ag-qui">
            <span>
              <VisageAgent agent={agent} place="fiche-tete" className="size-9" version={versions[agent.id]} />
              <span className="min-w-0">
                <b>{agent.prenom}</b>
                {sous && <span className="r">{sous}</span>}
              </span>
            </span>
          </div>
        )}
        <button className="ag-fermer" type="button" aria-label={A.fermer} onClick={fermerDoux}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
            <path d="M14.34,0H5.67C2.28,0,0,2.38,0,5.92v8.17C0,17.62,2.28,20,5.67,20h8.67C17.73,20,20,17.62,20,14.09V5.92C20,2.38,17.73,0,14.34,0" transform="translate(2 2)" opacity="0.4" />
            <path d="M6.29,5.052,4.511,3.274,6.289,1.5A.875.875,0,0,0,5.052.258L3.273,2.036,1.494.256A.875.875,0,1,0,.256,1.494l1.78,1.78L.26,5.049A.875.875,0,0,0,1.5,6.287L3.273,4.511,5.053,6.29A.875.875,0,0,0,6.29,5.052" transform="translate(8.726 8.719)" />
          </svg>
        </button>
        {/* Une boîte qui reste : la tête qui remplace une photo ne rejoue pas l'entrée de la fiche. */}
        <div className="ag-tete size-32 flex-none">
          <VisageAgent agent={agent} place="fiche" className="size-full" version={versions[agent.id]} />
        </div>
        {/* Ce que chacun a appris (docs/clones-et-agents.md) : le clone, de vous ; un autre agent, un métier, et il vous connaît par le clone. */}
        <p className="ag-fait">{agent.premier ? TC.cloneFait : A.sait}</p>
        <SavoirFaire agent={agent.id} toutVoir={TC.marketplace.toutVoir} partir={fermerDoux} />
        <div className="ag-act">
          {!agent.premier && (
            <>
              <button type="button" aria-expanded={panneau === "nom"} onClick={() => {
                setNom(agent.prenom);
                basculer("nom");
              }}>
                <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
                  <g transform="translate(3 3)">
                    <path d="M6.7,0H1.007A1.017,1.017,0,0,0,0,1.023,1.016,1.016,0,0,0,1.007,2.047H6.7A1.016,1.016,0,0,0,7.709,1.023,1.017,1.017,0,0,0,6.7,0" transform="translate(10.291 15.953)" fill="currentColor" opacity="0.4" />
                    <path d="M7.309.067l5.4,4.36a.31.31,0,0,1,.051.429l-6.4,8.335a2.1,2.1,0,0,1-1.63.817l-3.492.043a.4.4,0,0,1-.392-.312L.052,10.289a2.137,2.137,0,0,1,.4-1.8L6.883.118A.3.3,0,0,1,7.309.067" transform="translate(0 3.837)" fill="currentColor" />
                    <path d="M6.977,5.665l-1.04,1.3a.3.3,0,0,1-.423.048c-1.265-1.023-4.5-3.65-5.4-4.377A.308.308,0,0,1,.069,2.2l1-1.246A2.572,2.572,0,0,1,4.85.7L6.321,1.871A3.066,3.066,0,0,1,7.464,3.623a2.406,2.406,0,0,1-.487,2.042" transform="translate(8.144 0)" fill="currentColor" opacity="0.4" />
                  </g>
                </svg>
                <span className="libelle">{A.renommer}</span>
              </button>
              {panneau === "nom" && (
                <div className="ag-liste">
                  <div className="ag-nouveau">
                    <label className="sr-only" htmlFor="ag-nom">{A.sonNom}</label>
                    <input
                      id="ag-nom"
                      type="text"
                      autoComplete="off"
                      autoFocus
                      onFocus={(e) => e.currentTarget.select()}
                      maxLength={40}
                      value={nom}
                      readOnly={envoi}
                      onChange={(e) => setNom(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          renommer();
                        }
                      }}
                    />
                    <button type="button" aria-disabled={envoi} onClick={renommer}>{TC.enregistrer}</button>
                  </div>
                </div>
              )}
              <button type="button" aria-expanded={panneau === "image"} onClick={() => basculer("image")}>
                {ICONE_IMAGE(20)}
                <span className="libelle">{A.image}</span>
                {CHEVRON}
              </button>
              {panneau === "image" && (
                <div className="ag-liste ag-images" role="group" aria-label={A.image}>
                  {MASCOTTES.map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={mascotte === m}
                      aria-label={m}
                      className={`ag-img${mascotte === m ? " on" : ""}`}
                      onClick={() => mascotte !== m && void regler({ image: { mascotte: m } }, "")}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- une image fixe, petite */}
                      <img src={visageMascotte(m).src} alt="" />
                    </button>
                  ))}
                  <button type="button" aria-pressed={importee} aria-label={A.votreGalerie} className={`ag-img${importee ? " on" : ""}`} onClick={() => photo.current?.click()}>
                    {importee ? (
                      // eslint-disable-next-line @next/next/no-img-element -- l'image du titulaire, servie par la console
                      <img className="photo" src={`/api/clone/agents/${agent.id}/image${versions[agent.id] ? `?v=${versions[agent.id]}` : ""}`} alt="" />
                    ) : (
                      ICONE_IMAGE(24)
                    )}
                  </button>
                  <input
                    ref={photo}
                    className="sr-only"
                    type="file"
                    accept="image/*"
                    tabIndex={-1}
                    aria-hidden
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (!f) return;
                      const image = await rondDe(f);
                      if (!image) return setSouci(A.imageRefusee);
                      void regler({ image: { type: "image/png", image } }, "");
                    }}
                  />
                </div>
              )}
            </>
          )}
          <button type="button" aria-expanded={panneau === "couleur"} onClick={() => basculer("couleur")}>
            <span className="ag-pastille" style={{ "--t": couleur } as React.CSSProperties} />
            <span className="libelle">{A.couleur}</span>
            <span className="val">{TC.couleursBulles[nomCouleur.toLowerCase()] ?? nomCouleur}</span>
            {CHEVRON}
          </button>
          {panneau === "couleur" && (
            <div
              className="ag-liste ag-couleurs"
              role="radiogroup"
              aria-label={A.couleur}
              onKeyDown={(e) => {
                // Les flèches passent d'une teinte à l'autre sans rien envoyer ; Espace ou Entrée la choisit.
                const pas = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
                if (!pas) return;
                e.preventDefault();
                const boutons = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
                const ici = boutons.indexOf(document.activeElement as HTMLElement);
                const i = ((ici < 0 ? COULEURS.findIndex(([, c]) => c === couleur) : ici) + pas + boutons.length) % boutons.length;
                boutons.forEach((b, j) => (b.tabIndex = j === i ? 0 : -1));
                boutons[i]?.focus();
              }}
            >
              {COULEURS.map(([n, c]) => {
                const nomC = TC.couleursBulles[n.toLowerCase()] ?? n;
                return (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={c === couleur}
                    tabIndex={c === couleur ? 0 : -1}
                    aria-label={nomC}
                    title={nomC}
                    style={{ "--t": c } as React.CSSProperties}
                    onClick={() => c !== couleur && void regler({ couleur: c })}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
                      <path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                );
              })}
            </div>
          )}
          {agent.voix && <LigneVoix agent={agent.id} voix={agent.voix} ouvert={panneau === "voix"} basculer={() => basculer("voix")} dire={setSouci} chevron={CHEVRON} />}
          {!agent.premier && (
            <button type="button" className="rouge" onClick={() => setConfirmer(true)}>
              {ICONE_REFUSER}
              <span className="libelle">{TC.supprimer}</span>
            </button>
          )}
        </div>
        <p role="status" className={souci ? "ag-souci" : "sr-only"}>
          {souci}
        </p>
      </aside>
      {!agent.premier && (
        <Confirmer
          question={A.supprimerConfirmer(agent.prenom)}
          action={TC.supprimer}
          ouvert={confirmer}
          fermer={() => setConfirmer(false)}
          faire={async () => {
            const r = await supprimer(agent.id);
            if (!r.ok) setSouci(r.erreur);
          }}
        />
      )}
    </div>
  );
  return (
    <>
      {/* Le voile (la toile, .c-voile.v-fiche) : un toucher à côté de la fiche la referme, et rien d'autre. Il garde le focus où il
          est. Le clic droit et, sur Android, l'appui long la referment aussi, sans menu. */}
      {voile && (
        <button
          type="button"
          className="ag-voile"
          tabIndex={-1}
          aria-hidden
          onMouseDown={(e) => e.preventDefault()}
          onClick={fermerDoux}
          onContextMenu={(e) => {
            e.preventDefault();
            fermerDoux();
          }}
        />
      )}
      {carte}
    </>
  );
}
