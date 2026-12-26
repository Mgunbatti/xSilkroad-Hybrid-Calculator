const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const C=require('../skill-catalog.js');
const H=require('../hybrid-engine.js');
const data=require('../data/chinese-skills-vsro.json');

test('Lv100 starter loadout comes from vSRO skill descriptor rows',()=>{
 const bow=C.select(data,'SKILL_CH_BOW_POWER_D',100);
 const fire=C.select(data,'SKILL_CH_FIRE_GIGONGTA_E',100);
 const nuke=C.select(data,'SKILL_CH_FIRE_GIGONGSUL_F',100);
 assert.deepEqual([bow.skillLevel,bow.requiredMasteryLevel,bow.primaryDamagePercent,bow.powerMin,bow.powerMax],[2,100,350,772,1045]);
 assert.deepEqual([fire.skillLevel,fire.requiredMasteryLevel,fire.primaryDamagePercent,fire.powerMin,fire.powerMax],[2,100,100,912,1520]);
 assert.deepEqual([nuke.skillLevel,nuke.requiredMasteryLevel,nuke.primaryDamagePercent,nuke.secondaryPercent],[3,100,330,110]);
 assert.equal(C.select(data,'SKILL_CH_BOW_POWER_D',99).skillLevel,1);
 assert.equal(C.select(data,'SKILL_CH_FIRE_GIGONGTA_E',99).skillLevel,1);
 assert.equal(C.select(data,'SKILL_CH_FIRE_GIGONGSUL_F',99).skillLevel,2);
});

test('all 3 attack and matching imbue combinations produce nonempty demo ranges',()=>{
 const bow=C.select(data,'SKILL_CH_BOW_POWER_D',100);
 const fire=C.select(data,'SKILL_CH_FIRE_GIGONGTA_E',100);
 const nuke=C.select(data,'SKILL_CH_FIRE_GIGONGSUL_F',100);
 const s=H.defaults();
 Object.assign(s,{level:100,maxLevelReached:100,unspentPoints:0,allocatedSTR:297,bonusSTR:26,bonusINT:56});
 Object.assign(s.weapon,{key:'bow',apMode:'displayed',physicalMin:3012,physicalMax:3012,magicalMin:2638,magicalMax:2638,basicPercent:84});
 s.masteries={physical:100,imbue:100,nuke:100};
 Object.assign(s.physicalSkill,{enabled:true,min:bow.powerMin,max:bow.powerMax,rate:bow.primaryDamagePercent});
 Object.assign(s.imbue,{enabled:true,min:fire.powerMin,max:fire.powerMax,rate:fire.primaryDamagePercent,mode:'attack'});
 Object.assign(s.nuke,{enabled:true,min:nuke.powerMin,max:nuke.powerMax,rate:nuke.primaryDamagePercent,secondaryPercent:nuke.secondaryPercent});
 const calc=H.calculate(s);
 assert.deepEqual([calc.stats.STR,calc.stats.INT],[442,175]);
 for(const key of ['normal','normalImbue','physicalSkill','physicalSkillImbue','nuke','nukeImbue']){
  assert.ok(calc[key]?.normal?.max>0,key+' should render on startup');
 }
 assert.ok(calc.normalImbue.normal.max>calc.normal.normal.max);
 assert.ok(calc.physicalSkillImbue.normal.max>calc.physicalSkill.normal.max);
 assert.ok(calc.nukeImbue.normal.max>calc.nuke.normal.max);
 assert.deepEqual(calc.nukeImbue.critical,calc.nukeImbue.normal);
});

test('damage cards are ordered in adjacent comparison pairs',()=>{
 const app=readFileSync(join(__dirname,'../hybrid-app.js'),'utf8');
 const html=readFileSync(join(__dirname,'../index.html'),'utf8');
 const css=readFileSync(join(__dirname,'../hybrid.css'),'utf8');
 assert.match(app,/\['normal','normal'\],\['normalImbue','normalImbue'\]/);
 assert.match(app,/\['physicalSkill','physicalSkill'\],\['physicalSkillImbue','physicalSkillImbue'\]/);
 assert.match(app,/\['nuke','nuke'\],\['nukeImbue','nukeImbue'\]/);
 assert.match(css,/\.quick-results\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(html,/<option value="bow" selected[^>]*>/);
 assert.match(html,/<option value="vsro" selected[^>]*>/);
 assert.match(html,/id="strPoints"[^>]*value="237"/);
 assert.match(html,/id="bonusSTR"[^>]*value="0"/);
 assert.match(html,/id="bonusINT"[^>]*value="0"/);
 assert.match(app,/starterSeries=\{/);
});

test('automatic attack power: plain weapon by level, matching the published Lv80 bow example',()=>{
 const W=require('../weapon-data.js');
 for(const type of ['sword','blade','spear','glaive','bow']){
  assert.equal(W.rows[type].length,24);
  assert.equal(W.best(type,1).requiredLevel,1);
  assert.equal(W.best(type,71).requiredLevel,68);
  assert.equal(W.best(type,120).requiredLevel,W.maxLevel);
 }
 assert.equal(W.best('bow',0),null);
 const {requiredLevel,code,...bow}=W.best('bow',80);
 assert.equal(code,'ITEM_CH_BOW_08_C');
 // Lv74 target, no blue stats, average skill + fire imbue.
 for(const [str,hp,skill,withImbue] of [[237,16060,4573,5842],[211,14817,4185,5883],[158,12284,3446,6144],[119,10420,2946,6486],[0,4732,1652,8313]]){
  const s=H.defaults();
  Object.assign(s,{level:80,maxLevelReached:80,unspentPoints:0,allocatedSTR:str,bonusSTR:0,bonusINT:0});
  Object.assign(s.weapon,{key:'bow',apMode:'tooltip'},bow);
  s.masteries={physical:80,imbue:80,nuke:80};s.imbue.mode='secondary';
  for(const [k,group] of [['physicalSkill','SKILL_CH_BOW_POWER_C'],['imbue','SKILL_CH_FIRE_GIGONGTA_D']]){
   const c=C.select(data,group,80);
   Object.assign(s[k],{enabled:true,min:c.powerMin,max:c.powerMax,rate:c.primaryDamagePercent,secondaryPercent:c.secondaryPercent});
  }
  Object.assign(s.target,{level:74,physicalDefense:667,magicalDefense:1067,physicalAbsorption:74,magicalAbsorption:74});
  const r=H.calculate(s);
  assert.deepEqual([r.stats.HP,Math.round(r.physicalSkill.expected.normal),Math.round(r.physicalSkillImbue.expected.normal)],[hp,skill,withImbue]);
 }
});
test('monster database fills the target',()=>{
 const M=require('../monster-data.js');
 const all=[...M.field,...M.unique];
 assert.equal(new Set(all.map(m=>m.name)).size,all.length);
 for(const m of all)assert.ok(m.level>=1&&m.level<=80&&m.physicalDefense>0&&m.magicalDefense>0,m.name);
 assert.deepEqual(M.get('Thief'),{name:'Thief',level:74,physicalDefense:667,magicalDefense:1067,physicalAbsorption:74,magicalAbsorption:74});
 assert.deepEqual([M.forLevel(1).name,M.forLevel(20).name,M.forLevel(80).name],['Mangyang','Tiger','Thief']);
 assert.equal(M.unique.length,4);
});
