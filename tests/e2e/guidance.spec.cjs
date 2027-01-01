const {test,expect}=require('./fixtures.cjs');
const ready=page=>expect(page.locator('html')).toHaveAttribute('data-game-ready','true');
async function load(page,patch){
 await page.evaluate(patch=>{const s=JSON.parse(localStorage.getItem('starlight-rpg-v1'));Object.assign(s,{enemy:null,journey:null,village:false},patch);localStorage.setItem('starlight-rpg-v1',JSON.stringify(s));},patch);
 await page.reload();await ready(page);
}
test('遊び方は何度開いても先頭から表示し、キーボードで読み進めて閉じられる',async({page},testInfo)=>{
 await page.goto('/');await ready(page);const modal=page.locator('#modal');
 for(let i=0;i<2;i++){
  await page.locator('.utility-menu summary').click();await page.locator('#help').click();
  await expect(modal.getByRole('heading',{name:'冒険の手引き'})).toBeInViewport();
  // 末尾へ送る動きはアニメーションするため、落ち着いてからも先頭のままかを確かめる。
  await page.waitForTimeout(600);
  expect(await modal.evaluate(d=>[d.scrollTop,d.scrollHeight>d.clientHeight])).toEqual([0,true]);
  if(!i)await page.screenshot({path:testInfo.outputPath('help.png')});
  await page.keyboard.press('End');await expect(page.locator('#closeModal')).toBeInViewport();
  await page.locator('#closeModal').click();await expect(modal).toBeHidden();
 }
});
test('探索中は現在地の名前を表示し、戦闘中は隠す',async({page})=>{
 await page.goto('/');await ready(page);const title=page.locator('.arena #location');
 for(const [node,zone,name] of [['meadow',0,'風そよぐ草原'],['ruins',1,'月影の遺跡'],['ash',2,'灰の峡谷']]){
  await load(page,{node,zone,cleared:[zone>0,zone>1,false]});
  await expect(title).toBeVisible();await expect(title).toHaveText(name);
 }
 await page.locator('[data-action="explore"]').click();await expect(page.locator('#enemy .enemy-unit').first()).toBeVisible();await expect(title).toBeHidden();
});
test('ボスに挑めない理由をボタンに表示し、挑めるときは消す',async({page},testInfo)=>{
 await page.goto('/');await ready(page);
 const boss=page.locator('#actions [data-action="boss"]'),note=boss.locator('.command-note');
 const nodes=await page.evaluate(()=>GameData.zones.map((z,i)=>{const b=mapNodes.find(n=>n.zone===i&&n.boss),f=mapNodes.find(n=>n.zone===i&&!n.boss&&!n.town);return {boss:b.id,name:b.name,field:f.id,kills:z.kills};}));
 for(const [zone,node] of nodes.entries()){
  const cleared=[zone>0,zone>1,false],kills=n=>[0,1,2].map(i=>i===zone?n:0);
  for(const at of [node.field,node.boss]){await load(page,{node:at,zone,cleared,kills:kills(node.kills-1)});await expect(boss).toBeDisabled();await expect(note).toHaveText('あと1体');}
  await load(page,{node:node.field,zone,cleared,kills:kills(node.kills)});await expect(boss).toBeDisabled();await expect(note).toHaveText(node.name+'へ');
  expect(await boss.evaluate(b=>b.scrollWidth<=b.clientWidth&&b.scrollHeight<=b.clientHeight)).toBe(true);
  expect(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight&&new Set([...document.querySelectorAll('#actions button')].map(b=>Math.round(b.getBoundingClientRect().height))).size)).toBe(1);
  await page.screenshot({path:testInfo.outputPath(`boss-note-${zone}.png`)});
  // 表示だけでなく、処理側でも条件を満たさない挑戦を拒否する。
  expect(await page.evaluate(()=>{startBattle(true);return [state.enemy,!!state.enemies?.length,busy];})).toEqual([null,false,false]);
  await load(page,{node:node.boss,zone,cleared:[0,1,2].map(i=>i<=zone),kills:kills(node.kills)});await expect(boss).toBeDisabled();await expect(note).toHaveText('撃破済み');
  await load(page,{node:node.boss,zone,cleared,kills:kills(node.kills)});await expect(boss).toBeEnabled();await expect(note).toHaveCount(0);
 }
 await boss.click();await expect(page.locator('#enemy .enemy-unit').first()).toBeVisible();
});
