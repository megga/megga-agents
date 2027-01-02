"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { enteteCompte } from "@/components/clone/compte-onglet";
import type { PhotoVue } from "@/components/clone/photos";
import { adressePhoto, adresseVignette, attenteDepot, codesDesPhotos, estImage, photoDe, refusDePhoto, type VuePhoto } from "@/lib/clone-photos";
import { CODES_PIECES, type CodePiece, estCodePiece, nomPiece } from "@/lib/clone-pieces";
import { direSessionExpiree } from "@/lib/preuve";
import { petiteImage } from "@/lib/vignette-photo";

// Les photos d'une annonce dans la barre de saisie : chacune part seule dès qu'elle est jointe, l'une après l'autre, avec sa
// petite image ; le message ne portera que leurs identifiants. Une photo retirée s'arrête en route, ou s'efface chez le clone.
// Sans réponse, elle se renvoie deux fois d'elle-même (une troisième, une minute plus tard, quand la porte est occupée), puis
// attend le retour du réseau ou de l'onglet.

/** `petite` : l'adresse locale de sa petite image, une fois faite ; `vue` : ce que la porte en a rendu, une fois déposée. */
export type PhotoChoisie = { k: string; fichier: File; nom: string; taille: number; code: CodePiece | null; panne: boolean; progres: number; petite?: string; vue: VuePhoto | null };

/** Les petites images déjà dans ce navigateur, par photo : la bulle du message les montre sans les redemander. Les dernières seulement. */
const PETITES = new Map<string, string>();
function garder(id: string, src: string): void {
  PETITES.set(id, src);
  const vieille = PETITES.size > 80 ? PETITES.keys().next().value : undefined;
  if (vieille === undefined) return;
  URL.revokeObjectURL(PETITES.get(vieille)!);
  PETITES.delete(vieille);
}
export const vueLocale = (p: VuePhoto): PhotoVue => ({ cle: p.id, petite: PETITES.get(p.id) ?? adresseVignette(p.id), entiere: adressePhoto(p.id) });

let rang = 0;

/** L'attente avant un nouvel essai, abrégée quand la photo est retirée : la suivante n'attend pas pour elle. */
const pause = (ms: number, arret: AbortSignal) =>
  new Promise<void>((fin) => {
    const t = setTimeout(fin, ms);
    arret.addEventListener("abort", () => {
      clearTimeout(t);
      fin();
    });
  });

type Reponse = { statut: number; corps: { photo?: unknown; code?: unknown } | null };

function poster(voie: string, photo: File, petite: Blob, progres: (p: number) => void, arret: AbortSignal): Promise<Reponse> {
  return new Promise((fin) => {
    const f = new FormData();
    f.set("photo", photo, "photo");
    f.set("vignette", petite, "vignette");
    const x = new XMLHttpRequest();
    x.open("POST", voie);
    for (const [k, v] of Object.entries(enteteCompte())) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => e.lengthComputable && progres(Math.min(99, Math.round((e.loaded / e.total) * 100)));
    x.onload = () => {
      let corps: Reponse["corps"] = null;
      try {
        corps = JSON.parse(x.responseText) as Reponse["corps"];
      } catch {
        // un corps illisible : le statut suffit
      }
      direSessionExpiree(x.status);
      fin({ statut: x.status, corps });
    };
    x.onerror = x.ontimeout = x.onabort = () => fin({ statut: 0, corps: null });
    arret.addEventListener("abort", () => x.abort());
    x.send(f);
  });
}

const oublier = (id: string) => void fetch(`/api/clone/photos/${id}`, { method: "DELETE", headers: enteteCompte(), keepalive: true }).catch(() => undefined);

/** Ce que la photo attend encore : rien pour une photo refusée, en panne, ou déjà déposée. */
const attend = (p: PhotoChoisie, code: CodePiece | null) => !code && !p.panne && !p.vue;

