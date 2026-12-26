'use strict';
const H=globalThis.HybridEngine;
const $=id=>document.getElementById(id);
const I=globalThis.SilkroadI18n, t=(key,params)=>I.t(key,params);
const fmt=n=>I.number(n);
const defaults=H.defaults();

/* Database-backed selectors; the optional manual fields remain available. */
let skillDatabase=null;
let passiveDatabase=null;
let catalogueFailed=false;
const kindFor={physicalSkill:'physical',imbue:'imbue',nuke:'nuke'};
const skillNames=globalThis.SilkroadSkillNames;
function skillLabel(g){
 return skillNames.label(skillDatabase?.groups[g]?.nameKey,g,I.locale,t);
}
const starterSeries={
 physicalSkill:'SKILL_CH_BOW_POWER_D',
 imbue:'SKILL_CH_FIRE_GIGONGTA_E',
 nuke:'SKILL_CH_FIRE_GIGONGSUL_F'
};
let applyStarterSkills=true;
const autoSeries={physicalSkill:true,imbue:true,nuke:true};
function pickEligibleFamilyGroup(k,preferred){
 const all=listFor(k);
 if(all.some(x=>x.group===preferred))return preferred;
 const parent=preferred.slice(0,preferred.lastIndexOf('_')+1);
 const books=all.filter(x=>x.group.startsWith(parent));
 if(!books.length){
  if(k!=='physicalSkill'||!all.length)return '';
  return all.sort((a,b)=>
    b.max.requiredMasteryLevel-a.max.requiredMasteryLevel ||
    b.max.skillLevel-a.max.skillLevel)[0].group;
 }
 return books.sort((a,b)=>
   b.max.requiredMasteryLevel-a.max.requiredMasteryLevel ||
   b.max.skillLevel-a.max.skillLevel)[0].group;
}
function selectStarterSkills(){
 if(!skillDatabase)return;
 // Rebuild the lists first: the new weapon's skills are not options yet.
 refreshSkillSelectors();
 for(const [k,preferred] of Object.entries(starterSeries)){
  if(!autoSeries[k])continue;
  const selection=pickEligibleFamilyGroup(k,preferred);
  if(selection)$(k+'-group').value=selection;
 }
 refreshSkillSelectors();
}

