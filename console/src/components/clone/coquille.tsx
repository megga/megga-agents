"use client";

import Link from "next/link";
import { usePathname, useRouter, useSelectedLayoutSegment } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { FournirHabitsCompte } from "@/components/compte/habits";
import { oublierPremiersPas, type Profil } from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";
import { enteteCompte, retenirCompteOnglet } from "./compte-onglet";
import { AvisHorsLigne, SessionExpiree } from "./etats";
import { IconeClone, type NomIconeClone } from "./icones";
import { FournirProfil, VisageClone } from "./mascotte";
import { reprendreThemeAuCompte } from "./preferences";
import { OuReglages } from "./reglages";
import { HABITS_COMPTE } from "./styles";

// La coquille du logiciel du titulaire (toile « Logiciel du clone », Rail et barre du bas ; lot 5 de l'audit). Sur ordinateur,
// la barre de gauche : les raccourcis (À valider avec son nombre, Journal, Apprendre), le clone, puis le titulaire en bas, qui
// ouvre ses réglages ; elle se rabat. Sous 700 de large (le cadre, @container), la barre du bas : Conversations, À valider,
// Journal, Apprendre ; Conversations montre la liste (la barre elle-même), où sont le clone et le titulaire. Ce qui n'a pas
// encore de moteur (chercher, nouvel agent, la Marketplace, les autres agents et les groupes) n'y est pas (Q10).

type Raccourci = { href: string; nom: string; icone: NomIconeClone };
const RACCOURCIS: Raccourci[] = [
  { href: "/clone/a-valider", nom: TC.aValider, icone: "aValider" },
  { href: "/clone/journal", nom: TC.journal, icone: "journal" },
  { href: "/clone/apprendre", nom: TC.apprendre.titre, icone: "apprendre" },
];

/** Téléphone : montrer la liste (la conversation l'ouvre depuis son en-tête, comme la toile). */
const ListeContexte = createContext<() => void>(() => {});
export const useOuvrirListe = () => useContext(ListeContexte);

/** La palette du logiciel et Poppins aussi pour ce qui s'ouvre hors de la coquille (fenêtres, listes), tant qu'elle est ouverte. */
function ActiverLogiciel({ classes }: { classes: string }) {
  useEffect(() => {
    const racine = document.documentElement;
    const ajoutees = ["logiciel-actif", ...classes.split(/\s+/).filter(Boolean)];
    racine.classList.add(...ajoutees);
    return () => racine.classList.remove(...ajoutees);
  }, [classes]);
  return null;
}

/** La barre rabattue ou non, gardée sur l'appareil (comme la toile, « clone-barre ») ; en mémoire si le stockage est refusé. */
const ABONNES = new Set<() => void>();
let barreEnMemoire: boolean | null = null;
function barreRabattue(): boolean {
  if (barreEnMemoire !== null) return barreEnMemoire;
  try {
    return localStorage.getItem("clone-barre") === "repliee";
  } catch {
    return false;
  }
}
function suivreBarre(f: () => void) {
  ABONNES.add(f);
  window.addEventListener("storage", f);
  return () => {
    ABONNES.delete(f);
    window.removeEventListener("storage", f);
  };
}
function rabattreBarre(r: boolean) {
  barreEnMemoire = r;
  try {
    localStorage.setItem("clone-barre", r ? "repliee" : "ouverte");
  } catch {
    // le choix vaut pour cette page seulement
  }
  ABONNES.forEach((f) => f());
}

/** Le nombre de propositions qui attendent l'accord du titulaire (encore ouvertes), relu à chaque écran : rien tant qu'il est inconnu. */
function useAValider(chemin: string): number | null {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    let vivant = true;
    void fetch("/api/clone/a-valider", { cache: "no-store", headers: enteteCompte() })
      .then((r) => (r.ok ? (r.json() as Promise<{ expire?: string }[]>) : null))
      .catch(() => null)
      .then((l) => {
        if (vivant && Array.isArray(l)) setN(l.filter((c) => !c.expire || Date.parse(c.expire) > Date.now()).length);
      });
    return () => {
      vivant = false;
    };
  }, [chemin]);
  return n;
}

