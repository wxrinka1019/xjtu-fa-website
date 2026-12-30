const express = require('express');
const db = require('../db/database');
const { requireAuth, requireRoles } = require('../middleware/auth');
const { uploadSpreadsheet } = require('../middleware/upload');
const { sanitizeUrl } = require('../utils/sanitize');
const {
  parseHometownTeamIds,
  getAllTeamStatsMap,
  getAllPlayerStatsMap,
  getTeamDetail,
  getPlayerDetail,
  getArchiveCompetitionData,
} = require('../utils/football-stats');
const { generateOrderBookDocxBuffer } = require('../utils/order-book-docx');
const { buildPlayerImportTemplateXlsx, parsePlayerImportXlsx } = require('../utils/player-import-xlsx');
const {
  runArchiveMatchesBatchImport,
  runSingleMatchEventsBatchImport,
} = require('../utils/match-batch-importer');
const { pushTrashRecord } = require('../utils/trash-bin');
const { buildAutoGroupSchedule, detectMatchConflicts } = require('../utils/match-scheduler');
const {
  buildArchiveReportXlsxBuffer,
  buildRefereesReportXlsxBuffer,
} = require('../utils/xlsx-builder');

const router = express.Router();
router.use(requireAuth);
const requireGeneralContent = requireRoles('superadmin', 'admin');

const VALID_TEAM_CATEGORIES = new Set(['书院足球队', '老乡杯足球队']);
const VALID_CAREER_STATUS = new Set(['现役', '退役']);
const VALID_EVENT_TYPES = new Set([
  'goal',
  'penalty_goal',
  'own_goal',
  'penalty_miss',
  'yellow_card',
  'second_yellow_red',
  'red_card',
  'substitution',
]);

function sanitizeHometownTeamIds(body) {
  const set = new Set();
  if (body && Array.isArray(body.hometown_team_ids)) {
    for (const v of body.hometown_team_ids) {
      const n = parsePositiveId(v);
      if (n) set.add(n);
    }
  } else if (body && body.hometown_team_id) {
    const n = parsePositiveId(body.hometown_team_id);
    if (n) set.add(n);
  }
  return Array.from(set);
}

function sanitizeHonorsList(list) {
  if (!Array.isArray(list)) return [];
  return list
    .slice(0, 60)
    .filter((h) => h && typeof h === 'object' && String(h.title || '').trim())
    .map((h) => ({
      year: String(h.year || '').trim().slice(0, 24),
      title: String(h.title || '').trim().slice(0, 120),
    }));
}

function parseNullableInt(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = parseInt(val, 10);
  return Number.isInteger(n) ? n : null;
}

function parsePositiveId(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = parseInt(val, 10);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function normDupKey(val) {
  return String(val || '').trim().toLowerCase();
}

function findDuplicateTeams(name) {
  const target = normDupKey(name);
  if (!target) return [];
  const rows = db.all(
    'SELECT id, name, name_en, category, logo_url, founded_year, captain_name FROM teams ORDER BY id ASC'
  );
  const matched = rows.filter((t) => normDupKey(t.name) === target);
  if (!matched.length) return [];
  const allPlayers = db.all('SELECT college_team_id, hometown_team_id, hometown_team_ids_json FROM players');
  return matched.map((t) => {
    const tid = Number(t.id);
    let playersCount = 0;
    for (const p of allPlayers) {
      if (Number(p.college_team_id) === tid || parseHometownTeamIds(p).includes(tid)) {
        playersCount += 1;
      }
    }
    return {
      id: tid,
      name: t.name || '',
      name_en: t.name_en || '',
      category: t.category || '书院足球队',
      logo_url: t.logo_url || '',
      founded_year: t.founded_year || '',
      captain_name: t.captain_name || '',
      players_count: playersCount,
      matched_fields: ['name'],
      reasons: ['球队名称相同'],
    };
  });
}

function findDuplicateActivePlayers({
  name,
  jerseyNumber,
  careerStatus,
  isSpecialAthlete,
  studentId,
  className,
  photoUrl,
  collegeTeamId,
  hometownTeamIds,
}) {
  const targetName = normDupKey(name);
  const targetJersey = normDupKey(jerseyNumber);
  const candidateTeamIds = new Set();
  if (collegeTeamId) candidateTeamIds.add(Number(collegeTeamId));
  for (const hid of hometownTeamIds || []) {
    if (hid) candidateTeamIds.add(Number(hid));
  }

  const teamRows = db.all('SELECT id, name, category FROM teams');
  const teamMap = new Map(teamRows.map((t) => [Number(t.id), t]));
  const activeRows = db.all(
    `SELECT id, name, student_id, class_name, photo_url, jersey_number, career_status, is_special_athlete,
            college_team_id, hometown_team_id, hometown_team_ids_json
     FROM players
     WHERE COALESCE(career_status, '现役') != '退役'
     ORDER BY id ASC`
  );

  const duplicates = [];
  for (const ep of activeRows) {
    const epCollegeId = parsePositiveId(ep.college_team_id);
    const epHometownIds = parseHometownTeamIds(ep);
    const epTeamIds = new Set();
    if (epCollegeId) epTeamIds.add(epCollegeId);
    for (const hid of epHometownIds) epTeamIds.add(hid);

    const reasons = [];
    const matchedFields = [];
    if (targetName && normDupKey(ep.name) === targetName) {
      reasons.push('现役球员重名');
      matchedFields.push('name');
    }
    const sharedTeamNames = [];
    if (targetJersey && normDupKey(ep.jersey_number) === targetJersey && candidateTeamIds.size > 0) {
      for (const tid of candidateTeamIds) {
        if (epTeamIds.has(tid)) {
          const tInfo = teamMap.get(tid);
          sharedTeamNames.push(tInfo ? tInfo.name : `球队#${tid}`);
        }
      }
      if (sharedTeamNames.length > 0) {
        reasons.push(`同球队号码相同（${sharedTeamNames.join('、')} · ${jerseyNumber}号）`);
        matchedFields.push('jersey', 'team');
      }
    }
    if (!reasons.length) continue;

    const epCollegeTeam = epCollegeId ? teamMap.get(epCollegeId) : null;
    const epHometownNames = epHometownIds
      .map((tid) => (teamMap.get(tid) ? teamMap.get(tid).name : ''))
      .filter(Boolean);

    duplicates.push({
      id: Number(ep.id),
      name: ep.name || '',
      jersey_number: ep.jersey_number || '',
      career_status: ep.career_status || '现役',
      is_special_athlete: Boolean(Number(ep.is_special_athlete || 0)),
      student_id: ep.student_id || '',
      class_name: ep.class_name || '',
      photo_url: ep.photo_url || '',
      college_team_id: epCollegeId,
      college_team_name: epCollegeTeam ? epCollegeTeam.name : '',
      hometown_team_ids: epHometownIds,
      hometown_team_names: epHometownNames,
      matched_fields: matchedFields,
      reasons,
    });
  }

  const candCollegeTeam = collegeTeamId ? teamMap.get(Number(collegeTeamId)) : null;
  const candHometownNames = (hometownTeamIds || [])
    .map((tid) => (teamMap.get(Number(tid)) ? teamMap.get(Number(tid)).name : ''))
    .filter(Boolean);

  return {
    candidate: {
      name,
      jersey_number: jerseyNumber,
      career_status: careerStatus || '现役',
      is_special_athlete: Boolean(isSpecialAthlete),
      student_id: studentId || '',
      class_name: className || '',
      photo_url: photoUrl || '',
      college_team_id: collegeTeamId || null,
      college_team_name: candCollegeTeam ? candCollegeTeam.name : '',
      hometown_team_ids: hometownTeamIds || [],
      hometown_team_names: candHometownNames,
    },
    duplicates,
  };
}

function findDuplicateReferees(name) {
  const target = normDupKey(name);
  if (!target) return [];
  const rows = db.all(
    'SELECT id, name, level, status, student_id, contact, photo_url, notes FROM referees ORDER BY id ASC'
  );
  return rows
    .filter((r) => normDupKey(r.name) === target)
    .map((r) => ({
      id: Number(r.id),
      name: r.name || '',
      level: r.level || '校级裁判',
      status: r.status || '在任',
      student_id: r.student_id || '',
      contact: r.contact || '',
      photo_url: r.photo_url || '',
      matched_fields: ['name'],
      reasons: ['裁判员姓名相同'],
    }));
}

/* ==================== 1. 新闻与公告独立发布人管理 ==================== */
router.use('/publishers', requireGeneralContent);
router.get('/publishers', (_req, res) => {
  const rows = db.all('SELECT id, name, sort_order, created_at FROM publishers ORDER BY sort_order ASC, id ASC');
  res.json({
    items: rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      sort_order: Number(r.sort_order || 0),
      created_at: r.created_at,
    })),
  });
});

