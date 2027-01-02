const db = require('../../db/database');
const { parseHometownTeamIds } = require('../../utils/football-stats');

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

function normalizeOfficialRoleName(rawRole) {
  const r = String(rawRole || '领队').trim().slice(0, 30) || '领队';
  return r === '教练' ? '主教练' : r;
}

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

module.exports = {
  VALID_TEAM_CATEGORIES,
  VALID_CAREER_STATUS,
  VALID_EVENT_TYPES,
  VALID_REFEREE_LEVELS,
  sanitizeHometownTeamIds,
  sanitizeHonorsList,
  parseNullableInt,
  parsePositiveId,
  findDuplicateTeams,
  findDuplicateActivePlayers,
  findDuplicateReferees,
  compareRefereesByLevelAndPinyin,
  normalizeOfficialRoleName,
  sanitizeLineupIds,
  writeMatchLineupsInTx,
};
