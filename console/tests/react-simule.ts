import { isValidElement, type ReactElement } from "react";

// React joué sans navigateur, pour cliquer dans un seul composant : ses états, ses références et ses effets vivent d'un rendu à
// l'autre, comme dans la page. Les composants qu'il contient ne sont pas rendus. À poser par vi.mock("react").

let cases: unknown[] = [];
let rang = 0;
let effets: (() => void)[] = [];
const place = <T>(depart: () => T): { i: number; v: T } => {
  const i = rang++;
  if (!(i in cases)) cases[i] = depart();
  return { i, v: cases[i] as T };
};
const memesDeps = (a?: readonly unknown[], b?: readonly unknown[]) => !!a && !!b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
const retenu = <T>(f: () => T, deps?: readonly unknown[]): T => {
  const p = place<{ deps?: readonly unknown[]; v: T } | null>(() => null);
  if (!p.v || !memesDeps(p.v.deps, deps)) cases[p.i] = { deps, v: f() };
  return (cases[p.i] as { v: T }).v;
};
const effet = (f: () => void, deps?: readonly unknown[]) => {
  const p = place<{ deps?: readonly unknown[] } | null>(() => null);
  if (p.v && memesDeps(p.v.deps, deps)) return;
  cases[p.i] = { deps };
  effets.push(f);
};

export const simuler = (vrai: object) => ({
  ...vrai,
  useState: <T>(depart: T | (() => T)) => {
    const { i, v } = place(() => (typeof depart === "function" ? (depart as () => T)() : depart));
    return [v, (x: T | ((avant: T) => T)) => void (cases[i] = typeof x === "function" ? (x as (avant: T) => T)(cases[i] as T) : x)];
  },
  useRef: <T>(v: T) => place(() => ({ current: v })).v,
  useId: () => "id-simule",
  useMemo: retenu,
  useCallback: <T>(f: T, deps?: readonly unknown[]) => retenu(() => f, deps),
  useContext: (c: { _currentValue: unknown }) => c._currentValue,
  useSyncExternalStore: <T>(_abonner: unknown, lire: () => T) => lire(),
  useEffect: effet,
  useLayoutEffect: effet,
});

/** Un composant neuf : plus aucun état. */
export function remettreReact(): void {
  cases = [];
}

/** Le composant rendu avec ses états du moment, puis ses effets. */
export function rendre<P>(composant: (props: P) => unknown, props: P): ReactElement<Record<string, unknown>> {
  rang = 0;
  effets = [];
  const r = composant(props) as ReactElement<Record<string, unknown>>;
  for (const f of effets) f();
  return r;
}

/** Le texte d'un élément, sans rendre les composants qu'il contient. */
export const texteDe = (x: unknown): string =>
  Array.isArray(x) ? x.map(texteDe).join("") : isValidElement<{ children?: unknown }>(x) ? texteDe(x.props.children) : typeof x === "string" || typeof x === "number" ? String(x) : "";

/** Les boutons d'un rendu, dans l'ordre. */
export function boutons(x: unknown): { texte: string; props: Record<string, unknown>; cliquer: () => void }[] {
  if (Array.isArray(x)) return x.flatMap(boutons);
  if (!isValidElement<Record<string, unknown>>(x)) return [];
  if (x.type === "button") return [{ texte: texteDe(x), props: x.props, cliquer: () => (x.props.onClick as () => void)() }];
  return boutons(x.props.children);
}

/** Le premier élément d'un rendu que `est` reconnaît à ses propriétés. */
export function element(x: unknown, est: (props: Record<string, unknown>) => boolean): ReactElement<Record<string, unknown>> | null {
  if (Array.isArray(x)) return x.reduce<ReactElement<Record<string, unknown>> | null>((trouve, y) => trouve ?? element(y, est), null);
  if (!isValidElement<Record<string, unknown>>(x)) return null;
  return est(x.props) ? x : element(x.props.children, est);
}
