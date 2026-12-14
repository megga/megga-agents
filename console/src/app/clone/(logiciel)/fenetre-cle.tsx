"use client";

import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { ActionsFenetre, BOUTON, BOUTON2_FEN } from "@/components/clone/fenetre";
import { useCouleurClone } from "@/components/clone/agents";
import { VisageClone } from "@/components/clone/mascotte";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { AVIS_CLE, type AvisCle, applicationDe, type ChampCle, champValide, lireAvisRetour, nomDuChamp, texteAvis, valeurEnvoyee } from "@/lib/clone-cle";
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
 * Le retour d'une page d'accord pour cette application (lib/clone-cle.ts, lireAvisRetour) : la fenêtre se rouvre avec l'avis
 * laissé par la page de retour, ou sans avis (l'étape de l'adresse). Une fois par page.
 */
export function avisRetour(service: string | null, retour: "refuse" | "erreur" | null): { avis: AvisCle | null } | null {
  if (!retour || !service || pris.has(service)) return null;
  let stockage: Storage | null = null;
  try {
    stockage = sessionStorage;
  } catch {
    // stockage refusé : l'adresse seule
  }
  const a = lireAvisRetour(stockage, service, retour);
  if (a) pris.add(service);
  return a;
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
  champs: champsDonnes,
  accord: accordDonne = false,
  adresse,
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
  /** Les champs, tels que la carte ou la liste des outils les donnent ; sans eux (une ancienne carte), la fenêtre relit la liste. */
  champs?: ChampCle[];
  /** La page d'accord de l'éditeur d'abord (WordPress, WooCommerce). */
  accord?: boolean;
  /** L'adresse du site que le clone connaît (la carte) : le champ de l'adresse en part. */
  adresse?: string;
  /** D'où la fenêtre grandit (le bouton qui l'ouvre). */
  depart?: string;
  depuis: "conversation" | "reglages";
  /** L'avis d'un retour de page d'accord, montré à l'ouverture. */
  avisInitial?: AvisCle | null;
  /** Après une connexion : relire la carte ou la liste. */
  apres: () => Promise<void>;
}) {
  const application = applicationDe(service) ?? "";
  // La couleur du clone, celle de ses bulles (la toile, .cx-moi) : un aplat plein, jamais une couleur transparente.
  const couleur = useCouleurClone();
  const [lu, setLu] = useState<{ champs: ChampCle[]; accord: boolean } | null>(null);
  // Notre liste des outils illisible (une ancienne carte) : la fenêtre le dit, jamais au nom de l'application.
  const [souciListe, setSouciListe] = useState(false);
  const donnes = champsDonnes ? { champs: champsDonnes, accord: accordDonne } : lu;
  const [valeurs, setValeurs] = useState<Record<string, string>>({});
  const [mal, setMal] = useState<string[]>([]);
  // Un compteur : chaque essai mal formé rejoue la secousse (deux animations pareilles, en alternance, comme la toile).
  const [faux, setFaux] = useState(0);
  const [avis, setAvis] = useState<AvisCle | null>(avisInitial);
  const [attente, setAttente] = useState(false);
  const [secours, setSecours] = useState(false);
  const champsRef = useRef<Record<string, HTMLInputElement | null>>({});
  // Le champ à prendre au clavier après la secousse, une fois rendu.
  const aPrendre = useRef<string | null>(null);
  // L'essai en cours : fermer la fenêtre l'abandonne, sa réponse n'y change plus rien.
  const essai = useRef(0);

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
      setSouciListe(false);
    }
  }

  // Une ancienne carte, sans ses champs : la liste des outils, relue.
  useEffect(() => {
    if (!ouvert || champsDonnes) return;
    let fini = false;
    void lireJson<ServeurOutils[]>("/api/clone/outils/liste").then((l) => {
      if (fini) return;
      const x = l?.find((y) => y.id === service);
      if (x?.champs) setLu({ champs: x.champs, accord: !!x.accord });
      else setSouciListe(true);
    });
    return () => {
      fini = true;
    };
  }, [ouvert, champsDonnes, service]);

  // Le champ qui tremble, pris au clavier après le rendu de la secousse.
  useEffect(() => {
    const n = aPrendre.current;
    aPrendre.current = null;
    if (n) champsRef.current[n]?.focus();
  }, [faux]);

  // La page d'accord d'abord (l'adresse seule), sauf après son absence : tous les champs, l'adresse gardée.
  const parAccord = !!donnes?.accord && !secours;
  const tous = donnes?.champs ?? [];
  const champs: ChampCle[] = parAccord ? tous.filter((c) => c.sorte === "adresse").slice(0, 1) : tous;
  const valeur = (c: ChampCle) => valeurs[c.nom] ?? (c.sorte === "adresse" && adresse ? adresse : (c.defaut ?? ""));

  /** Des champs qui tremblent, et le premier pris au clavier. */
  const secouer = (noms: string[]) => {
    setMal(noms);
    aPrendre.current = noms[0] ?? null;
    setFaux((n) => n + 1);
  };

  /** Fermer, même en attente : l'essai en cours est abandonné. */
  const abandonner = () => {
    essai.current += 1;
    fermer();
  };

  async function agir() {
    if (attente || !champs.length) return;
    // La forme de chaque champ, vérifiée à l'écran avant l'envoi ; le clone reste juge.
    const refuses = champs.filter((c) => !champValide(application, c, valeur(c))).map((c) => c.nom);
    setAvis(null);
    if (refuses.length) return secouer(refuses);
    setMal([]);
    setAttente(true);
    const n = essai.current;
    if (parAccord) {
      const r = await poster("/api/clone/outils/accord", { application, adresse: valeurEnvoyee(application, champs[0], valeur(champs[0])), depuis });
      // Fermée entre-temps : rien ne part vers la page d'accord.
      if (n !== essai.current) return;
      // La page d'accord de l'éditeur : la fenêtre reste en attente jusqu'au départ.
      if (r.ok && typeof r.corps.url === "string") return window.location.assign(r.corps.url);
      setAttente(false);
      if (r.corps.code === "deja") {
        fermer();
        await apres();
        return;
      }
      if (r.corps.code === "secours") return setSecours(true);
      if (r.corps.code === "adresse" || r.corps.code === "invalide") return secouer([champs[0].nom]);
      return setAvis(AVIS_CLE.includes(r.corps.code as AvisCle) ? (r.corps.code as AvisCle) : "indispo");
    }
    const cle = Object.fromEntries(champs.map((c) => [c.nom, valeurEnvoyee(application, c, valeur(c))]));
    const r = await poster("/api/clone/outils/cle", { application, cle });
    const fait = r.ok || r.corps.code === "deja";
    // Fermée entre-temps : seule la carte ou la liste relue dit ce qu'il en est.
    if (n !== essai.current) {
      if (fait) await apres();
      return;
    }
    setAttente(false);
    if (fait) {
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

  const texteAvisVu = souciListe ? TC.erreurBranchement : avis ? texteAvis(avis, nom) : null;

  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && abandonner()}>
      <DialogContent
        showCloseButton={false}
        className="cx-fen flex max-h-[calc(100dvh-32px)] w-[calc(100%-32px)] max-w-[400px] flex-col gap-5 overflow-y-auto rounded-[26px] p-[26px] [scrollbar-width:none] sm:max-w-[400px] [&::-webkit-scrollbar]:hidden"
        style={depart ? ({ "--depart": depart } as CSSProperties) : undefined}
      >
        <div className="mx-auto mt-1.5 flex flex-none items-center gap-3" aria-hidden="true">
          <span
            className="grid size-16 flex-none place-items-center rounded-2xl bg-[color-mix(in_srgb,var(--b)_var(--c-mix-bulle),var(--c-fond))]"
            style={{ "--b": couleur } as CSSProperties}
          >
            <VisageClone className="size-11" />
          </span>
          <span className={`cx-trait${attente ? " attend" : ""}`} />
          {tuile}
        </div>
        <DialogTitle className="m-0 text-center text-[22px] leading-7 font-medium tracking-[-0.5px] text-c-texte">{TC.seConnecterA(nom)}</DialogTitle>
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
          aria-busy={attente || undefined}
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
          {texteAvisVu && (
            <p className="m-0 -mt-1.5 text-center text-[14px] leading-5 text-c-rouge" role="alert">
              {texteAvisVu}
            </p>
          )}
          <ActionsFenetre>
            <button type="button" className={BOUTON2_FEN} onClick={abandonner}>
              {TC.annuler}
            </button>
            {/* En attente, le bouton seul (la toile, .btn.attend) : estompé, sans clic ; les champs et « Annuler » restent. */}
            <button
              type="submit"
              className={`${BOUTON}${attente ? " pointer-events-none bg-eteint-fond! text-eteint-texte!" : ""}`}
              aria-disabled={attente || undefined}
              disabled={!champs.length}
            >
              {attente ? TC.connexionEnCours : parAccord ? TC.continuer : TC.connecter}
            </button>
          </ActionsFenetre>
        </form>
      </DialogContent>
    </Dialog>
  );
}
