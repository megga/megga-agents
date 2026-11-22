// L'adresse de l'instance d'un titulaire, dans sa juridiction. Elle est dérivée de son identifiant par HMAC : on ne
// peut ni la deviner, ni en demander une autre.

import type { Env } from "../env";
import { hmac } from "../titulaire/chiffrement";
import type { Titulaire } from "../titulaire/instance";
import { ZONES } from "./zones";

export async function instanceDe(env: Env, titulaire: string, zone: string): Promise<DurableObjectStub<Titulaire>> {
  const z = ZONES[zone as keyof typeof ZONES];
  if (!z) throw new Error("zone inconnue");
  const nom = await hmac(env.CLE_ANNUAIRE, `instance:${titulaire}`);
  try {
    return env.TITULAIRES.jurisdiction(z.juridiction).getByName(nom);
  } catch (e) {
    // Le moteur local (workerd) ne connaît pas les juridictions. En essai seulement, on s'en passe ; en production,
    // une instance hors de sa juridiction n'est jamais créée.
    if (env.MODE === "essai" && /not implemented/i.test(String(e))) return env.TITULAIRES.getByName(nom);
    throw e;
  }
}
