'use strict';
// 主人公の既存フィールドは保持し、仲間と敵隊列を追加する。
const initialParty = GameData.rules.party.map(id => GameData.characters.find(c => c.id === id));
const partyNames = initialParty.map(c => c.name);
function allies() {
  const previous = state.companions || [],
    hasIds = previous.some(c => c.characterId);
  state.companions = initialParty.slice(1).map((character, i) => {
    const saved = previous.find(c => c.characterId === character.id) || (!hasIds ? previous[i] : null);
    return {
      ...saved,
      characterId: character.id,
      name: character.name,
      weapon: saved?.weapon ?? state.weapon,
      armor: saved?.armor ?? state.armor,
      hp: saved?.hp ?? allyStats(i + 1).maxHP,
      mp: saved?.mp ?? allyStats(i + 1).maxMP,
      speed: character.speed,
    };
  });
  GameRules.normalizeGear(state, GameData);
  return [
    { characterId: initialParty[0].id, name: partyNames[0], hp: state.hp, mp: state.mp, speed: initialParty[0].speed },
    ...state.companions,
  ];
}
function allyStats(i = actingAlly) {
  return GameRules.stats(state, GameData, i);
}
function allyMP(i = actingAlly) {
  return i ? state.companions[i - 1].mp : state.mp;
}
function setAllyMP(i, value) {
  if (i) state.companions[i - 1].mp = value;
  else state.mp = value;
}
function recoverParty(fraction = 1) {
  allies().forEach((a, i) => {
    setAllyHP(i, Math.max(a.hp, Math.ceil(allyStats(i).maxHP * fraction)));
    setAllyMP(i, Math.max(a.mp, Math.ceil(allyStats(i).maxMP * fraction)));
  });
}
function allyHP(i) {
  return i ? state.companions[i - 1].hp : state.hp;
}
function setAllyHP(i, hp) {
  if (i) state.companions[i - 1].hp = hp;
  else state.hp = hp;
  if (hp <= 0) {
    const id = initialParty[i]?.id;
    for (const buff of state.buffs || [])
      if (buff.characterId === id)
        log(`${partyNames[i]}の${skillList.find(skill => skill.id === buff.skillId)?.name || 'バフ'}が解除された。`);
    state.buffs = (state.buffs || []).filter(buff => buff.characterId !== id);
    state.debuffs = (state.debuffs || []).filter(record => !(record?.side === 'ally' && record.target === id));
  }
}
function allyDefense(i) {
  return GameRules.allyDefense(state, GameData, i);
}
function enemyIndexOf(enemy) {
  return battleEnemies().indexOf(enemy);
}
function debuffStatText(type) {
  return debuffStatLabels[type] || '能力';
}
function allyAttack(i) {
  return GameRules.allyAttack(state, GameData, i);
}
function skillTargetsAlly(skill) {
  return skill.effect === 'heal' || skill.effect === 'buff';
}
function speedOf(i) {
  return allyStats(i).speed;
}
// 同じ名前の敵には A・B… を付けて区別する。元の名前は baseName に残し、何度呼んでも同じ結果になる。
function labelDuplicateEnemies(enemies) {
  const groups = new Map();
  for (const e of enemies) {
    const base = e.baseName ?? e.name;
    groups.set(base, [...(groups.get(base) || []), e]);
  }
  for (const [base, list] of groups) {
    if (list.length < 2 || list.every(e => e.baseName === base)) continue;
    list.forEach((e, i) => {
      e.baseName = base;
      e.name = base + String.fromCharCode(65 + i);
    });
  }
}
function battleEnemies() {
  if (!state.enemy) {
    state.enemies = [];
    return [];
  }
  if (!state.enemies?.some(e => e.hp > 0)) state.enemies = [state.enemy];
  state.enemies.forEach((e, i) => {
    e.speed ??= 8 + state.zone * 4 + i * 3;
  });
  labelDuplicateEnemies(state.enemies);
  state.enemy = state.enemies.find(e => e.hp > 0) || state.enemy;
  return state.enemies;
}
function activeEnemies() {
  return battleEnemies().filter(e => e.hp > 0);
}
function roundOrder() {
  return [
    ...allies().map((a, i) => ({ side: 'ally', index: i, name: a.name, speed: speedOf(i), hp: allyHP(i) })),
    ...battleEnemies().map((e, i) => ({ side: 'enemy', index: i, name: e.name, speed: e.speed, hp: e.hp })),
  ]
    .filter(a => a.hp > 0)
    .sort((a, b) => b.speed - a.speed || (a.side === b.side ? a.index - b.index : a.side === 'ally' ? -1 : 1));
}
const originalRender = render,
  originalStart = startBattle,
  originalWin = win;
let selectedEnemy = 0;
let actingAlly = 0;
let selectedCharacter = null;
let pendingItem = null;
let pendingSkill = null;
let skillMenuMode = 'commands';
let roundActive = false,
  commandResolve = null;
function skillsForAlly(index = actingAlly) {
  const character = initialParty[index];
  return character ? GameRules.skillsForCharacter(GameData, character.id) : [];
}
function activeSkill(id, index = actingAlly) {
  return skillsForAlly(index).find(skill => skill.id === id);
}
function ownsSkill(skill, index = actingAlly) {
  return !!skill && GameRules.skillOwnerId(skill, GameData) === initialParty[index]?.id;
}
function scheduleRound() {
  return partyRound();
}
function waitForCommand(index) {
  actingAlly = index;
  pendingItem = null;
  pendingSkill = null;
  skillMenuMode = 'commands';
  $('subactions').innerHTML = '';
  busy = false;
  log(`${partyNames[index]}の番です。行動を選んでください。`);
  return new Promise(resolve => {
    commandResolve = resolve;
    render(false);
  });
}
function submitCommand(kind, skillId, itemId, skillTargetIndex = selectedEnemy) {
  if (!commandResolve || busy || allyHP(actingAlly) <= 0) return false;
  const skill = activeSkill(skillId);
  if (!['attack', 'guard', 'run', 'skill', 'item'].includes(kind)) return false;
  if (kind === 'run' && activeEnemies().some(e => e.boss)) {
    log('ボスからは逃げられない！');
    render(false);
    return false;
  }
  if (
    kind === 'skill' &&
    (!skill ||
      !ownsSkill(skill) ||
      state.lv < skill.lv ||
      allyMP() < skill.cost ||
      !validSkillTarget(skill, skillTargetIndex))
  )
    return false;
  if (kind === 'item' && (!state.items[itemId] || !validItemTarget(itemId, skillTargetIndex))) return false;
  const resolve = commandResolve;
  commandResolve = null;
  busy = true;
  if (kind !== 'item') {
    pendingItem = null;
    pendingSkill = null;
    skillMenuMode = 'commands';
  }
  $('subactions').innerHTML = '';
  resolve({ kind, skillId, itemId, skillTargetIndex });
  render(false);
  return true;
}
// ラウンド中のログをメッセージ窓で1件ずつ送る。自動送りでは一定時間で、手動送りではクリック等で進む。
let battleMessageResolve = null,
  battleMessageSeq = 0,
  battleMessageText = null,
  battleMessageTimer = null,
  pendingAnnouncement = null;
