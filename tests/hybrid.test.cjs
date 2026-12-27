const {test}=require('node:test');
const assert=require('node:assert/strict');
const H=require('../hybrid-engine.js');
const D=require('../engine.js');

function fixture(){
 const s=H.defaults();
 Object.assign(s,{level:52,maxLevelReached:52,allocatedSTR:153,bonusSTR:77,bonusINT:77});
 Object.assign(s.weapon,{key:'spear',apMode:'displayed',physicalMin:1315,physicalMax:1568,magicalMin:1041,magicalMax:1207});
 s.masteries={physical:52,imbue:52,nuke:40};
 Object.assign(s.imbue,{enabled:true,min:187,max:312,mode:'attack'});
 Object.assign(s.physicalSkill,{enabled:true,min:574,max:777,rate:350,secondaryPercent:350});
 Object.assign(s.nuke,{enabled:true,min:123,max:205,rate:250});
 return s;
}
function core(s){
 const d=D.defaults(),st=H.stats(s),ap=H.attackPower(s,st);
 Object.assign(d,{level:s.level,maxLevel:s.maxLevelReached,str:st.STR,int:st.INT,weapon:s.weapon.key,targetLevel:s.target.level,lowDamageFloor:s.lowDamageFloor});
 Object.assign(d.physical,{min:ap.physical[0],max:ap.physical[1],mastery:s.masteries.physical,defense:s.target.physicalDefense,absorption:s.target.physicalAbsorption});
 Object.assign(d.magical,{apMode:'raw',min:ap.magical[0],max:ap.magical[1],defense:s.target.magicalDefense,absorption:s.target.magicalAbsorption});
 return d;
}

test('blank defaults never calculate demo equipment or enabled skills; default imbue mode is vSRO secondary',()=>{
 const s=H.defaults(),r=H.calculate(s);
 assert.equal(s.imbue.mode,'secondary');
 assert.equal(s.lowDamageFloor,true);
 assert.equal(s.bonusSTR,0);assert.equal(s.bonusINT,0);assert.equal(r.ap,null);
 for(const k of ['normal','normalImbue','physicalSkill','physicalSkillImbue','nuke'])assert.equal(r[k],null);
 s.weapon.physicalMin=50;assert.doesNotThrow(()=>H.calculate(s));
});

test('five independent outputs; learned masteries map onto correct AP sources',()=>{
 const s=fixture(),r=H.calculate(s),d=core(s);
 assert.deepEqual([r.stats.STR,r.stats.INT],[301,148]);
 assert.deepEqual({normal:r.normal.normal,critical:r.normal.critical},D.ranges(d));
 d.attackMode='active';Object.assign(d.physical,{skillMin:574,skillMax:777,skillPercent:350});
 assert.deepEqual({normal:r.physicalSkill.normal,critical:r.physicalSkill.critical},D.ranges(d));
 d.physical.enabled=false;Object.assign(d.magical,{enabled:true,skillMin:123,skillMax:205,skillPercent:250,mastery:40});
 assert.deepEqual({normal:r.nuke.normal,critical:r.nuke.critical},D.ranges(d));
 assert.deepEqual(r.nuke.normal,r.nuke.critical);
 Object.assign(d.physical,{enabled:true});Object.assign(d.magical,{skillMin:187,skillMax:312,skillPercent:350,mastery:52});
 assert.deepEqual({normal:r.physicalSkillImbue.normal,critical:r.physicalSkillImbue.critical},D.ranges(d));
});

test('normal descriptors affect normal+imbue only; Bicheon sword/blade has mc=2/2 (2 hits)',()=>{
 const s=fixture(),before=H.calculate(s);
 for(const [key,rate] of Object.entries(D.basicSkills)){
  s.weapon.key=key;const r=H.calculate(s),d=core(s);
  const hits=D.basicMultiShot[key];
  assert.equal(D.descriptorPercent(d,'physical'),rate);
  assert.equal(r.normal.hitCount,hits);
  assert.deepEqual({normal:r.normal.perHit[0].normal,critical:r.normal.perHit[0].critical},D.ranges(d));
  assert.equal(r.normal.normal.max,D.ranges(d).normal.max*hits);
  assert.deepEqual(r.physicalSkill.normal,before.physicalSkill.normal);
  assert.deepEqual(r.nuke.normal,before.nuke.normal);
  assert.deepEqual(r.physicalSkillImbue.normal,before.physicalSkillImbue.normal);
  Object.assign(d.magical,{enabled:true,skillMin:187,skillMax:312,mastery:52,skillPercent:rate});
  assert.deepEqual({normal:r.normalImbue.perHit[0].normal,critical:r.normalImbue.perHit[0].critical},D.ranges(d));
 }
});

