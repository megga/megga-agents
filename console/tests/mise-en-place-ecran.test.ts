import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CodeQr, MotDePasseAppli } from "@/app/clone/securite/premiere/mise-en-place";
import { PremiereFois } from "@/app/clone/securite/premiere/premiere-fois";
import { TC } from "@/lib/textes-clone";

// La première protection d'un compte, dans la coquille de l'onboarding (maquette du 22.12.2026) : le choix, le mot de passe, le
// code QR.

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {}, refresh: () => {} }) }));

const rien = () => {};
const temps = { valeur: "", saisir: rien, refus: null, occupe: false, envoyer: rien };

describe("le mot de passe de l'application d'authentification", () => {
  it("demande le mot de passe, avec « Passer » avant « Continuer », éteint tant que le champ est vide", () => {
    const rendu = renderToStaticMarkup(createElement(MotDePasseAppli, { ...temps, passer: rien }));
    expect(rendu).toMatch(/<h1[^>]*>Application d&#x27;authentification<\/h1>/);
    expect(rendu).toMatch(/<label for="mot-de-passe"[^>]*>Votre mot de passe<\/label>/);
    expect(rendu).toMatch(/<input[^>]*autoComplete="current-password"/i);
    expect(rendu).toMatch(/>Passer<\/button><button type="submit" aria-disabled="true"[^>]*>Continuer</);
    expect(renderToStaticMarkup(createElement(MotDePasseAppli, { ...temps, valeur: "x" }))).not.toMatch(/aria-disabled|Passer/);
  });

  it("dit l'erreur sous le champ, et l'y rattache ; une panne ne marque pas le champ", () => {
    const rendu = renderToStaticMarkup(createElement(MotDePasseAppli, { ...temps, valeur: "x", refus: { texte: TC.erreurMotDePasse, champ: true } }));
    const id = rendu.match(/<p id="([^"]+)" role="alert"/)?.[1];
    expect(id).toBeTruthy();
    expect(rendu).toContain(`aria-describedby="${id}"`);
    expect(rendu).toContain('aria-invalid="true"');
    expect(renderToStaticMarkup(createElement(MotDePasseAppli, { ...temps, refus: { texte: TC.erreurGenerale, champ: false } }))).not.toContain("aria-invalid=");
  });
});

it("le code QR a un nom, sa clé à côté, et un code à usage unique", () => {
  const rendu = renderToStaticMarkup(createElement(CodeQr, { ...temps, uri: "otpauth://totp/MEGGA:a%40b.ch?secret=JBSWY3DPEHPK3PXP&issuer=MEGGA" }));
  expect(rendu).toMatch(/role="img" aria-label="Code QR"><svg/);
  expect(rendu).toContain("JBSW Y3DP EHPK 3PXP");
  expect(rendu).toMatch(/<input[^>]*autoComplete="one-time-code"/i);
  expect(rendu).not.toContain("Passer");
});

describe("le choix de la première protection", () => {
  const choix = { attente: false, occupe: false, erreur: null, cle: rien, application: rien };

  it("propose la clé d'accès, recommandée, puis l'application, puis « Passer »", () => {
    const rendu = renderToStaticMarkup(createElement(PremiereFois, { ...choix, passer: rien }));
    expect(rendu).toMatch(/<h1[^>]*>Sécurisez votre compte<\/h1>.*Clé d&#x27;accès<\/span><b[^>]*>Recommandé<\/b><\/button>.*Application d&#x27;authentification<\/span><\/button>.*>Passer<\/button>/);
    expect(rendu).not.toMatch(/role="(alert|status)"/);
  });

  it("dit la clé restée sans réponse, et le code de parrainage non reconnu", () => {
    const rendu = renderToStaticMarkup(createElement(PremiereFois, { ...choix, erreur: "Une panne", note: true }));
    expect(rendu).toMatch(/role="alert"[^>]*>Une panne/);
    expect(rendu).toContain('role="status"');
  });
});
