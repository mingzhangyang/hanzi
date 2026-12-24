/*
 * 书风: a writer is not a set of unrelated random numbers. Each style is a whole attitude: how the
 * brush lands, how thick and thin alternate, how the character stands. A hand is one style, a
 * touch of a second one, and small habits of its own.
 */
import {rng,clamp,lerp} from './util.js';

/* 笔: weight 竖画粗细, heng 横与竖之比, waist 中段提, open 露锋, cut 方笔, press 起笔按, settle 收笔顿,
      square 方折, shoulder 转折顿笔, foot 捺脚, hook 钩长, taper 出锋长, needle 悬针, side 侧锋, dry 枯,
      wedge 尖入渐重斜收, level 平捺长戈
   势: aspect 宽窄, rise 右上斜, arch 横的弧, bow 竖的向(+)背(-), sweep 撇捺弧度, core 中宫紧, reach 主笔伸展,
      lively 欹侧, lean 倾, vary 一字之内的轻重, link 连带, linkW 牵丝粗细, flick 呼应
   行: calm 匀静 (a piece with quieter contrasts), grade 大小随字 (sparse characters stay small) */
const BASE={weight:17.3,heng:0.66,waist:0.2,open:0.5,cut:0.2,press:0.14,settle:0.5,square:0.6,shoulder:0.18,foot:1.5,hook:1,taper:1,needle:0.45,side:0.3,dry:0.1,
  aspect:0.97,rise:4,arch:0.8,bow:0,sweep:0.7,core:0.6,reach:1,lively:0.5,lean:0,link:0.2,linkW:0.5,flick:0.4,size:0.95,vary:0.07,lenBias:1,lrB:0,tbB:0,gapB:0,stagB:0,
  wedge:0,level:0,calm:0,grade:0};
export const STYLES={
  junyi:{name:'俊逸',note:'行楷，笔笔相应，取意二王、赵孟頫',weight:16.3,heng:0.66,waist:0.26,open:0.85,cut:0.1,press:0.16,settle:0.42,square:0.45,shoulder:0.16,foot:1.5,hook:1,needle:0.6,side:0.32,
    aspect:0.95,rise:5,arch:1,bow:0.1,sweep:0.95,core:0.75,reach:1.05,lively:0.7,link:0.62,linkW:0.5,flick:0.85,vary:0.13},
  shoujin:{name:'瘦劲',note:'细而有骨，撇捺如刀，取意瘦金',weight:8.2,heng:0.86,waist:0.3,open:0.7,cut:0.35,press:0.42,settle:1.15,square:0.9,shoulder:0.42,foot:1.95,hook:1.35,taper:1.7,needle:0.7,side:0.35,
    aspect:0.93,rise:3.6,arch:0.6,bow:-0.25,sweep:0.75,core:1.15,reach:1.5,lively:0.4,link:0.05,flick:0.2},
  xionghou:{name:'雄厚',note:'竖粗横细，中宫宽博，取意颜真卿',weight:25,heng:0.47,waist:0.08,open:0.12,cut:0.05,press:0.06,settle:0.55,square:0.35,shoulder:0.16,foot:1.42,hook:0.85,taper:0.7,needle:0.2,side:0.12,
    aspect:1.0,rise:2.6,arch:0.7,bow:0.95,sweep:1.05,core:0.05,reach:0.5,lively:0.25,link:0.04,flick:0.15,size:0.98},
  xianjun:{name:'险峻',note:'瘦长挺拔，右肩耸起，取意欧阳询',weight:16.5,heng:0.74,waist:0.16,open:0.4,cut:0.55,press:0.12,settle:0.45,square:1,shoulder:0.16,foot:1.58,hook:0.95,taper:1.1,needle:0.35,side:0.35,
    aspect:0.81,rise:6.2,arch:0.35,bow:-0.6,sweep:0.45,core:1.25,reach:1.25,lively:0.35,link:0.03,flick:0.12},
  fangzhuo:{name:'方峻',note:'方头折角，斜势开张，取意魏碑',weight:22,heng:0.86,waist:0.08,open:0.45,cut:1.1,press:0.12,settle:0.95,square:1.4,shoulder:0.3,foot:1.62,hook:0.9,taper:1,needle:0.1,side:0.62,
    aspect:1.06,rise:8,arch:0.1,bow:-0.2,sweep:0.35,core:0.85,reach:1.3,lively:0.65,link:0.04,flick:0.12},
  diedang:{name:'跌宕',note:'左右欹侧，长笔放纵，取意米芾、黄庭坚',weight:19.5,heng:0.6,waist:0.3,open:1,cut:0.2,press:0.22,settle:0.5,square:0.5,shoulder:0.22,foot:1.5,hook:1.2,taper:1.4,needle:0.7,side:0.62,dry:0.5,
    aspect:0.97,rise:7.4,arch:1.25,bow:0.15,sweep:1.2,core:1.3,reach:1.65,lively:1.5,lean:0.09,link:0.72,linkW:0.65,flick:1,vary:0.34},
  pumao:{name:'朴茂',note:'扁而丰腴，右上倾侧，取意苏轼',weight:24.5,heng:0.74,waist:0.12,open:0.6,cut:0.05,press:0.12,settle:0.4,square:0.25,shoulder:0.18,foot:1.38,hook:0.85,taper:0.9,needle:0.2,side:0.55,
    aspect:1.24,rise:4.6,arch:0.9,bow:0.45,sweep:1,core:0.55,reach:1,lively:0.75,lean:0.05,link:0.26,linkW:0.7,flick:0.55,size:0.9,vary:0.16},
  // a small script, chosen on purpose: it is not mixed into the other hands
  xiaokai:{name:'小楷',note:'尖入斜收，平捺短钩，古拙安静，取意钟繇、王羲之小楷',apart:true,weight:27,heng:0.7,waist:0.04,open:1,cut:0.6,press:0.05,settle:0.4,square:1.1,shoulder:0.2,foot:1.5,hook:0.6,taper:0.55,needle:0.08,side:0.45,
    aspect:1.15,rise:6.4,arch:0.3,bow:0,sweep:0.75,core:0.7,reach:0.6,lively:0.6,link:0,flick:0,size:0.93,vary:0.11,wedge:1,level:1,calm:0.75,grade:1},
};
export const STYLE_IDS=Object.keys(STYLES);
const POOL=STYLE_IDS.filter(k=>!STYLES[k].apart);       // what a seed may draw: fixed, so a number stays the same person

