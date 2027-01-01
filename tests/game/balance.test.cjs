// 難易度の目安（GAME_SPEC「魔物・素材」）: 雑魚は短時間で倒せ、最後のボスは「こうげき」だけでは勝てないが、特技と回復で勝てる。装備は初期のまま
const assert=require('node:assert/strict');
const {boot}=require('./boot.cjs');
let seed=11;const random=()=>(seed=seed*16807%2147483647)/2147483647;
const SETUP=`
async function trial(zone,lv,boss,skills){
 state.lv=lv;state.zone=zone;state.kills[zone]=zones[zone].kills;state.node=mapNodes.find(n=>n.zone===zone&&(boss?n.boss:!n.town&&!n.boss)).id;
 state.hp=maxhp();state.mp=maxmp();state.companions.forEach((c,i)=>{c.hp=allyStats(i+1).maxHP;c.mp=allyStats(i+1).maxMP});
 startBattle(boss,false,!boss);const size=state.enemies.length,before=state.total;let commands=0;
 while(state.enemy)await executePartyRound(async i=>{
  commands++;selectedEnemy=state.enemies.map((e,k)=>k).filter(k=>state.enemies[k].hp>0).sort((a,b)=>!!state.enemies[a].boss-!!state.enemies[b].boss||state.enemies[a].hp-state.enemies[b].hp)[0];
  if(!skills)return {kind:'attack'};
  const low=allies().map((a,k)=>k).filter(k=>allyHP(k)>0).sort((a,b)=>allyHP(a)/allyStats(a).maxHP-allyHP(b)/allyStats(b).maxHP)[0],hurt=allyHP(low)/allyStats(low).maxHP<.5;
  const skill=GameData.skills.filter(s=>ownsSkill(s,i)&&state.lv>=s.lv&&allyMP(i)>=s.cost&&(hurt&&s.effect==='heal'||s.effect==='damage'&&s.target!=='allEnemies')).sort((a,b)=>(b.effect==='heal')-(a.effect==='heal')||b.power-a.power)[0];
  return skill?{kind:'skill',skillId:skill.id,skillTargetIndex:skill.effect==='heal'?low:selectedEnemy}:{kind:'attack'};
 });
 return JSON.stringify({size,commands,win:state.total>before});
}`;
async function run(count,...args){
 const results=[];
 for(let n=0;n<count;n++){const game=boot(null,true,false,0);game.run('Math').random=random;game.run(SETUP);results.push(JSON.parse(await game.run(`trial(${args.join(',')})`)));}
 return {perEnemy:results.reduce((sum,r)=>sum+r.commands,0)/results.reduce((sum,r)=>sum+r.size,0),wins:results.filter(r=>r.win).length/count};
}
(async()=>{
 for(const [zone,lv] of [[0,1],[1,5],[2,8]]){
  const normal=await run(40,zone,lv,false,false);
  assert.ok(normal.perEnemy<5,`area ${zone}: normal enemies fall quickly (${normal.perEnemy})`);
  assert.ok(normal.wins>=.9,`area ${zone}: normal fights are winnable (${normal.wins})`);
 }
 for(const [zone,lv] of [[0,3],[1,7],[2,10]]){
  const {wins}=await run(20,zone,lv,true,true);
  assert.ok(wins>=.9,`area ${zone}: the boss falls to skills and healing (${wins})`);
 }
 const {wins}=await run(20,2,10,true,false);
 assert.ok(wins<=.3,`attacking alone rarely beats the last boss (${wins})`);
 console.log('PASS: short normal fights, bosses winnable with skills, attack-only falls short at the last boss');
})().catch(error=>{console.error(error);process.exitCode=1;});
