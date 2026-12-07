import { Refus } from "@/lib/agents";
import { peutReglerAlertes } from "@/lib/admin/acces";
import { atelier, oublier } from "@/lib/admin/atelier";
import { estObjet } from "@/lib/admin/champs";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";

// Santé (toile, Sante.dc.html) : « Mettre la règle en pause » sur la fiche d'un point, et « Annuler » du toast qui la remet.
// L'atelier ne garde que la liste entière des règles (PUT /alertes/regles) : la route la relit fraîche, ne change que en_pause
// de la règle nommée et la renvoie telle quelle. Mêmes bornes que Règles des alertes : alertes.regler sur un périmètre complet.
// Le journal garde l'identifiant de la règle et le sens du geste, rien d'autre.

const ID = /^[a-z0-9][a-z0-9-]{1,39}$/;

function lireCorps(corps: unknown): { regle: string; pause: boolean } | null {
  if (!estObjet(corps) || typeof corps.regle !== "string" || !ID.test(corps.regle) || typeof corps.pause !== "boolean") return null;
  return { regle: corps.regle, pause: corps.pause };
}

export const POST = garde(
  { droit: "alertes.regler", action: "alertes.regles", detail: (corps) => lireCorps(corps), cible: (_p, corps) => (lireCorps(corps) ? `regle:${(corps as { regle: string }).regle}` : null) },
  async ({ acces, corps }) => {
    if (!peutReglerAlertes(acces)) throw new Refus(403, TA.sansDroit);
    const geste = lireCorps(corps);
    if (!geste) throw new Refus(400, TA.reglesInvalides);
    oublier(); // la liste lue doit être celle de l'atelier à cet instant, pas celle qu'une page a gardée
    const { regles } = await atelier.alertesEnvoyees();
    if (!regles.some((r) => r.id === geste.regle)) throw new Refus(404, TA.introuvable);
    const nouvelles = regles.map((r) => (r.id === geste.regle ? { ...r, en_pause: geste.pause } : r));
    const r = await atelier.reglerAlertes(nouvelles);
    const regle = r.regles.find((x) => x.id === geste.regle);
    return { regle: geste.regle, en_pause: regle?.en_pause ?? geste.pause };
  },
);
