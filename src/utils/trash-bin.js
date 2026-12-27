const fs = require('fs');
const path = require('path');
const config = require('../config');
const db = require('../db/database');
const { collectReferencedUploadUrls } = require('./media-cleanup');

const TRASH_RETENTION_DAYS = 30;
const TRASH_MAX_ITEMS = 500;

const ENTITY_META = {
  news: { label: '新闻动态', scope: 'general', restoreOrder: 10 },
  notice: { label: '通知公告', scope: 'general', restoreOrder: 10 },
  resource: { label: '资料下载', scope: 'general', restoreOrder: 10 },
  publisher: { label: '发布人选项', scope: 'general', restoreOrder: 10 },
  team: { label: '球队', scope: 'football', restoreOrder: 20 },
  player: { label: '球员', scope: 'football', restoreOrder: 25 },
  referee: { label: '裁判员', scope: 'football', restoreOrder: 25 },
  archive: { label: '赛事', scope: 'football', restoreOrder: 30 },
  archive_team: { label: '参赛球队名单', scope: 'football', restoreOrder: 40 },
  archive_official: { label: '球队官员', scope: 'football', restoreOrder: 50 },
  archive_roster: { label: '参赛名单球员', scope: 'football', restoreOrder: 50 },
  match: { label: '比赛场次', scope: 'football', restoreOrder: 60 },
  match_event: { label: '赛况记录', scope: 'football', restoreOrder: 70 },
};

function safeJsonParse(raw, fallback) {
  try {
    return JSON.parse(raw);
  } catch (_) {
    return fallback;
  }
}

function getAllowedScopesForRole(role) {
  if (role === 'match_admin') return ['football'];
  return ['general', 'football'];
}

function getTableColumns(tableName) {
  const rows = db.all(`PRAGMA table_info(${tableName})`);
  return rows.map((r) => String(r.name)).filter(Boolean);
}

function insertRowPreserveId(tableName, rowObj, overrides = {}) {
  const cols = getTableColumns(tableName);
  const colSet = new Set(cols);
  const data = { ...(rowObj || {}), ...(overrides || {}) };
  const origId = data.id !== undefined && data.id !== null ? Number(data.id) : null;

  let includeId = false;
  if (origId && Number.isInteger(origId) && origId > 0 && colSet.has('id')) {
    const existing = db.get(`SELECT id FROM ${tableName} WHERE id = ?`, [origId]);
    if (!existing) includeId = true;
  }

  const insertCols = cols.filter((c) => {
    if (c === 'id' && !includeId) return false;
    return Object.prototype.hasOwnProperty.call(data, c) && data[c] !== undefined;
  });

  const placeholders = insertCols.map(() => '?').join(', ');
  const values = insertCols.map((c) => data[c]);
  const res = db.run(
    `INSERT INTO ${tableName} (${insertCols.join(', ')}) VALUES (${placeholders})`,
    values,
    { persist: false }
  );
  return includeId ? origId : Number(res.lastInsertRowid);
}

function pushTrashRecord({ entityType, entityId, title, summary = '', payload, user }) {
  const meta = ENTITY_META[entityType] || { label: entityType, scope: 'general' };
  const nowMs = Date.now();
  const deletedAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + TRASH_RETENTION_DAYS * 24 * 3600 * 1000).toISOString();

  const res = db.run(
    `INSERT INTO recycle_bin (
      entity_type, entity_id, entity_label, title, summary, permission_scope,
      payload_json, deleted_by_user_id, deleted_by_username, deleted_by_uid, deleted_at, expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      entityType,
      Number(entityId || 0),
      meta.label,
      String(title || '').trim().slice(0, 200) || `${meta.label} #${entityId}`,
      String(summary || '').trim().slice(0, 300),
      meta.scope,
      JSON.stringify(payload || {}),
      user && user.id ? Number(user.id) : null,
      user && user.username ? String(user.username) : '',
      user && user.account_uid ? String(user.account_uid) : '',
      deletedAt,
      expiresAt,
    ],
    { persist: false }
  );

  // 超出容量上限时仅自动淘汰最旧记录，避免免费主机数据库膨胀
  const cntRow = db.get('SELECT COUNT(*) AS cnt FROM recycle_bin');
  const cnt = Number((cntRow && cntRow.cnt) || 0);
  if (cnt > TRASH_MAX_ITEMS) {
    const excess = cnt - TRASH_MAX_ITEMS;
    db.run(
      `DELETE FROM recycle_bin WHERE id IN (SELECT id FROM recycle_bin ORDER BY deleted_at ASC, id ASC LIMIT ?)`,
      [excess],
      { persist: false }
    );
  }

  return Number(res.lastInsertRowid);
}

