import "server-only";

// Les courriels de la console (lot C1.4b) : la console tourne dans un conteneur ; elle les remet au Worker qui la porte
// (COURRIEL_URL, http://courriel.interne/envoyer, une adresse qui n'existe que pour le conteneur), qui les envoie par sa
// liaison Email Service, de code@notifications.megga.ai, sans jeton ni secret (hebergement/src/index.js, CourrielSortant).

type Env = Record<string, string | undefined>;

export function courrielBranche(env: Env = process.env): boolean {
  return !!env.COURRIEL_URL;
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
  const r = await fetch(env.COURRIEL_URL!, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ a: m.a, sujet: m.sujet, texte: m.texte, html: m.html }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`envoi refusé : ${r.status}`); // le statut seul, jamais l'adresse
}
