// Un faux service d'e-mails pour les parcours sans le clone (le clone a le sien, clone/e2e) : la console y remet ses e-mails
// (COURRIEL_URL), le parcours lit le dernier reçu par une adresse. Même forme que celui du clone : POST /courriel/envoyer,
// GET /courriel/dernier?a=…, GET /sante. Rien n'en sort de cette machine, rien n'est gardé après l'essai.
import { createServer } from "node:http";

const PORT = Number(process.env.FAUX_COURRIEL_PORT || 8789);
const derniers = new Map();

createServer((requete, reponse) => {
  const url = new URL(requete.url ?? "/", `http://127.0.0.1:${PORT}`);
  const json = (statut, corps) => {
    reponse.writeHead(statut, { "content-type": "application/json" });
    reponse.end(JSON.stringify(corps));
  };
  if (requete.method === "GET" && url.pathname === "/sante") return json(200, { ok: true });
  if (requete.method === "GET" && url.pathname === "/courriel/dernier") return json(200, { texte: derniers.get((url.searchParams.get("a") ?? "").toLowerCase()) ?? null });
  if (requete.method === "POST" && url.pathname === "/courriel/envoyer") {
    let corps = "";
    requete.on("data", (morceau) => (corps += morceau));
    requete.on("end", () => {
      try {
        const m = JSON.parse(corps);
        derniers.set(String(m.a).toLowerCase(), String(m.texte));
        json(200, { ok: true });
      } catch {
        json(400, { erreur: "corps illisible" });
      }
    });
    return;
  }
  json(404, { erreur: "introuvable" });
}).listen(PORT, "127.0.0.1");
