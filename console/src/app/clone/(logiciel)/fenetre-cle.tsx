"use client";

import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { ActionsFenetre, BOUTON, BOUTON2_FEN } from "@/components/clone/fenetre";
import { VisageClone } from "@/components/clone/mascotte";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  AVIS_CLE,
  AVIS_RETOUR,
  type AvisCle,
  applicationDe,
  type ChampCle,
  champValide,
  nomDuChamp,
  texteAvis,
  valeurEnvoyee,
} from "@/lib/clone-cle";
import type { ServeurOutils } from "@/lib/clone-outils";
import { TC } from "@/lib/textes-clone";
import { lireJson, poster } from "./gestes";

// La fenêtre « Se connecter à … » d'une application à clé (sous-lot 26.8, toile Main et Applications, cx-fen), la même dans la
// conversation et dans les Réglages : le clone et l'application côte à côte, ce que l'accès permet, puis les champs, chacun
// nommé dans le champ. Un champ mal formé tremble ; la réponse de l'application s'écrit sous les champs. WordPress et
// WooCommerce demandent seulement l'adresse, puis la page d'accord de l'éditeur ; sans elle, tous les champs, l'adresse gardée.

/** Les retours déjà pris sur cette page : une seule fenêtre se rouvre, même si la carte revient plusieurs fois dans le fil. */
const pris = new Set<string>();

/**
 * L'avis d'un retour de page d'accord pour cette application (ou celle que la page de retour a nommée) : pris une fois, puis
 * effacé. retour : ce que dit l'adresse (refuse, erreur) ; sans lui, rien.
 */
export function avisRetour(service: string | null, retour: "refuse" | "erreur" | null): { service: string; avis: AvisCle } | null {
  if (!retour) return null;
  let garde: { service: string; avis: AvisCle } | null = null;
  try {
    const v = JSON.parse(sessionStorage.getItem(AVIS_RETOUR) ?? "null") as { service?: unknown; avis?: unknown } | null;
    if (v && typeof v.service === "string" && AVIS_CLE.includes(v.avis as AvisCle)) garde = { service: v.service, avis: v.avis as AvisCle };
  } catch {
    // sans stockage lisible, l'adresse seule
  }
  const s = service ?? garde?.service ?? null;
  if (!s || !applicationDe(s) || pris.has(s)) return null;
  pris.add(s);
  if (garde?.service === s) {
    try {
      sessionStorage.removeItem(AVIS_RETOUR);
    } catch {
      // déjà pris : la marque de la page suffit
    }
    return { service: s, avis: garde.avis };
  }
  return { service: s, avis: retour === "refuse" ? "refus" : "indispo" };
}

/** Un champ de la fenêtre (la toile, .cx-cle) : le champ du thème, sans liseré ; le trait fin au clavier, rouge s'il est mal formé. */
const CHAMP_CLE =
  "block h-12 w-full rounded-xl border-0 bg-c-champ px-3.5 text-[15px] text-c-texte outline-none placeholder:text-c-texte-3 focus-visible:shadow-[inset_0_0_0_var(--fin)_var(--c-texte-3)] aria-invalid:shadow-[inset_0_0_0_var(--fin)_var(--c-rouge-texte)]";

