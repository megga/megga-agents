"use client";

import { Menu } from "@base-ui/react/menu";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useDemande } from "@/components/admin/demande";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { Bas, Fenetre } from "@/components/admin/gestes-dossier";
import { Icone } from "@/components/admin/icones";
import { useNote } from "@/components/admin/note";
import { borne, lireImage, marges, pngDuCadre, RECADRE_VU, serre, ZOOM_MAX, ZOOM_MIN } from "@/lib/admin/logo-png";
import { TA } from "@/lib/admin/textes";
import { TE } from "@/lib/admin/textes-entreprises";

// Le logo de l'onglet Identité (toile Console MEGGA, Entreprises.dc.html ; pièces E-Identite-Menu, E-Identite-Recadrer,
// E-Identite-Enregistre, E-Identite-Supprimer, E-Identite-Depot). Au survol, un petit crayon sur le logo ; au clic, un menu :
// Importer une image, puis, s'il y a un logo, Recadrer et Supprimer (en rouge, confirmé). Une image importée ou déposée sur
// le logo s'ouvre dans Recadrer : le rond de 280 px, l'image qu'on déplace au pointeur, aux flèches ou à la molette, la
// jauge de 100 à 300 %. Enregistrer envoie le carré vu en PNG de 512 px ; une coche et un anneau restent 2,4 s sur le logo.

type Choisie = { url: string; img: HTMLImageElement; locale: boolean };
/** Un pas des flèches dans le rond, en pixels (Maj : quatre fois plus). */
const PAS = 8;
const DUREE_FAIT = 2400;

function Recadrer({ choisie, fermer, enregistrer }: { choisie: Choisie; fermer: () => void; enregistrer: (png: string) => Promise<string | null> }) {
  const rond = useRef<HTMLDivElement>(null);
  const prise = useRef<{ px: number; py: number; x: number; y: number; id: number } | null>(null);
  const [z, setZ] = useState(ZOOM_MIN);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [tire, setTire] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const l = choisie.img.naturalWidth;
  const h = choisie.img.naturalHeight;
  const placer = (x: number, y: number, zz = z) => setPos(borne(l, h, zz, x, y));
  const zoomer = (zz: number) => {
    const n = serre(zz, ZOOM_MIN, ZOOM_MAX);
    setZ(n);
    setPos((p) => borne(l, h, n, p.x, p.y));
  };

  const zRef = useRef(z);
  useEffect(() => {
    zRef.current = z;
  }, [z]);
  // La molette agrandit ou réduit ; l'écouteur n'est pas passif, pour que la page ne défile pas dessous.
  const zoomerRef = useRef(zoomer);
  useEffect(() => {
    zoomerRef.current = zoomer;
  });
  useEffect(() => {
    const el = rond.current;
    if (!el) return;
    const molette = (e: WheelEvent) => {
      e.preventDefault();
      zoomerRef.current(zRef.current - e.deltaY / 400);
    };
    el.addEventListener("wheel", molette, { passive: false });
    return () => el.removeEventListener("wheel", molette);
  }, []);

  const { s0 } = marges(l, h, z);
  const pc = Math.round(z * 100);

  return (
    <Fenetre ouvert onFermer={fermer} titre={TE.recadrer}>
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          setEnvoi(true);
          setErreur(null);
          let png: string;
          try {
            png = pngDuCadre(choisie.img, z, pos.x, pos.y);
          } catch {
            setEnvoi(false);
            return setErreur(TE.logoIllisible);
          }
          void enregistrer(png).then((refus) => {
            setEnvoi(false);
            if (refus) setErreur(refus);
          });
        }}
      >
        <div
          ref={rond}
          role="group"
          aria-label={TE.logo}
          tabIndex={0}
          className={"kid-recadre" + (tire ? " tire" : "")}
          style={{ width: RECADRE_VU, height: RECADRE_VU }}
          onPointerDown={(e) => {
            if (e.button) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            prise.current = { px: e.clientX, py: e.clientY, x: pos.x, y: pos.y, id: e.pointerId };
            setTire(true);
          }}
          onPointerMove={(e) => {
            const p = prise.current;
            if (p && p.id === e.pointerId) placer(p.x + e.clientX - p.px, p.y + e.clientY - p.py);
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
            const d = ({ ArrowLeft: [-pas, 0], ArrowRight: [pas, 0], ArrowUp: [0, -pas], ArrowDown: [0, pas] } as Record<string, number[]>)[e.key];
            if (!d) return;
            e.preventDefault();
            placer(pos.x + d[0], pos.y + d[1]);
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- l'image choisie, lue dans le navigateur */}
          <img
            src={choisie.url}
            alt=""
            draggable={false}
            style={{
              width: l * s0,
              height: h * s0,
              transform: `translate(-50%, -50%) translate(${pos.x}px, ${pos.y}px) scale(${z})`,
            }}
          />
        </div>
        <div className="kr-zoom">
          <i style={{ width: `${Math.round(((z - ZOOM_MIN) / (ZOOM_MAX - ZOOM_MIN)) * 100)}%` }} />
          <input
            type="range"
            min={ZOOM_MIN * 100}
            max={ZOOM_MAX * 100}
            step={1}
            aria-label={TA.zoom}
            aria-valuetext={`${pc} %`}
            value={pc}
            onChange={(e) => zoomer(Number(e.target.value) / 100)}
          />
        </div>
        <ErreursChamps erreur={erreur} fenetre />
        <Bas onAnnuler={fermer} bouton={TE.enregistrer} envoi={envoi} />
      </form>
    </Fenetre>
  );
}

