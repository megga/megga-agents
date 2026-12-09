"use client";

import { useRef, useState } from "react";
import { BOUTON, BOUTON2, CHAMP, CONTOUR, Erreur } from "@/components/clone/entree-styles";
import {
  ADRESSES,
  type Adresse,
  AVATAR,
  avatarValide,
  CORVEES,
  type Corvee,
  LIMITES,
  LONGUEURS,
  type Longueur,
  MASCOTTES,
  type Mascotte,
  PRENOM_CLONE,
  prenomNormal,
  REGLES,
  type Regle,
} from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";
import { Boutons, Carte } from "./cadre";
import { CHOIX, type Scene } from "./scenes";

// Les questions de l'onboarding, écran par écran (toile « Logiciel du clone », page Onboarding : O1-Clone, O1b-Photo,
// O2-Travail, O3-Corvees, O5-Ecriture, O6-Regles ; la question 4, les outils, est dans outils.tsx). Chaque écran reçoit sa réponse et dit ce qui change ; le parcours (parcours.tsx) garde les réponses
// et passe d'un écran à l'autre. Rien n'est prérempli (Julien, 30.11.2026), sauf la mascotte cochée d'avance à l'écran 1.

const P = TC.premiersPas;

/** Le bouton plein éteint de la toile (.btn.off) : le gris des champs, le texte discret. */
const ETEINT = "h-9 rounded-full bg-champ px-3 text-[14px] font-medium text-faint cursor-default";
/** Une puce de la toile : grise, blanche une fois choisie. */
const PUCE =
  "h-9 flex-none rounded-full bg-champ px-3.5 text-[14px] font-medium whitespace-nowrap text-ink outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink aria-pressed:bg-ink aria-pressed:text-bg";
/** Une liste qui défile dans sa hauteur, avec la barre fine de la toile. */
const DEFILE = "overflow-y-auto [scrollbar-color:#37393E_transparent] [scrollbar-width:thin]";

/** 1. Choisir son clone : huit visages, un seul choisi ; ou un avatar importé (écran 1 bis). */
export function ChoixClone({ prenom, choisi, choisir, versAvatar, continuer }: {
  prenom: string;
  /** La mascotte cochée ; aucune quand le clone est un avatar importé. */
  choisi: Mascotte | null;
  choisir: (m: Mascotte) => void;
  versAvatar: () => void;
  continuer: () => void;
}) {
  const groupe = useRef<HTMLDivElement>(null);
  // Un groupe de boutons radio : les flèches passent d'un visage à l'autre et le choisissent ; Tab n'entre que sur le choisi.
  function clavier(e: React.KeyboardEvent) {
    // Alt, Ctrl ou Cmd avec une flèche : le retour du navigateur, pas un autre visage.
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const pas = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!pas) return;
    e.preventDefault();
    // Depuis le visage qui a la main (aucun n'est coché quand le clone est un avatar).
    const ici = (e.target as HTMLElement).closest<HTMLElement>("[data-mascotte]")?.dataset.mascotte;
    const i = Math.max(0, MASCOTTES.indexOf((ici ?? choisi ?? MASCOTTES[0]) as Mascotte));
    const m = MASCOTTES[(i + pas + MASCOTTES.length) % MASCOTTES.length];
    choisir(m);
    groupe.current?.querySelector<HTMLButtonElement>(`[data-mascotte="${m}"]`)?.focus();
  }
  return (
    <Carte large sansScene titre={P.choisirClone(prenom)}>
      <div ref={groupe} role="radiogroup" aria-label={TC.votreClone} onKeyDown={clavier} className="grid grid-cols-4 gap-2.5 max-[700px]:gap-2">
        {MASCOTTES.map((m, i) => {
          const coche = m === choisi;
          return (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={coche}
              data-mascotte={m}
              tabIndex={coche || (!choisi && i === 0) ? 0 : -1}
              onClick={() => choisir(m)}
              className="flex flex-col items-center gap-2.5 rounded-[16px] bg-champ px-2 pt-4 pb-3 text-[14px] text-ink outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink aria-checked:bg-line aria-checked:font-[600] max-[700px]:gap-1.5 max-[700px]:px-1 max-[700px]:pt-2.5 max-[700px]:pb-2 max-[700px]:text-[13px]"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- une petite image fixe ; le nom est écrit dessous */}
              <img src={CHOIX[m].src} alt="" aria-hidden draggable={false} width={CHOIX[m].width} height={CHOIX[m].height} className="block h-[92px] w-auto max-w-full object-contain max-[700px]:h-[60px]" />
              {m}
            </button>
          );
        })}
      </div>
      <Boutons avant={<button type="button" className={`${BOUTON2} ${CONTOUR}`} onClick={versAvatar}>{P.importerAvatar}</button>}>
        <button type="button" className={`${BOUTON} ${CONTOUR}`} onClick={continuer}>{TC.continuer}</button>
      </Boutons>
    </Carte>
  );
}

