'use strict';
(() => {
  const date = value => new Date(value).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }) + '（日本時間）';
  const button = $('cloudSave'),
    dialog = $('cloudDialog'),
    status = $('cloudStatus');
  let remote = null;
  async function api(path, options = {}) {
    const response = await fetch(path, { ...options, headers: { 'content-type': 'application/json' } }),
      result = await response.json();
    if (!response.ok) throw new Error(result.error || '接続できません');
    return result;
  }
  function summary(saved) {
    return saved
      ? 'Lv. ' + saved.lv + ' / ' + (nodeById(saved.node)?.name || saved.node) + ' / ' + saved.gold + ' G'
      : 'まだ保存されていません';
  }
  async function refresh() {
    status.textContent = '読み込み中…';
    $('localSaveInfo').textContent = summary(state);
    $('exportSave').disabled = $('importSave').disabled = busy || roundActive;
    try {
      remote = await api('/api/save');
      $('remoteSaveInfo').textContent = summary(remote.state);
      $('restoreCloud').disabled = !remote.state || busy || roundActive;
      $('uploadCloud').disabled = busy || roundActive;
      status.textContent = remote.state ? '更新: ' + date(remote.updatedAt) : '最初の保存で現在の進行を取り込みます。';
      const history = await api('/api/save/history');
      $('cloudHistory').replaceChildren();
      for (const entry of history.history) {
        const option = document.createElement('option');
        option.value = entry.id;
        option.textContent = '版 ' + entry.revision + ' · ' + date(entry.created_at);
        $('cloudHistory').append(option);
      }
      $('restoreHistory').disabled = !history.history.length || busy || roundActive;
    } catch (error) {
      status.textContent = error.message;
      $('uploadCloud').disabled = true;
      $('restoreCloud').disabled = true;
      $('restoreHistory').disabled = true;
    }
  }
  button.disabled = !!window.GamePreview;
  button.onclick = () => {
    if (busy || roundActive) return;
    dialog.showModal();
    refresh();
  };
  $('closeCloud').onclick = () => dialog.close();
  $('uploadCloud').onclick = async () => {
    if (busy || roundActive || !remote) return;
    if (remote.state && !confirm('現在の進行でバックアップを更新しますか？ 更新前のバックアップは履歴へ残します。'))
      return;
    try {
      status.textContent = '保存中…';
      $('uploadCloud').disabled = true;
      await api('/api/save', { method: 'PUT', body: JSON.stringify({ state, revision: remote.revision }) });
      await refresh();
      status.textContent = 'バックアップに保存しました。ブラウザ内の自動保存も残っています。';
    } catch (error) {
      status.textContent = error.message + ' ローカルの進行は保持されています。';
      $('uploadCloud').disabled = false;
    }
  };
  async function restore(saved) {
    if (busy || roundActive) return;
    // 抽選ルールの変更前に保存した装備も、読み込み時と同じ正規化を通してから検証する。
    saved = SaveRules.prepareForLoad(saved, GameData);
    const errors = SaveRules.validate(saved, GameData);
    if (errors.length) throw new Error(errors.join('\n'));
    if (!confirm('このセーブを復元しますか？ 現在の進行は復元前バックアップとしてこのブラウザへ残します。')) return;
    localStorage.setItem('starlight-before-cloud-restore', JSON.stringify(state));
    GameStorage.write(saved);
    location.reload();
  }
  // 書き出したファイルのほか、GET /api/save の応答（{state, revision, updatedAt}）を保存したファイルも読み込める。
  function savedStateFrom(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('JSONファイルとして読み込めません。');
    }
    const saved = data?.state ?? data;
    if (![1, 2].includes(saved?.v)) throw new Error('このゲームのセーブデータではありません。');
    return saved;
  }
  $('exportSave').onclick = () => {
    if (busy || roundActive) return;
    const exportedAt = new Date().toISOString();
    const url = URL.createObjectURL(
      new Blob([JSON.stringify({ format: 'starlight-rpg-save', exportedAt, state })], { type: 'application/json' })
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = 'starlight-save-' + exportedAt.slice(0, 19).replace(/[-:]/g, '').replace('T', '-') + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = '現在の進行をファイルへ書き出しました。';
  };
  $('importSave').onchange = async () => {
    const input = $('importSave'),
      file = input.files[0];
    if (!file) return;
    try {
      await restore(savedStateFrom(await file.text()));
    } catch (error) {
      status.textContent = error.message + ' 現在の進行は変更していません。';
    } finally {
      input.value = '';
    }
  };
  $('restoreCloud').onclick = () => restore(remote.state).catch(error => (status.textContent = error.message));
  $('restoreHistory').onclick = async () => {
    try {
      const id = $('cloudHistory').value;
      if (id) await restore((await api('/api/save/history/' + encodeURIComponent(id))).state);
    } catch (error) {
      status.textContent = error.message;
    }
  };
})();
