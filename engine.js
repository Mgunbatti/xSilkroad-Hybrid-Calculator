/* Ordinary player damage: vSRO 1.188 SR_GameServer (FUN_0040e450 / FUN_0040e830 / FUN_0058e5f0)
 * and docs/DAMAGE_FORMULA.md §§3 and 6.3.
 * Values are percentages except explicitly named direct multipliers/event.
 * No inferred item effects or hidden calibration coefficients.
 */
(function (root) {
  'use strict';
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const f32 = Math.fround;
  const nz = v => v === 0 ? 1 : v;
  const LOW_DAMAGE_THRESHOLD = f32(0.05000000074505806); // 0.05f in SR_GameServer 1.188 (0x00B45F60)
  // Default-skill DB percentages verified against ESTEL_VSRO188 dbo._RefSkill (IDs 2, 40, 70).
  const basicSkills = Object.freeze({spear:117, glaive:117, sword:60, blade:60, bow:84});
  // Multi-shot (mc) per normal attack cycle from ESTEL_VSRO188 dbo._RefSkill:
  // SKILL_CH_SWORD_BASE_01 (ID=2) has mc(2,2) -> 2 swings; Spear (ID=40) and Bow (ID=70) are 1 hit.
  const basicMultiShot = Object.freeze({spear:1, glaive:1, sword:2, blade:2, bow:1});
  function descriptorPercent(s, name) {
    return s.attackMode==='basic' && name==='physical'
      ? (basicSkills[s.weapon] ?? s.basicPercent) : s[name].skillPercent;
  }
  const defaults = () => ({
    attackMode:'basic', weapon:'spear', basicPercent:100,
    level: 3, maxLevel: 3, str: 28, int: 22, attackRate: 37, targetLevel: 1, parry: 100,
    targetRatio: 100,
    lowDamageFloor: true,
    berserk: false,
    hwanBonus: 0,
    physical: {enabled:true, apMode:'displayed', min:24, max:29, skillMin:0, skillMax:0, mastery:3, skillPercent:100,
      defense:7, absorption:1, bonus:0, classBonus:0, partyBonus:0, targetCoefficient:1, event:0, attackerMultiplier:1, targetMultiplier:1},
    magical: {enabled:false, apMode:'displayed', min:0, max:0, skillMin:0, skillMax:0, mastery:0, skillPercent:100,
      defense:10, absorption:1, bonus:0, classBonus:0, partyBonus:0, targetCoefficient:1, event:0, attackerMultiplier:1, targetMultiplier:1}
  });
  function validate(s) {
    const finite = (v, name, min=0, max=Number.MAX_SAFE_INTEGER) => {
      if (!Number.isFinite(v) || v < min || v > max) throw new Error(`${name} must be between ${min} and ${max}.`);
    };
    if(!['basic','active'].includes(s.attackMode)) throw new Error('Select basic attack or active skill.');
    if(!(s.weapon in basicSkills) && s.weapon!=='custom') throw new Error('Select a known weapon or manual descriptor.');
    finite(s.basicPercent,'Manual basic attack percentage');
    for (const k of ['level','maxLevel','targetLevel']) {
      finite(s[k], k, 1, 255);
      if (!Number.isInteger(s[k])) throw new Error(`${k} must be a whole number.`);
    }
    if(s.maxLevel < s.level) throw new Error('Max level reached cannot be below current level.');
    for(const k of ['str','int','attackRate']) finite(s[k], k);
    finite(s.parry,'Parry rate', Number.MIN_VALUE);
    finite(s.targetRatio,'Target ratio',0,255);
    if(!Number.isInteger(s.targetRatio)) throw new Error('Target ratio must be a whole number.');
    if(typeof s.lowDamageFloor !== 'boolean') throw new Error('lowDamageFloor must be boolean.');
    if(typeof s.berserk !== 'boolean') throw new Error('berserk must be boolean.');
    finite(s.hwanBonus,'Berserk bonus');
    for(const name of ['physical','magical']) {
      const c=s[name];
      if(!['displayed','raw'].includes(c.apMode)) throw new Error('AP mode must be displayed or raw.');
      if(typeof c.enabled !== 'boolean') throw new Error(`${name} channel must be enabled or disabled.`);
      for(const k of ['min','max','skillMin','skillMax','mastery','skillPercent','defense','absorption','bonus','targetCoefficient','attackerMultiplier','targetMultiplier']) finite(c[k],`${name} ${k}`);
      finite(c.classBonus,`${name} class bonus`);finite(c.partyBonus,`${name} party bonus`);
      finite(c.event,`${name} event`,-1);
      if(c.mastery>255 || !Number.isInteger(c.mastery)) throw new Error('Mastery must be a whole number from 0 to 255.');
      if(c.min>c.max || c.skillMin>c.skillMax) throw new Error(`${name}: minimum cannot exceed maximum.`);
    }
    return s;
  }
  function balances(s) {
    const q=s.maxLevel-1;
    return {
      physical:clamp(f32((s.str+16+q+q)/((q*7+56)*0.8571428656578064)),0,1.2000000476837158),
      magical:clamp(f32(s.int/((q*5+40)*0.80000001192092896)),0,1.2000000476837158)
    };
  }
  function levelBonus(s) {return clamp(f32((s.level-s.targetLevel)*0.029999999329447746),0,0.30000001192092896);}
  function ratio(s) {return clamp(f32(100*(f32(0.5*s.attackRate/s.parry)+levelBonus(s))),10,90);}
  // Every call models a uniform integer C rand result, inclusive 0..32767.
  function random15(rng) {
    const u=rng();
    if(!Number.isFinite(u) || u<0 || u>=1) throw new Error('Random source must return a number in [0,1).');
    return Math.floor(u*32768);
  }
  function roll(r, rand=()=>random15(Math.random)) {
    const draw=()=> {
      const n=rand();
      if(!Number.isInteger(n) || n<0 || n>32767) throw new Error('rand must return an integer from 0 to 32767.');
      return n;
    };
    const sample=()=>f32(f32(draw()/32767)*100);
    const u=Math.min(100,sample(),sample(),sample());
    const coin=draw()%2;
    return clamp(f32(coin===0?r-u:r+u),0,100);
  }
  // SR_GameServer 1.188 FUN_0040e450 (0x0040E6EB-0x0040E754) & FUN_0040e830 (0x0040EA82-0x0040EB06):
  // After balance, if d < 0.05f * V, replace with 1 + (V*10/100 - 1) * r (physical float, magical int).
  function lowDamageFloor(d, v, name, lowRoll) {
    if (lowRoll === null || lowRoll === undefined) return d;
    if (!(d < LOW_DAMAGE_THRESHOLD * v)) return d;
    const r = clamp(typeof lowRoll === 'function' ? lowRoll() : lowRoll, 0, 1);
    if (name === 'magical') {
      let nMax = Math.trunc(v * 10 / 100);
      if (nMax <= 0) nMax = 1;
      return f32(r * (nMax - 1) + 1);
    }
    let fMax = f32(v * 10 / 100);
    if (!(fMax > 0)) fMax = 1;
    return f32((fMax - 1) * r + 1);
  }
  function channel(s, name, t, critical=false, lowRoll=null) {
    const c=s[name];
    if(!c.enabled) return 0;
    // Raw mode follows §3.2 including the endpoint cap before mastery.
    // Displayed mode follows the user's C-screen mapping directly: AP already
    // includes mastery. Do not reverse it through an extra float conversion.
    const mastery=1+c.mastery/100;
    const basic=s.attackMode==='basic' && name==='physical';
    const skillMin=basic?0:c.skillMin,skillMax=basic?0:c.skillMax;
    const lo=c.apMode==='displayed'?f32(c.min+skillMin*mastery):f32(clamp(f32(c.min+skillMin),0,999999)*mastery);
    const hi=c.apMode==='displayed'?f32(c.max+skillMax*mastery):f32(clamp(f32(c.max+skillMax),0,999999)*mastery);
    const v=f32(lo+(hi-lo)*clamp(t,0,100)/100);
    let d=f32(Math.max(v/(1+c.absorption/100)-c.defense,0));
    d=f32(d*descriptorPercent(s,name)/100);
    // Conditional class-3 and party amounts use d0, before avatar percentage.
    const extra=f32(f32(d*c.classBonus/100)+f32(d*c.partyBonus/100));
    d=f32(d*(1+c.bonus/100));
    d=f32(d+extra);
    d=f32(d*nz(c.targetCoefficient));
    d=f32(d*(1+c.event));
    // SR_GameServer 1.188 ApplyCritical (Formulae.cpp:146-153):
    // flag 0x04 (Berserk/Hwan): h = P(A,189) + 2; physical flag 0x02 (crit): h = h + h.
    let h=1;
    if(s.berserk) h=f32((s.hwanBonus||0)+2);
    if(name==='physical' && critical) h=f32(h+h);
    d=f32(d*h);
    if(s.level>s.targetLevel) d=f32(d*(1+levelBonus(s)));
    d=f32(d*balances(s)[name]);
    if(s.lowDamageFloor && lowRoll!==null && lowRoll!==undefined) d=lowDamageFloor(d,v,name,lowRoll);
    d=f32(d*nz(c.attackerMultiplier));
    d=f32(d*nz(c.targetMultiplier));
    return Math.trunc(clamp(d,0,16777215));
  }
  function downAttackScale(part, percent) {
    if (!percent || percent <= 0) return part;
    if (part * percent > 0xFFFFFFFF) throw new Error('Down-attack DWORD overflow is not supported.');
    return Math.trunc(((part * percent) >>> 0) / 100);
  }
  // SR_GameServer 1.188 FUN_0058e5f0 (0x0058E81D, 0x0058EB73): truncated critical chance & resist.
  function criticalChance(baseCrit, skillCritFlat=0, skillCritPct=0, critResist=0) {
    let c = Math.trunc(Math.max(0, baseCrit));
    c = c + Math.trunc(c * skillCritPct / 100) + Math.trunc(skillCritFlat);
    c = Math.trunc(c / (Math.max(0, critResist) / 100 + 1));
    return clamp(c, 0, 100);
  }
  // SR_GameServer 1.188 FUN_0058e5f0 (0x0058EA95-0x0058EB5D): truncated block chance & ignore.
  function blockChance(targetBlockRate, attackTypeBonus=0, blockIgnore=0) {
    let b = Math.trunc(Math.max(0, targetBlockRate)) + Math.trunc(attackTypeBonus);
    b = Math.trunc(b / (Math.max(0, blockIgnore) / 100 + 1));
    return clamp(b, 0, 100);
  }
  function total(s,p,m) {
    // §6.3: low DWORD product before division by target ratio BYTE.
    const damage=Math.trunc(((p+m)*s.targetRatio >>> 0)/100);
    // Ordinary landed attacks promote a zero FINAL total to one. Do not
    // floor each channel: hybrid damage must sum the truncated cores first.
    return damage===0 && (s.physical.enabled || s.magical.enabled)?1:damage;
  }
  function hitAt(s, physicalT, magicalT, lowRollP=null, lowRollM=null) {
    const physical=channel(s,'physical',physicalT,false,lowRollP);
    const magical=channel(s,'magical',magicalT,false,lowRollM);
    const criticalPhysical=channel(s,'physical',physicalT,true,lowRollP);
    return {physical,magical,criticalPhysical,normal:total(s,physical,magical),critical:total(s,criticalPhysical,magical)};
  }
  function ranges(s) {
    validate(s);
    if (s.lowDamageFloor) {
      const pMin=channel(s,'physical',0,false,0), mMin=channel(s,'magical',0,false,0);
      const cpMin=channel(s,'physical',0,true,0);
      const pMax=Math.max(channel(s,'physical',0,false,1),channel(s,'physical',100,false,1));
      const mMax=Math.max(channel(s,'magical',0,false,1),channel(s,'magical',100,false,1));
      const cpMax=Math.max(channel(s,'physical',0,true,1),channel(s,'physical',100,true,1));
      if((cpMax+mMax)*s.targetRatio>0xFFFFFFFF)
        throw new Error('Exact ranges with target-ratio DWORD overflow are not supported.');
      return {
        normal:{min:total(s,pMin,mMin),max:total(s,pMax,mMax)},
        critical:{min:total(s,cpMin,mMin),max:total(s,cpMax,mMax)}
      };
    }
    // Standard UI uses neutral target ratio. Non-neutral wrap can be non-monotone.
    const max=hitAt(s,100,100), min=hitAt(s,0,0);
    if((channel(s,'physical',100,true)+channel(s,'magical',100))*s.targetRatio>0xFFFFFFFF)
      throw new Error('Exact ranges with target-ratio DWORD overflow are not supported.');
    return {normal:{min:min.normal,max:max.normal},critical:{min:min.critical,max:max.critical}};
  }
  function sample(s,rng=Math.random) {
    const r=ratio(s),rand=()=>random15(rng);
    const lazyRoll=s.lowDamageFloor?()=>rand()/32767:null;
    return hitAt(s,s.physical.enabled?roll(r,rand):0,s.magical.enabled?roll(r,rand):0,lazyRoll,lazyRoll);
  }
  // Deterministic 40-bin exact quadrature over U = min(U1, U2, U3) on [0, 100]:
  // P(a <= U < b) = (1 - a/100)^3 - (1 - b/100)^3; t = clamp(R +/- U, 0, 100).
  function expectedChannel(s, name, critical, r) {
    if (!s[name].enabled) return 0;
    const bins = 40;
    let acc = 0;
    for (let i = 0; i < bins; i++) {
      const a = i * (100 / bins), b = (i + 1) * (100 / bins), mid = (a + b) / 2;
      const w = Math.pow(1 - a / 100, 3) - Math.pow(1 - b / 100, 3);
      const tLo = clamp(f32(r - mid), 0, 100);
      const tHi = clamp(f32(r + mid), 0, 100);
      const vLo = s.lowDamageFloor
        ? (channel(s, name, tLo, critical, 0) + channel(s, name, tLo, critical, 1)) / 2
        : channel(s, name, tLo, critical, null);
      const vHi = s.lowDamageFloor
        ? (channel(s, name, tHi, critical, 0) + channel(s, name, tHi, critical, 1)) / 2
        : channel(s, name, tHi, critical, null);
      acc += w * 0.5 * (vLo + vHi);
    }
    return acc;
  }
  function expected(s, opts={}) {
    validate(s);
    const r = ratio(s);
    const p = expectedChannel(s, 'physical', false, r);
    const cp = expectedChannel(s, 'physical', true, r);
    const m = expectedChannel(s, 'magical', false, r);
    const scale = s.targetRatio / 100;
    const anyEnabled = s.physical.enabled || s.magical.enabled;
    const normal = anyEnabled ? Math.max(1, (p + m) * scale) : 0;
    const critical = anyEnabled ? Math.max(1, (cp + m) * scale) : 0;
    const crit = s.physical.enabled ? clamp(opts.critChance ?? 0, 0, 100) : 0;
    const blk = clamp(opts.blockChance ?? 0, 0, 100);
    const effective = (1 - blk / 100) * ((1 - crit / 100) * normal + (crit / 100) * critical);
    return { ratio: r, normal, critical, critChance: crit, blockChance: blk, effective };
  }
  function simulate(s,count=10000,rng=Math.random) {
    validate(s);
    if(!Number.isInteger(count)||count<1||count>1000000) throw new Error('Hit count must be between 1 and 1,000,000.');
    const histogram=new Map(); let sum=0,criticalSum=0,min=Infinity,max=-Infinity;
    for(let i=0;i<count;i++) {
      const h=sample(s,rng); sum+=h.normal; criticalSum+=h.critical;
      min=Math.min(min,h.normal);max=Math.max(max,h.normal);
      histogram.set(h.normal,(histogram.get(h.normal)||0)+1);
    }
    return {count,average:sum/count,criticalAverage:criticalSum/count,min,max,histogram:[...histogram].sort((a,b)=>a[0]-b[0])};
  }
  function seeded(seed=1) {
    return ()=>{ seed=(seed+0x6D2B79F5)|0; let t=Math.imul(seed^(seed>>>15),1|seed);
      t^=t+Math.imul(t^(t>>>7),61|t);return ((t^(t>>>14))>>>0)/4294967296; };
  }
  const api={
    basicSkills,basicMultiShot,descriptorPercent,defaults,validate,balances,levelBonus,ratio,
    roll,lowDamageFloor,channel,downAttackScale,criticalChance,blockChance,total,hitAt,ranges,
    expected,sample,simulate,seeded
  };
  if(typeof module==='object' && module.exports) module.exports=api;
  else root.DamageEngine=api;
})(globalThis);
