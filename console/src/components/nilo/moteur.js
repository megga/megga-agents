// Nilo en entier : la fourrure de la planche posée sur un volume, les bras de la planche des mouvements dépliés d'une pose à l'autre.
// Aucune dépendance. Une seule image à charger ; un seul contexte WebGL2 pour tous les Nilo d'une page.
// `preparer` compile à part, `dessiner` pose une image, `esprit` rend l'état du visage à chaque pas de temps ; la boucle, le
// cadre et les scènes sont dans vivant.ts et scenes.ts.
export const Nilo = (() => {
  const TAU = Math.PI * 2;
  const L = 1710, H = 2900; // le cadre d'origine, en unités du dessin
  const D = {reglageG:[35.7,4.083,12647.516,122.163,7.662,-7.912,69.5,-52,17,22.5,0.42,0.584,-0.593,-1.573],reglageD:[-41.362,6.505,19568.75,121.046,-3.041,-7.141,42.784,-55.075,22.375,25.075,0.493,0.2,-1.733,-1.1],centres:{G:[605.4,823.4],D:[1105.2,820.5]},contours:{hG:[140.29,-3.47,-0.97,0.76,-2.55,0.22,2.36,-1.03,0.6,-0.51,0.27,-0.06,-0.03,-0.18,-0.13],hD:[138.94,-1.73,0.65,1.08,3.35,-0.75,2.58,-1.56,-0.59,1.09,0.33,-1.14,-0.12,0.55,-0.14],sG:[140.98,-11.66,2.83,-2.83,-2.62,0.26,2.69,-1.29,0.74,0.36,-0.08,-0.1,0.27,0.1,0.08],sD:[140.79,-1.67,4.8,-3.12,3.06,0.19,1.62,-1.46,-0.44,0.24,-0.15,0.05,-0.18,0.08,0.22]},oeilG:{haut:[-153.86,-0.0,108.0],bas:[142.53,-10.0,-80.0],pli:[-7.84,28.72,47.57,-8.52,-9.48]},oeilD:{haut:[-148.86,10.0,104.0],bas:[142.35,4.0,-78.0],pli:[-4.64,-20.1,36.21,-2.42,3.1]},boucheh:[850.5,150.5,1070.74,4.27,-41.19,-27.49,3.36,22.74],bouche2:[846.5,182.5,1069.6,2.22,-71.64,-9.94,5.5,7.15],bouche3:[856.0,153.0,1070.59,-6.0,-37.24,-15.05,8.12,-2.63],lampe:[4.01,0.526,-0.815,-0.226,1.218,-0.206,-0.018,0.049,-0.03],blancs:{G:[[0.6797,0.6884,0.7181],[0.1807,0.161,0.1131],[-0.2396,-0.2218,-0.1997],[-0.066,-0.0563,-0.0418],[0.0159,0.008,0.0085],[-0.1141,-0.1095,-0.0978],[0.0081,0.0064,0.0055],[0.0111,0.0097,0.0068],[0.0008,0.0016,0.002],[0.0042,0.0035,0.0021]],D:[[0.8243,0.8202,0.823],[0.066,0.0654,0.053],[-0.1387,-0.1416,-0.1405],[-0.026,-0.0236,-0.0268],[0.0264,0.0255,0.0186],[-0.0689,-0.0655,-0.062],[-0.0067,-0.0063,-0.0064],[0.0021,0.0022,0.0014],[0.0033,0.0033,0.0036],[-0.0013,-0.001,0.0026]]},R2:[392,544,1312,1200],R4:[636,952,1060,1256],planche:{base:[0,0,1284,2176],fermes:[1601,2755,690,492],ronde:[2299,2184,318,228],irisG:[2625,2184,208,208],irisD:[2625,2400,208,208],bras:[1292,0,1600,2176],ombres:[1601,2184,671,563],bouches:[0,2184,1593,796]},epaule:[1470,1372],bras:{ventre:{J:[[1470,1770],[1320,1785],[1205,1790],[1090,1800]],r:[205,210,190,150],o:0,repli:97},long:{J:[[1605,1640],[1675,1930],[1695,2080],[1690,2190]],r:[120,148,120,90],o:0,repli:0},T:{J:[[1690,1422],[1960,1422],[2140,1430],[2340,1455]],r:[178,165,140,95],o:0,repli:0},leves:{J:[[1640,1130],[1810,905],[1905,665],[1950,480]],r:[195,190,205,190],o:1,repli:-196,pli:[-0.7035,-0.7107,-1788.8,0,0,0,0,0]},coucou:{J:[[1734,1335],[1834,1020],[1900,860],[1945,680]],r:[205,200,215,190],o:1,repli:-227},paumes:{J:[[1620,1600],[1820,1560],[2010,1515],[2175,1490]],r:[180,180,180,150],o:1,repli:-136,pli:[0.6423,-0.7665,3.6,-0.2832,-0.9591,-1829.0,165,0.09]},presente:{J:[[1700,1455],[1950,1410],[2150,1345],[2320,1340]],r:[185,190,185,150],o:1,repli:-222},menton:{J:[[1580,1620],[1310,1480],[1135,1380],[1000,1340]],r:[195,195,190,130],o:0.35,repli:4}},pieces:{ventreG:{p:[489,0,481,619],s:0.74971,o:[-797.38,-911.13],b:[305,180,127,149],z:[880,1032]},ventreD:{p:[0,0,481,627],s:0.74971,o:[-801.13,-902.13],b:[526,177,127,151],z:[885,1020]},longG:{p:[0,635,252,531],s:0.5025,o:[-678.43,-604.55],b:[416,0,108,178],z:[1168,1021]},longD:{p:[489,627,252,533],s:0.5025,o:[-679.82,-598.55],b:[305,0,109,178],z:[1169,1009]},coucou:{p:[260,1168,400,517],s:0.5025,o:[-670.44,-312.55],b:[526,0,145,175],z:[1152,438]},TG:{p:[1074,1882,526,244],s:0.5025,o:[-671.43,-585.55],b:[481,451,177,107],z:[1154,982]},TD:{p:[538,1882,528,256],s:0.5025,o:[-670.83,-577.55],b:[302,451,177,110],z:[1151,967]},levesG:{p:[978,616,419,608],s:0.5025,o:[-668.44,-219.55],b:[153,0,150,197],z:[1148,253]},levesD:{p:[978,0,422,608],s:0.5025,o:[-666.82,-218.55],b:[0,0,151,197],z:[1145,252]},paumesG:{p:[1061,1232,445,320],s:0.5025,o:[-686.44,-593.55],b:[144,199,157,126],z:[1183,999]},paumesD:{p:[1061,1560,442,314],s:0.5025,o:[-688.82,-599.55],b:[144,327,156,124],z:[1188,1010]},presente:{p:[0,1693,530,292],s:0.5025,o:[-670.82,-551.55],b:[434,330,178,119],z:[1151,914]},menton:{p:[668,1232,385,346],s:0.5025,o:[-487.83,-579.55],b:[0,199,142,132],z:[788,971]}},levres:{large:{p:[809,566,494,230],r:[506,989,706,328],m:[855.0,250.8,1049.7,0.75],h:[21.72,2.821,-0.019,1.414],b:[120.105,0.444,0.005,-0.341],l:[0,40],j:5},moyenne:{p:[315,345,486,257],r:[511,993,695,367],m:[853.8,245.5,1055.3,-0.29],h:[20.109,2.761,0.086,2.314],b:[160.326,0.477,-0.008,-0.198],l:[0,47],j:65},grande:{p:[315,0,522,337],r:[477,993,746,481],m:[849.8,271.5,1106.2,-0.91],h:[-30.127,0.192,-0.044,1.571],b:[216.019,0.746,0.018,0.159],l:[0,50],j:165},ronde:{p:[0,0,307,344],r:[633,952,438,491],m:[851.0,101.8,1170.8,-0.98],h:[-109.441,0.892,0.026,0.517],b:[106.466,0.86,0.004,0.426],l:[13,59],j:105},ou:{p:[845,286,289,272],r:[656,925,413,389],m:[857.0,105.0,1102.4,-1.26],h:[-33.628,3.789,-0.423,-3.0],b:[27.602,4.556,-0.649,-3.0],l:[44,76],j:50},langue:{p:[1142,286,451,248],r:[529,997,644,354],m:[849.5,222.8,1059.3,-0.6],h:[23.468,1.624,-0.059,0.624],b:[156.444,0.455,0.011,-0.525],l:[0,30],j:52},rire:{p:[845,0,491,278],r:[504,990,702,397],m:[851.5,246.2,1049.9,2.14],h:[34.01,1.6,-0.059,0.675],b:[194.384,0.735,0.004,0.047],l:[0,47],j:75},nu:{p:[0,352,283,107],r:[649,969,404,153]}},fermees:{pressee:[852.0,167.0,1067.08,1.18,-28.08,-7.43,-4.42,5.61],rentree:[852.0,171.0,1055.67,5.77,-12.4,-16.72,-6.46,10.97]}};
  const mel = (a, b, t) => a + (b - a) * t, borne = (x, a, b) => x < a ? a : x > b ? b : x, doux = (a, b, x) => { const t = borne((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  // ---- Le dessin ----------------------------------------------------------------------------
  const f = n => { const t = String(+(+n).toFixed(4)); return /[.e]/.test(t) ? t : t + "."; };
  const tab = a => `float[${a.length}](${a.map(f).join(",")})`, v2 = a => `vec2(${a.map(f).join(",")})`, v3 = a => `vec3(${a.map(f).join(",")})`;
  const SOMMET = `#version 300 es
    in vec2 a; uniform vec4 uVue; out vec2 v;
    void main() { v = uVue.xy + vec2(a.x, 1. - a.y) * uVue.zw; gl_Position = vec4(a * 2. - 1., 0., 1.); }`;

  // ---- Les bras : ceux de la planche des mouvements, dépliés d'une pose à l'autre ------------------
  // Un squelette de cinq points ; chaque image de bras est ramenée sur lui, puis leurs contours se fondent. À la pose de la planche, rien n'est déformé.
  // Tout est calculé pour le côté droit de l'écran ; le gauche en est le reflet.
  const RAD = Math.PI / 180, POSES = {};
  for (const [n, k] of Object.entries(D.bras)) {
    const J = [D.epaule, ...k.J], a = [], l = []; for (let i = 0; i < 4; i++) { const x = J[i + 1][0] - J[i][0], y = J[i + 1][1] - J[i][1]; let v = Math.atan2(y, x) / RAD; if (i && v < a[i - 1] - 200) v += 360; if (n === "menton" && v < 0) v += 360; a.push(v); l.push(Math.hypot(x, y)); }
    POSES[n] = { J, l, r: k.r, repli: k.repli, pli: k.pli, abs: a, q: [a[0], a[1] - a[0], a[2] - a[1], a[3] - a[2], k.o] };
  }
  const PIECES = { G: {}, D: {} }; for (const [n, p] of Object.entries(D.pieces)) { const c = /[GD]$/.test(n) ? n.slice(-1) : n === "coucou" ? "G" : "D"; PIECES[c][n.replace(/[GD]$/, "")] = p; }
  // la part de chaque image, selon l'angle du bras, du coude et l'ouverture de la main ; trois au plus
  function parts(q, cles) {
    let w = cles.map(n => { const k = POSES[n].q; return 1 / (Math.hypot(q[0] - k[0], .8 * (q[1] - k[1]), 38 * (q[4] - k[4])) ** 3 + 1e-4); });
    const seuil = [...w].sort((a, b) => b - a)[3] ?? 0, s = w.reduce((a, v) => a + Math.max(0, v - seuil), 0); return w.map(v => Math.max(0, v - seuil) / s);
  }
  // q : [haut du bras, coude, main, doigts, main ouverte] ; plus : ce qui s'ajoute au geste (balancement, accent), sans changer d'image
  function membre(q, plus, cote) {
    const cles = Object.keys(PIECES[cote]), w = parts(q, cles), l = [0, 0, 0, 0], r = [0, 0, 0, 0];
    cles.forEach((n, i) => { for (let j = 0; j < 4; j++) { l[j] += w[i] * POSES[n].l[j]; r[j] += w[i] * POSES[n].r[j]; } });
    const J = [[...D.epaule]], a = []; let v = 0; for (let i = 0; i < 4; i++) { v += q[i] + (plus?.[i] ?? 0); a.push(v); J.push([J[i][0] + l[i] * Math.cos(v * RAD), J[i][1] + l[i] * Math.sin(v * RAD)]); }
    const K = new Float32Array(60), A = new Float32Array(12), B = new Float32Array(12), O = new Float32Array(12), Z = new Float32Array(12), M = new Float32Array(3), N = new Float32Array(3), F = new Float32Array(18); let n = 0, pli = [0, 1, 0];
    cles.map((c, i) => [w[i], c]).filter(x => x[0] > .0005).sort((x, y) => y[0] - x[0]).slice(0, 3).forEach(([p, c]) => {
      const k = POSES[c], m = PIECES[cote][c]; for (let i = 0; i < 5; i++) K.set([k.J[i][0], k.J[i][1], i ? k.r[i - 1] / r[i - 1] : 1, i < 4 ? (k.abs[i] - a[i]) * RAD : 0], (n * 5 + i) * 4);
      A.set(m.p, n * 4); B.set([m.s, ...m.o, p], n * 4); O.set(m.b, n * 4); Z.set([...m.z, k.repli, k.r[0] + 24], n * 4); const u = Math.abs(K[n * 20 + 7] - K[n * 20 + 3]) + Math.abs(K[n * 20 + 3]), e = k.pli?.[6] ? doux(0, .07, u) : doux(.04, .16, u); M[n] = 12 * (1 - e) / Math.max(e, .004); N[n] = +(c !== "leves"); if (k.pli) F.set(k.pli.slice(0, 6), n * 6); if (k.pli?.[6]) { const e = r[1] / k.r[1]; pli = [doux(0, .05, u) * doux(.2, .55, p), k.pli[6] * e, k.pli[7] * e]; } n++; });
    const m = 330, xs = J.map(p => p[0]), ys = J.map(p => p[1]);
    return { J: new Float32Array(J.flat()), K, A, B, O, Z, M, N, F, pli, n, boite: [Math.min(...xs) - m, Math.min(...ys) - m, Math.max(...xs) + m, Math.max(...ys) + m] };
  }
  // la distance au bord de chaque image de bras, au huitième : elle fait glisser un contour vers l'autre
  function distances(a, l, h, stride, x0, y0) {
    const n = (l + 2) * (h + 2), I = new Float32Array(n), O = new Float32Array(n).fill(1e3), W = l + 2;
    for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) { const v = a[((y + y0) * stride + x + x0) * 4 + 3], i = (y + 1) * W + x + 1; I[i] = v > 247 ? 1e3 : 0; O[i] = v < 8 ? 1e3 : 0; }
    for (const F of [I, O]) { const r = 1.4142;
      for (let y = 1; y <= h; y++) for (let x = 1; x <= l; x++) { const i = y * W + x; F[i] = Math.min(F[i], F[i - 1] + 1, F[i - W] + 1, F[i - W - 1] + r, F[i - W + 1] + r); }
      for (let y = h; y; y--) for (let x = l; x; x--) { const i = y * W + x; F[i] = Math.min(F[i], F[i + 1] + 1, F[i + W] + 1, F[i + W + 1] + r, F[i + W - 1] + r); } }
    return (x, y) => { const i = (y + 1) * W + x + 1; return (I[i] - O[i]) * 8; };
  }
  // la posture : les pieds restent plantés, le bassin glisse, le torse penche, le ventre respire
  const POSTURE = `
    vec2 tourne(vec2 d, float a) { float c = cos(a), s = sin(a); return vec2(c * d.x - s * d.y, s * d.x + c * d.y); }
    vec2 posture(vec2 p) {
      p.y = 2800. - (2800. - p.y) / (1. + uS.z * smoothstep(2800., 2300., p.y)); p.x -= uS.x * smoothstep(2790., 2330., p.y);
      p = vec2(852., 2350.) + tourne(p - vec2(852., 2350.), -uS.y * smoothstep(2420., 1700., p.y));
      p.x = 852. + (p.x - 852.) / (1. + uT.w * smoothstep(1150., 1440., p.y) * smoothstep(2640., 2100., p.y)); return p; }`;
  const FRAGMENT_BRAS = `#version 300 es
    precision highp float; precision highp int;
    in vec2 v; out vec4 sortie;
    uniform sampler2D tA, tO; // les bras ; leur distance au bord et leur ombre
    uniform vec2 uJ[5];  // le squelette du moment
    uniform vec4 uK[15]; // par image : ses articulations, son épaisseur, l'angle qui l'en sépare
    uniform vec4 uA[3], uB[3], uO[3], uZ[3];
    uniform vec4 uT, uS, uR; // uR : côté, ombre ou couleur, fond sombre, taille d'un point
    ${POSTURE}
    float g(float x) { return x > 1. ? 1. : x * (2. - x); }
    uniform vec3 relache, ancre; // à la pose de la planche, aucune coupe ; contre le cou, l'épaule ne tourne pas, sauf bras levés
    uniform vec3 uF[6], uP; // par image, les deux bords du pli : celui du haut du bras, celui de l'avant-bras ; uP : le pli du moment
    // le bras vu à la place (i, t) du squelette
    vec4 couche(vec2 p, int i, float t, float libre, float raide, out float ombre) { // raide : près du pli, chaque os garde sa propre rotation
      float l = distance(uJ[i], uJ[i + 1]), z = min(.5, 190. / l); vec2 J = mix(uJ[i], uJ[i + 1], t), e = p - J;
      float champ = 0., net = 0.; vec4 c = vec4(0.); ombre = 0.; vec2 os = (uJ[i + 1] - uJ[i]) / l; // le côté du bras, sans saut au coude
      if (i < 3) os = mix(os, normalize(uJ[i + 2] - uJ[i + 1]), .5 * (1. - g((1. - t) / z))); if (i > 0) os = mix(os, normalize(uJ[i] - uJ[i - 1]), .5 * (1. - g(t / z))); os = normalize(os); float cote = os.x * e.y - os.y * e.x;
      for (int k = 0; k < 3; k++) { float w = uB[k].w; if (w <= 0.) break; int b = 5 * k + i;
        float d = uK[b].w; if (i == 0) d *= mix(.5 * mix(1., smoothstep(1452., 1552., p.x), ancre[k]), 1., g(t * l / 230.)); else d += (i == 1 ? 1. - raide : 1.) * .5 * (uK[b - 1].w - uK[b].w) * (1. - g(t / z)); if (i < 3) d += (i == 0 ? 1. - raide : 1.) * .5 * (uK[b + 1].w - uK[b].w) * (1. - g((1. - t) / z));
        vec2 X = mix(uK[b].xy, uK[b + 1].xy, t) + tourne(e, d) * mix(uK[b].z, uK[b + 1].z, t);
        vec2 q = (X - uZ[k].xy) / 8., r = clamp(q, vec2(.5), uO[k].zw - .5); vec2 m = texture(tO, (uO[k].xy + r) / vec2(textureSize(tO, 0))).rg; ombre += w * mix(1., m.y, step(distance(q, r), .6));
        if (uR.y < .5) { float f = (m.x * 255. - 128.) * 1.6 - distance(q, r) * 8.;
          vec2 u = X * uB[k].x + uB[k].yz + .5, h = clamp(u, vec2(-3.), uA[k].zw + 3.); vec4 a = textureLod(tA, (uA[k].xy + h) / vec2(textureSize(tA, 0)), log2(max(uR.w * uB[k].x, .01)) - .35); if (distance(u, h) > .5) a = vec4(0.);
          float lim = 60.; if (i < 2) { vec3 P = uF[2 * k + i]; float relax = libre * relache[k] + (i == 1 ? 60. * smoothstep(.85, 1., t) : 0.); if (libre < .5) relax = min(0., (-20. - dot(p - uJ[1], normalize(uJ[1] - uJ[0]))) / 10.);
            if (P.z != 0.) lim = (P.z - dot(P.xy, X) + (i == 0 ? 6. + 26. * (1. - smoothstep(.36, .56, t)) : 8.) + 55. * (a.g - .17 * a.a)) / 8. + relax;
            else if (uZ[k].z != 0.) lim = (mix(abs(uZ[k].z), uZ[k].w, i == 0 ? smoothstep(.6, 1., t) : 1.) + 8. - cote * sign(uZ[k].z)) / 8. + relax; }
          champ += w * min(a.a + f / 8., lim); c += w * a * clamp(lim, 0., 1.); if (k == 0) net = a.a * clamp(lim, 0., 1.); } }
      float al = mix(clamp(champ, 0., 1.), net, smoothstep(.9, .99, uB[0].w)); if (al < .008 || c.a < .003) return vec4(0.);
      return vec4(min(c.rgb / c.a, vec3(1.)) * al, al);
    }
    void main() {
      vec2 p = posture(v); if (uR.x < 0.) p.x = 1704. - p.x;
      // la place le long du bras : le point du squelette le plus proche, sans saut d'un os à l'autre
      float ds[4], ts[4], dm = 1e9, s = 0., po = 0., ombre, dessous;
      for (int i = 0; i < 4; i++) { vec2 D = uJ[i + 1] - uJ[i], e = p - uJ[i]; float t = clamp(dot(e, D) / dot(D, D), 0., 1.); ts[i] = t; ds[i] = length(e - t * D) - (i == 0 ? 0. : i == 1 ? 130. * smoothstep(0., .45, t) : 130.); dm = min(dm, ds[i]); } // replié, l'avant-bras passe devant
      for (int i = 0; i < 4; i++) { float w = exp((dm - ds[i]) / 24.); s += w * (float(i) + ts[i]); po += w; }
      s /= po; int i = min(int(s), 3); float t = s - float(i);
      // au pli, le bord de l'avant-bras sépare les deux : devant l'avant-bras, derrière lui le haut du bras
      float raide = 0.; if (uP.x > 0. && i < 2) { vec2 D = normalize(uJ[2] - uJ[1]), e = p - uJ[1]; raide = uP.x * smoothstep(-70., -5., (D.y * e.x - D.x * e.y) - uP.y - uP.z * dot(e, D)) * (1. - smoothstep(.6, .85, s - 1.)); t = mix(t, ts[i], raide); }
      vec4 c = couche(p, i, t, 1., raide, ombre);
      if (uR.y > .5) { sortie = vec4(vec3(ombre), 1.); return; }
      if (raide > 0. && i == 1 && c.a < .995) c += (1. - c.a) * raide * couche(p, 0, ts[0], 0., 1., dessous);
      if (c.a < .003) discard; float al = c.a;
      c.rgb = mix(c.rgb, (c.rgb * 1.08 + vec3(.018, .020, .030) * al) * mix(.5, 1., smoothstep(.25, 1., al)), uR.z);
      sortie = vec4(min(c.rgb, vec3(al)), al);
    }`;
  // La parole : sept bouches ouvertes de la planche, trois mêlées au plus. Chacune est ramenée aux lèvres du moment avant d'être mêlée.
  const FORMES = ["pressee", "rentree", "large", "moyenne", "grande", "ronde", "ou", "langue", "rire"], IMAGES = FORMES.slice(2).map(n => D.levres[n]);
  function levres(p, repos) { // repos : la ligne de la bouche quand il ne parle pas
    const w = p.levres, I = new Float32Array(48), R = new Float32Array(12), P = new Float32Array(12), M = [0, 0, 0, 0], m = [0, 0, 0, 0, 0, 0, 0, 0], [, , fl, fh] = D.planche.bouches;
    const o = IMAGES.map((_, k) => [Math.max(w[k + 2], 0), k]).sort((a, b) => b[0] - a[0]), seuil = o[3][0], g = o.slice(0, 3).map(([v, k]) => [v - seuil, k]); // la quatrième s'efface d'elle-même
    const tot = g.reduce((a, b) => a + b[0], 0), plein = Math.min(o.reduce((a, b) => a + b[0], 0), 1), f = tot > 0 ? plein / tot : 0, a = Math.max(w[0], 0), b = Math.max(w[1], 0), reste = 1 - plein, z = a + b > reste ? reste / (a + b) : 1;
    const c = reste > .001 ? [1 - (a + b) * z / reste, a * z / reste, b * z / reste] : [0, 1, 0]; [repos, D.fermees.pressee, D.fermees.rentree].forEach((l, i) => l.forEach((v, j) => m[j] += v * c[i]));
    if (p.moue) { const k = 1 - 1.1 * p.moue; m[2] += .42 * (1 - k) * m[4]; for (let i = 4; i < 8; i++) m[i] *= k; } // sérieux : la ligne de la bouche s'aplatit
    m[0] *= reste; m[1] *= reste;
    g.forEach(([v, k], i) => { const q = IMAGES[k], s = v * f, [X, Y, l, h] = q.p; M[0] += s * q.l[0]; M[1] += s * q.l[1]; M[2] += s * q.j; M[3] += s; m[0] += s * q.m[0]; m[1] += s * q.m[1]; I.set([...q.m, ...q.h, ...q.b, q.l[0], q.l[1], q.j, s], i * 16); R.set(q.r, i * 4); P.set([X / fl, Y / fh, l / fl, h / fh], i * 4); });
    m[1] *= 1 + p.tire; return { m, M, I, R, P };
  }
  const NU = D.levres.nu, BOUCHE = `
    uniform sampler2D tM;
    uniform vec4 uM;     // lèvre du haut, lèvre du bas, descente du menton, part des bouches ouvertes
    uniform vec4 uQ[12]; // les trois bouches : coins, courbe du haut, courbe du bas, lèvres et part
    uniform vec4 uX[3], uY[3]; // leur place dans le dessin et dans la feuille
    uniform vec3 uL;     // ouverture, coins relevés, finesse de l'image
    float courbe(float u, vec4 m, vec4 c) { return m.z + m.w * u + c.x * pow(max(1. - u * u, 0.), c.y) * (1. + u * (c.z + c.w * u)); }`;
  const PARLER = `
      vec4 dire = vec4(0.); float suit = 1., releve = 0.; // suit : le pelage du héros suit la ligne de la bouche, tant qu'elle est presque fermée
      if (uM.w > .001 && abs(q.x - uB[0]) < 560. && q.y > 860. && q.y < 1700.) {
        float w = (q.x - uB[0]) / uB[1]; releve = uL.y * min(w * w, 1.5) * exp(-pow((q.y - 1090.) / 190., 2.)); q.y += releve;
        float uc = clamp(w, -1., 1.), y0 = bouche(uB, uc), hk[3], bk[3], h = 0., b = 0., dehors = max(abs(w) - 1., 0.) * uB[1], mince = .3 + .7 * sqrt(max(1. - uc * uc, 0.)), axe = exp(-pow((q.x - 850.) / 330., 2.)), pres = 1. - smoothstep(0., 150., dehors), part = mix(smoothstep(1050., 1120. + 1.7 * uM.z, q.y), 1., 1. - smoothstep(0., 60., dehors));
        for (int i = 0; i < 3; i++) { hk[i] = courbe(uc, uQ[4 * i], uQ[4 * i + 1]); bk[i] = courbe(uc, uQ[4 * i], uQ[4 * i + 2]); h += uQ[4 * i + 3].w * hk[i]; b += uQ[4 * i + 3].w * bk[i]; }
        h = y0 + (h - y0 * uM.w) * uL.x; b = max(y0 + (b - y0 * uM.w) * uL.x, h);
        float lh = h - q.y, lb = q.y - b, eh = uM.x * mince, eb = uM.y * mince, men = uM.z * uL.x, t = clamp((q.y - h) / max(b - h, .5), 0., 1.), trou = smoothstep(0., 5., min(-lh, -lb)), somme = 0.;
        // loin des lèvres, les coins ne tirent plus le pelage à la verticale
        float doux = smoothstep(0., 34., max(lh, lb)) * smoothstep(.86, .93, abs(uc)), ub = sign(uc) * .9, H = h, B = b, HK[3] = hk, BK[3] = bk;
        if (doux > 0.) { float hb = 0., bb = 0., yb = bouche(uB, ub); for (int i = 0; i < 3; i++) { float a = courbe(ub, uQ[4 * i], uQ[4 * i + 1]), z = courbe(ub, uQ[4 * i], uQ[4 * i + 2]); hb += uQ[4 * i + 3].w * a; bb += uQ[4 * i + 3].w * z; HK[i] = a; BK[i] = z; }
          hb = yb + (hb - yb * uM.w) * uL.x; bb = max(yb + (bb - yb * uM.w) * uL.x, hb); for (int i = 0; i < 3; i++) { HK[i] = hk[i] + (HK[i] - hb - hk[i] + h) * doux; BK[i] = bk[i] + (BK[i] - bb - bk[i] + b) * doux; } }
        for (int i = 0; i < 3; i++) { vec4 m = uQ[4 * i], e = uQ[4 * i + 3]; if (e.w < .002) continue;
          float dx = m.x + uc * m.y - uB[0] - uc * uB[1], dv = max(max(lh - eh, lb - eb), 0.), X = q.x + dx * (1. - smoothstep(0., max(90., 2.4 * abs(dx)), dehors)) * exp(-dv * dv / 14400.), Y, a = e.x * mince, z = e.y * mince;
          if (lh > 0.) Y = lh < eh ? HK[i] - lh * a / eh : q.y + pres * (HK[i] - a - h + eh) * chute((lh - eh) / 150.);
          else if (lb > 0.) Y = lb < eb ? BK[i] + lb * z / eb : q.y + mix((e.z - men) * axe * part, BK[i] + z - b - eb, pres * chute((lb - eb) / 420.));
          else Y = mix(hk[i], bk[i], t);
          float g = e.w * mix(1., smoothstep(0., 26., bk[i] - hk[i]) + .002, trou); somme += g; // dans la gueule, une bouche presque fermée ne pose pas ses lèvres
          vec2 k = (vec2(X, Y) - uX[i].xy) / uX[i].zw; if (min(k.x, k.y) > 0. && max(k.x, k.y) < 1.) dire += g * textureLod(tM, uY[i].xy + k * uY[i].zw, uL.z); }
        dire *= max(smoothstep(0., .34, uM.w), trou) / max(somme, .0001); suit = 1. - smoothstep(.06, .42, uM.w);
        float r = q.y, de = men * axe * part * (1. - smoothstep(1290., 1550. + men, q.y));
        if (lh > 0.) r += (y0 - h) * suit * pres * chute(lh / 120.) * smoothstep(2., 64., loin); else if (lb > 0.) r -= mix(de, b - y0, suit * pres * chute(lb / 230.)); else r = y0 + (t < .5 ? -1. : 1.);
        r -= releve; n.y += r - q.y + releve; k.y += r - q.y + releve; q.y = r; }`;

  // Un oeil : le contour relevé sur la planche s'ouvre plus grand (surprise), puis les paupières le resserrent vers leur pli.
  // n : la place dans le pelage neutre ; k : la place dans le pelage aux yeux clos.
  const OEIL = (q, i, sens) => `
    vec2 e${q} = q - C${q}; float s${q} = 1e3, H${q} = 0.;
    if (abs(e${q}.x) < 300. && e${q}.y > -440. && e${q}.y < 420.) { float d = max(length(e${q}), 1.), rh = rayon(e${q}, N${q}), rt = mix(rh, rayon(e${q}, S${q}), uV.z);
      vec2 w = e${q} * (1. + (rh - rt) * (d < rt ? d / rt : 1. - smoothstep(0., 90., d - rt)) / d);
      float u = w.x / 140., c = clamp(u, -1.15, 1.15), a = 1. - smoothstep(1.05, 1.8, abs(u)), hf = uP[${i}], bf = uP[${i + 1}];
      float ho = dot(AH${q}, vec3(1., c, c * c)), bo = dot(AB${q}, vec3(1., c, c * c)), pl = PL${q}[0] + c * (PL${q}[1] + c * (PL${q}[2] + c * (PL${q}[3] + c * PL${q}[4])));
      float ch = ho + (pl - ho) * a, cb = bo - (bo - pl) * a, y = w.y, Y = y, Z = y;
      H${q} = ho + hf * (pl + uV.w - ho) * a; float B = bo - bf * (bo - pl - uV.w) * a, bas = mix(200., 82., smoothstep(-.3, .55, ${sens} c));
      if (y < H${q}) { float o = chute((H${q} - y) / 260.); Y += (ho - H${q}) * o; Z += (ch - H${q}) * o; }
      else if (y > B) { float o = chute((y - B) / bas); Y += (bo - B) * o; Z += (cb - B) * o; }
      else { float t = (y - H${q}) / max(B - H${q}, .001); Y = mix(ho, bo, t); Z = mix(ch, cb, t); }
      vec2 z = vec2(w.x, Y); s${q} = max(length(z) - rayon(z, N${q}), max(H${q} - y, y - B));
      n += z - e${q}; k += vec2(w.x, Z) - e${q}; H${q} = y - H${q};
      float fermeture = (hf * (pl - ho) + bf * (bo - pl)) / (bo - ho);
      m = max(m, smoothstep(.16, .62, fermeture) * (1. - smoothstep(.80, 1., length((e${q} + vec2(0., 20.)) / vec2(210., e${q}.y < -20. ? 250. : 205.))))); }`;

  const FRAGMENT = `#version 300 es
    precision highp float; precision highp int;
    in vec2 v; out vec4 sortie;
    uniform sampler2D tB, tF, tR, tG, tD;
    uniform vec4 uT;    // tête : lacet et tangage (sinus), roulis, souffle
    uniform vec4 uD;    // déplacement de la tête ; tige gauche, tige droite
    uniform float uP[4]; // paupières, de 0 ouverte à 1 fermée : haut gauche, bas gauche, haut droite, bas droite
    uniform vec4 uV;    // sourire, bouche ronde, yeux grands, pli descendu
    uniform vec4 uG;    // place des iris
    uniform vec4 uI;    // iris, pupille, taille d'un point, fond sombre
    uniform float uB[8]; // la bouche du moment
    uniform vec4 uS;    // posture : bassin, torse penché, étirement ; ombre au sol
    const vec2 CG = ${v2(D.centres.G)}, CD = ${v2(D.centres.D)};
    const float NG[15] = ${tab(D.contours.hG)}, SG[15] = ${tab(D.contours.sG)}, ND[15] = ${tab(D.contours.hD)}, SD[15] = ${tab(D.contours.sD)};
    const float EG[14] = ${tab(D.reglageG)}, ED[14] = ${tab(D.reglageD)};
    const float PLG[5] = ${tab(D.oeilG.pli)}, PLD[5] = ${tab(D.oeilD.pli)}, B0[8] = ${tab(D.boucheh)}, B2[8] = ${tab(D.bouche2)}, LA[9] = ${tab(D.lampe)};
    const vec3 AHG = ${v3(D.oeilG.haut)}, ABG = ${v3(D.oeilG.bas)}, AHD = ${v3(D.oeilD.haut)}, ABD = ${v3(D.oeilD.bas)};
    const vec3 WG[10] = vec3[10](${D.blancs.G.map(v3).join(",")}), WD[10] = vec3[10](${D.blancs.D.map(v3).join(",")});

    ${POSTURE}
    float chute(float d) { return d > 1. ? 0. : d < .7 ? 1. - 1.176 * d : 1.96 * (1. - d) * (1. - d); }
    // ---- le volume, mesuré sur les vues de face et de profil
    float demi(float y) { float t = min(y - 1040., 0.) / 720.; return 595. * sqrt(max(1. - t * t, .02)) + max(y - 1040., 0.) * .0876; }
    float fond(float y) { float t = clamp((y - 345.) / 420., 0., 1.); return 680. * t * (2. - t) * (1. - smoothstep(1170., 1430., y)); }
    float museau(vec2 p) { vec2 d = (p - vec2(852., 1010.)) / vec2(215., 125.); return 70. * exp(-dot(d, d)); }
    // la clarté de la lampe selon la place sur le volume
    float lampe(float s, float y) { float w = (y - 820.) / 400.; return s * (LA[1] + s * (LA[2] + s * (LA[3] + s * LA[4]))) + w * (LA[5] + w * LA[6] + s * (LA[7] + s * LA[8])); }
    float rayon(vec2 d, const in float c[15]) { vec2 e = d / max(length(d), .001), z = e; float r = c[0]; for (int i = 1; i < 8; i++) { r += c[2 * i - 1] * z.x + c[2 * i] * z.y; z = vec2(z.x * e.x - z.y * e.y, z.x * e.y + z.y * e.x); } return r; }
    float carre(vec2 d) { d *= d; return sqrt(sqrt(dot(d, d))); }
    ${BOUCHE}
    float bouche(const in float c[8], float u) { return c[2] + u * (c[3] + u * (c[4] + u * (c[5] + u * (c[6] + u * c[7])))); }

    // ---- le globe : blanc, iris de la planche, bord de l'iris, ombre du pelage, reflet
    vec3 globe(vec2 e, float s, float sousH, vec2 o, const in vec3 w[10], sampler2D ti, const in float E[14]) {
      o += vec2(E[0], E[1]); vec2 p = clamp(e / 140., -1.05, 1.05); float x = p.x, y = p.y, px = uI.z;
      vec3 c = (w[0] + x * w[1] + y * w[2] + x * x * w[3] + x * y * w[4] + y * y * w[5] + x * x * x * w[6] + x * x * y * w[7] + x * y * y * w[8] + y * y * y * w[9]);
      float l = length(o), cs = sqrt(1. - min(l * l / E[2], .75)); vec2 a = l > .01 ? o / l : vec2(1., 0.), d = e - o; float al = dot(d, a); d += a * al * (1. / cs - 1.);
      float ri = E[3] * uI.x, rr = length(d) / ri; vec2 dc = d - vec2(E[4], E[5]) * uI.x * (1. - min(rr, 1.)); float rd = length(dc) / ri;
      float rp = rd < uI.y ? rd / uI.y * .66 : .66 + (rd - uI.y) / (1. - uI.y) * .34;
      vec3 i = textureLod(ti, dc / max(length(dc), .001) * rp / 2.08 + .5, log2(max(96. * px / ri, 1.))).rgb;
      float bord = smoothstep(.955, .985, rr); i = mix(i, i * .28 + vec3(.018, .022, .05), bord * .8);
      c *= 1. - .10 * exp(-max(rr - 1., 0.) * ri / 5.);
      c = mix(c, i, clamp(.5 - (rr - 1.) * ri / max(px, 1.6), 0., 1.));
      // l'ombre que le bord du pelage jette sur le globe
      c *= 1. - E[11] * exp(s / 3.5) * smoothstep(-.6, 1., dot(e / max(length(e), .001), vec2(E[12], E[13])));
      c *= mix(1., .62 + .38 * smoothstep(0., 60., sousH), min(1., 1.6 * max(uP[0], uP[2])));
      vec2 rh = vec2(E[8], E[9]) * mix(uI.x, 1., .15), h = tourne(e - o * .72 - vec2(E[6], E[7]) * mix(uI.x, 1., .15), E[10]) / rh; float hh = length(h), hr = min(rh.x, rh.y);
      c = mix(c, vec3(.965, .952, .945) - vec3(.085) * smoothstep(-.2, 1., dot(h, vec2(-.5, .75))), clamp(.5 - (hh - 1.) * hr / max(px, 2.6), 0., 1.));
      return c;
    }

    void main() {
      vec2 p = v, q;
      // 1. le souffle écarte les épaules ; la tête penche autour du cou et le corps reste en place
      p = posture(p); q = p;
      for (int i = 0; i < 3; i++) { float w = 1. - smoothstep(1090., 1500., q.y); q = vec2(852., 1330.) + tourne(p - vec2(852., 1330.) - w * uD.xy, -uT.z * w); }
      // 2. les tiges plient depuis leur base
      { float cote = q.x < 852. ? -1. : 1., t = cote < 0. ? uD.z : uD.w; vec2 a = vec2((q.x - 852.) * cote, q.y), b = a;
        for (int i = 0; i < 3; i++) b = vec2(222., 396.) + tourne(a - vec2(222., 396.), -t * smoothstep(-6., 300., dot(b - vec2(132., 350.), vec2(.3396, -.9405))));
        q = vec2(852. + cote * b.x, b.y); }
      // 3. la tête tourne : on cherche quel point du volume passe sous ce pixel
      vec2 t = q;
      for (int i = 0; i < 4; i++) { float s = clamp((q.x - 852.) / demi(q.y), -1., 1.); q.y = t.y - uT.y * (fond(q.y) * (1. - s * s) + museau(q)); }
      float W = demi(q.y), st = (t.x - 852.) / W, s = st, eclat = 1.;
      if (abs(st) < 1.) { float K = fond(q.y) * uT.x / W, g = st - K; s = 2. * g / (1. + sqrt(max(1. - 4. * K * g, 0.))); q.x = 852. + W * s; eclat = exp(clamp(lampe(st, t.y) - lampe(s, q.y), -.5, .5)); }
      q.x -= uT.x * museau(q);
      // 4. le visage
      vec2 n = q, k = q; float m = 0.;
      ${OEIL("G", 0, "")}
      ${OEIL("D", 2, "-")}
      float loin = min(length(eG), length(eD)) - 141.;
${PARLER}
      { float u = (q.x - uB[0]) / uB[1], c = clamp(u, -1.04, 1.04), y = bouche(uB, c), a = abs(u) - 1.;
        // le pli suit la bouche du moment ; quand elle se resserre pour parler, la fourrure des joues suit de plus loin
        float parle = smoothstep(0., .3, uM.w), e = q.y - y, F = exp(-e * e / (e < 0. ? 6084. : 12100.)) * smoothstep(2., 64., loin), P = mix(1.1 * uB[1], max(1.1 * uB[1], 3.6 * abs(B0[1] - uB[1])), parle);
        float V = mix(F, exp(-e * e / (e < 0. ? 15000. : 40000.)) * smoothstep(2., 64., loin), parle), A = 1. - smoothstep(0., P, a * uB[1]), z = mix(u, clamp(u, -1., 1.), parle), x = uB[0] + z * uB[1];
        A *= suit; n += A * vec2(V * (B0[0] + z * B0[1] - x), F * (bouche(B0, c) - y)); k += A * vec2(V * (B2[0] + z * B2[1] - x), F * (bouche(B2, c) - y));
        m = max(m, uV.x * suit * (1. - smoothstep(.62, 1., length((q - vec2(847., 1040.)) / vec2(290., 150.)))) * smoothstep(6., 46., loin)); }
      vec4 b = texture(tB, n / vec2(${f(L)}, ${f(H)}), -.35) * step(abs(n.x - 855.), 852.) * step(2., n.y); // rien ne déborde du bord de l'image
      vec3 c = b.rgb;
      if (m > .002) c = mix(c, texture(tF, (k - ${v2([D.R2[0], D.R2[1]])}) / ${v2([D.R2[2] - D.R2[0], D.R2[3] - D.R2[1]])}, -.35).rgb * b.a, m);
      if (uV.y > .002) { // la bouche ronde naît d'un pli court et s'ouvre en descendant
        float g = mix(.07, 1., uV.y), cy = mix(1104., 1126., smoothstep(0., .9, uV.y)); vec2 z = q - vec2(846., cy);
        float h0 = 50. * sqrt(max(1. - z.x * z.x / 3844., 0.)), h = h0 * g, ay = abs(z.y), ty = ay < h ? ay / g : ay > 160. ? ay : h0 + (ay - h) * (160. - h0) / (160. - h);
        vec2 r = vec2(846. + z.x, mix(1126., cy, clamp((length(z) - 40.) / 130., 0., 1.)) + (z.y < 0. ? -ty : ty));
        c = mix(c, texture(tR, (r - ${v2([D.R4[0], D.R4[1]])}) / ${v2([D.R4[2] - D.R4[0], D.R4[3] - D.R4[1]])}, -.35).rgb * b.a, smoothstep(.03, .24, uV.y) * (1. - smoothstep(.70, 1., carre((q - vec2(848., 1104.)) / vec2(208., 146.))))); }
      if (suit < 1.) { // la ligne de la bouche au repos s'efface derrière la bouche ouverte
        vec2 z = (n - vec2(${NU.r[0]}., ${NU.r[1]}.)) / vec2(${NU.r[2]}., ${NU.r[3]}.); if (min(z.x, z.y) > 0. && max(z.x, z.y) < 1.) { vec4 f = textureLod(tM, (vec2(${NU.p[0]}., ${NU.p[1]}.) + z * vec2(${NU.p[2]}., ${NU.p[3]}.)) / vec2(${D.planche.bouches[2]}., ${D.planche.bouches[3]}.), uL.z); c = mix(c, c * (1. - f.a) + f.rgb * b.a, 1. - suit); }
        c = c * (1. - dire.a) + dire.rgb * b.a; }
      c *= eclat;
      c = mix(c, (c * 1.08 + vec3(.018, .020, .030) * b.a) * mix(.5, 1., smoothstep(.25, 1., b.a)), uI.w); // sur fond sombre, la pointe des poils s'éteint : pas de halo
      float seuil = 4. + 2. * uI.z, fG = fwidth(sG), fD = fwidth(sD);
      float ouvG = sG > seuil ? 0. : clamp(.5 - sG / clamp(fG, .001, seuil), 0., 1.) * (1. - smoothstep(.97, 1., min(uP[0], uP[1]))), ouvD = sD > seuil ? 0. : clamp(.5 - sD / clamp(fD, .001, seuil), 0., 1.) * (1. - smoothstep(.97, 1., min(uP[2], uP[3])));
      if (ouvG > 0.) c = mix(c, globe(eG, sG, HG, uG.xy, WG, tG, EG), ouvG);
      if (ouvD > 0.) c = mix(c, globe(eD, sD, HD, uG.zw, WD, tD, ED), ouvD);
      // l'ombre de contact, sous les pieds
      vec2 so = (v - vec2(852. + uS.x * .1, 2806.)) / vec2(520., 46.); float om = uS.w * exp(-dot(so, so) * 1.6) * smoothstep(2700., 2800., v.y);
      sortie = vec4(min(c, vec3(b.a)), b.a + (1. - b.a) * om);
    }`;

  // ---- Le moteur : un seul contexte WebGL2, partagé --------------------------------------------
  let moteur, image, secours, chantier;
  function lancer() {
    const toile = document.createElement("canvas"); toile.width = toile.height = 1;
    // une carte graphique imitée par le processeur rendrait la page lente : l'image fixe la remplace. Certains navigateurs ne la signalent pas, son nom si
    const g = toile.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: "low-power", failIfMajorPerformanceCaveat: true }); if (!g) return null;
    const nom = g.getParameter(g.RENDERER), vrai = /^WebKit/.test(nom) && g.getExtension("WEBGL_debug_renderer_info");
    if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(vrai ? g.getParameter(vrai.UNMASKED_RENDERER_WEBGL) : nom)) { g.getExtension("WEBGL_lose_context")?.loseContext(); return null; }
    const lier = fragment => { const P = g.createProgram();
      for (const [t, s] of [[g.VERTEX_SHADER, SOMMET], [g.FRAGMENT_SHADER, fragment]]) { const o = g.createShader(t); g.shaderSource(o, s); g.compileShader(o); g.attachShader(P, o); }
      g.bindAttribLocation(P, 0, "a"); g.linkProgram(P); return P; };
    return { toile, g, P: lier(FRAGMENT), Q: lier(FRAGMENT_BRAS) };
  }
  const passer = () => new Promise(ok => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); ok(); }; c.port2.postMessage(0); });
  // l'ouverture par morceaux : la page répond entre deux. Rend vrai quand Nilo peut être dessiné, faux quand c'est l'image fixe
  async function preparer() {
    if (moteur || !image) return !!moteur;
    chantier ??= lancer(); if (!chantier) { moteur = null; return false; }
    const { g, P, Q } = chantier, fini = g.getExtension("KHR_parallel_shader_compile");
    while (fini && !g.isContextLost() && !(g.getProgramParameter(P, fini.COMPLETION_STATUS_KHR) && g.getProgramParameter(Q, fini.COMPLETION_STATUS_KHR))) await new Promise(ok => setTimeout(ok, 16));
    try { const o = ouvrir(); let r; while (!(r = o.next()).done) await passer(); moteur = r.value ?? null; } catch (e) { moteur = null; throw e; } // une carte qui refuse le programme : l'image fixe
    return !!moteur;
  }
  function* ouvrir() {
    if (!image) return null;
    const c0 = chantier ?? lancer(); chantier = null; if (!c0) return null;
    const { toile, g, P, Q } = c0;
    for (const p of [P, Q]) if (!g.getProgramParameter(p, g.LINK_STATUS)) { if (g.isContextLost()) return null; throw Error([g.getProgramInfoLog(p), ...g.getAttachedShaders(p).map(o => g.getShaderInfoLog(o))].join("\n")); }
    g.useProgram(P);
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), g.STATIC_DRAW);
    g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
    const fin = g.getExtension("EXT_texture_filter_anisotropic"), c = document.createElement("canvas"), x = c.getContext("2d");
    g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    for (const [i, n] of [[0, "base"], [1, "fermes"], [2, "ronde"], [3, "irisG"], [4, "irisD"], [5, "bras"], [7, "bouches"]]) {
      yield; const [X, Y, l, h] = D.planche[n]; c.width = l; c.height = h; x.drawImage(image, X, Y, l, h, 0, 0, l, h);
      g.activeTexture(g.TEXTURE0 + i); g.bindTexture(g.TEXTURE_2D, g.createTexture()); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, c); g.generateMipmap(g.TEXTURE_2D);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
      if (fin) g.texParameterf(g.TEXTURE_2D, fin.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      if (i !== 5) g.uniform1i(g.getUniformLocation(P, ["tB", "tF", "tR", "tG", "tD", , , "tM"][i]), i);
    }
    { yield; // l'ombre de chaque bras vient de l'image ; sa distance au bord se calcule ici
      const [X, Y, l, h] = D.planche.ombres, [bx, by] = D.planche.bras, c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true }), w = c.width = l; c.height = h; x.drawImage(image, X, Y, l, h, 0, 0, l, h); const o = x.getImageData(0, 0, l, h); x.clearRect(0, 0, l, h); x.imageSmoothingQuality = "high";
      for (const { p, s, o: d, b, z } of Object.values(D.pieces)) x.drawImage(image, bx + p[0], by + p[1], p[2], p[3], b[0] + (-d[0] / s - z[0]) / 8, b[1] + (-d[1] / s - z[1]) / 8, p[2] / s / 8, p[3] / s / 8);
      const a = x.getImageData(0, 0, l, h).data; for (const { b } of Object.values(D.pieces)) { const f = distances(a, b[2], b[3], w, b[0], b[1]); for (let y = 0; y < b[3]; y++) for (let u = 0; u < b[2]; u++) { const i = ((y + b[1]) * w + u + b[0]) * 4; o.data[i + 1] = o.data[i]; o.data[i] = borne(128 + f(u, y) / 1.6, 0, 255); o.data[i + 3] = 255; } yield; }
      g.activeTexture(g.TEXTURE6); g.bindTexture(g.TEXTURE_2D, g.createTexture()); g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, o); g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      for (const [k, v] of [[g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, k, v);
      g.useProgram(Q); g.uniform1i(g.getUniformLocation(Q, "tA"), 5); g.uniform1i(g.getUniformLocation(Q, "tO"), 6); }
    c.width = c.height = 1;
    const U = {}; for (const n of ["uVue", "uT", "uD", "uP", "uV", "uG", "uI", "uB", "uM", "uQ", "uX", "uY", "uL", "uS"]) U[n] = g.getUniformLocation(P, n);
    const B = {}; for (const n of ["uVue", "uJ", "uK", "uA", "uB", "uO", "uZ", "uT", "uS", "uR", "uF", "uP", "relache", "ancre"]) B[n] = g.getUniformLocation(Q, n);
    toile.addEventListener("webglcontextlost", e => { e.preventDefault(); if (moteur?.toile === toile) moteur = undefined; }, { once: true });
    return {
      toile, g,
      rendre(p, l, h, vue, sombre) {
        const X = Math.max(l, toile.width), Y = Math.max(h, toile.height); if (X > toile.width || Y > toile.height) { toile.width = X; toile.height = Y; }
        g.viewport(0, 0, l, h); g.useProgram(P); g.disable(g.BLEND); g.disable(g.SCISSOR_TEST);
        const S = p.sourire, R = p.rond, cl = p.coin, m = D.boucheh.map((b, i) => mel(mel(b, D.bouche2[i], S), D.bouche3[i], cl)); const r = doux(0, .26, R); m[1] = mel(m[1], 72, r); m[2] += 24 * r;
        // la parole : les bouches du moment, leurs mesures et leur place dans la feuille
        const o = levres(p, m);
        g.uniform4fv(U.uM, o.M); g.uniform4fv(U.uQ, o.I); g.uniform4fv(U.uX, o.R); g.uniform4fv(U.uY, o.P); g.uniform3f(U.uL, p.ouvre, p.coins, Math.max(Math.log2(.7 * vue.l / l) - .3, 0));
        g.uniform4f(U.uVue, vue.x, vue.y, vue.l, vue.l * h / l);
        g.uniform4f(U.uT, Math.sin(p.lacet), Math.sin(p.tangage), p.roulis, p.souffle);
        g.uniform4f(U.uD, p.bougeX, p.bougeY, p.tigeG, p.tigeD);
        g.uniform1fv(U.uP, [1 - p.ouvG, Math.max(1 - p.ouvG, p.basG), 1 - p.ouvD, Math.max(1 - p.ouvD, p.basD)]);
        g.uniform4f(U.uV, S, R, p.grand, p.pli);
        const rx = p.regardX, ry = p.regardY, k = p.conv;
        g.uniform4f(U.uG, D.reglageG[0] * (k - 1) + rx * (rx > 0 ? 32 : 46), ry * 30, D.reglageD[0] * (k - 1) + rx * (rx > 0 ? 46 : 32), ry * 30);
        g.uniform4f(U.uI, p.iris, p.pupille, vue.l / l, sombre ? 1 : 0);
        g.uniform1fv(U.uB, o.m);
        const po = [p.bassin, p.torse, p.etend, p.sol], te = [Math.sin(p.lacet), Math.sin(p.tangage), p.roulis, p.souffle]; g.uniform4fv(U.uS, po);
        g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
        // les bras : d'abord leur ombre sur le corps, puis eux-mêmes
        g.useProgram(Q); g.enable(g.BLEND); g.enable(g.SCISSOR_TEST); g.uniform4f(B.uVue, vue.x, vue.y, vue.l, vue.l * h / l); g.uniform4fv(B.uT, te); g.uniform4fv(B.uS, po);
        for (const [q, plus, n, c] of [[p.brasG, p.plusG, "G", -1], [p.brasD, p.plusD, "D", 1]]) {
          const b = membre(q, plus, n), k = l / vue.l, m = 40 + Math.abs(p.bassin) + 1500 * Math.abs(p.torse), x0 = c > 0 ? b.boite[0] : 1704 - b.boite[2], x1 = c > 0 ? b.boite[2] : 1704 - b.boite[0];
          const X0 = Math.max(0, Math.floor((x0 - m - vue.x) * k)), X1 = Math.min(l, Math.ceil((x1 + m - vue.x) * k)), Y0 = Math.max(0, Math.floor((b.boite[1] - m - vue.y) * k)), Y1 = Math.min(h, Math.ceil((b.boite[3] + m - vue.y) * k)); if (X1 <= X0 || Y1 <= Y0) continue; g.scissor(X0, h - Y1, X1 - X0, Y1 - Y0);
          g.uniform2fv(B.uJ, b.J); g.uniform4fv(B.uK, b.K); g.uniform4fv(B.uA, b.A); g.uniform4fv(B.uB, b.B); g.uniform4fv(B.uO, b.O); g.uniform4fv(B.uZ, b.Z); g.uniform3fv(B.relache, b.M); g.uniform3fv(B.ancre, b.N); g.uniform3fv(B.uF, b.F); g.uniform3fv(B.uP, b.pli);
          g.blendFuncSeparate(g.ZERO, g.SRC_COLOR, g.ZERO, g.ONE); g.uniform4f(B.uR, c, 1, 0, vue.l / l); g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
          g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA); g.uniform4f(B.uR, c, 0, sombre ? 1 : 0, vue.l / l); g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
        }
        return toile;
      },
    };
  }
  // d'une traite, quand le navigateur a repris la carte graphique entre deux gestes
  const pret = () => { if (moteur === undefined || moteur?.g.isContextLost()) { moteur = undefined; const o = ouvrir(); let r; do r = o.next(); while (!r.done); moteur = r.value ?? null; } return moteur; };

  const NEUTRE = { lacet: 0, tangage: 0, roulis: 0, souffle: 0, bougeX: 0, bougeY: 0, tigeG: 0, tigeD: 0, regardX: 0, regardY: 0, conv: 1, ouvG: 1, ouvD: 1, basG: 0, basD: 0, sourire: 0, coin: 0, rond: 0, levres: new Float32Array(9), ouvre: 1, tire: 0, coins: 0, moue: 0, grand: 0, pli: 0, iris: 1, pupille: .66, bassin: 0, torse: 0, etend: 0, sol: .2, brasG: POSES.ventre.q, brasD: POSES.ventre.q };
  const EXPRESSIONS = { neutre: {}, contente: { ouvG: 0, ouvD: 0, sourire: 1 }, clin: { ouvD: 0, coin: 1 }, surprise: { rond: 1, grand: 1, iris: .64, pupille: .67, conv: 1.25 } };

  // dessine Nilo dans un contexte 2D ; vue : le coin et la largeur du cadre, en unités du dessin
  function dessiner(ctx, p, l, h, { vue = { x: 0, y: 0, l: L }, sombre = false } = {}) {
    const m = pret(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, l, h);
    if (!m) { if (secours?.complete) { const k = l / vue.l; ctx.imageSmoothingQuality = "high"; ctx.drawImage(secours, -vue.x * k, -vue.y * k, L * k, H * k); } return false; }
    const e = l < 420 ? 2 : 1, t = m.rendre(p, l * e, h * e, vue, sombre); ctx.imageSmoothingEnabled = e > 1; ctx.imageSmoothingQuality = "high"; ctx.drawImage(t, 0, t.height - h * e, l * e, h * e, 0, 0, l, h); return true;
  }
  // rend la mémoire de la carte graphique ; `preparer` rouvre
  function fermer() { const g = (moteur ?? chantier)?.g; moteur = undefined; chantier = null; g?.getExtension("WEBGL_lose_context")?.loseContext(); }
  function charger(src) { const i = new Image(); i.src = src; return i.decode().then(() => { image = i; moteur = undefined; }); }
  // ---- La vie : des ressorts qui partent toujours de la position du moment ---------------
  class Ressort {
    constructor(v, reponse, amorti) { this.v = this.but = v; this.d = 0; this.w = TAU / reponse; this.a = amorti; }
    avance(dt) {
      const { w, a } = this, x = this.v - this.but, v = this.d;
      if (a >= 1) { const e = Math.exp(-w * dt), b = v + w * x; this.v = this.but + (x + b * dt) * e; this.d = (v - w * b * dt) * e; }
      else { const wd = w * Math.sqrt(1 - a * a), e = Math.exp(-a * w * dt), c = Math.cos(wd * dt), s = Math.sin(wd * dt), b = (v + a * w * x) / wd; this.v = this.but + e * (x * c + b * s); this.d = e * ((b * wd - a * w * x) * c - (x * wd + a * w * b) * s); }
    }
    pose(v) { this.v = this.but = v; this.d = 0; }
  }
  // réponse en secondes, amorti (1 : aucun rebond) ; la tête ne rebondit jamais, seules les tiges et la pupille ont de l'élan
  const REPONSES = { lacet: [.66, 1], tangage: [.62, 1], roulis: [.78, 1], bougeX: [.7, 1], bougeY: [.6, 1], regardX: [.13, 1], regardY: [.13, 1], ouvG: [.18, 1], ouvD: [.18, 1], basG: [.26, 1], basD: [.26, 1], sourire: [.26, 1], coin: [.26, 1], rond: [.19, 1], coins: [.3, 1], moue: [.3, 1], ouvre: [.12, 1], bassin: [.95, 1], torse: [.85, 1], etend: [.5, 1], grand: [.24, .8], iris: [.30, .74], pupille: [.5, .8], conv: [.24, 1], tigeG: [.62, .34], tigeD: [.68, .34] };
  const BRAS = [.60, .66, .74, .80, .54]; // haut du bras, coude, main, doigts, main ouverte : l'épaule part, la main arrive après elle

  // ---- Les gestes : de petites scènes de une à trois secondes, jamais deux fois la même. [instant, ce qui change]
  // c : le côté tiré au sort (-1 ou 1), f : la force (de .8 à 1.15) ; G et D : la pose de chaque bras, « ventre » sinon ; va : la main salue
  const GESTES = {
    rire: (c, f) => [[0, { e: "contente", tangage: .10 * f, roulis: .03 * c, joie: .8, torse: .012 * c }], [.26, { e: "contente", tangage: .02, roulis: .05 * c, tigeG: .1, tigeD: .1, joie: .9, torse: .012 * c }], [.5, { e: "contente", tangage: .09 * f, roulis: .05 * c, joie: .8, torse: .012 * c }], [.76, { e: "contente", tangage: .02, roulis: .06 * c, tigeG: .08, tigeD: .08, joie: .7 }], [1.3, { sourire: .9, roulis: .04 * c }], [1.8]],
    clin: (c, f) => [[0, { e: "clin", c, lacet: -.07 * c * f, roulis: -.06 * c * f, basO: .3, tigeG: c > 0 ? 0 : .14, tigeD: c > 0 ? .14 : 0 }], [.62, { sourire: .5, roulis: -.04 * c }], [1.3]],
    curieux: (c, f) => [[0, { roulis: .10 * c * f, lacet: .05 * c, tangage: -.03, grand: .35, iris: 1.04, pupille: .72, tigeG: c > 0 ? -.2 : .12, tigeD: c > 0 ? .12 : -.2, D: "menton" }], [1.5, { roulis: .03 * c, sourire: .55, basG: .16, basD: .16 }], [2.4]],
    timide: (c, f) => [[0, { lacet: .2 * c * f, tangage: .11 * f, roulis: .06 * c, rx: .75 * c, ry: .7, sourire: .5, ouvG: .72, ouvD: .72, tigeG: .16, tigeD: .16 }], [.95, { lacet: .14 * c, tangage: .10 * f, roulis: .05 * c, rx: -.6 * c, ry: -.25, sourire: .7, ouvG: .82, ouvD: .82 }], [1.6, { e: "contente", tangage: .05 }], [2.4]],
    surpris: (c, f) => [[0, { e: "surprise", tangage: -.07 * f, tigeG: -.2, tigeD: -.2, G: "paumes", D: "paumes", etend: .008 }], [.85, { e: "surprise", tangage: -.03, roulis: .04 * c, G: "paumes", D: "paumes" }], [1.05, { sourire: .8, basG: .2, basD: .2, tigeG: .06, tigeD: .06 }], [1.9]],
    coucou: (c, f) => [[0, { G: "coucou", va: 1, roulis: -.05 * f, lacet: -.04, sourire: .7, tigeG: .14, tigeD: -.1 }], [1.9, { sourire: .6, roulis: -.02 }], [2.7]],
    calin: (c, f) => [[0, { roulis: .085 * c * f, tangage: .07, lacet: -.04 * c, ouvG: .35, ouvD: .35, sourire: .8 }], [.3, { roulis: .095 * c * f, tangage: .08, lacet: -.05 * c, e: "contente", tigeG: .12, tigeD: .12 }], [1.9, { roulis: .04 * c, sourire: .5 }], [2.5]],
    malin: (c, f) => [[0, { lacet: .13 * c * f, rx: -.75 * c, ry: -.1, ouvG: .66, ouvD: .66, basG: .22, basD: .22, coin: 1, tangage: .03 }], [1, { lacet: .08 * c, ouvG: .74, ouvD: .74, basG: .24, basD: .24, coin: .9 }], [1.35, { e: "clin", c: 1, coin: 1 }], [1.7, { sourire: .4 }], [2.2]],
    songeur: (c, f) => [[0, { lacet: .15 * c, tangage: -.10 * f, rx: .7 * c, ry: -.9, coin: .5, roulis: .03 * c, tigeG: .05, tigeD: .05, D: "menton" }], [1.1, { lacet: .1 * c, tangage: -.09 * f, rx: -.5 * c, ry: -.85, coin: .4, D: "menton" }], [1.75, { e: "surprise", rond: .0, iris: 1, pupille: .72, conv: 1, grand: .6, tigeG: -.2, tigeD: -.2, sourire: .5 }], [2.3, { sourire: .7 }], [2.8]],
  };
  // au repos : de quoi vivre sans attirer l'attention
  const PETITS = {
    tige: (c, f) => [[0, c > 0 ? { tigeD: .22 * f } : { tigeG: .22 * f }], [.13, c > 0 ? { tigeD: -.05 } : { tigeG: -.05 }], [.3]],
    sourit: (c, f) => [[0, { sourire: .55 * f, basG: .15, basD: .15, roulis: .025 * c }], [1.6 * f]],
    penche: (c, f) => [[0, { roulis: .055 * c * f, lacet: -.04 * c }], [2.2 * f]],
    bras: (c, f) => [[0, c > 0 ? { D: "long" } : { G: "long" }], [4.2 * f, {}], [5]],
    lent: () => [[0, { ouvG: 0, ouvD: 0, sourire: .25 }], [.34, { sourire: .3 }], [1.1]],
  };
  const JEU = { neutre: {}, contente: { tangage: .04, roulis: .03, tigeG: .09, tigeD: .09 }, clin: { lacet: -.05, roulis: -.05, tigeG: -.03, tigeD: .12, basG: .16 }, surprise: { tangage: -.045, tigeG: -.15, tigeD: -.15 } };
  const TETE = ["lacet", "tangage", "roulis", "tigeG", "tigeD", "torse"], VISAGE = ["ouvG", "ouvD", "basG", "basD", "sourire", "coin", "rond", "grand", "iris", "pupille", "conv", "coins", "moue"];

  // ---- L'oreille : du son qu'il prononce à la forme de sa bouche, image par image ------------
  // d : l'énergie de 100 à 8000 Hz, de 0 à 255, telle que la donne getOutputByteFrequencyData() d'ElevenLabs pendant un appel.
  // La voix ouvre la bouche, les aigus l'étirent (i, é), leur absence la resserre (o, ou), un souffle la referme presque (s, ch).
  function oreille() {
    const AMPLI = Float32Array.from({ length: 256 }, (_, v) => v ? 10 ** ((v / 255 * 70 - 100) / 20) : 0); let avant = null, fort = -46;
    return (d, dt) => {
      const n = d.length; if (avant?.length !== n) avant = new Float32Array(n);
      const bande = (bas, haut) => { const a = Math.round((bas - 100) / 7900 * n), b = Math.round((haut - 100) / 7900 * n); let s = 0; for (let i = a; i < b; i++) { const v = AMPLI[d[i]], x = Math.max(0, 5 * (v - .8 * avant[i])); s += x * x; avant[i] = v; } return 10 * Math.log10(s / (b - a) + 1e-12); }; // le lissage de l'analyseur, retiré : la bouche ne traîne pas derrière la voix
      const grave = bande(100, 450), voix = bande(450, 1100), milieu = bande(1100, 1700), devant = bande(1700, 2800), aigu = Math.max(bande(2800, 4500), bande(4500, 8000));
      fort = Math.max(voix, fort - (Math.max(voix, grave) > fort - 26 ? 5 * dt : 0), -70); // le niveau de cette voix : forte ou douce, la bouche s'ouvre autant
      const present = borne((Math.max(grave - 4, voix, devant, aigu) - fort + 40) / 12, 0, 1);
      const siffle = borne((aigu - Math.max(voix, devant - 3) - 2) / 8, 0, 1), chuinte = borne((devant - voix - 6) / 8, 0, 1) * borne((fort - 8 - grave) / 8, 0, 1);
      const o = borne((voix - fort + 25) / 22, 0, 1) ** 1.12, e = .46 * borne((devant - fort + 36) / 18, 0, 1), creux = Math.max(milieu, devant), clos = .24 * borne((voix - grave + 27) / 8, 0, 1) * borne((grave - fort + 18) / 10, 0, 1); // clos : ou, u, i, presque tout dans le grave ; m et n restent fermés
      const large = borne((devant - voix + 16) / 16, 0, 1) * borne((devant - milieu + 4) / 10, 0, 1), serre = borne((voix - creux - 15) / 10, 0, 1) * borne((voix - fort + 30) / 8, 0, 1);
      return { ouvre: present * mel(mel(Math.max(o, e, clos), .22, chuinte), .12, siffle), etire: mel(mel(.95 * large - serre, -.6, chuinte), .35, siffle), present, son: present * borne((Math.max(voix, grave - 4) - fort + 24) / 24, 0, 1) };
    };
  }

  // ---- Les lèvres : une bouche de la planche par son, et chaque son tire un peu ses voisins ------
  // les parts qui manquent reviennent à la bouche au repos ; force, étendue avant et après le son, en secondes
  const SON = {}; for (const [sons, parts, force, avant, apres] of [["a", "moyenne.5 grande.4", 1, .075, .075], ["E", "moyenne.74", 1, .07, .07], ["in un", "moyenne.7 grande.12", 1, .07, .07], ["e", "large.42 moyenne.22", 1, .07, .07], ["i", "large.44", 1, .07, .07], ["O", "ronde.46 moyenne.34", 1, .085, .075], ["o on", "ronde.6 ou.3", 1.1, .1, .08],
    ["an", "ronde.3 grande.3 moyenne.26", 1.1, .08, .08], ["9", "ronde.36 moyenne.34", 1, .08, .07], ["2", "ou.5 ronde.32", 1, .09, .07], ["u y", "ou.96", 1.2, .11, .08], ["@", "ou.26 moyenne.26", .5, .06, .06], ["w H", "ou.96", 1.3, .06, .04], ["S Z", "ou.6 large.12", 1, .06, .05],
    ["m b p", "pressee1"], ["f v", "rentree1"], ["s z", "large.2", 1.1, .04, .04], ["t d n", "large.2", .95, .035, .035], ["l", "langue.5", .8, .035, .035], ["j", "large.36", .6, .04, .04], ["k g R", "moyenne.28", .75, .035, .035], [".", "", 1.2, .07, .06]])
    for (const n of sons.split(" ")) { const w = new Float32Array(9); for (const m of parts.split(" ").filter(Boolean)) { const [, a, b] = m.match(/^([a-z]+)([\d.]+)$/); w[FORMES.indexOf(a)] = +b; } SON[n] = { w, force, avant, apres, jointe: !force, voyelle: /^([aEeiOo92uy@]|[aiou]n)$/.test(n) }; }
  // sons : [son, début, fin, volume] ; remplit les neuf parts et rend l'ouverture, plus grande sur les syllabes fortes
  function prononcer(sons, t, w) {
    let s = .012, o = 0, v = .0001, joint = 0, dent = 0; w.fill(0);
    const fin = sons.length - 1, u = t - .028;
    for (let k = 0; k <= fin; k++) { const [n, a, b, volume] = sons[k], bord = n === "." && (!k || k === fin); // avant le premier son et après le dernier, le silence dure
      if (a > t + .6 && k !== fin) break; if (b < t - .6 && !bord) continue; const { w: x, force, avant, apres, voyelle, jointe } = SON[n];
      if (jointe) { // p b m f v : les lèvres se joignent quand le son commence et s'ouvrent quand il finit, 45 ms au moins, sans manger la voyelle d'à côté
        const m = Math.max(0, .045 - b + a) / 2, r = c => c ? Math.min(.04, .5 * (c[2] - c[1])) : .04, c = doux(a - m - r(sons[k - 1]), a - m, u) * (1 - doux(b + m, b + m + r(sons[k + 1]), u)); if (c > joint) { joint = c; dent = x[1]; } continue; }
      const d = force * (n === "." && !bord ? Math.min(1, (b - a) / .2) : 1) * Math.exp(-(t < a && !(bord && !k) ? (a - t) / avant : t > b && !(bord && k) ? (t - b) / apres : 0)); s += d; for (let i = 0; i < 9; i++) w[i] += d * x[i]; if (voyelle) { o += d * volume; v += d; }
    }
    for (let i = 0; i < 9; i++) w[i] *= (1 - joint) / s; w[0] += joint * (1 - dent); w[1] += joint * dent;
    return mel(1, o / v, Math.min(1, 40 * v));
  }
  // pendant un appel, les sons ne sont pas datés : l'oreille choisit parmi les mêmes bouches
  function deviner({ ouvre: o, etire: e, present }, w) {
    const r = borne(-1.4 * e, 0, 1), l = 1 - r, g = borne((o - .5) / .5, 0, 1), i = Math.max(e, 0); w.fill(0); w[0] = present * (1 - borne(o / .07, 0, 1));
    w[2] = l * i * borne(o / .35, 0, 1) * (1 - g) * .6; w[3] = l * borne(o / .5, 0, 1) * (1 - g) * .85 * (1 - .7 * i); w[4] = l * g * .75; w[5] = r * borne((o - .3) / .45, 0, 1) * .9; w[6] = r * borne(o / .3, 0, 1) * (1 - borne((o - .3) / .4, 0, 1));
  }

  // l'esprit : à chaque pas de temps, il rend l'état du visage. Aucune dépendance à la page.
  function esprit({ hasard: h = Math.random, eveil = true } = {}) {
    const R = {}; for (const [k, [rep, am]] of Object.entries(REPONSES)) R[k] = new Ressort(NEUTRE[k], rep, am);
    // les bras et les lèvres
    const membres = Object.fromEntries(["G", "D"].map(c => [c, { q: BRAS.map((r, i) => new Ressort(POSES.ventre.q[i], r, 1)), plus: [.3, .26, .3, .34].map(r => new Ressort(0, r, .72)), pose: "ventre", des: 0 }])), bouche = Array.from({ length: 9 }, () => new Ressort(0, .06, 1)), parts = new Float32Array(9), salue = new Ressort(0, .34, 1), battue = new Ressort(0, .26, 1);
    let appui = 0, bouger = 4 + h() * 4, phase = 0, oui = { t: -9, f: 0 }, etape = null, heure = null;
    let t = 0, nom = "neutre", geste = null, derniers = [], vu = -9, but = { x: 0, y: 0 }, prochain = 2.6, cligne = 2.1, petit = 5 + h() * 5, clin = null, suite = 0;
    // la parole : ce que dit l'oreille, depuis quand il se tait, la pose de la phrase, l'accent en cours
    const ouie = oreille(), V = new Ressort(0, .45, 1), hoche = new Ressort(0, .3, 1); let voix = null, tu = 9, niveau = 0, accent = { t: -9, f: 0 }, pose = { lacet: 0, tangage: 0, roulis: 0 }, repose = 0, vide = -9, ailleurs = { fin: 0, x: 0, y: 0 };
    if (eveil) { R.ouvG.pose(0); R.ouvD.pose(0); R.tangage.pose(.09); }
    const ferme = a => a < 0 ? 0 : a < .075 ? doux(0, .075, a) : a < .105 ? 1 : a < .26 ? 1 - doux(.105, .26, a) : 0; // un clignement : 75 ms pour fermer, 155 pour rouvrir
    const clignoter = () => { if (!clin) { clin = { a: 0 }; vide = t; if (V.v > .5) cligne = Math.max(cligne, t + 1.6); } };
    const varier = (e, r) => e.map(([a, x]) => [a * r, x && Object.fromEntries(Object.entries(x).map(([k, v]) => [k, TETE.includes(k) ? v * (.86 + h() * .28) : v]))]);
    const jouer = (g, c = h() < .5 ? -1 : 1, f = .82 + h() * .33) => { geste = { a: 0, e: varier(g(c, f), .9 + h() * .22) }; etape = null; };
    return {
      get expression() { return nom; }, set expression(n) { nom = n; geste = null; },
      // une réaction : celle demandée, sinon une autre que les quatre dernières
      reagir(n) { if (!GESTES[n]) { const c = Object.keys(GESTES).filter(k => !derniers.includes(k)); n = c[h() * c.length | 0]; } derniers = [n, ...derniers].slice(0, 4); jouer(GESTES[n]); petit = t + 6 + h() * 6; return n; },
      // une scène : ses gestes, datés sur la phrase qu'il dit ; elle commence « avant » secondes avant le premier son
      jouer({ jeu, sons = null, avant = .15, instant = null, fin = null }) { geste = { a: -avant, e: varier(jeu, 1), sons, instant, fin, scene: true }; etape = null; heure = null; petit = t + 6 + h() * 6; const c = jeu.findLast(([, x]) => x?.cligne); cligne = Math.max(cligne, t + avant + (c ? c[0] + 1.6 : .9)); },
      cesser() { geste = null; },
      // on le touche : la tige recule, l'oeil se ferme, sinon il réagit
      toucher(ou, c) {
        if (geste?.scene) { if (ou === "tige") R[c < 0 ? "tigeG" : "tigeD"].d += 7 * (h() < .5 ? -1 : 1); else if (ou === "oeil") clignoter(); else oui = { t, f: .6 }; return ou; } // pendant une scène, il répond sans la couper
        if (ou === "tige") { const k = c < 0 ? "tigeG" : "tigeD"; R[k].d += 7 * (h() < .5 ? -1 : 1); R[c < 0 ? "tigeD" : "tigeG"].d += 1.6; jouer((s, f) => [[0, { lacet: .1 * c * f, tangage: -.05, rx: .55 * c, ry: -.8, grand: .3, sourire: .25 }], [.7, h() < .5 ? { e: "contente", tangage: .05 } : { sourire: .8, roulis: .06 * c, basG: .2, basD: .2 }], [1.6]]); return ou; }
        if (ou === "oeil") { jouer((s, f) => [[0, { [c < 0 ? "ouvG" : "ouvD"]: 0, [c < 0 ? "ouvD" : "ouvG"]: .7, lacet: -.12 * c * f, roulis: -.06 * c, tangage: .03, coin: .5, tigeG: .12, tigeD: .12 }], [.75, { grand: .3, lacet: -.06 * c, roulis: -.05 * c }], [1.25, h() < .5 ? { sourire: .8 } : { e: "contente" }], [2]]); return ou; }
        return this.reagir();
      },
      regarder(x, y) { vu = t; but = { x: 1.15 * Math.tanh(x), y: 1.1 * Math.tanh(y) }; },
      oublier() { vu = Math.min(vu, t - 2.2); },
      // le son qu'il prononce, à chaque image ; null quand il n'y a pas de son
      ecouter(d, dt, a = null) { voix = d ? ouie(d, dt) : null; heure = a; }, get parle() { return tu < .5; }, get brut() { return voix?.ouvre ?? 0; },
      avance(dt) {
        t += dt; const eveille = t > .42 || !eveil; let G = {};
        // il parle : une pose par phrase, un hochement sur les syllabes fortes, un clignement quand la phrase s'arrête
        const son = voix?.son ?? 0, pause = tu; tu = (voix?.present ?? 0) > .25 ? 0 : tu + dt;
        if (!tu && (pause > .16 || t > repose)) { const c = h() < .75 ? (pose.lacet < 0 ? 1 : -1) : (h() < .5 ? -1 : 1), d = h() < .6 ? c : -c; pose = { lacet: c * (.03 + .075 * h()), roulis: d * (.012 + .036 * h()), tangage: -.025 + .05 * h() }; repose = t + 1.3 + 1.5 * h(); if (pause > .16 && pause < 3 && !geste?.scene && h() < .34) ailleurs = { fin: t + .35 + .4 * h(), x: .55 * c, y: -.15 - .4 * h() }; }
        if (tu > .2 && pause <= .2 && t - vide > 1.2 && !geste && h() < .75) clignoter();
        niveau += (son - niveau) * Math.min(1, dt / .3); if (!tu && son - niveau > .2 && t - accent.t > .45) accent = { t, f: .55 + .7 * h() };
        V.but = tu < .5 ? 1 : 0; V.avance(dt); hoche.but = t - oui.t < .17 ? .085 * oui.f : t - accent.t < .13 ? .05 * accent.f : 0; hoche.avance(dt); battue.but = t - accent.t < .12 ? accent.f : 0; battue.avance(dt); const dit = V.v;
        if (geste) { const n = geste.a + dt; geste.a = !geste.scene || heure === null ? n : Math.abs(heure - n) > .08 ? heure : n + .15 * (heure - n); // l'horloge de la voix avance par paliers : on la suit sans à-coup
          const { a, e, instant, fin } = geste; if (a >= e[e.length - 1][0]) { geste = null; fin?.(); } else { instant?.(a); for (const [d, x] of e) if (a >= d && x) G = x; if (G !== etape) { etape = G; if (G.cligne) clignoter(); if (G.oui) oui = { t, f: G.oui }; if (G.va && salue.v < .05) phase = t; } } }
        else if (t > petit && nom === "neutre" && V.v < .01) { const c = Object.values(PETITS); jouer(c[h() * c.length | 0]); petit = t + 5 + h() * 9; }
        const e = G.e ?? (geste ? "neutre" : nom), J = G.e || !geste ? JEU[e] : {}, X = { ...NEUTRE, basG: 0, basD: 0, ...EXPRESSIONS[e] };
        if (e === "clin" && G.c < 0) { X.ouvG = 0; X.ouvD = 1; X.coin = 0; X.sourire = .55; } // le clin d'oeil de l'autre côté
        for (const k of VISAGE) if (k in G) X[k] = G[k]; else if (k in J) X[k] = J[k];
        if (dit > .001) { X.sourire = mel(X.sourire, .2 + .4 * X.sourire, dit); X.coin *= 1 - .5 * dit; X.rond *= 1 - dit; X.conv = mel(X.conv, .7, dit); X.basG = Math.max(X.basG, .07 * dit); X.basD = Math.max(X.basD, .07 * dit); if (accent.f > .95 && t - accent.t < .3) X.grand = Math.max(X.grand, .22 * dit); }
        X.sourire *= 1 - X.moue;
        // la bouche : les sons datés de la phrase, 55 ms en avance sur la voix ; sinon l'oreille ; sinon la joie, sinon rien
        const dates = geste?.sons, ferme1 = !voix && !dates, parle = dates && geste.a > -.12 && geste.a < dates[dates.length - 1][1] + .1; X.ouvre = 1; if (dates) X.ouvre = prononcer(dates, geste.a + .055, parts); else if (voix) deviner(voix, parts); else parts.fill(0);
        if (G.moue) { parts[3] *= 1 - .3 * G.moue; parts[4] *= 1 - .5 * G.moue; parts[0] += .8 * G.moue * (1 - Math.min(1, parts.reduce((a, b) => a + b, 0))); } // sérieux : la bouche s'ouvre moins et ne sourit plus
        if (G.joie) { const l = 1 - Math.min(1, parts.reduce((a, b) => a + b, 0)); const z = dates ? dates[dates.length - 1][1] : 0; parts[8] += G.joie * l * (dates ? Math.max(1 - doux(-.32, -.06, geste.a), doux(z + .02, z + .3, geste.a)) : 1); } // le rire s'efface avant le premier mot et revient après le dernier
        // l'attention : le pointeur d'abord ; sinon le regard se promène et revient souvent vers nous
        if (t - vu > 3 && t > prochain) { const loin = Math.hypot(but.x, but.y) > .15, a = loin && h() < .7 ? { x: 0, y: 0 } : { x: (h() < .5 ? -1 : 1) * (.35 + h() * .6), y: (h() - .55) * .8 }; if (Math.hypot(a.x - but.x, a.y - but.y) > .6 && h() < .4) clignoter(); but = a; prochain = t + (loin ? 2.2 + h() * 3 : .9 + h() * 1.6); }
        const m = e === "surprise" ? .55 : geste ? .6 : 1, la = t < ailleurs.fin ? dit : 0, gx = "rx" in G ? G.rx : mel(but.x * m, ailleurs.x * la, .85 * dit), gy = "ry" in G ? G.ry : mel(but.y * m, ailleurs.y * la, .85 * dit), po = dit * (geste ? .4 : 1), tx = "rx" in G ? 0 : gx, ty = "ry" in G ? 0 : gy;
        R.lacet.but = borne(.26 * tx + (G.lacet ?? J.lacet ?? 0) + po * pose.lacet, -.31, .31); R.tangage.but = borne(.15 * ty + (G.tangage ?? J.tangage ?? 0) + po * pose.tangage, -.19, .19); R.roulis.but = borne(.035 * tx + (G.roulis ?? J.roulis ?? 0) + po * pose.roulis, -.11, .11);
        R.bougeX.but = 26 * R.lacet.but + 40 * R.roulis.but; R.bougeY.but = 60 * R.tangage.but;
        // les yeux partent les premiers, puis se recentrent à mesure que la tête suit
        const rx = gx - .5 * tx * borne(R.lacet.v / (.26 * tx || 1), 0, 1), ry = gy - .45 * ty * borne(R.tangage.v / (.15 * ty || 1), 0, 1);
        // quand il parle, la tête bouge et les yeux restent sur nous
        const rx2 = "rx" in G ? rx : rx - 2.9 * dit * (R.lacet.v - .26 * tx), ry2 = "ry" in G ? ry : ry - 3.7 * dit * (R.tangage.v + hoche.v - .15 * ty);
        R.regardX.but = borne(rx2, -1.1, 1.1); R.regardY.but = borne(ry2, -1.1, 1.1);
        for (const k of VISAGE) R[k].but = X[k]; R.ouvre.but = X.ouvre; bouche.forEach((r, i) => { r.but = parts[i]; r.w = TAU / ((G.joie || G.moue) && !dit && !parle ? .3 : dates ? .06 : ferme1 ? .22 : .1); r.avance(dt); });
        // les bras : la pose demandée, l'accent sur les mains ouvertes, la main qui traîne derrière l'avant-bras
        salue.but = G.va ? 1 : 0; salue.avance(dt); const s = Math.sin(t * 1.35), flot = (t - phase) * 11.6; let porte = 0;
        for (const c of ["G", "D"]) { const m = membres[c], { q, plus } = m, [voulu, ...ajout] = [].concat(G[c] ?? "ventre"); if (voulu !== m.voulu) { m.voulu = voulu; m.des = t + (c === "D" && membres.G.des > t - dt ? .045 : .001); } if (t >= m.des) m.pose = voulu; const P = POSES[m.pose].q, v = c === "G" ? salue.v : 0; q.forEach((r, i) => { r.but = P[i]; r.avance(dt); }); const va = q[0].d + q[1].d, o = borne(q[4].v, 0, 1);
          plus[0].but = (ajout[0] ?? 0) + .5 * s + 1.5 * o * battue.v; plus[1].but = (ajout[1] ?? 0) - .7 * s + (1 + 8 * o) * battue.v; plus[2].but = (ajout[2] ?? 0) - 15 * Math.tanh(va / 330) + 4 * o * battue.v; plus[3].but = (ajout[3] ?? 0) - 9 * Math.tanh((va + q[2].d) / 330); plus.forEach(r => r.avance(dt));
          porte += (c === "G" ? -1 : 1) * borne((90 - q[0].v) / 90, 0, 1.4); membres[c].va = [0, 12 * v * Math.sin(flot), 9 * v * Math.sin(flot - .9), 5 * v * Math.sin(flot - 1.5)]; }
        // le poids passe d'un pied à l'autre, et à l'opposé du bras qui se lève
        if (t > bouger) { appui = (appui > 0 ? -1 : 1) * (4 + 9 * h()); bouger = t + 5 + h() * 6; } R.bassin.but = (G.bassin ?? appui * (geste ? .5 : 1)) - 9 * porte; R.torse.but = (G.torse ?? 0) - .0007 * R.bassin.v - .006 * porte + .06 * dit * pose.lacet; R.etend.but = G.etend ?? 0;
        if (!eveille) R.ouvG.but = R.ouvD.but = 0;
        // les tiges traînent derrière la tête
        const vl = R.lacet.d + .9 * R.roulis.d, vt = R.tangage.d + hoche.d; R.tigeD.but = (G.tigeD ?? J.tigeD ?? 0) - .15 * vl - .13 * vt - .12 * R.lacet.v; R.tigeG.but = (G.tigeG ?? J.tigeG ?? 0) + .15 * vl - .13 * vt + .12 * R.lacet.v;
        for (const k in R) R[k].avance(dt);
        // les clignements
        if (t > cligne && eveille) { if (X.ouvG + X.ouvD > (dit > .5 ? 1.2 : .6)) clignoter(); cligne = t + (e === "surprise" ? 4.5 : 2.6) + h() * 4; suite = h() < .18 ? 1 : 0; }
        let c = 0; if (clin) { clin.a += dt; c = ferme(clin.a); if (clin.a > .26) { clin = null; if (suite) { suite = 0; cligne = t + .09; } } }
        const p = { ...NEUTRE }; for (const k in R) p[k] = R[k].v; p.tangage += hoche.v; p.bougeY += 60 * hoche.v;
        for (const k of ["ouvG", "ouvD"]) p[k] = borne(p[k], 0, 1) * (1 - c); for (const k of ["basG", "basD", "sourire", "coin", "rond", "grand", "moue"]) p[k] = borne(p[k], 0, 1);
        p.levres = Float32Array.from(bouche, r => borne(r.v, 0, 1)); p.ouvre = borne(p.ouvre, .4, 1.2); for (const c of ["G", "D"]) { p["bras" + c] = membres[c].q.map(r => r.v); p["plus" + c] = membres[c].plus.map((r, i) => r.v + membres[c].va[i]); }
        p.pli = 58 * (1 - Math.max(p.sourire, p.coin));
        // le souffle
        p.souffle = .0055 * s; p.bougeY -= 3.5 * s; p.tangage -= .006 * s; p.tigeG = .38 * Math.tanh(p.tigeG / .38) + .014 * Math.sin(t * 1.35 - .9); p.tigeD = .38 * Math.tanh(p.tigeD / .38) + .014 * Math.sin(t * 1.35 - 1.1);
        this.calme = !clin && !geste && dit < .001 && ["G", "D"].every(c => membres[c].q.every(r => Math.abs(r.d) < 1)) && Object.values(R).every(r => Math.abs(r.d) < .02 && Math.abs(r.v - r.but) < .004 * (Math.abs(r.but) > 2 ? 100 : 1));
        return p;
      },
    };
  }

  return { charger, preparer, fermer, dessiner, NEUTRE, EXPRESSIONS, L, H, set secours(i) { secours = i; }, esprit, POSES };
})();