/** Le navigateur sait-il écrire le WebP (Safari, non) ? Demandé une fois. */
let webp: boolean | null = null;
function ecritWebp(): boolean {
  if (webp === null) webp = document.createElement("canvas").toDataURL("image/webp").startsWith("data:image/webp");
  return webp;
}

/**
 * L'image choisie, réduite dans le navigateur (512 px de côté au plus) : en WebP ; sans WebP (Safari), une image opaque (une
 * photo) en JPEG, une image transparente en PNG, plus petite s'il le faut pour garder la transparence, puis en JPEG sur le
 * fond de la zone. Null si ce n'est pas une image que le navigateur sait lire, ou si elle reste trop lourde.
 */
async function reduire(f: File): Promise<string | null> {
  if (!f.type.startsWith("image/")) return null;
  const url = URL.createObjectURL(f);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const dessiner = (cote: number, fond?: string) => {
      const k = Math.min(1, cote / Math.max(img.naturalWidth, img.naturalHeight));
      const toile = document.createElement("canvas");
      toile.width = Math.max(1, Math.round(img.naturalWidth * k));
      toile.height = Math.max(1, Math.round(img.naturalHeight * k));
      const c = toile.getContext("2d");
      if (c && fond) {
        c.fillStyle = fond;
        c.fillRect(0, 0, toile.width, toile.height);
      }
      c?.drawImage(img, 0, 0, toile.width, toile.height);
      return toile;
    };
    const essai = (d: string, type: string) => (d.startsWith(`data:${type};`) && avatarValide(d) ? d : null);
    const toile = dessiner(AVATAR.cote);
    if (ecritWebp()) return essai(toile.toDataURL("image/webp", 0.86), "image/webp");
    const pixels = toile.getContext("2d")?.getImageData(0, 0, toile.width, toile.height).data;
    let transparente = false;
    for (let i = 3; pixels && i < pixels.length; i += 4)
      if (pixels[i] < 255) {
        transparente = true;
        break;
      }
    if (transparente)
      for (const cote of [AVATAR.cote, 384, 256]) {
        const d = essai(dessiner(cote).toDataURL("image/png"), "image/png");
        if (d) return d;
      }
    return essai(dessiner(AVATAR.cote, "#27292D").toDataURL("image/jpeg", 0.86), "image/jpeg");
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 1 bis. Votre avatar : une image de la galerie (ou déposée sur l'ordinateur) devient le visage du clone, avec un prénom. */
export function Avatar({ image: imageInitiale, nom: nomInitial, retour, continuer }: {
  image: string | null;
  nom: string;
  retour: () => void;
  continuer: (image: string, nom: string) => void;
}) {
  const [image, setImage] = useState<string | null>(imageInitiale);
  const [nom, setNom] = useState(nomInitial);
  const [survol, setSurvol] = useState(false);
  // Le nombre de refus : chacun est annoncé, même le deuxième de suite.
  const [refus, setRefus] = useState(0);
  const fichier = useRef<HTMLInputElement>(null);
  const champ = useRef<HTMLInputElement>(null);

  async function prendre(f: File | undefined) {
    setSurvol(false);
    if (!f) return;
    const d = await reduire(f);
    if (!d) return setRefus((n) => n + 1);
    setRefus(0);
    setImage(d);
    // « Choisir une image » s'en va : la main passe au prénom.
    requestAnimationFrame(() => champ.current?.focus());
  }
  // Le prénom que la porte acceptera : sinon, le dire tout de suite, ici, plutôt qu'après les six questions.
  const prenom = prenomNormal(nom);
  const prenomRefuse = !!prenom && !PRENOM_CLONE.test(prenom);
  const pret = !!image && !!prenom && !prenomRefuse;

  return (
    <Carte sansScene retour={retour} titre={P.avatarTitre}>
      <input
        ref={fichier}
        type="file"
        accept="image/*"
        tabIndex={-1}
        aria-hidden
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          void prendre(f);
        }}
      />
      {/* La rangée et la colonne bornées à la zone : sans elles, max-h-full ne retient rien et une image haute est coupée. */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setSurvol(true);
        }}
        onDragLeave={() => setSurvol(false)}
        onDrop={(e) => {
          e.preventDefault();
          void prendre(e.dataTransfer.files[0]);
        }}
        className={`relative grid h-[368px] grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] place-items-center overflow-hidden rounded-[16px] transition-colors duration-200 ${survol ? "bg-hover text-muted-ink" : "bg-champ text-faint"}`}
      >
        {image ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- l'image locale choisie, encore dans le navigateur */}
            <img src={image} alt={P.avatarTitre} className="block max-h-full max-w-full object-contain motion-safe:animate-[av-entre_.4s_cubic-bezier(.22,1,.36,1)_both]" />
            {/* Une autre image refusée : l'image d'avant reste, le refus se dit en bas de la zone. */}
            {refus > 0 && (
              <span key={refus} role="alert" className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-bg px-3 py-1.5 text-[14px] leading-5 font-medium whitespace-nowrap text-rouge">
                {P.formatRefuse}
              </span>
            )}
          </>
        ) : (
          <span className="flex flex-col items-center gap-2.5">
            {/* La zone vide se nomme, comme la planche la nomme : sans cela rien n'est annoncé. Le rôle porte sur le dessin et
                non sur la zone, pour ne pas rendre muet le refus annoncé dedans. */}
            <svg width="44" height="44" viewBox="0 0 24 24" role="img" aria-label={P.avatarTitre}>
              <path opacity="0.4" d="M16.34 2H7.67C4.28 2 2 4.38 2 7.92v8.16C2 19.62 4.28 22 7.67 22h8.66c3.39 0 5.67-2.38 5.67-5.92V7.92C22 4.38 19.73 2 16.34 2Z" fill="currentColor" />
              <path d="M11.28 9.53c0 1.37-1.12 2.49-2.49 2.49S6.3 10.9 6.3 9.53s1.12-2.49 2.49-2.49 2.49 1.12 2.49 2.49Zm8.96 4.12c-.23-.23-.48-.46-.73-.69-.95-.88-2.33-.88-3.28 0l-3.36 3.08c-.73.67-1.88.73-2.68.13l-.18-.13c-.82-.62-2-.55-2.74.17l-2.27 2.2c.25.84.8 1.53 1.53 1.97.43.25.93.4 1.47.4h8.66c.54 0 1.04-.15 1.47-.4 1.17-.71 1.87-1.98 1.87-3.43v-1.6l-.76-.7Z" fill="currentColor" />
            </svg>
            {refus > 0 && (
              <span key={refus} role="alert" className="text-[14px] leading-5 font-medium text-rouge">
                {P.formatRefuse}
              </span>
            )}
          </span>
        )}
      </div>
      <label htmlFor="avatar-prenom" className="sr-only">{P.sonPrenom}</label>
      <input
        ref={champ}
        id="avatar-prenom"
        type="text"
        autoComplete="off"
        spellCheck={false}
        maxLength={LIMITES.nom}
        placeholder={P.sonPrenom}
        value={nom}
        onChange={(e) => setNom(e.target.value)}
        aria-invalid={prenomRefuse || undefined}
        className={CHAMP}
      />
      {prenomRefuse && <Erreur texte={TC.nomInvalide} />}
      {image ? (
        <Boutons avant={<button type="button" className={`${BOUTON2} ${CONTOUR}`} onClick={() => fichier.current?.click()}>{P.changerImage}</button>}>
          <button type="button" disabled={!pret} className={pret ? `${BOUTON} ${CONTOUR}` : ETEINT} onClick={() => pret && continuer(image, prenom)}>
            {TC.continuer}
          </button>
        </Boutons>
      ) : (
        <Boutons>
          <button type="button" className={`${BOUTON} ${CONTOUR}`} onClick={() => fichier.current?.click()}>{P.choisirImage}</button>
        </Boutons>
      )}
    </Carte>
  );
}

