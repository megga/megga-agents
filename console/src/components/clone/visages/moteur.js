// Les visages animés des mascottes MEGGA : la tête du logiciel posée sur un volume, les yeux et les plis calculés à chaque image.
// Aucune dépendance. Un seul contexte WebGL2 pour toute la page ; un programme et cinq textures par mascotte, préparés à la demande.
// Qui vit, et quand on dessine : regie.ts. Ce que le logiciel en utilise : moteur.d.ts.
export const Visage = (() => {
  const TAU = Math.PI * 2;
  const mel = (a, b, t) => a + (b - a) * t, borne = (x, a, b) => x < a ? a : x > b ? b : x, doux = (a, b, x) => { const t = borne((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  // ---- Le dessin : un programme écrit pour chaque mascotte, à partir de ses mesures (D) -------
  const f = n => { const t = String(+(+n).toFixed(4)); return /[.e]/.test(t) ? t : t + "."; };
  const tab = a => `float[${a.length}](${a.map(f).join(",")})`, v2 = (...a) => `vec2(${a.flat().map(f).join(",")})`, v3 = a => `vec3(${a.map(f).join(",")})`, m2 = a => `mat2(${a.map(f).join(",")})`;
  const SOMMET = `#version 300 es
    in vec2 a; uniform vec4 uVue; out vec2 v;
    void main() { v = uVue.xy + vec2(a.x, 1. - a.y) * uVue.zw; gl_Position = vec4(a * 2. - 1., 0., 1.); }`;
  const BOUCHE = { haut: 78, bas: 110, mince: 72, descend: 24 };

  function fragment(D) {
    const T = D.tete, X = D.tiges, R = D.rond, B = D.bouche ?? BOUCHE, O = D.rire, e = R.e ?? 1, cadre = b => `${v2(b[0], b[1])}) / ${v2(b[2] - b[0], b[3] - b[1])}`, si = (c, t, s = "") => c ? t : s;
    // les yeux d'une autre taille ou d'un autre angle que ceux de Nilo : mesurés dans leur propre repère, où ils ont la taille des siens
    const biais = !!D.oeilG.mat, S = D.souples ?? [], C = D.sourcils, N = D.reglageG.length;

    // Un oeil : le contour relevé sur l'image s'ouvre plus grand (surprise), puis les paupières le resserrent vers leur pli.
    // n : la place dans le pelage au repos ; k : la place dans le pelage aux yeux clos.
    const oeil = (q, i, sens) => { const o = D["oeil" + q], z = o.zone ?? [210, 250, 205, 20], r = biais ? `R${q} * ` : ""; return `
    ${biais ? `vec2 r${q} = q - C${q}, e${q} = M${q} * r${q};` : `vec2 e${q} = q - C${q};`} float s${q} = 1e3, H${q} = 0.;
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
      n += ${r}${biais ? `(z - e${q})` : `z - e${q}`}; k += ${r}${biais ? `(vec2(w.x, Z) - e${q})` : `vec2(w.x, Z) - e${q}`}; H${q} = y - H${q};
      float fermeture = (hf * (pl - ho) + bf * (bo - pl)) / (bo - ho);
      ${si(o.clos !== false, `m = max(m, smoothstep(.16, .62, fermeture) * (1. - smoothstep(.80, 1., length((e${q} + vec2(0., ${f(z[3])})) / vec2(${z[4] ? `mix(${f(z[0])}, ${f(z[4])}, smoothstep(-80., 70., e${q}.y))` : f(z[0])}, e${q}.y < ${f(-z[3])} ? ${f(z[1])} : ${f(z[2])}))))${si(o.coin && O, ` * (1. - (1. - uR) * (1. - smoothstep(.55, 1., length(k - ${v2((o.coin ?? [0, 0]).slice(0, 2))}) / ${f((o.coin ?? [0, 0, 1])[2])})))`)});`)} }`; };

    const globe = biais ? `vec3 globe(vec2 e, vec2 z, float s, float sousH, vec2 o, const in vec3 w[10], sampler2D ti, const in float E[${N}], vec4 blanc) {
      o += vec2(E[0], E[1]); vec2 p = clamp(z / 140., -1.05, 1.05), v0 = o - vec2(E[16], E[17]); float x = p.x, y = p.y, px = uI.z;
      vec3 c = (w[0] + x * w[1] + y * w[2] + x * x * w[3] + x * y * w[4] + y * y * w[5] + x * x * x * w[6] + x * x * y * w[7] + x * y * y * w[8] + y * y * y * w[9]);
      float l = length(v0), cs = sqrt(1. - min(l * l / E[2], .75)); vec2 a = l > .01 ? v0 / l : vec2(1., 0.), d = e - o; float al = dot(d, a); d += a * al * (1. / cs - 1.);` : `vec3 globe(vec2 e, float s, float sousH, vec2 o, const in vec3 w[10], sampler2D ti, const in float E[16]) {
      o += vec2(E[0], E[1]); vec2 p = clamp(e / 140., -1.05, 1.05); float x = p.x, y = p.y, px = uI.z;
      vec3 c = (w[0] + x * w[1] + y * w[2] + x * x * w[3] + x * y * w[4] + y * y * w[5] + x * x * x * w[6] + x * x * y * w[7] + x * y * y * w[8] + y * y * y * w[9]);
      float l = length(o), cs = sqrt(1. - min(l * l / E[2], .75)); vec2 a = l > .01 ? o / l : vec2(1., 0.), d = e - o; float al = dot(d, a); d += a * al * (1. / cs - 1.);`;
    // un second reflet, plus large et plus doux, à cheval sur l'iris et le blanc
    const second = si(N > 18, `
      { vec2 g = abs(tourne(e - o * .72 - vec2(E[18], E[19]), E[22]) / vec2(E[20], E[21])); float t = pow(g.x * g.x * g.x + g.y * g.y * g.y, .3333); c = mix(c, vec3(1.), E[23] * (1. - smoothstep(1. - E[24], 1. + E[24], t))); }`);

    return `#version 300 es
    precision highp float; precision highp int;
    in vec2 v; out vec4 sortie;
    uniform sampler2D tB, tF, tR, tG, tD;
    uniform vec4 uT;    // tête : lacet et tangage (sinus), roulis
    uniform vec4 uD;    // déplacement de la tête ; tige gauche, tige droite
    uniform float uP[4]; // paupières, de 0 ouverte à 1 fermée : haut gauche, bas gauche, haut droite, bas droite
    uniform vec4 uV;    // sourire, bouche ronde, yeux grands, pli descendu
    uniform vec4 uG;    // place des iris
    uniform vec4 uI;    // iris, pupille, taille d'un point, finesse des textures
    uniform float uB[8]; // la bouche du moment
    ${si(S.length, `uniform vec2 uS[${S.length || 1}]; // les parties souples : angle à gauche, angle à droite
    `)}${si(C, `uniform vec2 uC;    // les sourcils : hauteur gauche, droite
    `)}${si(O, `uniform float uR;   // le rire ouvert
    `)}const vec2 CG = ${v2(D.centres.G)}, CD = ${v2(D.centres.D)}, PV = ${v2(D.pivot)}, ${X ? `TB = ${v2(X.base)}, TC = ${v2(X.cote)}, TS = ${v2(X.sens)}, ` : ""}MU = ${v2(D.museau[0], D.museau[1])};
    const float NG[15] = ${tab(D.contours.hG)}, SG[15] = ${tab(D.contours.sG)}, ND[15] = ${tab(D.contours.hD)}, SD[15] = ${tab(D.contours.sD)};
    const float EG[${N}] = ${tab(D.reglageG)}, ED[${N}] = ${tab(D.reglageD)};
    const float PLG[5] = ${tab(D.oeilG.pli)}, PLD[5] = ${tab(D.oeilD.pli)}, B0[8] = ${tab(D.boucheh)}, B2[8] = ${tab(D.bouche2)}, LA[9] = ${tab(D.lampe)};
    const vec3 AHG = ${v3(D.oeilG.haut)}, ABG = ${v3(D.oeilG.bas)}, AHD = ${v3(D.oeilD.haut)}, ABD = ${v3(D.oeilD.bas)};
    const vec3 WG[10] = vec3[10](${D.blancs.G.map(v3).join(",")}), WD[10] = vec3[10](${D.blancs.D.map(v3).join(",")});
${biais ? `    const mat2 MG = ${m2(D.oeilG.mat)}, RG = ${m2(D.oeilG.inv)}, MD = ${m2(D.oeilD.mat)}, RD = ${m2(D.oeilD.inv)};
` : ""}
    vec2 tourne(vec2 d, float a) { float c = cos(a), s = sin(a); return vec2(c * d.x - s * d.y, s * d.x + c * d.y); }
    float chute(float d) { return d > 1. ? 0. : d < .7 ? 1. - 1.176 * d : 1.96 * (1. - d) * (1. - d); }
    // ---- le volume : une boule posée sur son menton
    float demi(float y) { float t = y < ${f(T.yc)} ? (${f(T.yc)} - y) / ${f(T.haut)} : (y - ${f(T.yc)}) / ${f(T.bas)}; return ${f(T.demi)} * sqrt(max(1. - t * t, .02)); }
    float fond(float y) { float t = clamp((y - ${f(T.yc - T.haut)}) / 420., 0., 1.), b = clamp((y - ${f(T.yc)}) / ${f(T.bas)}, 0., 1.); return ${f(T.prof)} * t * (2. - t) * (1. - b * b); }
    float museau(vec2 p) { vec2 d = (p - MU) / ${v2(D.museau[2], D.museau[3])}; return ${f(D.museau[4])} * exp(-dot(d, d)); }
    // la clarté de la lampe selon la place sur le volume
    float lampe(float s, float y) { float w = (y - 820.) / 400.; return s * (LA[1] + s * (LA[2] + s * (LA[3] + s * LA[4]))) + w * (LA[5] + w * LA[6] + s * (LA[7] + s * LA[8])); }
    float rayon(vec2 d, const in float c[15]) { vec2 e = d / max(length(d), .001), z = e; float r = c[0]; for (int i = 1; i < 8; i++) { r += c[2 * i - 1] * z.x + c[2 * i] * z.y; z = vec2(z.x * e.x - z.y * e.y, z.x * e.y + z.y * e.x); } return r; }
    float carre(vec2 d) { d *= d; return sqrt(sqrt(dot(d, d))); }
    float bouche(const in float c[8], float u) { return c[2] + u * (c[3] + u * (c[4] + u * (c[5] + u * (c[6] + u * c[7])))); }

    // ---- le globe : blanc, iris, bord de l'iris, ombre du pelage, reflet
    ${globe}
      float ri = E[3] * uI.x, rr = length(d) / ri; vec2 dc = d - vec2(E[4], E[5]) * uI.x * (1. - min(rr, 1.)); float rd = length(dc) / ri;
      float rp = rd < uI.y ? rd / uI.y * .66 : .66 + (rd - uI.y) / (1. - uI.y) * .34;
      vec3 i = textureLod(ti, dc / max(length(dc), .001) * rp / 2.08 + .5, log2(max(${f(D.ti / 2.08 * .96)} * px / ri, 1.)) + uI.w).rgb;
      float bord = smoothstep(.955, .985, rr); i = mix(i, i * .28 + vec3(.018, .022, .05), bord * E[14]);
      c *= 1. - E[15] * exp(-max(rr - 1., 0.) * ri / 5.);
      c = mix(c, i, clamp(.5 - (rr - 1.) * ri / max(px, 1.6), 0., 1.));
      // l'ombre que le bord du pelage jette sur le globe
      c *= 1. - E[11] * exp(s / 3.5) * smoothstep(-.6, 1., dot(e / max(length(e), .001), vec2(E[12], E[13])));
      c *= mix(1., .62 + .38 * smoothstep(0., 60., sousH), min(1., 1.6 * max(uP[0], uP[2])));${second}
      vec2 rh = vec2(E[8], E[9]) * mix(uI.x, 1., .15), h = tourne(e - o * .72 - vec2(E[6], E[7]) * mix(uI.x, 1., .15), E[10]) / rh; float hh = length(h), hr = min(rh.x, rh.y);
      c = mix(c, ${biais ? "blanc.rgb - vec3(blanc.a)" : "vec3(.965, .952, .945) - vec3(.085)"} * smoothstep(-.2, 1., dot(h, vec2(-.5, .75))), clamp(.5 - (hh - 1.) * hr / max(px, 2.6), 0., 1.));
      return c;
    }

    void main() {
      // 1. la tête penche d'un bloc, autour de son menton
      vec2 q = PV + tourne(v - PV - uD.xy, -uT.z);
      ${X ? `// 2. les tiges plient depuis leur base
      { float cote = q.x < ${f(X.axe)} ? -1. : 1., t = cote < 0. ? uD.z : uD.w; vec2 a = vec2((q.x - ${f(X.axe)}) * cote, q.y), b = a;
        for (int i = 0; i < 3; i++) b = TB + tourne(a - TB, -t * smoothstep(-6., ${f(X.long)}, dot(b - TC, TS)));
        q = vec2(${f(X.axe)} + cote * b.x, b.y); }` : S.map((s, i) => `// 2. ${s.nom} : elle plie depuis sa base
      { vec2 a = q, b = a; for (int i = 0; i < 3; i++) b = ${v2(s.base)} + tourne(a - ${v2(s.base)}, -${s.etale ? `mix(uS[${i}].x, uS[${i}].y, smoothstep(${f(s.etale[0])}, ${f(s.etale[1])}, b.x))` : `(uS[${i}].x + uS[${i}].y)`} * smoothstep(0., ${f(s.long)}, dot(b - ${v2(s.cote)}, ${v2(s.sens)}))${si(s.centre, ` * (1. - smoothstep(.78, 1.12, length((b - ${v2(s.centre ?? [0, 0])}) / ${v2(s.rayon ?? [1, 1])})))`)});
        q = b; }`).join("\n      ")}
      // 3. la tête tourne : on cherche quel point du volume passe sous ce pixel
      vec2 t = q;
      for (int i = 0; i < 4; i++) { float s = clamp((q.x - ${f(T.axe)}) / demi(q.y), -1., 1.); q.y = t.y - uT.y * (fond(q.y) * (1. - s * s) + museau(q)); }
      float W = demi(q.y), st = (t.x - ${f(T.axe)}) / W, s = st, eclat = 1.;
      if (abs(st) < 1.) { float K = fond(q.y) * uT.x / W, g = st - K; s = 2. * g / (1. + sqrt(max(1. - 4. * K * g, 0.))); q.x = ${f(T.axe)} + W * s; eclat = exp(clamp(lampe(st, t.y) - lampe(s, q.y), -.5, .5)); }
      q.x -= uT.x * museau(q);
      // 4. le visage
      vec2 n = q, k = q; float m = 0.;
      ${oeil("G", 0, "")}
      ${oeil("D", 2, "-")}
      ${si(C, `// les sourcils montent et descendent, sans toucher au bord des yeux
      { float a = uC.x * (1. - smoothstep(.55, 1., length((q - ${v2(C?.G.c ?? [0, 0])}) / ${v2(C?.G.r ?? [1, 1])}))) * smoothstep(0., 46., sG) + uC.y * (1. - smoothstep(.55, 1., length((q - ${v2(C?.D.c ?? [0, 0])}) / ${v2(C?.D.r ?? [1, 1])}))) * smoothstep(0., 46., sD); n.y += a; k.y += a; }
      `)}float loin = min(length(eG), length(eD)) - 141.;
      { float u = (q.x - uB[0]) / uB[1], c = clamp(u, -1.04, 1.04), y = bouche(uB, c), d = (q.y - y) / (q.y < y ? ${f(B.haut)} : ${f(B.bas)}), F = exp(-d * d) * smoothstep(2., 64., loin), a = abs(u) - 1.;
        n += F * (1. - smoothstep(0., 1.1, a)) * vec2(B0[0] + u * B0[1] - q.x, bouche(B0, c) - y); k += F * (1. - smoothstep(0., 1.1, a)) * vec2(B2[0] + u * B2[1] - q.x, bouche(B2, c) - y);
        ${si(O, `// le rire : la lèvre du bas descend depuis la ligne de la bouche
        { float o = clamp(u, -1., 1.), h = ${f(O?.haut ?? 0)} * (1. - o * o) * (1. + o * (${f(O?.penche ?? 0)}) + o * o * ${f(O?.plein ?? 0)}), hg = h * max(uR, .04), b = q.y - y; if (b > 0.) { if (b < hg) { k.y += b * (1. / max(uR, .04) - 1.); n.y -= b; } else { float t = chute((b - hg) / ${f(O?.bas ?? 1)}); k.y += (h - hg) * t; n.y -= hg * t * smoothstep(.0, .5, uV.x + uR); } } }
        `)}m = max(m, uV.x * (1. - smoothstep(.62, 1., length((q - ${v2(D.sourire[0], D.sourire[1])}) / ${v2(D.sourire[2], D.sourire[3])}))) * smoothstep(6., 46., loin)); }
      vec4 b = texture(tB, (n - ${cadre(D.BO)}, uI.w); { vec2 z = (n - ${cadre(D.BO)}; if (min(z.x, z.y) < 0. || max(z.x, z.y) > 1.) b = vec4(0.); }
      vec3 c = b.rgb;
      if (m > .002) c = mix(c, texture(tF, (k - ${cadre(D.R2)}, uI.w).rgb * b.a, m);
      if (uV.y > .002) { // la bouche ronde naît d'un pli court et s'ouvre en descendant
        float g = mix(.07, 1., uV.y), cy = ${f(R.y)} - ${f(22 * e)} * (1. - smoothstep(0., .9, uV.y)); vec2 z = q - vec2(${f(R.x)}, cy);
        float h0 = ${f(R.h + 5 * e)} * (1. - smoothstep(${f(R.l + 6 * e)}, ${f(R.l + 62 * e)}, abs(z.x))), h = h0 * g, ay = abs(z.y), ty = ay < h ? ay / g : ay > ${f(160 * e)} ? ay : h0 + (ay - h) * (${f(160 * e)} - h0) / (${f(160 * e)} - h);
        vec2 r = vec2(${f(R.x)} + z.x, mix(${f(R.y)}, cy, clamp((length(z) - ${f(40 * e)}) / ${f(130 * e)}, 0., 1.)) + (z.y < 0. ? -ty : ty));
        c = mix(c, texture(tR, (r - ${cadre(D.R4)}, uI.w).rgb * b.a, smoothstep(.03, .24, uV.y) * (1. - smoothstep(.70, 1., carre((q - ${v2(R.x + 2 * e, R.y - 22 * e)}) / vec2(${f(R.zx ?? 208 * e)}, ${f(146 * e)}))))); }
      c *= eclat;
      float seuil = 4. + 2. * uI.z, fG = fwidth(sG), fD = fwidth(sD);
      float ouvG = sG > seuil ? 0. : clamp(.5 - sG / clamp(fG, .001, seuil), 0., 1.) * (1. - smoothstep(.97, 1., min(uP[0], uP[1]))), ouvD = sD > seuil ? 0. : clamp(.5 - sD / clamp(fD, .001, seuil), 0., 1.) * (1. - smoothstep(.97, 1., min(uP[2], uP[3])));
      ${biais ? `if (ouvG > 0.) c = mix(c, globe(rG, eG, sG * ${f(D.oeilG.ech)}, HG, uG.xy, WG, tG, EG, vec4(${(D.eclats?.G ?? [.965, .952, .945, .085]).map(f).join(",")})), ouvG);
      if (ouvD > 0.) c = mix(c, globe(rD, eD, sD * ${f(D.oeilD.ech)}, HD, uG.zw, WD, tD, ED, vec4(${(D.eclats?.D ?? [.965, .952, .945, .085]).map(f).join(",")})), ouvD);` : `if (ouvG > 0.) c = mix(c, globe(eG, sG, HG, uG.xy, WG, tG, EG), ouvG);
      if (ouvD > 0.) c = mix(c, globe(eD, sD, HD, uG.zw, WD, tD, ED), ouvD);`}
      sortie = vec4(min(c, vec3(b.a)), b.a);
    }`;
  }

  // ---- Les réglages d'un état, pour une mascotte : ce que ses mesures font des nombres communs ----
  const NEUTRE = { lacet: 0, tangage: 0, roulis: 0, bougeX: 0, bougeY: 0, tigeG: 0, tigeD: 0, regardX: 0, regardY: 0, conv: 1, ouvG: 1, ouvD: 1, basG: 0, basD: 0, sourire: 0, coin: 0, rond: 0, grand: 0, pli: 0, iris: 1, pupille: .645 };
  const COURSE = { G: [32, 46, 30], D: [32, 46, 30] };
  function regler(g, U, D, p, l, h, vue, finesse) {
    const O = D.rire, S = O ? Math.min(1, p.sourire / .8) : p.sourire, R = p.rond, cl = p.coin, B = D.bouche ?? BOUCHE, m = D.boucheh.map((b, i) => mel(mel(b, D.bouche2[i], S), D.bouche3[i], cl)); const r = doux(0, .26, R); m[1] = mel(m[1], B.mince, r); m[2] += B.descend * r;
    g.uniform4f(U.uVue, vue.x, vue.y, vue.l, vue.l * h / l);
    g.uniform4f(U.uT, Math.sin(p.lacet), Math.sin(p.tangage), p.roulis, 0);
    g.uniform4f(U.uD, p.bougeX, p.bougeY, p.tigeG, p.tigeD);
    g.uniform1fv(U.uP, [1 - p.ouvG, Math.max(1 - p.ouvG, p.basG), 1 - p.ouvD, Math.max(1 - p.ouvD, p.basD)]);
    g.uniform4f(U.uV, O ? doux(.74, .86, p.sourire) : S, R, p.grand, p.pli);
    const rx = p.regardX, ry = p.regardY, k = p.conv - 1, c = D.course ?? COURSE, v = D.conv, I = D.iris ?? { k: 1, r0: .645 };
    g.uniform4f(U.uG, (v ? v.G[0] : D.reglageG[0]) * k + rx * (rx > 0 ? c.G[0] : c.G[1]), (v ? v.G[1] * k : 0) + ry * c.G[2], (v ? v.D[0] : D.reglageD[0]) * k + rx * (rx > 0 ? c.D[1] : c.D[0]), (v ? v.D[1] * k : 0) + ry * c.D[2]);
    g.uniform4f(U.uI, I.k === 1 ? p.iris : 1 - (1 - p.iris) * I.k, I.r0 === .645 ? p.pupille : p.pupille * I.r0 / .645, vue.l / l, finesse);
    g.uniform1fv(U.uB, m);
    if (D.souples) g.uniform2fv(U.uS, D.souples.flatMap(s => [-s.force[0] * p.tigeG + (s.croise ?? 0) * p.tigeD, s.force[1] * p.tigeD - (s.croise ?? 0) * p.tigeG]));
    if (D.sourcils) { const h = (s, tige, ouv) => s.monte * p.grand - s.tige * tige - s.baisse * (1 - ouv) * Math.max(p.sourire, cl), s = D.sourcils; g.uniform2f(U.uC, h(s.G, p.tigeG, p.ouvG), h(s.D, p.tigeD, p.ouvD)); }
    if (O) g.uniform1f(U.uR, doux(.80, 1, p.sourire));
  }

  // ---- Le moteur : un seul contexte WebGL2, partagé --------------------------------------------
  const M = new Map(), NOMS = ["uVue", "uT", "uD", "uP", "uV", "uG", "uI", "uB", "uS", "uC", "uR"]; let moteur;
  function ouvrir() {
    const toile = document.createElement("canvas"); toile.width = toile.height = 1;
    const g = toile.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: "low-power", failIfMajorPerformanceCaveat: true }); if (!g) return null;
    // une carte graphique imitée par le processeur rendrait la page lente : l'image fixe reste. Certains navigateurs ne la signalent pas, son nom si
    const carte = g.getParameter(g.RENDERER), vraie = /^WebKit/.test(carte) && g.getExtension("WEBGL_debug_renderer_info");
    if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(vraie ? g.getParameter(vraie.UNMASKED_RENDERER_WEBGL) : carte)) { g.getExtension("WEBGL_lose_context")?.loseContext(); return null; }
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
    g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    const fin = g.getExtension("EXT_texture_filter_anisotropic"), vite = g.getExtension("KHR_parallel_shader_compile"), c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true }), V = new Map(); let courant = null;
    let sommet; const nuanceur = (t, s) => { const o = g.createShader(t); g.shaderSource(o, s); g.compileShader(o); return o; };
    toile.addEventListener("webglcontextlost", e => { e.preventDefault(); if (moteur?.toile === toile) moteur = undefined; }, { once: true });
    return {
      toile, g, programmes: V,
      // lance la fabrication du programme d'une mascotte ; vrai quand il est prêt à dessiner. attendre : tout de suite, même si la page doit patienter
      preparer(nom, attendre = true) {
        if (g.isContextLost()) return null; let v = V.get(nom); const m = M.get(nom); if (v?.U) return v; if (!m?.image) return null;
        if (!v) { const P = g.createProgram(), s = nuanceur(g.FRAGMENT_SHADER, fragment(m.D)); g.attachShader(P, sommet ??= nuanceur(g.VERTEX_SHADER, SOMMET)); g.attachShader(P, s); g.bindAttribLocation(P, 0, "a"); g.linkProgram(P); V.set(nom, v = { P, s, D: m.D }); }
        if (!attendre && vite && !g.getProgramParameter(v.P, vite.COMPLETION_STATUS_KHR)) return null;
        if (!g.getProgramParameter(v.P, g.LINK_STATUS)) { if (g.isContextLost()) return null; throw Error(nom + " : " + (g.getShaderInfoLog(v.s) || g.getProgramInfoLog(v.P))); }
        g.useProgram(v.P); courant = null;
        v.T = ["base", "fermes", "ronde", "irisG", "irisD"].map((n, i) => {
          const [X, Y, l, h] = m.D.planche[n], t = g.createTexture(); c.width = l; c.height = h; x.drawImage(m.image, X, Y, l, h, 0, 0, l, h);
          g.activeTexture(g.TEXTURE0 + i); g.bindTexture(g.TEXTURE_2D, t); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, c); g.generateMipmap(g.TEXTURE_2D);
          g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
          if (fin) g.texParameterf(g.TEXTURE_2D, fin.TEXTURE_MAX_ANISOTROPY_EXT, 4);
          g.uniform1i(g.getUniformLocation(v.P, ["tB", "tF", "tR", "tG", "tD"][i]), i); return t;
        });
        c.width = c.height = 1; const U = {}; for (const n of NOMS) U[n] = g.getUniformLocation(v.P, n); v.U = U; return v;
      },
      rendre(nom, p, l, h, vue, finesse = -.35) {
        const v = this.preparer(nom); if (!v) return null;
        const X = Math.max(l, toile.width), Y = Math.max(h, toile.height); if (X > toile.width || Y > toile.height) { toile.width = X; toile.height = Y; }
        if (courant !== v) { courant = v; g.useProgram(v.P); v.T.forEach((t, i) => { g.activeTexture(g.TEXTURE0 + i); g.bindTexture(g.TEXTURE_2D, t); }); }
        g.viewport(0, 0, l, h); regler(g, v.U, v.D, p, l, h, vue, finesse); g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
        return toile;
      },
    };
  }
  const ouvert = () => { if (moteur === undefined) moteur = ouvrir(); return moteur; };
  // la carte graphique rendue : tout se prépare de nouveau au prochain visage
  function fermer() { if (!moteur) return; const g = moteur.g; moteur = undefined; g.getExtension("WEBGL_lose_context")?.loseContext(); }

  // ---- Les mascottes : leurs mesures tout de suite, leur image et leur programme quand un visage en a besoin
  const ajouter = (nom, D, src) => { M.set(nom, { D, src }); };
  // une image qui n'est pas là en dix secondes compte pour un échec : les mascottes suivantes ne l'attendent pas
  const image = m => m.attente ??= (() => { const i = new Image(); i.src = m.src; return Promise.race([i.decode(), new Promise((_, non) => setTimeout(non, 1e4))]).then(() => { m.image = i; }, () => { m.echec = true; }); })();
  // prête à dessiner maintenant ? sinon on lance ce qui manque (sauf lancer = false), sans faire attendre la page
  function prete(nom, lancer = true) { const m = M.get(nom), o = m && ouvert(); if (!o) return false; if (o.programmes.get(nom)?.U) return true; if (!lancer) return false; if (!m.image) { image(m); return false; }
    try { return !!o.preparer(nom, false); } catch (e) { m.echec = true; console.error(e); return false; } }
  const echec = nom => !ouvert() || !M.get(nom) || !!M.get(nom).echec, mesures = nom => M.get(nom)?.D;

  // Le carré que montre l'image du logiciel, et le débord qui laisse aux tiges la place de bouger : un nombre entier de pixels, pour que rien ne se floute.
  const bord = n => Math.round(n * .12);
  // l : le côté du canevas en points d'écran ; r : le débord de chaque côté, en part de l'image
  function dessiner(ctx, nom, p, l, r = 0) {
    const o = ouvert(), D = M.get(nom)?.D; if (!o || !D) return false; const C = D.carre;
    const c = C[2] * (1 + 2 * r), e = l < 420 ? 2 : 1, t = o.rendre(nom, p, l * e, l * e, { x: C[0] - r * C[2], y: C[1] - r * C[2], l: c }, -.35); if (!t) return false;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, l, l); ctx.imageSmoothingEnabled = e > 1; ctx.imageSmoothingQuality = "high"; ctx.drawImage(t, 0, t.height - l * e, l * e, l * e, 0, 0, l, l); return true;
  }

  // ---- La vie : des ressorts qui partent toujours de la position du moment ---------------
  class Ressort {
    constructor(v, reponse, amorti) { this.v = this.but = v; this.d = 0; this.w = TAU / reponse; this.a = amorti; }
    avance(dt) {
      const { w, a } = this, x = this.v - this.but, v = this.d;
      if (a >= 1) { const e = Math.exp(-w * dt), b = v + w * x; this.v = this.but + (x + b * dt) * e; this.d = (v - w * b * dt) * e; }
      else { const wd = w * Math.sqrt(1 - a * a), e = Math.exp(-a * w * dt), c = Math.cos(wd * dt), s = Math.sin(wd * dt), b = (v + a * w * x) / wd; this.v = this.but + e * (x * c + b * s); this.d = e * ((b * wd - a * w * x) * c - (x * wd + a * w * b) * s); }
    }
  }
  // réponse en secondes, amorti (1 : aucun rebond). La tête ne rebondit jamais : seules les tiges ont de l'élan.
  const REPONSES = { lacet: [.68, 1], tangage: [.64, 1], roulis: [.80, 1], regardX: [.14, 1], regardY: [.14, 1], ouvG: [.18, 1], ouvD: [.18, 1], basG: [.26, 1], basD: [.26, 1], sourire: [.28, 1], coin: [.26, 1], rond: [.19, 1], grand: [.24, 1], iris: [.30, 1], pupille: [.42, 1], conv: [.24, 1], pli: [.20, 1], tigeG: [.62, .42], tigeD: [.68, .42] };
  const RELACHE = { sourire: .75, coin: .60, basG: .60, basD: .60 }, VISAGE = ["ouvG", "ouvD", "basG", "basD", "sourire", "coin", "rond", "grand", "iris", "pupille", "conv"];
  const CLIN = { ouvD: 0, coin: 1 }, CLING = { ouvG: 0, sourire: .55 }, RIT = { ouvG: 0, ouvD: 0, sourire: 1 };

  // ---- Les gestes, quand on le touche : une à deux secondes, jamais deux fois le même à la suite. [instant, ce qui change]
  // c : le côté tiré au sort (-1 ou 1), f : la force (de .8 à 1.15)
  const GESTES = {
    rire: (c, f) => [[0, { ...RIT, tangage: .06 * f, roulis: .03 * c }], [.3, { ...RIT, tangage: .02, roulis: .045 * c, tigeG: .1, tigeD: .1 }], [1.35]],
    clin: (c, f) => [[0, { ...(c > 0 ? CLIN : CLING), lacet: -.05 * c * f, roulis: -.045 * c * f, tigeG: c > 0 ? 0 : .14, tigeD: c > 0 ? .14 : 0 }], [.55, { sourire: .5, roulis: -.03 * c }], [1.2]],
    curieux: (c, f) => [[0, { roulis: .07 * c * f, lacet: .04 * c, tangage: -.02, grand: .35, pupille: .70, tigeG: c > 0 ? -.2 : .12, tigeD: c > 0 ? .12 : -.2 }], [1.2, { roulis: .02 * c, sourire: .55, basG: .16, basD: .16 }], [2]],
    timide: (c, f) => [[0, { lacet: .13 * c * f, tangage: .08 * f, roulis: .04 * c, rx: .75 * c, ry: .7, sourire: .5, ouvG: .72, ouvD: .72, tigeG: .16, tigeD: .16 }], [.95, { lacet: .1 * c, tangage: .06 * f, roulis: .04 * c, rx: -.5 * c, ry: -.2, sourire: .7, ouvG: .84, ouvD: .84 }], [1.7]],
    surpris: (c, f) => [[0, { rond: 1, grand: 1, iris: .64, pupille: .66, conv: 1.25, tangage: -.04 * f, tigeG: -.2, tigeD: -.2 }], [.75, { sourire: .8, basG: .2, basD: .2, tigeG: .06, tigeD: .06 }], [1.6]],
    coucou: (c, f) => [[0, { roulis: .05 * c * f, tigeG: .24, tigeD: -.18, sourire: .6 }], [.2, { roulis: .05 * c, tigeG: -.18, tigeD: .24, sourire: .7 }], [.4, { roulis: .045 * c, tigeG: .2, tigeD: -.14, sourire: .7, basG: .2, basD: .2 }], [1.3]],
    malin: (c, f) => [[0, { lacet: .08 * c * f, rx: -.6 * c, ry: -.1, sourire: .35 }], [.5, { ...CLIN }], [.95, { sourire: .5 }], [1.6]],
  };
  // au repos : de quoi vivre sans attirer l'attention
  const PETITS = {
    tige: (c, f) => [[0, c > 0 ? { tigeD: .2 * f } : { tigeG: .2 * f }], [.13, c > 0 ? { tigeD: -.04 } : { tigeG: -.04 }], [.3]],
    sourit: (c, f) => [[0, { sourire: .5 * f, basG: .14, basD: .14, roulis: .02 * c }], [1.6 * f]],
    penche: (c, f) => [[0, { roulis: .042 * c * f, lacet: -.03 * c }], [2.2 * f]],
  };
  // ce que la page lui fait vivre
  const SCENES = {
    bonjour: c => [[0, { sourire: .6, basG: .16, basD: .16, roulis: .03 * c, rx: 0, ry: 0 }], [1.5]],
    repond: () => [[0, { rx: .6, ry: .12, lacet: .13, roulis: .02, sourire: .5, basG: .12, basD: .12 }], [1.25, { sourire: .35, rx: 0, ry: 0 }], [1.9]],
    eblouit: () => [[0, { pupille: .53, basG: .2, basD: .2 }], [.6, { pupille: .56 }], [1.1]],
    nuit: () => [[0, { grand: .28, pupille: .74 }], [1.1]],
  };

  // L'esprit d'un visage : à chaque pas de temps, il rend l'état à dessiner. Aucune dépendance à la page.
  // portee : les petits visages regardent un peu plus loin, pour que le regard se lise
  // clin : l'oeil que la mascotte ferme d'un clin d'oeil sur sa planche ; à gauche, les deux gestes à un seul oeil se jouent en miroir
  const PAIRES = { ouvG: "ouvD", ouvD: "ouvG", basG: "basD", basD: "basG", tigeG: "tigeD", tigeD: "tigeG" }, SENS = ["lacet", "roulis", "rx"];
  const miroir = x => x && Object.fromEntries(Object.entries(x).map(([k, v]) => [PAIRES[k] ?? k, SENS.includes(k) ? -v : v]));
  const EN_MIROIR = { clin: (c, f) => GESTES.clin(c, f).map(([a, x]) => [a, miroir(x)]), malin: (c, f) => GESTES.malin(c, f).map(([a, x]) => [a, miroir(x)]) };
  function esprit({ hasard: h = Math.random, portee = 1, clin: oeil = "D" } = {}) {
    const R = {}; for (const [k, [rep, am]] of Object.entries(REPONSES)) R[k] = new Ressort(NEUTRE[k], rep, am);
    const cote = () => h() < .5 ? -1 : 1, ENTREES = Object.entries(R);
    let t = 0, humeur = "neutre", geste = null, derniers = [], cible = null, but = { x: 0, y: 0 }, clin = null, doublon = false;
    let coup = 1.4 + h() * 1.6, cligne = 1.6 + h() * 2, petit = 6 + h() * 6, pense = 0, sens = 1;
    const ferme = a => a < .075 ? doux(0, .075, a) : a < .105 ? 1 : a < .325 ? Math.pow(1 - (a - .105) / .22, 4) : 0; // un clignement : 75 ms pour fermer, puis à moitié rouvert en 35 ms et posé en 220
    const clignoter = () => { clin ??= { a: 0 }; };
    const jouer = (g, c = cote(), f = .82 + h() * .33) => { const r = .92 + h() * .16; geste = { t, e: g(c, f).map(([a, x]) => [a * r, x]) }; };
    return {
      get humeur() { return humeur; }, set humeur(n) { if (n === humeur) return; if (humeur === "dort") clignoter(); humeur = n; R.ouvG.w = R.ouvD.w = TAU / (n === "dort" ? .40 : REPONSES.ouvG[0]); if (n === "dort" && !t) { R.ouvG.v = R.ouvD.v = 0; R.tangage.v = .035; R.tigeG.v = R.tigeD.v = .10; } geste = null; pense = t; sens = 1; },
      // une réaction : celle demandée, sinon une autre que les trois dernières
      reagir(n) { if (!GESTES[n] && geste && geste.nom) { if (geste.nom === "rire") { geste.t = t - .3; R.tigeG.d += 2.4; R.tigeD.d += 2.4; return "rire"; } n = "rire"; } if (!GESTES[n]) { const c = Object.keys(GESTES).filter(k => !derniers.includes(k)); n = c[h() * c.length | 0]; } derniers = [n, ...derniers].slice(0, 3); jouer(oeil === "G" && EN_MIROIR[n] || GESTES[n]); geste.nom = n; petit = t + 8 + h() * 8; return n; },
      jouer(n) { jouer(SCENES[n]); petit = t + 8 + h() * 8; },
      // on le touche : la tige recule, l'oeil se ferme, sinon il réagit
      toucher(ou, c) {
        if (humeur === "dort") return;
        if (ou === "tige") { const k = c < 0 ? "tigeG" : "tigeD"; R[k].d += 5.5; jouer(() => [[0, { lacet: .06 * c, rx: .55 * c, ry: -.8, grand: .3, sourire: .25 }], [.7, { sourire: .7, roulis: .035 * c, basG: .2, basD: .2 }], [1.5]]); return ou; }
        if (ou === "oeil") { jouer(() => [[0, { [c < 0 ? "ouvG" : "ouvD"]: 0, [c < 0 ? "ouvD" : "ouvG"]: .7, lacet: -.07 * c, roulis: -.04 * c, coin: .5, tigeG: .12, tigeD: .12 }], [.7, { grand: .25, lacet: -.03 * c }], [1.1, { sourire: .7 }], [1.8]]); return ou; }
        return this.reagir();
      },
      regarder(x, y, k = 1) { cible = { x: 1.12 * k * Math.tanh(x), y: 1.08 * k * Math.tanh(y) }; }, // là où l'on est
      oublier() { cible = null; but = { x: 0, y: 0 }; coup = Math.max(coup, t + .9 + h()); },
      clignoter, regardVers(x, y, duree) { jouer(() => [[0, { rx: x, ry: y }], [duree]], 1, 1); },
      // le temps passé sans rien dessiner
      saute(s) { t += s; if (t > coup + 1) { but = { x: 0, y: 0 }; coup = t + 2 + h() * 2; } if (t > petit + 1) petit = t + 8 + h() * 8; },
      // vif : il vit pleinement ; sinon il ne fait que ce qu'on lui demande. lent : personne n'est là depuis un moment
      avance(dt, vif, lent) {
        t += dt; let G = null;
        if (geste) { const a = t - geste.t, e = geste.e; if (a >= e[e.length - 1][0]) { geste = null; but = { x: 0, y: 0 }; coup = Math.max(coup, t + 1.6 + h() * 1.8); } else for (const [d, x] of e) if (a >= d && x) G = x; }
        else if (vif && !lent && !cible && humeur === "neutre" && t > petit) { const c = Object.values(PETITS); jouer(c[h() * c.length | 0]); petit = t + 16 + h() * 14; }
        const dort = humeur === "dort", X = { ...NEUTRE, ...(dort ? { ouvG: 0, ouvD: 0, tangage: .035, tigeG: .10, tigeD: .10 } : G) };
        // l'attention : ce qu'on lui montre d'abord ; sinon son regard se promène et revient vers nous
        let g = { x: 0, y: 0 }, tourne = 1;
        if (dort) but = g;
        else if (G && "rx" in G) { g = { x: G.rx, y: G.ry }; tourne = 0; }
        else if (humeur === "pense") { if (t > pense) { if (h() > .33) sens = -sens; pense = t + 1.6 + h() * 1.6; if (h() < .5) clignoter(); } g = { x: .62 * sens, y: -.86 }; X.coin = .35; X.roulis += .02 * sens; }
        else if (cible) g = cible;
        else if (vif) { if (t > coup) { const loin = Math.hypot(but.x, but.y) > .15; const a = loin && h() < .75 ? { x: 0, y: 0 } : { x: cote() * (.35 + h() * .55), y: (h() - .55) * .7 }; if (Math.hypot(a.x - but.x, a.y - but.y) > .6 && h() < .4) clignoter(); but = a; coup = t + (Math.hypot(a.x, a.y) > .15 ? .9 + h() * 1.4 : (5.5 + h() * 6) * (lent ? 2 : 1)); } g = but; tourne = .5; }
        else but = g;
        const gx = g.x * (geste && tourne ? .6 : 1), gy = g.y * (geste && tourne ? .6 : 1), T = .17 * tourne, V = .10 * tourne;
        R.lacet.but = borne(T * gx + X.lacet, -.2, .2); R.tangage.but = borne(V * gy + X.tangage, -.12, .12); R.roulis.but = borne(.025 * tourne * gx + X.roulis, -.08, .08);
        for (const k of VISAGE) { R[k].but = X[k]; if (k in RELACHE) R[k].w = TAU / (X[k] < R[k].v ? RELACHE[k] : REPONSES[k][0]); }
        R.pli.but = 58 * (1 - Math.max(X.sourire, X.coin));
        const suivre = () => {
          // les yeux partent les premiers, puis se recentrent à mesure que la tête suit
          R.regardX.but = borne((gx - .4 * tourne * gx * borne(R.lacet.v / (T * gx || 1), 0, 1)) * portee, -1.15, 1.15); R.regardY.but = borne((gy - .35 * tourne * gy * borne(R.tangage.v / (V * gy || 1), 0, 1)) * portee, -1.15, 1.15);
          // les tiges traînent derrière la tête
          const vl = R.lacet.d + .9 * R.roulis.d, vt = R.tangage.d; R.tigeD.but = X.tigeD - .16 * vl - .13 * vt - .12 * R.lacet.v; R.tigeG.but = X.tigeG + .16 * vl - .13 * vt + .12 * R.lacet.v;
        };
        suivre(); for (const [, r] of ENTREES) r.avance(dt);
        // les clignements ; jamais juste après un oeil fermé par un geste
        if (X.ouvG + X.ouvD < 1.2) cligne = Math.max(cligne, t + 1.1);
        if (vif && t > cligne) { if (X.ouvG + X.ouvD > 1.2) { clignoter(); doublon = h() < .10; } cligne = t + (4 + h() * 5) * (lent ? 2 : 1); }
        let c = 0; if (clin) { clin.a += dt; c = ferme(clin.a); if (clin.a > .325) { clin = null; if (doublon) { doublon = false; cligne = t + .09; } } }
        this.calme = !clin && !geste && humeur !== "pense" && ENTREES.every(([k, r]) => k === "pli" || Math.abs(r.d) < .02 && Math.abs(r.v - r.but) < .003);
        if (this.calme) for (let i = 0; i < 2; i++) { for (const [, r] of ENTREES) { r.v = r.but; r.d = 0; } suivre(); }
        this.reveil = vif && !dort ? Math.min(cligne, cible ? 1e9 : coup, lent || cible ? 1e9 : petit) - t : 1e9;
        const p = {}; for (const [k, r] of ENTREES) p[k] = r.v;
        p.ouvG = borne(p.ouvG, 0, 1) * (1 - c); p.ouvD = borne(p.ouvD, 0, 1) * (1 - c); for (const k of ["basG", "basD", "sourire", "coin", "rond", "grand"]) p[k] = borne(p[k], 0, 1);
        p.tigeG = .34 * Math.tanh(p.tigeG / .34); p.tigeD = .34 * Math.tanh(p.tigeD / .34); p.bougeX = p.bougeY = 0;
        return p;
      },
    };
  }

  return { ajouter, prete, echec, mesures, dessiner, bord, fermer, esprit, NEUTRE };
})();
