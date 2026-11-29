import { passkeyClient } from "@better-auth/passkey/client";
import { twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

// Le client de Better Auth de l'entrée de l'équipe (/admin/connexion) : le même serveur que authClient (lib/auth-client.ts),
// sans page du code imposée. Sans twoFactorPage, Better Auth ne renvoie nulle part : l'entrée mène elle-même au code de
// l'équipe (/admin/connexion/code), avec son retour.
export const authEquipe = createAuthClient({ plugins: [twoFactorClient(), passkeyClient()] });
