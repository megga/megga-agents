import Link from "next/link";
import { Icone } from "@/components/admin/icones";
import { buttonVariants } from "@/components/ui/button";
import { T } from "@/lib/textes";

// La page de tout notFound(), à la racine seulement : jamais sous admin/, où elle s'afficherait dans la coquille pour un
// membre et différerait d'une adresse inconnue pour les autres (l'admin s'efface comme s'il n'existait pas). Sans mascotte,
// comme la toile Console MEGGA (Coquille, état Page introuvable) : la loupe dans sa case, le titre, le retour.
export default function PageIntrouvable() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-side px-4 py-10">
      <div className="trait flex w-full max-w-[400px] flex-col items-center rounded-[28px] bg-bg px-7 pt-7 pb-7 shadow-doux">
        <span aria-hidden className="grid size-12 place-items-center rounded-[14px] bg-side text-muted-ink">
          <Icone nom="chercher" />
        </span>
        <h1 className="mt-4 mb-5 text-center text-[24px] font-extrabold tracking-[-0.02em]">{T.pageIntrouvable}</h1>
        <Link href="/" className={buttonVariants({ variant: "outline", className: "h-11 w-full rounded-full text-[14.5px] font-semibold" })}>
          {T.retourAccueil}
        </Link>
      </div>
    </main>
  );
}
