// 本地收藏 / 备注 / 偏好存储（localStorage 封装，可注入适配器便于测试）。
// 只写本机，不上传任何数据；不做账号、不做云端同步。

const FAV_KEY = 'sd_favorites_v1';
const NOTE_KEY = 'sd_notes_v1';
const PREF_KEY = 'sd_prefs_v1';
const STATUS_KEY = 'sd_status_v1';

/** 本机自定义跟进状态（固定枚举；纯本地标记，不含日期、提醒或报名动作）。 */
export const STATUS_VALUES = ['想参加', '准备中', '已报名', '已参赛'];

function readJson(adapter, key, fallback) {
  try {
    const raw = adapter.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(adapter, key, value, markFailure) {
  try {
    adapter.setItem(key, JSON.stringify(value));
    markFailure(false); // 写入成功：清除写失败标记
  } catch {
    markFailure(true); // 配额超限 / 隐私模式等：置失败标记，不影响浏览
  }
}

export function createMemoryAdapter() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k)
  };
}

export function createBrowserAdapter() {
  if (typeof localStorage !== 'undefined') return localStorage;
  return createMemoryAdapter();
}

export function createStore(adapter) {
  const ad = adapter || createBrowserAdapter();
  let writeFailed = false;
  const markFailure = (failed) => { writeFailed = !!failed; };

  function getFavoriteIds() {
    const list = readJson(ad, FAV_KEY, []);
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
  }

  function setFavoriteIds(ids) { writeJson(ad, FAV_KEY, ids, markFailure); }

  function isFavorite(id) { return getFavoriteIds().includes(id); }

  function toggleFavorite(id) {
    const ids = getFavoriteIds();
    const idx = ids.indexOf(id);
    if (idx >= 0) { ids.splice(idx, 1); setFavoriteIds(ids); return false; }
    ids.push(id); setFavoriteIds(ids); return true;
  }

  function getNotes() {
    const notes = readJson(ad, NOTE_KEY, {});
    return notes && typeof notes === 'object' && !Array.isArray(notes) ? notes : {};
  }

  function getNote(id) { return getNotes()[id] || ''; }

  function setNote(id, note) {
    const notes = getNotes();
    const clean = String(note || '').trim();
    if (clean) notes[id] = clean;
    else delete notes[id];
    writeJson(ad, NOTE_KEY, notes, markFailure);
  }

  function getStatuses() {
    const statuses = readJson(ad, STATUS_KEY, {});
    const out = {};
    if (statuses && typeof statuses === 'object' && !Array.isArray(statuses)) {
      for (const [id, value] of Object.entries(statuses)) {
        if (STATUS_VALUES.includes(value)) out[id] = value;
      }
    }
    return out;
  }

  function getStatus(id) { return getStatuses()[id] || ''; }

  function setStatus(id, status) {
    const statuses = getStatuses();
    const clean = String(status || '').trim();
    if (!clean) delete statuses[id];
    else if (STATUS_VALUES.includes(clean)) statuses[id] = clean;
    else return;
    writeJson(ad, STATUS_KEY, statuses, markFailure);
  }

  function getPrefs() {
    const prefs = readJson(ad, PREF_KEY, {});
    return prefs && typeof prefs === 'object' && !Array.isArray(prefs) ? prefs : {};
  }

  function setPrefs(patch) {
    writeJson(ad, PREF_KEY, { ...getPrefs(), ...patch }, markFailure);
  }

  function exportLocal() {
    return {
      version: 2,
      exportedAt: new Date().toISOString(),
      favorites: getFavoriteIds(),
      notes: getNotes(),
      statuses: getStatuses()
    };
  }

  /**
   * 导入收藏/备注。
   * mode:
   *  - 'merge'（默认）：保留本机已有收藏与备注，追加备份中的新收藏；已有备注不被覆盖。
   *  - 'overwrite'：用备份替换本机全部收藏与备注（破坏性操作，调用方必须先二次确认）。
   * validIds 用于过滤未知条目，返回逐条错误信息。
   */
  function importLocal(payload, validIds, mode = 'merge') {
    const errors = [];
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { ok: false, errors: ['导入内容不是对象'], mode };
    const valid = new Set(validIds || []);
    const favorites = Array.isArray(payload.favorites) ? payload.favorites : [];
    const notes = payload.notes && typeof payload.notes === 'object' ? payload.notes : {};
    const statuses = payload.statuses && typeof payload.statuses === 'object' && !Array.isArray(payload.statuses) ? payload.statuses : {};

    const cleanFav = [];
    for (const id of favorites) {
      if (typeof id !== 'string') { errors.push('收藏条目 id 类型非法'); continue; }
      if (valid.size && !valid.has(id)) { errors.push(`未知赛事 id：${id}`); continue; }
      cleanFav.push(id);
    }
    const cleanNotes = {};
    for (const [id, text] of Object.entries(notes)) {
      if (valid.size && !valid.has(id)) { errors.push(`未知赛事 id：${id}`); continue; }
      if (typeof text !== 'string') { errors.push(`备注类型非法：${id}`); continue; }
      if (text.trim()) cleanNotes[id] = text.trim();
    }
    const cleanStatuses = {};
    for (const [id, value] of Object.entries(statuses)) {
      if (valid.size && !valid.has(id)) { errors.push(`未知赛事 id：${id}`); continue; }
      if (typeof value !== 'string' || !STATUS_VALUES.includes(value)) { errors.push(`跟进状态类型或取值非法：${id}`); continue; }
      cleanStatuses[id] = value;
    }

    const existingFav = getFavoriteIds();
    const existingNotes = getNotes();
    const existingStatuses = getStatuses();

    // 防误清：覆盖模式下若备份含未知 id / 非法类型条目，中止导入且不写入，
    // 避免一份半合法备份清掉本机已有收藏与备注。调用方（UI）仍需先两次确认。
    if (mode === 'overwrite' && errors.length > 0) {
      return {
        ok: false,
        errors,
        mode,
        aborted: true,
        count: existingFav.length,
        added: 0,
        existingFavorites: existingFav.length,
        existingNotes: Object.keys(existingNotes).length,
        existingStatuses: Object.keys(existingStatuses).length
      };
    }

    let nextFav;
    let nextNotes;
    let nextStatuses;
    let added = 0;
    if (mode === 'overwrite') {
      nextFav = [...new Set(cleanFav)];
      nextNotes = cleanNotes;
      nextStatuses = cleanStatuses;
    } else {
      // 合并：保留本机顺序与本机备注，仅追加备份中本机尚缺的收藏；已有备注/状态不被覆盖。
      const favSet = new Set(existingFav);
      nextFav = [...existingFav];
      for (const id of cleanFav) {
        if (!favSet.has(id)) { favSet.add(id); nextFav.push(id); added++; }
      }
      nextNotes = { ...existingNotes };
      for (const [id, text] of Object.entries(cleanNotes)) {
        if (!(id in nextNotes)) nextNotes[id] = text;
      }
      nextStatuses = { ...existingStatuses };
      for (const [id, value] of Object.entries(cleanStatuses)) {
        if (!(id in nextStatuses)) nextStatuses[id] = value;
      }
    }

    setFavoriteIds(nextFav);
    writeJson(ad, NOTE_KEY, nextNotes, markFailure);
    writeJson(ad, STATUS_KEY, nextStatuses, markFailure);
    return {
      ok: errors.length === 0,
      errors,
      mode,
      count: nextFav.length,
      added,
      existingFavorites: existingFav.length,
      existingNotes: Object.keys(existingNotes).length,
      existingStatuses: Object.keys(existingStatuses).length,
      statuses: Object.keys(nextStatuses).length
    };
  }

  function clearLocal() {
    ad.removeItem(FAV_KEY);
    ad.removeItem(NOTE_KEY);
    ad.removeItem(STATUS_KEY);
  }

  /** 最近一次本机写入是否失败（配额超限 / 隐私模式等）；供 UI 显示非阻断提示。 */
  function getStorageStatus() { return { failed: writeFailed }; }

  /**
   * 重试持久化探针：向偏好键做一次写入，探测本地存储是否恢复可写。
   * 成功则失败标记自动清除并返回 true；仍失败则保持标记、返回 false。
   */
  function retryPersist() {
    setPrefs({}); // 探针：重读并回写当前偏好，探测本地存储是否恢复可写
    return !writeFailed;
  }

  return {
    getFavoriteIds, isFavorite, toggleFavorite,
    getNote, getNotes, setNote,
    getStatuses, getStatus, setStatus,
    getPrefs, setPrefs,
    exportLocal, importLocal, clearLocal,
    getStorageStatus, retryPersist
  };
}
