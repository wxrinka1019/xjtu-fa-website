const express = require('express');
const db = require('../../db/database');
const { requireRoles } = require('../../middleware/auth');
const { sanitizeUrl } = require('../../utils/sanitize');
const {
  parseHometownTeamIds,
  getAllTeamStatsMap,
  getTeamDetail,
} = require('../../utils/football-stats');
const { pushTrashRecord } = require('../../utils/trash-bin');
const {
  VALID_TEAM_CATEGORIES,
  sanitizeHonorsList,
  parsePositiveId,
  findDuplicateTeams,
} = require('./helpers');

const router = express.Router();
const requireGeneralContent = requireRoles('superadmin', 'admin');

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


module.exports = router;
