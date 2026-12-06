"use client";

import { useEffect, useRef, useState } from "react";
import { base64 } from "@/components/admin/compte-formulaires";
import { useDemande } from "@/components/admin/demande";
import { envoyer, refusDe, refusPreuve } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { Bas, Fenetre, GRIS, LIEN, useGeste } from "@/components/admin/gestes-dossier";
import { useNote } from "@/components/admin/note";
import { initiale } from "@/components/console/avatar";
import { TA } from "@/lib/admin/textes";
import { estAdressePhoto } from "@/lib/photo-adresse";
import { usePreuveCompte } from "@/components/admin/preuve-compte";

// La photo de Mon compte (toile Console MEGGA, Reglages.dc.html, R-Photo, R-Photo-Recadrer, R-Photo-Retirer) : la photo dans
// un rond de 200 px ; une photo choisie s'y déplace à la souris, au doigt ou aux flèches, et s'agrandit par la jauge sans
// poignée (de 1 à 3 fois). Enregistrer garde exactement le cadre vu, réduit à 256 px dans le navigateur ; Retirer la photo se
// confirme. Une photo pas encore choisie, ni la jauge ni le rond ne bougent.

/** Le côté du rond, à l'écran ; celui de la photo gardée. */
const VU = 200;
const FINAL = 256;
/** Un pas des flèches, en pixels du rond (Maj : un pas plus grand). */
const PAS = 8;

type Choisie = { url: string; img: HTMLImageElement };

const serre = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** La photo couvre le rond à z = 1 ; ce qui dépasse du rond, de chaque côté, au zoom z. */
function marges(c: Choisie, z: number) {
  const s0 = VU / Math.min(c.img.naturalWidth, c.img.naturalHeight);
  return { s0, mx: Math.max(0, (c.img.naturalWidth * s0 * z - VU) / 2), my: Math.max(0, (c.img.naturalHeight * s0 * z - VU) / 2) };
}

/** L'image choisie, lue par le navigateur ; null si elle ne se lit pas. */
function lire(fichier: File): Promise<Choisie | null> {
  return new Promise((resoudre) => {
    if (!/^image\//.test(fichier.type || "")) return resoudre(null);
    const url = URL.createObjectURL(fichier);
    const img = new Image();
    img.onload = () => resoudre(img.naturalWidth && img.naturalHeight ? { url, img } : (URL.revokeObjectURL(url), null));
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resoudre(null);
    };
    img.src = url;
  });
}

const enBlob = (c: HTMLCanvasElement, type: string) => new Promise<Blob | null>((r) => c.toBlob(r, type, 0.85));

/** Le cadre vu dans le rond, réduit à 256 × 256 : en WebP, en JPEG si le navigateur ne sait pas écrire du WebP. */
async function cadreVu(c: Choisie, z: number, x: number, y: number): Promise<Blob> {
  const { s0 } = marges(c, z);
  const k = s0 * z; // des pixels du rond par pixel de l'image
  const cote = VU / k;
  const sx = c.img.naturalWidth / 2 - (VU / 2 + x) / k;
  const sy = c.img.naturalHeight / 2 - (VU / 2 + y) / k;
  const toile = document.createElement("canvas");
  toile.width = FINAL;
  toile.height = FINAL;
  const ctx = toile.getContext("2d");
  if (!ctx) throw new Error(TA.photoIllisible);
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "white"; // le fond d'une photo transparente, que le JPEG ne garde pas
  ctx.fillRect(0, 0, FINAL, FINAL);
  ctx.drawImage(c.img, sx, sy, cote, cote, 0, 0, FINAL, FINAL);
  const webp = await enBlob(toile, "image/webp");
  if (webp?.type === "image/webp") return webp;
  const jpeg = await enBlob(toile, "image/jpeg");
  if (!jpeg) throw new Error(TA.photoIllisible);
  return jpeg;
}