test('tooltip mode applies weapon mastery (1 + physicalMastery/100) to weapon physical AP',()=>{
 const s=H.defaults();
 Object.assign(s,{level:100,maxLevelReached:100,allocatedSTR:297,bonusSTR:0,bonusINT:0});
 s.masteries={physical:100,imbue:100,nuke:100};
 Object.assign(s.weapon,{
  key:'spear',apMode:'tooltip',
  physicalMin:1000,physicalMax:1200,magicalMin:800,magicalMax:1000,
  physicalReinforceMin:50,physicalReinforceMax:60,magicalReinforceMin:50,magicalReinforceMax:60
 });
 const r100=H.calculate(s);
 // Raw physicalMin = 1000 + 416*0.5 = 1208 -> displayed C-screen with M100 = 2416
 assert.equal(r100.ap.physical[0],2416);
 s.masteries.physical=0;
 const r0=H.calculate(s);
 assert.equal(r0.ap.physical[0],1208);
 // Mastery 100 must roughly double normal attack damage in tooltip mode!
 assert.ok(r100.normal.normal.max > r0.normal.normal.max * 1.95);
 // Displayed mode never double-masters C-screen AP
 const disp=fixture();
 const dA=H.calculate(disp);
 disp.masteries.physical=20;
 const dB=H.calculate(disp);
 assert.deepEqual(dA.normal.normal,dB.normal.normal);
 assert.notDeepEqual(dA.physicalSkill.normal,dB.physicalSkill.normal);
});

test('vSRO 1.188 secondary imbue uses secondaryMastery (<=90 uses primary mastery) and +0x10 scaling',()=>{
 const s=fixture();
 s.imbue.mode='secondary';
 s.masteries={physical:80,imbue:20,nuke:40};
 s.level=80;s.maxLevelReached=80;
 const rLowImbue=H.calculate(s);
 s.masteries.imbue=80;
 const rSameImbue=H.calculate(s);
 // Because primaryMastery (80) <= 90, FUN_0058e5f0 passes primaryMastery (80) to imbue!
 assert.deepEqual(rLowImbue.normalImbue.normal,rSameImbue.normalImbue.normal);
 assert.deepEqual(rLowImbue.physicalSkillImbue.normal,rSameImbue.physicalSkillImbue.normal);
 for(const [p,m,result] of [[52,20,52],[52,100,52],[90,100,90],[91,52,90],[100,110,110]])
  assert.equal(H.secondaryMastery(p,m),result);
});

test('vSRO 1.188 Devil Spirit (hpna/mpna) does NOT multiply flat extraHP/cheolsamHP; level-down keeps maxLevelReached stats',()=>{
 const s=H.defaults();
 Object.assign(s,{level:100,maxLevelReached:100,allocatedSTR:297,extraHP:5000,extraMP:2000,devilRate:20});
 s.passives.cheolsamHP=3800;
 s.passives.forceMP=3800;
 const withFlat=H.stats(s);
 const noFlat=H.stats({...s,extraHP:0,extraMP:0,passives:{...s.passives,cheolsamHP:0,forceMP:0}});
 // Adding 8800 flat HP with 20% Devil must add EXACTLY 8800 (not 8800 * 1.2 = 10560)!
 assert.equal(withFlat.HP - noFlat.HP, 8800);
 assert.equal(withFlat.MP - noFlat.MP, 5800);

 // Level-down: maxLevelReached=100, current level=80 -> STR/INT & stat points stay at Lv100, 1.02^(L-1) uses Lv80
 const delevel=H.stats({...s,level:80,maxLevelReached:100,extraHP:0,devilRate:0,passives:{...s.passives,cheolsamHP:0}});
 const lv100=H.stats({...s,level:100,maxLevelReached:100,extraHP:0,devilRate:0,passives:{...s.passives,cheolsamHP:0}});
 assert.equal(delevel.STR,lv100.STR);
 assert.equal(delevel.INT,lv100.INT);
 assert.equal(delevel.totalPoints,297);
 assert.ok(delevel.HP < lv100.HP);

 // Snow Shield EHP = trunc(min(HP / (1 - a), HP + MP / 1.5)): absorbing one point of damage costs 1.5 MP
 const snow=H.stats({...s,passives:{...s.passives,snowShieldPct:60}});
 assert.equal(snow.effectiveHP,Math.trunc(Math.min(snow.HP/0.4,snow.HP+snow.MP/1.5)));
 assert.ok(snow.effectiveHP > snow.HP);
});