export function Coquille({
  prenom,
  utilisateur,
  profil,
  police,
  reglages,
  children,
}: {
  /** Le titulaire, en bas de la barre : il ouvre ses Réglages. */
  prenom: string;
  /** Son compte : les réponses d'onboarding d'un autre compte ne restent pas dans ce navigateur. */
  utilisateur: string;
  /** Son clone, choisi à l'onboarding : une valeur venue du serveur, stable d'un rendu à l'autre. */
  profil: Profil;
  /** Les classes de la police (Poppins), posées aussi sur html pour les fenêtres. */
  police: string;
  /** Les Réglages ouverts par-dessus l'écran en cours (route interceptée), sinon rien. */
  reglages: React.ReactNode;
  children: React.ReactNode;
}) {
  const chemin = usePathname();
  // Un autre compte connecté avant sur ce navigateur : rien de ses réponses d'onboarding ne reste (lot 6), même si celui-ci
  // n'ouvre jamais l'onboarding.
  useEffect(() => {
    try {
      oublierPremiersPas(localStorage, utilisateur);
    } catch {
      // le stockage refusé : rien n'y est gardé
    }
  }, [utilisateur]);
  // Les gestes de l'onglet portent son compte : une route ne sert jamais celui d'un autre (compte-onglet.ts).
  useEffect(() => retenirCompteOnglet(utilisateur), [utilisateur]);
  // Le thème choisi sur cet appareil avant que le compte le garde passe au compte, une fois (les e-mails le suivent).
  useEffect(() => void reprendreThemeAuCompte(utilisateur), [utilisateur]);
  // Les Réglages ouverts par leur adresse sont l'écran lui-même ; ouverts par-dessus un écran, ils sont dans leur case.
  const reglagesEnPage = useSelectedLayoutSegment() === "reglages";
  const router = useRouter();
  const nombre = useAValider(chemin);
  // Téléphone : la liste (la barre en plein écran) à la place de l'écran ; elle se referme dès qu'on va ailleurs.
  const [liste, setListe] = useState(false);
  // Une valeur stable : une nouvelle à chaque rendu (le compte d'À valider qui arrive) obligerait React à refaire côté
  // navigateur l'écran encore en chargement (loading.tsx), et le contenu venu ensuite du serveur resterait caché dans la page.
  const ouvrirListe = useCallback(() => setListe(true), []);
  const [cheminVu, setCheminVu] = useState(chemin);
  if (chemin !== cheminVu) {
    setCheminVu(chemin);
    if (chemin !== "/clone") setListe(false);
  }
  const repliee = useSyncExternalStore(suivreBarre, barreRabattue, () => false);
  const replier = () => rabattreBarre(!repliee);
  const surConversation = chemin === "/clone";
  const nb = nombre ? String(nombre) : null;

  return (
    <FournirProfil value={profil}>
    <FournirHabitsCompte habits={HABITS_COMPTE}>
      <ListeContexte.Provider value={ouvrirListe}>
        <div className={`logiciel-clone ${police} @container h-dvh overflow-hidden bg-c-fond text-c-texte-2 antialiased`}>
          <ActiverLogiciel classes={police} />
          <div className="flex h-full @max-[700px]:flex-col">
            <nav
              aria-label={TC.vosAgents}
              data-repliee={repliee || undefined}
              className={`group/barre flex h-full w-[272px] flex-none flex-col bg-c-barre text-[14px] leading-5 transition-[width] duration-250 ease-[cubic-bezier(.22,1,.36,1)] data-repliee:w-[72px] @max-[700px]:w-full @max-[700px]:data-repliee:w-full ${liste ? "@max-[700px]:min-h-0 @max-[700px]:flex-1" : "@max-[700px]:hidden"}`}
            >
              <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2.5 pt-3.5 pb-2.5 [scrollbar-width:none] group-data-repliee/barre:items-center group-data-repliee/barre:px-2 @max-[700px]:group-data-repliee/barre:items-stretch @max-[700px]:group-data-repliee/barre:px-2.5">
                <div className="flex gap-1.5 px-1 pb-2.5 group-data-repliee/barre:px-0 @max-[700px]:hidden">
                  <button
                    type="button"
                    onClick={replier}
                    aria-label={repliee ? TC.ouvrirBarre : TC.rabattreBarre}
                    aria-expanded={!repliee}
                    className="ml-auto grid size-10 place-items-center rounded-xl text-c-texte-2 hover:bg-c-eleve hover:text-c-texte group-data-repliee/barre:ml-0"
                  >
                    <IconeClone nom={repliee ? "chevronDroite" : "chevronGauche"} className="size-[18px]" />
                  </button>
                </div>
                {RACCOURCIS.map((r) => {
                  const actif = chemin === r.href || chemin.startsWith(`${r.href}/`);
                  return (
                    <Link
                      key={r.href}
                      href={r.href}
                      aria-current={actif ? "page" : undefined}
                      className={`flex h-10 flex-none items-center gap-3 rounded-[10px] px-3 text-[14px] font-medium no-underline group-data-repliee/barre:size-11 group-data-repliee/barre:justify-center group-data-repliee/barre:gap-0 group-data-repliee/barre:px-0 group-data-repliee/barre:text-[0px] @max-[700px]:hidden ${actif ? "bg-c-champ text-c-texte" : "text-c-texte-2 hover:bg-c-eleve hover:text-c-texte"}`}
                    >
                      <IconeClone nom={r.icone} />
                      {r.nom}
                      {r.icone === "aValider" && nb && <span className={`ml-auto group-data-repliee/barre:hidden ${actif ? "text-c-texte" : "text-c-texte-2"}`}>{nb}</span>}
                    </Link>
                  );
                })}
                <div className="h-3 flex-none @max-[700px]:hidden" />
                <Link
                  href="/clone"
                  aria-current={surConversation ? "page" : undefined}
                  onClick={() => setListe(false)}
                  className={`flex min-h-[52px] flex-none items-center gap-2.5 rounded-xl px-2.5 py-2 text-c-texte no-underline group-data-repliee/barre:size-14 group-data-repliee/barre:justify-center group-data-repliee/barre:p-0 @max-[700px]:group-data-repliee/barre:size-auto @max-[700px]:group-data-repliee/barre:justify-start @max-[700px]:group-data-repliee/barre:px-2.5 ${surConversation && !liste ? "bg-c-champ" : "hover:bg-c-eleve"}`}
                >
                  <VisageClone className="size-9 group-data-repliee/barre:size-10" />
                  <span className="flex min-w-0 flex-1 flex-col group-data-repliee/barre:hidden @max-[700px]:group-data-repliee/barre:flex">
                    <b className="text-[14px] leading-5 font-medium">{profil.nom}</b>
                    <span className="truncate text-[12.5px] leading-[18px] text-c-texte-2">{TC.votreClone}</span>
                  </span>
                </Link>
              </div>
              <div className="flex-none px-2.5 pt-2 pb-3 group-data-repliee/barre:p-2 @max-[700px]:group-data-repliee/barre:px-2.5">
                <Link
                  href="/clone/reglages"
                  aria-label={`${prenom}, ${TC.reglages}`}
                  aria-current={chemin.startsWith("/clone/reglages") ? "page" : undefined}
                  className={`${MOI} ${chemin.startsWith("/clone/reglages") ? "bg-c-champ" : ""}`}
                >
                  <CarteMoi prenom={prenom} />
                </Link>
              </div>
            </nav>
            {/* Avant l'écran : ses requêtes du premier rendu sont déjà surveillées (les effets passent dans cet ordre). */}
            <SessionExpiree />
            <main className={`flex min-h-0 min-w-0 flex-1 flex-col ${liste ? "@max-[700px]:hidden" : ""}`}>
              <AvisHorsLigne />
              <OuReglages.Provider value={reglagesEnPage ? "page" : null}>{children}</OuReglages.Provider>
            </main>
            <OuReglages.Provider value="case">{reglages}</OuReglages.Provider>
            <nav aria-label={TC.navigation} className="hidden h-[68px] flex-none bg-c-barre px-1 pb-[env(safe-area-inset-bottom)] @max-[700px]:flex">
              <BoutonBas
                nom={TC.conversations}
                icone="conversations"
                actif={surConversation}
                onClick={() => {
                  setListe(true);
                  if (!surConversation) router.push("/clone");
                }}
              />
              {RACCOURCIS.map((r) => (
                <LienBas key={r.href} {...r} actif={chemin === r.href || chemin.startsWith(`${r.href}/`)} nombre={r.icone === "aValider" ? nb : null} />
              ))}
            </nav>
          </div>
        </div>
      </ListeContexte.Provider>
    </FournirHabitsCompte>
    </FournirProfil>
  );
}

