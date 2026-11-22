import { twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

// La double authentification : un compte qui l'a activée finit sa connexion sur /connexion/code.
export const authClient = createAuthClient({
  plugins: [twoFactorClient({ twoFactorPage: "/connexion/code" })],
});
