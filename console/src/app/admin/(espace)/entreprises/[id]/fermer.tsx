"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Échap ferme le dossier d'une entreprise, comme son voile : on revient à la liste. Une fenêtre, un menu ou une liste ouverts
// au-dessus du dossier se ferment d'abord, seuls.
export function FermerAuClavier() {
  const router = useRouter();
  useEffect(() => {
    const echap = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], .ko-fond')) return;
      router.push("/admin/entreprises", { scroll: false });
    };
    document.addEventListener("keydown", echap);
    return () => document.removeEventListener("keydown", echap);
  }, [router]);
  return null;
}
