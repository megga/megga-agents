// Les avis de licence des Workers d'applications sont à jour, et aucune licence non permise n'y entre (sous-lot 26.4).
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("les avis de licence des Workers d'applications sont à jour", () => {
  execFileSync("node", [join(dirname(fileURLToPath(import.meta.url)), "licences-applications.mjs"), "--verifier"], { stdio: "inherit" });
});
