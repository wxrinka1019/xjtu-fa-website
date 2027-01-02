const express = require('express');
const db = require('../../db/database');
const { sanitizeUrl } = require('../../utils/sanitize');
const {
  parseHometownTeamIds,
  getArchiveCompetitionData,
} = require('../../utils/football-stats');
const { generateOrderBookDocxBuffer } = require('../../utils/order-book-docx');
const { buildMatchResultsXlsxBuffer } = require('../../utils/match-results-xlsx');
const {
  runArchiveMatchesBatchImport,
  runSingleMatchEventsBatchImport,
} = require('../../utils/match-batch-importer');
const { pushTrashRecord } = require('../../utils/trash-bin');
const { buildAutoGroupSchedule, detectMatchConflicts } = require('../../utils/match-scheduler');
const {
  VALID_EVENT_TYPES,
  parseNullableInt,
  parsePositiveId,
  compareRefereesByLevelAndPinyin,
  normalizeOfficialRoleName,
  sanitizeLineupIds,
  writeMatchLineupsInTx,
} = require('./helpers');

const router = express.Router();

/* ==================== 4. 赛事竞赛中心（参赛球队、球队官员、球员名单、赛程赛果、淘汰赛对阵图、赛中事件） ==================== */
router.get('/archives/:id/competition', (req, res) => {
  const archiveId = parsePositiveId(req.params.id);
  if (!archiveId) return res.status(400).json({ error: '无效的赛事 ID' });
  const archive = db.get(
    'SELECT id, title, academic_year, event_date, end_date, event_status, group_advance_count, yellow_suspend_threshold, half_time_minutes, champion_team_id FROM archives WHERE id = ?',
    [archiveId]
  );
  if (!archive) return res.status(404).json({ error: '赛事不存在' });

  const comp = getArchiveCompetitionData(archiveId, { includePrivateContact: true });
  const referees = db.all('SELECT id, name, level, status FROM referees');
  referees.sort(compareRefereesByLevelAndPinyin);
  return res.json({
    archive: {
      ...archive,
      id: Number(archive.id),
      group_advance_count: Number(archive.group_advance_count ?? 2),
      yellow_suspend_threshold: Number(archive.yellow_suspend_threshold ?? 2),
      half_time_minutes: Number(archive.half_time_minutes ?? 45),
      champion_team_id: archive.champion_team_id ? Number(archive.champion_team_id) : null,
    },
    referees: referees.map((r) => ({ id: Number(r.id), name: r.name, level: r.level, status: r.status })),
    ...comp,
  });
});

// 保存赛事淘汰赛赛程图配置（支持单败/双败、4/8/16 强、季军赛、绑定赛程或预设对阵）
router.put('/archives/:id/knockout', (req, res) => {
  const archiveId = parsePositiveId(req.params.id);
  if (!archiveId) return res.status(400).json({ error: '无效的赛事 ID' });
  const archive = db.get('SELECT id, title FROM archives WHERE id = ?', [archiveId]);
  if (!archive) return res.status(404).json({ error: '赛事不存在' });

  const body = req.body || {};
  const enabled = Boolean(body.enabled);
  const format = body.format === 'double' ? 'double' : 'single';
  const teamCount = [4, 8, 16].includes(Number(body.team_count)) ? Number(body.team_count) : 8;
  const hasThirdPlace = body.has_third_place !== undefined ? Boolean(body.has_third_place) : true;
  const rawSlots = body.slots && typeof body.slots === 'object' ? body.slots : {};

  const cleanSlots = {};
  for (const [slotId, val] of Object.entries(rawSlots).slice(0, 64)) {
    if (!slotId || !/^[A-Za-z0-9_-]{2,24}$/.test(slotId) || !val || typeof val !== 'object') continue;
    const matchId = parsePositiveId(val.match_id);
    const homeTeamId = parsePositiveId(val.home_team_id);
    const awayTeamId = parsePositiveId(val.away_team_id);
    const homeLabel = String(val.home_label || '').trim().slice(0, 40);
    const awayLabel = String(val.away_label || '').trim().slice(0, 40);
    const timeLabel = String(val.time_label || '').trim().slice(0, 40);
    if (matchId || homeTeamId || awayTeamId || homeLabel || awayLabel || timeLabel) {
      cleanSlots[slotId] = {
        match_id: matchId,
        home_team_id: homeTeamId,
        away_team_id: awayTeamId,
        home_label: homeLabel,
        away_label: awayLabel,
        time_label: timeLabel,
      };
    }
  }

  const configObj = {
    enabled,
    format,
    team_count: teamCount,
    has_third_place: hasThirdPlace,
    slots: cleanSlots,
  };

  db.run(
    'UPDATE archives SET knockout_config_json = ?, updated_at = ? WHERE id = ?',
    [JSON.stringify(configObj), db.nowIso(), archiveId]
  );

  db.recordAudit(
    req.user,
    'UPDATE_KNOCKOUT_BRACKET',
    `更新赛事《${archive.title}》淘汰赛对阵图（${enabled ? `${format === 'double' ? '双败' : '单败'}·${teamCount}强` : '已关闭'}）`
  );
  return res.json({ ok: true, knockout: configObj, message: '淘汰赛赛程图配置已保存' });
});