/** 2. Votre travail : en quelques mots, comme on le dirait. */
export function Travail({ scene, texte, ecrire, retour, passer, continuer }: {
  scene?: Scene;
  texte: string;
  ecrire: (v: string) => void;
  retour: () => void;
  passer: () => void;
  continuer: () => void;
}) {
  return (
    <Carte scene={scene} retour={retour} titre={P.travailTitre}>
      <label htmlFor="premiers-pas-travail" className="sr-only">{P.travail}</label>
      <textarea
        id="premiers-pas-travail"
        maxLength={LIMITES.travail}
        value={texte}
        onChange={(e) => ecrire(e.target.value)}
        className={`block h-[132px] w-full resize-none rounded-2xl border-0 bg-champ px-4 py-3.5 text-[15px] leading-6 text-ink outline-none focus-visible:shadow-[inset_0_0_0_var(--fin)_var(--muted)] max-[700px]:h-[120px] ${DEFILE}`}
      />
      <Boutons avant={<button type="button" className={BOUTON2} onClick={passer}>{TC.passer}</button>}>
        <button type="button" className={BOUTON} onClick={continuer}>{TC.continuer}</button>
      </Boutons>
    </Carte>
  );
}

/** 3. Ce que vous ne voulez plus faire : des puces à choisir, et autre chose en mots. */
export function Corvees({ scene, choisies, basculer, autre, ecrireAutre, retour, passer, continuer }: {
  scene?: Scene;
  choisies: Corvee[];
  basculer: (c: Corvee) => void;
  autre: string;
  ecrireAutre: (v: string) => void;
  retour: () => void;
  passer: () => void;
  continuer: () => void;
}) {
  return (
    <Carte scene={scene} retour={retour} titre={P.corveesTitre}>
      <div role="group" aria-label={P.corveesTitre} className={`flex max-h-[136px] flex-wrap content-start gap-2 max-[700px]:max-h-[224px] max-[700px]:gap-1.5 ${DEFILE}`}>
        {CORVEES.map((c) => (
          <button key={c} type="button" aria-pressed={choisies.includes(c)} onClick={() => basculer(c)} className={PUCE}>
            {P.corvees[c]}
          </button>
        ))}
      </div>
      <label htmlFor="premiers-pas-corvee" className="sr-only">{P.autreChose}</label>
      <input
        id="premiers-pas-corvee"
        type="text"
        maxLength={LIMITES.autre}
        placeholder={P.autreChose}
        value={autre}
        onChange={(e) => ecrireAutre(e.target.value)}
        className={CHAMP}
      />
      <Boutons avant={<button type="button" className={BOUTON2} onClick={passer}>{TC.passer}</button>}>
        <button type="button" className={BOUTON} onClick={continuer}>{TC.continuer}</button>
      </Boutons>
    </Carte>
  );
}

