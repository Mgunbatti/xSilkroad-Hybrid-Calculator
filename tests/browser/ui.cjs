const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {createReadStream}=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const artifactDir=process.env.UI_ARTIFACT_DIR||require('node:os').tmpdir();
const root=path.resolve(__dirname,'../..');
const locales=require('../../i18n.js').locales;
// Serve JSON catalogues over HTTP: browsers don't allow file:// fetch().
async function startFixtureServer(){
 const server=createServer((req,res)=>{
  const pathname=new URL(req.url,'http://localhost/').pathname;
  const safe=path.resolve(root,'.'+decodeURIComponent(pathname));
  if(!safe.startsWith(root+path.sep)&&safe!==root){res.writeHead(403).end();return;}
  const file=safe===root?path.join(root,'index.html'):safe;
  const ext=path.extname(file);
  res.setHeader('Content-Type',({'.json':'application/json','.js':'text/javascript','.css':'text/css','.html':'text/html'})[ext]||'application/octet-stream');
  const stream=createReadStream(file);
  stream.on('error',()=>{if(!res.headersSent)res.writeHead(404);res.end();});
  stream.pipe(res);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 return {server,url:'http://127.0.0.1:'+server.address().port+'/'};
}
test('browser: five results, preserved manual inputs, mastery errors, reset and mobile layout',async()=>{
 const fixture=await startFixtureServer();
 const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'chrome'});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(fixture.url);
  // First screen: only the main choices and one headline; everything else starts closed.
  for(const id of ['level','weapon','strPoints','physicalSkill-group','imbue-group','monster','headline'])assert.equal(await page.locator('#'+id).isVisible(),true,id);
  for(const id of ['physicalMin','physicalDefense','bonusSTR','nuke-group','quick-results','comparison'])assert.equal(await page.locator('#'+id).isVisible(),false,id);
  await page.waitForFunction(()=>document.querySelector('#physicalSkill-group')?.value==='SKILL_CH_BOW_POWER_C' && document.querySelector('#imbue-group')?.value==='SKILL_CH_FIRE_GIGONGTA_D');
  await page.locator('#customize').evaluate(e=>e.open=true);
  for(const id of ['own-stats','all-damage'])await page.locator('#'+id).evaluate(e=>e.open=true);
  // Opens on the published example: Lv80 plain bow, fire imbue, Lv74 thief.
  assert.match(await page.locator('#headline').innerText(),/Physical Skill \+ Imbue · average hit/);
  for(const [ratio,hit,crit,hp] of [['0','8,313','9,96','4,732'],['.5','6,486','9,432','10,420'],['1','5,842','10,415','16,060']]){
   await page.locator('[data-ratio="'+ratio+'"]').click();
   assert.equal(await page.locator('#headline strong').innerText(),hit);
   assert.ok((await page.locator('#headline').innerText()).includes(crit));
   assert.ok((await page.locator('#stat-results').innerText()).includes(hp));
  }
  // Attack power follows level, weapon and STR/INT until the visitor types their own.
  const ap=()=>page.evaluate(()=>['physicalMin','physicalMax','magicalMin','magicalMax'].map(id=>Number(document.getElementById(id).value)));
  const headline=()=>page.locator('#headline strong').innerText();
  assert.equal(await page.locator('#apMode').inputValue(),'auto');
  assert.deepEqual(await ap(),[1840,2383,1154,1503]);
  assert.equal(await page.locator('#ap-badge').innerText(),'Automatic');
  assert.match(await page.locator('#ap-note').innerText(),/Lv 72/);
  assert.equal(await page.locator('#comparison .build-col').count(),3);
  let before=await headline();
  await page.locator('[data-ratio="0"]').click();
  assert.deepEqual(await ap(),[1297,1691,1637,2118]);assert.notEqual(await headline(),before);
  await page.locator('[data-ratio="1"]').click();
  for(const weapon of ['sword','blade','spear','glaive']){
   before=await ap();await page.locator('#weapon').selectOption(weapon);
   assert.notDeepEqual(await ap(),before,weapon);
  }
  await page.locator('#weapon').selectOption('bow');
  await page.locator('#level').fill('40');
  await page.waitForFunction(()=>document.querySelector('#ap-note').textContent.includes('Lv 38'));
  await page.locator('#level').fill('80');
  await page.waitForFunction(()=>document.querySelector('#physicalMin').value==='1840');
  // The target is picked by name: its defense is filled in, and it follows the level until then.
  const target=()=>page.evaluate(()=>['targetLevel','physicalDefense','magicalDefense','physicalAbsorption','magicalAbsorption'].map(id=>Number(document.getElementById(id).value)));
  assert.equal(await page.locator('#monster').inputValue(),'Thief');
  assert.deepEqual(await target(),[74,667,1067,74,74]);
  await page.locator('#level').fill('20');
  await page.waitForFunction(()=>document.querySelector('#targetLevel').value==='14');
  assert.equal(await page.locator('#monster').inputValue(),'Tiger');
  await page.locator('#monster').selectOption('Lord Yarkan');
  await page.waitForFunction(()=>document.querySelector('#targetLevel').value==='80');
  assert.match(await page.locator('#monster-stats').innerText(),/559.*1,047.*80%/);
  await page.locator('#level').fill('80');
  await page.waitForFunction(()=>document.querySelector('#physicalMin').value==='1840');
  assert.deepEqual(await target(),[80,559,1047,80,80]);
  await page.locator('#monster').selectOption('custom');
  assert.equal(await page.locator('#physicalDefense').isVisible(),true);
  for(const [id,v] of Object.entries({targetLevel:1,physicalDefense:7,magicalDefense:10,physicalAbsorption:1,magicalAbsorption:1}))await page.locator('#'+id).fill(String(v));
  // The recorded Lv100 example, entered as C-screen values, still gives the same results.
  for(const [id,v] of Object.entries({level:100,bonusSTR:26,bonusINT:56,physicalMin:3012,physicalMax:3012,magicalMin:2638,magicalMax:2638}))await page.locator('#'+id).fill(String(v));
  await page.waitForFunction(()=>document.querySelector('#headline').textContent.includes('33,997'));
  assert.equal(await page.locator('#ap-badge').innerText(),'Your values');
  assert.equal(await page.locator('#nuke-group').inputValue(),'SKILL_CH_FIRE_GIGONGSUL_F');
  assert.match(await page.locator('#quick-results').innerText(),/Normal \+ Imbue/);
  assert.equal(await page.locator('#error').isVisible(),false);
  assert.equal(await page.locator('#quick-results .damage').count(),6);
  assert.deepEqual(await page.locator('#quick-results .damage>span').allTextContents(),
   ['Normal Attack','Normal + Imbue','Physical Skill','Physical Skill + Imbue','Nuke','Nuke + Imbue']);
  assert.ok((await page.locator('#quick-results .damage strong').allTextContents()).every(x=>x.trim()!=='—'));
  assert.equal(await page.locator('#physicalSkill-group').inputValue(),'SKILL_CH_BOW_POWER_D');
  assert.equal(await page.locator('#imbue-group').inputValue(),'SKILL_CH_FIRE_GIGONGTA_E');
  // Visible character inputs appear in natural user order, not buried in Advanced.
  assert.equal(await page.locator('#bonusSTR').count(),1);
  assert.equal(await page.locator('#bonusINT').count(),1);
  assert.equal(await page.locator('#character-ap-heading').innerText(),'Character Attack Power');
  assert.equal(await page.locator('#apMode').inputValue(),'displayed');
  assert.equal(await page.locator('#mastery-physical').inputValue(),'100');
  assert.equal(await page.locator('#mastery-imbue').inputValue(),'100');
  assert.equal(await page.locator('#mastery-nuke').inputValue(),'100');
  assert.equal(await page.locator('#imbueMode').inputValue(),'secondary');
  assert.equal(await page.locator('#lowDamageFloor').isChecked(),true);
  assert.equal(await page.locator('#berserk').isChecked(),false);
  assert.equal(await page.locator('#targetDown').isChecked(),false);
  const inputsInOrder=await page.evaluate(()=>{
   const ids=['strPoints','bonusSTR','bonusINT','physicalMin','physicalMax','magicalMin','magicalMax'];
   const fields=ids.map(id=>document.getElementById(id));
   return fields.every((el,i)=>i===0||Boolean(fields[i-1].compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING));
  });
  assert.equal(inputsInOrder,true);

  // Magical-only nuke cards never have a physical critical component.
  assert.doesNotMatch(await page.locator('#quick-results .damage').filter({hasText:'Nuke + Imbue'}).innerText(),/Critical/i);
  assert.doesNotMatch(await page.locator('#quick-results .damage').filter({hasText:'Nuke'}).first().innerText(),/Critical/i);
  await page.locator('#level').fill('52');
  for(const k of ['physical','imbue','nuke'])assert.equal(await page.locator('#mastery-'+k).inputValue(),'52');
  // A deliberately lower learned mastery is preserved on level changes;
  // otherwise it tracks the character level automatically.
  await page.locator('#mastery-imbue').fill('40');
  await page.locator('#level').fill('53');
  assert.equal(await page.locator('#mastery-physical').inputValue(),'53');
  assert.equal(await page.locator('#mastery-nuke').inputValue(),'53');
  assert.equal(await page.locator('#mastery-imbue').inputValue(),'40');
  await page.locator('#level').fill('52');
  await page.locator('#mastery-imbue').fill('52');
  // Every weapon loads one of its own skills, and going back restores the starter.
  await page.locator('#level').fill('100');
  for(const [weapon,family] of [['sword','SWORD'],['blade','SWORD'],['spear','SPEAR'],['glaive','SPEAR'],['bow','BOW']]){
   await page.locator('#weapon').selectOption(weapon);
   assert.match(await page.locator('#physicalSkill-group').inputValue(),new RegExp('^SKILL_CH_'+family+'_'));
  }
  assert.equal(await page.locator('#physicalSkill-group').inputValue(),'SKILL_CH_BOW_POWER_D');
  await page.locator('#level').fill('52');
  await page.locator('[data-ratio="1"]').click();
  await page.locator('#apMode').selectOption('displayed');
  await page.locator('#weapon').selectOption('spear');
  // Switch from catalogue selection to explicit manual testing.
  for(const k of ['physicalSkill','imbue','nuke'])await page.locator('#'+k+'-group').selectOption('');
  for(const [id,value] of Object.entries({bonusSTR:77,bonusINT:77,physicalMin:1315,physicalMax:1568,magicalMin:1041,magicalMax:1207,'mastery-physical':52,'mastery-imbue':52,'mastery-nuke':40,'imbue-min':187,'imbue-max':312,'physicalSkill-min':574,'physicalSkill-max':777,'physicalSkill-rate':350,'nuke-min':123,'nuke-max':205,'nuke-rate':250}))await page.locator('#'+id).fill(String(value));
  // Skills are included automatically when configured; no Include checkboxes.
  for(const key of ['imbue','physicalSkill','nuke'])assert.equal(await page.locator('#'+key+'-enabled').count(),0);
  // Manual selection clears all three fields, including the imbue rate.
  await page.locator('#imbue-rate').fill('100');
  await page.locator('#imbueMode').selectOption('attack');
  await page.waitForFunction(()=>document.querySelector('#quick-results').textContent.includes('4,952'));
  assert.equal(await page.locator('#error').isVisible(),false);
  const results=await page.locator('#quick-results').innerText();
  assert.match(results,/2,782/);assert.match(results,/4,952/);assert.match(results,/7,734/);
  assert.doesNotMatch(await page.locator('#quick-results .damage').filter({hasText:'Nuke + Imbue'}).innerText(),/Critical/i);
  assert.doesNotMatch(await page.locator('#quick-results .damage').filter({hasText:'Nuke'}).first().innerText(),/Critical/i);
  const compareText=await page.locator('#comparison').innerText();
  assert.doesNotMatch(compareText,/Nuke(?: \+ Imbue)? critical/i);
  const values=await page.locator('#hybrid-form input').evaluateAll(es=>es.map(e=>[e.id,e.value,e.checked]));
  for(const weapon of ['bow','sword','spear'])await page.locator('#weapon').selectOption(weapon);
  assert.deepEqual(await page.locator('#hybrid-form input').evaluateAll(es=>es.map(e=>[e.id,e.value,e.checked])),values);
  await page.locator('#mastery-imbue').fill('53');
  await page.waitForFunction(()=>!document.querySelector('#error').hidden);
  assert.match(await page.locator('#error').innerText(),/mastery level/);
  await page.locator('#mastery-imbue').fill('52');
  await page.waitForFunction(()=>document.querySelector('#error').hidden);
  await page.screenshot({path:path.join(artifactDir,'hybrid-desktop.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:path.join(artifactDir,'hybrid-mobile.png'),fullPage:true});
  // One tap returns to the automatic attack power; reset restores the whole start state.
  await page.locator('#back-auto').click();
  assert.equal(await page.locator('#apMode').inputValue(),'auto');
  await page.locator('#reset').click();
  await page.waitForFunction(()=>document.querySelector('#imbue-group')?.value==='SKILL_CH_FIRE_GIGONGTA_D');
  await page.waitForFunction(()=>document.querySelector('#physicalMin').value==='1840');
  assert.equal(await page.locator('#mastery-nuke').inputValue(),'80');
  assert.equal(await page.locator('#error').isVisible(),false);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await new Promise(resolve=>fixture.server.close(resolve));}
});

test('localization: all 16 languages preserve inputs and results; RTL, mobile, names, errors and persistence',async()=>{
 const fixture=await startFixtureServer();
 const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'chrome'});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(fixture.url);
  await page.waitForFunction(()=>document.querySelector('#physicalSkill-group').value==='SKILL_CH_BOW_POWER_C');
  await page.locator('#customize').evaluate(e=>e.open=true);
  for(const id of ['own-stats','all-damage'])await page.locator('#'+id).evaluate(e=>e.open=true);
  await page.locator('#physicalSkill-skillLevel').selectOption('2');
  await page.locator('#bonusSTR').fill('31');
  await page.waitForFunction(()=>HybridEngine.compare(read()).selected.stats.STR===367);
  await page.waitForFunction(()=>document.querySelector('#physicalMin').value==='1911');
  const values=()=>page.locator('#hybrid-form input, #hybrid-form select').evaluateAll(es=>es.map(e=>[e.id,e.value]));
  const initial=await values(),result=await page.evaluate(()=>HybridEngine.compare(read()));
  for(const locale of Object.keys(locales)){
   await page.locator('#language').selectOption(locale);
   await page.waitForFunction(code=>document.documentElement.lang===code,locale);
   const pack=require('../../locales/'+locale+'.json');
   assert.equal(await page.locator('h1').textContent(),pack.hero,locale);
   assert.equal(await page.locator('[data-i18n-aria]').getAttribute('aria-label'),pack.presets);
   assert.equal(await page.locator('#quick-results .damage').first().locator('span').textContent(),pack.normal);
   assert.deepEqual(await values(),initial,locale+' inputs');
   assert.deepEqual(await page.evaluate(()=>HybridEngine.compare(read())),result,locale+' math');
   assert.equal(await page.locator('html').getAttribute('dir'),['ar','fa'].includes(locale)?'rtl':'ltr');
   assert.equal(await page.locator('#strPoints').evaluate(e=>getComputedStyle(e).direction),'ltr');
   const label=await page.locator('#physicalSkill-group option:checked').textContent();
   if(locale==='vi')assert.match(label,/Tất Sát/);
   else if(locale==='ko')assert.match(label,/강궁시/);
   else {assert.match(label,/Strong Bow - Craft/);if(locale!=='en')assert.ok(label.includes(pack.englishName));}
   for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:900});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),locale+' overflow at '+width);
   }
   if(['tr','ar','fa','vi'].includes(locale)){
    await page.screenshot({path:path.join(artifactDir,'i18n-'+locale+'-mobile.png'),fullPage:true});
   }
  }
  await page.locator('#language').selectOption('tr');
  await page.waitForFunction(()=>document.documentElement.lang==='tr');
  await page.locator('#mastery-imbue').fill('81');
  await page.waitForFunction(()=>!document.querySelector('#error').hidden);
  assert.match(await page.locator('#error').textContent(),/ustalık seviyesi.*arasında/);
  await page.locator('#language').selectOption('ar');
  await page.waitForFunction(()=>document.documentElement.lang==='ar');
  assert.match(await page.locator('#error').textContent(),/يجب/);
  await page.locator('#mastery-imbue').fill('80');
  await page.locator('#reset').click();
  await page.waitForFunction(()=>document.querySelector('#physicalSkill-group').value==='SKILL_CH_BOW_POWER_C');
  assert.equal(await page.locator('html').getAttribute('lang'),'ar');
  await page.setViewportSize({width:1440,height:1000});
  await page.screenshot({path:path.join(artifactDir,'i18n-ar-desktop.png'),fullPage:true});
  await page.reload();await page.waitForFunction(()=>document.documentElement.lang==='ar');
  assert.equal(await page.locator('#language').inputValue(),'ar');
  await page.locator('#customize').evaluate(e=>e.open=true);
  await page.locator('#skillProfile').selectOption('original');
  await page.waitForFunction(()=>skillDatabase===skillProfiles.original&&Boolean(skillDatabase));
  const original=await page.evaluate(()=>HybridEngine.compare(read()));
  await page.locator('#language').selectOption('vi');
  await page.waitForFunction(()=>document.documentElement.lang==='vi');
  assert.deepEqual(await page.evaluate(()=>HybridEngine.compare(read())),original);
  assert.match(await page.locator('#physicalSkill-group option:checked').textContent(),/Tất Sát/);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await new Promise(resolve=>fixture.server.close(resolve));}
});