function cleanupUnreferencedResourceFiles(fileUrls) {
  const candidates = (Array.isArray(fileUrls) ? fileUrls : [])
    .map((u) => String(u || '').trim())
    .filter((u) => u.startsWith('/uploads/files/'));
  if (!candidates.length) return 0;

  const refs = collectReferencedUploadUrls();
  const resolvedRoot = path.resolve(config.UPLOAD_DIR);
  let removed = 0;

  for (const url of new Set(candidates)) {
    if (refs.has(url)) continue;
    const rel = url.slice('/uploads/'.length);
    const absPath = path.resolve(resolvedRoot, rel);
    if (!absPath.startsWith(resolvedRoot + path.sep)) continue;
    try {
      if (fs.existsSync(absPath)) {
        fs.unlinkSync(absPath);
        removed += 1;
      }
    } catch (_) {
      // 忽略单文件清理异常
    }
  }
  return removed;
}

function collectResourceUrlsFromTrashRows(rows) {
  const urls = [];
  for (const r of rows || []) {
    if (r.entity_type !== 'resource') continue;
    const p = safeJsonParse(r.payload_json, null);
    if (p && p.row && p.row.file_url) urls.push(p.row.file_url);
  }
  return urls;
}

function purgeExpiredTrashItems() {
  const nowIso = db.nowIso();
  const expiredRows = db.all('SELECT id, entity_type, payload_json FROM recycle_bin WHERE expires_at <= ?', [nowIso]);
  if (!expiredRows.length) return 0;
  const resourceUrls = collectResourceUrlsFromTrashRows(expiredRows);
  db.run('DELETE FROM recycle_bin WHERE expires_at <= ?', [nowIso]);
  cleanupUnreferencedResourceFiles(resourceUrls);
  return expiredRows.length;
}

function countTrashForRole(role) {
  const scopes = getAllowedScopesForRole(role);
  const placeholders = scopes.map(() => '?').join(', ');
  const row = db.get(
    `SELECT COUNT(*) AS cnt FROM recycle_bin WHERE permission_scope IN (${placeholders})`,
    scopes
  );
  return Number((row && row.cnt) || 0);
}

function formatTrashListItem(r) {
  const nowMs = Date.now();
  const expMs = Date.parse(r.expires_at || '') || nowMs;
  const remainingDays = Math.max(0, Math.ceil((expMs - nowMs) / (24 * 3600 * 1000)));
  return {
    id: Number(r.id),
    entity_type: r.entity_type,
    entity_id: Number(r.entity_id || 0),
    entity_label: r.entity_label || (ENTITY_META[r.entity_type] && ENTITY_META[r.entity_type].label) || r.entity_type,
    title: r.title || '',
    summary: r.summary || '',
    permission_scope: r.permission_scope || 'general',
    deleted_by_user_id: r.deleted_by_user_id ? Number(r.deleted_by_user_id) : null,
    deleted_by_username: r.deleted_by_username || '',
    deleted_by_uid: r.deleted_by_uid || '',
    deleted_at: r.deleted_at,
    expires_at: r.expires_at,
    remaining_days: remainingDays,
  };
}