function masterFor(k){return Number($('mastery-'+({physicalSkill:'physical',imbue:'imbue',nuke:'nuke'}[k])).value);}
function listFor(k){
 const family=k==='physicalSkill'?({sword:'SWORD',blade:'SWORD',spear:'SPEAR',glaive:'SPEAR',bow:'BOW'}[$('weapon').value]):null;
 const C=globalThis.SilkroadSkillCatalog;
 const regular=C.groups(skillDatabase,kindFor[k],family,masterFor(k));
 if(k!=='nuke')return regular;
 return [...regular,...C.groups(skillDatabase,'magical',null,masterFor(k))]
   .sort((a,b)=>a.group.localeCompare(b.group));
}
function option(value,label){const o=document.createElement('option');o.value=value;o.textContent=label;return o;}
function refreshSkillSelectors(){
 if(!skillDatabase)return;
 const C=globalThis.SilkroadSkillCatalog;
 for(const k of Object.keys(kindFor)){
  const select=$(k+'-group'),previous=select.value;
  const choices=listFor(k);
  select.replaceChildren(option('',t('manual')),...choices.map(x=>option(x.group,skillLabel(x.group))));
  const stillAvailable=choices.some(c=>c.group===previous);
  if(stillAvailable)select.value=previous;
  else if(previous) {
   const fallback=pickEligibleFamilyGroup(k,previous);
   if(fallback)select.value=fallback;
   else for(const field of ['min','max','rate'])$(k+'-'+field).value='';
  }
  const lvl=$(k+'-skillLevel'),old=lvl.value;
  lvl.replaceChildren(option('',t('auto')));
  const group=select.value;
  if(group){
   // Deduplicated learned skill levels; multi-hit chains show hit count cleanly.
   const summaries=C.levelSummary(skillDatabase,group,masterFor(k));
   for(const rec of summaries){
    const label=rec.hitCount>1
     ? t('skillLevelHits',{level:fmt(rec.skillLevel),mastery:fmt(rec.requiredMasteryLevel),hits:fmt(rec.hitCount)})
     : t('skillLevel',{level:fmt(rec.skillLevel),mastery:fmt(rec.requiredMasteryLevel)});
    lvl.append(option(String(rec.skillLevel),label));
   }
   if(summaries.some(rec=>String(rec.skillLevel)===old))lvl.value=old;
  }
  const row=selectedSkill(k);
  const autoNote=$(k+'-auto-note');
  $(k+'-fields').hidden=Boolean(row);
  lvl.parentElement.hidden=!group;
  autoNote.hidden=!row;
  if(row){
   $(k+'-min').value=String(row.powerMin);
   $(k+'-max').value=String(row.powerMax);
   $(k+'-rate').value=String(row.primaryDamagePercent);
   autoNote.textContent=row.hitCount>1
    ? t('loadedHits',{level:fmt(row.skillLevel),hits:fmt(row.hitCount),total:fmt(row.totalPrimaryPercent)})
    : t('loaded',{level:fmt(row.skillLevel)});
  }
 }
}
function selectedSkill(k){
 if(!skillDatabase)return null;
 return globalThis.SilkroadSkillCatalog.select(skillDatabase,$(k+'-group').value,masterFor(k),$(k+'-skillLevel').value||null);
}
const skillProfiles={};
const profileSources={
 original:'data/chinese-skills.json',
 vsro:'data/chinese-skills-vsro.json'
};
async function loadPassives(){
 try{
  const res=await fetch('data/chinese-passives-buffs-vsro.json');
  if(!res.ok)return;
  const data=await res.json();
  if(data&&data.schemaVersion===1&&data.passives){
   passiveDatabase=data;
   update();
  }
 }catch(_){/* Optional enhancement; manual fields still work. */}
}
async function loadSkillProfile(which,sequence){
 if(!Object.prototype.hasOwnProperty.call(profileSources,which))
   throw new Error('Unknown skill data profile.');
 if(!skillProfiles[which]){
  const response=await fetch(profileSources[which]);
  if(!response.ok)throw new Error('Skill catalogue HTTP '+response.status);
  const data=await response.json();
  if(data.schemaVersion!==1||!data.groups)throw new Error('Invalid skill catalogue');
  skillProfiles[which]=data;
 }
 if(sequence!==profileLoadSequence)return;
 skillDatabase=skillProfiles[which];catalogueFailed=false;
 refreshSkillSelectors();
 if(applyStarterSkills){
  selectStarterSkills();
  applyStarterSkills=false;
 }
 update();
}
let profileLoadSequence=0;
function switchSkillProfile(){
 const selected=$('skillProfile').value,sequence=++profileLoadSequence;
 skillDatabase=null;catalogueFailed=false;
 loadSkillProfile(selected,sequence).catch(err=>{
  if(sequence!==profileLoadSequence)return;
  catalogueFailed=true;
  const e=$('error');e.hidden=false;
  e.textContent=t('catalogError');
 });
}
loadPassives();
switchSkillProfile();