export function useDepotPhotos(agent: number) {
  const [photos, setPhotos] = useState<readonly PhotoChoisie[]>([]);
  // La liste la plus récente, lue par les envois en cours ; l'écran suit.
  const liste = useRef<readonly PhotoChoisie[]>([]);
  const petites = useRef(new Map<string, Blob>());
  const montre = useRef(false);
  const arrets = useRef(new Map<string, AbortController>());
  const enRoute = useRef({ petites: false, envois: false });
  const poser = useCallback((l: readonly PhotoChoisie[]) => {
    liste.current = l;
    setPhotos(l);
  }, []);
  const changer = useCallback((k: string, v: Partial<PhotoChoisie>) => poser(liste.current.map((p) => (p.k === k ? { ...p, ...v } : p))), [poser]);
  const voie = `/api/clone/agents/${agent}/photos`;

  const avancer = useCallback(() => {
    const la = (k: string) => liste.current.some((p) => p.k === k);
    const prochaine = (bonne: (p: PhotoChoisie) => boolean) => {
      const codes = codesDesPhotos(liste.current);
      return liste.current.find((p, i) => attend(p, codes[i]) && bonne(p));
    };
    const dessiner = async () => {
      if (enRoute.current.petites) return;
      enRoute.current.petites = true;
      for (let p = prochaine((x) => !petites.current.has(x.k)); p; p = prochaine((x) => !petites.current.has(x.k))) {
        const { k, fichier } = p;
        const b = await petiteImage(fichier);
        if (!la(k)) continue;
        if (!b) {
          changer(k, { code: CODES_PIECES.illisible });
          continue;
        }
        petites.current.set(k, b);
        if (montre.current) changer(k, { petite: URL.createObjectURL(b) });
        void envoyer();
      }
      enRoute.current.petites = false;
    };
    const envoyer = async () => {
      if (enRoute.current.envois) return;
      enRoute.current.envois = true;
      for (let p = prochaine((x) => petites.current.has(x.k)); p; p = prochaine((x) => petites.current.has(x.k))) {
        const { k, fichier } = p;
        const arret = new AbortController();
        arrets.current.set(k, arret);
        for (let n = 0; ; n++) {
          const petite = petites.current.get(k);
          if (!la(k) || !petite) break;
          const r = await poster(voie, fichier, petite, (v) => la(k) && changer(k, { progres: v }), arret.signal);
          const vue = r.statut === 201 ? photoDe(r.corps?.photo) : null;
          if (!la(k)) {
            if (vue) oublier(vue.id);
            break;
          }
          if (vue) {
            const src = liste.current.find((x) => x.k === k)?.petite;
            if (src) garder(vue.id, src);
            changer(k, { vue, progres: 100 });
            break;
          }
          if (estCodePiece(r.corps?.code)) {
            changer(k, { code: r.corps.code, progres: 0 });
            break;
          }
          // Une panne passagère se retente ; un autre refus, non. Elle reste en envoi pendant l'attente.
          const ms = attenteDepot(n, r.statut);
          changer(k, { progres: 0, panne: ms === null });
          if (ms === null) break;
          await pause(ms, arret.signal);
        }
        arrets.current.delete(k);
      }
      enRoute.current.envois = false;
    };
    void dessiner();
    void envoyer();
  }, [changer, voie]);

  // Le réseau ou l'onglet revenus : les photos en panne repartent.
  useEffect(() => {
    const reprendre = () => {
      if (document.hidden || !navigator.onLine || !liste.current.some((p) => p.panne)) return;
      poser(liste.current.map((p) => (p.panne ? { ...p, panne: false } : p)));
      avancer();
    };
    window.addEventListener("online", reprendre);
    document.addEventListener("visibilitychange", reprendre);
    return () => {
      window.removeEventListener("online", reprendre);
      document.removeEventListener("visibilitychange", reprendre);
    };
  }, [avancer, poser]);

  // L'écran quitté (ou caché : Next le garde, avec son état) rend les adresses de ses petites images, sauf celles que les bulles
  // montrent ; revenu, il les refait de celles qu'il a gardées.
  useLayoutEffect(() => {
    montre.current = true;
    const aRefaire = (p: PhotoChoisie) => !p.petite && petites.current.has(p.k);
    if (liste.current.some(aRefaire))
      poser(
        liste.current.map((p) => {
          if (!aRefaire(p)) return p;
          const petite = URL.createObjectURL(petites.current.get(p.k)!);
          if (p.vue) garder(p.vue.id, petite);
          return { ...p, petite };
        }),
      );
    return () => {
      montre.current = false;
      const aRendre = (p: PhotoChoisie) => !!p.petite && (!p.vue || PETITES.get(p.vue.id) !== p.petite);
      if (!liste.current.some(aRendre)) return;
      poser(
        liste.current.map((p) => {
          if (!aRendre(p)) return p;
          URL.revokeObjectURL(p.petite!);
          return { ...p, petite: undefined };
        }),
      );
    };
  }, [poser]);

  const joindre = useCallback(
    (fichiers: readonly File[]) => {
      const l = fichiers.map((f): PhotoChoisie => ({ k: `ph${++rang}`, fichier: f, nom: nomPiece(f.name) ?? f.name, taille: f.size, code: refusDePhoto(f), panne: false, progres: 0, vue: null }));
      poser([...liste.current, ...l]);
      avancer();
    },
    [avancer, poser],
  );
  const retirer = useCallback(
    (k: string) => {
      const p = liste.current.find((x) => x.k === k);
      poser(liste.current.filter((x) => x.k !== k));
      arrets.current.get(k)?.abort();
      petites.current.delete(k);
      if (p?.vue) {
        oublier(p.vue.id);
        PETITES.delete(p.vue.id);
      }
      if (p?.petite) URL.revokeObjectURL(p.petite);
      avancer(); // une place s'est faite pour une photo au-delà de la limite
    },
    [avancer, poser],
  );
  /**
   * Les photos déposées, prises par le message qui part. Les refusées s'en vont avec lui ; celles en panne attendent encore, les
   * seules dont la petite image reste à envoyer : rendue pour se déposer de nouveau, une photo la redessine.
   */
  const prendre = useCallback((): PhotoChoisie[] => {
    const codes = codesDesPhotos(liste.current);
    const prises = liste.current.filter((p, i) => p.vue && !codes[i]);
    for (const [i, p] of liste.current.entries()) if (codes[i] && p.petite) URL.revokeObjectURL(p.petite);
    poser(liste.current.filter((p, i) => !codes[i] && p.panne));
    for (const k of petites.current.keys()) if (!liste.current.some((p) => p.k === k)) petites.current.delete(k);
    return prises;
  }, [poser]);
  /** Un message refusé les rend au plateau ; `perdues` : la porte ne les a plus, elles se déposent de nouveau. */
  const rendre = useCallback(
    (l: readonly PhotoChoisie[], perdues = false) => {
      if (!l.length) return;
      poser([...(perdues ? l.map((p) => ({ ...p, vue: null, progres: 0 })) : l), ...liste.current]);
      avancer();
    },
    [avancer, poser],
  );

  const codes = codesDesPhotos(photos);
  return { photos, codes, enCours: photos.some((p, i) => attend(p, codes[i])), joindre, retirer, prendre, rendre };
}

