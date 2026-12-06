import { notFound } from "next/navigation";
import { NotesDossier } from "@/components/admin/note";
import { peut } from "@/lib/admin/acces";
import { gardePage } from "@/lib/admin/garde";

// Argent (toile Console MEGGA, Argent.dc.html) : ouvert avec couts.voir (les entreprises, et l'argent des clones) ou
// clones.voir (le parrainage des clones). Chaque page revérifie ses droits (commun.ts) : une mise en page ne se rejoue pas à
// la navigation. Les toasts d'après un geste (NotesDossier) valent pour tout l'écran.
export default async function LayoutArgent({ children }: LayoutProps<"/admin/argent">) {
  const a = await gardePage();
  if (!peut(a, "couts.voir") && !peut(a, "clones.voir")) notFound();
  return <NotesDossier>{children}</NotesDossier>;
}

export const instant = false;