/** Le panneau du logo : le logo (ou le « + »), son crayon et son menu, le dépôt d'une image, la fenêtre Recadrer. */
export function PanneauLogo({ id, logo, peut }: { id: string; logo: { version: string } | null; peut: boolean }) {
  const router = useRouter();
  const dire = useNote();
  const { demander, fenetre } = useDemande();
  const champ = useRef<HTMLInputElement>(null);
  const [glisse, setGlisse] = useState(false);
  const [choisie, setChoisie] = useState<Choisie | null>(null);
  const [fait, setFait] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  // Le carré enregistré, montré tout de suite, le temps que la page relise le logo de l'atelier.
  const [apercu, setApercu] = useState<{ png: string; avant: string | null } | null>(null);
  const url = `/api/admin/clients/${encodeURIComponent(id)}/logo`;
  const relu = logo ? `${url}/image?v=${encodeURIComponent(logo.version)}` : null;
  const image = apercu && apercu.avant === (logo?.version ?? null) ? `data:image/png;base64,${apercu.png}` : relu;

  useEffect(() => () => {
    if (choisie?.locale) URL.revokeObjectURL(choisie.url);
  }, [choisie]);
  useEffect(() => {
    if (!fait) return;
    const t = setTimeout(() => setFait(false), DUREE_FAIT);
    return () => clearTimeout(t);
  }, [fait]);

  async function ouvrir(source: File | string | null | undefined) {
    setGlisse(false);
    setErreur(null);
    if (!source) return;
    const lue = await lireImage(source);
    if (!lue) return setErreur(TE.logoIllisible);
    setChoisie({ ...lue, locale: typeof source !== "string" });
  }

  async function enregistrer(png: string): Promise<string | null> {
    try {
      await envoyer(url, "PUT", { type: "image/png", donnees: png });
      setApercu({ png, avant: logo?.version ?? null });
      setChoisie(null);
      setFait(true);
      router.refresh();
      return null;
    } catch (e) {
      return refusDe(e).erreur;
    }
  }

  function supprimer() {
    demander(TE.supprimerLogo, TA.supprimer, () => {
      setErreur(null);
      envoyer(url, "DELETE")
        .then(() => {
          dire(TE.logoSupprime);
          router.refresh();
        })
        .catch((e: unknown) => setErreur(refusDe(e).erreur));
    });
  }

  const visuel = image ? (
    // eslint-disable-next-line @next/next/no-img-element -- l'image de l'atelier, servie par la console, 56 px
    <img className="ken-ava kid-ava" src={image} alt="" />
  ) : (
    <span className="kid-tuile" aria-hidden>
      <Icone nom="plus" className="size-[18px]" />
    </span>
  );

  return (
    <div
      className="ken-panneau ken-large kid-logo"
      data-glisse={glisse ? "" : undefined}
      onDragEnter={(e) => {
        if (!peut) return;
        e.preventDefault();
        setGlisse(true);
      }}
      onDragOver={(e) => {
        if (!peut) return;
        e.preventDefault();
        if (!glisse) setGlisse(true);
      }}
      onDragLeave={(e) => {
        if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
        setGlisse(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        if (peut) void ouvrir(e.dataTransfer.files?.[0]);
        else setGlisse(false);
      }}
    >
      <span className="kid-photo">
        {peut ? (
          <Menu.Root>
            <Menu.Trigger className="kid-photo-bouton" aria-label={TE.logo}>
              {visuel}
              <span className="kid-crayon" aria-hidden>
                <Icone nom="modifier" className="size-[11px]" />
              </span>
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Positioner className="z-[60] outline-none" align="start" sideOffset={8}>
                <Menu.Popup className="ko-menu kid-menu">
                  <Menu.Item className="ko-menu-geste" onClick={() => champ.current?.click()}>
                    <Icone nom="image" className="size-[16px]" />
                    {TE.importerImage}
                  </Menu.Item>
                  {image && (
                    <Menu.Item className="ko-menu-geste" onClick={() => void ouvrir(image)}>
                      <Icone nom="recadrer" className="size-[16px]" />
                      {TE.recadrer}
                    </Menu.Item>
                  )}
                  {image && (
                    <Menu.Item className="ko-menu-geste rouge" onClick={supprimer}>
                      <Icone nom="corbeille" className="size-[16px]" />
                      {TA.supprimer}
                    </Menu.Item>
                  )}
                </Menu.Popup>
              </Menu.Positioner>
            </Menu.Portal>
          </Menu.Root>
        ) : (
          visuel
        )}
        {fait && (
          <span className="kid-fait" aria-hidden>
            <span className="kid-fait-coche">
              <Icone nom="ok" className="size-[11px]" />
            </span>
          </span>
        )}
      </span>
      <span className="kid-txt">
        <b>{glisse ? TE.deposerImage : TE.logo}</b>
        {fait && (
          <span role="status" className="sr-only">
            {TE.logoEnregistre}
          </span>
        )}
        {erreur && (
          <span role="alert" className="text-[13px] font-[500] text-rouge">
            {erreur}
          </span>
        )}
      </span>
      {peut && (
        <input
          ref={champ}
          type="file"
          accept="image/*"
          tabIndex={-1}
          aria-hidden
          className="sr-only"
          onChange={(e) => {
            void ouvrir(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      )}
      {choisie && <Recadrer choisie={choisie} fermer={() => setChoisie(null)} enregistrer={enregistrer} />}
      {fenetre}
    </div>
  );
}
