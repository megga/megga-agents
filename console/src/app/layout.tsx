import type { Metadata } from "next";
import { Figtree } from "next/font/google";
import { DEMARRAGE_LANGUE } from "@/components/clone/premiers-pas/langues";
import "./globals.css";

const figtree = Figtree({ variable: "--font-figtree", subsets: ["latin"], weight: ["400", "500", "600", "700", "800"] });

// Chaque écran a son titre d'onglet (« À valider, MEGGA ») ; sans titre, « MEGGA ».
export const metadata: Metadata = {
  title: { default: "MEGGA", template: "%s, MEGGA" },
  description: "Vos agents MEGGA",
};

// Avant le premier affichage : la langue du cookie « langue » (langues.ts, repli fr), le thème de la console (clair pour qui n'a rien choisi, même quand l'appareil est en sombre ;
// sombre, ou celui de l'appareil, s'il a été choisi ; règle de Julien du 26.11.2026, comme le logiciel du clone), et l'anneau de focus au clavier seulement. Le
// logiciel du clone a le sien (data-theme-clone) : clair par défaut, même quand l'appareil est en sombre (Julien, 29.11.2026),
// sombre ou « systeme » s'il a été choisi dans ses Réglages ; la couleur de vos bulles aussi (Réglages, Général).
const DEMARRAGE = `(function(){var d=document.documentElement;function t(){var c=null;try{c=localStorage.getItem("theme")}catch(e){}
var s=c==="sombre"||(c==="appareil"&&matchMedia("(prefers-color-scheme: dark)").matches);d.setAttribute("data-theme",s?"douce":"light")}
t();matchMedia("(prefers-color-scheme: dark)").addEventListener("change",t);window.__theme=t;
var k=null;try{k=localStorage.getItem("clone-theme")}catch(e){}d.setAttribute("data-theme-clone",k==="sombre"||k==="systeme"?k:"clair");
var b=null;try{b=localStorage.getItem("clone-bulle-moi")}catch(e){}var C={bleu:"#3B82F6",violet:"#8B5CF6",rose:"#EC4899",rouge:"#EF4444",orange:"#F97316",ambre:"#F59E0B",vert:"#22C55E",turquoise:"#14B8A6"};
if(b&&C[b]){d.setAttribute("data-bulle-moi",b);d.style.setProperty("--couleur-moi",C[b])}
addEventListener("mousedown",function(){d.classList.add("souris")},true);
addEventListener("keydown",function(e){if(e.key==="Tab")d.classList.remove("souris")},true)})();` + DEMARRAGE_LANGUE;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className={figtree.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: DEMARRAGE }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
