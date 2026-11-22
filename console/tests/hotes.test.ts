// Les deux adresses de la console (décision de Julien du 22.11.2026) : l'admin sur console.megga.ai, toute la partie client
// sur app.megga.ai. Sans APP_URL, une seule adresse : rien ne change.
import { describe, expect, it } from "vitest";
import { retourAbonnement } from "@/lib/espace";
import { origines, surApp, versApp, versConsole } from "@/lib/hotes";

const env = { BETTER_AUTH_URL: "https://console.megga.test", APP_URL: "https://app.megga.test" };
const sur = (hote: string) => new Headers({ "x-forwarded-host": hote, host: "container" });

describe("les adresses de la console", () => {
  it("reconnaît l'espace client à l'hôte vu par le Worker d'hébergement", () => {
    expect(origines(env)).toEqual({ console: "https://console.megga.test", app: "https://app.megga.test" });
    expect(surApp(sur("app.megga.test"), env)).toBe(true);
    expect(surApp(sur("console.megga.test"), env)).toBe(false);
    expect(surApp(sur("app.megga.test"), { BETTER_AUTH_URL: env.BETTER_AUTH_URL })).toBe(false);
  });

  it("envoie le client sur app, le membre de MEGGA sur console, en relatif quand on y est déjà", () => {
    expect(versApp("/accueil/garage", sur("console.megga.test"), env)).toBe("https://app.megga.test/accueil/garage");
    expect(versApp("/accueil/garage", sur("app.megga.test"), env)).toBe("/accueil/garage");
    expect(versConsole("/admin", sur("app.megga.test"), env)).toBe("https://console.megga.test/admin");
    expect(versConsole("/admin", sur("console.megga.test"), env)).toBe("/admin");
  });

  it("sans APP_URL (en local), tout reste relatif", () => {
    const local = { BETTER_AUTH_URL: "http://localhost:3000" };
    expect(versApp("/accueil/garage", sur("localhost:3000"), local)).toBe("/accueil/garage");
    expect(versConsole("/admin", sur("localhost:3000"), local)).toBe("/admin");
  });

  it("ramène le client de Stripe sur l'espace client", () => {
    expect(retourAbonnement("garage", { ...env, APP_URL: "https://app.megga.ai" })).toBe("https://app.megga.ai/accueil/garage/abonnement");
    expect(retourAbonnement("garage", { BETTER_AUTH_URL: "https://console.megga.ai" })).toBe("https://console.megga.ai/accueil/garage/abonnement");
  });
});