const BAS = "flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px] leading-[14px] font-medium no-underline";

function LienBas({ href, nom, icone, actif, nombre }: Raccourci & { actif: boolean; nombre: string | null }) {
  return (
    <Link href={href} aria-current={actif ? "page" : undefined} className={`${BAS} ${actif ? "text-c-texte" : "text-c-texte-3"}`}>
      <span className="relative">
        <IconeClone nom={icone} className="size-6" />
        {nombre && <span className="absolute top-[-4px] left-full ml-0.5 text-[11px] font-semibold text-c-texte">{nombre}</span>}
      </span>
      {nom}
    </Link>
  );
}

function BoutonBas({ nom, icone, actif, onClick }: { nom: string; icone: NomIconeClone; actif: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-current={actif ? "page" : undefined} className={`${BAS} ${actif ? "text-c-texte" : "text-c-texte-3"}`}>
      <IconeClone nom={icone} className="size-6" />
      {nom}
    </button>
  );
}

/** Le titulaire en bas de la barre (la toile, .b-moi) : son initiale, son prénom et l'engrenage des réglages. */
export function CarteMoi({ prenom }: { prenom: string }) {
  return (
    <>
      <span className="grid size-[34px] flex-none place-items-center rounded-[11px] bg-c-texte text-[14px] font-semibold text-c-fond">{(prenom.trim()[0] ?? "").toUpperCase()}</span>
      <span className="min-w-0 flex-1 truncate text-left group-data-repliee/barre:hidden @max-[700px]:group-data-repliee/barre:inline">{prenom}</span>
      <IconeClone nom="reglages" className="ml-auto size-[18px] text-c-texte-3 group-data-repliee/barre:hidden @max-[700px]:group-data-repliee/barre:block" />
    </>
  );
}

/** Les classes du titulaire en bas de la barre, en lien ou en bouton. */
export const MOI =
  "flex w-full items-center gap-2.5 rounded-[14px] border-0 bg-transparent px-2.5 py-2 text-[14.5px] font-semibold text-c-texte no-underline hover:bg-c-eleve aria-expanded:bg-c-champ group-data-repliee/barre:size-14 group-data-repliee/barre:justify-center group-data-repliee/barre:p-2 @max-[700px]:group-data-repliee/barre:size-auto @max-[700px]:group-data-repliee/barre:justify-start @max-[700px]:group-data-repliee/barre:px-2.5";
