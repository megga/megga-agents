import { CorpsEcran, EnTeteEcran } from "@/components/clone/en-tete";
import { auClone } from "@/lib/clone";
import { gardeClone } from "@/lib/clone-garde";
import { utilisationDe } from "@/lib/clone-utilisation";
import { TC } from "@/lib/textes-clone";
import { EcranUtilisation } from "./ecran";

// Utilisation (docs/clone-agent/25) : les crédits de la période, jour par jour, par application et par agent, d'après la
// toile du logiciel (Réglages, Utilisation).
export default async function PageUtilisation() {
  const e = await gardeClone();
  const u = await auClone<unknown>(e.lien.titulaire, "/utilisation")
    .then(utilisationDe)
    .catch(() => null);
  return (
    <main className="flex h-dvh flex-col bg-side">
      <EnTeteEcran titre={TC.utilisation.titre} />
      <CorpsEcran large>{u ? <EcranUtilisation u={u} /> : <p role="alert" className="text-[14px] text-muted-ink">{TC.erreurGenerale}</p>}</CorpsEcran>
    </main>
  );
}

export const instant = false;
