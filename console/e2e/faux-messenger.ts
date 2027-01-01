import type { Page } from "@playwright/test";

/** Le script du support, pour l'espace des essais (playwright.config.ts). */
export const SCRIPT = "https://widget.intercom.io/widget/essai123";

/**
 * Le faux Messenger : les gestes reçus dans window.gestesSupport, un cadre au même endroit et au même étage que le vrai. Comme
 * lui (vu le 01.01.2027), il annonce ses messages (aria-live), sans quoi une fenêtre qui s'ouvre le cacherait aux lecteurs
 * d'écran, et il réécrit dans l'onglet, après son arrêt, le message commencé.
 */
export const FAUX_MESSENGER = `(() => {
  const rappels = { onShow: [], onHide: [] };
  window.gestesSupport = [];
  const fermer = () => { document.getElementById("intercom-container")?.remove(); rappels.onHide.forEach((f) => f()); };
  const montrer = () => {
    if (document.getElementById("intercom-container")) return;
    const c = document.createElement("div");
    c.id = "intercom-container";
    c.innerHTML = '<div aria-live="polite"></div>';
    const petit = innerWidth <= 450;
    const cadre = document.createElement("iframe");
    cadre.title = "Support";
    cadre.style.cssText = "position:fixed;z-index:2147483002;border:0;background:#fff;" + (petit ? "inset:0;width:100%;height:100%" : "right:20px;bottom:20px;width:400px;height:min(704px,calc(100% - 40px))");
    cadre.srcdoc = '<button aria-label="Fermer">x</button><textarea aria-label="Message"></textarea>';
    cadre.onload = () => { cadre.contentDocument.querySelector("button").onclick = fermer; rappels.onShow.forEach((f) => f()); };
    c.firstChild.append(cadre);
    document.body.append(c);
  };
  window.Intercom = (geste, x) => {
    window.gestesSupport.push([geste, typeof x === "function" ? null : x]);
    if (geste === "boot") document.cookie = "intercom-session-essai123=essai; path=/";
    if (geste === "onShow" || geste === "onHide") rappels[geste].push(x);
    if (geste === "show") montrer();
    if (geste === "shutdown") {
      document.getElementById("intercom-container")?.remove();
      setTimeout(() => sessionStorage.setItem("intercom.draft", "Bonjour"));
    }
  };
})();`;

export const gestes = (page: Page) => page.evaluate(() => (window as unknown as { gestesSupport: [string, Record<string, unknown> | null][] }).gestesSupport);
export const mails = (page: Page) => page.evaluate(() => (window as unknown as { mails: string[] }).mails);

/** Les liens d'e-mail cliqués sont notés, jamais ouverts : la machine lancerait son logiciel de courrier. */
export const noterMails = (page: Page) =>
  page.addInitScript(() => {
    const mails = ((window as unknown as { mails: string[] }).mails = []) as string[];
    window.addEventListener(
      "click",
      (e) => {
        const a = e.target instanceof Element && e.target.closest("a");
        if (a && a.protocol === "mailto:") {
          e.preventDefault();
          mails.push(a.href);
        }
      },
      true,
    );
  });