function field(parent,id,label,value,min=0,step='any'){
  const wrap=document.createElement('div');wrap.className='field';
  const lab=document.createElement('label');lab.htmlFor=id;lab.dataset.i18n=label;lab.textContent=t(label);
  const input=document.createElement('input');
  Object.assign(input,{id,type:'number',value:value===null?'':String(value),min:String(min),step,required:true});
  wrap.append(lab,input);parent.append(wrap);
}
for (const [key,label] of [
 ['physicalMin','physicalMin'],['physicalMax','physicalMax'],
 ['magicalMin','magicalMin'],['magicalMax','magicalMax']
]) field($('weapon-fields'),key,label,0);
for (const [key,label] of [
 ['physicalReinforceMin','physicalReinforceMin'],['physicalReinforceMax','physicalReinforceMax'],
 ['magicalReinforceMin','magicalReinforceMin'],['magicalReinforceMax','magicalReinforceMax']
]) field($('reinforcement-fields'),key,label,defaults.weapon[key]);
for (const [key] of [['physicalSkill'],['imbue'],['nuke']]) {
 const x=defaults[key];
 for(const [fieldName,caption] of [['min','skillMin'],['max','skillMax'],['rate','skillRate']])
   field($(key+'-fields'),key+'-'+fieldName,caption,x[fieldName],0,'any');
}
/* Target: a monster from the database, or the visitor's own values. */
const M=globalThis.SilkroadMonsters,customTarget='custom';
const monsterFields=['physicalDefense','magicalDefense','physicalAbsorption','magicalAbsorption'];
let autoMonster=true;
const monsterLabel=m=>t('monsterOption',{name:m.name==='Thief'?t('targetName'):m.name,level:fmt(m.level)});
function fillMonsterList(){
 const select=$('monster'),previous=select.value||M.forLevel(Number($('level').value)).name;
 const group=(label,list)=>{
  const g=document.createElement('optgroup');g.label=label;
  g.append(...list.map(m=>option(m.name,monsterLabel(m))));return g;
 };
 const ranges=[];
 for(let from=1;from<=71;from+=10)
  ranges.push(group(t('monsterLevels',{from:fmt(from),to:fmt(from+9)}),M.field.filter(m=>m.level>=from&&m.level<from+10)));
 select.replaceChildren(option(customTarget,t('monsterCustom')),group(t('monsterUniques'),M.unique),...ranges.reverse());
 select.value=previous;
}
/* Copies the chosen monster into the target fields; custom values stay as they are. */
function loadMonster(){
 const m=M.get($('monster').value);
 $('monster-fields').hidden=Boolean(m);
 $('monster-stats').hidden=!m;
 if(!m)return;
 $('targetLevel').value=String(m.level);
 for(const k of monsterFields)$(k).value=String(m[k]);
 $('monster-stats').textContent=t('monsterStats',{pd:fmt(m.physicalDefense),md:fmt(m.magicalDefense),abs:fmt(m.physicalAbsorption)});
}
field($('monster-fields'),'targetLevel','targetLevel',1,1,'1');
for(const key of monsterFields)field($('monster-fields'),key,key,0);
fillMonsterList();loadMonster();
for(const [key,label,value] of [
 ['physicalBonus','physicalBonus',0],['magicalBonus','magicalBonus',0],
 ['attackRate','attackRateField',100],['targetParry','targetParryField',100],
 ['critRate','critRateField',0],['targetCritResist','targetCritResistField',0],
 ['targetBlockRate','targetBlockRateField',0],['blockIgnore','blockIgnoreField',0]
]) field($('target-fields'),key,label,value,key==='targetParry'?1:0);
for(const [key,label] of [
 ['physical','physicalMastery'],['imbue','imbueMastery'],['nuke','nukeMastery']
]) field($('mastery-fields'),'mastery-'+key,label,Number($('level').value),0,'1');

const ids=[...document.querySelectorAll('#hybrid-form input, #hybrid-form select')].map(e=>e.id);
const initialValues=Object.fromEntries(ids.map(id=>[id,$(id).type==='checkbox'?$(id).checked:$(id).value]));

