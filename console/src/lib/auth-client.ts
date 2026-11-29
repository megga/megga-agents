import { passkeyClient } from "@better-auth/passkey/client";
import { twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

// La double authentification : un compte qui l'a activée finit sa connexion sur /connexion/code. Les clés d'accès : la
// connexion sans mot de passe, et la preuve d'identité au plancher du clone.
export const authClient = createAuthClient({
  plugins: [twoFactorClient({ twoFactorPage: "/connexion/code" }), passkeyClient()],
});