test('localization: missing keys/network failures/disabled storage and rapid changes use safe English fallback',async()=>{
 const fixture=await startFixtureServer();
 const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'chrome'});
 try{
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
   Storage.prototype.getItem=()=>{throw new Error('blocked');};
   Storage.prototype.setItem=()=>{throw new Error('blocked');};
  });
  await page.route('**/locales/de.json',async route=>{
   await new Promise(resolve=>setTimeout(resolve,150));
   await route.fulfill({json:{hero:'Test Deutsch',intro:'<img src=x onerror=alert(1)>'}});
  });
  await page.route('**/locales/ar.json',route=>route.fulfill({status:503,body:'Unavailable'}));
  await page.goto(fixture.url);
  assert.equal(await page.locator('html').getAttribute('lang'),'en');
  await page.evaluate(()=>Promise.all([SilkroadI18n.setLocale('de'),SilkroadI18n.setLocale('tr')]));
  assert.equal(await page.locator('html').getAttribute('lang'),'tr');
  await page.evaluate(()=>SilkroadI18n.setLocale('de'));
  assert.equal(await page.locator('h1').textContent(),'Test Deutsch');
  assert.equal(await page.locator('#reset').textContent(),'Reset');
  assert.equal(await page.locator('.hero img').count(),0);
  await page.evaluate(()=>SilkroadI18n.setLocale('ar'));
  assert.equal(await page.locator('html').getAttribute('lang'),'en');
  assert.equal(await page.locator('#language-status').isVisible(),true);
  await page.evaluate(()=>SilkroadI18n.setLocale('not-a-locale'));
  assert.equal(await page.locator('html').getAttribute('dir'),'ltr');
  await page.route('**/data/*.json',route=>route.fulfill({status:503,body:'Unavailable'}));
  await page.reload();
  await page.waitForFunction(()=>!document.querySelector('#error').hidden);
  await page.evaluate(()=>SilkroadI18n.setLocale('tr'));
  assert.equal(await page.locator('#error').textContent(),require('../../locales/tr.json').catalogError);
  await page.locator('#customize').evaluate(e=>e.open=true);
  assert.equal(await page.locator('#physicalSkill-min').isVisible(),true);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await new Promise(resolve=>fixture.server.close(resolve));}
});
