// Des corps de requête en flux, pour les essais de la lecture bornée (tests/corps-borne.test.ts et les routes) : un flux
// qui ne prépare rien d'avance (highWaterMark 0) et qui compte ce que la route lui demande.

export type Flux = { corps: ReadableStream<Uint8Array>; demandes: number; annule: boolean };

/** Un flux qui rend ces morceaux un à un, à la demande ; `echec` : il échoue après le dernier, au lieu de finir. */
export function flux(morceaux: Iterable<Uint8Array>, o: { echec?: boolean } = {}): Flux {
  const suite = morceaux[Symbol.iterator]();
  const f: Flux = {
    demandes: 0,
    annule: false,
    corps: new ReadableStream<Uint8Array>(
      {
        pull(c) {
          f.demandes++;
          const { done, value } = suite.next();
          if (!done) c.enqueue(value);
          else if (o.echec) c.error(new Error("lecture interrompue"));
          else c.close();
        },
        cancel() {
          f.annule = true;
        },
      },
      { highWaterMark: 0 },
    ),
  };
  return f;
}

/** `n` morceaux de `taille` octets, faits au moment où ils sont demandés. */
export function* suite(n: number, taille: number): Generator<Uint8Array> {
  for (let i = 0; i < n; i++) yield new Uint8Array(taille).fill(0x20);
}

/** Une requête dont le corps est ce flux ; `taille` : la taille qu'elle annonce (aucune sinon). */
export function requeteEnFlux(url: string, f: Flux, o: { methode?: string; taille?: number; entetes?: Record<string, string> } = {}): Request {
  const headers = { "content-type": "application/json", ...o.entetes, ...(o.taille === undefined ? {} : { "content-length": String(o.taille) }) };
  const init: RequestInit & { duplex: "half" } = { method: o.methode ?? "POST", headers, body: f.corps, duplex: "half" };
  return new Request(url, init);
}
