"use client";
// #voir-pp-<n>-<1440|390> : un seul cadre, à sa taille réelle, en haut à gauche, sans entrée animée (spec 7.4, PP l.712 à
// 723). Le cadre est copié dans .ds-voir ; le reste de la page est caché, puis rendu quand l'ancre change.
import { useEffect, useRef } from "react";
import { LISTE_K } from "./textes";
import { DS } from "./textes-page";

export function Voir() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const titre = document.title;
    const appliquer = () => {
      const zone = ref.current;
      if (!zone) return;
      const m = location.hash.slice(1).match(/^voir-(pp-([1-8]))-(1440|390)$/);
      const reste = document.querySelectorAll<HTMLElement>(".ds-barre, .ds-page");
      // Le cadre est cherché avant de vider la zone ; sans cadre, la page se comporte comme sans ancre.
      const o = m ? document.querySelector<HTMLElement>(`.ds-cadre-out[data-voir="${m[1]}-${m[3]}"]`) : null;
      zone.replaceChildren();
      if (!m || !o) {
        reste.forEach((e) => (e.hidden = false));
        zone.hidden = true;
        document.title = titre;
        return;
      }
      // Les identifiants de la copie changent : un dégradé ou une découpe d'un SVG resterait sinon lié à l'original caché.
      const ids = [...o.querySelectorAll("[id]")].map((e) => e.id);
      let html = o.outerHTML;
      for (const id of ids) html = html.split(`"${id}"`).join(`"${id}-v"`).split(`#${id})`).join(`#${id}-v)`).split(`"#${id}"`).join(`"#${id}-v"`);
      const t = document.createElement("template");
      t.innerHTML = html;
      const cl = t.content.firstElementChild as HTMLElement;
      cl.classList.add("vu", "fixe");
      cl.style.width = `${m[3]}px`;
      cl.style.height = `${cl.dataset.h}px`;
      (cl.firstElementChild as HTMLElement).style.setProperty("--s", "1");
      zone.append(cl);
      zone.hidden = false;
      reste.forEach((e) => (e.hidden = true));
      document.title = `${LISTE_K[Number(m[2]) - 1]}, ${DS.titre}, ${DS.marque}`;
      document.dispatchEvent(new Event("ds:rendu"));
    };
    appliquer();
    addEventListener("hashchange", appliquer);
    return () => removeEventListener("hashchange", appliquer);
  }, []);
  return <div className="ds-voir" ref={ref} hidden />;
}
