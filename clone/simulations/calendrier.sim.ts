// Deux ans de routines, sans modèle (simulations/README.md) : chaque fréquence, dans huit fuseaux, suivie d'occurrence en
// occurrence. L'heure affichée au titulaire doit rester la sienne, changements d'heure compris ; aucun jour sauté ni doublé.

import { expect, it } from "vitest";
import { type Frequence, prochainInstant } from "../src/titulaire/routines";
import { relever } from "./outils";

const FUSEAUX = ["Europe/Zurich", "Europe/Paris", "Europe/London", "Europe/Rome", "America/New_York", "America/Montreal", "Asia/Tokyo", "Pacific/Auckland"];
const HEURES = ["00:00", "00:30", "02:00", "02:30", "03:00", "07:30", "12:00", "23:45"];
const JOURNEE = 86_400_000;

/** La date et l'heure locales d'un instant, par une autre voie que le code jugé (Intl). */
const local = (t: number, fuseau: string) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: fuseau, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(t).map((x) => [x.type, x.value]));
  return { jour: `${p.year}-${p.month}-${p.day}`, heure: `${p.hour}:${p.minute}` };
};
const plus = (jour: string, n: number) => new Date(Date.parse(`${jour}T00:00:00Z`) + n * JOURNEE).toISOString().slice(0, 10);
const rang = (jour: string) => new Date(`${jour}T00:00:00Z`).getUTCDay();
/** Une heure qui n'existe pas ce jour-là (le passage à l'heure d'été) : aucun instant ne l'affiche. */
const existe = (jour: string, heure: string, fuseau: string) => {
  const base = Date.parse(`${jour}T${heure}:00Z`);
  for (let q = -56; q <= 56; q++) {
    const x = local(base + q * 900_000, fuseau);
    if (x.jour === jour && x.heure === heure) return true;
  }
  return false;
};

it("deux ans de routines dans huit fuseaux : l'heure du titulaire, aucun jour sauté ni doublé", async () => {
  const depart = Date.parse("2027-01-01T05:00:00Z"), fin = depart + 730 * JOURNEE;
  const ecarts: string[] = [];
  let occurrences = 0, decalees = 0;
  for (const fuseau of FUSEAUX)
    for (const heure of HEURES) {
      // Le mois : du 1er au 28 seulement, une routine ne se règle pas plus loin (lireFrequence).
      const frequences: Frequence[] = [{ jour: heure }, { semaine: [1, 2, 3, 4, 5], heure }, { semaine: [7], heure }, ...[1, 15, 28].map((mois) => ({ mois, heure }))] as Frequence[];
      for (const f of frequences) {
        const dit = `${fuseau} ${JSON.stringify(f)}`;
        let t = depart, avant: string | undefined;
        for (let i = 0; i < 1000; i++) {
          const n = prochainInstant(f, fuseau, t);
          if (n === null || n <= t) { ecarts.push(`${dit} : après ${new Date(t).toISOString()}, ${n}`); break; }
          if (n > fin) break;
          occurrences++;
          const x = local(n, fuseau);
          if (x.heure !== heure) {
            if (existe(x.jour, heure, fuseau)) ecarts.push(`${dit} : le ${x.jour} à ${x.heure}`);
            else decalees++;
          }
          if (avant) {
            const d = Math.round((Date.parse(x.jour) - Date.parse(avant)) / JOURNEE);
            if ("jour" in f && d !== 1) ecarts.push(`${dit} : du ${avant} au ${x.jour}`);
            if ("semaine" in f && f.semaine.length === 1 && d !== 7) ecarts.push(`${dit} : du ${avant} au ${x.jour}`);
            if ("semaine" in f && f.semaine.length === 5 && x.jour !== plus(avant, rang(avant) === 5 ? 3 : 1)) ecarts.push(`${dit} : du ${avant} au ${x.jour}`);
            if ("mois" in f && (d < 28 || d > 31)) ecarts.push(`${dit} : du ${avant} au ${x.jour}`);
          }
          avant = x.jour;
          t = n;
        }
      }
    }
  await relever({ etape: "calendrier", occurrences, decalees, ecarts: ecarts.length, exemples: ecarts.slice(0, 40) });
  expect(ecarts.slice(0, 10)).toEqual([]);
});