test('multi-hit chain skills deduplicate levels and sum all hits (including mc multiShot)',()=>{
 const C=require('../skill-catalog.js');
 const vsro=require('../data/chinese-skills-vsro.json');
 // SKILL_CH_SWORD_CHAIN_A has 9 skill levels, 3 chain hits each (27 rows in JSON -> 9 unique levels!)
 const levels=C.availableLevels(vsro,'SKILL_CH_SWORD_CHAIN_A',100);
 assert.equal(levels.length,9);
 const chain1=C.select(vsro,'SKILL_CH_SWORD_CHAIN_A',100,1);
 assert.equal(chain1.hitCount,3);
 assert.deepEqual(chain1.hits.map(h=>h.primaryDamagePercent),[30,53,120]);
 assert.equal(chain1.totalPrimaryPercent,203);

 // SKILL_CH_BOW_CHAIN_B has mc=2/3 -> 3 hits!
 const bow3=C.select(vsro,'SKILL_CH_BOW_CHAIN_B',100,1);
 assert.equal(bow3.hitCount,3);

 // Multi-hit calculation in HybridEngine sums all 3 hits
 const s=fixture();
 s.weapon.key='sword';
 s.physicalSkill={
  enabled:true,min:chain1.powerMin,max:chain1.powerMax,rate:chain1.primaryDamagePercent,
  secondaryPercent:chain1.secondaryPercent,
  hits:chain1.hits.map(h=>({min:h.powerMin,max:h.powerMax,rate:h.primaryDamagePercent,secondaryPercent:h.secondaryPercent}))
 };
 const res=H.calculate(s);
 assert.equal(res.physicalSkill.hitCount,3);
 assert.equal(res.physicalSkill.normal.max,res.physicalSkill.perHit.reduce((a,x)=>a+x.normal.max,0));
});

test('Berserk, Down Attack, Passives/Buffs and Scrolls apply accurately',()=>{
 const s=fixture();
 const base=H.calculate(s);
 // Berserk x2
 s.combat.berserk=true;
 const zerk=H.calculate(s);
 assert.ok(zerk.normal.normal.max >= base.normal.normal.max * 2);
 s.combat.berserk=false;

 // Down Attack 150% scales primary and imbue
 s.physicalSkill.downAttackPercent=150;
 s.combat.targetDown=true;
 const down=H.calculate(s);
 assert.equal(down.physicalSkill.normal.max,D.downAttackScale(base.physicalSkill.normal.max,150));
 s.combat.targetDown=false;

 // Target Absorb Scroll 20% reduces damage by ~20%
 s.combat.targetAbsorbScrollPct=20;
 const absorbed=H.calculate(s);
 assert.ok(absorbed.normal.normal.max < base.normal.normal.max * 0.82);
 assert.ok(absorbed.normal.normal.max > base.normal.normal.max * 0.78);
});

test('Manyang live arrays retain candid endpoint discrepancies and critical sample',()=>{
 const s=fixture(),r=H.calculate(s);
 const off=[2655,2783,2721,2667,2729,2709,2783,2500,2783];
 const on=[4954,4666,4697,4658,4954,4717,4612,4954];
 assert.equal(r.normal.normal.max,2782);assert.equal(r.normalImbue.normal.max,4952);
 assert.equal(r.normalImbue.normal.max-r.normal.normal.max,2170);
 assert.equal(r.normal.normal.max-Math.max(...off),-1);
 assert.equal(r.normalImbue.normal.max-Math.max(...on),-2);
 assert.equal(r.normalImbue.critical.max,7734);
 assert.ok(7186>=r.normalImbue.critical.min && 7186<=r.normalImbue.critical.max);
});

test('vSRO passives catalogue matches verified ESTEL_VSRO188 tiers',()=>{
 const C=require('../skill-catalog.js');
 const passives=require('../data/chinese-passives-buffs-vsro.json');
 assert.equal(C.selectPassive(passives,'cheolsamHP',80).value,2079);
 assert.equal(C.selectPassive(passives,'cheolsamHP',100).value,3800);
 assert.equal(C.selectPassive(passives,'firePassivePhyPct',100).value,10);
 assert.equal(C.selectPassive(passives,'coldSnowShieldPct',100).value,60);
 assert.equal(C.selectPassive(passives,'bowPassiveHitRate',100).value,35);
});