const battleMessages = [];
const messageModeKey = 'starlight-rpg-message-mode';
function messageAutoAdvance() {
  try {
    return localStorage.getItem(messageModeKey) !== 'manual';
  } catch {
    return true;
  }
}
function setMessageAutoAdvance(auto) {
  try {
    localStorage.setItem(messageModeKey, auto ? 'auto' : 'manual');
  } catch {}
  renderMessageMode();
}
function renderMessageMode() {
  const auto = messageAutoAdvance();
  $('messageMode').textContent = 'メッセージ送り：' + (auto ? '自動' : '手動');
  $('messageMode').ariaPressed = String(auto);
  $('messageNext').textContent = auto ? '自動で進みます（タップで次へ）▾' : 'クリック / タップで次へ ▾';
  renderBattleSpeed();
}
// 自動送りの速さ。手動送りでは使わないため、戦闘中かつ自動送りのときだけ切り替えボタンを出す。
const battleSpeedKey = 'starlight-rpg-battle-speed';
function battleSpeed() {
  try {
    return localStorage.getItem(battleSpeedKey) === '2' ? 2 : 1;
  } catch {
    return 1;
  }
}
function toggleBattleSpeed() {
  try {
    localStorage.setItem(battleSpeedKey, battleSpeed() === 2 ? '1' : '2');
  } catch {}
  renderBattleSpeed();
  // 表示中のメッセージにも、切り替えた速さをすぐ反映する。
  if (battleMessageTimer) scheduleAutoAdvance();
}
function renderBattleSpeed() {
  const fast = battleSpeed() === 2;
  $('battleSpeed').hidden = !state.enemy || !messageAutoAdvance();
  $('battleSpeed').textContent = '速さ ×' + (fast ? 2 : 1);
  $('battleSpeed').ariaPressed = String(fast);
}
function battleMessageDelay(message) {
  return Math.min(2600, 900 + 30 * String(message).length) / battleSpeed();
}
// 行動の宣言は保留し、続く結果のメッセージと1件にまとめる。
function announce(message) {
  pendingAnnouncement = message;
}
const originalLog = log;
log = function (message) {
  if (busy && pendingAnnouncement) {
    if (!message.startsWith(pendingAnnouncement)) message = pendingAnnouncement + ' ' + message;
    pendingAnnouncement = null;
  }
  originalLog(message);
  if (busy) battleMessages.push(message);
};
function advanceBattleMessage() {
  if (!battleMessageResolve) return;
  clearTimeout(battleMessageTimer);
  battleMessageTimer = null;
  const resolve = battleMessageResolve;
  battleMessageResolve = null;
  battleMessageText = null;
  resolve();
}
function scheduleAutoAdvance() {
  clearTimeout(battleMessageTimer);
  const current = battleMessageResolve;
  battleMessageTimer = setTimeout(() => {
    if (battleMessageResolve === current) advanceBattleMessage();
  }, battleMessageDelay(battleMessageText));
}
// メッセージを1件出すたびに通し番号を増やし、メッセージ欄の data-message-seq に出す（同じ文が続いても進んだと分かる）。
function waitForBattleMessage(message) {
  battleMessageText = message;
  battleMessageSeq += 1;
  if ($('fieldMessage').dataset) $('fieldMessage').dataset.messageSeq = String(battleMessageSeq);
  return new Promise(resolve => {
    battleMessageResolve = resolve;
    render(false);
    if (messageAutoAdvance()) scheduleAutoAdvance();
  });
}
async function showBattleMessages() {
  if (pendingAnnouncement) {
    const message = pendingAnnouncement;
    pendingAnnouncement = null;
    log(message);
  }
  while (battleMessages.length) await waitForBattleMessage(battleMessages.shift());
}
$('fieldMessage').onclick = advanceBattleMessage;
$('screen-adventure').addEventListener(
  'click',
  event => {
    if (!battleMessageResolve || event.target.closest?.('#battleSpeed')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    advanceBattleMessage();
  },
  true
);
$('fieldMessage').onkeydown = event => {
  if (battleMessageResolve && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    if (!event.repeat) advanceBattleMessage();
  }
};
function validSkillTarget(skill, index) {
  if (!Number.isInteger(index) || index < 0) return false;
  if (skill.effect === 'buff')
    return (
      !!state.enemy && index < allies().length && allyHP(index) > 0 && (skill.target !== 'self' || index === actingAlly)
    );
  if (skill.effect === 'heal')
    return index < allies().length && allyHP(index) > 0 && allyHP(index) < allyStats(index).maxHP;
  if (!state.enemy || index >= battleEnemies().length) return false;
  // 全体攻撃は、選んだ敵が先に倒れても生存中の敵がいれば発動する。
  return skillTargetsAllEnemies(skill) ? battleEnemies().some(e => e.hp > 0) : battleEnemies()[index].hp > 0;
}
function itemResource(id) {
  return consumables[id]?.effects[0]?.type === 'restoreMP' ? 'mp' : 'hp';
}
function validItemTarget(id, index) {
  if (!consumables[id] || !Number.isInteger(index) || index < 0 || index >= allies().length || allyHP(index) <= 0)
    return false;
  const resource = itemResource(id),
    member = allies()[index];
  return member[resource] < (resource === 'mp' ? allyStats(index).maxMP : allyStats(index).maxHP);
}
function applyItem(id, index) {
  if (!state.items[id] || !validItemTarget(id, index)) return false;
  const resource = itemResource(id),
    member = allies()[index],
    limit = resource === 'mp' ? allyStats(index).maxMP : allyStats(index).maxHP;
  const amount = Math.min(
    limit - member[resource],
    GameRules.effectAmount(consumables[id].effects[0], allyStats(index), CombatRules)
  );
  state.items[id]--;
  if (resource === 'hp') setAllyHP(index, member.hp + amount);
  else if (index) state.companions[index - 1].mp = member.mp + amount;
  else state.mp = member.mp + amount;
  log(`${consumables[id].name}で${partyNames[index]}の${resource.toUpperCase()}が${amount}回復。`);
  return true;
}
// 与えたダメージを敵ごとに数値で浮かべる。再描画しても経過時間から再生を続ける。
const damagePopupMs = 1400;
let damagePopups = [];
function showDamagePopups(enemies, hits) {
  const at = Date.now();
  damagePopups = hits.map(({ enemy, amount, critical }) => ({
    index: enemies.indexOf(enemy),
    amount,
    critical: !!critical,
    at,
  }));
}
function damagePopupHTML(index) {
  const now = Date.now();
  damagePopups = damagePopups.filter(p => now - p.at < damagePopupMs);
  return damagePopups
    .filter(p => p.index === index)
    .map(
      p =>
        `<span class="damage-popup${p.critical ? ' critical' : ''}" aria-hidden="true" style="animation-delay:-${Math.round(now - p.at)}ms">${p.amount}</span>`
    )
    .join('');
}
function enemyHPMeter(enemy) {
  const percent = Math.max(0, Math.min(100, enemy.max > 0 ? (enemy.hp / enemy.max) * 100 : 0));
  return `<span class="enemy-hp bar" role="meter" aria-label="${enemy.name}のHP" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(percent)}"><i style="width:${percent}%"></i></span>`;
}
function renderAdventureLayout() {
  const screen = $('screen-adventure'),
    battle = !!state.enemy || roundActive;
  screen.classList.toggle('battle-active', battle);
  screen.classList.toggle('battle-menu', battle && skillMenuMode !== 'commands' && !battleMessageResolve);
  screen.classList.toggle(
    'choosing-enemy',
    battle &&
      !!pendingSkill &&
      skillMenuMode === 'detail' &&
      ['damage', 'debuff'].includes(activeSkill(pendingSkill.id)?.effect)
  );
  // Battle messages belong to the field, above the party, not below commands.
  const party = $('partyStatus');
  const arena = document.querySelector?.('.arena'),
    command = document.querySelector?.('.command'),
    message = $('fieldMessage');
  if (arena && command) {
    const parent = battle ? arena : command;
    if (message.parentElement !== parent) parent.append(message);
  }
  // Debuff badges sit just under each enemy's HP bar, over the sprite, without changing the layout.
  for (const unit of $('enemy').querySelectorAll?.('.enemy-unit') || []) {
    const icons = unit.querySelector('.status-icons'),
      hp = unit.querySelector('.enemy-hp');
    if (icons && hp) icons.style.top = hp.offsetTop + hp.offsetHeight + 4 + 'px';
  }
  if (!party.querySelectorAll) return;
  party.querySelectorAll('.party-member').forEach((member, i) => {
    member.classList.toggle('acting', battle && i === actingAlly && !!commandResolve);
    member.querySelector('strong').dataset.level = state.lv;
  });
  if (arena) screen.style.setProperty('--party-height', party.getBoundingClientRect().height + 'px');
}
globalThis.addEventListener?.('resize', renderAdventureLayout);
$('battleSpeed').onclick = toggleBattleSpeed;
$('messageMode').onclick = () => setMessageAutoAdvance(!messageAutoAdvance());
renderMessageMode();
function renderSkillMenu() {
  const active = skillMenuMode !== 'commands';
  $('actions').hidden = active;
  $('subactions').hidden = active;
  $('battleOrder').hidden = active || !$('battleOrder').textContent;
  $('skillMenu').hidden = !active;
  if (!active) {
    $('skillMenu').innerHTML = '';
    return;
  }
  if (skillMenuMode === 'list') {
    const known = skillsForAlly().sort((a, b) => a.lv - b.lv),
      learned = known.filter(skill => state.lv >= skill.lv),
      nextLevel = known.find(skill => state.lv < skill.lv)?.lv;
    $('skillMenu').innerHTML =
      '<div class="skill-list" aria-label="スキル一覧">' +
      (learned
        .map(
          skill =>
            `<button type="button" data-action="skill:${skill.id}" ${busy || allyHP(actingAlly) <= 0 || allyMP() < skill.cost || (skill.effect !== 'heal' && !state.enemy) ? 'disabled' : ''}><span>${skill.name}<small>${skillTypeLabel(skill)}</small></span><small>消費MP <b>${skill.cost}</b></small></button>`
        )
        .join('') || `<p>${nextLevel ? `Lv.${nextLevel}で特技を習得します。` : '習得できる特技はありません。'}</p>`) +
      '</div><div class="skill-footer">' +
      btn('戻る', 'skill-back') +
      '<span>どのスキルをつかいますか？</span></div>';
    return;
  }
  if (pendingItem) {
    const item = consumables[pendingItem.id];
    $('skillMenu').innerHTML =
      `<article id="skillDetail"><h3>${item.name}<span>残り ${state.items[pendingItem.id]} 個</span></h3><p>${item.desc || ''}</p><p class="skill-target-note">${state.items[pendingItem.id] > 0 ? '回復する味方を選んでください。' : 'この道具はなくなりました。「戻る」で選び直してください。'}</p></article>` +
      btn('戻る', 'skill-back');
    return;
  }
  const skill = activeSkill(pendingSkill?.id);
  if (!skill) return;
  const description =
    skill.effect === 'heal'
      ? `味方1人のHPを最大${GameRules.skillAmount(skill, { wisdom: allyStats().wisdom, attack: allyStats().attack }, CombatRules)}回復します。`
      : skillDescription(skill);
  $('skillMenu').innerHTML =
    `<article id="skillDetail"><h3>${skill.name}<span>消費MP ${skill.cost}</span></h3><p>${skillTypeLabel(skill)} · ${description}</p><p class="skill-target-note">${skill.effect === 'buff' && skill.target === 'self' ? '自分を強化します。自分の状態欄を選んでください。' : skillTargetsAlly(skill) ? (skill.effect === 'buff' ? '強化する味方を選んでください。' : '回復する味方を選んでください。') : skillTargetsAllEnemies(skill) ? (skill.effect === 'debuff' ? '敵全体に効きます。フィールドの敵をどれか選んでください。' : '敵全体に当たります。フィールドの敵をどれか選んでください。') : skill.effect === 'debuff' ? 'どの敵の能力を下げますか？ フィールドの敵を選んでください。' : 'だれにつかいますか？ フィールドの敵を選んでください。'}</p></article>` +
    btn('スキル一覧へ戻る', 'skill-list');
}
function chooseSkillTarget(skill) {
  pendingSkill = { id: skill.id, inBattle: !!state.enemy };
  skillMenuMode = 'detail';
  showScreen('adventure');
  render(false);
}
function castPendingSkill(index, side) {
  const pending = pendingSkill,
    skill = activeSkill(pending?.id);
  if (
    skillMenuMode !== 'detail' ||
    !pending ||
    pending.inBattle !== !!state.enemy ||
    busy ||
    !skill ||
    !ownsSkill(skill) ||
    allyHP(actingAlly) <= 0 ||
    state.lv < skill.lv ||
    allyMP() < skill.cost ||
    (skillTargetsAlly(skill) ? 'ally' : 'enemy') !== side ||
    !validSkillTarget(skill, index)
  )
    return false;
  pendingItem = null;
  pendingSkill = null;
  skillMenuMode = 'commands';
  $('subactions').innerHTML = '';
  return useSkill(skill.id, index);
}

const characterPortraitFiles = { astel: 'astel', rina: 'rina', gald: 'gald', noel: 'noel' };
function characterPortrait(characterId) {
  const file = Object.hasOwn(characterPortraitFiles, characterId) ? characterPortraitFiles[characterId] : null;
  return file
    ? `<img class="character-portrait" src="assets/characters/${file}.png" alt="" width="512" height="512" decoding="async" draggable="false">`
    : '';
}
function buffIcons(index) {
  return GameRules.activeBuffs(state, GameData, index)
    .map(
      buff =>
        `<span class="buff-icon" role="img" aria-label="${buff.skill.name}：攻撃力${buff.effect.multiplier}倍、残り${buff.remainingTurns}ターン" title="${buff.skill.name}：攻撃力${buff.effect.multiplier}倍、残り${buff.remainingTurns}ターン"><span aria-hidden="true">⚔↑</span><b aria-hidden="true">${buff.remainingTurns}</b></span>`
    )
    .join('');
}
// 状態異常の出どころ（特技または魔物の行動）の名前。
function debuffSourceName(record) {
  if (record.side === 'enemy') return skillList.find(skill => skill.id === record.sourceId)?.name || '状態異常';
  for (const enemy of battleEnemies())
    for (const action of enemy.actions || []) if (action?.id === record.sourceId) return action.name;
  return '状態異常';
}
function debuffIconMarkup(record) {
  const label = `${debuffSourceName(record)}：${debuffStatText(record.type)}${record.multiplier}倍、残り${record.remainingTurns}ターン`;
  return `<span class="debuff-icon ${record.type}" role="img" aria-label="${label}" title="${label}"><span aria-hidden="true">${record.type === 'attackDown' ? '⚔↓' : '盾↓'}</span><b aria-hidden="true">${record.remainingTurns}</b></span>`;
}
function statusIcons(side, target, index) {
  const markup =
    (side === 'ally' ? buffIcons(index) : '') +
    GameRules.activeDebuffs(state, GameData, side, target).map(debuffIconMarkup).join('');
  return markup ? `<span class="status-icons">${markup}</span>` : '';
}
function debuffDetails(index) {
  const debuffs = GameRules.activeDebuffs(state, GameData, 'ally', initialParty[index]?.id);
  return (
    '<section class="debuff-details" aria-label="状態異常の詳細"><h3>状態異常</h3>' +
    (debuffs.length
      ? debuffs
          .map(
            record =>
              `<p><strong>${debuffSourceName(record)}</strong> · ${debuffStatText(record.type)}${record.multiplier}倍<br><span>残り${record.remainingTurns}ターン</span>（付与したターンを除き、ターン終了時に減少）</p>`
          )
          .join('')
      : '<p>状態異常はありません。</p>') +
    '</section>'
  );
}
function buffDetails(index) {
  const buffs = GameRules.activeBuffs(state, GameData, index);
  return (
    '<section class="buff-details" aria-label="バフの詳細"><h3>バフ</h3>' +
    (buffs.length
      ? buffs
          .map(
            buff =>
              `<p><strong>${buff.skill.name}</strong> · 攻撃力${buff.effect.multiplier}倍<br><span>残り${buff.remainingTurns}ターン</span>（付与したターンを除き、ターン終了時に減少）</p>`
          )
          .join('')
      : '<p>有効なバフはありません。</p>') +
    '</section>'
  );
}
function statusValueMarkup(label, value, base) {
  const direction =
    Number.isFinite(value) && Number.isFinite(base) ? (value > base ? 'up' : value < base ? 'down' : '') : '';
  const description = direction ? `${label} ${value}（基本値 ${base}より${direction === 'up' ? '上昇' : '下降'}）` : '';
  return `<dd${direction ? ` class="stat-${direction}" title="${description}" aria-label="${description}"` : ''}>${value}</dd>`;
}
function skillEffectDescription(skill) {
  const effect = skill.effects?.[0];
  if (skill.effect === 'buff')
    return `${skill.target === 'self' ? '自分' : '味方1人'}の攻撃力を${effect.multiplier}倍にする（${effect.turns}ターン）`;
  if (skill.effect === 'heal') return `HPを回復（${effect.base} + 賢さ × ${effect.power}）`;
  if (skill.effect === 'debuff')
    return `${debuffTargetText(skill)}の${debuffStatText(effect.type)}を${effect.multiplier}倍に下げる（${effect.turns}ターン）`;
  const area = skillTargetsAllEnemies(skill) ? '敵全体に' : '';
  if (skill.type === 'physical') return `${area}物理攻撃（${physicalPowerText(skill)}）`;
  return `${area}魔法攻撃（${effect.base} + 賢さ × ${effect.power}）`;
}
function characterSkillsMarkup(index) {
  const skills = skillsForAlly(index);
  return `<section class="character-skills" aria-label="${initialParty[index].name}の特技"><h3>固有特技</h3>${skills.length ? skills.map(skill => `<article class="character-skill"><div><strong>${skill.name}</strong><span>${state.lv >= skill.lv ? '習得済み' : `Lv.${skill.lv}で習得`}</span></div><p>消費MP ${skill.cost} · ${skillEffectDescription(skill)}</p></article>`).join('') : '<p>固有特技はありません。</p>'}</section>`;
}
// キャラクター詳細は「能力・装備・特技・状態」のタブで切り替える。選んだタブは人物を替えても保つ。
const characterTabs = [
  ['stats', '能力'],
  ['gear', '装備'],
  ['skills', '特技'],
  ['status', '状態'],
];
let characterTab = 'stats',
  characterGearDetail = null;
function characterGearMarkup(i, prefix) {
  const rows = ['weapon', 'armor']
    .map(slot => {
      const item = GameRules.memberGear(state, GameData, i, slot),
        id = item?.id,
        label = slot === 'weapon' ? '武器' : '防具';
      if (!item)
        return `<li class="character-gear-row empty"><span class="character-gear-slot">${label}</span><strong>なし</strong></li>`;
      const primary = item.type === 'weapon' ? '攻撃力' : '守備力';
      return `<li><button type="button" class="character-gear-row" data-character-gear="${id}" aria-label="${label}：${item.name}の詳細を見る" aria-expanded="${characterGearDetail === id}" aria-controls="${prefix}-gear-${slot}">${gearIconMarkup(item, 'character')}<span class="character-gear-slot">${label}</span><strong>${item.name}</strong><small><span class="rarity ${equipmentRarity(item)}">${gearRarityLabels[equipmentRarity(item)]}</span> · ${primary} +${item.value || 0}${item.bonusEffects?.length ? ` · 追加効果${item.bonusEffects.length}` : ''}</small><span class="character-gear-arrow" aria-hidden="true">›</span></button></li>`;
    })
    .join('');
  const details = ['weapon', 'armor']
    .map(slot => {
      const item = GameRules.memberGear(state, GameData, i, slot),
        id = item?.id;
      return item
        ? `<section class="gear-detail character-gear-detail" id="${prefix}-gear-${slot}" data-gear-detail="${id}" aria-label="${item.name}の詳細"${characterGearDetail === id ? '' : ' hidden'}>${gearInfoMarkup(item)}<div class="gear-detail-actions"><button type="button" data-character-gear-back="${id}">装備一覧へ戻る</button></div></section>`
        : '';
    })
    .join('');
  const showingDetail = ['weapon', 'armor'].some(
    slot => GameRules.memberGear(state, GameData, i, slot)?.id === characterGearDetail
  );
  return `<ul class="character-gear-list"${showingDetail ? ' hidden' : ''}>${rows}</ul>${details}<p class="character-gear-note">装備の付け替えは「もちもの」で行います。</p>`;
}
function characterStatusCard(a, i, headingId = 'characterName') {
  const prefix = headingId;
  const stats = `<dl>${[
    ['HP', `${allyHP(i)} / ${allyStats(i).maxHP}`],
    ['MP', `${a.mp} / ${allyStats(i).maxMP}`],
    ['攻撃力', allyAttack(i), allyStats(i).attack],
    ['守備力', allyDefense(i), allyStats(i).defense],
    ['賢さ', allyStats(i).wisdom],
    ['素早さ', speedOf(i)],
    ['うんのよさ', allyStats(i).luck],
    ['会心率', `${(CombatRules.criticalRate(allyStats(i).luck) * 100).toFixed(2)}%`],
  ]
    .map(([label, value, base]) => `<div><dt>${label}</dt>${statusValueMarkup(label, value, base)}</div>`)
    .join('')}</dl>`;
  const panels = {
    stats,
    gear: characterGearMarkup(i, prefix),
    skills: characterSkillsMarkup(i),
    status: buffDetails(i) + debuffDetails(i),
  };
  const tabs = characterTabs
    .map(
      ([key, label]) =>
        `<button type="button" role="tab" id="${prefix}-tab-${key}" data-character-tab="${key}" aria-selected="${characterTab === key}" aria-controls="${prefix}-panel-${key}" tabindex="${characterTab === key ? 0 : -1}">${label}</button>`
    )
    .join('');
  const panelMarkup = characterTabs
    .map(
      ([key]) =>
        `<div class="character-panel" role="tabpanel" id="${prefix}-panel-${key}" data-character-panel="${key}" aria-labelledby="${prefix}-tab-${key}"${characterTab === key ? '' : ' hidden'}>${panels[key]}</div>`
    )
    .join('');
  return `<article class="character-card" aria-label="${a.name}のステータス" data-character-card="${i}"><div class="character-heading">${characterPortrait(a.characterId)}<div class="character-name-stack"><h2 tabindex="-1" id="${headingId}">${a.name}</h2><small class="character-demographics">${initialParty[i].age}歳 · ${initialParty[i].gender}</small></div><span>Lv. ${state.lv} · ${allyHP(i) <= 0 ? '戦闘不能' : '行動可能'}</span></div><p>${i ? '仲間' : '主人公'} · ${initialParty[i].job || '冒険者'} · コマンド操作（レベル・経験値は旅団共通）</p><div class="character-tabs" role="tablist" aria-label="${a.name}の表示内容">${tabs}</div>${panelMarkup}</article>`;
}
function selectCharacterTab(card, key, focus = false) {
  if (!characterTabs.some(([tab]) => tab === key)) return;
  characterTab = key;
  for (const tab of card.querySelectorAll('[data-character-tab]')) {
    const selected = tab.dataset.characterTab === key;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    if (selected && focus) tab.focus();
  }
  for (const panel of card.querySelectorAll('[data-character-panel]'))
    panel.hidden = panel.dataset.characterPanel !== key;
}
function showCharacterGearDetail(card, id) {
  characterGearDetail = id;
  const list = card.querySelector('.character-gear-list');
  if (list) list.hidden = !!id;
  for (const detail of card.querySelectorAll('[data-gear-detail]')) detail.hidden = detail.dataset.gearDetail !== id;
  for (const row of card.querySelectorAll('[data-character-gear]'))
    row.setAttribute('aria-expanded', String(row.dataset.characterGear === id));
}
document.addEventListener('click', event => {
  const card = event.target.closest?.('[data-character-card]');
  if (!card) return;
  const tab = event.target.closest('[data-character-tab]');
  if (tab) return selectCharacterTab(card, tab.dataset.characterTab);
  const row = event.target.closest('[data-character-gear]');
  if (row && gear[row.dataset.characterGear]) {
    showCharacterGearDetail(card, row.dataset.characterGear);
    card.querySelector(`[data-gear-detail="${row.dataset.characterGear}"] h3`)?.focus();
    return;
  }
  const back = event.target.closest('[data-character-gear-back]');
  if (back) {
    showCharacterGearDetail(card, null);
    card.querySelector(`[data-character-gear="${back.dataset.characterGearBack}"]`)?.focus();
  }
});
document.addEventListener('keydown', event => {
  const tab = event.target.closest?.('[data-character-tab]');
  if (!tab) return;
  const keys = characterTabs.map(([key]) => key),
    index = keys.indexOf(tab.dataset.characterTab);
  const next =
    event.key === 'ArrowRight'
      ? keys[(index + 1) % keys.length]
      : event.key === 'ArrowLeft'
        ? keys[(index - 1 + keys.length) % keys.length]
        : event.key === 'Home'
          ? keys[0]
          : event.key === 'End'
            ? keys[keys.length - 1]
            : null;
  if (!next) return;
  event.preventDefault();
  selectCharacterTab(tab.closest('[data-character-card]'), next, true);
});
function canInspectCharacter() {
  return !busy && skillMenuMode === 'commands' && (state.enemy ? !!commandResolve : !roundActive);
}
function openCharacterStatus(index) {
  if (!canInspectCharacter() || !Number.isInteger(index)) return;
  const member = allies()[index];
  if (!member) return;
  characterGearDetail = null;
  modal(member.name + 'のステータス', '');
  $('modal').setAttribute('aria-labelledby', 'battleCharacterName');
  $('modalContent').innerHTML = characterStatusCard(member, index, 'battleCharacterName');
}
$('modal').addEventListener('close', () => {
  $('modal').removeAttribute('aria-labelledby');
});
document.addEventListener('click', event => {
  const button = event.target.closest('[data-battle-character]');
  if (button && !button.disabled) openCharacterStatus(Number(button.dataset.battleCharacter));
});
function renderCharacterScreen() {
  const members = allies();
  $('partyListView').hidden = selectedCharacter !== null;
  $('partyDetailView').hidden = selectedCharacter === null;
  $('characterList').innerHTML = members
    .map(
      (a, i) =>
        `<button type="button" class="character-row" data-character="${i}" aria-label="${a.name}・${initialParty[i].job || '冒険者'}のステータスを見る">${characterPortrait(a.characterId)}<span><strong>${a.name}</strong><small>${initialParty[i].job || '冒険者'} · Lv. ${state.lv} · ${allyHP(i) <= 0 ? '戦闘不能' : i ? 'コマンド操作' : '主人公'}</small></span><span class="character-row-hp">HP ${allyHP(i)} / ${allyStats(i).maxHP}<br>MP ${a.mp} / ${allyStats(i).maxMP}</span><span aria-hidden="true">›</span></button>`
    )
    .join('');
  const selected = members.map((a, i) => ({ a, i })).filter(({ i }) => i === selectedCharacter);

  $('partyDetails').innerHTML = selected.map(({ a, i }) => characterStatusCard(a, i)).join('');
}
const previousShowScreen = showScreen;
showScreen = function (name) {
  if (name !== 'adventure' && skillMenuMode !== 'commands') {
    pendingItem = null;
    pendingSkill = null;
    skillMenuMode = 'commands';
    render(false);
  }
  if (name !== 'bag' && gearDetailOrigin === 'bag' && selectedGearId) {
    selectedGearId = null;
    renderInventory();
  }
  if (name === 'party') {
    selectedCharacter = null;
    renderCharacterScreen();
  }
  previousShowScreen(name);
};
startBattle = function (boss = false, travelEncounter = false) {
  if (state.enemy || state.village || busy || (state.journey && (!travelEncounter || boss))) return;
  originalStart(boss, travelEncounter);
  if (!state.enemy) return;
  state.buffs = [];
  state.debuffs = [];
  damagePopups = [];
  const first = state.enemy;
  // 2体目以降はエリアの魔物表の先頭3種から重複なく選び、表の順に並べる。
  const others = [0, 1, 2],
    size = boss ? 4 : GameRules.encounterSize();
  while (others.length > size - 1) others.splice(Math.floor(Math.random() * others.length), 1);
  state.enemies = [
    first,
    ...others.map(i => {
      const e = bestiary[state.zone][i % bestiary[state.zone].length];
      return { ...e, hp: e.hp, max: e.hp, boss: false };
    }),
  ];
  state.enemies.forEach(
    (e, i) =>
      (e.speed =
        (e.speed ??
          (GameData.rules.battle.baseEnemySpeed ?? 8) + state.zone * (GameData.rules.battle.enemySpeedPerZone ?? 4)) +
        i * (GameData.rules.battle.slotSpeedStep ?? 3))
  );
  labelDuplicateEnemies(state.enemies);
  // 出現のログも区別した名前にそろえる。
  if (first.baseName && state.log[0] === `${first.baseName}が あらわれた！`)
    state.log[0] = `${first.name}が あらわれた！`;
  selectedEnemy = 0;
  render();
  scheduleRound();
};
render = function (persist = true) {
  GameRules.normalizeBuffs(state, GameData);
  GameRules.normalizeDebuffs(state, GameData);
  if (pendingItem && (pendingItem.inBattle !== !!state.enemy || allyHP(actingAlly) <= 0)) {
    pendingItem = null;
    skillMenuMode = 'commands';
  }
  allies();
  const enemies = battleEnemies();
  originalRender(false);
  if (pendingSkill) {
    const skill = activeSkill(pendingSkill.id);
    if (
      pendingSkill.inBattle !== !!state.enemy ||
      !skill ||
      !ownsSkill(skill) ||
      state.lv < skill.lv ||
      allyHP(actingAlly) <= 0
    ) {
      pendingItem = null;
      pendingSkill = null;
      skillMenuMode = 'commands';
    }
  }
  renderBattleSpeed();
  renderCharacterScreen();
  const pendingDetailSkill = skillMenuMode === 'detail' ? activeSkill(pendingSkill?.id) : null;
  const healingSkill = busy
    ? null
    : pendingItem
      ? consumables[pendingItem.id]
      : pendingDetailSkill && skillTargetsAlly(pendingDetailSkill)
        ? pendingDetailSkill
        : null;
  if (state.enemy && !(enemies[selectedEnemy]?.hp > 0)) selectedEnemy = enemies.findIndex(e => e.hp > 0);
  const allEnemySkill =
    !busy && state.enemy && pendingDetailSkill && skillTargetsAllEnemies(pendingDetailSkill)
      ? pendingDetailSkill
      : null;
  $('attributes').innerHTML += `<div>素早さ<b>${speedOf(0)}</b></div>`;
  const inspectCharacter = canInspectCharacter();
  $('partyStatus').innerHTML = allies()
    .map(
      (a, i) =>
        `<${healingSkill || inspectCharacter ? 'button' : 'div'} ${healingSkill ? `type="button" data-ally-target="${i}" aria-label="${a.name}に${healingSkill.name}を使う" ${busy || !(pendingItem ? state.items[pendingItem.id] > 0 && validItemTarget(pendingItem.id, i) : validSkillTarget(healingSkill, i)) ? 'disabled' : ''}` : inspectCharacter ? `type="button" data-battle-character="${i}" aria-haspopup="dialog" aria-label="${a.name}のステータスを見る"` : ''} class="party-member ${allyHP(i) <= 0 ? 'fallen' : ''}">${characterPortrait(a.characterId)}${statusIcons('ally', a.characterId, i)}<strong>${healingSkill ? '<span class="ally-target-marker" aria-hidden="true">▼</span>' : ''}${a.name}${allyHP(i) <= 0 ? ' · 戦闘不能' : ''}</strong>${meter('HP', allyHP(i), allyStats(i).maxHP)}${meter('MP', a.mp, allyStats(i).maxMP, 'mp')}</${healingSkill || inspectCharacter ? 'button' : 'div'}>`
    )
    .join('');
  if (state.enemy) {
    $('enemy').innerHTML = enemies
      .map(
        (e, i) =>
          `<button class="enemy-unit ${e.hp <= 0 ? 'fallen' : ''}" data-target="${i}" aria-pressed="${!healingSkill && (allEnemySkill ? e.hp > 0 : i === selectedEnemy)}" aria-label="${allEnemySkill ? `敵全体に${allEnemySkill.name}を使う（${e.name}）` : `${e.name}を攻撃対象に選択`}" ${e.hp <= 0 || busy || healingSkill ? 'disabled' : ''}><span class="enemy-target-marker" aria-hidden="true">▼</span>${e.hp > 0 ? statusIcons('enemy', i) : ''}${monster(e)}<strong>${e.name}</strong>${enemyHPMeter(e)}${damagePopupHTML(i)}</button>`
      )
      .join('');
    $('enemy').classList.toggle('all-targets', !!allEnemySkill);
    $('battleOrder').textContent =
      '行動順：' +
      roundOrder()
        .map(a => a.name)
        .join(' → ');
    $('commandTitle').textContent = partyNames[actingAlly] + 'の行動を選択';
  } else $('battleOrder').textContent = state.journey ? '道中では戦闘・何もなし・素材入手が起こります。' : '';
  renderSkillMenu();
  renderAdventureLayout();
  const waiting = !!battleMessageResolve;
  $('fieldMessage').classList.toggle('awaiting-click', waiting);
  $('fieldMessage').role = waiting ? 'button' : 'group';
  $('fieldMessage').tabIndex = waiting ? 0 : -1;
  $('messageNext').hidden = !waiting;
  if (battleMessageText !== null) $('latestLog').textContent = battleMessageText;
  $('reset').disabled = busy || roundActive;
  if (state.enemy)
    $('commandTitle').textContent = commandResolve
      ? partyNames[actingAlly] + 'の番：行動を選択'
      : '素早さ順に行動中（メッセージを送って進行）';
  if (persist && !busy && !roundActive) save();
};
async function partyRound() {
  if (!state.enemy || busy || roundActive) return;
  roundActive = true;
  while (state.enemy) await executePartyRound(waitForCommand);
  roundActive = false;
  render(false);
}
async function executePartyRound(getCommand) {
  const guarding = new Set();
  if (!state.enemy) return;
  const enemies = battleEnemies();
  busy = true;
  const order = roundOrder();
  state.lastRoundOrder = [];
  for (const actor of order) {
    if (!enemies.some(e => e.hp > 0) || !allies().some((a, i) => allyHP(i) > 0)) break;
    if (actor.side === 'ally') {
      const i = actor.index;
      if (allyHP(i) <= 0) continue;
      actingAlly = i;
      const { kind, skillId, itemId, skillTargetIndex = selectedEnemy } = await getCommand(i);
      let skill;
      {
        busy = true;
        skill = kind === 'skill' ? activeSkill(skillId, i) : null;
        if (kind === 'run') {
          announce('旅団は逃走を試みた！');
          if (allyHP(i) <= 0 || activeEnemies().some(e => e.boss)) {
            log('逃走できないため見送った。');
            await showBattleMessages();
            continue;
          }
          if (Math.random() < GameData.rules.battle.escapeRate) {
            state.buffs = [];
            state.debuffs = [];
            state.enemy = null;
            state.enemies = [];
            log('旅団は逃げきった。');
            await showBattleMessages();
            busy = false;
            actingAlly = 0;
            pendingItem = null;
            pendingSkill = null;
            skillMenuMode = 'commands';
            finishTravel();
            save();
            render(false);
            return;
          }
          log('逃げられなかった！');
          await showBattleMessages();
          continue;
        }
      }
      if (kind === 'skill' && !skill) {
        log('この人物はその特技を使えない。');
        await showBattleMessages();
        continue;
      }
      state.lastRoundOrder.push(actor.name);
      const announcement =
        kind === 'guard'
          ? `${actor.name}は身を守る！`
          : kind === 'item'
            ? `${actor.name}は${consumables[itemId].name}を使う！`
            : kind === 'skill'
              ? `${actor.name}の${skill.name}！`
              : `${actor.name}の攻撃！`;
      announce(announcement);
      if (
        allyHP(i) <= 0 ||
        (kind === 'skill' &&
          (!skill ||
            !ownsSkill(activeSkill(skillId, i), i) ||
            state.lv < skill.lv ||
            allyMP(i) < skill.cost ||
            !validSkillTarget(skill, skillTargetIndex)))
      ) {
        log('行動できないため、消費せず見送った。');
        await showBattleMessages();
        continue;
      }
      const targetIndex =
        kind === 'skill' && ['damage', 'debuff'].includes(skill.effect) ? skillTargetIndex : selectedEnemy;
      let target = enemies[targetIndex]?.hp > 0 ? enemies[targetIndex] : enemies.find(e => e.hp > 0);
      if (kind === 'guard') {
        guarding.add(i);
        setAllyMP(
          i,
          Math.max(allyMP(i), Math.min(allyStats(i).maxMP, allyMP(i) + GameData.rules.battle.guardMPRestore))
        );
      } else if (kind === 'item') {
        if (!applyItem(itemId, skillTargetIndex ?? 0)) log('道具の対象を回復できないため、消費せず見送った。');
      } else if (kind === 'skill') {
        if (skill.effect === 'buff') {
          if (
            allyMP(i) >= skill.cost &&
            validSkillTarget(skill, skillTargetIndex) &&
            GameRules.applyAttackBuff(state, GameData, skillTargetIndex, skill, i)
          ) {
            setAllyMP(i, allyMP(i) - skill.cost);
            const effect = skill.effects[0];
            log(`${partyNames[skillTargetIndex]}の攻撃力が${effect.multiplier}倍に上がった（${effect.turns}ターン）。`);
          } else log(`${skill.name}を使えないため、MPを消費せず見送った。`);
        } else if (skill.effect === 'debuff') {
          const effect = GameRules.debuffSkillEffect(skill),
            all = skillTargetsAllEnemies(skill),
            targets = all ? enemies.map((e, index) => index).filter(index => enemies[index].hp > 0) : [targetIndex],
            applied =
              effect && allyMP(i) >= skill.cost
                ? targets.filter(index => GameRules.applyDebuff(state, GameData, 'enemy', index, effect, skill.id))
                : [];
          if (applied.length) {
            setAllyMP(i, allyMP(i) - skill.cost);
            log(
              `${actor.name}の${skill.name}！ ${all ? `敵${applied.length}体` : enemies[applied[0]].name}の${debuffStatText(effect.type)}が${effect.multiplier}倍に下がった（${effect.turns}ターン）。`
            );
          } else log(`${skill.name}を使えないため、MPを消費せず見送った。`);
        } else if (skill.effect === 'heal') {
          if (allyMP(i) >= skill.cost && validSkillTarget(skill, skillTargetIndex)) {
            const healed = Math.min(
              allyStats(skillTargetIndex).maxHP - allyHP(skillTargetIndex),
              GameRules.skillAmount(skill, { wisdom: allyStats(i).wisdom, attack: allyStats(i).attack }, CombatRules)
            );
            setAllyMP(i, allyMP(i) - skill.cost);
            setAllyHP(skillTargetIndex, allyHP(skillTargetIndex) + healed);
            log(`${actor.name}の${skill.name}！ ${partyNames[skillTargetIndex]}のHPが${healed}回復。`);
          } else log(`${skill.name}の対象を回復できないため、MPを消費せず見送った。`);
        } else if (skillTargetsAllEnemies(skill)) {
          setAllyMP(i, allyMP(i) - skill.cost);
          const hits = enemies
            .filter(e => e.hp > 0)
            .map(e => {
              const result = GameRules.skillResult(
                skill,
                {
                  wisdom: allyStats(i).wisdom,
                  attack: allyAttack(i),
                  defense: GameRules.enemyDefense(state, GameData, enemyIndexOf(e)),
                  luck: allyStats(i).luck,
                },
                CombatRules
              );
              e.hp = Math.max(0, e.hp - result.amount);
              return { ...result, enemy: e };
            });
          showDamagePopups(enemies, hits);
          const average = Math.round(hits.reduce((sum, hit) => sum + hit.amount, 0) / hits.length),
            criticals = hits.filter(hit => hit.critical).length;
          log(
            `${actor.name}の${skill.name}！ ${criticals ? `会心の一撃${criticals > 1 ? '×' + criticals : ''}！ ` : ''}敵${hits.length}体に平均${average}のダメージ。`
          );
        } else {
          setAllyMP(i, allyMP(i) - skill.cost);
          const result = GameRules.skillResult(
              skill,
              {
                wisdom: allyStats(i).wisdom,
                attack: allyAttack(i),
                defense: GameRules.enemyDefense(state, GameData, enemyIndexOf(target)),
                luck: allyStats(i).luck,
              },
              CombatRules
            ),
            damage = result.amount;
          target.hp = Math.max(0, target.hp - damage);
          showDamagePopups(enemies, [{ enemy: target, amount: damage, critical: result.critical }]);
          log(`${actor.name}の${skill.name}！ ${result.critical ? '会心の一撃！ ' : ''}${target.name}に${damage}。`);
        }
      } else {
        const damage = CombatRules.physicalDamage({
          attack: allyAttack(i),
          defense: GameRules.enemyDefense(state, GameData, enemyIndexOf(target)),
          power: normalAttack.power,
        });
        target.hp = Math.max(0, target.hp - damage);
        showDamagePopups(enemies, [{ enemy: target, amount: damage }]);
        log(`${actor.name}の攻撃！ ${target.name}に${damage}。`);
      }
    } else {
      const enemy = enemies[actor.index];
      if (enemy.hp <= 0) continue;
      state.lastRoundOrder.push(actor.name);
      const enemyAction = GameRules.chooseEnemyAction(state, GameData, enemy);
      announce(enemyAction ? `${enemy.name}の${enemyAction.name}！` : `${enemy.name}の攻撃！`);
      const targets = allies()
        .map((a, i) => i)
        .filter(i => allyHP(i) > 0);
      if (enemyAction) {
        const effect = enemyAction.effects[0],
          all = enemyAction.target === 'allAllies',
          chosen = all ? targets : [targets[Math.floor(Math.random() * targets.length)]],
          applied = chosen.filter(index =>
            GameRules.applyDebuff(state, GameData, 'ally', initialParty[index].id, effect, enemyAction.id)
          );
        log(
          applied.length
            ? `${all ? `味方${applied.length}人` : partyNames[applied[0]]}の${debuffStatText(effect.type)}が${effect.multiplier}倍に下がった（${effect.turns}ターン）。`
            : `${enemy.name}の${enemyAction.name}は効かなかった。`
        );
      } else {
        const target = targets[Math.floor(Math.random() * targets.length)];
        const damage = CombatRules.physicalDamage({
          attack: GameRules.enemyAttack(state, GameData, actor.index),
          defense: allyDefense(target),
          strong: state.turn % GameData.rules.battle.strongEvery === 0,
          guard: guarding.has(target),
        });
        setAllyHP(target, Math.max(0, allyHP(target) - damage));
        log(`${enemy.name}の攻撃！ ${partyNames[target]}に${damage}。`);
      }
    }
    state.enemy = enemies.find(e => e.hp > 0) || enemies[0];
    render(false);
    await showBattleMessages();
  }
  if (enemies.some(e => e.hp > 0) && allies().some((a, i) => allyHP(i) > 0)) {
    for (const buff of GameRules.tickBuffs(state, GameData))
      log(`${partyNames[initialParty.findIndex(a => a.id === buff.characterId)]}の${buff.skill.name}の効果が切れた。`);
    for (const record of GameRules.tickDebuffs(state, GameData))
      log(
        `${record.side === 'ally' ? partyNames[initialParty.findIndex(a => a.id === record.target)] : enemies[record.target].name}の${debuffStatText(record.type)}が元に戻った。`
      );
    await showBattleMessages();
  }
  state.turn++;
  if (!allies().some((a, i) => allyHP(i) > 0)) {
    const lost = Math.floor(state.gold * GameData.rules.battle.rescueRate);
    state.gold -= lost;
    state.buffs = [];
    state.debuffs = [];
    state.enemy = null;
    state.enemies = [];
    state.journey = null;
    state.node = state.lastTown;
    state.zone = currentNode().zone;
    state.village = true;
    recoverParty();
    log(`旅団は全滅。救助費${lost} Gで街へ戻った。`);
  } else if (enemies.every(e => e.hp <= 0)) {
    state.buffs = [];
    state.debuffs = [];
    for (const e of [...enemies].sort((a, b) => Number(a.boss) - Number(b.boss))) {
      state.enemy = e;
      const oldLevel = state.lv;
      originalWin();
      if (e.boss || state.lv > oldLevel) recoverParty();
      await showBattleMessages();
    }
    state.enemies = [];
    state.companions.forEach(a => {
      a.hp = Math.max(1, a.hp);
    });
  } else state.enemy = enemies.find(e => e.hp > 0);
  await showBattleMessages();
  busy = false;
  actingAlly = 0;
  pendingItem = null;
  pendingSkill = null;
  skillMenuMode = 'commands';
  $('subactions').innerHTML = '';
  finishTravel();
  save();
  render(false);
}
combat = kind => submitCommand(kind);
useSkill = function (id, targetIndex = null) {
  const actorIndex = actingAlly,
    skill = activeSkill(id, actorIndex);
  if (
    !skill ||
    !ownsSkill(skill, actorIndex) ||
    busy ||
    (state.enemy && !commandResolve) ||
    allyHP(actorIndex) <= 0 ||
    state.lv < skill.lv ||
    allyMP(actorIndex) < skill.cost ||
    (skill.effect !== 'heal' && !state.enemy)
  )
    return false;
  if (targetIndex === null) {
    chooseSkillTarget(skill);
    return true;
  }
  if (!validSkillTarget(skill, targetIndex)) return false;
  if (state.enemy) {
    if (['damage', 'debuff'].includes(skill.effect)) selectedEnemy = targetIndex;
    return submitCommand('skill', id, null, targetIndex);
  }
  const healed = Math.min(
    allyStats(targetIndex).maxHP - allyHP(targetIndex),
    GameRules.skillAmount(
      skill,
      { wisdom: allyStats(actorIndex).wisdom, attack: allyStats(actorIndex).attack },
      CombatRules
    )
  );
  setAllyMP(actorIndex, allyMP(actorIndex) - skill.cost);
  setAllyHP(targetIndex, allyHP(targetIndex) + healed);
  log(`${partyNames[actorIndex]}の${skill.name}！ ${partyNames[targetIndex]}のHPが${healed}回復。`);
  render();
  return true;
};
useItem = function (id, targetIndex = null) {
  if (busy || allyHP(actingAlly) <= 0 || (state.enemy && !commandResolve) || !consumables[id] || !state.items[id])
    return false;
  if (targetIndex === null) {
    pendingSkill = null;
    pendingItem = { id, inBattle: !!state.enemy };
    skillMenuMode = 'detail';
    showScreen('adventure');
    render(false);
    return true;
  }
  if (!validItemTarget(id, targetIndex)) return false;
  pendingSkill = null;
  pendingItem = { id, inBattle: !!state.enemy };
  skillMenuMode = 'detail';
  if (state.enemy) return submitCommand('item', null, id, targetIndex);
  const used = applyItem(id, targetIndex);
  render();
  return used;
};
const originalRenderInventory = renderInventory;
renderInventory = function () {
  originalRenderInventory();
  const selector = `<label class="member-selector">操作する人物 <select id="inventoryCharacter" aria-label="操作する人物" ${state.enemy || busy ? 'disabled' : ''}>${initialParty.map((a, i) => `<option value="${i}" ${i === actingAlly ? 'selected' : ''}>${a.name}</option>`).join('')}</select><small>レベル・経験値と所持品は旅団共通。能力・装備は個別。</small></label>`;
  if (tab === 'skills') {
    $('inventory').innerHTML =
      skillsForAlly()
        .map(s =>
          itemRow(
            s,
            `${state.lv < s.lv ? 'Lv.' + s.lv + 'で習得' : skillDescription(s)} · MP ${s.cost}`,
            s.effect === 'heal' || s.effect === 'buff'
              ? btn(
                  '使う',
                  'skill:' + s.id,
                  '',
                  busy ||
                    allyHP(actingAlly) <= 0 ||
                    state.lv < s.lv ||
                    allyMP() < s.cost ||
                    (s.effect === 'buff' && !state.enemy)
                )
              : ''
          )
        )
        .join('') || '<p>この人物の特技はありません。</p>';
  } else if (tab === 'bag') {
    if (selectedGearId && gearDetailOrigin === 'bag' && ownedGearItem(selectedGearId))
      $('inventory').innerHTML = gearDetailMarkup(selectedGearId, 'bag');
    else
      $('inventory').innerHTML =
        Object.entries(consumables)
          .map(([id, a]) =>
            itemRow(
              a,
              `${a.desc} · ${state.items[id]} 個`,
              btn('使う', 'use:' + id, '', busy || !state.items[id] || allyHP(actingAlly) <= 0)
            )
          )
          .join('') +
        `<p>装備品（${GameRules.storedGearCount(state, GameData)} / ${GameRules.gearStorageLimit}本。装備中の品は数えません。1本を装着できるのは1人だけで、ほかの人の装備を選ぶと互いに交換します）</p>` +
        gearListControls() +
        gearInventoryRows(actingAlly);
  }
  if (tab !== 'materials') $('inventory').innerHTML = selector + $('inventory').innerHTML;
};
document.addEventListener('change', event => {
  if (event.target.id !== 'inventoryCharacter' || state.enemy || busy) return;
  const index = Number(event.target.value);
  if (!Number.isInteger(index) || index < 0 || index >= initialParty.length) return;
  actingAlly = index;
  pendingItem = null;
  pendingSkill = null;
  skillMenuMode = 'commands';
  render(false);
});
const originalAction = action;
action = function (a) {
  const [key, id, target] = a.split(':');
  if (key === 'cast') {
    const skill = activeSkill(id);
    if (pendingSkill?.id !== id || !skill || !ownsSkill(skill)) return false;
    return castPendingSkill(Number(target), skillTargetsAlly(skill) ? 'ally' : 'enemy');
  }
  if (busy) return;
  if (key === 'skills' || key === 'skill-list') {
    pendingItem = null;
    pendingSkill = null;
    skillMenuMode = 'list';
    $('subactions').innerHTML = '';
    render(false);
    return;
  }
  if (key === 'cancel-skill' || key === 'skill-back') {
    pendingItem = null;
    pendingSkill = null;
    skillMenuMode = 'commands';
    render(false);
    return;
  }
  if (key !== 'skill') {
    pendingItem = null;
    pendingSkill = null;
    skillMenuMode = 'commands';
  }
  if (key === 'equip') {
    equipOwnedGear(actingAlly, id);
    return;
  }
  if (a === 'rest' && state.village && !state.journey && !state.enemy) {
    const paid = state.gold >= GameData.rules.inn.price;
    if (paid) state.gold -= GameData.rules.inn.price;
    recoverParty(paid ? 1 : 0.5);
    log(paid ? '宿屋でひと休み。HP・MPが全回復！' : '宿代が足りない。村人の厚意でHP・MPが半分まで回復。');
    render();
    return;
  }
  originalAction(a);
};
document.addEventListener('click', event => {
  const button = event.target.closest('[data-target]');
  if (button && !button.disabled && !busy) {
    const index = Number(button.dataset.target);
    if (pendingSkill) {
      castPendingSkill(index, 'enemy');
      return;
    }
    selectedEnemy = index;
    render();
  }
});
document.addEventListener('click', event => {
  const button = event.target.closest('[data-ally-target]');
  if (button && !button.disabled && !busy) {
    if (pendingItem) {
      if (pendingItem.inBattle === !!state.enemy) useItem(pendingItem.id, Number(button.dataset.allyTarget));
    } else castPendingSkill(Number(button.dataset.allyTarget), 'ally');
  }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !busy && skillMenuMode !== 'commands') {
    pendingItem = null;
    pendingSkill = null;
    skillMenuMode = 'commands';
    render(false);
  }
});
document.addEventListener('click', event => {
  const button = event.target.closest('[data-character]');
  if (button) {
    const index = Number(button.dataset.character);
    if (Number.isInteger(index) && index >= 0 && index < allies().length) {
      selectedCharacter = index;
      characterGearDetail = null;
      renderCharacterScreen();
      $('characterName').focus();
    }
  }
});
$('backToParty').onclick = () => {
  const index = selectedCharacter;
  selectedCharacter = null;
  renderCharacterScreen();
  document.querySelector(`[data-character="${index}"]`)?.focus();
};
const originalResetAdventure = resetAdventure;
resetAdventure = function () {
  if (busy || roundActive) return;
  actingAlly = 0;
  pendingItem = null;
  pendingSkill = null;
  skillMenuMode = 'commands';
  originalResetAdventure();
};
$('help').addEventListener('click', () => {
  $('modalContent').innerHTML +=
    '<p>旅団は最大4人、敵は1〜4体（ボス戦は4体）。全員をコマンド操作できます。戦闘開始後は素早さ順に進み、各人の番で行動を選択します。能力・装備・HP・MPは個別、レベルと経験値は旅団共通です。もちものの操作する人物で、非戦闘の回復スキル使用者と装備対象を選べます。装備は1本ずつ所持し、旅団のレベルが装備レベル以上なら誰でも装着できます。1本を装着できるのは1人だけで、ほかの人が着けている装備を選ぶと互いの装備を交換します。装着していない装備は30本まで持てます。装備の一覧は並べ替え・絞り込みができ、詳細では装着中の装備との能力の差を確認できます。街では装着していない装備を、確認してから売却できます。防御は選択後からラウンド終了まで有効です。素早さが高い順に行動し、戦闘不能者は行動しません。戦闘メッセージ待ちでは、背景・暗いコマンド部分・メッセージ窓をクリック（タップ）して先へ進めます。行動の開始メッセージを送ると、その行動のダメージ・回復を反映します。結果のメッセージを送るまで次の行動には進みません。報酬もクリックして確認します。フォーカスしてEnter・スペースでも操作できます。非戦闘時の通常操作中と、戦闘中の各人のコマンド入力待ちでは、味方の状態欄をクリックするとステータスを確認できます。閉じる・Escで戻ります。敵の行動・味方の結果表示中は味方欄のクリックでも戦闘メッセージが進みます。スキル・道具の選択中には開きません。道具を選んだら味方の状態欄をクリックして使います。使用後も対象選択にとどまり、同じ道具を続けて使えます。戦闘中は次の味方の番まで再使用できません。満タン・戦闘不能の味方は対象外です。戻る・Escでは道具もターンも消費しません。「スキル」でコマンドを一覧へ切り替え、スキルの詳細を確認したらフィールドの敵または上部の味方をクリックして発動します。「戻る」でコマンドへ戻れます。選択のキャンセルではMP・ターンを消費しません。Lv.2で習得する特技「鼓舞」は戦闘中に味方1人の攻撃力を1.5倍にし、3ターン継続します。同じ効果は重ならず再使用で残数を更新。付与したターンは減らず、次のターン終了から減少します。画像上の剣↑と残数が目印で、ステータス詳細から効果を確認できます。攻撃力は補正後の値を表示し、上昇中は青、下降中は赤になります。戦闘終了・戦闘不能で解除されます。状態異常の「攻撃力ダウン」「守備力ダウン」は、リナ・ノエル（Lv.3）、ガルド・アステル（Lv.6）の弱体特技で敵にかけられます。月影の遺跡より先の一部の魔物とボスも、通常攻撃の代わりに味方へかけてくることがあります（3ターン目ごとの強攻撃のターンを除く）。同じ種類は重ならず、かけ直すと残りターンを更新します。赤い剣↓・盾↓と残数が目印で、敵の絵の上と味方の状態欄に表示されます。強化と同じくターン終了時に減り、戦闘終了・戦闘不能・撃破で解除されます。守備力が下がっている間はステータス詳細で赤く表示します。宿屋で全員回復します。</p>';
});
allies();
render();
if (state.enemy) scheduleRound();
