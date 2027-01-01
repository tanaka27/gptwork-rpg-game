// 通常戦の敵の数（1〜4体）とボス戦の4体固定
const assert=require('node:assert/strict');
const {boot}=require('./boot.cjs');
const Rules=require('../../shared/rules.js');
assert.deepEqual([0,.249,.25,.5,.75,.999].map(v=>Rules.encounterSize(()=>v)),[1,1,2,3,4,4]);
let seed=7;const random=()=>(seed=seed*16807%2147483647)/2147483647;
const counts=[0,0,0,0];for(let i=0;i<8000;i++)counts[Rules.encounterSize(random)-1]++;
assert.ok(counts.every(n=>n>1800&&n<2200),'each size is equally likely: '+counts);
const seen=new Set(),pairs=new Set();
for(let i=0;i<200;i++){
 const game=boot(null,true,false,0);game.run('Math').random=random;
 game.run('startBattle(false,false,true)');
 const enemies=JSON.parse(game.run('JSON.stringify(state.enemies)')),table=JSON.parse(game.run('JSON.stringify(bestiary[0].slice(0,3).map(e=>e.id))'));
 seen.add(enemies.length);
 const others=enemies.slice(1).map(e=>e.id);
 assert.deepEqual(others,table.filter(id=>others.includes(id)),'companions come from the first three monsters without repeats, in table order');
 if(others.length===1)pairs.add(others[0]);
 assert.ok(enemies.every(e=>e.hp>0&&e.hp===e.max&&Number.isFinite(e.speed)));
}
assert.deepEqual([...seen].sort(),[1,2,3,4]);assert.equal(pairs.size,3,'a second enemy can be any of the three');
for(let i=0;i<20;i++){
 const game=boot(null,true,false,0);game.run('Math').random=random;
 game.run("state.node=mapNodes.find(n=>n.boss&&n.zone===0).id;state.kills[0]=zones[0].kills;startBattle(true)");
 assert.equal(game.run('state.enemies.length'),4);assert.equal(game.run('state.enemies[0].boss'),true);
}
console.log('PASS: normal encounters have one to four enemies with equal odds and boss battles keep four');
