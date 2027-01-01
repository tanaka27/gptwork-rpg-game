// 戦闘の自動送りの速さ（×1・×2）と、1〜4体の敵の表示
const {test,expect}=require('./fixtures.cjs');
const {messageSeq,expectMessageAdvanced}=require('./party-helpers.cjs');
test.use({messageMode:null,encounterSize:null});
const ready=page=>expect(page.locator('html')).toHaveAttribute('data-game-ready','true');
const waitForInput=page=>expect.poll(()=>page.evaluate(()=>!!commandResolve&&!battleMessageResolve),{timeout:20000}).toBe(true);
const force=(page,size)=>page.evaluate(size=>{GameRules.encounterSize=()=>size;},size);
test('戦闘中に2倍速へ切り替え、表示中のメッセージから反映して設定を残す',async({page},testInfo)=>{
 await page.goto('/');await ready(page);const speed=page.locator('#battleSpeed');
 await expect(speed).toBeHidden();
 await force(page,2);await page.locator('[data-action="explore"]').click();
 await page.evaluate(()=>{state.enemies.forEach(e=>{e.hp=e.max=10000;e.atk=0;});render(false);});await waitForInput(page);
 await expect(speed).toHaveText('速さ ×1');await expect(speed).toHaveAttribute('aria-pressed','false');
 const normal=await page.evaluate(()=>battleMessageDelay('リナの攻撃！ 若葉ウルフに5。'));
 // メッセージ表示中に押しても、メッセージは飛ばさず速さだけを変える。
 await page.evaluate(()=>{window.normalDelay=battleMessageDelay;battleMessageDelay=text=>battleSpeed()===2?normalDelay(text):60000;});
 await page.locator('[data-action="attack"]').click();await expect(page.locator('#messageNext')).toBeVisible();
 const shown=await messageSeq(page);await page.waitForTimeout(300);expect(await messageSeq(page)).toBe(shown);
 await speed.click();expect(await messageSeq(page)).toBe(shown);
 await expect(speed).toHaveText('速さ ×2');await expect(speed).toHaveAttribute('aria-pressed','true');
 await expectMessageAdvanced(page,shown,{timeout:3000});
 await page.evaluate(()=>{battleMessageDelay=normalDelay;});
 expect(await page.evaluate(()=>battleMessageDelay('リナの攻撃！ 若葉ウルフに5。'))).toBe(normal/2);
 await waitForInput(page);await page.screenshot({path:testInfo.outputPath('speed.png')});
 // 手動送りでは隠し、自動へ戻すと同じ速さで再び表示する。
 const toggle=async()=>{await page.locator('.utility-menu summary').click();await page.locator('#messageMode').click();await page.locator('.utility-menu summary').click();};
 await toggle();await expect(speed).toBeHidden();await toggle();await expect(speed).toHaveText('速さ ×2');
 await page.reload();await ready(page);await expect(speed).toBeVisible();await expect(speed).toHaveText('速さ ×2');
});
test('1〜4体の敵を重なりなく表示し、選んで攻撃できる',async({page},testInfo)=>{
 for(const size of [1,2,3,4]){
  await page.goto('/');await page.evaluate(()=>localStorage.removeItem('starlight-rpg-v1'));await page.reload();await ready(page);
  await force(page,size);await page.locator('[data-action="explore"]').click();
  await page.evaluate(()=>{state.enemies.forEach(e=>{e.hp=e.max=500;e.atk=0;});render(false);});await waitForInput(page);
  const units=page.locator('#enemy .enemy-unit');await expect(units).toHaveCount(size);
  const layout=await page.evaluate(()=>{const r=e=>e.getBoundingClientRect(),arena=r(document.querySelector('.arena')),speed=r(document.getElementById('battleSpeed')),message=r(document.getElementById('fieldMessage'));
   const cover=(a,b)=>a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1;
   const units=[...document.querySelectorAll('#enemy .enemy-unit')],parts=units.flatMap(u=>[...u.querySelectorAll('strong,.monster-art,.enemy-hp')]).map(r);
   const box={left:Math.min(...units.map(u=>r(u).left)),right:Math.max(...units.map(u=>r(u).right))};
   return {centered:Math.abs((box.left+box.right)/2-(arena.left+arena.right)/2)<=2,inside:parts.every(p=>p.left>=arena.left-1&&p.right<=arena.right+1&&p.top>=arena.top-1&&p.bottom<=message.top+1),apart:units.every((u,i)=>units.every((v,j)=>i>=j||!cover(r(u),r(v)))),speedClear:!parts.some(p=>cover(p,speed)),page:document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight};});
  expect(layout,`${size}体`).toEqual({centered:true,inside:true,apart:true,speedClear:true,page:true});
  await page.screenshot({path:testInfo.outputPath(`enemies-${size}.png`)});
  await units.last().click();await page.locator('#actions [data-action="attack"]').click();
  await expect.poll(()=>page.evaluate(()=>state.enemies.at(-1).hp)).toBeLessThan(500);
 }
});
test('横向きや低い画面でも、速さのボタンが敵の名前やHPに重ならない',async({page},testInfo)=>{
 for(const [width,height] of [[844,390],[390,600],[360,640],[1024,600]]){
  await page.setViewportSize({width,height});await page.goto('/');await page.evaluate(()=>localStorage.removeItem('starlight-rpg-v1'));await page.reload();await ready(page);
  await force(page,4);await page.locator('[data-action="explore"]').click();await waitForInput(page);await expect(page.locator('#battleSpeed')).toBeVisible();
  // 右端の敵を選び、対象マークも含めて確かめる。
  await page.locator('#enemy .enemy-unit').last().click();
  expect(await page.evaluate(()=>{const s=document.getElementById('battleSpeed').getBoundingClientRect();return [...document.querySelectorAll('#enemy :is(strong,.monster-art,.enemy-hp,.enemy-target-marker)')].filter(e=>{const r=e.getBoundingClientRect();return r.left<s.right-1&&r.right>s.left+1&&r.top<s.bottom-1&&r.bottom>s.top+1;}).map(e=>e.className||e.textContent);}),`${width}x${height}`).toEqual([]);
  await page.screenshot({path:testInfo.outputPath(`speed-${width}x${height}.png`)});
 }
});