/** Au-delà, une lecture sans réponse vaut un échec : les fichiers choisis ne restent pas sans se montrer. */
const LECTURE_MS = 5000;

/**
 * Le tri des fichiers joints : connecté au système de l'agence (`connecte`), une image est une photo d'annonce ; sinon, et pour
 * tout document, une pièce. Tant que personne ne l'a dit (null), les images attendent `lire`, et avec elles ce qui est joint
 * ensuite, dans l'ordre ; sans réponse, tout part en pièces. `trier` reçoit les fichiers, et si leurs images sont des photos. Une
 * conversation quittée entre-temps ne reçoit rien ; seulement cachée, elle reprend à son retour. `attend` : des fichiers ne sont
 * pas encore au plateau.
 */
export function useTri(connecte: boolean | null, lire: () => Promise<boolean | null>, trier: (fichiers: readonly File[], photos: boolean) => void) {
  const fichiers = useRef<File[]>([]);
  const enLecture = useRef(false);
  const montre = useRef(false);
  const [attend, setAttend] = useState(false);
  // Le dernier rendu : la lecture finit après lui.
  const vif = useRef({ connecte, lire, trier });
  useLayoutEffect(() => {
    vif.current = { connecte, lire, trier };
  });
  const vider = useCallback(async () => {
    if (enLecture.current || !fichiers.current.length) return;
    enLecture.current = true;
    const lu = await Promise.race([vif.current.lire(), new Promise<null>((fin) => setTimeout(() => fin(null), LECTURE_MS))]);
    enLecture.current = false;
    if (!montre.current) return;
    const l = fichiers.current;
    fichiers.current = [];
    setAttend(false);
    vif.current.trier(l, lu === true);
  }, []);
  useEffect(() => {
    montre.current = true;
    void vider();
    return () => {
      montre.current = false;
    };
  }, [vider]);
  const joindre = useCallback(
    (tous: readonly File[]) => {
      if (!fichiers.current.length && (vif.current.connecte !== null || !tous.some(estImage))) return vif.current.trier(tous, vif.current.connecte === true);
      fichiers.current.push(...tous);
      setAttend(true);
      void vider();
    },
    [vider],
  );
  return { joindre, attend };
}