router.post('/publishers', (req, res) => {
  const name = String((req.body && req.body.name) || '').trim().slice(0, 50);
  if (!name) return res.status(400).json({ error: '发布人名称不能为空' });

  const dup = db.get('SELECT id FROM publishers WHERE name = ?', [name]);
  if (dup) return res.status(409).json({ error: '该发布人名称已存在' });

  const maxOrder = Number((db.get('SELECT COALESCE(MAX(sort_order), 0) AS mx FROM publishers') || {}).mx || 0);
  const result = db.run(
    'INSERT INTO publishers (name, sort_order, created_at) VALUES (?, ?, ?)',
    [name, maxOrder + 10, db.nowIso()]
  );

  db.recordAudit(req.user, 'CREATE_PUBLISHER', `新增发布人「${name}」`);
  return res.status(201).json({
    id: result.lastInsertRowid,
    item: { id: result.lastInsertRowid, name, sort_order: maxOrder + 10 },
    message: '发布人已添加',
  });
});

router.put('/publishers/:id', (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: '无效的发布人 ID' });
  const existing = db.get('SELECT id, name FROM publishers WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: '发布人不存在' });

  const name = String((req.body && req.body.name) || '').trim().slice(0, 50);
  if (!name) return res.status(400).json({ error: '发布人名称不能为空' });

  const dup = db.get('SELECT id FROM publishers WHERE name = ? AND id != ?', [name, id]);
  if (dup) return res.status(409).json({ error: '该发布人名称已存在' });

  db.run('UPDATE publishers SET name = ? WHERE id = ?', [name, id]);
  db.recordAudit(req.user, 'UPDATE_PUBLISHER', `修改发布人「${existing.name}」→「${name}」`);
  return res.json({ ok: true, message: '发布人已更新' });
});

router.delete('/publishers/:id', (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: '无效的发布人 ID' });
  const existing = db.get('SELECT * FROM publishers WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: '发布人不存在' });

  let trashId = 0;
  db.transaction(() => {
    trashId = pushTrashRecord({
      entityType: 'publisher',
      entityId: existing.id,
      title: existing.name,
      summary: '发布人 / 发布部门选项',
      payload: { row: existing },
      user: req.user,
    });
    db.run('DELETE FROM publishers WHERE id = ?', [id], { persist: false });
  });
  db.recordAudit(req.user, 'DELETE_PUBLISHER', `将发布人「${existing.name}」移入回收站`);
  return res.json({ ok: true, trash_id: trashId, message: '发布人已移入回收站（30天内可恢复）' });
});

/* ==================== 2. 注册球队管理（书院足球队 / 老乡杯足球队） ==================== */
router.get('/teams', (req, res) => {
  const category = String(req.query.category || '').trim();
  const q = String(req.query.q || '').trim();
  const where = [];
  const params = [];

  if (category && category !== '全部' && VALID_TEAM_CATEGORIES.has(category)) {
    where.push('category = ?');
    params.push(category);
  }
  if (q) {
    where.push('(name LIKE ? OR captain_name LIKE ? OR intro LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = db.all(
    `SELECT * FROM teams ${whereSql} ORDER BY category ASC, sort_order ASC, id ASC`,
    params
  );

  const statsMap = getAllTeamStatsMap();
  res.json({
    items: rows.map((r) => {
      const id = Number(r.id);
      const st = statsMap.get(id) || {
        played: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        goals_for: 0,
        goals_against: 0,
        goal_diff: 0,
        points: 0,
        win_rate: 0,
        honors_count: Number(r.base_honors || 0),
        manual_honors_list: [],
        auto_honors_list: [],
        players_count: 0,
      };
      return {
        id,
        name: r.name,
        name_en: r.name_en || '',
        category: r.category,
        logo_url: r.logo_url || '',
        founded_year: r.founded_year || '',
        captain_name: r.captain_name || '',
        intro: r.intro || '',
        base_honors: Number(r.base_honors || 0),
        honors_list: st.manual_honors_list,
        auto_honors_list: st.auto_honors_list,
        sort_order: Number(r.sort_order || 0),
        stats: {
          played: st.played,
          wins: st.wins,
          draws: st.draws,
          losses: st.losses,
          goals_for: st.goals_for,
          goals_against: st.goals_against,
          goal_diff: st.goal_diff,
          win_rate: st.win_rate,
          honors_count: st.honors_count,
          players_count: st.players_count,
        },
        created_at: r.created_at,
        updated_at: r.updated_at,
      };
    }),
  });
});

router.get('/teams/:id', (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: '无效的球队 ID' });
  const detail = getTeamDetail(id, { includePrivate: true });
  if (!detail) return res.status(404).json({ error: '球队不存在' });
  return res.json({ item: detail });
});