/** A writer from one number: the same seed is always the same person. style fixes the 书风. */
export function makeHand(seed,style){
  const r=rng(seed),pick=POOL[Math.floor(r()*POOL.length)],other=POOL[Math.floor(r()*POOL.length)],share=r()*0.28;
  const id=STYLES[style]?style:pick,mix=STYLES[id].apart?share*0.3:share,A={...BASE,...STYLES[id]},B={...BASE,...STYLES[other]},h={};
  for(const k in BASE)h[k]=lerp(A[k],B[k],mix);
  const j=(k,a)=>{h[k]*=1+(r()*2-1)*a};
  j('weight',0.14);j('heng',0.08);j('aspect',0.05);j('rise',0.25);j('core',0.2);j('reach',0.2);j('foot',0.07);j('hook',0.15);j('taper',0.15);j('waist',0.3);j('sweep',0.25);
  h.size*=0.97+r()*0.06;h.lenBias=0.98+r()*0.04;h.bow+=(r()-0.5)*0.3;
  h.lrB=(r()-0.5)*0.4;h.tbB=(r()-0.5)*0.4;h.gapB=(r()-0.5)*0.4;h.stagB=(r()-0.5)*0.4;
  if(A.apart)for(const k of['link','flick','wedge','level'])h[k]=A[k];      // what makes it this script is not blended away
  h.style=id;h.name=STYLES[id].name;h.note=STYLES[id].note;
  h.id=(seed>>>0).toString(16).slice(-4).toUpperCase();
  return h;
}
/** The mood of one writing: the same hand, today a little taller, looser or bolder (同字异形). */
export function mood(h,r,amount){
  const g=()=>(r()+r()-1)*amount,o={...h};
  o.aspect*=1+g()*0.13;o.rise+=g()*2.4;o.core+=g()*0.45;o.reach*=1+g()*0.75;o.weight*=1+g()*0.17;o.sweep*=1+g()*0.6;o.arch+=g()*0.7;o.bow+=g()*0.35;
  o.lrB+=g()*0.5;o.tbB+=g()*0.6;o.gapB+=g()*0.35;o.stagB+=g()*0.55;o.lean+=g()*0.07;o.waist*=1+g()*0.5;o.foot*=1+g()*0.14;o.hook*=1+g()*0.3;o.settle*=1+g()*0.4;
  return o;
}
/** Any hand, also a partial one, filled up with ordinary values. */
export const fullHand=h=>({...BASE,...h});
/* a fountain pen: thin and even, the same posture with less pressure in it */
export const penHand=h=>({...h,weight:4.6+0.10*(h.weight-14),heng:0.9,waist:h.waist*0.4,open:0.5,cut:0,press:0.06,settle:0.18,shoulder:0.08,square:Math.min(0.6,h.square),foot:1.12,side:0.1,dry:0,linkW:3.2});