function statLevelForPoints(){
 const lv=Number($('level').value)||1;
 const maxLv=Number($('maxLevelReached').value)||lv;
 return Math.max(lv,maxLv);
}
function usable(){
 const total=Math.max(0,(statLevelForPoints()-1)*3);
 const unspent=Math.min(total,Math.max(0,Number($('unspentPoints').value)||0));
 return Math.max(0,total-unspent);
}
function syncPoints(rescale=false){
 const n=usable(), slider=$('strPoints');
 const prior=Number(slider.value);
 let next=prior;
 if(rescale && previousUsable>0) next=Math.round(prior/previousUsable*n);
 slider.max=String(n);slider.value=String(Math.max(0,Math.min(n,next)));
 previousUsable=n;
 $('available-note').textContent=t('available',{available:fmt(n),total:fmt((statLevelForPoints()-1)*3)});
 $('str-alloc').textContent=t('strAllocation',{points:fmt(slider.value)});
 $('int-alloc').textContent=t('intAllocation',{points:fmt(n-Number(slider.value))});
}
function passiveVal(key,mastery){
 const C=globalThis.SilkroadSkillCatalog;
 const hit=C.selectPassive(passiveDatabase,key,Math.trunc(Number(mastery)||0));
 return hit?hit.value:0;
}
function refreshPassiveBadges(){
 const pm=Number($('mastery-physical').value)||0;
 const im=Number($('mastery-imbue').value)||0;
 const nm=Number($('mastery-nuke').value)||0;
 const lv=Number($('level').value)||0;
 const cHP=passiveVal('cheolsamHP',pm||lv);
 const fMP=passiveVal('forceMP',nm||lv);
 const fPhy=passiveVal('firePassivePhyPct',im||lv);
 const fBuf=passiveVal('fireBuffPhyPct',im||lv);
 const lMag=passiveVal('lightningBuffMagPct',nm||im||lv);
 const snow=passiveVal('coldSnowShieldPct',nm||im||lv);
 const bowHR=passiveVal('bowPassiveHitRate',pm||lv);
 $('badge-cheolsam').textContent=cHP?'+'+fmt(cHP)+' HP':'';
 $('badge-forceMP').textContent=fMP?'+'+fmt(fMP)+' MP':'';
 $('badge-fire').textContent=fPhy?'+'+fmt(fPhy)+'%':'';
 $('badge-fireBuff').textContent=fBuf?'+'+fmt(fBuf)+'%':'';
 $('badge-lightning').textContent=lMag?'+'+fmt(lMag)+'%':'';
 $('badge-snowShield').textContent=snow?fmt(snow)+'% MP':'';
 $('badge-bowHR').textContent=bowHR?'+'+fmt(bowHR)+' AR':'';
}
const apFields=['physicalMin','physicalMax','magicalMin','magicalMax'];
const reinforceFields=['physicalReinforceMin','physicalReinforceMax','magicalReinforceMin','magicalReinforceMax'];
function autoWeapon(){
 return globalThis.SilkroadWeapons.best($('weapon').value,Number($('level').value));
}
/* Keep the C-screen fields showing the automatic values, so editing starts from them. */
function showAutoAP(ap){
 const values=[...ap.physical,...ap.magical];
 apFields.forEach((k,i)=>{$(k).value=String(Math.round(values[i]));});
}
function refreshApState(){
 const mode=$('apMode').value,auto=mode==='auto',w=auto?autoWeapon():null;
 $('ap-badge').textContent=t(auto?'badgeAuto':'badgeManual');
 $('ap-badge').classList.toggle('manual',!auto);
 $('back-auto').hidden=auto;
 const W=globalThis.SilkroadWeapons;
 $('ap-note').textContent=mode==='tooltip'?'':!auto?t('manualNote'):!w?'':
  t(Number($('level').value)>=W.nextWeaponLevel?'autoCapNote':'autoNote',{level:fmt(w.requiredLevel)});
}
function read(){
 const s=H.defaults();
 const val=id=>{const input=$(id);return input.value.trim()===''?null:input.valueAsNumber;};
 s.level=val('level');s.maxLevelReached=val('maxLevelReached');
 s.unspentPoints=val('unspentPoints');s.allocatedSTR=val('strPoints');
 for(const k of ['bonusSTR','bonusINT','extraHP','extraMP','devilRate'])s[k]=val(k);
 s.attackRate=val('attackRate')??100;
 s.lowDamageFloor=$('lowDamageFloor').checked;
 s.weapon.key=$('weapon').value;s.weapon.apMode=$('apMode').value;
 for(const k of ['physical','imbue','nuke'])s.masteries[k]=val('mastery-'+k);
 s.imbue.mode=$('imbueMode').value;
 s.weapon.basicPercent=globalThis.DamageEngine.basicSkills[s.weapon.key];
 for(const k of ['physicalMin','physicalMax','magicalMin','magicalMax','physicalReinforceMin','physicalReinforceMax','magicalReinforceMin','magicalReinforceMax'])s.weapon[k]=val(k);
 if(s.weapon.apMode==='auto'){
  // A plain weapon plus this build's STR/INT and mastery, through the engine's own tooltip mode.
  const w=autoWeapon();
  if(!w)throw new Error('Level must be between 1 and 255.');
  s.weapon.apMode='tooltip';
  for(const k of [...apFields,...reinforceFields])s.weapon[k]=w[k];
 }
 for(const k of ['physicalSkill','imbue','nuke']){
   for(const f of ['min','max','rate'])s[k][f]=val(k+'-'+f);
   s[k].enabled=['min','max','rate'].every(f=>s[k][f]!==null);
 }

 for(const k of Object.keys(kindFor)){const chosen=selectedSkill(k);if(chosen){
  s[k].enabled=true;s[k].min=chosen.powerMin;s[k].max=chosen.powerMax;
  s[k].rate=chosen.primaryDamagePercent;
  if(k==='physicalSkill'){
   s.physicalSkill.secondaryPercent=chosen.secondaryPercent;
   s.physicalSkill.downAttackPercent=chosen.downAttackPercent||0;
   s.physicalSkill.critFlat=chosen.critFlat||0;
   s.physicalSkill.critPercent=chosen.critPercent||0;
   s.physicalSkill.hits=chosen.hits.map(h=>({
    min:h.powerMin,max:h.powerMax,rate:h.primaryDamagePercent,
    secondaryPercent:h.secondaryPercent,
    downAttackPercent:h.downAttackPercent||0,
    critFlat:h.critFlat||0,critPercent:h.critPercent||0
   }));
  }
  if(k==='nuke'){
   s.nuke.secondaryPercent=chosen.secondaryPercent;
   s.nuke.downAttackPercent=chosen.downAttackPercent||0;
  }
 }}
 s.target.level=val('targetLevel');
 s.target.parry=val('targetParry')??100;
 for(const f of ['physicalDefense','magicalDefense','physicalAbsorption','magicalAbsorption'])s.target[f]=val(f);
 s.damageBonuses.physical=val('physicalBonus');s.damageBonuses.magical=val('magicalBonus');

 // Chinese passives & buffs from ESTEL_VSRO188
 const pm=s.masteries.physical||0, im=s.masteries.imbue||0, nm=s.masteries.nuke||0, lv=s.level||0;
 s.passives.cheolsamHP=$('passive-cheolsam').checked?passiveVal('cheolsamHP',pm||lv):0;
 s.passives.forceMP=$('passive-forceMP').checked?passiveVal('forceMP',nm||lv):0;
 s.passives.firePhyPct=$('passive-fire').checked?passiveVal('firePassivePhyPct',im||lv):0;
 s.passives.fireBuffPct=$('buff-fire').checked?passiveVal('fireBuffPhyPct',im||lv):0;
 s.passives.lightningMagPct=$('buff-lightning').checked?passiveVal('lightningBuffMagPct',nm||im||lv):0;
 s.passives.snowShieldPct=$('buff-snowShield').checked?passiveVal('coldSnowShieldPct',nm||im||lv):0;
 s.passives.bowHitRate=$('passive-bowHR').checked?passiveVal('bowPassiveHitRate',pm||lv):0;

 // Combat modifiers
 s.combat.berserk=$('berserk').checked;
 s.combat.targetDown=$('targetDown').checked;
 s.combat.devilActivePct=Number($('devilActive').value)||0;
 s.combat.damageScrollPct=Number($('damageScroll').value)||0;
 s.combat.targetAbsorbScrollPct=Number($('targetAbsorbScroll').value)||0;
 s.combat.critRate=val('critRate')??0;
 s.combat.targetCritResist=val('targetCritResist')??0;
 s.combat.targetBlockRate=val('targetBlockRate')??0;
 s.combat.blockIgnore=val('blockIgnore')??0;

 return H.verify(s);
}
function row(name,value,description=''){
 const div=document.createElement('div');div.className='build-row';
 const lab=document.createElement('span');lab.textContent=t(name);
 const strong=document.createElement('strong');strong.textContent=t(value);
 div.append(lab,strong);
 if(description){const small=document.createElement('small');small.textContent=t(description);div.append(small);}
 return div;
}
function damageRange(r,crit=false){
 if(!r)return '—';
 const d=crit?r.critical:r.normal;
 return '\u2066'+fmt(d.min)+' – '+fmt(d.max)+'\u2069';
}
function quickCard(label,value,note='',kind='stat',extraNotes=[]){
 const c=document.createElement('div');c.className='quick-card '+kind;
 const heading=document.createElement('span');heading.textContent=t(label);
 const number=document.createElement('strong');number.textContent=value;
 c.append(heading,number);
 if(note){const small=document.createElement('small');small.textContent=note;c.append(small);}
 for(const extra of extraNotes){
  const small=document.createElement('small');small.className='avg-note';small.textContent=extra;c.append(small);
 }
 return c;
}
const damageOutputs=[
 ['normal','normal'],['normalImbue','normalImbue'],
 ['physicalSkill','physicalSkill'],['physicalSkillImbue','physicalSkillImbue'],
 ['nuke','nuke'],['nukeImbue','nukeImbue']
];
const hasPhysicalCritical=key=>!['nuke','nukeImbue'].includes(key);
function damageCard(result,key,label){
 const item=result[key];
 const critNote=hasPhysicalCritical(key)?t('critical',{value:damageRange(item,true)}):'';
 const extras=[];
 if(item&&item.hitCount>1)extras.push(t('hitsTotalNote',{hits:fmt(item.hitCount)}));
 if(item&&item.expected)extras.push(t(hasPhysicalCritical(key)?'avgCritNote':'avgNote',{value:fmt(Math.round(item.expected.effective))}));
 return quickCard(label,damageRange(item),critNote,'damage',extras);
}
/* One number to compare builds with: the average landed non-critical hit. */
function headlineCard(result,key){
 const item=result[key];
 if(!item)return damageCard(result,key,key);
 const average=n=>fmt(Math.round(n));
 return quickCard(t('averageHit',{label:t(key)}),average(item.expected.normal),
  t('rangeNote',{value:damageRange(item)}),'damage',
  [t('critAvgNote',{value:average(item.expected.critical)})]);
}
function renderStats(st){
 const cards=[
  quickCard('HP',fmt(st.HP)),
  quickCard('MP',fmt(st.MP)),
  quickCard('physicalBalance',fmt(st.physicalBalance)+'%'),
  quickCard('magicalBalance',fmt(st.magicalBalance)+'%')
 ];
 if(st.snowShieldPct>0){
  cards.push(quickCard('effectiveHP',fmt(st.effectiveHP),t('snowShieldNote',{pct:fmt(st.snowShieldPct)}),'stat ehp'));
 }
 $('stat-results').replaceChildren(...cards);
}
/* The headline is the strongest configured physical attack; every result stays in the list. */
const headlineOrder=['physicalSkillImbue','physicalSkill','normalImbue','normal'];
function renderResults(result){
 renderStats(result.stats);
 const key=headlineOrder.find(k=>result[k])||'normal';
 $('headline').replaceChildren(headlineCard(result,key));
 $('quick-results').replaceChildren(...damageOutputs.map(([k,label])=>damageCard(result,k,label)));
}
function clearDamage(){
 $('headline').replaceChildren();
 $('quick-results').replaceChildren();
}
function column(title,result,selected=false){
 const c=document.createElement('div');c.className='build-col'+(selected?' selected':'');
 const h=document.createElement('h3');h.textContent=t(title);c.append(h);
 const sub=document.createElement('div');sub.className='sub';sub.textContent=t('allocation',{str:fmt(result.stats.allocatedSTR),int:fmt(result.stats.allocatedINT)});c.append(sub);
 const st=result.stats,ap=result.ap;
 c.append(row('STR / INT',fmt(st.STR)+' / '+fmt(st.INT)));
 c.append(row('HP / MP',fmt(st.HP)+' / '+fmt(st.MP)));
 if(st.snowShieldPct>0)c.append(row('effectiveHP',fmt(st.effectiveHP)));
 c.append(row('physicalBalance',fmt(st.physicalBalance)+'%'));
 c.append(row('magicalBalance',fmt(st.magicalBalance)+'%'));
 c.append(row(($('apMode').value!=='displayed'?t('estimated',{label:t('physicalAP')}):t('physicalAP')),ap?ap.physical.map(fmt).join(' – '):'—'));
 c.append(row(($('apMode').value!=='displayed'?t('estimated',{label:t('magicalAP')}):t('magicalAP')),ap?ap.magical.map(fmt).join(' – '):'—'));
 for(const [key,label] of damageOutputs){
  const item=result[key];
  const note=item&&item.hitCount>1?t('hitsTotalNote',{hits:fmt(item.hitCount)}):'';
  c.append(row(label,damageRange(item),note));
  if(hasPhysicalCritical(key))c.append(row(t('criticalLabel',{label:t(label)}),damageRange(item,true)));
 }
 return c;
}