router.post('/teams', (req, res) => {
  const body = req.body || {};
  const name = String(body.name || '').trim().slice(0, 80);
  const nameEn = String(body.name_en || '').trim().slice(0, 140);
  const category = VALID_TEAM_CATEGORIES.has(body.category) ? body.category : '书院足球队';
  const logoUrl = sanitizeUrl(body.logo_url || '');
  const foundedYear = String(body.founded_year || '').trim().slice(0, 20);
  const captainName = String(body.captain_name || '').trim().slice(0, 40);
  const intro = String(body.intro || '').trim().slice(0, 1500);
  const baseHonors = Math.max(0, parseInt(body.base_honors || '0', 10) || 0);
  const honorsList = sanitizeHonorsList(body.honors_list);
  const sortOrder = parseInt(body.sort_order || '0', 10) || 0;
  const now = db.nowIso();

  if (!name) return res.status(400).json({ error: '球队名称不能为空' });

  const force = Boolean(body.force);
  if (!force) {
    const duplicates = findDuplicateTeams(name);
    if (duplicates.length > 0) {
      return res.status(409).json({
        error: '检测到同名球队，请核对信息后确认是否继续添加',
        code: 'DUPLICATE_DETECTED',
        entity_type: 'team',
        candidate: {
          name,
          name_en: nameEn,
          category,
          logo_url: logoUrl,
          founded_year: foundedYear,
          captain_name: captainName,
        },
        duplicates,
      });
    }
  }

  const result = db.run(
    `INSERT INTO teams (name, name_en, category, logo_url, founded_year, captain_name, intro, base_honors, honors_json, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      name,
      nameEn,
      category,
      logoUrl,
      foundedYear,
      captainName,
      intro,
      baseHonors,
      JSON.stringify(honorsList),
      sortOrder,
      now,
      now,
    ]
  );

  db.recordAudit(req.user, 'CREATE_TEAM', `注册球队「${name}」（${category}）${force ? '（人工确认重复添加）' : ''}`);
  return res.status(201).json({ id: result.lastInsertRowid, message: '球队注册成功' });
});

router.put('/teams/:id', (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: '无效的球队 ID' });
  const existing = db.get('SELECT id FROM teams WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: '球队不存在' });

  const body = req.body || {};
  const name = String(body.name || '').trim().slice(0, 80);
  const nameEn = String(body.name_en || '').trim().slice(0, 140);
  const category = VALID_TEAM_CATEGORIES.has(body.category) ? body.category : '书院足球队';
  const logoUrl = sanitizeUrl(body.logo_url || '');
  const foundedYear = String(body.founded_year || '').trim().slice(0, 20);
  const captainName = String(body.captain_name || '').trim().slice(0, 40);
  const intro = String(body.intro || '').trim().slice(0, 1500);
  const baseHonors = Math.max(0, parseInt(body.base_honors || '0', 10) || 0);
  const honorsList = sanitizeHonorsList(body.honors_list);
  const sortOrder = parseInt(body.sort_order || '0', 10) || 0;
  const now = db.nowIso();

  if (!name) return res.status(400).json({ error: '球队名称不能为空' });

  db.run(
    `UPDATE teams
     SET name = ?, name_en = ?, category = ?, logo_url = ?, founded_year = ?, captain_name = ?, intro = ?,
         base_honors = ?, honors_json = ?, sort_order = ?, updated_at = ?
     WHERE id = ?`,
    [
      name,
      nameEn,
      category,
      logoUrl,
      foundedYear,
      captainName,
      intro,
      baseHonors,
      JSON.stringify(honorsList),
      sortOrder,
      now,
      id,
    ]
  );

  db.recordAudit(req.user, 'UPDATE_TEAM', `更新球队「${name}」`);
  return res.json({ ok: true, message: '球队信息已更新' });
});

router.delete('/teams/:id', (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: '无效的球队 ID' });
  const existing = db.get('SELECT * FROM teams WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: '球队不存在' });

  let trashId = 0;
  let matchCount = 0;
  db.transaction(() => {
    const matchRows = db.all('SELECT * FROM matches WHERE home_team_id = ? OR away_team_id = ?', [id, id]);
    const matchIds = matchRows.map((m) => Number(m.id));
    let matchEvents = [];
    let matchLineups = [];
    if (matchIds.length) {
      const ph = matchIds.map(() => '?').join(', ');
      matchEvents = db.all(`SELECT * FROM match_events WHERE match_id IN (${ph})`, matchIds);
      matchLineups = db.all(`SELECT * FROM match_lineups WHERE match_id IN (${ph})`, matchIds);
    }
    const extraTeamLineups = db.all('SELECT * FROM match_lineups WHERE team_id = ?', [id]);
    const luSeen = new Set(matchLineups.map((l) => Number(l.id)));
    for (const l of extraTeamLineups) {
      if (!luSeen.has(Number(l.id))) matchLineups.push(l);
    }

    const archiveTeams = db.all('SELECT * FROM archive_teams WHERE team_id = ?', [id]);
    const archiveOfficials = db.all('SELECT * FROM archive_officials WHERE team_id = ?', [id]);
    const archiveRosters = db.all('SELECT * FROM archive_rosters WHERE team_id = ?', [id]);

    const collegePlayerIds = db
      .all('SELECT id FROM players WHERE college_team_id = ?', [id])
      .map((p) => Number(p.id));
    const allPlayersForClean = db.all('SELECT id, hometown_team_id, hometown_team_ids_json FROM players');
    const hometownPlayerIds = [];
    for (const pl of allPlayersForClean) {
      const htIds = parseHometownTeamIds(pl);
      if (htIds.includes(id)) hometownPlayerIds.push(Number(pl.id));
    }

    const archiveAwardRefs = [];
    for (const col of ['champion_team_id', 'runner_up_team_id', 'third_place_team_id', 'golden_boot_team_id', 'fmvp_team_id']) {
      const aRows = db.all(`SELECT id FROM archives WHERE ${col} = ?`, [id]);
      for (const ar of aRows) archiveAwardRefs.push({ archive_id: Number(ar.id), column: col });
    }

    matchCount = matchRows.length;
    const sumParts = [
      existing.category,
      matchRows.length ? `${matchRows.length} 场关联比赛` : '',
      archiveTeams.length ? `${archiveTeams.length} 届参赛记录` : '',
      collegePlayerIds.length + hometownPlayerIds.length
        ? `${collegePlayerIds.length + hometownPlayerIds.length} 名关联球员`
        : '',
    ].filter(Boolean);

    trashId = pushTrashRecord({
      entityType: 'team',
      entityId: existing.id,
      title: existing.name,
      summary: sumParts.join(' · '),
      payload: {
        row: existing,
        archive_teams: archiveTeams,
        archive_officials: archiveOfficials,
        archive_rosters: archiveRosters,
        matches: matchRows,
        match_events: matchEvents,
        match_lineups: matchLineups,
        college_player_ids: collegePlayerIds,
        hometown_player_ids: hometownPlayerIds,
        archive_award_refs: archiveAwardRefs,
      },
      user: req.user,
    });

    for (const m of matchRows) {
      db.run('DELETE FROM match_events WHERE match_id = ?', [m.id], { persist: false });
      db.run('DELETE FROM match_lineups WHERE match_id = ?', [m.id], { persist: false });
    }
    db.run('DELETE FROM match_lineups WHERE team_id = ?', [id], { persist: false });
    db.run('DELETE FROM matches WHERE home_team_id = ? OR away_team_id = ?', [id, id], { persist: false });
    db.run('DELETE FROM archive_officials WHERE team_id = ?', [id], { persist: false });
    db.run('DELETE FROM archive_rosters WHERE team_id = ?', [id], { persist: false });
    db.run('DELETE FROM archive_teams WHERE team_id = ?', [id], { persist: false });
    db.run('UPDATE players SET college_team_id = NULL WHERE college_team_id = ?', [id], { persist: false });
    db.run('UPDATE players SET hometown_team_id = NULL WHERE hometown_team_id = ?', [id], { persist: false });
    for (const pl of allPlayersForClean) {
      const htIds = parseHometownTeamIds(pl);
      if (htIds.includes(id)) {
        const nextIds = htIds.filter((x) => x !== id);
        db.run(
          'UPDATE players SET hometown_team_id = ?, hometown_team_ids_json = ? WHERE id = ?',
          [nextIds[0] || null, JSON.stringify(nextIds), pl.id],
          { persist: false }
        );
      }
    }
    db.run('UPDATE archives SET champion_team_id = NULL WHERE champion_team_id = ?', [id], { persist: false });
    db.run('UPDATE archives SET runner_up_team_id = NULL WHERE runner_up_team_id = ?', [id], { persist: false });
    db.run('UPDATE archives SET third_place_team_id = NULL WHERE third_place_team_id = ?', [id], { persist: false });
    db.run('UPDATE archives SET golden_boot_team_id = NULL WHERE golden_boot_team_id = ?', [id], { persist: false });
    db.run('UPDATE archives SET fmvp_team_id = NULL WHERE fmvp_team_id = ?', [id], { persist: false });
    db.run('DELETE FROM teams WHERE id = ?', [id], { persist: false });
  });

  db.recordAudit(req.user, 'DELETE_TEAM', `将球队「${existing.name}」移入回收站${matchCount ? `（含 ${matchCount} 场关联比赛）` : ''}`);
  return res.json({ ok: true, trash_id: trashId, message: '球队及关联记录已移入回收站（30天内可恢复）' });
});

/* ==================== 3. 球员管理 ==================== */
router.get('/players', (req, res) => {
  const teamId = parsePositiveId(req.query.team_id);
  const careerStatus = String(req.query.career_status || '').trim();
  const q = String(req.query.q || '').trim();
  const where = [];
  const params = [];

  if (careerStatus && careerStatus !== '全部' && VALID_CAREER_STATUS.has(careerStatus)) {
    where.push('career_status = ?');
    params.push(careerStatus);
  }
  if (q) {
    where.push('(name LIKE ? OR student_id LIKE ? OR class_name LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  let rows = db.all(`SELECT * FROM players ${whereSql} ORDER BY CASE career_status WHEN '现役' THEN 0 ELSE 1 END, id DESC`, params);
  if (teamId) {
    rows = rows.filter(
      (r) => Number(r.college_team_id) === teamId || parseHometownTeamIds(r).includes(teamId)
    );
  }

  const teamRows = db.all('SELECT id, name, category, logo_url FROM teams');
  const teamMap = new Map(teamRows.map((t) => [Number(t.id), t]));
  const statsMap = getAllPlayerStatsMap();

  res.json({
    items: rows.map((r) => {
      const id = Number(r.id);
      const st = statsMap.get(id) || {
        goals: Number(r.base_goals || 0),
        match_goals: 0,
        assists: Number(r.base_assists || 0),
        match_assists: 0,
        penalty_goals: 0,
        penalty_misses: 0,
        yellow_cards: 0,
        red_cards: 0,
        appearances: 0,
        starts: 0,
        honors_count: Number(r.base_honors || 0),
        manual_honors_list: [],
        auto_honors_list: [],
        tournaments_count: 0,
      };
      const ct = r.college_team_id ? teamMap.get(Number(r.college_team_id)) : null;
      const htIds = parseHometownTeamIds(r);
      const hometownTeams = htIds
        .map((tid) => teamMap.get(tid))
        .filter(Boolean)
        .map((t) => ({ id: Number(t.id), name: t.name, logo_url: t.logo_url || '' }));
      const firstHt = hometownTeams[0] || null;
      return {
        id,
        name: r.name,
        student_id: r.student_id || '',
        class_name: r.class_name || '',
        photo_url: r.photo_url || '',
        jersey_number: r.jersey_number || '',
        career_status: r.career_status || '现役',
        is_special_athlete: Number(r.is_special_athlete) === 1,
        college_team_id: r.college_team_id ? Number(r.college_team_id) : null,
        college_team_name: ct ? ct.name : '',
        college_team_logo: ct ? ct.logo_url || '' : '',
        hometown_team_id: firstHt ? firstHt.id : null,
        hometown_team_name: hometownTeams.map((t) => t.name).join('、'),
        hometown_team_ids: hometownTeams.map((t) => t.id),
        hometown_teams: hometownTeams,
        base_goals: Number(r.base_goals || 0),
        base_assists: Number(r.base_assists || 0),
        base_honors: Number(r.base_honors || 0),
        honors_list: st.manual_honors_list,
        auto_honors_list: st.auto_honors_list,
        bio: r.bio || '',
        stats: {
          goals: st.goals,
          match_goals: st.match_goals,
          assists: st.assists,
          match_assists: st.match_assists,
          penalty_goals: st.penalty_goals,
          penalty_misses: st.penalty_misses,
          yellow_cards: st.yellow_cards,
          red_cards: st.red_cards,
          appearances: st.appearances || 0,
          starts: st.starts || 0,
          honors_count: st.honors_count,
          tournaments_count: st.tournaments_count,
        },
        created_at: r.created_at,
        updated_at: r.updated_at,
      };
    }),
  });
});

// 下载球员批量导入原生 Excel (.xlsx) 模板（学号/号码强制文本格式、含照片列、生涯状态/特长生原生下拉、不含个人简介）
router.get('/players/import-template', (_req, res) => {
  const buf = buildPlayerImportTemplateXlsx();
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', 'attachment; filename="xjtufa-players-template.xlsx"');
  return res.send(buf);
});

// 解析上传的 Excel (.xlsx) 文件（自动提取表格内容及单元格内嵌照片）
router.post('/players/parse-xlsx', uploadSpreadsheet.single('file'), (req, res) => {
  if (!req.file || !req.file.buffer) {
    return res.status(400).json({ error: '请先选择要上传的 .xlsx 文件' });
  }
  try {
    const parsed = parsePlayerImportXlsx(req.file.buffer);
    return res.json({
      ok: true,
      rows: parsed.rows,
      extracted_photos_count: parsed.extractedPhotosCount,
    });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Excel 文件解析失败' });
  }
});

// 批量导入球员（自动匹配书院队与多支老乡杯球队，支持导入照片，按学号或姓名+书院队自动去重）
router.post('/players/batch-import', (req, res) => {
  const body = req.body || {};
  const rows = Array.isArray(body.rows) ? body.rows.slice(0, 800) : [];
  const duplicateMode = body.duplicate_mode === 'update' ? 'update' : 'skip';
  if (!rows.length) {
    return res.status(400).json({ error: '导入数据为空，请先上传 Excel/CSV 文件或粘贴表格内容' });
  }

  const allTeams = db.all('SELECT id, name, category FROM teams');
  const collegeTeamByName = new Map();
  const hometownTeamByName = new Map();
  for (const t of allTeams) {
    const clean = String(t.name || '').trim().toLowerCase();
    if (!clean) continue;
    if (t.category === '书院足球队') collegeTeamByName.set(clean, Number(t.id));
    else hometownTeamByName.set(clean, Number(t.id));
  }

  const findTeamId = (rawName, map) => {
    const q = String(rawName || '').trim().toLowerCase();
    if (!q) return null;
    if (map.has(q)) return map.get(q);
    for (const [k, id] of map.entries()) {
      if (k.includes(q) || q.includes(k)) return id;
    }
    return null;
  };

  const existingPlayers = db.all('SELECT id, name, student_id, college_team_id, photo_url FROM players');
  const byStudentId = new Map();
  const byNameTeam = new Map();
  const existingPhotoById = new Map();
  for (const p of existingPlayers) {
    const pid = Number(p.id);
    existingPhotoById.set(pid, p.photo_url || '');
    const sid = String(p.student_id || '').trim().toLowerCase();
    if (sid) byStudentId.set(sid, pid);
    const ntKey = `${String(p.name || '').trim().toLowerCase()}::${Number(p.college_team_id || 0)}`;
    byNameTeam.set(ntKey, pid);
  }

  let created = 0;
  let updated = 0;
  let skipped = 0;
  const errors = [];
  const now = db.nowIso();

  db.transaction(() => {
    rows.forEach((raw, idx) => {
      const lineNo = idx + 2;
      if (!raw || typeof raw !== 'object') return;
      const name = String(raw.name || '').trim().slice(0, 40);
      if (!name) {
        errors.push(`第 ${lineNo} 行：缺少姓名，已跳过`);
        return;
      }
      const jerseyNumber = String(raw.jersey_number || '').trim().slice(0, 12);
      const studentId = String(raw.student_id || '').trim().slice(0, 40);
      const className = String(raw.class_name || '').trim().slice(0, 60);
      const photoUrl = sanitizeUrl(raw.photo_url || '');
      const careerStatus = String(raw.career_status || '').trim() === '退役' ? '退役' : '现役';
      const specRaw = String(raw.is_special_athlete || '').trim().toLowerCase();
      const isSpecial = ['是', '1', 'true', 'yes', 'y', 't', '特长生'].includes(specRaw) ? 1 : 0;

      const collegeTeamId = findTeamId(raw.college_team, collegeTeamByName);
      const htParts = String(raw.hometown_teams || '')
        .split(/[、/;|，,]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const hometownIds = Array.from(
        new Set(htParts.map((hn) => findTeamId(hn, hometownTeamByName)).filter((id) => id !== null))
      );
      const firstHtId = hometownIds.length ? hometownIds[0] : null;
      const htJson = JSON.stringify(hometownIds);

      const sidKey = studentId.toLowerCase();
      const ntKey = `${name.toLowerCase()}::${Number(collegeTeamId || 0)}`;
      const dupId = (sidKey && byStudentId.get(sidKey)) || byNameTeam.get(ntKey) || null;

      if (dupId) {
        if (duplicateMode === 'update') {
          const nextPhoto = photoUrl || existingPhotoById.get(dupId) || '';
          db.run(
            `UPDATE players
             SET name = ?, student_id = ?, class_name = ?, photo_url = ?, jersey_number = ?, career_status = ?,
                 is_special_athlete = ?, college_team_id = ?, hometown_team_id = ?, hometown_team_ids_json = ?,
                 updated_at = ?
             WHERE id = ?`,
            [
              name,
              studentId,
              className,
              nextPhoto,
              jerseyNumber,
              careerStatus,
              isSpecial,
              collegeTeamId,
              firstHtId,
              htJson,
              now,
              dupId,
            ],
            { persist: false }
          );
          if (nextPhoto) existingPhotoById.set(dupId, nextPhoto);
          if (jerseyNumber) {
            db.run('UPDATE archive_rosters SET jersey_number = ? WHERE player_id = ?', [jerseyNumber, dupId], { persist: false });
          }
          updated += 1;
        } else {
          skipped += 1;
        }
        return;
      }

      const ins = db.run(
        `INSERT INTO players (
          name, student_id, class_name, photo_url, position, jersey_number,
          career_status, is_special_athlete, college_team_id, hometown_team_id, hometown_team_ids_json,
          base_goals, base_assists, base_honors, honors_json, bio, created_at, updated_at
        ) VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, 0, 0, 0, '[]', '', ?, ?)`,
        [
          name,
          studentId,
          className,
          photoUrl,
          jerseyNumber,
          careerStatus,
          isSpecial,
          collegeTeamId,
          firstHtId,
          htJson,
          now,
          now,
        ],
        { persist: false }
      );
      const newId = ins.lastInsertRowid;
      existingPhotoById.set(newId, photoUrl);
      if (sidKey) byStudentId.set(sidKey, newId);
      byNameTeam.set(ntKey, newId);
      created += 1;
    });
  });

  db.recordAudit(
    req.user,
    'BATCH_IMPORT_PLAYERS',
    `批量导入球员：新增 ${created} 人，更新 ${updated} 人，跳过 ${skipped} 人`
  );
  return res.json({
    ok: true,
    created,
    updated,
    skipped,
    errors: errors.slice(0, 30),
    message: `批量导入完成：新增 ${created} 人，更新 ${updated} 人，跳过 ${skipped} 人`,
  });
});

router.get('/players/:id', (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: '无效的球员 ID' });
  const detail = getPlayerDetail(id, { includePrivate: true });
  if (!detail) return res.status(404).json({ error: '球员不存在' });
  return res.json({ item: detail });
});

router.post('/players', (req, res) => {
  const body = req.body || {};
  const name = String(body.name || '').trim().slice(0, 50);
  const studentId = String(body.student_id || '').trim().slice(0, 40);
  const className = String(body.class_name || '').trim().slice(0, 60);
  const photoUrl = sanitizeUrl(body.photo_url || '');
  const jerseyNumber = String(body.jersey_number || '').trim().slice(0, 12);
  const careerStatus = VALID_CAREER_STATUS.has(body.career_status) ? body.career_status : '现役';
  const isSpecialAthlete = body.is_special_athlete ? 1 : 0;
  const collegeTeamId = parsePositiveId(body.college_team_id);
  const hometownTeamIds = sanitizeHometownTeamIds(body);
  const hometownTeamId = hometownTeamIds[0] || null;
  const bio = String(body.bio || '').trim().slice(0, 1000);
  const now = db.nowIso();

  if (!name) return res.status(400).json({ error: '球员姓名不能为空' });

  const force = Boolean(body.force);
  if (!force && careerStatus !== '退役') {
    const check = findDuplicateActivePlayers({
      name,
      jerseyNumber,
      careerStatus,
      isSpecialAthlete,
      studentId,
      className,
      photoUrl,
      collegeTeamId,
      hometownTeamIds,
    });
    if (check.duplicates.length > 0) {
      return res.status(409).json({
        error: '检测到重复的现役球员，请核对信息后确认是否继续添加',
        code: 'DUPLICATE_DETECTED',
        entity_type: 'player',
        candidate: check.candidate,
        duplicates: check.duplicates,
      });
    }
  }

  const result = db.run(
    `INSERT INTO players (
      name, student_id, class_name, photo_url, position, jersey_number, career_status, is_special_athlete,
      college_team_id, hometown_team_id, hometown_team_ids_json,
      base_goals, base_assists, base_honors, honors_json, bio,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, 0, 0, 0, '[]', ?, ?, ?)`,
    [
      name,
      studentId,
      className,
      photoUrl,
      jerseyNumber,
      careerStatus,
      isSpecialAthlete,
      collegeTeamId,
      hometownTeamId,
      JSON.stringify(hometownTeamIds),
      bio,
      now,
      now,
    ]
  );

  db.recordAudit(
    req.user,
    'CREATE_PLAYER',
    `新增球员「${name}」${studentId ? `（${studentId}）` : ''}${force ? '（人工确认重复添加）' : ''}`
  );
  return res.status(201).json({ id: result.lastInsertRowid, message: '球员添加成功' });
});

router.put('/players/:id', (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: '无效的球员 ID' });
  const existing = db.get('SELECT id, jersey_number FROM players WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: '球员不存在' });

  const body = req.body || {};
  const name = String(body.name || '').trim().slice(0, 50);
  const studentId = String(body.student_id || '').trim().slice(0, 40);
  const className = String(body.class_name || '').trim().slice(0, 60);
  const photoUrl = sanitizeUrl(body.photo_url || '');
  const jerseyNumber = String(body.jersey_number || '').trim().slice(0, 12);
  const careerStatus = VALID_CAREER_STATUS.has(body.career_status) ? body.career_status : '现役';
  const isSpecialAthlete = body.is_special_athlete ? 1 : 0;
  const collegeTeamId = parsePositiveId(body.college_team_id);
  const hometownTeamIds = sanitizeHometownTeamIds(body);
  const hometownTeamId = hometownTeamIds[0] || null;
  const bio = String(body.bio || '').trim().slice(0, 1000);
  const now = db.nowIso();

  if (!name) return res.status(400).json({ error: '球员姓名不能为空' });

  db.transaction(() => {
    db.run(
      `UPDATE players
       SET name = ?, student_id = ?, class_name = ?, photo_url = ?, position = '', jersey_number = ?, career_status = ?, is_special_athlete = ?,
           college_team_id = ?, hometown_team_id = ?, hometown_team_ids_json = ?,
           base_goals = 0, base_assists = 0, base_honors = 0, honors_json = '[]', bio = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        name,
        studentId,
        className,
        photoUrl,
        jerseyNumber,
        careerStatus,
        isSpecialAthlete,
        collegeTeamId,
        hometownTeamId,
        JSON.stringify(hometownTeamIds),
        bio,
        now,
        id,
      ],
      { persist: false }
    );
    // 同步更新该球员在历届参赛球员名单中的号码，确保注册资料更新后参赛名单立即联动
    db.run(
      `UPDATE archive_rosters SET jersey_number = ?, position = '' WHERE player_id = ?`,
      [jerseyNumber, id],
      { persist: false }
    );
  });

  db.recordAudit(req.user, 'UPDATE_PLAYER', `更新球员「${name}」（${careerStatus}）`);
  return res.json({ ok: true, message: '球员信息已更新，历届参赛名单已同步' });
});