/** Des puces dont une seule se choisit (un groupe de boutons radio) : les flèches passent de l'une à l'autre et la choisissent. */
function PucesRadio<T extends string>({ id, etiquette, valeurs, libelles, valeur, choisir }: {
  id: string;
  etiquette: string;
  valeurs: readonly T[];
  libelles: Record<T, string>;
  valeur: T;
  choisir: (v: T) => void;
}) {
  const groupe = useRef<HTMLDivElement>(null);
  function clavier(e: React.KeyboardEvent) {
    // Alt, Ctrl ou Cmd avec une flèche : le retour du navigateur, pas une autre puce.
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const pas = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!pas) return;
    e.preventDefault();
    const v = valeurs[(valeurs.indexOf(valeur) + pas + valeurs.length) % valeurs.length];
    choisir(v);
    groupe.current?.querySelector<HTMLButtonElement>(`[data-valeur="${v}"]`)?.focus();
  }
  return (
    <div className="flex flex-col gap-2">
      <span id={id} className="text-[15px] font-medium text-ink">{etiquette}</span>
      <div ref={groupe} role="radiogroup" aria-labelledby={id} onKeyDown={clavier} className="flex flex-wrap gap-2 max-[700px]:gap-1.5">
        {valeurs.map((v) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={v === valeur}
            data-valeur={v}
            tabIndex={v === valeur ? 0 : -1}
            onClick={() => choisir(v)}
            className={`${PUCE} aria-checked:bg-ink aria-checked:text-bg`}
          >
            {libelles[v]}
          </button>
        ))}
      </div>
    </div>
  );
}

