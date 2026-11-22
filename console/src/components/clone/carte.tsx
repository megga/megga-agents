import { Tete } from "@/components/console/tete";

/** La carte des écrans du clone hors de l'espace (inscription, double authentification, code) : celle de la connexion. */
export function CarteClone({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-side px-4 py-10">
      <div className="trait w-full max-w-[420px] rounded-[28px] bg-bg px-7 pt-6 pb-7 shadow-doux">
        <Tete couleur={0} yeux={0} className="flotte mx-auto w-[120px]" />
        <h1 className="mt-3 mb-5 text-center text-[24px] font-extrabold tracking-[-0.02em]">{titre}</h1>
        {children}
      </div>
    </main>
  );
}

export const CHAMP = "h-11 rounded-xl bg-bg px-3.5 text-[15px] text-ink placeholder:text-faint";
export const ETIQUETTE = "text-[13px] font-semibold text-muted-ink";
export const BOUTON = "mt-1 h-11 w-full rounded-full text-[15px] font-bold disabled:opacity-100";

export function Erreur({ texte }: { texte: string | null }) {
  return texte ? (
    <p role="alert" className="m-0 text-[13.5px] font-semibold text-marque">
      {texte}
    </p>
  ) : null;
}