export function FenetrePhoto({ ouvert, fermer, nom, image }: { ouvert: boolean; fermer: () => void; nom: string; image: string | null }) {
  const { router } = useGeste();
  const { demander, fenetre } = useDemande();
  const { apresRefus, preuveOuverte } = usePreuveCompte();
  const dire = useNote();
  const champ = useRef<HTMLInputElement>(null);
  const prise = useRef<{ px: number; py: number; x: number; y: number; id: number } | null>(null);
  const [choisie, setChoisie] = useState<Choisie | null>(null);
  const [z, setZ] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [tire, setTire] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => () => {
    if (choisie) URL.revokeObjectURL(choisie.url);
  }, [choisie]);

  const placer = (x: number, y: number, zz = z, c = choisie) => {
    if (!c) return;
    const { mx, my } = marges(c, zz);
    setPos({ x: serre(x, -mx, mx), y: serre(y, -my, my) });
  };

  async function choisir(fichier: File | undefined) {
    setErreur(null);
    if (champ.current) champ.current.value = ""; // la même image peut se choisir de nouveau
    if (!fichier) return;
    const c = await lire(fichier);
    if (!c) return setErreur(TA.photoIllisible);
    // La toile : une photo choisie arrive un peu agrandie, au milieu.
    setChoisie(c);
    setZ(1.3);
    setPos({ x: 0, y: 0 });
  }

  const enregistrer = async (): Promise<void> => {
    if (!choisie) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const blob = await cadreVu(choisie, z, pos.x, pos.y);
      await envoyer("/api/admin/compte/photo", "PUT", { donnees: await base64(blob), type: blob.type });
      fermer();
      dire(TA.photoEnregistree);
      router.refresh();
    } catch (e) {
      if (refusPreuve(e)) return apresRefus(enregistrer);
      setErreur(refusDe(e).erreur);
    } finally {
      setEnvoi(false);
    }
  };

  const retirer = async (): Promise<void> => {
    setErreur(null);
    try {
      await envoyer("/api/admin/compte/photo", "DELETE");
      fermer();
      dire(TA.photoRetiree);
      router.refresh();
    } catch (e) {
      if (refusPreuve(e)) return apresRefus(retirer);
      setErreur(refusDe(e).erreur);
    }
  };

  const garde = estAdressePhoto(image) ? image : null;
  const { s0 } = choisie ? marges(choisie, z) : { s0: 1 };

  return (
    <Fenetre ouvert={ouvert && !preuveOuverte} onFermer={fermer} titre={TA.photo}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void enregistrer();
        }}
        className="flex flex-col gap-5"
      >
        <div
          role={choisie ? "group" : "img"}
          aria-label={TA.photo}
          tabIndex={choisie ? 0 : undefined}
          className={
            "kr-recadre relative grid size-[200px] flex-none place-items-center self-center overflow-hidden rounded-full bg-carte text-[56px] leading-none font-[600] text-muted-ink select-none touch-none " +
            (choisie ? (tire ? "tire cursor-grabbing" : "cursor-grab") : "")
          }
          onPointerDown={(e) => {
            if (!choisie || e.button) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            prise.current = { px: e.clientX, py: e.clientY, x: pos.x, y: pos.y, id: e.pointerId };
            setTire(true);
          }}
          onPointerMove={(e) => {
            const p = prise.current;
            if (!p || p.id !== e.pointerId) return;
            placer(p.x + e.clientX - p.px, p.y + e.clientY - p.py);
          }}
          onPointerUp={() => {
            prise.current = null;
            setTire(false);
          }}
          onPointerCancel={() => {
            prise.current = null;
            setTire(false);
          }}
          onKeyDown={(e) => {
            const pas = e.shiftKey ? PAS * 4 : PAS;
            const d = { ArrowLeft: [-pas, 0], ArrowRight: [pas, 0], ArrowUp: [0, -pas], ArrowDown: [0, pas] }[e.key];
            if (!d || !choisie) return;
            e.preventDefault();
            placer(pos.x + d[0], pos.y + d[1]);
          }}
        >
          {choisie ? (
            // eslint-disable-next-line @next/next/no-img-element -- la photo choisie, lue dans le navigateur (blob:)
            <img
              src={choisie.url}
              alt=""
              draggable={false}
              className="pointer-events-none absolute top-1/2 left-1/2 max-w-none origin-center"
              style={{
                width: choisie.img.naturalWidth * s0,
                height: choisie.img.naturalHeight * s0,
                transform: `translate(-50%, -50%) translate(${pos.x}px, ${pos.y}px) scale(${z})`,
              }}
            />
          ) : garde ? (
            // eslint-disable-next-line @next/next/no-img-element -- la photo de la console, déjà réduite à 256 px
            <img src={garde} alt="" draggable={false} className="absolute inset-0 size-full object-cover" />
          ) : (
            <span aria-hidden>{initiale(nom)}</span>
          )}
        </div>
        <div className="kr-zoom">
          <i style={{ width: `${Math.round(((z - 1) / 2) * 100)}%` }} />
          <input
            type="range"
            min={100}
            max={300}
            step={1}
            aria-label={TA.zoom}
            value={Math.round(z * 100)}
            disabled={!choisie}
            onChange={(e) => {
              const zz = serre(Number(e.target.value) / 100, 1, 3);
              setZ(zz);
              placer(pos.x, pos.y, zz);
            }}
          />
        </div>
        <label className={GRIS + " cursor-pointer self-center has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ink"}>
          <input ref={champ} id="compte-photo" type="file" accept="image/webp,image/jpeg,image/png,image/*" className="sr-only" onChange={(e) => void choisir(e.target.files?.[0])} />
          {choisie || garde ? TA.changerPhoto : TA.choisirPhoto}
        </label>
        <ErreursChamps erreur={erreur} fenetre />
        <Bas
          onAnnuler={fermer}
          bouton={TA.enregistrer}
          pret={!!choisie}
          envoi={envoi}
          gauche={garde && !choisie ? (
            <button type="button" onClick={() => demander(TA.confirmerRetraitPhoto, TA.retirer, () => void retirer())} className={LIEN}>
              {TA.retirerPhoto}
            </button>
          ) : undefined}
        />
      </form>
      {fenetre}
    </Fenetre>
  );
}