function listTrashItems(user, { type = '', q = '' } = {}) {
  purgeExpiredTrashItems();
  const scopes = getAllowedScopesForRole(user && user.role);
  const scopePlaceholders = scopes.map(() => '?').join(', ');

  const allScoped = db.all(
    `SELECT entity_type, COUNT(*) AS cnt
     FROM recycle_bin
     WHERE permission_scope IN (${scopePlaceholders})
     GROUP BY entity_type`,
    scopes
  );
  const countsByType = {};
  let totalAll = 0;
  for (const row of allScoped) {
    countsByType[row.entity_type] = Number(row.cnt || 0);
    totalAll += Number(row.cnt || 0);
  }

  const where = [`permission_scope IN (${scopePlaceholders})`];
  const params = [...scopes];
  if (type && type !== '全部' && ENTITY_META[type]) {
    where.push('entity_type = ?');
    params.push(type);
  }
  const kw = String(q || '').trim();
  if (kw) {
    where.push('(title LIKE ? OR summary LIKE ? OR deleted_by_username LIKE ? OR entity_label LIKE ?)');
    const like = `%${kw}%`;
    params.push(like, like, like, like);
  }

  const rows = db.all(
    `SELECT id, entity_type, entity_id, entity_label, title, summary, permission_scope,
            deleted_by_user_id, deleted_by_username, deleted_by_uid, deleted_at, expires_at
     FROM recycle_bin
     WHERE ${where.join(' AND ')}
     ORDER BY deleted_at DESC, id DESC`,
    params
  );

  return {
    items: rows.map(formatTrashListItem),
    total: rows.length,
    total_all: totalAll,
    counts_by_type: countsByType,
    retention_days: TRASH_RETENTION_DAYS,
    can_purge: Boolean(user && user.role === 'superadmin'),
  };
}

function parseHometownIdsLocal(row) {
  const out = [];
  if (row && row.hometown_team_ids_json) {
    const arr = safeJsonParse(row.hometown_team_ids_json, []);
    if (Array.isArray(arr)) {
      for (const v of arr) {
        const n = Number(v);
        if (Number.isInteger(n) && n > 0 && !out.includes(n)) out.push(n);
      }
    }
  }
  const single = Number((row && row.hometown_team_id) || 0);
  if (single > 0 && !out.includes(single)) out.unshift(single);
  return out;
}

