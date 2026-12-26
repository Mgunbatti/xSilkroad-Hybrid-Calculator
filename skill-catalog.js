/* RefSkill catalogue lookup, independent from the recovered damage core. */
(function(root){
 'use strict';
 const FIELDS=[
  'id','skillLevel','requiredMasteryLevel','flags',
  'primaryDamagePercent','powerMin','powerMax','secondaryPercent',
  'downAttackPercent','critFlat','critPercent','multiShot'
 ];
 function sourceGroups(data){
  if(!data||data.schemaVersion!==1||!data.groups)throw new Error('Unsupported skill catalogue');
  return data.groups;
 }
 function rowToObject(row){
  return {
   id:row[0],
   skillLevel:row[1],
   requiredMasteryLevel:row[2],
   flags:row[3],
   primaryDamagePercent:row[4],
   powerMin:row[5],
   powerMax:row[6],
   secondaryPercent:row[7],
   downAttackPercent:row[8]??0,
   critFlat:row[9]??0,
   critPercent:row[10]??0,
   multiShot:Math.max(1,row[11]??1)
  };
 }
 function rowsByLevel(data,group,masteryLevel){
  const g=sourceGroups(data)[group];
  if(!g||!Number.isInteger(masteryLevel)||masteryLevel<0)return new Map();
  const map=new Map();
  for(const row of g.levels){
   if(row[2]>masteryLevel)continue;
   const lv=row[1];
   if(!map.has(lv))map.set(lv,[]);
   map.get(lv).push(row);
  }
  return new Map([...map.entries()].sort((a,b)=>a[0]-b[0]));
 }
 function availableLevels(data,group,masteryLevel){
  const byLv=rowsByLevel(data,group,masteryLevel);
  const out=[];
  for(const rows of byLv.values())out.push(rows[0]);
  return out;
 }
 function levelSummary(data,group,masteryLevel){
  const byLv=rowsByLevel(data,group,masteryLevel);
  const out=[];
  for(const [skillLevel,rows] of byLv.entries()){
   let hitCount=0,totalPrimaryPercent=0;
   for(const r of rows){
    const ms=Math.max(1,r[11]??1);
    hitCount+=ms;
    totalPrimaryPercent+=r[4]*ms;
   }
   out.push({
    skillLevel,
    requiredMasteryLevel:rows[0][2],
    chainSteps:rows.length,
    hitCount,
    totalPrimaryPercent,
    row:rows[0]
   });
  }
  return out;
 }
 function select(data,group,masteryLevel,skillLevel){
  const g=sourceGroups(data)[group];
  if(!g)return null;
  const byLv=rowsByLevel(data,group,masteryLevel);
  if(!byLv.size)return null;
  const keys=[...byLv.keys()];
  const targetLv=skillLevel==null?keys[keys.length-1]:Number(skillLevel);
  const stepRows=byLv.get(targetLv);
  if(!stepRows||!stepRows.length)return null;
  const hits=[];
  for(const r of stepRows){
   const obj=rowToObject(r);
   for(let i=0;i<obj.multiShot;i++){
    hits.push({
     id:obj.id,
     skillLevel:obj.skillLevel,
     requiredMasteryLevel:obj.requiredMasteryLevel,
     flags:obj.flags,
     primaryDamagePercent:obj.primaryDamagePercent,
     powerMin:obj.powerMin,
     powerMax:obj.powerMax,
     secondaryPercent:obj.secondaryPercent,
     downAttackPercent:obj.downAttackPercent,
     critFlat:obj.critFlat,
     critPercent:obj.critPercent
    });
   }
  }
  const first=rowToObject(stepRows[0]);
  return {
   ...first,
   group,
   kind:g.kind,
   family:g.family,
   chainSteps:stepRows.length,
   hitCount:hits.length,
   totalPrimaryPercent:hits.reduce((sum,h)=>sum+h.primaryDamagePercent,0),
   hits
  };
 }
 function groups(data,kind,family,masteryLevel){
  return Object.entries(sourceGroups(data))
   .filter(([key,g])=>g.kind===kind&&(!family||g.family===family)&&availableLevels(data,key,masteryLevel).length>0)
   .map(([group,g])=>({
    group,kind:g.kind,family:g.family,groupId:g.groupId,
    max:select(data,group,masteryLevel)
   }))
   .sort((a,b)=>a.group.localeCompare(b.group));
 }
 function selectPassive(passiveData,key,masteryLevel){
  if(!passiveData||passiveData.schemaVersion!==1||!passiveData.passives)return null;
  if(!Number.isInteger(masteryLevel)||masteryLevel<=0)return null;
  const list=passiveData.passives[key];
  if(!Array.isArray(list)||!list.length)return null;
  let chosen=null;
  for(const r of list){
   if(r[0]<=masteryLevel)chosen=r;
   else break;
  }
  if(!chosen)return null;
  return {
   requiredMasteryLevel:chosen[0],
   value:chosen[1],
   skillLevel:chosen[2],
   id:chosen[3],
   code:chosen[4]
  };
 }
 const api={FIELDS,availableLevels,levelSummary,select,groups,selectPassive};
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.SilkroadSkillCatalog=api;
})(globalThis);
