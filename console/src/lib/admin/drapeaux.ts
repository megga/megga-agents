import "server-only";

// Les drapeaux ronds des pays (flag-icons 7.6.0, licence MIT : drapeaux/LICENCE-flag-icons.txt, repris de docs/maquettes/connexion/drapeaux) : un fichier par
// pays, importé ici pour que la construction le serve sous .next/static (l'image de la console ne porte pas de dossier
// public). Généré depuis pays-codes.json ; lu côté serveur seulement, l'écran ne reçoit que l'adresse.

import dAD from "@/components/admin/drapeaux/ad.svg";
import dAE from "@/components/admin/drapeaux/ae.svg";
import dAF from "@/components/admin/drapeaux/af.svg";
import dAG from "@/components/admin/drapeaux/ag.svg";
import dAI from "@/components/admin/drapeaux/ai.svg";
import dAL from "@/components/admin/drapeaux/al.svg";
import dAM from "@/components/admin/drapeaux/am.svg";
import dAO from "@/components/admin/drapeaux/ao.svg";
import dAQ from "@/components/admin/drapeaux/aq.svg";
import dAR from "@/components/admin/drapeaux/ar.svg";
import dAS from "@/components/admin/drapeaux/as.svg";
import dAT from "@/components/admin/drapeaux/at.svg";
import dAU from "@/components/admin/drapeaux/au.svg";
import dAW from "@/components/admin/drapeaux/aw.svg";
import dAX from "@/components/admin/drapeaux/ax.svg";
import dAZ from "@/components/admin/drapeaux/az.svg";
import dBA from "@/components/admin/drapeaux/ba.svg";
import dBB from "@/components/admin/drapeaux/bb.svg";
import dBD from "@/components/admin/drapeaux/bd.svg";
import dBE from "@/components/admin/drapeaux/be.svg";
import dBF from "@/components/admin/drapeaux/bf.svg";
import dBG from "@/components/admin/drapeaux/bg.svg";
import dBH from "@/components/admin/drapeaux/bh.svg";
import dBI from "@/components/admin/drapeaux/bi.svg";
import dBJ from "@/components/admin/drapeaux/bj.svg";
import dBL from "@/components/admin/drapeaux/bl.svg";
import dBM from "@/components/admin/drapeaux/bm.svg";
import dBN from "@/components/admin/drapeaux/bn.svg";
import dBO from "@/components/admin/drapeaux/bo.svg";
import dBQ from "@/components/admin/drapeaux/bq.svg";
import dBR from "@/components/admin/drapeaux/br.svg";
import dBS from "@/components/admin/drapeaux/bs.svg";
import dBT from "@/components/admin/drapeaux/bt.svg";
import dBV from "@/components/admin/drapeaux/bv.svg";
import dBW from "@/components/admin/drapeaux/bw.svg";
import dBY from "@/components/admin/drapeaux/by.svg";
import dBZ from "@/components/admin/drapeaux/bz.svg";
import dCA from "@/components/admin/drapeaux/ca.svg";
import dCC from "@/components/admin/drapeaux/cc.svg";
import dCD from "@/components/admin/drapeaux/cd.svg";
import dCF from "@/components/admin/drapeaux/cf.svg";
import dCG from "@/components/admin/drapeaux/cg.svg";
import dCH from "@/components/admin/drapeaux/ch.svg";
import dCI from "@/components/admin/drapeaux/ci.svg";
import dCK from "@/components/admin/drapeaux/ck.svg";
import dCL from "@/components/admin/drapeaux/cl.svg";
import dCM from "@/components/admin/drapeaux/cm.svg";
import dCN from "@/components/admin/drapeaux/cn.svg";
import dCO from "@/components/admin/drapeaux/co.svg";
import dCR from "@/components/admin/drapeaux/cr.svg";
import dCU from "@/components/admin/drapeaux/cu.svg";
import dCV from "@/components/admin/drapeaux/cv.svg";
import dCW from "@/components/admin/drapeaux/cw.svg";
import dCX from "@/components/admin/drapeaux/cx.svg";
import dCY from "@/components/admin/drapeaux/cy.svg";
import dCZ from "@/components/admin/drapeaux/cz.svg";
import dDE from "@/components/admin/drapeaux/de.svg";
import dDJ from "@/components/admin/drapeaux/dj.svg";
import dDK from "@/components/admin/drapeaux/dk.svg";
import dDM from "@/components/admin/drapeaux/dm.svg";
import dDO from "@/components/admin/drapeaux/do.svg";
import dDZ from "@/components/admin/drapeaux/dz.svg";
import dEC from "@/components/admin/drapeaux/ec.svg";
import dEE from "@/components/admin/drapeaux/ee.svg";
import dEG from "@/components/admin/drapeaux/eg.svg";
import dEH from "@/components/admin/drapeaux/eh.svg";
import dER from "@/components/admin/drapeaux/er.svg";
import dES from "@/components/admin/drapeaux/es.svg";
import dET from "@/components/admin/drapeaux/et.svg";
import dFI from "@/components/admin/drapeaux/fi.svg";
import dFJ from "@/components/admin/drapeaux/fj.svg";
import dFK from "@/components/admin/drapeaux/fk.svg";
import dFM from "@/components/admin/drapeaux/fm.svg";
import dFO from "@/components/admin/drapeaux/fo.svg";
import dFR from "@/components/admin/drapeaux/fr.svg";
import dGA from "@/components/admin/drapeaux/ga.svg";
import dGB from "@/components/admin/drapeaux/gb.svg";
import dGD from "@/components/admin/drapeaux/gd.svg";
import dGE from "@/components/admin/drapeaux/ge.svg";
import dGF from "@/components/admin/drapeaux/gf.svg";
import dGG from "@/components/admin/drapeaux/gg.svg";
import dGH from "@/components/admin/drapeaux/gh.svg";
import dGI from "@/components/admin/drapeaux/gi.svg";
import dGL from "@/components/admin/drapeaux/gl.svg";
import dGM from "@/components/admin/drapeaux/gm.svg";
import dGN from "@/components/admin/drapeaux/gn.svg";
import dGP from "@/components/admin/drapeaux/gp.svg";
import dGQ from "@/components/admin/drapeaux/gq.svg";
import dGR from "@/components/admin/drapeaux/gr.svg";
import dGS from "@/components/admin/drapeaux/gs.svg";
import dGT from "@/components/admin/drapeaux/gt.svg";
import dGU from "@/components/admin/drapeaux/gu.svg";
import dGW from "@/components/admin/drapeaux/gw.svg";
import dGY from "@/components/admin/drapeaux/gy.svg";
import dHK from "@/components/admin/drapeaux/hk.svg";
import dHM from "@/components/admin/drapeaux/hm.svg";
import dHN from "@/components/admin/drapeaux/hn.svg";
import dHR from "@/components/admin/drapeaux/hr.svg";
import dHT from "@/components/admin/drapeaux/ht.svg";
import dHU from "@/components/admin/drapeaux/hu.svg";
import dID from "@/components/admin/drapeaux/id.svg";
import dIE from "@/components/admin/drapeaux/ie.svg";
import dIL from "@/components/admin/drapeaux/il.svg";
import dIM from "@/components/admin/drapeaux/im.svg";
import dIN from "@/components/admin/drapeaux/in.svg";
import dIO from "@/components/admin/drapeaux/io.svg";
import dIQ from "@/components/admin/drapeaux/iq.svg";
import dIR from "@/components/admin/drapeaux/ir.svg";
import dIS from "@/components/admin/drapeaux/is.svg";
import dIT from "@/components/admin/drapeaux/it.svg";
import dJE from "@/components/admin/drapeaux/je.svg";
import dJM from "@/components/admin/drapeaux/jm.svg";
import dJO from "@/components/admin/drapeaux/jo.svg";
import dJP from "@/components/admin/drapeaux/jp.svg";
import dKE from "@/components/admin/drapeaux/ke.svg";
import dKG from "@/components/admin/drapeaux/kg.svg";
import dKH from "@/components/admin/drapeaux/kh.svg";
import dKI from "@/components/admin/drapeaux/ki.svg";
import dKM from "@/components/admin/drapeaux/km.svg";
import dKN from "@/components/admin/drapeaux/kn.svg";
import dKP from "@/components/admin/drapeaux/kp.svg";
import dKR from "@/components/admin/drapeaux/kr.svg";
import dKW from "@/components/admin/drapeaux/kw.svg";
import dKY from "@/components/admin/drapeaux/ky.svg";
import dKZ from "@/components/admin/drapeaux/kz.svg";
import dLA from "@/components/admin/drapeaux/la.svg";
import dLB from "@/components/admin/drapeaux/lb.svg";
import dLC from "@/components/admin/drapeaux/lc.svg";
import dLI from "@/components/admin/drapeaux/li.svg";
import dLK from "@/components/admin/drapeaux/lk.svg";
import dLR from "@/components/admin/drapeaux/lr.svg";
import dLS from "@/components/admin/drapeaux/ls.svg";
import dLT from "@/components/admin/drapeaux/lt.svg";
import dLU from "@/components/admin/drapeaux/lu.svg";
import dLV from "@/components/admin/drapeaux/lv.svg";
import dLY from "@/components/admin/drapeaux/ly.svg";
import dMA from "@/components/admin/drapeaux/ma.svg";
import dMC from "@/components/admin/drapeaux/mc.svg";
import dMD from "@/components/admin/drapeaux/md.svg";
import dME from "@/components/admin/drapeaux/me.svg";
import dMF from "@/components/admin/drapeaux/mf.svg";
import dMG from "@/components/admin/drapeaux/mg.svg";
import dMH from "@/components/admin/drapeaux/mh.svg";
import dMK from "@/components/admin/drapeaux/mk.svg";
import dML from "@/components/admin/drapeaux/ml.svg";
import dMM from "@/components/admin/drapeaux/mm.svg";
import dMN from "@/components/admin/drapeaux/mn.svg";
import dMO from "@/components/admin/drapeaux/mo.svg";
import dMP from "@/components/admin/drapeaux/mp.svg";
import dMQ from "@/components/admin/drapeaux/mq.svg";
import dMR from "@/components/admin/drapeaux/mr.svg";
import dMS from "@/components/admin/drapeaux/ms.svg";
import dMT from "@/components/admin/drapeaux/mt.svg";
import dMU from "@/components/admin/drapeaux/mu.svg";
import dMV from "@/components/admin/drapeaux/mv.svg";
import dMW from "@/components/admin/drapeaux/mw.svg";
import dMX from "@/components/admin/drapeaux/mx.svg";
import dMY from "@/components/admin/drapeaux/my.svg";
import dMZ from "@/components/admin/drapeaux/mz.svg";
import dNA from "@/components/admin/drapeaux/na.svg";
import dNC from "@/components/admin/drapeaux/nc.svg";
import dNE from "@/components/admin/drapeaux/ne.svg";
import dNF from "@/components/admin/drapeaux/nf.svg";
import dNG from "@/components/admin/drapeaux/ng.svg";
import dNI from "@/components/admin/drapeaux/ni.svg";
import dNL from "@/components/admin/drapeaux/nl.svg";
import dNO from "@/components/admin/drapeaux/no.svg";
import dNP from "@/components/admin/drapeaux/np.svg";
import dNR from "@/components/admin/drapeaux/nr.svg";
import dNU from "@/components/admin/drapeaux/nu.svg";
import dNZ from "@/components/admin/drapeaux/nz.svg";
import dOM from "@/components/admin/drapeaux/om.svg";
import dPA from "@/components/admin/drapeaux/pa.svg";
import dPE from "@/components/admin/drapeaux/pe.svg";
import dPF from "@/components/admin/drapeaux/pf.svg";
import dPG from "@/components/admin/drapeaux/pg.svg";
import dPH from "@/components/admin/drapeaux/ph.svg";
import dPK from "@/components/admin/drapeaux/pk.svg";
import dPL from "@/components/admin/drapeaux/pl.svg";
import dPM from "@/components/admin/drapeaux/pm.svg";
import dPN from "@/components/admin/drapeaux/pn.svg";
import dPR from "@/components/admin/drapeaux/pr.svg";
import dPS from "@/components/admin/drapeaux/ps.svg";
import dPT from "@/components/admin/drapeaux/pt.svg";
import dPW from "@/components/admin/drapeaux/pw.svg";
import dPY from "@/components/admin/drapeaux/py.svg";
import dQA from "@/components/admin/drapeaux/qa.svg";
import dRE from "@/components/admin/drapeaux/re.svg";
import dRO from "@/components/admin/drapeaux/ro.svg";
import dRS from "@/components/admin/drapeaux/rs.svg";
import dRU from "@/components/admin/drapeaux/ru.svg";
import dRW from "@/components/admin/drapeaux/rw.svg";
import dSA from "@/components/admin/drapeaux/sa.svg";
import dSB from "@/components/admin/drapeaux/sb.svg";
import dSC from "@/components/admin/drapeaux/sc.svg";
import dSD from "@/components/admin/drapeaux/sd.svg";
import dSE from "@/components/admin/drapeaux/se.svg";
import dSG from "@/components/admin/drapeaux/sg.svg";
import dSH from "@/components/admin/drapeaux/sh.svg";
import dSI from "@/components/admin/drapeaux/si.svg";
import dSJ from "@/components/admin/drapeaux/sj.svg";
import dSK from "@/components/admin/drapeaux/sk.svg";
import dSL from "@/components/admin/drapeaux/sl.svg";
import dSM from "@/components/admin/drapeaux/sm.svg";
import dSN from "@/components/admin/drapeaux/sn.svg";
import dSO from "@/components/admin/drapeaux/so.svg";
import dSR from "@/components/admin/drapeaux/sr.svg";
import dSS from "@/components/admin/drapeaux/ss.svg";
import dST from "@/components/admin/drapeaux/st.svg";
import dSV from "@/components/admin/drapeaux/sv.svg";
import dSX from "@/components/admin/drapeaux/sx.svg";
import dSY from "@/components/admin/drapeaux/sy.svg";
import dSZ from "@/components/admin/drapeaux/sz.svg";
import dTC from "@/components/admin/drapeaux/tc.svg";
import dTD from "@/components/admin/drapeaux/td.svg";
import dTF from "@/components/admin/drapeaux/tf.svg";
import dTG from "@/components/admin/drapeaux/tg.svg";
import dTH from "@/components/admin/drapeaux/th.svg";
import dTJ from "@/components/admin/drapeaux/tj.svg";
import dTK from "@/components/admin/drapeaux/tk.svg";
import dTL from "@/components/admin/drapeaux/tl.svg";
import dTM from "@/components/admin/drapeaux/tm.svg";
import dTN from "@/components/admin/drapeaux/tn.svg";
import dTO from "@/components/admin/drapeaux/to.svg";
import dTR from "@/components/admin/drapeaux/tr.svg";
import dTT from "@/components/admin/drapeaux/tt.svg";
import dTV from "@/components/admin/drapeaux/tv.svg";
import dTW from "@/components/admin/drapeaux/tw.svg";
import dTZ from "@/components/admin/drapeaux/tz.svg";
import dUA from "@/components/admin/drapeaux/ua.svg";
import dUG from "@/components/admin/drapeaux/ug.svg";
import dUM from "@/components/admin/drapeaux/um.svg";
import dUS from "@/components/admin/drapeaux/us.svg";
import dUY from "@/components/admin/drapeaux/uy.svg";
import dUZ from "@/components/admin/drapeaux/uz.svg";
import dVA from "@/components/admin/drapeaux/va.svg";
import dVC from "@/components/admin/drapeaux/vc.svg";
import dVE from "@/components/admin/drapeaux/ve.svg";
import dVG from "@/components/admin/drapeaux/vg.svg";
import dVI from "@/components/admin/drapeaux/vi.svg";
import dVN from "@/components/admin/drapeaux/vn.svg";
import dVU from "@/components/admin/drapeaux/vu.svg";
import dWF from "@/components/admin/drapeaux/wf.svg";
import dWS from "@/components/admin/drapeaux/ws.svg";
import dXK from "@/components/admin/drapeaux/xk.svg";
import dYE from "@/components/admin/drapeaux/ye.svg";
import dYT from "@/components/admin/drapeaux/yt.svg";
import dZA from "@/components/admin/drapeaux/za.svg";
import dZM from "@/components/admin/drapeaux/zm.svg";
import dZW from "@/components/admin/drapeaux/zw.svg";