router.delete('/players/:id', (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: '无效的球员 ID' });
  const existing = db.get('SELECT * FROM players WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: '球员不存在' });

  let trashId = 0;
  db.transaction(() => {
    const archiveRosters = db.all('SELECT * FROM archive_rosters WHERE player_id = ?', [id]);
    const matchLineups = db.all('SELECT * FROM match_lineups WHERE player_id = ?', [id]);
    const primaryEventIds = db.all('SELECT id FROM match_events WHERE player_id = ?', [id]).map((e) => Number(e.id));
    const relatedEventIds = db.all('SELECT id FROM match_events WHERE related_player_id = ?', [id]).map((e) => Number(e.id));
    const goldenBootArchiveIds = db.all('SELECT id FROM archives WHERE golden_boot_player_id = ?', [id]).map((a) => Number(a.id));
    const fmvpArchiveIds = db.all('SELECT id FROM archives WHERE fmvp_player_id = ?', [id]).map((a) => Number(a.id));

    const sumParts = [
      existing.jersey_number ? `${existing.jersey_number}号` : '',
      existing.career_status || '',
      archiveRosters.length ? `${archiveRosters.length} 条参赛名单` : '',
      primaryEventIds.length ? `${primaryEventIds.length} 条赛况记录` : '',
    ].filter(Boolean);

    trashId = pushTrashRecord({
      entityType: 'player',
      entityId: existing.id,
      title: existing.name,
      summary: sumParts.join(' · '),
      payload: {
        row: existing,
        archive_rosters: archiveRosters,
        match_lineups: matchLineups,
        primary_event_ids: primaryEventIds,
        related_event_ids: relatedEventIds,
        golden_boot_archive_ids: goldenBootArchiveIds,
        fmvp_archive_ids: fmvpArchiveIds,
      },
      user: req.user,
    });

    db.run('DELETE FROM archive_rosters WHERE player_id = ?', [id], { persist: false });
    db.run('DELETE FROM match_lineups WHERE player_id = ?', [id], { persist: false });
    db.run('UPDATE match_events SET player_id = NULL WHERE player_id = ?', [id], { persist: false });
    db.run('UPDATE match_events SET related_player_id = NULL WHERE related_player_id = ?', [id], { persist: false });
    db.run('UPDATE archives SET golden_boot_player_id = NULL WHERE golden_boot_player_id = ?', [id], { persist: false });
    db.run('UPDATE archives SET fmvp_player_id = NULL WHERE fmvp_player_id = ?', [id], { persist: false });
    db.run('DELETE FROM players WHERE id = ?', [id], { persist: false });
  });

  db.recordAudit(req.user, 'DELETE_PLAYER', `将球员「${existing.name}」移入回收站`);
  return res.json({ ok: true, trash_id: trashId, message: '球员已移入回收站（30天内可恢复）' });
});

