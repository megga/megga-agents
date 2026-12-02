// La transmission d'un webhook de Meta à l'objet de son client. À part de index.js, le module d'entrée du Worker : le
// runtime y refuse un export qui n'est ni une fonction, ni une classe, ni un objet de handlers (une constante l'empêche
// de démarrer).

// Une seconde avant de relancer un webhook refusé par la plateforme.
export const RELANCE_WEBHOOK_MS = 1000;

/**
 * L'objet réinitialisé pendant la requête : un déploiement (la fin du report de 300 s des objets, ou tout de suite avec
 * `--durable-objects-code-update-mode immediate`), ou une autre réinitialisation. Reconnu à la propriété
 * `durableObjectReset` (lue dans le runtime, workerd) ou au message de la plateforme ; que cette erreur porte aussi
 * `retryable` n'est pas documenté (docs/base-cloudflare/code-des-objets.md, 6).
 */
export function reinitialise(e) {
  return Boolean(e?.durableObjectReset) || /reset because its code was updated/i.test(String(e?.message ?? ""));
}

/** Relancer : l'objet réinitialisé, ou une erreur que la plateforme dit « à réessayer », jamais une surcharge. */
export function aRelancer(e) {
  if (e?.overloaded) return false;
  return reinitialise(e) || Boolean(e?.retryable);
}

/** Les drapeaux de la plateforme sur une erreur, pour le journal : jamais un contenu. */
export function drapeaux(e) {
  return { retryable: Boolean(e?.retryable), overloaded: Boolean(e?.overloaded), remote: Boolean(e?.remote), reinitialise: reinitialise(e) };
}

/**
 * Un webhook vers l'objet du client, relancé une fois (aRelancer), une seconde plus tard. Le cas visé : l'objet
 * réinitialisé au moment où il reçoit le webhook ; sa requête s'arrête alors à son premier accès au stockage, avant
 * qu'il ne garde le webhook (selon la documentation), et Meta, qui a déjà sa réponse, ne renvoie rien.
 * `lier` rend une liaison neuve vers l'objet à chaque essai : selon la documentation de Cloudflare (« Error handling »),
 * beaucoup d'exceptions laissent la liaison cassée.
 * Le message n'est lu qu'une fois : le noyau garde son identifiant dans sa base. Mais l'objet peut recevoir le webhook
 * deux fois (une erreur venue après qu'il l'a reçu) : ce que le noyau note sans identifiant (un envoi refusé par Meta)
 * l'est deux fois, et deux messages d'une même personne peuvent s'inverser pendant la seconde d'attente.
 */
export async function transmettreWebhook(lier, corps, signature, attendre = (ms) => new Promise((r) => setTimeout(r, ms)), qui = null) {
  const envoyer = () =>
    lier().fetch(new Request("http://agent/whatsapp", { method: "POST", body: corps, headers: { "x-hub-signature-256": signature, "content-type": "application/json" } }));
  let r;
  try {
    r = await envoyer();
  } catch (e) {
    if (!aRelancer(e)) throw e;
    console.warn(JSON.stringify({ evt: "webhook_relance", client: qui, ...drapeaux(e) }));
    await attendre(RELANCE_WEBHOOK_MS);
    r = await envoyer();
  }
  await r.body?.cancel();
}
