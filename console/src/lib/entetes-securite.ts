// Les en-têtes de sécurité de toute réponse de la console (app.megga.ai et console.megga.ai), posés par next.config.ts.
// Pas d'import : next.config.ts lit ce fichier avant que l'application ne soit construite.
//
// - La politique de contenu se limite pour l'instant à ce qui ne casse rien : aucune page ne s'ouvre dans le cadre d'un autre
//   site (les pages de connexion ne peuvent pas être piégées), pas d'objet ni de base d'adresse venue d'ailleurs. Les scripts
//   (le thème posé avant l'affichage, CopilotKit, les clés d'accès) demanderont des nonces : un lot à part.
// - HSTS : le navigateur ne revient plus jamais en HTTP sur ces adresses, ni sur leurs sous-domaines.
// - Le micro reste permis à la console seule (la voix viendra) ; la caméra, la position, le paiement et l'USB, à personne.

export const ENTETES_SECURITE: readonly { key: string; value: string }[] = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), geolocation=(), payment=(), usb=(), microphone=(self)" },
];