/** 5. Votre façon d'écrire : la longueur des messages, tu ou vous, et un message déjà envoyé. */
export function Ecriture({ scene, longueur, adresse, exemple, changer, retour, passer, continuer }: {
  scene?: Scene;
  longueur: Longueur;
  adresse: Adresse;
  exemple: string;
  changer: (c: { longueur?: Longueur; adresse?: Adresse; exemple?: string }) => void;
  retour: () => void;
  passer: () => void;
  continuer: () => void;
}) {
  return (
    <Carte scene={scene} retour={retour} titre={P.ecritureTitre}>
      <PucesRadio id="premiers-pas-longueur" etiquette={P.vosMessages} valeurs={LONGUEURS} libelles={P.longueur} valeur={longueur} choisir={(v) => changer({ longueur: v })} />
      <PucesRadio id="premiers-pas-adresse" etiquette={P.avecVosClients} valeurs={ADRESSES} libelles={P.adresse} valeur={adresse} choisir={(v) => changer({ adresse: v })} />
      <div className="flex flex-col gap-2">
        <label htmlFor="premiers-pas-exemple" className="text-[15px] font-medium text-ink">{P.unMessage}</label>
        <textarea
          id="premiers-pas-exemple"
          maxLength={LIMITES.exemple}
          value={exemple}
          onChange={(e) => changer({ exemple: e.target.value })}
          className={`block h-[104px] w-full resize-none rounded-2xl border-0 bg-champ px-4 py-3.5 text-[15px] leading-6 text-ink outline-none focus-visible:shadow-[inset_0_0_0_var(--fin)_var(--muted)] max-[700px]:h-[96px] ${DEFILE}`}
        />
      </div>
      <Boutons avant={<button type="button" className={BOUTON2} onClick={passer}>{TC.passer}</button>}>
        <button type="button" className={BOUTON} onClick={continuer}>{TC.continuer}</button>
      </Boutons>
    </Carte>
  );
}

/** 6. Vos règles : ce que le clone ne fait jamais seul ; les trois limites sûres sont cochées d'avance. */
export function Regles({ scene, choisies, basculer, autre, ecrireAutre, retour, passer, creer }: {
  scene?: Scene;
  choisies: Regle[];
  basculer: (r: Regle) => void;
  autre: string;
  ecrireAutre: (v: string) => void;
  retour: () => void;
  passer: () => void;
  creer: () => void;
}) {
  return (
    <Carte scene={scene} retour={retour} titre={P.reglesTitre}>
      <div role="group" aria-label={P.reglesTitre} className={`flex max-h-[136px] flex-wrap content-start gap-2 max-[700px]:max-h-[224px] max-[700px]:gap-1.5 ${DEFILE}`}>
        {REGLES.map((r) => (
          <button key={r} type="button" aria-pressed={choisies.includes(r)} onClick={() => basculer(r)} className={PUCE}>
            {P.regles[r]}
          </button>
        ))}
      </div>
      <label htmlFor="premiers-pas-regle" className="sr-only">{P.autreRegle}</label>
      <input
        id="premiers-pas-regle"
        type="text"
        maxLength={LIMITES.autre}
        placeholder={P.autreRegle}
        value={autre}
        onChange={(e) => ecrireAutre(e.target.value)}
        className={CHAMP}
      />
      <Boutons avant={<button type="button" className={BOUTON2} onClick={passer}>{TC.passer}</button>}>
        <button type="button" className={BOUTON} onClick={creer}>{P.creerClone}</button>
      </Boutons>
    </Carte>
  );
}