function restoreTrashItemInTx(trashRow) {
  const payload = safeJsonParse(trashRow.payload_json, null);
  if (!payload || typeof payload !== 'object') {
    throw new Error('回收站快照数据已损坏，无法恢复');
  }
  const type = trashRow.entity_type;

  if (type === 'news') {
    const newId = insertRowPreserveId('news', payload.row);
    return { restored_id: newId, detail: `新闻《${payload.row.title || ''}》` };
  }

  if (type === 'notice') {
    const newId = insertRowPreserveId('notices', payload.row);
    return { restored_id: newId, detail: `公告《${payload.row.title || ''}》` };
  }

  if (type === 'resource') {
    const newId = insertRowPreserveId('resources', payload.row);
    return { restored_id: newId, detail: `资料《${payload.row.title || ''}》` };
  }

  if (type === 'publisher') {
    const name = String((payload.row && payload.row.name) || '').trim();
    const dup = db.get('SELECT id FROM publishers WHERE name = ?', [name]);
    if (dup) {
      return { restored_id: Number(dup.id), detail: `发布人「${name}」（已存在同名选项）` };
    }
    const newId = insertRowPreserveId('publishers', payload.row);
    return { restored_id: newId, detail: `发布人「${name}」` };
  }

  if (type === 'archive') {
    const archRow = payload.row;
    const origArchId = Number(archRow.id);
    const newArchId = insertRowPreserveId('archives', archRow);

    for (const at of payload.archive_teams || []) {
      const teamExists = db.get('SELECT id FROM teams WHERE id = ?', [at.team_id]);
      if (!teamExists) continue;
      const dup = db.get('SELECT id FROM archive_teams WHERE archive_id = ? AND team_id = ?', [newArchId, at.team_id]);
      if (!dup) insertRowPreserveId('archive_teams', at, { archive_id: newArchId });
    }
    for (const ao of payload.archive_officials || []) {
      const teamExists = db.get('SELECT id FROM teams WHERE id = ?', [ao.team_id]);
      if (!teamExists) continue;
      insertRowPreserveId('archive_officials', ao, { archive_id: newArchId });
    }
    for (const ar of payload.archive_rosters || []) {
      const teamExists = db.get('SELECT id FROM teams WHERE id = ?', [ar.team_id]);
      const playerExists = db.get('SELECT id FROM players WHERE id = ?', [ar.player_id]);
      if (!teamExists || !playerExists) continue;
      const dup = db.get('SELECT id FROM archive_rosters WHERE archive_id = ? AND team_id = ? AND player_id = ?', [
        newArchId,
        ar.team_id,
        ar.player_id,
      ]);
      if (!dup) insertRowPreserveId('archive_rosters', ar, { archive_id: newArchId });
    }

    const matchIdMap = new Map();
    for (const m of payload.matches || []) {
      const oldMid = Number(m.id);
      const newMid = insertRowPreserveId('matches', m, { archive_id: newArchId });
      matchIdMap.set(oldMid, newMid);
    }

    for (const ev of payload.match_events || []) {
      const mappedMid = matchIdMap.get(Number(ev.match_id));
      if (!mappedMid) continue;
      insertRowPreserveId('match_events', ev, { match_id: mappedMid });
    }
    for (const lu of payload.match_lineups || []) {
      const mappedMid = matchIdMap.get(Number(lu.match_id));
      if (!mappedMid) continue;
      const dup = db.get('SELECT id FROM match_lineups WHERE match_id = ? AND team_id = ? AND player_id = ?', [
        mappedMid,
        lu.team_id,
        lu.player_id,
      ]);
      if (!dup) insertRowPreserveId('match_lineups', lu, { match_id: mappedMid });
    }

    // 若比赛 ID 发生了重映射，同步更新 knockout_config_json 中的 match_id 引用
    const remappedAny = Array.from(matchIdMap.entries()).some(([o, n]) => o !== n);
    if (remappedAny && archRow.knockout_config_json) {
      const ko = safeJsonParse(archRow.knockout_config_json, null);
      if (ko && ko.slots && typeof ko.slots === 'object') {
        for (const slot of Object.values(ko.slots)) {
          if (slot && slot.match_id && matchIdMap.has(Number(slot.match_id))) {
            slot.match_id = matchIdMap.get(Number(slot.match_id));
          }
        }
        db.run('UPDATE archives SET knockout_config_json = ? WHERE id = ?', [JSON.stringify(ko), newArchId], {
          persist: false,
        });
      }
    }

    const restoredMatches = matchIdMap.size;
    return {
      restored_id: newArchId,
      detail: `赛事《${archRow.title || `#${origArchId}`}》${restoredMatches ? `（含 ${restoredMatches} 场比赛与赛况）` : ''}`,
    };
  }

  if (type === 'team') {
    const teamRow = payload.row;
    const origTeamId = Number(teamRow.id);
    const newTeamId = insertRowPreserveId('teams', teamRow);

    // 恢复球员归属
    for (const pid of payload.college_player_ids || []) {
      db.run('UPDATE players SET college_team_id = ? WHERE id = ? AND college_team_id IS NULL', [newTeamId, pid], {
        persist: false,
      });
    }
    for (const pid of payload.hometown_player_ids || []) {
      const pl = db.get('SELECT id, hometown_team_id, hometown_team_ids_json FROM players WHERE id = ?', [pid]);
      if (!pl) continue;
      const ids = parseHometownIdsLocal(pl);
      if (!ids.includes(newTeamId)) {
        ids.push(newTeamId);
        db.run(
          'UPDATE players SET hometown_team_id = ?, hometown_team_ids_json = ? WHERE id = ?',
          [ids[0] || null, JSON.stringify(ids), pid],
          { persist: false }
        );
      }
    }

    // 恢复赛事冠亚季军与个人奖项球队关联
    for (const ref of payload.archive_award_refs || []) {
      const col = ref.column;
      if (
        !['champion_team_id', 'runner_up_team_id', 'third_place_team_id', 'golden_boot_team_id', 'fmvp_team_id'].includes(col)
      ) {
        continue;
      }
      db.run(`UPDATE archives SET ${col} = ? WHERE id = ? AND ${col} IS NULL`, [newTeamId, ref.archive_id], {
        persist: false,
      });
    }

    // 恢复参赛球队、官员与球员名单
    for (const at of payload.archive_teams || []) {
      const archExists = db.get('SELECT id FROM archives WHERE id = ?', [at.archive_id]);
      if (!archExists) continue;
      const dup = db.get('SELECT id FROM archive_teams WHERE archive_id = ? AND team_id = ?', [at.archive_id, newTeamId]);
      if (!dup) insertRowPreserveId('archive_teams', at, { team_id: newTeamId });
    }
    for (const ao of payload.archive_officials || []) {
      const archExists = db.get('SELECT id FROM archives WHERE id = ?', [ao.archive_id]);
      if (!archExists) continue;
      insertRowPreserveId('archive_officials', ao, { team_id: newTeamId });
    }
    for (const ar of payload.archive_rosters || []) {
      const archExists = db.get('SELECT id FROM archives WHERE id = ?', [ar.archive_id]);
      const playerExists = db.get('SELECT id FROM players WHERE id = ?', [ar.player_id]);
      if (!archExists || !playerExists) continue;
      const dup = db.get('SELECT id FROM archive_rosters WHERE archive_id = ? AND team_id = ? AND player_id = ?', [
        ar.archive_id,
        newTeamId,
        ar.player_id,
      ]);
      if (!dup) insertRowPreserveId('archive_rosters', ar, { team_id: newTeamId });
    }

    // 恢复该队相关比赛、赛况与首发
    const matchIdMap = new Map();
    for (const m of payload.matches || []) {
      const archExists = db.get('SELECT id FROM archives WHERE id = ?', [m.archive_id]);
      if (!archExists) continue;
      const nextHome = Number(m.home_team_id) === origTeamId ? newTeamId : Number(m.home_team_id);
      const nextAway = Number(m.away_team_id) === origTeamId ? newTeamId : Number(m.away_team_id);
      const hExists = db.get('SELECT id FROM teams WHERE id = ?', [nextHome]);
      const aExists = db.get('SELECT id FROM teams WHERE id = ?', [nextAway]);
      if (!hExists || !aExists) continue;
      const newMid = insertRowPreserveId('matches', m, { home_team_id: nextHome, away_team_id: nextAway });
      matchIdMap.set(Number(m.id), newMid);
    }
    for (const ev of payload.match_events || []) {
      const mappedMid = matchIdMap.get(Number(ev.match_id));
      if (!mappedMid) continue;
      const nextTid = Number(ev.team_id) === origTeamId ? newTeamId : Number(ev.team_id);
      insertRowPreserveId('match_events', ev, { match_id: mappedMid, team_id: nextTid });
    }
    for (const lu of payload.match_lineups || []) {
      const mappedMid = matchIdMap.get(Number(lu.match_id));
      if (!mappedMid) continue;
      const nextTid = Number(lu.team_id) === origTeamId ? newTeamId : Number(lu.team_id);
      const dup = db.get('SELECT id FROM match_lineups WHERE match_id = ? AND team_id = ? AND player_id = ?', [
        mappedMid,
        nextTid,
        lu.player_id,
      ]);
      if (!dup) insertRowPreserveId('match_lineups', lu, { match_id: mappedMid, team_id: nextTid });
    }

    return {
      restored_id: newTeamId,
      detail: `球队「${teamRow.name || ''}」${matchIdMap.size ? `（含 ${matchIdMap.size} 场关联比赛）` : ''}`,
    };
  }

  if (type === 'player') {
    const pRow = payload.row;
    const newPlayerId = insertRowPreserveId('players', pRow);

    for (const ar of payload.archive_rosters || []) {
      const archExists = db.get('SELECT id FROM archives WHERE id = ?', [ar.archive_id]);
      const teamExists = db.get('SELECT id FROM teams WHERE id = ?', [ar.team_id]);
      if (!archExists || !teamExists) continue;
      const dup = db.get('SELECT id FROM archive_rosters WHERE archive_id = ? AND team_id = ? AND player_id = ?', [
        ar.archive_id,
        ar.team_id,
        newPlayerId,
      ]);
      if (!dup) insertRowPreserveId('archive_rosters', ar, { player_id: newPlayerId });
    }
    for (const lu of payload.match_lineups || []) {
      const matchExists = db.get('SELECT id FROM matches WHERE id = ?', [lu.match_id]);
      if (!matchExists) continue;
      const dup = db.get('SELECT id FROM match_lineups WHERE match_id = ? AND team_id = ? AND player_id = ?', [
        lu.match_id,
        lu.team_id,
        newPlayerId,
      ]);
      if (!dup) insertRowPreserveId('match_lineups', lu, { player_id: newPlayerId });
    }
    for (const eid of payload.primary_event_ids || []) {
      db.run('UPDATE match_events SET player_id = ? WHERE id = ? AND player_id IS NULL', [newPlayerId, eid], {
        persist: false,
      });
    }
    for (const eid of payload.related_event_ids || []) {
      db.run(
        'UPDATE match_events SET related_player_id = ? WHERE id = ? AND related_player_id IS NULL',
        [newPlayerId, eid],
        { persist: false }
      );
    }
    for (const aid of payload.golden_boot_archive_ids || []) {
      db.run(
        'UPDATE archives SET golden_boot_player_id = ? WHERE id = ? AND golden_boot_player_id IS NULL',
        [newPlayerId, aid],
        { persist: false }
      );
    }
    for (const aid of payload.fmvp_archive_ids || []) {
      db.run('UPDATE archives SET fmvp_player_id = ? WHERE id = ? AND fmvp_player_id IS NULL', [newPlayerId, aid], {
        persist: false,
      });
    }

    return { restored_id: newPlayerId, detail: `球员「${pRow.name || ''}」` };
  }

  if (type === 'referee') {
    const rRow = payload.row;
    const newRefId = insertRowPreserveId('referees', rRow);
    const colMap = {
      referee_id: payload.main_match_ids || [],
      assistant_referee_1_id: payload.ar1_match_ids || [],
      assistant_referee_2_id: payload.ar2_match_ids || [],
      fourth_official_id: payload.fourth_match_ids || [],
    };
    for (const [col, mids] of Object.entries(colMap)) {
      for (const mid of mids) {
        db.run(`UPDATE matches SET ${col} = ? WHERE id = ? AND ${col} IS NULL`, [newRefId, mid], { persist: false });
      }
    }
    return { restored_id: newRefId, detail: `裁判员「${rRow.name || ''}」` };
  }

  if (type === 'match') {
    const mRow = payload.row;
    const archExists = db.get('SELECT id, title FROM archives WHERE id = ?', [mRow.archive_id]);
    if (!archExists) {
      throw new Error('该比赛所属赛事当前不在库中，请先在回收站恢复对应赛事');
    }
    const hExists = db.get('SELECT id FROM teams WHERE id = ?', [mRow.home_team_id]);
    const aExists = db.get('SELECT id FROM teams WHERE id = ?', [mRow.away_team_id]);
    if (!hExists || !aExists) {
      throw new Error('该比赛的主队或客队当前不在库中，请先在回收站恢复对应球队');
    }
    const newMid = insertRowPreserveId('matches', mRow);
    for (const ev of payload.match_events || []) {
      insertRowPreserveId('match_events', ev, { match_id: newMid });
    }
    for (const lu of payload.match_lineups || []) {
      const dup = db.get('SELECT id FROM match_lineups WHERE match_id = ? AND team_id = ? AND player_id = ?', [
        newMid,
        lu.team_id,
        lu.player_id,
      ]);
      if (!dup) insertRowPreserveId('match_lineups', lu, { match_id: newMid });
    }
    return {
      restored_id: newMid,
      detail: `比赛「${trashRow.title}」（含 ${(payload.match_events || []).length} 条赛况）`,
    };
  }

  if (type === 'match_event') {
    const evRow = payload.row;
    const matchExists = db.get('SELECT id FROM matches WHERE id = ?', [evRow.match_id]);
    if (!matchExists) {
      throw new Error('该赛况所属比赛当前不在库中，请先恢复对应比赛');
    }
    const newEvId = insertRowPreserveId('match_events', evRow);
    return { restored_id: newEvId, detail: `赛况「${trashRow.title}」` };
  }

  if (type === 'archive_team') {
    const atRow = payload.row;
    const archExists = db.get('SELECT id FROM archives WHERE id = ?', [atRow.archive_id]);
    if (!archExists) throw new Error('所属赛事当前不在库中，请先恢复对应赛事');
    const teamExists = db.get('SELECT id FROM teams WHERE id = ?', [atRow.team_id]);
    if (!teamExists) throw new Error('该球队当前不在库中，请先恢复对应球队');
    const dup = db.get('SELECT id FROM archive_teams WHERE archive_id = ? AND team_id = ?', [
      atRow.archive_id,
      atRow.team_id,
    ]);
    const restoredId = dup ? Number(dup.id) : insertRowPreserveId('archive_teams', atRow);
    for (const ao of payload.archive_officials || []) {
      insertRowPreserveId('archive_officials', ao);
    }
    for (const ar of payload.archive_rosters || []) {
      const pExists = db.get('SELECT id FROM players WHERE id = ?', [ar.player_id]);
      if (!pExists) continue;
      const rDup = db.get('SELECT id FROM archive_rosters WHERE archive_id = ? AND team_id = ? AND player_id = ?', [
        ar.archive_id,
        ar.team_id,
        ar.player_id,
      ]);
      if (!rDup) insertRowPreserveId('archive_rosters', ar);
    }
    return { restored_id: restoredId, detail: `参赛球队名单「${trashRow.title}」` };
  }

  if (type === 'archive_official') {
    const aoRow = payload.row;
    const archExists = db.get('SELECT id FROM archives WHERE id = ?', [aoRow.archive_id]);
    if (!archExists) throw new Error('所属赛事当前不在库中，请先恢复对应赛事');
    const newId = insertRowPreserveId('archive_officials', aoRow);
    return { restored_id: newId, detail: `球队官员「${aoRow.name || ''}」` };
  }

  if (type === 'archive_roster') {
    const arRow = payload.row;
    const archExists = db.get('SELECT id FROM archives WHERE id = ?', [arRow.archive_id]);
    if (!archExists) throw new Error('所属赛事当前不在库中，请先恢复对应赛事');
    const pExists = db.get('SELECT id FROM players WHERE id = ?', [arRow.player_id]);
    if (!pExists) throw new Error('该球员当前不在库中，请先恢复对应球员');
    const dup = db.get('SELECT id FROM archive_rosters WHERE archive_id = ? AND team_id = ? AND player_id = ?', [
      arRow.archive_id,
      arRow.team_id,
      arRow.player_id,
    ]);
    const newId = dup ? Number(dup.id) : insertRowPreserveId('archive_rosters', arRow);
    return { restored_id: newId, detail: `参赛名单球员「${trashRow.title}」` };
  }

  throw new Error(`不支持恢复的回收站类型：${type}`);
}

