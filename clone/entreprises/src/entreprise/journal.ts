// Le journal d'une instance (plan 26.E, E2) : la seule plume de ce dossier. Une ligne dit une issue, des nombres et l'empreinte de
// l'entreprise ; jamais un texte, un nom, ni le message d'une erreur, qui peut citer une ligne de la base.

import type { Env } from "../env";
import { empreintesDe } from "../porte/routage";
import type { Magasin } from "./magasin";

/** Le nom d'une erreur, seul. */
export const nomDe = (e: unknown): string => (e instanceof Error ? e.name : "inconnue");

/** L'empreinte est celle que la passerelle reçoit, que `empreintes` rend à l'opérateur. Une instance vidée n'en a plus. */
export async function noter({ env, m }: { env: Env; m: Magasin }, quoi: string, plus: Record<string, string | number> = {}): Promise<void> {
  // Appelée là où une erreur est déjà attrapée : elle n'en lève pas une autre.
  const entreprise = m.prete() ? await empreintesDe(env, m.entreprise).then((e) => e.passerelle, () => "inconnue") : "effacee";
  console.log(JSON.stringify({ entreprises: quoi, entreprise, ...plus }));
}