// 一键导出赛事秩序册（Word .docx，每支球队占一页，含队徽、队名、球员照片/学号/班级/号码、比赛官员照片与联系方式）
router.get('/archives/:id/order-book.docx', (req, res) => {
  const archiveId = parsePositiveId(req.params.id);
  if (!archiveId) return res.status(400).json({ error: '无效的赛事 ID' });
  const archive = db.get('SELECT id, title, academic_year, event_date, end_date FROM archives WHERE id = ?', [archiveId]);
  if (!archive) return res.status(404).json({ error: '赛事记录不存在' });

  const comp = getArchiveCompetitionData(archiveId, { includePrivateContact: true });
  if (!comp.teams || comp.teams.length === 0) {
    return res.status(400).json({ error: '该赛事尚未添加参赛球队，请先添加参赛球队后再导出秩序册' });
  }

  const docxBuffer = generateOrderBookDocxBuffer(archive, comp);
  const safeBase = String(archive.title || `赛事${archiveId}`)
    .replace(/[\\/:*?"<>|\r\n]+/g, '_')
    .slice(0, 60);
  const filename = `${safeBase}-秩序册.docx`;

  db.recordAudit(req.user, 'EXPORT_ORDER_BOOK', `导出赛事《${archive.title}》秩序册（${comp.teams.length} 支球队）`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="order-book-${archiveId}.docx"; filename*=UTF-8''${encodeURIComponent(filename)}`
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.send(docxBuffer);
});

// 一键导出赛事赛果汇总（原生 Excel .xlsx，支持可选 ?date=YYYY-MM-DD 筛选单日）
router.get('/archives/:id/results.xlsx', (req, res) => {
  const archiveId = parsePositiveId(req.params.id);
  if (!archiveId) return res.status(400).json({ error: '无效的赛事 ID' });
  const archive = db.get('SELECT id, title, academic_year, event_date, end_date FROM archives WHERE id = ?', [archiveId]);
  if (!archive) return res.status(404).json({ error: '赛事记录不存在' });

  const dateFilter = String(req.query.date || '').trim();
  if (dateFilter && !/^\d{4}-\d{2}-\d{2}$/.test(dateFilter)) {
    return res.status(400).json({ error: '日期筛选格式须为 YYYY-MM-DD' });
  }

  const comp = getArchiveCompetitionData(archiveId, { includePrivateContact: false });
  const extractDateStr = (raw) => {
    const m = String(raw || '').trim().match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
    if (!m) return '';
    return `${m[1]}-${String(parseInt(m[2], 10)).padStart(2, '0')}-${String(parseInt(m[3], 10)).padStart(2, '0')}`;
  };
  const completed = (comp.matches || []).filter((m) => {
    if (m.status !== 'completed') return false;
    if (dateFilter && extractDateStr(m.match_time) !== dateFilter) return false;
    return true;
  });

  if (!completed.length) {
    return res.status(400).json({
      error: dateFilter ? `${dateFilter} 暂无已完赛赛果可导出` : '当前赛事暂无已完赛赛果可导出',
    });
  }

  const xlsxBuffer = buildMatchResultsXlsxBuffer(archive, completed, { dateFilter });
  const safeBase = String(archive.title || `赛事${archiveId}`)
    .replace(/[\\/:*?"<>|\r\n]+/g, '_')
    .slice(0, 60);
  const filename = `${safeBase}${dateFilter ? `_${dateFilter}` : ''}_赛果汇总.xlsx`;

  db.recordAudit(
    req.user,
    'EXPORT_MATCH_RESULTS_XLSX',
    `导出赛事《${archive.title}》赛果 Excel（${dateFilter || '全部赛果'}，共 ${completed.length} 场）`
  );
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="match-results-${archiveId}.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`
  );
  res.setHeader('Content-Length', xlsxBuffer.length);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.send(xlsxBuffer);
});

// 添加参赛球队（单队）
router.post('/archives/:id/teams', (req, res) => {
  const archiveId = parsePositiveId(req.params.id);
  const teamId = parsePositiveId(req.body && req.body.team_id);
  const groupName = String((req.body && req.body.group_name) || '').trim().slice(0, 30);

  if (!archiveId || !teamId) return res.status(400).json({ error: '请选择有效的赛事和球队' });
  const arch = db.get('SELECT id, title FROM archives WHERE id = ?', [archiveId]);
  if (!arch) return res.status(404).json({ error: '赛事不存在' });
  const team = db.get('SELECT id, name FROM teams WHERE id = ?', [teamId]);
  if (!team) return res.status(404).json({ error: '球队不存在' });

  db.run(
    `INSERT INTO archive_teams (archive_id, team_id, group_name, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(archive_id, team_id) DO UPDATE SET group_name = excluded.group_name`,
    [archiveId, teamId, groupName, db.nowIso()]
  );

  db.recordAudit(req.user, 'ENROLL_TEAM', `赛事《${arch.title}》添加参赛队「${team.name}」${groupName ? `（${groupName}）` : ''}`);
  return res.status(201).json({ ok: true, message: `已添加参赛队「${team.name}」` });
});

// 批量添加参赛球队并设置小组分组
router.post('/archives/:id/teams/batch', (req, res) => {
  const archiveId = parsePositiveId(req.params.id);
  if (!archiveId) return res.status(400).json({ error: '无效的赛事 ID' });
  const arch = db.get('SELECT id, title FROM archives WHERE id = ?', [archiveId]);
  if (!arch) return res.status(404).json({ error: '赛事不存在' });

  const body = req.body || {};
  let items = [];
  if (Array.isArray(body.items)) {
    items = body.items
      .map((it) => ({
        team_id: parsePositiveId(it && it.team_id),
        group_name: String((it && it.group_name) || '').trim().slice(0, 30),
      }))
      .filter((it) => Boolean(it.team_id));
  } else if (Array.isArray(body.team_ids)) {
    const sharedGroup = String(body.group_name || '').trim().slice(0, 30);
    items = body.team_ids
      .map((tid) => ({
        team_id: parsePositiveId(tid),
        group_name: sharedGroup,
      }))
      .filter((it) => Boolean(it.team_id));
  }

  // 按 team_id 去重（保留最后一条分组设置）
  const dedupMap = new Map();
  for (const it of items) dedupMap.set(it.team_id, it.group_name);
  if (dedupMap.size === 0) {
    return res.status(400).json({ error: '请至少勾选一支参赛球队' });
  }

  const now = db.nowIso();
  let count = 0;
  db.transaction(() => {
    for (const [tid, gName] of dedupMap.entries()) {
      const t = db.get('SELECT id FROM teams WHERE id = ?', [tid]);
      if (!t) continue;
      db.run(
        `INSERT INTO archive_teams (archive_id, team_id, group_name, created_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(archive_id, team_id) DO UPDATE SET group_name = excluded.group_name`,
        [archiveId, tid, gName, now],
        { persist: false }
      );
      count += 1;
    }
  });

  db.recordAudit(req.user, 'ENROLL_TEAM_BATCH', `赛事《${arch.title}》批量添加 ${count} 支参赛球队`);
  return res.status(201).json({ ok: true, count, message: `已批量添加 ${count} 支参赛球队` });
});

// 批量更改已参赛球队的小组分组（必须注册在 /:teamId 参数路由之前）
router.put('/archives/:id/teams/batch-groups', (req, res) => {
  const archiveId = parsePositiveId(req.params.id);
  if (!archiveId) return res.status(400).json({ error: '无效的赛事 ID' });
  const arch = db.get('SELECT id, title FROM archives WHERE id = ?', [archiveId]);
  if (!arch) return res.status(404).json({ error: '赛事不存在' });

  const body = req.body || {};
  let items = [];
  if (Array.isArray(body.items)) {
    items = body.items
      .map((it) => ({
        team_id: parsePositiveId(it && it.team_id),
        group_name: String((it && it.group_name) || '').trim().slice(0, 30),
      }))
      .filter((it) => Boolean(it.team_id));
  } else if (Array.isArray(body.team_ids)) {
    const sharedGroup = String(body.group_name || '').trim().slice(0, 30);
    items = body.team_ids
      .map((tid) => ({
        team_id: parsePositiveId(tid),
        group_name: sharedGroup,
      }))
      .filter((it) => Boolean(it.team_id));
  }

  const dedupMap = new Map();
  for (const it of items) dedupMap.set(it.team_id, it.group_name);
  if (dedupMap.size === 0) {
    return res.status(400).json({ error: '请至少勾选一支已参赛球队' });
  }

  const now = db.nowIso();
  let count = 0;
  db.transaction(() => {
    for (const [tid, gName] of dedupMap.entries()) {
      const r = db.run(
        `UPDATE archive_teams SET group_name = ? WHERE archive_id = ? AND team_id = ?`,
        [gName, archiveId, tid],
        { persist: false }
      );
      if (r.changes === 0) {
        db.run(
          `INSERT OR IGNORE INTO archive_teams (archive_id, team_id, group_name, created_at) VALUES (?, ?, ?, ?)`,
          [archiveId, tid, gName, now],
          { persist: false }
        );
      }
      count += 1;
    }
  });

  db.recordAudit(req.user, 'BATCH_UPDATE_TEAM_GROUPS', `赛事《${arch.title}》批量更改 ${count} 支参赛球队分组`);
  return res.json({ ok: true, count, message: `已更新 ${count} 支参赛球队的分组` });
});

// 修改已参赛球队的小组分组（支持未分组球队设置分组或更改已有分组）
router.put('/archives/:id/teams/:teamId', (req, res) => {
  const archiveId = parsePositiveId(req.params.id);
  const teamId = parsePositiveId(req.params.teamId);
  if (!archiveId || !teamId) return res.status(400).json({ error: '无效参数' });

  const arch = db.get('SELECT id, title FROM archives WHERE id = ?', [archiveId]);
  if (!arch) return res.status(404).json({ error: '赛事不存在' });
  const team = db.get('SELECT id, name FROM teams WHERE id = ?', [teamId]);
  if (!team) return res.status(404).json({ error: '球队不存在' });

  const groupName = String((req.body && req.body.group_name) || '').trim().slice(0, 30);
  db.run(
    `INSERT INTO archive_teams (archive_id, team_id, group_name, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(archive_id, team_id) DO UPDATE SET group_name = excluded.group_name`,
    [archiveId, teamId, groupName, db.nowIso()]
  );

  db.recordAudit(
    req.user,
    'UPDATE_ENROLLED_TEAM_GROUP',
    `赛事《${arch.title}》调整参赛球队「${team.name}」分组为「${groupName || '未分组'}」`
  );
  return res.json({ ok: true, group_name: groupName, message: groupName ? `已将「${team.name}」分组更新为 ${groupName}` : `已清除「${team.name}」的分组` });
});

router.delete('/archives/:id/teams/:teamId', (req, res) => {
  const archiveId = parsePositiveId(req.params.id);
  const teamId = parsePositiveId(req.params.teamId);
  if (!archiveId || !teamId) return res.status(400).json({ error: '无效参数' });

  const atRow = db.get('SELECT * FROM archive_teams WHERE archive_id = ? AND team_id = ?', [archiveId, teamId]);
  const arch = db.get('SELECT id, title FROM archives WHERE id = ?', [archiveId]);
  const team = db.get('SELECT id, name FROM teams WHERE id = ?', [teamId]);
  if (!atRow) return res.status(404).json({ error: '参赛球队记录不存在' });

  let trashId = 0;
  db.transaction(() => {
    const officials = db.all('SELECT * FROM archive_officials WHERE archive_id = ? AND team_id = ?', [archiveId, teamId]);
    const rosters = db.all('SELECT * FROM archive_rosters WHERE archive_id = ? AND team_id = ?', [archiveId, teamId]);
    trashId = pushTrashRecord({
      entityType: 'archive_team',
      entityId: atRow.id,
      title: `${(team && team.name) || `球队 #${teamId}`}（${(arch && arch.title) || `赛事 #${archiveId}`}）`,
      summary: [atRow.group_name, rosters.length ? `${rosters.length} 名球员` : '', officials.length ? `${officials.length} 名官员` : '']
        .filter(Boolean)
        .join(' · '),
      payload: {
        row: atRow,
        archive_officials: officials,
        archive_rosters: rosters,
      },
      user: req.user,
    });
    db.run('DELETE FROM archive_officials WHERE archive_id = ? AND team_id = ?', [archiveId, teamId], { persist: false });
    db.run('DELETE FROM archive_rosters WHERE archive_id = ? AND team_id = ?', [archiveId, teamId], { persist: false });
    db.run('DELETE FROM archive_teams WHERE archive_id = ? AND team_id = ?', [archiveId, teamId], { persist: false });
  });

  db.recordAudit(req.user, 'REMOVE_ENROLLED_TEAM', `赛事 #${archiveId} 将参赛球队「${(team && team.name) || teamId}」移入回收站`);
  return res.json({ ok: true, trash_id: trashId, message: '已将该参赛球队及本届名单移入回收站（30天内可恢复）' });
});

/* ==================== 4.5 参赛球队官员（主教练 / 领队）管理 ==================== */

router.post('/archives/:id/officials', (req, res) => {
  const archiveId = parsePositiveId(req.params.id);
  const body = req.body || {};
  const teamId = parsePositiveId(body.team_id);
  const role = normalizeOfficialRoleName(body.role || '领队');
  const name = String(body.name || '').trim().slice(0, 50);
  const studentId = String(body.student_id || '').trim().slice(0, 40);
  const className = String(body.class_name || '').trim().slice(0, 60);
  const contact = String(body.contact || '').trim().slice(0, 80);
  const photoUrl = sanitizeUrl(body.photo_url || '');

  if (!archiveId || !teamId) return res.status(400).json({ error: '请选择有效的赛事和球队' });
  if (!name) return res.status(400).json({ error: '请填写官员姓名' });

  const arch = db.get('SELECT id, title FROM archives WHERE id = ?', [archiveId]);
  if (!arch) return res.status(404).json({ error: '赛事不存在' });
  const team = db.get('SELECT id, name FROM teams WHERE id = ?', [teamId]);
  if (!team) return res.status(404).json({ error: '球队不存在' });

  const now = db.nowIso();
  let newId = 0;
  db.transaction(() => {
    db.run(
      `INSERT OR IGNORE INTO archive_teams (archive_id, team_id, group_name, created_at) VALUES (?, ?, '', ?)`,
      [archiveId, teamId, now],
      { persist: false }
    );
    const resIns = db.run(
      `INSERT INTO archive_officials (
        archive_id, team_id, role, name, student_id, class_name, contact, photo_url, sort_order, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      [archiveId, teamId, role, name, studentId, className, contact, photoUrl, now, now],
      { persist: false }
    );
    newId = resIns.lastInsertRowid;
  });

  db.recordAudit(req.user, 'CREATE_OFFICIAL', `赛事《${arch.title}》球队「${team.name}」添加${role}「${name}」`);
  return res.status(201).json({ id: newId, message: `已添加${role}「${name}」` });
});

router.put('/archives/:id/officials/:officialId', (req, res) => {
  const archiveId = parsePositiveId(req.params.id);
  const officialId = parsePositiveId(req.params.officialId);
  if (!archiveId || !officialId) return res.status(400).json({ error: '无效参数' });

  const existing = db.get('SELECT * FROM archive_officials WHERE id = ? AND archive_id = ?', [officialId, archiveId]);
  if (!existing) return res.status(404).json({ error: '官员记录不存在' });

  const body = req.body || {};
  const role = normalizeOfficialRoleName(body.role || existing.role || '领队');
  const name = String(body.name || '').trim().slice(0, 50);
  const studentId = String(body.student_id || '').trim().slice(0, 40);
  const className = String(body.class_name || '').trim().slice(0, 60);
  const contact = String(body.contact || '').trim().slice(0, 80);
  const photoUrl = sanitizeUrl(body.photo_url || '');

  if (!name) return res.status(400).json({ error: '请填写官员姓名' });

  db.run(
    `UPDATE archive_officials
     SET role = ?, name = ?, student_id = ?, class_name = ?, contact = ?, photo_url = ?, updated_at = ?
     WHERE id = ? AND archive_id = ?`,
    [role, name, studentId, className, contact, photoUrl, db.nowIso(), officialId, archiveId]
  );

  db.recordAudit(req.user, 'UPDATE_OFFICIAL', `更新赛事 #${archiveId} 球队官员「${name}」（${role}）`);
  return res.json({ ok: true, message: '球队官员信息已更新' });
});

router.delete('/archives/:id/officials/:officialId', (req, res) => {
  const archiveId = parsePositiveId(req.params.id);
  const officialId = parsePositiveId(req.params.officialId);
  if (!archiveId || !officialId) return res.status(400).json({ error: '无效参数' });

  const existing = db.get('SELECT * FROM archive_officials WHERE id = ? AND archive_id = ?', [officialId, archiveId]);
  if (!existing) return res.status(404).json({ error: '官员记录不存在' });
  const arch = db.get('SELECT title FROM archives WHERE id = ?', [archiveId]);
  const team = db.get('SELECT name FROM teams WHERE id = ?', [existing.team_id]);

  let trashId = 0;
  db.transaction(() => {
    trashId = pushTrashRecord({
      entityType: 'archive_official',
      entityId: existing.id,
      title: `${existing.role} ${existing.name}`,
      summary: [team && team.name, arch && arch.title].filter(Boolean).join(' · '),
      payload: { row: existing },
      user: req.user,
    });
    db.run('DELETE FROM archive_officials WHERE id = ? AND archive_id = ?', [officialId, archiveId], { persist: false });
  });
  db.recordAudit(req.user, 'DELETE_OFFICIAL', `将赛事 #${archiveId} ${existing.role}「${existing.name}」移入回收站`);
  return res.json({ ok: true, trash_id: trashId, message: '已将该球队官员移入回收站（30天内可恢复）' });
});

// 注册单名球员到赛事球队名单
router.post('/archives/:id/rosters', (req, res) => {
  const archiveId = parsePositiveId(req.params.id);
  const teamId = parsePositiveId(req.body && req.body.team_id);
  const playerId = parsePositiveId(req.body && req.body.player_id);
  const jerseyNumber = String((req.body && req.body.jersey_number) || '').trim().slice(0, 12);
  const isCaptain = req.body && req.body.is_captain ? 1 : 0;
  const isGoalkeeper = req.body && req.body.is_goalkeeper ? 1 : 0;

  if (!archiveId || !teamId || !playerId) {
    return res.status(400).json({ error: '请选择有效的球队和球员' });
  }

  const now = db.nowIso();
  db.transaction(() => {
    db.run(
      `INSERT OR IGNORE INTO archive_teams (archive_id, team_id, group_name, created_at) VALUES (?, ?, '', ?)`,
      [archiveId, teamId, now],
      { persist: false }
    );
    db.run(
      `INSERT INTO archive_rosters (archive_id, team_id, player_id, jersey_number, position, is_captain, is_goalkeeper, created_at)
       VALUES (?, ?, ?, ?, '', ?, ?, ?)
       ON CONFLICT(archive_id, team_id, player_id)
       DO UPDATE SET jersey_number = excluded.jersey_number, position = '', is_captain = excluded.is_captain, is_goalkeeper = excluded.is_goalkeeper`,
      [archiveId, teamId, playerId, jerseyNumber, isCaptain, isGoalkeeper, now],
      { persist: false }
    );
  });

  return res.status(201).json({ ok: true, message: '已添加到本届参赛名单' });
});

// 设置本届赛事参赛球员的队长（C）或守门员（GK）身份
router.put('/archives/:id/rosters/:rosterId', (req, res) => {
  const archiveId = parsePositiveId(req.params.id);
  const rosterId = parsePositiveId(req.params.rosterId);
  if (!archiveId || !rosterId) return res.status(400).json({ error: '参数无效' });

  const existing = db.get('SELECT * FROM archive_rosters WHERE id = ? AND archive_id = ?', [rosterId, archiveId]);
  if (!existing) return res.status(404).json({ error: '参赛名单记录不存在' });

  const body = req.body || {};
  const isCaptain = body.is_captain !== undefined ? (body.is_captain ? 1 : 0) : Number(existing.is_captain || 0);
  const isGoalkeeper = body.is_goalkeeper !== undefined ? (body.is_goalkeeper ? 1 : 0) : Number(existing.is_goalkeeper || 0);
  const jerseyNumber =
    body.jersey_number !== undefined ? String(body.jersey_number || '').trim().slice(0, 12) : String(existing.jersey_number || '');

  db.run(
    'UPDATE archive_rosters SET is_captain = ?, is_goalkeeper = ?, jersey_number = ? WHERE id = ? AND archive_id = ?',
    [isCaptain, isGoalkeeper, jerseyNumber, rosterId, archiveId]
  );

  return res.json({
    ok: true,
    is_captain: isCaptain === 1,
    is_goalkeeper: isGoalkeeper === 1,
    message: '已更新参赛球员身份标记',
  });
});

// 批量勾选添加球员到本届赛事球队名单
router.post('/archives/:id/rosters/batch', (req, res) => {
  const archiveId = parsePositiveId(req.params.id);
  const teamId = parsePositiveId(req.body && req.body.team_id);
  const rawIds = req.body && Array.isArray(req.body.player_ids) ? req.body.player_ids : [];
  const playerIds = Array.from(new Set(rawIds.map(parsePositiveId).filter(Boolean)));

  if (!archiveId || !teamId) return res.status(400).json({ error: '参数无效' });
  if (!playerIds.length) return res.status(400).json({ error: '请至少勾选一名球员' });

  const now = db.nowIso();
  let added = 0;
  db.transaction(() => {
    db.run(
      `INSERT OR IGNORE INTO archive_teams (archive_id, team_id, group_name, created_at) VALUES (?, ?, '', ?)`,
      [archiveId, teamId, now],
      { persist: false }
    );
    for (const pid of playerIds) {
      const p = db.get('SELECT id FROM players WHERE id = ?', [pid]);
      if (!p) continue;
      const r = db.run(
        `INSERT OR IGNORE INTO archive_rosters (archive_id, team_id, player_id, jersey_number, position, is_captain, is_goalkeeper, created_at)
         VALUES (?, ?, ?, '', '', 0, 0, ?)`,
        [archiveId, teamId, Number(p.id), now],
        { persist: false }
      );
      if (r.changes > 0) added += 1;
    }
  });

  return res.json({ ok: true, added, message: `已批量添加 ${added} 名球员至本届名单` });
});

// 一键导入某支球队的全部现役球员到本届赛事名单
router.post('/archives/:id/rosters/import-team', (req, res) => {
  const archiveId = parsePositiveId(req.params.id);
  const teamId = parsePositiveId(req.body && req.body.team_id);
  if (!archiveId || !teamId) return res.status(400).json({ error: '参数无效' });

  const teamPlayers = db
    .all("SELECT id, college_team_id, hometown_team_id, hometown_team_ids_json FROM players WHERE career_status = '现役'")
    .filter((p) => Number(p.college_team_id) === teamId || parseHometownTeamIds(p).includes(teamId));
  if (!teamPlayers.length) {
    return res.status(400).json({ error: '该球队暂无现役球员' });
  }

  const now = db.nowIso();
  let added = 0;
  db.transaction(() => {
    db.run(
      `INSERT OR IGNORE INTO archive_teams (archive_id, team_id, group_name, created_at) VALUES (?, ?, '', ?)`,
      [archiveId, teamId, now],
      { persist: false }
    );
    for (const p of teamPlayers) {
      const r = db.run(
        `INSERT OR IGNORE INTO archive_rosters (archive_id, team_id, player_id, jersey_number, position, is_captain, is_goalkeeper, created_at)
         VALUES (?, ?, ?, '', '', 0, 0, ?)`,
        [archiveId, teamId, Number(p.id), now],
        { persist: false }
      );
      if (r.changes > 0) added += 1;
    }
  });

  return res.json({ ok: true, added, total: teamPlayers.length, message: `已导入 ${added} 名现役球员` });
});

router.delete('/archives/:id/rosters/:rosterId', (req, res) => {
  const archiveId = parsePositiveId(req.params.id);
  const rosterId = parsePositiveId(req.params.rosterId);
  if (!archiveId || !rosterId) return res.status(400).json({ error: '参数无效' });

  const existing = db.get('SELECT * FROM archive_rosters WHERE id = ? AND archive_id = ?', [rosterId, archiveId]);
  if (!existing) return res.status(404).json({ error: '参赛名单记录不存在' });
  const player = db.get('SELECT name FROM players WHERE id = ?', [existing.player_id]);
  const team = db.get('SELECT name FROM teams WHERE id = ?', [existing.team_id]);
  const arch = db.get('SELECT title FROM archives WHERE id = ?', [archiveId]);

  let trashId = 0;
  db.transaction(() => {
    trashId = pushTrashRecord({
      entityType: 'archive_roster',
      entityId: existing.id,
      title: `${existing.jersey_number ? `${existing.jersey_number}号 ` : ''}${(player && player.name) || `球员 #${existing.player_id}`}`,
      summary: [team && team.name, arch && arch.title].filter(Boolean).join(' · '),
      payload: { row: existing },
      user: req.user,
    });
    db.run('DELETE FROM archive_rosters WHERE id = ? AND archive_id = ?', [rosterId, archiveId], { persist: false });
  });
  return res.json({ ok: true, trash_id: trashId, message: '已移出参赛名单并存入回收站' });
});

router.post('/archives/:id/matches', (req, res) => {
  const archiveId = parsePositiveId(req.params.id);
  if (!archiveId) return res.status(400).json({ error: '无效的赛事 ID' });
  const arch = db.get('SELECT id, title FROM archives WHERE id = ?', [archiveId]);
  if (!arch) return res.status(404).json({ error: '赛事不存在' });

  const body = req.body || {};
  const homeTeamId = parsePositiveId(body.home_team_id);
  const awayTeamId = parsePositiveId(body.away_team_id);
  if (!homeTeamId || !awayTeamId) return res.status(400).json({ error: '请选择主队和客队' });
  if (homeTeamId === awayTeamId) return res.status(400).json({ error: '主队与客队不能为同一支球队' });

  const homeLineupIds = sanitizeLineupIds(body.home_lineup_ids);
  const awayLineupIds = sanitizeLineupIds(body.away_lineup_ids);
  if ((homeLineupIds && homeLineupIds.length > 11) || (awayLineupIds && awayLineupIds.length > 11)) {
    return res.status(400).json({ error: '每支球队最多选择 11 名首发球员' });
  }

  const status = body.status === 'completed' ? 'completed' : 'scheduled';
  const homeScore = status === 'completed' ? Math.max(0, parseNullableInt(body.home_score) ?? 0) : null;
  const awayScore = status === 'completed' ? Math.max(0, parseNullableInt(body.away_score) ?? 0) : null;
  const homePen = status === 'completed' ? parseNullableInt(body.home_penalty_score) : null;
  const awayPen = status === 'completed' ? parseNullableInt(body.away_penalty_score) : null;
  const matchNo = String(body.match_no || '').trim().replace(/[^\d]/g, '').slice(0, 10);
  const stage = String(body.stage || '').trim().slice(0, 20);
  const roundName = String(body.round_name || '').trim().slice(0, 40);
  const matchTime = String(body.match_time || '').trim().slice(0, 40);
  const venue = String(body.venue || '').trim().slice(0, 80);
  const refereeId = parsePositiveId(body.referee_id);
  const assistantRef1Id = parsePositiveId(body.assistant_referee_1_id);
  const assistantRef2Id = parsePositiveId(body.assistant_referee_2_id);
  const fourthOfficialId = parsePositiveId(body.fourth_official_id);
  const notes = String(body.notes || '').trim().slice(0, 300);
  const rawReplayUrl = String(body.replay_url || '').trim();
  let replayUrl = '';
  if (rawReplayUrl) {
    const cleaned = sanitizeUrl(rawReplayUrl);
    if (!cleaned || !/^https?:\/\//i.test(cleaned)) {
      return res.status(400).json({ error: '回放链接需为有效的 http:// 或 https:// 网址' });
    }
    replayUrl = cleaned.slice(0, 500);
  }
  const sortOrder = parseInt(body.sort_order || '0', 10) || 0;
  const now = db.nowIso();

  let newMatchId = 0;
  db.transaction(() => {
    db.run(
      `INSERT OR IGNORE INTO archive_teams (archive_id, team_id, group_name, created_at) VALUES (?, ?, '', ?)`,
      [archiveId, homeTeamId, now],
      { persist: false }
    );
    db.run(
      `INSERT OR IGNORE INTO archive_teams (archive_id, team_id, group_name, created_at) VALUES (?, ?, '', ?)`,
      [archiveId, awayTeamId, now],
      { persist: false }
    );
    const resIns = db.run(
      `INSERT INTO matches (
        archive_id, match_no, stage, round_name, match_time, venue,
        home_team_id, away_team_id,
        home_score, away_score, home_penalty_score, away_penalty_score,
        referee_id, assistant_referee_1_id, assistant_referee_2_id, fourth_official_id,
        status, notes, replay_url, sort_order, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        archiveId,
        matchNo,
        stage,
        roundName,
        matchTime,
        venue,
        homeTeamId,
        awayTeamId,
        homeScore,
        awayScore,
        homePen,
        awayPen,
        refereeId,
        assistantRef1Id,
        assistantRef2Id,
        fourthOfficialId,
        status,
        notes,
        replayUrl,
        sortOrder,
        now,
        now,
      ],
      { persist: false }
    );
    newMatchId = resIns.lastInsertRowid;
    if (homeLineupIds !== null || awayLineupIds !== null) {
      writeMatchLineupsInTx(newMatchId, homeTeamId, awayTeamId, homeLineupIds || [], awayLineupIds || [], now);
    }
  });

  db.recordAudit(req.user, 'CREATE_MATCH', `赛事《${arch.title}》新增比赛（${roundName || '赛程'}）`);
  return res.status(201).json({ id: newMatchId, message: '比赛已添加' });
});

// 编辑比赛赛程
router.put('/matches/:id', (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: '无效的比赛 ID' });
  const existing = db.get('SELECT * FROM matches WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: '比赛不存在' });

  const body = req.body || {};
  const homeTeamId = parsePositiveId(body.home_team_id) || Number(existing.home_team_id);
  const awayTeamId = parsePositiveId(body.away_team_id) || Number(existing.away_team_id);
  if (homeTeamId === awayTeamId) return res.status(400).json({ error: '主队与客队不能为同一支球队' });

  const homeLineupIds = sanitizeLineupIds(body.home_lineup_ids);
  const awayLineupIds = sanitizeLineupIds(body.away_lineup_ids);
  if ((homeLineupIds && homeLineupIds.length > 11) || (awayLineupIds && awayLineupIds.length > 11)) {
    return res.status(400).json({ error: '每支球队最多选择 11 名首发球员' });
  }

  const status = body.status === 'completed' ? 'completed' : 'scheduled';
  const homeScore = status === 'completed' ? Math.max(0, parseNullableInt(body.home_score) ?? 0) : null;
  const awayScore = status === 'completed' ? Math.max(0, parseNullableInt(body.away_score) ?? 0) : null;
  const homePen = status === 'completed' ? parseNullableInt(body.home_penalty_score) : null;
  const awayPen = status === 'completed' ? parseNullableInt(body.away_penalty_score) : null;
  const matchNo =
    body.match_no !== undefined
      ? String(body.match_no || '').trim().replace(/[^\d]/g, '').slice(0, 10)
      : String(existing.match_no || '');
  const stage = String(body.stage !== undefined ? body.stage : existing.stage || '').trim().slice(0, 20);
  const roundName = String(body.round_name !== undefined ? body.round_name : existing.round_name).trim().slice(0, 40);
  const matchTime = String(body.match_time !== undefined ? body.match_time : existing.match_time).trim().slice(0, 40);
  const venue = String(body.venue !== undefined ? body.venue : existing.venue).trim().slice(0, 80);
  const refereeId = body.referee_id !== undefined ? parsePositiveId(body.referee_id) : (existing.referee_id ? Number(existing.referee_id) : null);
  const assistantRef1Id =
    body.assistant_referee_1_id !== undefined
      ? parsePositiveId(body.assistant_referee_1_id)
      : (existing.assistant_referee_1_id ? Number(existing.assistant_referee_1_id) : null);
  const assistantRef2Id =
    body.assistant_referee_2_id !== undefined
      ? parsePositiveId(body.assistant_referee_2_id)
      : (existing.assistant_referee_2_id ? Number(existing.assistant_referee_2_id) : null);
  const fourthOfficialId =
    body.fourth_official_id !== undefined
      ? parsePositiveId(body.fourth_official_id)
      : (existing.fourth_official_id ? Number(existing.fourth_official_id) : null);
  const notes = String(body.notes !== undefined ? body.notes : existing.notes).trim().slice(0, 300);
  let replayUrl = String(existing.replay_url || '');
  if (body.replay_url !== undefined) {
    const rawReplayUrl = String(body.replay_url || '').trim();
    if (!rawReplayUrl) {
      replayUrl = '';
    } else {
      const cleaned = sanitizeUrl(rawReplayUrl);
      if (!cleaned || !/^https?:\/\//i.test(cleaned)) {
        return res.status(400).json({ error: '回放链接需为有效的 http:// 或 https:// 网址' });
      }
      replayUrl = cleaned.slice(0, 500);
    }
  }
  const sortOrder = body.sort_order !== undefined ? (parseInt(body.sort_order, 10) || 0) : Number(existing.sort_order || 0);
  const now = db.nowIso();

  db.transaction(() => {
    db.run(
      `UPDATE matches
       SET match_no = ?, stage = ?, round_name = ?, match_time = ?, venue = ?,
           home_team_id = ?, away_team_id = ?,
           home_score = ?, away_score = ?, home_penalty_score = ?, away_penalty_score = ?,
           referee_id = ?, assistant_referee_1_id = ?, assistant_referee_2_id = ?, fourth_official_id = ?,
           status = ?, notes = ?, replay_url = ?, sort_order = ?, updated_at = ?
       WHERE id = ?`,
      [
        matchNo,
        stage,
        roundName,
        matchTime,
        venue,
        homeTeamId,
        awayTeamId,
        homeScore,
        awayScore,
        homePen,
        awayPen,
        refereeId,
        assistantRef1Id,
        assistantRef2Id,
        fourthOfficialId,
        status,
        notes,
        replayUrl,
        sortOrder,
        now,
        id,
      ],
      { persist: false }
    );
    if (homeLineupIds !== null || awayLineupIds !== null) {
      writeMatchLineupsInTx(id, homeTeamId, awayTeamId, homeLineupIds || [], awayLineupIds || [], now);
    } else if (homeTeamId !== Number(existing.home_team_id) || awayTeamId !== Number(existing.away_team_id)) {
      db.run('DELETE FROM match_lineups WHERE match_id = ? AND team_id NOT IN (?, ?)', [id, homeTeamId, awayTeamId], {
        persist: false,
      });
    }
  });

  db.recordAudit(req.user, 'UPDATE_MATCH', `更新比赛 #${id}（${status === 'completed' ? `${homeScore}:${awayScore}` : '未开始'}）`);
  return res.json({ ok: true, message: '比赛信息已更新，相关球队与球员数据已自动同步' });
});

// 单独批量设置比赛双方首发阵容（每队最多 11 人）
router.put('/matches/:id/lineups', (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: '无效的比赛 ID' });
  const existing = db.get('SELECT * FROM matches WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: '比赛不存在' });

  const body = req.body || {};
  const homeIds = sanitizeLineupIds(body.home_player_ids) || [];
  const awayIds = sanitizeLineupIds(body.away_player_ids) || [];
  if (homeIds.length > 11 || awayIds.length > 11) {
    return res.status(400).json({ error: '每支球队最多选择 11 名首发球员' });
  }

  const now = db.nowIso();
  db.transaction(() => {
    writeMatchLineupsInTx(id, Number(existing.home_team_id), Number(existing.away_team_id), homeIds, awayIds, now);
  });

  db.recordAudit(req.user, 'UPDATE_MATCH_LINEUPS', `更新比赛 #${id} 首发阵容（主队 ${homeIds.length} 人 / 客队 ${awayIds.length} 人）`);
  return res.json({
    ok: true,
    home_count: homeIds.length,
    away_count: awayIds.length,
    message: `首发阵容已保存（主队 ${homeIds.length} 人 / 客队 ${awayIds.length} 人）`,
  });
});

router.delete('/matches/:id', (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: '无效的比赛 ID' });
  const existing = db.get('SELECT * FROM matches WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: '比赛不存在' });

  const arch = db.get('SELECT title FROM archives WHERE id = ?', [existing.archive_id]);
  const hTeam = db.get('SELECT name FROM teams WHERE id = ?', [existing.home_team_id]);
  const aTeam = db.get('SELECT name FROM teams WHERE id = ?', [existing.away_team_id]);
  const scorePart =
    existing.status === 'completed' && existing.home_score !== null && existing.away_score !== null
      ? ` ${existing.home_score}:${existing.away_score} `
      : ' vs ';
  const matchTitle = `${(hTeam && hTeam.name) || '主队'}${scorePart}${(aTeam && aTeam.name) || '客队'}`;

  let trashId = 0;
  let evCount = 0;
  db.transaction(() => {
    const events = db.all('SELECT * FROM match_events WHERE match_id = ?', [id]);
    const lineups = db.all('SELECT * FROM match_lineups WHERE match_id = ?', [id]);
    evCount = events.length;
    trashId = pushTrashRecord({
      entityType: 'match',
      entityId: existing.id,
      title: matchTitle,
      summary: [
        arch && arch.title,
        existing.round_name || existing.stage,
        existing.match_time,
        events.length ? `${events.length} 条赛况` : '',
        lineups.length ? `${lineups.length} 条首发` : '',
      ]
        .filter(Boolean)
        .join(' · '),
      payload: {
        row: existing,
        match_events: events,
        match_lineups: lineups,
      },
      user: req.user,
    });
    db.run('DELETE FROM match_events WHERE match_id = ?', [id], { persist: false });
    db.run('DELETE FROM match_lineups WHERE match_id = ?', [id], { persist: false });
    db.run('DELETE FROM matches WHERE id = ?', [id], { persist: false });
  });

  db.recordAudit(req.user, 'DELETE_MATCH', `将比赛「${matchTitle}」移入回收站${evCount ? `（含 ${evCount} 条赛况）` : ''}`);
  return res.json({ ok: true, trash_id: trashId, message: '比赛及赛况已移入回收站（30天内可恢复）' });
});

// 批量快捷导入整届赛事的赛程、赛果、首发与赛况（适配足球中国 App 信息页 + 赛况长截图识图文本）
router.post('/archives/:id/matches/batch-import', (req, res) => {
  const archiveId = parsePositiveId(req.params.id);
  if (!archiveId) return res.status(400).json({ error: '无效的赛事 ID' });
  const body = req.body || {};
  const rawText = String(body.text || '');
  if (!rawText.trim()) {
    return res.status(400).json({ error: '请先粘贴要导入的赛程与赛况文本' });
  }
  const result = runArchiveMatchesBatchImport(
    archiveId,
    rawText,
    {
      dry_run: Boolean(body.dry_run),
      duplicate_mode: body.duplicate_mode,
      events_mode: body.events_mode,
      auto_create_players: body.auto_create_players !== false,
      auto_enroll_teams: body.auto_enroll_teams !== false,
    },
    req.user
  );
  if (result.error) {
    return res.status(result.status || 400).json({ error: result.error, ...(result.payload || {}) });
  }
  return res.json(result.payload);
});

// 单场比赛批量快捷导入赛况与首发（无需重复填写主客队与赛程元信息）
router.post('/matches/:id/events/batch-import', (req, res) => {
  const matchId = parsePositiveId(req.params.id);
  if (!matchId) return res.status(400).json({ error: '无效的比赛 ID' });
  const body = req.body || {};
  const rawText = String(body.text || '');
  if (!rawText.trim()) {
    return res.status(400).json({ error: '请先粘贴要导入的赛况文本' });
  }
  const result = runSingleMatchEventsBatchImport(
    matchId,
    rawText,
    {
      dry_run: Boolean(body.dry_run),
      events_mode: body.events_mode,
      auto_create_players: body.auto_create_players !== false,
    },
    req.user
  );
  if (result.error) {
    return res.status(result.status || 400).json({ error: result.error, ...(result.payload || {}) });
  }
  return res.json(result.payload);
});

// 添加赛况（进球、点球、失点球、乌龙球、助攻、黄牌、红牌、换人；支持球队官员红黄牌）
router.post('/matches/:id/events', (req, res) => {
  const matchId = parsePositiveId(req.params.id);
  if (!matchId) return res.status(400).json({ error: '无效的比赛 ID' });
  const match = db.get('SELECT * FROM matches WHERE id = ?', [matchId]);
  if (!match) return res.status(404).json({ error: '比赛不存在' });
  if (match.status !== 'completed') {
    return res.status(400).json({ error: '仅已完赛的比赛可添加赛况，请先将比赛状态改为「已完赛」' });
  }

  const body = req.body || {};
  const teamId = parsePositiveId(body.team_id);
  if (teamId !== Number(match.home_team_id) && teamId !== Number(match.away_team_id)) {
    return res.status(400).json({ error: '事件所属球队必须是本场比赛的主队或客队' });
  }

  const eventType = String(body.event_type || '').trim();
  if (!VALID_EVENT_TYPES.has(eventType)) {
    return res.status(400).json({ error: '无效的赛况事件类型' });
  }

  const isPostmatch = body.is_postmatch ? 1 : 0;
  const isHalftime = !isPostmatch && body.is_halftime ? 1 : 0;
  const archRow = db.get('SELECT half_time_minutes FROM archives WHERE id = ?', [match.archive_id]);
  const halfMin = Math.min(90, Math.max(5, Number((archRow && archRow.half_time_minutes) || 45)));
  const minute = isPostmatch
    ? halfMin * 2
    : isHalftime
    ? halfMin
    : Math.min(180, Math.max(0, parseInt(body.minute || '0', 10) || 0));
  const extraMinute = isPostmatch || isHalftime ? 0 : Math.min(30, Math.max(0, parseInt(body.extra_minute || '0', 10) || 0));
  const playerId = parsePositiveId(body.player_id);
  const relatedPlayerId = parsePositiveId(body.related_player_id);
  let note = String(body.note || '').trim().slice(0, 120);
  const officialLabel = String(body.official_name || '').trim().slice(0, 80);
  const isCardType = eventType === 'yellow_card' || eventType === 'second_yellow_red' || eventType === 'red_card';
  let autoOfficialInfo = null;
  if (!playerId && isCardType && (officialLabel || /^官员[:：]/.test(note))) {
    const rawOff = officialLabel || note.replace(/^官员[:：]\s*/, '').trim();
    const mOff = rawOff.match(/^(主教练|助理教练|领队|教练|队医)\s*(.*)$/);
    const offRole = normalizeOfficialRoleName(mOff ? mOff[1] : '主教练');
    const offName = (mOff ? mOff[2] : rawOff).trim();
    const cleanLabel = offName ? `${offRole} ${offName}` : offRole;
    note = `官员:${cleanLabel}`;
    if (offName) autoOfficialInfo = { role: offRole, name: offName.slice(0, 50) };
  } else if (!playerId) {
    return res.status(400).json({ error: '请选择关联的球员' });
  }

  const now = db.nowIso();
  const resIns = db.run(
    `INSERT INTO match_events (match_id, team_id, minute, extra_minute, is_halftime, is_postmatch, event_type, player_id, related_player_id, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [matchId, teamId, minute, extraMinute, isHalftime, isPostmatch, eventType, playerId, relatedPlayerId, note, now]
  );

  if (autoOfficialInfo) {
    const existingOffs = db.all('SELECT name FROM archive_officials WHERE archive_id = ? AND team_id = ?', [
      match.archive_id,
      teamId,
    ]);
    const normTarget = autoOfficialInfo.name.toLowerCase().replace(/[\s·・.．\-_'’]+/g, '');
    const exists = existingOffs.some(
      (o) => String(o.name || '').toLowerCase().replace(/[\s·・.．\-_'’]+/g, '') === normTarget
    );
    if (!exists) {
      db.run(
        `INSERT INTO archive_officials (
          archive_id, team_id, role, name, student_id, class_name, contact, photo_url, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, '', '', '', '', 0, ?, ?)`,
        [match.archive_id, teamId, autoOfficialInfo.role, autoOfficialInfo.name, now, now]
      );
    }
  }

  db.recordAudit(
    req.user,
    'ADD_MATCH_EVENT',
    `比赛 #${matchId} 新增赛况（${eventType} · ${isPostmatch ? '赛后' : isHalftime ? '半场' : `${minute}'`}）`
  );
  return res.status(201).json({ id: resIns.lastInsertRowid, message: '赛况已记录，球员与球队数据已自动更新' });
});

router.delete('/match-events/:id', (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: '无效的事件 ID' });
  const existing = db.get('SELECT * FROM match_events WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: '赛况记录不存在' });

  const player = existing.player_id ? db.get('SELECT name FROM players WHERE id = ?', [existing.player_id]) : null;
  const team = db.get('SELECT name FROM teams WHERE id = ?', [existing.team_id]);
  const match = db.get(
    `SELECT m.id, ht.name AS home_name, at.name AS away_name
     FROM matches m
     LEFT JOIN teams ht ON ht.id = m.home_team_id
     LEFT JOIN teams at ON at.id = m.away_team_id
     WHERE m.id = ?`,
    [existing.match_id]
  );
  const timeLbl = existing.is_postmatch ? '赛后' : existing.is_halftime ? '半场' : `${existing.minute}'`;
  const evTypeLabels = {
    goal: '进球',
    penalty_goal: '点球',
    own_goal: '乌龙',
    penalty_miss: '失点',
    yellow_card: '黄牌',
    second_yellow_red: '双黄变一红',
    red_card: '红牌',
    substitution: '换人',
    assist: '助攻',
  };
  const who = (player && player.name) || String(existing.note || '').replace(/^官员[:：]\s*/, '') || '球员';
  const evTitle = `${timeLbl} ${evTypeLabels[existing.event_type] || existing.event_type} · ${who}`;

  let trashId = 0;
  db.transaction(() => {
    trashId = pushTrashRecord({
      entityType: 'match_event',
      entityId: existing.id,
      title: evTitle,
      summary: [team && team.name, match ? `${match.home_name || '主队'} vs ${match.away_name || '客队'}` : `比赛 #${existing.match_id}`]
        .filter(Boolean)
        .join(' · '),
      payload: { row: existing },
      user: req.user,
    });
    db.run('DELETE FROM match_events WHERE id = ?', [id], { persist: false });
  });
  db.recordAudit(req.user, 'DELETE_MATCH_EVENT', `将比赛 #${existing.match_id} 赛况「${evTitle}」移入回收站`);
  return res.json({ ok: true, trash_id: trashId, message: '赛况已移入回收站，统计数据已同步更新' });
});

/* ==================== 6. 排班冲突检测 & 小组赛自动编排 ==================== */
router.post('/matches/check-conflicts', (req, res) => {
  const body = req.body || {};
  const excludeMatchId = parsePositiveId(body.exclude_match_id) || 0;
  const windowMinutes = Math.min(240, Math.max(30, parseInt(body.window_minutes || '90', 10) || 90));
  try {
    const conflicts = detectMatchConflicts(body, { excludeMatchId, windowMinutes });
    return res.json({ conflicts });
  } catch (err) {
    return res.status(400).json({ error: err.message || '冲突检测失败' });
  }
});

router.post('/archives/:id/matches/auto-schedule', (req, res) => {
  const archiveId = parsePositiveId(req.params.id);
  if (!archiveId) return res.status(400).json({ error: '无效的赛事 ID' });
  const arch = db.get('SELECT id, title FROM archives WHERE id = ?', [archiveId]);
  if (!arch) return res.status(404).json({ error: '赛事不存在' });

  const body = req.body || {};
  const isDryRun = body.dry_run !== false;

  try {
    if (isDryRun) {
      const preview = buildAutoGroupSchedule(archiveId, body);
      return res.json({ ok: true, dry_run: true, ...preview });
    }

    const toCreate =
      Array.isArray(body.matches) && body.matches.length > 0
        ? body.matches
        : buildAutoGroupSchedule(archiveId, body).matches;

    if (!toCreate.length) {
      return res.status(400).json({ error: '没有可写入的比赛场次' });
    }

    const now = db.nowIso();
    const insertedIds = [];
    db.transaction(() => {
      for (const m of toCreate) {
        const homeId = parsePositiveId(m.home_team_id);
        const awayId = parsePositiveId(m.away_team_id);
        if (!homeId || !awayId || homeId === awayId) {
          throw new Error('预览赛程中存在无效的主客队 ID');
        }
        const matchNo = String(m.match_no || '').trim().replace(/[^\d]/g, '').slice(0, 10);
        const stage = String(m.stage || '小组赛').trim().slice(0, 20) || '小组赛';
        const roundName = String(m.round_name || '').trim().slice(0, 40);
        const matchTime = String(m.match_time || '').trim().slice(0, 40);
        const venue = String(m.venue || '').trim().slice(0, 80);

        const ins = db.run(
          `INSERT INTO matches (
            archive_id, match_no, stage, round_name, match_time, venue,
            home_team_id, away_team_id, status, notes, replay_url, sort_order, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', '', '', 0, ?, ?)`,
          [archiveId, matchNo, stage, roundName, matchTime, venue, homeId, awayId, now, now],
          { persist: false }
        );
        insertedIds.push(ins.lastInsertRowid);
      }
    });

    db.recordAudit(
      req.user,
      'AUTO_SCHEDULE_MATCHES',
      `赛事《${arch.title}》自动编排并创建 ${insertedIds.length} 场小组赛赛程`
    );
    return res.status(201).json({
      ok: true,
      created: insertedIds.length,
      ids: insertedIds,
      message: `已成功编排并创建 ${insertedIds.length} 场小组赛赛程`,
    });
  } catch (err) {
    return res.status(400).json({ error: err.message || '自动编排失败' });
  }
});

module.exports = router;
