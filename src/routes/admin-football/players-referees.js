const express = require('express');
const db = require('../../db/database');
const { uploadSpreadsheet } = require('../../middleware/upload');
const { sanitizeUrl } = require('../../utils/sanitize');
const {
  parseHometownTeamIds,
  getAllPlayerStatsMap,
  getPlayerDetail,
} = require('../../utils/football-stats');
const { buildPlayerImportTemplateXlsx, parsePlayerImportXlsx } = require('../../utils/player-import-xlsx');
const { pushTrashRecord } = require('../../utils/trash-bin');
const {
  VALID_CAREER_STATUS,
  VALID_REFEREE_LEVELS,
  sanitizeHometownTeamIds,
  parsePositiveId,
  findDuplicateActivePlayers,
  findDuplicateReferees,
  compareRefereesByLevelAndPinyin,
} = require('./helpers');

const router = express.Router();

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


router.get('/referees', (req, res) => {
  const q = String(req.query.q || '').trim();
  const status = String(req.query.status || '').trim();
  const includeInactiveParam = req.query.include_inactive;
  const where = [];
  const params = [];
  if (status && status !== '全部') {
    where.push('status = ?');
    params.push(status);
  } else if (includeInactiveParam === '0' || includeInactiveParam === 'false') {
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

  // 自动统计每位裁判的主裁、边裁与第四官员执裁场次
  const allMatches = db.all(
    'SELECT referee_id, assistant_referee_1_id, assistant_referee_2_id, fourth_official_id FROM matches'
  );
  const statsMap = new Map();
  const ensureStat = (rid) => {
    const id = Number(rid);
    if (!id) return null;
    if (!statsMap.has(id)) {
      statsMap.set(id, { main_count: 0, assistant_count: 0, fourth_count: 0, total_count: 0 });
    }
    return statsMap.get(id);
  };
  for (const m of allMatches) {
    const sMain = ensureStat(m.referee_id);
    if (sMain) { sMain.main_count += 1; sMain.total_count += 1; }
    const sAr1 = ensureStat(m.assistant_referee_1_id);
    if (sAr1) { sAr1.assistant_count += 1; sAr1.total_count += 1; }
    const sAr2 = ensureStat(m.assistant_referee_2_id);
    if (sAr2) { sAr2.assistant_count += 1; sAr2.total_count += 1; }
    const sFourth = ensureStat(m.fourth_official_id);
    if (sFourth) { sFourth.fourth_count += 1; sFourth.total_count += 1; }
  }

  return res.json({
    items: rows.map((r) => {
      const id = Number(r.id);
      const st = statsMap.get(id) || { main_count: 0, assistant_count: 0, fourth_count: 0, total_count: 0 };
      return {
        ...r,
        id,
        ...st,
      };
    }),
  });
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


module.exports = router;