function restoreTrashItem(trashId, user) {
  const row = db.get('SELECT * FROM recycle_bin WHERE id = ?', [Number(trashId)]);
  if (!row) {
    const err = new Error('回收站记录不存在或已被清理');
    err.status = 404;
    throw err;
  }
  const allowed = getAllowedScopesForRole(user && user.role);
  if (!allowed.includes(row.permission_scope)) {
    const err = new Error('当前账号权限不足，无法恢复该类型记录');
    err.status = 403;
    throw err;
  }

  let result = null;
  db.transaction(() => {
    result = restoreTrashItemInTx(row);
    db.run('DELETE FROM recycle_bin WHERE id = ?', [row.id], { persist: false });
  });

  db.recordAudit(user, 'RESTORE_TRASH', `从回收站恢复${result.detail}`);
  return result;
}

function batchRestoreTrashItems(ids, user) {
  const allowed = getAllowedScopesForRole(user && user.role);
  const cleanIds = Array.from(new Set((Array.isArray(ids) ? ids : []).map((n) => parseInt(n, 10)).filter((n) => n > 0)));
  if (!cleanIds.length) {
    const err = new Error('请至少选择一条要恢复的记录');
    err.status = 400;
    throw err;
  }
  const placeholders = cleanIds.map(() => '?').join(', ');
  const rows = db.all(`SELECT * FROM recycle_bin WHERE id IN (${placeholders})`, cleanIds);
  const permittedRows = rows.filter((r) => allowed.includes(r.permission_scope));
  if (!permittedRows.length) {
    const err = new Error('所选记录不存在或无权恢复');
    err.status = 404;
    throw err;
  }

  // 按依赖顺序排序：先恢复球队/球员/裁判/赛事等父实体，再恢复名单/比赛/赛况等子实体
  permittedRows.sort((a, b) => {
    const oa = (ENTITY_META[a.entity_type] && ENTITY_META[a.entity_type].restoreOrder) || 50;
    const ob = (ENTITY_META[b.entity_type] && ENTITY_META[b.entity_type].restoreOrder) || 50;
    return oa - ob || a.id - b.id;
  });

  let restored = 0;
  const failed = [];
  for (const row of permittedRows) {
    try {
      db.transaction(() => {
        restoreTrashItemInTx(row);
        db.run('DELETE FROM recycle_bin WHERE id = ?', [row.id], { persist: false });
      });
      restored += 1;
    } catch (err) {
      failed.push({ id: Number(row.id), title: row.title, error: err.message || '恢复失败' });
    }
  }

  if (restored > 0) {
    db.recordAudit(user, 'RESTORE_TRASH', `批量从回收站恢复 ${restored} 项记录`);
  }
  return { restored, failed };
}