const weaponNames={sword:'Bicheon',blade:'Bicheon',spear:'Heuksal',glaive:'Heuksal',bow:'Pacheon'};
let timer,previousMode='auto',previousWeapon='bow',previousUsable=usable(),previousLevel=Number($('level').value);
function rawStats(s){
 H.verify(s);
 renderStats(H.stats(s));
}
function refreshWeapon(){
 const key=$('weapon').value;
 $('setup-label').textContent=weaponNames[key]+' · '+monsterLabel(M.get($('monster').value)||{name:t('target'),level:$('targetLevel').value});
}
function update(){
 clearTimeout(timer);syncPoints();loadMonster();refreshWeapon();refreshSkillSelectors();refreshPassiveBadges();
 for(const k of ['physical','imbue','nuke'])$('mastery-'+k).max=$('level').value;
 $('character-ap-heading').textContent=t($('apMode').value==='tooltip'?'weaponAP':'characterAP');
 $('ap-source-note').textContent=t($('apMode').value==='tooltip'?'tooltip':'cScreen');
 refreshApState();
 for(const k of ['physicalMin','physicalMax','magicalMin','magicalMax'])document.querySelector('label[for="'+k+'"]').textContent=t(k);
 $('reinforcement-fields').hidden=$('apMode').value!=='tooltip';
 try {
  const s=read(),results=H.compare(s);
  if($('apMode').value==='auto')showAutoAP(results.selected.ap);
  renderResults(results.selected);
  $('comparison').replaceChildren(...(results.fullSTR ? [
    column('fullSTR',results.fullSTR), column('yourBuild',results.selected,true), column('fullINT',results.fullINT)
  ] : [column('yourBuild',results.selected,true), row('comparison','comparisonHelp')]));
  $('error').hidden=!catalogueFailed;
  if(catalogueFailed)$('error').textContent=t('catalogError');
 } catch(e) {
  $('comparison').replaceChildren();clearDamage();
  try { rawStats(readStats()); }
  catch(_) { $('stat-results').replaceChildren(); }
  $('error').hidden=false;
  $('error').textContent=I.error(e.message);
 }
}
function readStats(){
 const s=H.defaults(),v=id=>$(id).value.trim()===''?NaN:$(id).valueAsNumber;
 s.level=v('level');
 s.maxLevelReached=v('maxLevelReached');
 s.unspentPoints=v('unspentPoints');
 s.allocatedSTR=v('strPoints');
 for(const k of ['bonusSTR','bonusINT','extraHP','extraMP','devilRate'])s[k]=v(k);
 return s;
}
function selectWeapon(key){previousWeapon=key;refreshWeapon();}
$('hybrid-form').addEventListener('submit',e=>e.preventDefault());
$('hybrid-form').addEventListener('input',e=>{
 // Typing an attack power means the visitor's own C-screen values from now on.
 if(apFields.includes(e.target.id)&&$('apMode').value==='auto')$('apMode').value=previousMode='displayed';
 if(e.target.id==='apMode'){
  if(e.target.value==='tooltip'&&previousMode==='auto'){
   const w=autoWeapon();
   if(w)for(const k of [...apFields,...reinforceFields])$(k).value=String(w[k]);
  }
  previousMode=e.target.value;
 }
 if(e.target.id==='level'||e.target.id==='unspentPoints'||e.target.id==='maxLevelReached'){
  if(e.target.id==='level'){
   const currentLevel=Number(e.target.value);
   if(Number($('maxLevelReached').value)===previousLevel)$('maxLevelReached').value=e.target.value;
   for(const k of ['physical','imbue','nuke']){
    const control=$('mastery-'+k),mastery=Number(control.value);
    if(mastery===previousLevel||mastery>currentLevel)control.value=e.target.value;
   }
   // Until a monster is picked by hand, the suggested one follows the character level.
   if(autoMonster)$('monster').value=M.forLevel(currentLevel).name;
   previousLevel=currentLevel;
  }
  syncPoints(true);
 }
 if(e.target.id==='monster'){autoMonster=false;loadMonster();}
 if(e.target.id==='weapon' && $('weapon').value!==previousWeapon)selectWeapon($('weapon').value);
 if(e.target.id==='skillProfile'){switchSkillProfile();return;}
 for(const k of Object.keys(kindFor)){
  if(e.target.id===k+'-group'||e.target.id===k+'-skillLevel')autoSeries[k]=false;
  if(e.target.id===k+'-group' && !$(k+'-group').value){
   for(const field of ['min','max','rate'])$(k+'-'+field).value='';
  }
 }
 if(e.target.id==='level'||e.target.id==='weapon'||e.target.id.startsWith('mastery-'))
  selectStarterSkills();
 clearTimeout(timer);timer=setTimeout(update,90);
});
$('weapon').addEventListener('change',()=>{
 if($('weapon').value!==previousWeapon)selectWeapon($('weapon').value);
 update();
});
document.querySelectorAll('[data-ratio]').forEach(button=>button.addEventListener('click',()=>{
 $('strPoints').value=String(Math.round(usable()*Number(button.dataset.ratio)));update();
}));
$('back-auto').addEventListener('click',()=>{$('apMode').value=previousMode='auto';update();});
$('reset').addEventListener('click',()=>{
 for(const [id,value] of Object.entries(initialValues)){
  const el=$(id);
  if(el.type==='checkbox')el.checked=value;else el.value=value;
 }
 previousWeapon='bow';previousMode='auto';autoMonster=true;
 previousUsable=usable();previousLevel=Number($('level').value);
 for(const k of Object.keys(autoSeries))autoSeries[k]=true;
 applyStarterSkills=true;
 // The slider clamps to its current maximum, so widen it before restoring the points.
 $('strPoints').max=String(usable());$('strPoints').value=initialValues.strPoints;
 syncPoints();switchSkillProfile();
});
globalThis.addEventListener('languagechange',()=>{fillMonsterList();update();});
I.init();
syncPoints();update();
