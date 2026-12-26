import { passkeyClient } from "@better-auth/passkey/client";
import { twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { enteteCompte } from "@/components/clone/compte-onglet";
import { AUTRE_COMPTE, EVENEMENT_SESSION_EXPIREE } from "@/lib/preuve";

// La double authentification : un compte qui l'a activée finit sa connexion sur /connexion/code. Les clés d'accès : la
// connexion sans mot de passe, et la preuve d'identité au plancher du clone. Les écrans du clone qui ont dit leur
// compte (la coquille du logiciel, l'étape de sécurité, le parrainage : components/clone/compte-onglet.ts) le portent ici
// aussi, en en-tête ; ailleurs (l'admin, la connexion), aucun : un onglet resté sur un autre
// compte ne touche jamais au compte de la session (lib/auth.ts, CHEMINS_DU_COMPTE), et ce refus se dit comme une session
// expirée (components/clone/etats.tsx, SessionExpiree ; hors du logiciel, l'écran le dit lui-même).
export const authClient = createAuthClient({
  plugins: [twoFactorClient({ twoFactorPage: "/connexion/code" }), passkeyClient()],
  fetchOptions: {
    onRequest: (c) => {
      for (const [nom, valeur] of Object.entries(enteteCompte())) c.headers.set(nom, valeur);
    },
    onError: (c) => {
      if (c.error.code === AUTRE_COMPTE) window.dispatchEvent(new Event(EVENEMENT_SESSION_EXPIREE, { cancelable: true }));
    },
  },
});
