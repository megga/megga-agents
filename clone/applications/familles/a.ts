// La famille « a » des applications à clé (sous-lot 26.4), chacune chargée à la demande. Des paquets publiés, tels quels,
// sauf deux intégrations faites ici : Notion, reconstruite depuis ses sources (applications/sources/notion), avec le fetch
// natif à la place de node-fetch (alias de applications/a.jsonc), et Pipedrive, écrite par MEGGA pour le jeton d'API
// (applications/sources/pipedrive, lot P1). Brevo, MailerLite et DeepL reçoivent notre vérification de la clé (src/sondes.ts) ;
// celle de PandaDoc (W11) remplace la sienne, qui avale toute erreur, comme celle de Toggl Track (lot A9), qui prend un 429 pour
// un refus.

import { creerApplications } from "../src/creer";
import type { Integration } from "../src/moteur";
import { avecSonde, injoignablePandaDoc, jugerToggl, sondeBrevo, sondeDeepL, sondeMailerLite, sondePandaDoc, sondeToggl } from "../src/sondes";

const piece = (x: unknown) => x as Integration;

export const Applications = creerApplications("a", {
  stripe: async () => piece((await import("@activepieces/piece-stripe")).stripe),
  notion: async () => piece((await import("../sources/notion/src/index")).notion),
  brevo: async () => avecSonde(piece((await import("@activepieces/piece-sendinblue")).sendinblue), "SECRET_TEXT", sondeBrevo),
  mailerlite: async () => avecSonde(piece((await import("@activepieces/piece-mailer-lite")).mailerLite), "SECRET_TEXT", sondeMailerLite),
  klaviyo: async () => piece((await import("@activepieces/piece-klaviyo")).klaviyo),
  close: async () => piece((await import("@activepieces/piece-close")).close),
  folk: async () => piece((await import("@activepieces/piece-folk")).folk),
  pipedrive: async () => (await import("../sources/pipedrive/src/index")).pipedrive,
  clockify: async () => piece((await import("@activepieces/piece-clockify")).clockify),
  coda: async () => piece((await import("@activepieces/piece-coda")).coda),
  deepl: async () => avecSonde(piece((await import("@activepieces/piece-deepl")).deepl), "CUSTOM_AUTH", sondeDeepL),
  pandadoc: async () => avecSonde(piece((await import("@activepieces/piece-pandadoc")).pandadoc), "SECRET_TEXT", sondePandaDoc, { remplacer: true, injoignable: injoignablePandaDoc }),
  toggl: async () => avecSonde(piece((await import("@activepieces/piece-toggl-track")).togglTrack), "SECRET_TEXT", sondeToggl, { remplacer: true, juger: jugerToggl }),
});

export default {
  async fetch() {
    return new Response(null, { status: 404 });
  },
};
