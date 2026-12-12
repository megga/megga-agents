"use client";

import { useEffect, useRef } from "react";
import { AVIS_CLE, AVIS_RETOUR, retourDe } from "@/lib/clone-cle";
import { poster } from "../(logiciel)/gestes";

// La page de retour lit l'adresse une fois et l'efface aussitôt (le mot de passe de WordPress y est), avant tout appel.
// WordPress : site_url, user_login et password, ou success=false (refusé). WooCommerce : success=1 (la clé est déjà arrivée
// par le rappel) ou success=0, avec user_id. L'état est celui que le clone a mis dans l'adresse de retour.

export function RetourAccord() {
  const fait = useRef(false);
  useEffect(() => {
    if (fait.current) return;
    fait.current = true;
    const q = new URLSearchParams(window.location.search);
    window.history.replaceState(null, "", window.location.pathname);
    void (async () => {
      const r = await poster("/api/clone/outils/accord/retour", retourDe(q));
      const c = r.corps;
      // L'avis pour la fenêtre de l'application, rouverte à l'arrivée : son nom et le genre de l'avis, rien de la clé.
      if (typeof c.service === "string" && AVIS_CLE.includes(c.avis as never)) {
        try {
          sessionStorage.setItem(AVIS_RETOUR, JSON.stringify({ service: c.service, avis: c.avis }));
        } catch {
          // sans stockage, la carte ou la ligne relue dit seulement l'état
        }
      }
      const vers = typeof c.vers === "string" && c.vers.startsWith("/clone") ? c.vers : r.ok ? "/clone" : "/connexion";
      window.location.replace(vers);
    })();
  }, []);
  return <span className="cx-trait attend" aria-hidden="true" />;
}
