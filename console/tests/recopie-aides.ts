import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished, vi } from "vitest";

/**
 * L'option B dans un essai de route (phase 6 de la base, lot 4) : une fausse socket de contrôle de Litestream, et les
 * variables que l'amorce pose (MEGGA_RECOPIE, CONSOLE_BASE, MEGGA_LITESTREAM_SOCKET). `recopie` : le TXID recopié qu'elle
 * rend (7 confirme, 6 est en retard sur le TXID local 7). `avant` : appelé à chaque demande, avant la réponse (l'état de la
 * base à ce moment). Rend le nombre de demandes reçues. La socket se ferme à la fin de l'essai ; les variables, avec
 * vi.unstubAllEnvs de l'essai.
 */
export async function sousOptionB(recopie: number, avant?: () => Promise<void>): Promise<{ demandes: () => number }> {
  const d = mkdtempSync(join(tmpdir(), "console-option-b-"));
  const socket = join(d, "ls.sock");
  let n = 0;
  const s = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      n++;
      void (avant?.() ?? Promise.resolve()).then(() =>
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ status: "synced", txid: 7, replicated_txid: recopie })),
      );
    });
  });
  await new Promise<void>((ok) => s.listen(socket, ok));
  onTestFinished(async () => {
    s.closeAllConnections();
    await new Promise((ok) => s.close(ok));
    rmSync(d, { recursive: true, force: true });
  });
  vi.stubEnv("MEGGA_RECOPIE", "1");
  vi.stubEnv("CONSOLE_BASE", "/data/base.db");
  vi.stubEnv("MEGGA_LITESTREAM_SOCKET", socket);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  return { demandes: () => n };
}
