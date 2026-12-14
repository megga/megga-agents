// Une demande au relais telle que l'instance l'écrit (src/titulaire/tiers.ts, coupeDemandee) : une coupe de la table part
// avec son empreinte (lot S2d), exigée par le relais depuis le lot S2e. Pour les essais qui joignent le relais en direct.
import { empreinteCoupe } from "../commun/coupes";

export async function commeLInstance<T>(d: T): Promise<T> {
  const x = d as Record<string, unknown>;
  if (typeof x.coupeReponse !== "string" || x.empreinteCoupe !== undefined) return d;
  const e = await empreinteCoupe(x.coupeReponse);
  return (e === undefined ? d : { ...x, empreinteCoupe: e }) as T;
}
