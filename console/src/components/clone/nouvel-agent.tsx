"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { PREMIER } from "@/lib/clone-agents";
import { MASCOTTES, type Mascotte } from "@/lib/clone-premiers-pas";
import { couleurCategorie, lignesSpecialite, type LigneSpecialite, type Specialiste, specialiste, specialisteExact } from "@/lib/clone-specialistes";
import { TC } from "@/lib/textes-clone";
import { useAgents } from "./agents";
import { ICONES_SPECIALISTES } from "./icones-specialistes";
import { useProfilClone, visageMascotte } from "./mascotte";
import { BOUTON, BOUTON2_FEN } from "./styles";

// « Nouvel agent » (toile « Logiciel du clone », Nouveau ; décisions de Julien du 03.12.2026) : le « + » de la barre ouvre une
// seule fenêtre où l'agent prend forme : son visage en tête, son prénom, sa spécialité (le catalogue des spécialistes, ou ses
// mots, « Autre »), son image (une mascotte, ou une photo de votre galerie recadrée dans le visage). « Générer » viendra plus
// tard : l'onglet est masqué. Créer ferme la fenêtre ; l'agent arrive dans la barre et sa fiche s'ouvre. Sur un téléphone,
// plein écran. Chargée seulement quand on l'ouvre (le catalogue et ses icônes avec elle).

const A = TC.agents;
/** Le côté du visage, en tête de la fenêtre. */
const VA = 120;
/** L'image gardée : le visage recadré, un rond de 256 px au bord transparent (la toile, photoFinale). */
const COTE_FINAL = 256;

type Photo = { orig: string; w: number; h: number; x: number; y: number; z: number; r: number };
type Choix = { libre: false; specialiste: Specialiste } | { libre: true; texte: string };

const serre = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
function geo(p: Photo) {
  const s0 = VA / Math.min(p.w, p.h);
  const dw = p.w * s0 * p.z;
  const dh = p.h * s0 * p.z;
  const t = p.r % 180 !== 0;
  return { dw, dh, mx: Math.max(0, ((t ? dh : dw) - VA) / 2), my: Math.max(0, ((t ? dw : dh) - VA) / 2) };
}
const borne = (p: Photo): Photo => {
  const g = geo(p);
  return { ...p, x: serre(p.x, -g.mx, g.mx), y: serre(p.y, -g.my, g.my) };
};
const charger = (src: string) =>
  new Promise<HTMLImageElement>((ok, non) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = non;
    i.src = src;
  });
/** Suivre le pointeur jusqu'à ce qu'il se relâche. */
function suivre(bouge: (e: PointerEvent) => void) {
  const fin = () => {
    window.removeEventListener("pointermove", bouge);
    window.removeEventListener("pointerup", fin);
    window.removeEventListener("pointercancel", fin);
  };
  window.addEventListener("pointermove", bouge);
  window.addEventListener("pointerup", fin);
  window.addEventListener("pointercancel", fin);
}

/** Le visage gardé : le cercle du cadre, en PNG ; ses octets en base64. */
async function photoFinale(p: Photo): Promise<string> {
  const i = await charger(p.orig);
  const N = COTE_FINAL;
  const k = (N * 0.92) / VA;
  const g0 = geo(p);
  const c = document.createElement("canvas");
  c.width = N;
  c.height = N;
  const g = c.getContext("2d");
  if (!g) throw new Error("toile");
  g.beginPath();
  g.arc(N / 2, N / 2, N * 0.46, 0, Math.PI * 2);
  g.closePath();
  g.clip();
  g.fillStyle = "#FFFFFF";
  g.fillRect(0, 0, N, N);
  g.translate(N / 2 + p.x * k, N / 2 + p.y * k);
  g.rotate((p.r * Math.PI) / 180);
  g.drawImage(i, (-g0.dw * k) / 2, (-g0.dh * k) / 2, g0.dw * k, g0.dh * k);
  return c.toDataURL("image/png").replace(/^data:image\/png;base64,/, "");
}

