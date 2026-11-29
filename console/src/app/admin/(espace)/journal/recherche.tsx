"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Icone } from "@/components/admin/icones";
import { TA } from "@/lib/admin/textes";

// La recherche du journal : le texte part dans l'adresse (?q=) un instant après la frappe, la liste se relit côté serveur
// (le libellé des gestes, les noms des clients, les e-mails). Le membre choisi dans la pilule reste ; le geste ouvert, non.
// Rien ne part tant que le texte est celui de l'adresse : au retour sur une page que la console gardait cachée (ses effets
// se rejouent), le geste ouvert et « Plus anciens » restent. Une adresse changée d'ailleurs (le rail, un lien) se reprend.
export function RechercheJournal({ q, membre }: { q: string; membre: string | null }) {
  const router = useRouter();
  const [texte, setTexte] = useState(q);
  const [qVu, setQVu] = useState(q);
  const [envoye, setEnvoye] = useState(q); // le dernier texte parti dans l'adresse
  if (q !== qVu) {
    setQVu(q);
    if (q !== envoye) setTexte(q);
  }
  useEffect(() => {
    const voulu = texte.trim();
    if (voulu === q) return;
    const t = setTimeout(() => {
      setEnvoye(voulu);
      const p = new URLSearchParams();
      if (membre) p.set("membre", membre);
      if (voulu) p.set("q", voulu);
      const s = p.toString();
      router.replace("/admin/journal" + (s ? "?" + s : ""), { scroll: false });
    }, 300);
    return () => clearTimeout(t);
  }, [texte, q, membre, router]);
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
