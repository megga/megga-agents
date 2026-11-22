import { sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneDe, porte } from "@/lib/clone";

// À la déconnexion : toutes les sessions de la porte de ce clone sont révoquées (POST /interne/revoquer). Sans session, rien.
export async function POST(requete: Request): Promise<Response> {
  const s = await sessionDe(requete);
  const lien = s ? await cloneDe(await pret(), s.user.id) : undefined;
  if (lien) await porte("/interne/revoquer", { titulaire: lien.titulaire }).catch(() => console.error("révocation du clone impossible"));
  return new Response(null, { status: 204 });
}
