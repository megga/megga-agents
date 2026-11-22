import "server-only";

// Les courriels de la console (lot C1.4b) : par Email Service de Cloudflare, en REST, puisque la console tourne dans un
// conteneur et non dans un Worker. Secrets : COURRIEL_JETON (un jeton limité à l'envoi), COURRIEL_COMPTE (le compte),
// COURRIEL_EXPEDITEUR (une adresse d'un domaine ouvert à l'envoi, par exemple bonjour@megga.ai).

type Env = Record<string, string | undefined>;

export function courrielBranche(env: Env = process.env): boolean {
  return !!env.COURRIEL_JETON && !!env.COURRIEL_COMPTE && !!env.COURRIEL_EXPEDITEUR;
}

/**
 * Envoyer un courriel. Sans envoi branché : en local, le contenu s'écrit dans le journal du serveur (pour essayer le parcours) ;
 * en ligne, l'envoi échoue, jamais en silence.
 */
export async function envoyer(m: { a: string; sujet: string; texte: string; html: string }, env: Env = process.env): Promise<void> {
  if (!courrielBranche(env)) {
    if (env.NODE_ENV === "production") throw new Error("envoi de courriels non branché");
    console.log(`[courriel local] à ${m.a} : ${m.sujet}\n${m.texte}`);
    return;
  }
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.COURRIEL_COMPTE}/email/sending/send`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.COURRIEL_JETON}`, "content-type": "application/json" },
    body: JSON.stringify({ to: m.a, from: { address: env.COURRIEL_EXPEDITEUR, name: "MEGGA" }, subject: m.sujet, text: m.texte, html: m.html }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`envoi refusé : ${r.status}`); // le statut seul, jamais l'adresse
}
