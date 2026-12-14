"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Bandeau } from "@/components/admin/erreurs";
import { champ } from "@/components/admin/formulaire";
import { Input } from "@/components/ui/input";
import { TA } from "@/lib/admin/textes";
import { TCA } from "@/lib/admin/textes-clones";

// Retrouver un titulaire (lot 4 de l'audit, B7) : son adresse e-mail, son identifiant de support (MG-…) ou son identifiant
// opaque (t_…), entiers. La recherche part en POST (api/admin/clones/chercher, notée au journal) : une adresse ne s'écrit
// jamais dans l'adresse de la page ; seule la fiche trouvée s'ouvre, par l'identifiant opaque. Une recherche sans résultat
// ferme la fiche ouverte avant : elle ne passe jamais pour la réponse. initial : l'identifiant de la fiche ouverte.
export function ChercherTitulaire({ initial }: { initial: string }) {
  const router = useRouter();
  const [q, setQ] = useState(initial);
  const [erreur, setErreur] = useState<{ texte: string; etat: "warn" | "faint" } | null>(null);
  const [envoi, setEnvoi] = useState(false);

  async function chercher(e: React.FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    setEnvoi(true);
    setErreur(null);
    const r = await fetch("/api/admin/clones/chercher", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ q }) }).catch(() => null);
    setEnvoi(false);
    const c = ((await r?.json().catch(() => null)) as { titulaire?: string; erreur?: string } | null) ?? {};
    if (!r?.ok || !c.titulaire) {
      setErreur({ texte: c.erreur ?? TA.erreurInterne, etat: r?.status === 404 ? "faint" : "warn" });
      if (initial) router.replace("/admin/clones");
      return;
    }
    router.push(`/admin/clones?id=${encodeURIComponent(c.titulaire)}`);
  }

  return (
    <>
      <form onSubmit={chercher} className="flex flex-wrap items-center gap-2" data-testid="chercher-titulaire">
        <label htmlFor="clone-id" className="sr-only">{TCA.chercher}</label>
        <Input
          id="clone-id"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={TCA.chercher}
          autoComplete="off"
          spellCheck={false}
          className={champ + " max-w-[360px]"}
        />
        <button type="submit" disabled={envoi || !q.trim()} className="rounded-full bg-bleu px-4 py-2 text-[14px] font-bold text-on-bleu disabled:bg-eteint-fond disabled:text-eteint-texte">
          {TCA.chercherBouton}
        </button>
      </form>
      {erreur && <Bandeau etat={erreur.etat}>{erreur.texte}</Bandeau>}
    </>
  );
}
