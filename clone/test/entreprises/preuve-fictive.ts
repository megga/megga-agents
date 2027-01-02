// Une preuve anti-robot inventée pour les essais, et sa vérification. Elle n'arrête aucun robot : elle dit seulement au serveur d'exemple
// ce qu'un vrai service dirait. Elle vit ici, hors du serveur, pour qu'aucun site ne l'emploie.

import { createHmac } from "node:crypto";
import type { PreuveLue, Verification } from "../../entreprises/site-exemple/preuve";

const signe = (secret: string, contenu: string) => createHmac("sha256", secret).update(contenu).digest("hex");

export class VerificationFictive implements Verification {
  /** Les preuves présentées, dans l'ordre. */
  readonly vues: string[] = [];
  /** En panne : elle échoue, ou ne répond jamais. */
  panne: "echoue" | "muette" | null = null;
  constructor(readonly secret = "secret-de-la-preuve-fictive") {}

  /** Ce que la page obtiendrait du service, une fois la personne passée. */
  emettre(hote: string, jusqua: number): string {
    const contenu = btoa(JSON.stringify({ id: crypto.randomUUID(), hote, jusqua } satisfies PreuveLue));
    return `${contenu}.${signe(this.secret, contenu)}`;
  }

  async verifier(preuve: string): Promise<PreuveLue | null> {
    this.vues.push(preuve);
    if (this.panne === "echoue") throw new Error("le service de preuve est en panne");
    if (this.panne === "muette") return new Promise(() => undefined);
    // Comme bien des services, elle tolère ce qui entoure la preuve : deux écritures de la même preuve passent.
    const [contenu, signature] = preuve.trim().split(".");
    return signature === signe(this.secret, contenu) ? (JSON.parse(atob(contenu)) as PreuveLue) : null;
  }
}