export function FenetreCle({
  ouvert,
  fermer,
  service,
  nom,
  tuile,
  serveur,
  depart = "",
  depuis,
  avisInitial = null,
  apres,
}: {
  ouvert: boolean;
  fermer: () => void;
  /** Le serveur de l'application à clé : « k-<nom court> ». */
  service: string;
  nom: string;
  /** La grande tuile de l'application (son logo, ou son initiale). */
  tuile: ReactNode;
  /** Le serveur tel que la liste des outils le donne (ses champs) ; sans lui, la fenêtre relit la liste en s'ouvrant. */
  serveur?: ServeurOutils;
  /** D'où la fenêtre grandit (le bouton qui l'ouvre). */
  depart?: string;
  depuis: "conversation" | "reglages";
  /** L'avis d'un retour de page d'accord, montré à l'ouverture. */
  avisInitial?: AvisCle | null;
  /** Après une connexion : relire la carte ou la liste. */
  apres: () => Promise<void>;
}) {
  const application = applicationDe(service) ?? "";
  const [lu, setLu] = useState<ServeurOutils | null>(null);
  const s = serveur ?? lu;
  const [valeurs, setValeurs] = useState<Record<string, string>>({});
  const [mal, setMal] = useState<string[]>([]);
  // Un compteur : chaque essai mal formé rejoue la secousse (deux animations pareilles, en alternance, comme la toile).
  const [faux, setFaux] = useState(0);
  const [avis, setAvis] = useState<AvisCle | null>(avisInitial);
  const [attente, setAttente] = useState(false);
  const [secours, setSecours] = useState(false);
  const champsRef = useRef<Record<string, HTMLInputElement | null>>({});

  // Rouverte : tout repart de zéro, l'avis d'un retour compris.
  const [ouverte, setOuverte] = useState(ouvert);
  if (ouvert !== ouverte) {
    setOuverte(ouvert);
    if (ouvert) {
      setValeurs({});
      setMal([]);
      setAvis(avisInitial);
      setAttente(false);
      setSecours(false);
    }
  }

  // Ouverte depuis la conversation : les champs viennent de la liste des outils, relue.
  useEffect(() => {
    if (!ouvert || serveur) return;
    let fini = false;
    void lireJson<ServeurOutils[]>("/api/clone/outils/liste").then((l) => {
      if (fini) return;
      const x = l?.find((y) => y.id === service);
      if (x?.champs) setLu(x);
      else setAvis("indispo");
    });
    return () => {
      fini = true;
    };
  }, [ouvert, serveur, service]);

  // La page d'accord d'abord (l'adresse seule), sauf après son absence : tous les champs, l'adresse gardée.
  const parAccord = !!s?.accord && !secours;
  const tous = s?.champs ?? [];
  const champs: ChampCle[] = parAccord ? tous.filter((c) => c.sorte === "adresse").slice(0, 1) : tous;
  const valeur = (c: ChampCle) => valeurs[c.nom] ?? c.defaut ?? "";

  /** Des champs qui tremblent, et le premier pris au clavier. */
  const secouer = (noms: string[]) => {
    setMal(noms);
    setFaux((n) => n + 1);
    champsRef.current[noms[0]]?.focus();
  };

  async function agir() {
    if (attente || !champs.length) return;
    // La forme de chaque champ, vérifiée à l'écran avant l'envoi ; le clone reste juge.
    const refuses = champs.filter((c) => !champValide(application, c, valeur(c))).map((c) => c.nom);
    setAvis(null);
    if (refuses.length) return secouer(refuses);
    setMal([]);
    setAttente(true);
    if (parAccord) {
      const r = await poster("/api/clone/outils/accord", { application, adresse: valeurEnvoyee(application, champs[0], valeur(champs[0])), depuis });
      // La page d'accord de l'éditeur : la fenêtre reste en attente jusqu'au départ.
      if (r.ok && typeof r.corps.url === "string") return window.location.assign(r.corps.url);
      setAttente(false);
      if (r.corps.code === "secours") return setSecours(true);
      if (r.corps.code === "adresse" || r.corps.code === "invalide") return secouer([champs[0].nom]);
      return setAvis(AVIS_CLE.includes(r.corps.code as AvisCle) ? (r.corps.code as AvisCle) : "indispo");
    }
    const cle = Object.fromEntries(champs.map((c) => [c.nom, valeurEnvoyee(application, c, valeur(c))]));
    const r = await poster("/api/clone/outils/cle", { application, cle });
    setAttente(false);
    if (r.ok || r.corps.code === "deja") {
      fermer();
      await apres();
      return;
    }
    if (r.corps.code === "refusee") {
      setAvis("refusee");
      return secouer(champs.filter((c) => c.secret).map((c) => c.nom));
    }
    if (r.corps.code === "adresse") return secouer(champs.filter((c) => c.sorte === "adresse").map((c) => c.nom));
    if (r.corps.code === "invalide") return secouer(champs.map((c) => c.nom));
    setAvis(AVIS_CLE.includes(r.corps.code as AvisCle) ? (r.corps.code as AvisCle) : "indispo");
  }

  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && !attente && fermer()}>
      <DialogContent
        showCloseButton={false}
        className="cx-fen flex max-h-[calc(100dvh-32px)] w-[calc(100%-32px)] max-w-[400px] flex-col gap-5 overflow-y-auto rounded-[26px] p-7 [scrollbar-width:thin] max-[400px]:px-5 sm:max-w-[400px]"
        style={depart ? ({ "--depart": depart } as CSSProperties) : undefined}
      >
        <div className="mx-auto mt-1.5 flex flex-none items-center gap-3" aria-hidden="true">
          <span className="grid size-16 flex-none place-items-center rounded-2xl bg-c-accent-doux">
            <VisageClone className="size-11" />
          </span>
          <span className={`cx-trait${attente ? " attend" : ""}`} />
          {tuile}
        </div>
        <DialogTitle className="m-0 text-center text-[22px] leading-7 font-medium tracking-[-0.6px] text-c-texte">{TC.seConnecterA(nom)}</DialogTitle>
        <div className="flex flex-none flex-col gap-0.5 rounded-[18px] bg-c-champ p-1.5">
          {TC.droitsConnexion(nom, parAccord).map((d) => (
            <div key={d.k} className="flex justify-between gap-3 px-3 py-[9px] text-[14.5px] leading-[21px] whitespace-nowrap">
              <span>{d.k}</span>
              <span className="text-right text-c-texte-2">{d.v}</span>
            </div>
          ))}
        </div>
        <form
          noValidate
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            void agir();
          }}
        >
          {champs.length > 0 && (
            <div className="flex flex-col gap-2">
              {champs.map((c) => {
                const id = `cx-${service}-${c.nom}`;
                const nomChamp = nomDuChamp(application, c);
                const tremble = mal.includes(c.nom);
                return (
                  <div key={c.nom}>
                    <label className="sr-only" htmlFor={id}>
                      {nomChamp}
                    </label>
                    <input
                      ref={(el) => {
                        champsRef.current[c.nom] = el;
                      }}
                      id={id}
                      className={`${CHAMP_CLE}${tremble ? (faux % 2 ? " cx-faux-a" : " cx-faux-b") : ""}`}
                      type={c.secret ? "password" : c.sorte === "adresse" ? "url" : "text"}
                      inputMode={c.sorte === "adresse" ? "url" : c.sorte === "identifiant" ? "email" : "text"}
                      autoComplete="off"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      placeholder={nomChamp}
                      aria-invalid={tremble || undefined}
                      disabled={attente}
                      value={valeur(c)}
                      onChange={(e) => {
                        const v = e.target.value;
                        setValeurs((x) => ({ ...x, [c.nom]: v }));
                        setMal((x) => x.filter((n) => n !== c.nom));
                        setAvis(null);
                      }}
                    />
                  </div>
                );
              })}
            </div>
          )}
          {avis && (
            <p className="m-0 -mt-1.5 text-center text-[14px] leading-5 text-c-rouge" role="alert">
              {texteAvis(avis, nom)}
            </p>
          )}
          <ActionsFenetre>
            <button type="button" className={BOUTON2_FEN} disabled={attente} onClick={fermer}>
              {TC.annuler}
            </button>
            <button type="submit" className={BOUTON} disabled={attente || !champs.length}>
              {attente ? TC.connexionEnCours : parAccord ? TC.continuer : TC.connecter}
            </button>
          </ActionsFenetre>
        </form>
      </DialogContent>
    </Dialog>
  );
}
