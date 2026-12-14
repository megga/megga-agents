// L'onglet du logiciel du clone quand un agent répond pendant qu'on est sur un autre onglet (Julien, 01.12.2026) : le favicon,
// gris au repos (clone/(logiciel)/icon.svg), reprend les couleurs de la tuile Glacier (celui de l'espace client, /icon.svg),
// et le titre compte les réponses : « (2) À valider, MEGGA ». Aucun point de couleur (règle de Julien). Tout revient à la
// normale dès qu'on revient sur l'onglet. Côté navigateur seulement.

const ICONE_RECUE = "/icon.svg";

let nonLues = 0;
let titreAvant = "";
let liens: { el: HTMLLinkElement; href: string }[] = [];
let ecoute = false;

function revenir() {
  if (document.visibilityState !== "visible" || !nonLues) return;
  nonLues = 0;
  for (const l of liens) l.el.href = l.href;
  liens = [];
  document.title = titreAvant;
}

/** Une réponse d'un agent est arrivée : rien si l'onglet est sous les yeux, sinon le favicon et le titre le disent. */
export function signalerReponse() {
  if (typeof document === "undefined" || document.visibilityState === "visible") return;
  if (!ecoute) {
    document.addEventListener("visibilitychange", revenir);
    ecoute = true;
  }
  if (!nonLues) {
    titreAvant = document.title;
    liens = [...document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]')].map((el) => ({ el, href: el.href }));
    for (const l of liens) l.el.href = ICONE_RECUE;
  }
  nonLues += 1;
  document.title = `(${nonLues}) ${titreAvant}`;
}