function purgeTrashItems({ ids = null, clearAll = false, type = '' }, user) {
  let targetRows = [];
  if (Array.isArray(ids) && ids.length > 0) {
    const cleanIds = Array.from(new Set(ids.map((n) => parseInt(n, 10)).filter((n) => n > 0)));
    if (!cleanIds.length) return { purged: 0 };
    const placeholders = cleanIds.map(() => '?').join(', ');
    targetRows = db.all(`SELECT id, entity_type, title, payload_json FROM recycle_bin WHERE id IN (${placeholders})`, cleanIds);
  } else if (clearAll) {
    if (type && type !== '全部' && ENTITY_META[type]) {
      targetRows = db.all('SELECT id, entity_type, title, payload_json FROM recycle_bin WHERE entity_type = ?', [type]);
    } else {
      targetRows = db.all('SELECT id, entity_type, title, payload_json FROM recycle_bin');
    }
  }

  if (!targetRows.length) return { purged: 0 };
  const resourceUrls = collectResourceUrlsFromTrashRows(targetRows);
  const delIds = targetRows.map((r) => Number(r.id));
  const ph = delIds.map(() => '?').join(', ');
  db.run(`DELETE FROM recycle_bin WHERE id IN (${ph})`, delIds);
  cleanupUnreferencedResourceFiles(resourceUrls);

  const desc =
    targetRows.length === 1
      ? `彻底删除回收站记录「${targetRows[0].title}」`
      : `彻底清空回收站 ${targetRows.length} 条记录${type && type !== '全部' ? `（分类：${(ENTITY_META[type] && ENTITY_META[type].label) || type}）` : ''}`;
  db.recordAudit(user, clearAll ? 'EMPTY_TRASH' : 'PURGE_TRASH', desc);

  return { purged: targetRows.length };
}

module.exports = {
  TRASH_RETENTION_DAYS,
  ENTITY_META,
  getAllowedScopesForRole,
  pushTrashRecord,
  purgeExpiredTrashItems,
  countTrashForRole,
  listTrashItems,
  restoreTrashItem,
  batchRestoreTrashItems,
  purgeTrashItems,
};