/* ==================== 3.5 裁判员管理与执裁统计 ==================== */
const VALID_REFEREE_LEVELS = new Set(['国家级裁判', '国家一级裁判', '国家二级裁判', '国家三级裁判', '校级裁判', '实习裁判']);
const REFEREE_LEVEL_RANK = {
  国家级裁判: 1,
  国家一级裁判: 2,
  国家二级裁判: 3,
  国家三级裁判: 4,
  校级裁判: 5,
  实习裁判: 6,
};
const refereePinyinCollator = new Intl.Collator('zh-Hans-CN-u-co-pinyin', { sensitivity: 'base' });

function compareRefereesByLevelAndPinyin(a, b) {
  const ra = REFEREE_LEVEL_RANK[String((a && a.level) || '').trim()] || 9;
  const rb = REFEREE_LEVEL_RANK[String((b && b.level) || '').trim()] || 9;
  if (ra !== rb) return ra - rb;
  const cmp = refereePinyinCollator.compare(String((a && a.name) || ''), String((b && b.name) || ''));
  if (cmp !== 0) return cmp;
  return Number((a && a.id) || 0) - Number((b && b.id) || 0);
}

function computeRefereeAdminReport({ q = '', status = '', includeInactive = false, academicYear = '' } = {}) {
  const where = [];
  const params = [];
  if (status && status !== '全部') {
    where.push('status = ?');
    params.push(status);
  } else if (!includeInactive) {
    where.push("(status IS NULL OR status != '离任')");
  }
  if (q) {
    where.push('(name LIKE ? OR student_id LIKE ? OR level LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = db.all(`SELECT * FROM referees ${whereSql}`, params);
  rows.sort(compareRefereesByLevelAndPinyin);

  const yearClean = academicYear && academicYear !== '全部' ? academicYear : '';
  const mWhere = yearClean ? 'WHERE a.academic_year = ?' : '';
  const mParams = yearClean ? [yearClean] : [];
  const allMatches = db.all(
    `SELECT m.id, m.match_no, m.stage, m.round_name, m.match_time, m.venue, m.status,
            m.home_score, m.away_score,
            m.referee_id, m.assistant_referee_1_id, m.assistant_referee_2_id, m.fourth_official_id,
            a.title AS archive_title, a.academic_year,
            ht.name AS home_team_name, at.name AS away_team_name,
            r0.name AS referee_name, r1.name AS ar1_name, r2.name AS ar2_name, r4.name AS fourth_name
     FROM matches m
     LEFT JOIN archives a ON a.id = m.archive_id
     LEFT JOIN teams ht ON ht.id = m.home_team_id
     LEFT JOIN teams at ON at.id = m.away_team_id
     LEFT JOIN referees r0 ON r0.id = m.referee_id
     LEFT JOIN referees r1 ON r1.id = m.assistant_referee_1_id
     LEFT JOIN referees r2 ON r2.id = m.assistant_referee_2_id
     LEFT JOIN referees r4 ON r4.id = m.fourth_official_id
     ${mWhere}
     ORDER BY m.match_time DESC, m.id DESC`,
    mParams
  );

  // 统计每位主裁在对应比赛中的出牌数（按单场单人双黄变一红仅计 1 张红牌归一化）
  const mainCardsByMatch = new Map();
  const cardEvRows = db.all(
    `SELECT match_id, team_id, event_type, player_id, note
     FROM match_events
     WHERE event_type IN ('yellow_card', 'second_yellow_red', 'red_card')`
  );
  const perMatchActor = new Map();
  for (const ev of cardEvRows) {
    const mid = Number(ev.match_id);
    const actor = ev.player_id
      ? `p:${ev.player_id}`
      : `o:${ev.team_id}:${String(ev.note || '').replace(/\s+/g, ' ').trim()}`;
    const k = `${mid}|${actor}`;
    if (!perMatchActor.has(k)) perMatchActor.set(k, { mid, yellow: 0, syr: 0, red: 0 });
    const rec = perMatchActor.get(k);
    if (ev.event_type === 'yellow_card') rec.yellow += 1;
    else if (ev.event_type === 'second_yellow_red') rec.syr += 1;
    else if (ev.event_type === 'red_card') rec.red += 1;
  }
  for (const rec of perMatchActor.values()) {
    if (!mainCardsByMatch.has(rec.mid)) mainCardsByMatch.set(rec.mid, { yellow: 0, syr: 0, red: 0 });
    const mc = mainCardsByMatch.get(rec.mid);
    if (rec.syr > 0 || rec.yellow >= 2) {
      mc.syr += 1;
    } else if (rec.yellow === 1) {
      mc.yellow += 1;
    }
    mc.red += rec.red;
  }

  const statsMap = new Map();
  const ensureStat = (rid) => {
    const id = Number(rid);
    if (!id) return null;
    if (!statsMap.has(id)) {
      statsMap.set(id, {
        main_count: 0,
        ar1_count: 0,
        ar2_count: 0,
        assistant_count: 0,
        fourth_count: 0,
        total_count: 0,
        yellow_issued: 0,
        syr_issued: 0,
        red_issued: 0,
      });
    }
    return statsMap.get(id);
  };
  for (const m of allMatches) {
    const sMain = ensureStat(m.referee_id);
    if (sMain) {
      sMain.main_count += 1;
      sMain.total_count += 1;
      const mc = mainCardsByMatch.get(Number(m.id));
      if (mc) {
        sMain.yellow_issued += mc.yellow;
        sMain.syr_issued += mc.syr;
        sMain.red_issued += mc.red;
      }
    }
    const sAr1 = ensureStat(m.assistant_referee_1_id);
    if (sAr1) {
      sAr1.ar1_count += 1;
      sAr1.assistant_count += 1;
      sAr1.total_count += 1;
    }
    const sAr2 = ensureStat(m.assistant_referee_2_id);
    if (sAr2) {
      sAr2.ar2_count += 1;
      sAr2.assistant_count += 1;
      sAr2.total_count += 1;
    }
    const sFourth = ensureStat(m.fourth_official_id);
    if (sFourth) {
      sFourth.fourth_count += 1;
      sFourth.total_count += 1;
    }
  }

  const academicYears = db
    .all("SELECT DISTINCT academic_year FROM archives WHERE academic_year != '' ORDER BY academic_year DESC")
    .map((x) => x.academic_year);

  const items = rows.map((r) => {
    const id = Number(r.id);
    const st = statsMap.get(id) || {
      main_count: 0,
      ar1_count: 0,
      ar2_count: 0,
      assistant_count: 0,
      fourth_count: 0,
      total_count: 0,
      yellow_issued: 0,
      syr_issued: 0,
      red_issued: 0,
    };
    return { ...r, id, ...st };
  });

  const officiatedMatches = allMatches.filter(
    (m) => m.referee_id || m.assistant_referee_1_id || m.assistant_referee_2_id || m.fourth_official_id
  );
  return { items, academic_years: academicYears, matches: officiatedMatches };
}

router.get('/referees', (req, res) => {
  const q = String(req.query.q || '').trim();
  const status = String(req.query.status || '').trim();
  const academicYear = String(req.query.academic_year || '').trim();
  const includeInactiveParam = req.query.include_inactive;
  const includeInactive = includeInactiveParam !== '0' && includeInactiveParam !== 'false';
  const report = computeRefereeAdminReport({ q, status, includeInactive, academicYear });
  return res.json({ items: report.items, academic_years: report.academic_years });
});

router.get('/referees/export-xlsx', (req, res) => {
  try {
    const academicYear = String(req.query.academic_year || '全部').trim() || '全部';
    const includeInactive = req.query.include_inactive === '1' || req.query.include_inactive === 'true';
    const report = computeRefereeAdminReport({ includeInactive, academicYear });
    const buffer = buildRefereesReportXlsxBuffer({
      academicYear,
      referees: report.items,
      matches: report.matches,
    });
    const safeYear = (academicYear !== '全部' ? academicYear : '全部学年').replace(/[\\/?*:"<>|\s]+/g, '_');
    const filename = `交大足协裁判员执裁统计_${safeYear}.xlsx`;
    db.recordAudit(req.user, 'EXPORT_REFEREES_XLSX', `导出裁判员执裁统计 Excel（${academicYear}，共 ${report.items.length} 人）`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="xjtufa-referees.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.setHeader('Content-Length', buffer.length);
    return res.send(buffer);
  } catch (err) {
    console.error('[Export Referees XLSX Error]', err);
    return res.status(500).json({ error: `导出裁判员统计失败：${err.message}` });
  }
});

router.post('/referees', (req, res) => {
  const body = req.body || {};
  const name = String(body.name || '').trim().slice(0, 40);
  if (!name) return res.status(400).json({ error: '请填写裁判员姓名' });
  const levelRaw = String(body.level || '校级裁判').trim();
  const level = VALID_REFEREE_LEVELS.has(levelRaw) ? levelRaw : levelRaw.slice(0, 30) || '校级裁判';
  const studentId = String(body.student_id || '').trim().slice(0, 40);
  const contact = String(body.contact || '').trim().slice(0, 60);
  const photoUrl = sanitizeUrl(body.photo_url || '');
  const status = String(body.status || '').trim() === '离任' ? '离任' : '在任';
  const notes = String(body.notes || '').trim().slice(0, 300);
  const now = db.nowIso();

  const force = Boolean(body.force);
  if (!force) {
    const duplicates = findDuplicateReferees(name);
    if (duplicates.length > 0) {
      return res.status(409).json({
        error: '检测到同名裁判员，请核对信息后确认是否继续添加',
        code: 'DUPLICATE_DETECTED',
        entity_type: 'referee',
        candidate: {
          name,
          level,
          status,
          student_id: studentId,
          contact,
          photo_url: photoUrl,
        },
        duplicates,
      });
    }
  }

  const ins = db.run(
    `INSERT INTO referees (name, level, student_id, contact, photo_url, status, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [name, level, studentId, contact, photoUrl, status, notes, now, now]
  );

  db.recordAudit(req.user, 'CREATE_REFEREE', `新增裁判员「${name}」（${level}）${force ? '（人工确认重复添加）' : ''}`);
  return res.status(201).json({ id: ins.lastInsertRowid, message: '裁判员添加成功' });
});

router.put('/referees/:id', (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: '无效的裁判员 ID' });
  const existing = db.get('SELECT * FROM referees WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: '裁判员不存在' });

  const body = req.body || {};
  const name = String(body.name !== undefined ? body.name : existing.name).trim().slice(0, 40);
  if (!name) return res.status(400).json({ error: '裁判员姓名不能为空' });
  const level = String(body.level !== undefined ? body.level : existing.level).trim().slice(0, 30) || '校级裁判';
  const studentId = String(body.student_id !== undefined ? body.student_id : existing.student_id).trim().slice(0, 40);
  const contact = String(body.contact !== undefined ? body.contact : existing.contact).trim().slice(0, 60);
  const photoUrl = body.photo_url !== undefined ? sanitizeUrl(body.photo_url || '') : existing.photo_url;
  const status = String(body.status !== undefined ? body.status : existing.status).trim() === '离任' ? '离任' : '在任';
  const notes = String(body.notes !== undefined ? body.notes : existing.notes).trim().slice(0, 300);
  const now = db.nowIso();

  db.run(
    `UPDATE referees
     SET name = ?, level = ?, student_id = ?, contact = ?, photo_url = ?, status = ?, notes = ?, updated_at = ?
     WHERE id = ?`,
    [name, level, studentId, contact, photoUrl, status, notes, now, id]
  );

  db.recordAudit(req.user, 'UPDATE_REFEREE', `更新裁判员「${name}」（${level} · ${status}）`);
  return res.json({ ok: true, message: '裁判员资料已更新' });
});

router.delete('/referees/:id', (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: '无效的裁判员 ID' });
  const existing = db.get('SELECT * FROM referees WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: '裁判员不存在' });

  let trashId = 0;
  db.transaction(() => {
    const mainMatchIds = db.all('SELECT id FROM matches WHERE referee_id = ?', [id]).map((m) => Number(m.id));
    const ar1MatchIds = db.all('SELECT id FROM matches WHERE assistant_referee_1_id = ?', [id]).map((m) => Number(m.id));
    const ar2MatchIds = db.all('SELECT id FROM matches WHERE assistant_referee_2_id = ?', [id]).map((m) => Number(m.id));
    const fourthMatchIds = db.all('SELECT id FROM matches WHERE fourth_official_id = ?', [id]).map((m) => Number(m.id));
    const totalOff = mainMatchIds.length + ar1MatchIds.length + ar2MatchIds.length + fourthMatchIds.length;

    trashId = pushTrashRecord({
      entityType: 'referee',
      entityId: existing.id,
      title: existing.name,
      summary: [existing.level, existing.status, totalOff ? `${totalOff} 场执裁记录` : ''].filter(Boolean).join(' · '),
      payload: {
        row: existing,
        main_match_ids: mainMatchIds,
        ar1_match_ids: ar1MatchIds,
        ar2_match_ids: ar2MatchIds,
        fourth_match_ids: fourthMatchIds,
      },
      user: req.user,
    });

    db.run('UPDATE matches SET referee_id = NULL WHERE referee_id = ?', [id], { persist: false });
    db.run('UPDATE matches SET assistant_referee_1_id = NULL WHERE assistant_referee_1_id = ?', [id], { persist: false });
    db.run('UPDATE matches SET assistant_referee_2_id = NULL WHERE assistant_referee_2_id = ?', [id], { persist: false });
    db.run('UPDATE matches SET fourth_official_id = NULL WHERE fourth_official_id = ?', [id], { persist: false });
    db.run('DELETE FROM referees WHERE id = ?', [id], { persist: false });
  });

  db.recordAudit(req.user, 'DELETE_REFEREE', `将裁判员「${existing.name}」移入回收站`);
  return res.json({ ok: true, trash_id: trashId, message: '裁判员已移入回收站（30天内可恢复）' });
});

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
function normalizeOfficialRoleName(rawRole) {
  const r = String(rawRole || '领队').trim().slice(0, 30) || '领队';
  return r === '教练' ? '主教练' : r;
}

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

function sanitizeLineupIds(raw) {
  if (!Array.isArray(raw)) return null;
  return Array.from(new Set(raw.map(parsePositiveId).filter(Boolean)));
}

function writeMatchLineupsInTx(matchId, homeTeamId, awayTeamId, homeIds, awayIds, now) {
  db.run('DELETE FROM match_lineups WHERE match_id = ?', [matchId], { persist: false });
  (homeIds || []).forEach((pid, idx) => {
    db.run(
      `INSERT OR IGNORE INTO match_lineups (match_id, team_id, player_id, sort_order, created_at) VALUES (?, ?, ?, ?, ?)`,
      [matchId, homeTeamId, pid, idx, now],
      { persist: false }
    );
  });
  (awayIds || []).forEach((pid, idx) => {
    db.run(
      `INSERT OR IGNORE INTO match_lineups (match_id, team_id, player_id, sort_order, created_at) VALUES (?, ?, ?, ?, ?)`,
      [matchId, awayTeamId, pid, idx, now],
      { persist: false }
    );
  });
}

// 新增比赛赛程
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

/* ==================== 6. 赛事 Excel 数据报表导出 & 排班冲突检测 & 小组赛自动编排 ==================== */
router.get('/archives/:id/export-xlsx', (req, res) => {
  const archiveId = parsePositiveId(req.params.id);
  if (!archiveId) return res.status(400).json({ error: '无效的赛事 ID' });
  const arch = db.get('SELECT * FROM archives WHERE id = ?', [archiveId]);
  if (!arch) return res.status(404).json({ error: '赛事不存在' });

  try {
    const compData = getArchiveCompetitionData(archiveId, { includePrivateContact: false });
    const buffer = buildArchiveReportXlsxBuffer(arch, compData);
    const safeTitle = String(arch.title || `archive-${archiveId}`).replace(/[\\/?*:"<>|\s]+/g, '_');
    const filename = `${safeTitle}_数据汇总报表.xlsx`;
    db.recordAudit(req.user, 'EXPORT_ARCHIVE_XLSX', `导出赛事《${arch.title}》Excel 数据汇总报表`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="xjtufa-archive-${archiveId}.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.setHeader('Content-Length', buffer.length);
    return res.send(buffer);
  } catch (err) {
    console.error('[Export Archive XLSX Error]', err);
    return res.status(500).json({ error: `导出赛事报表失败：${err.message}` });
  }
});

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