const DRAPEAUX: Record<string, { src: string }> = {
  AD: dAD, AE: dAE, AF: dAF, AG: dAG, AI: dAI, AL: dAL, AM: dAM, AO: dAO, AQ: dAQ, AR: dAR, AS: dAS, AT: dAT,
  AU: dAU, AW: dAW, AX: dAX, AZ: dAZ, BA: dBA, BB: dBB, BD: dBD, BE: dBE, BF: dBF, BG: dBG, BH: dBH, BI: dBI,
  BJ: dBJ, BL: dBL, BM: dBM, BN: dBN, BO: dBO, BQ: dBQ, BR: dBR, BS: dBS, BT: dBT, BV: dBV, BW: dBW, BY: dBY,
  BZ: dBZ, CA: dCA, CC: dCC, CD: dCD, CF: dCF, CG: dCG, CH: dCH, CI: dCI, CK: dCK, CL: dCL, CM: dCM, CN: dCN,
  CO: dCO, CR: dCR, CU: dCU, CV: dCV, CW: dCW, CX: dCX, CY: dCY, CZ: dCZ, DE: dDE, DJ: dDJ, DK: dDK, DM: dDM,
  DO: dDO, DZ: dDZ, EC: dEC, EE: dEE, EG: dEG, EH: dEH, ER: dER, ES: dES, ET: dET, FI: dFI, FJ: dFJ, FK: dFK,
  FM: dFM, FO: dFO, FR: dFR, GA: dGA, GB: dGB, GD: dGD, GE: dGE, GF: dGF, GG: dGG, GH: dGH, GI: dGI, GL: dGL,
  GM: dGM, GN: dGN, GP: dGP, GQ: dGQ, GR: dGR, GS: dGS, GT: dGT, GU: dGU, GW: dGW, GY: dGY, HK: dHK, HM: dHM,
  HN: dHN, HR: dHR, HT: dHT, HU: dHU, ID: dID, IE: dIE, IL: dIL, IM: dIM, IN: dIN, IO: dIO, IQ: dIQ, IR: dIR,
  IS: dIS, IT: dIT, JE: dJE, JM: dJM, JO: dJO, JP: dJP, KE: dKE, KG: dKG, KH: dKH, KI: dKI, KM: dKM, KN: dKN,
  KP: dKP, KR: dKR, KW: dKW, KY: dKY, KZ: dKZ, LA: dLA, LB: dLB, LC: dLC, LI: dLI, LK: dLK, LR: dLR, LS: dLS,
  LT: dLT, LU: dLU, LV: dLV, LY: dLY, MA: dMA, MC: dMC, MD: dMD, ME: dME, MF: dMF, MG: dMG, MH: dMH, MK: dMK,
  ML: dML, MM: dMM, MN: dMN, MO: dMO, MP: dMP, MQ: dMQ, MR: dMR, MS: dMS, MT: dMT, MU: dMU, MV: dMV, MW: dMW,
  MX: dMX, MY: dMY, MZ: dMZ, NA: dNA, NC: dNC, NE: dNE, NF: dNF, NG: dNG, NI: dNI, NL: dNL, NO: dNO, NP: dNP,
  NR: dNR, NU: dNU, NZ: dNZ, OM: dOM, PA: dPA, PE: dPE, PF: dPF, PG: dPG, PH: dPH, PK: dPK, PL: dPL, PM: dPM,
  PN: dPN, PR: dPR, PS: dPS, PT: dPT, PW: dPW, PY: dPY, QA: dQA, RE: dRE, RO: dRO, RS: dRS, RU: dRU, RW: dRW,
  SA: dSA, SB: dSB, SC: dSC, SD: dSD, SE: dSE, SG: dSG, SH: dSH, SI: dSI, SJ: dSJ, SK: dSK, SL: dSL, SM: dSM,
  SN: dSN, SO: dSO, SR: dSR, SS: dSS, ST: dST, SV: dSV, SX: dSX, SY: dSY, SZ: dSZ, TC: dTC, TD: dTD, TF: dTF,
  TG: dTG, TH: dTH, TJ: dTJ, TK: dTK, TL: dTL, TM: dTM, TN: dTN, TO: dTO, TR: dTR, TT: dTT, TV: dTV, TW: dTW,
  TZ: dTZ, UA: dUA, UG: dUG, UM: dUM, US: dUS, UY: dUY, UZ: dUZ, VA: dVA, VC: dVC, VE: dVE, VG: dVG, VI: dVI,
  VN: dVN, VU: dVU, WF: dWF, WS: dWS, XK: dXK, YE: dYE, YT: dYT, ZA: dZA, ZM: dZM, ZW: dZW,
};

/** L'adresse du drapeau rond d'un pays (code ISO à deux lettres), ou null pour un code inconnu (« autres » des clones). */
export function drapeau(code: string | null | undefined): string | null {
  const c = code?.toUpperCase();
  return c && Object.hasOwn(DRAPEAUX, c) ? DRAPEAUX[c].src : null;
}
