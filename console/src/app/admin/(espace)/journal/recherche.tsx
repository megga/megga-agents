"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icone } from "@/components/admin/icones";
import { TA } from "@/lib/admin/textes";

// La recherche du journal : le texte part dans l'adresse (?q=) un instant après la frappe, la liste se relit côté serveur
// (le libellé des gestes, les noms des clients, les e-mails). Le membre choisi dans la pilule reste ; le geste ouvert, non.
export function RechercheJournal({ q, membre }: { q: string; membre: string | null }) {
  const router = useRouter();
  const [texte, setTexte] = useState(q);
  const premier = useRef(true);
  useEffect(() => {
    if (premier.current) {
      premier.current = false;
      return;
    }
    const t = setTimeout(() => {
      const p = new URLSearchParams();
      if (membre) p.set("membre", membre);
      if (texte.trim()) p.set("q", texte.trim());
      const s = p.toString();
      router.replace("/admin/journal" + (s ? "?" + s : ""), { scroll: false });
    }, 300);
    return () => clearTimeout(t);
  }, [texte, membre, router]);
  return (
    <label className="mx-1 flex h-[42px] flex-none items-center gap-2 rounded-full bg-carte px-3.5 text-faint">
      <Icone nom="chercher" className="size-[18px]" />
      <input
        type="search"
        aria-label={TA.chercherGeste}
        value={texte}
        onChange={(e) => setTexte(e.target.value)}
        className="h-full min-w-0 flex-1 border-0 bg-transparent text-[14px] text-ink outline-none"
      />
    </label>
  );
}
