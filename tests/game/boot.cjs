// ゲーム本体（dist/game.js 等）をvm上で起動するテスト用ヘルパー。各 *.test.cjs から使う。
const fs = require('node:fs');
const vm = require('node:vm');
// party.jsの自動進行（scheduleRound）を止めて読み込む。整形の差に左右されないよう正規表現で置換し、見つからなければ失敗させる。
function withoutScheduledRound(source){const pattern=/function scheduleRound\(\)\s*\{\s*return partyRound\(\);?\s*\}/;if(!pattern.test(source))throw new Error('scheduleRound not found in dist/party.js');return source.replace(pattern,'function scheduleRound(){}');}
const source = fs.readFileSync('dist/game.js', 'utf8');
function boot(saved = null, party = false, manualMessages = false, encounterSize = 4) {
  const nodes = {}, storage = {};
  const node = () => ({innerHTML:'', textContent:'', disabled:false,
    addEventListener(){}, querySelectorAll(){return [];}, focus(){}, classList:{add(){}, remove(){}, toggle(){}}, showModal(){}, scrollTo(){}, close(){}, append(child){this.children??=[];this.children.push(child)}, scrollIntoView(){}});
  const context = {
    document:{getElementById:id=>nodes[id]??=node(), querySelectorAll:()=>[], addEventListener(){}, createElement:node},
    // メッセージ送りは、テストで送り回数を数えられるよう既定で手動にする。
    localStorage:{getItem:key=>key==='starlight-rpg-message-mode'?storage[key]??'manual':saved, setItem:(key,value)=>storage[key]=value, removeItem:key=>delete storage[key]},
    console, setTimeout:fn=>{fn();return 1}, clearTimeout(){}, Math:Object.create(Math)
  };
  context.Math.random = () => .5;
  vm.createContext(context);
  context.GameData=JSON.parse(fs.readFileSync('content/game.json','utf8'));
  for(const file of ['shared/content.js','shared/rules.js','shared/quests.js','shared/crafting.js','shared/adventurers.js','dist/storage.js'])vm.runInContext(fs.readFileSync(file,'utf8'),context);
  // 通常戦の敵の数は既定で4体に固定する。ランダムな体数は encounter-size.test.cjs で確認する。
  if(encounterSize)context.GameRules.encounterSize=()=>encounterSize;
  vm.runInContext(fs.readFileSync('dist/combat.js','utf8'),context);
  vm.runInContext(source, context);
  // Existing progression tests traverse real, uneventful three-step routes.
  vm.runInContext(`function walkTo(id){if(!moveTo(id))return false;const previous=Math.random;Math.random=()=>.99;try{for(let i=0;i<3;i++)advanceTravel();}finally{Math.random=previous;}return !state.journey;}`,context);
  if(party) {
    // Engine regressions supply a command at the hero's slot; controller timing is tested separately.
    vm.runInContext(withoutScheduledRound(fs.readFileSync('dist/party.js','utf8')),context);
    vm.runInContext(`commandResolve=()=>{};partyRound=function(kind,skillId,itemId,skillTargetIndex=selectedEnemy){if(busy||!state.enemy)return;return executePartyRound(i=>Promise.resolve(i===0?{kind,skillId,itemId,skillTargetIndex}:{kind:'attack'}));};submitCommand=(...args)=>partyRound(...args);`,context);
  }
  if(party&&!manualMessages)vm.runInContext('waitForBattleMessage=()=>Promise.resolve()',context);
  return {run:code=>vm.runInContext(code,context), nodes, storage};
}
// マイクロタスクを数回進め、Promiseで続く戦闘処理を反映させる。
const flush=async()=>{for(let i=0;i<5;i++)await Promise.resolve();};
module.exports={boot,flush};
