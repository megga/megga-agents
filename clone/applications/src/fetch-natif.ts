// Le `fetch` de la plateforme à la place de node-fetch (sous-lot 26.4) : le client de Notion (@notionhq/client 2.2.14)
// l'importe, et node-fetch passe par `node:http`, que workerd ne sert pas. Les mêmes appels, par le `fetch` natif ;
// l'option `agent` de Node n'a pas de sens ici et n'est pas transmise.

type Init = RequestInit & { agent?: unknown };

export default function fetchNatif(entree: RequestInfo | URL, init?: Init): Promise<Response> {
  if (!init) return fetch(entree);
  const { agent: _agent, ...reste } = init;
  return fetch(entree, reste);
}