/** Une photo de la galerie, ramenée à 1280 px au plus sur fond blanc (la toile) ; null si ce n'est pas une image lisible. */
async function lirePhoto(f: File | undefined): Promise<Photo | null> {
  if (!f || !/^image\//.test(f.type || "")) return null;
  const url = URL.createObjectURL(f);
  try {
    const i = await charger(url);
    const k = Math.min(1, 1280 / Math.max(i.naturalWidth, i.naturalHeight));
    const w = Math.max(1, Math.round(i.naturalWidth * k));
    const h = Math.max(1, Math.round(i.naturalHeight * k));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d");
    if (!g) return null;
    g.fillStyle = "#FFFFFF";
    g.fillRect(0, 0, w, h);
    g.drawImage(i, 0, 0, w, h);
    return { orig: c.toDataURL("image/jpeg", 0.86), w, h, x: 0, y: 0, z: 1, r: 0 };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** La pastille d'une spécialité : l'icône 3D sur la couleur de sa catégorie, ou le crayon pour vos mots. */
function Pastille({ s }: { s: Specialiste | null }) {
  if (!s)
    return (
      <span className="nv-pastille libre" aria-hidden>
        <svg width="16" height="16" viewBox="0 0 24 24">
          <g transform="translate(3 3)">
            <path d="M7.309.067l5.4,4.36a.31.31,0,0,1,.051.429l-6.4,8.335a2.1,2.1,0,0,1-1.63.817l-3.492.043a.4.4,0,0,1-.392-.312L.052,10.289a2.137,2.137,0,0,1,.4-1.8L6.883.118A.3.3,0,0,1,7.309.067" transform="translate(0 3.837)" fill="currentColor" />
          </g>
        </svg>
      </span>
    );
  const ico = ICONES_SPECIALISTES[s.icone];
  return (
    <span className="nv-pastille" aria-hidden style={{ "--d": couleurCategorie(s) } as React.CSSProperties}>
      {/* eslint-disable-next-line @next/next/no-img-element -- une icône fixe de 4 Ko, chargée quand la ligne se montre */}
      {ico && <img src={ico} alt="" loading="lazy" decoding="async" />}
    </span>
  );
}

const CROIX = (taille: number, epais: number) => (
  <svg width={taille} height={taille} viewBox="0 0 24 24" aria-hidden>
    <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth={epais} strokeLinecap="round" />
  </svg>
);

export default function NouvelAgent() {
  const { agents, fermerCreation, creer, ouvrirFiche, creationSpecialite } = useAgents();
  const profil = useProfilClone();
  const [sortie, setSortie] = useState(false);
  const [prenom, setPrenom] = useState("");
  // Ouverte depuis la Marketplace : la spécialité y est déjà choisie.
  const [spec, setSpec] = useState<Choix | null>(() => {
    const s = creationSpecialite ? specialiste(creationSpecialite) : undefined;
    return s ? { libre: false, specialiste: s } : null;
  });
  const [q, setQ] = useState("");
  const [ouverte, setOuverte] = useState(false);
  const [actif, setActif] = useState(0);
  const [source, setSource] = useState<"mascottes" | "galerie">("mascottes");
  const [mascotte, setMascotte] = useState<Mascotte | null>(null);
  const [ph, setPh] = useState<Photo | null>(null);
  const [image, setImage] = useState<"mascotte" | "photo">("mascotte");
  const [survol, setSurvol] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  const champPrenom = useRef<HTMLInputElement>(null);
  const champSpec = useRef<HTMLInputElement>(null);
  const champFichier = useRef<HTMLInputElement>(null);
  const racine = useRef<HTMLDivElement>(null);
  const cadre = useRef<HTMLDivElement>(null);
  // Ce qui avait le focus à l'ouverture (le « + ») : lu une fois, avant tout effet (StrictMode rejoue les effets, pas ceci).
  const [avant] = useState<HTMLElement | null>(() => {
    const a = typeof document === "undefined" ? null : document.activeElement;
    return a instanceof HTMLElement && a !== document.body ? a : null;
  });
  // Le reste de l'écran, inerte tant que la fenêtre est ouverte : le focus y reste (Tab ne sort pas vers la barre).
  const inertes = useRef<HTMLElement[]>([]);
  const liberer = () => {
    for (const el of inertes.current) el.inert = false;
    inertes.current = [];
  };
  const quitte = useRef<ReturnType<typeof setTimeout>>(undefined);
  const fin = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Une mascotte que personne n'a encore : celle que le nouvel agent prend d'abord.
  const libre = useMemo<Mascotte>(() => {
    const prises = new Set<string>();
    if (profil.mascotte && !profil.avatar) prises.add(profil.mascotte);
    for (const a of agents ?? []) if (a.id !== PREMIER && a.image && "mascotte" in a.image) prises.add(a.image.mascotte);
    return MASCOTTES.find((m) => !prises.has(m)) ?? MASCOTTES[0];
  }, [agents, profil]);
  const masc = mascotte ?? libre;

  useEffect(() => {
    const r = racine.current;
    if (r?.parentElement) {
      inertes.current = [...r.parentElement.children].filter((el): el is HTMLElement => el !== r && el instanceof HTMLElement && !el.inert);
      for (const el of inertes.current) el.inert = true;
    }
    champPrenom.current?.focus({ preventScroll: true });
    return () => {
      liberer();
      clearTimeout(quitte.current);
      clearTimeout(fin.current);
    };
  }, []);

  const fermer = (rendre: boolean) => {
    if (sortie) return;
    setSortie(true);
    fin.current = setTimeout(fermerCreation, 180);
    liberer();
    if (rendre && avant?.isConnected) avant.focus({ preventScroll: true });
  };
  // Échap ferme la fenêtre, où que soit le focus (la liste des spécialités ouverte se ferme d'abord).
  const fermerRef = useRef(fermer);
  useEffect(() => {
    fermerRef.current = fermer;
  });
  useEffect(() => {
    const touche = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        fermerRef.current(true);
        return;
      }
      // Tab tourne dans la fenêtre.
      const fen = racine.current?.querySelector<HTMLElement>(".nv-fen");
      if (e.key !== "Tab" || !fen) return;
      const l = [...fen.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([type="file"]):not([disabled]), [tabindex="0"]')].filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0);
      if (!l.length) return;
      const premier = l[0];
      const dernier = l[l.length - 1];
      const ici = document.activeElement;
      if (e.shiftKey && (ici === premier || !fen.contains(ici))) {
        e.preventDefault();
        dernier.focus();
      } else if (!e.shiftKey && (ici === dernier || !fen.contains(ici))) {
        e.preventDefault();
        premier.focus();
      }
    };
    window.addEventListener("keydown", touche);
    return () => window.removeEventListener("keydown", touche);
  }, []);

  // ---------- la spécialité ----------
  const lignes = useMemo(() => lignesSpecialite(q), [q]);
  const actifSpec = Math.min(actif, Math.max(0, lignes.length - 1));
  const listeOuverte = ouverte && lignes.length > 0;
  useEffect(() => {
    if (listeOuverte) document.getElementById(`nv-o-${actifSpec}`)?.scrollIntoView({ block: "nearest" });
  }, [listeOuverte, actifSpec]);
  const prendre = (l: LigneSpecialite) => {
    setSpec(l.libre ? { libre: true, texte: l.texte } : { libre: false, specialiste: l.specialiste });
    setQ("");
    setOuverte(false);
    setActif(0);
  };
  const toucheSpec = (e: React.KeyboardEvent) => {
    const n = lignes.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!n) return;
      setOuverte(true);
      setActif(e.key === "ArrowDown" ? (actifSpec + 1) % n : (actifSpec - 1 + n) % n);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (ouverte && n) prendre(lignes[actifSpec]);
    } else if (e.key === "Escape" && ouverte) {
      e.preventDefault();
      e.stopPropagation();
      setOuverte(false);
    }
  };

  const voir = (cible: "mascottes" | "galerie") => {
    setSource(cible);
    if (cible === "mascottes") setImage("mascotte");
    else if (ph) setImage("photo");
  };

  // ---------- la photo de votre galerie : recadrée dans le visage lui-même ----------
  const majPh = (o: Partial<Photo> | ((p: Photo) => Partial<Photo>)) => setPh((x) => (x ? borne({ ...x, ...(typeof o === "function" ? o(x) : o) }) : x));
  const prendrePhoto = async (f: File | undefined) => {
    setSurvol(false);
    const p = await lirePhoto(f);
    if (!p) {
      setSouci(A.imageRefusee);
      return;
    }
    setSouci(null);
    setPh(p);
    setImage("photo");
  };
  const g = ph ? geo(ph) : null;
  // La molette zoome dans le visage, sans faire défiler la fenêtre : un écouteur non passif.
  const recadrer = image === "photo" && !!ph;
  useEffect(() => {
    const el = cadre.current;
    if (!recadrer || !el) return;
    const molette = (e: WheelEvent) => {
      e.preventDefault();
      const dy = e.deltaY;
      setPh((x) => (x ? borne({ ...x, z: serre(x.z - dy * 0.003, 1, 3) }) : x));
    };
    el.addEventListener("wheel", molette, { passive: false });
    return () => el.removeEventListener("wheel", molette);
  }, [recadrer]);
  const pz = ph ? Math.round(((ph.z - 1) / 2) * 1000) / 10 : 0;
  const zTxt = ph ? `×${ph.z.toFixed(1).replace(".", ",")}` : "";

  // ---------- créer ----------
  const pret = prenom.trim().length > 0 && !envoi;
  const creerAgent = async () => {
    if (!pret) return;
    setEnvoi(true);
    setSouci(null);
    try {
      // Des mots tapés sans rien choisir : le spécialiste du catalogue s'ils sont exactement son nom, sinon vos mots.
      const tape = q.trim();
      const exact = specialisteExact(tape);
      const specialite = spec
        ? spec.libre
          ? { libre: spec.texte }
          : { catalogue: spec.specialiste.id }
        : exact
          ? { catalogue: exact.id }
          : { libre: tape || A.generaliste };
      const img = image === "photo" && ph ? { type: "image/png", image: await photoFinale(ph) } : { mascotte: masc };
      const r = await creer({ prenom: prenom.trim(), specialite, image: img });
      if (!r.ok) {
        setSouci(r.erreur);
        return;
      }
      fermer(false);
      if (r.agent) ouvrirFiche(r.agent.id);
    } catch {
      setSouci(TC.erreurGenerale);
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div className="nv-racine" ref={racine}>
      <div
        className={`nv-voile${sortie ? " sort" : ""}`}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) fermer(true);
        }}
      >
        <div
          className="nv-fen"
          role="dialog"
          aria-modal="true"
          aria-label={A.nouvelAgent}
        >
          <button className="nv-x" type="button" aria-label={A.fermer} onClick={() => fermer(true)}>
            {CROIX(22, 1.6)}
          </button>
          <div className="nv-corps">
            {image === "photo" && ph && g ? (
              <div
                ref={cadre}
                className="nv-av cadre"
                role="img"
                aria-label={A.aRecadrer}
                onPointerDown={(e) => {
                  if (e.button) return;
                  e.preventDefault();
                  const p0 = ph;
                  const sx = e.clientX;
                  const sy = e.clientY;
                  suivre((ev) => majPh({ x: p0.x + ev.clientX - sx, y: p0.y + ev.clientY - sy }));
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- la photo choisie, lue dans le navigateur */}
                <img
                  src={ph.orig}
                  alt=""
                  draggable={false}
                  style={{ width: `${g.dw.toFixed(1)}px`, height: `${g.dh.toFixed(1)}px`, transform: `translate(-50%, -50%) translate(${ph.x.toFixed(1)}px, ${ph.y.toFixed(1)}px) rotate(${ph.r}deg)` }}
                />
              </div>
            ) : (
              <div className="nv-av" role="img" aria-label={A.sonImageMascotte(masc)}>
                {/* eslint-disable-next-line @next/next/no-img-element -- une image fixe, petite */}
                <img key={masc} src={visageMascotte(masc).src} alt="" draggable={false} />
              </div>
            )}
            <label className="sr-only" htmlFor="nv-prenom">{A.sonPrenom}</label>
            <input
              id="nv-prenom"
              ref={champPrenom}
              className="nv-champ"
              type="text"
              autoComplete="off"
              spellCheck={false}
              maxLength={40}
              placeholder={A.sonPrenom}
              value={prenom}
              onChange={(e) => setPrenom(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                if (!spec && champSpec.current) champSpec.current.focus({ preventScroll: true });
                else void creerAgent();
              }}
            />
            <div className="nv-spec">
              {spec ? (
                <div className="nv-choisie">
                  <Pastille s={spec.libre ? null : spec.specialiste} />
                  <span className="nv-nom-spec">{spec.libre ? spec.texte : spec.specialiste.nom}</span>
                  <button
                    className="nv-retirer"
                    type="button"
                    aria-label={A.retirer(spec.libre ? spec.texte : spec.specialiste.nom)}
                    onClick={() => {
                      setSpec(null);
                      setQ("");
                      setOuverte(true);
                      setActif(0);
                      setTimeout(() => champSpec.current?.focus({ preventScroll: true }), 0);
                    }}
                  >
                    {CROIX(14, 1.8)}
                  </button>
                </div>
              ) : (
                <>
                  <label className="sr-only" htmlFor="nv-spec">{A.saSpecialite}</label>
                  <input
                    id="nv-spec"
                    ref={champSpec}
                    className="nv-champ"
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={80}
                    placeholder={A.saSpecialite}
                    role="combobox"
                    aria-autocomplete="list"
                    aria-controls="nv-liste"
                    aria-expanded={listeOuverte}
                    aria-activedescendant={listeOuverte ? `nv-o-${actifSpec}` : undefined}
                    value={q}
                    onChange={(e) => {
                      setQ(e.target.value);
                      setOuverte(true);
                      setActif(0);
                    }}
                    onKeyDown={toucheSpec}
                    onFocus={() => {
                      clearTimeout(quitte.current);
                      setOuverte(true);
                    }}
                    onBlur={() => {
                      clearTimeout(quitte.current);
                      quitte.current = setTimeout(() => setOuverte(false), 120);
                    }}
                  />
                  {listeOuverte && (
                    <div className="nv-liste" id="nv-liste" role="listbox" aria-label={A.specialites}>
                      {lignes.map((l, i) => (
                        <button
                          key={l.libre ? "libre" : l.specialiste.id}
                          id={`nv-o-${i}`}
                          className={`nv-opt${i === actifSpec ? " actif" : ""}`}
                          type="button"
                          role="option"
                          aria-selected={i === actifSpec}
                          tabIndex={-1}
                          onPointerDown={(e) => {
                            e.preventDefault();
                            prendre(l);
                          }}
                          onPointerMove={() => i !== actif && setActif(i)}
                        >
                          <Pastille s={l.libre ? null : l.specialiste} />
                          <span className="nv-o-txt">
                            <b>{l.libre ? A.vosMots(l.texte) : l.specialiste.nom}</b>
                            <span>{l.libre ? A.autre : l.specialiste.phrase}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>

            <div
              className="nv-src"
              role="tablist"
              aria-label={A.sonImage}
              style={{ "--n": 2, "--i": source === "mascottes" ? 0 : 1 } as React.CSSProperties}
              onKeyDown={(e) => {
                if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;
                e.preventDefault();
                const vers = source === "mascottes" ? "galerie" : "mascottes";
                const cible = e.key === "Home" ? "mascottes" : e.key === "End" ? "galerie" : vers;
                voir(cible);
                document.getElementById(cible === "mascottes" ? "nv-onglet-masc" : "nv-onglet-gal")?.focus();
              }}
            >
              <button
                id="nv-onglet-masc"
                type="button"
                role="tab"
                aria-selected={source === "mascottes"}
                aria-controls="nv-panneau"
                tabIndex={source === "mascottes" ? 0 : -1}
                onClick={() => voir("mascottes")}
              >
                {A.mascottes}
              </button>
              <button
                id="nv-onglet-gal"
                type="button"
                role="tab"
                aria-selected={source === "galerie"}
                aria-controls="nv-panneau"
                tabIndex={source === "galerie" ? 0 : -1}
                onClick={() => voir("galerie")}
              >
                {A.votreGalerie}
              </button>
            </div>
            <div className="nv-panneau" id="nv-panneau" role="tabpanel" aria-labelledby={source === "mascottes" ? "nv-onglet-masc" : "nv-onglet-gal"}>
              {source === "mascottes" ? (
                <div
                  className="nv-mascottes"
                  role="radiogroup"
                  aria-label={A.mascottes}
                  onKeyDown={(e) => {
                    const pas = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
                    if (!pas) return;
                    e.preventDefault();
                    const i = (MASCOTTES.indexOf(masc) + pas + MASCOTTES.length) % MASCOTTES.length;
                    setMascotte(MASCOTTES[i]);
                    setImage("mascotte");
                    e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[i]?.focus();
                  }}
                >
                  {MASCOTTES.map((m) => {
                    const on = image === "mascotte" && masc === m;
                    return (
                      <button
                        key={m}
                        className="nv-masc"
                        type="button"
                        role="radio"
                        aria-checked={on}
                        tabIndex={masc === m ? 0 : -1}
                        aria-label={m}
                        title={m}
                        onClick={() => {
                          setMascotte(m);
                          setImage("mascotte");
                        }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element -- une image fixe, petite */}
                        <img src={visageMascotte(m).src} alt="" />
                      </button>
                    );
                  })}
                </div>
              ) : !ph ? (
                <div
                  className={`nv-depot${survol ? " survol" : ""}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (!survol) setSurvol(true);
                  }}
                  onDragLeave={() => survol && setSurvol(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    void prendrePhoto(e.dataTransfer?.files?.[0]);
                  }}
                >
                  <button className="nv-choisir" type="button" onClick={() => champFichier.current?.click()}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                      <g transform="translate(2 2)">
                        <path d="M14.333,20H5.666C2.277,20,0,17.623,0,14.084V5.917C0,2.378,2.277,0,5.666,0h8.668C17.723,0,20,2.378,20,5.917v8.168C20,17.623,17.723,20,14.333,20" opacity="0.4" />
                        <path d="M2.515,13.567a4.184,4.184,0,0,1-2.177-.558.736.736,0,0,1-.165-1.1c.47-.57.934-1.142,1.4-1.719.892-1.1,1.492-1.424,2.161-1.143a5.581,5.581,0,0,1,.823.475,2.807,2.807,0,0,0,3.149.436A5.617,5.617,0,0,0,9.664,7.8c.194-.311.378-.621.592-.9a1.585,1.585,0,0,1,2.111-.5,3.948,3.948,0,0,1,1.183.817l3.115,2.854a.68.68,0,0,1,.181.311,3.869,3.869,0,0,1-1.2,3.162,5.2,5.2,0,0,1-3.62,1.5" transform="translate(1.807 5.016)" />
                        <path d="M3.906,2a1.953,1.953,0,1,1-1.953-2A1.976,1.976,0,0,1,3.906,2Z" transform="translate(4.064 4.231)" />
                      </g>
                    </svg>
                    {A.choisirPhoto}
                  </button>
                </div>
              ) : (
                <>
                  <div
                    className="nv-jauge"
                    role="slider"
                    tabIndex={0}
                    aria-label={A.zoom}
                    aria-valuemin={1}
                    aria-valuemax={3}
                    aria-valuenow={Number(ph.z.toFixed(2))}
                    aria-valuetext={zTxt}
                    style={{ "--p": `${pz}%` } as React.CSSProperties}
                    onPointerDown={(e) => {
                      if (e.button) return;
                      e.preventDefault();
                      const b = e.currentTarget.getBoundingClientRect();
                      const vers = (cx: number) => majPh({ z: 1 + serre((cx - b.left) / b.width, 0, 1) * 2 });
                      vers(e.clientX);
                      suivre((ev) => vers(ev.clientX));
                    }}
                    onKeyDown={(e) => {
                      const pas = e.key === "ArrowRight" || e.key === "ArrowUp" ? 0.1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -0.1 : 0;
                      if (!pas) return;
                      e.preventDefault();
                      majPh((p) => ({ z: serre(p.z + pas, 1, 3) }));
                    }}
                  >
                    <div className="remplir" style={{ width: `${pz}%` }} />
                    <span className="lib">{A.zoom}</span>
                    <span className="val">{zTxt}</span>
                    <span className="blanc" aria-hidden>
                      <span className="lib">{A.zoom}</span>
                      <span className="val">{zTxt}</span>
                    </span>
                  </div>
                  <div className="nv-outils">
                    <button className="nv-o" type="button" onClick={() => majPh((p) => ({ r: (p.r + 90) % 360, x: -p.y, y: p.x }))}>
                      {A.pivoter}
                    </button>
                    <button className="nv-o" type="button" onClick={() => champFichier.current?.click()}>
                      {A.changerPhoto}
                    </button>
                  </div>
                </>
              )}
              <input
                ref={champFichier}
                className="sr-only"
                type="file"
                accept="image/*"
                tabIndex={-1}
                aria-hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  void prendrePhoto(f);
                }}
              />
            </div>
            <p role="status" className={souci ? "nv-souci" : "sr-only"}>
              {souci}
            </p>
          </div>
          <div className="nv-pied">
            <button className={BOUTON2_FEN} type="button" onClick={() => fermer(true)}>
              {TC.annuler}
            </button>
            <button className={`${BOUTON} disabled:bg-c-champ-5 disabled:text-c-texte-3 disabled:opacity-100`} type="button" disabled={!pret} aria-busy={envoi || undefined} onClick={() => void creerAgent()}>
              {A.creer}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
