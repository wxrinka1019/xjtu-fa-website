const db = require('../../db/database');

function safeJsonParse(raw, fallback) {
  try {
    const parsed = JSON.parse(raw);
    return parsed !== null && parsed !== undefined ? parsed : fallback;
  } catch (_) {
    return fallback;
  }
}

const EVENT_TYPE_LABELS = {
  goal: '进球',
  penalty_goal: '打进点球',
  own_goal: '乌龙',
  penalty_miss: '失点',
  assist: '助攻',
  yellow_card: '黄牌',
  second_yellow_red: '双黄变一红',
  red_card: '红牌',
  substitution: '换人',
};

function parseHometownTeamIds(row) {
  if (!row) return [];
  const set = new Set();
  const raw = safeJsonParse(row.hometown_team_ids_json || '[]', []);
  if (Array.isArray(raw)) {
    for (const v of raw) {
      const n = parseInt(v, 10);
      if (Number.isInteger(n) && n > 0) set.add(n);
    }
  }
  const legacy = parseInt(row.hometown_team_id, 10);
  if (Number.isInteger(legacy) && legacy > 0) set.add(legacy);
  return Array.from(set);
}

// 单场单人红黄牌归一化统计：
// 若某球员在单场比赛中出现「双黄变一红」(second_yellow_red)，该场该球员的黄牌（无论录入 1 张还是 2 张）
// 均已合并转化为红牌，在红黄牌榜及统计中仅计为 1 张红牌、0 张黄牌。
function aggregateNormalizedCards(events) {
  if (!Array.isArray(events) || !events.length) return [];
  const byMatchPlayer = new Map();
  let seq = 0;
  for (const ev of events) {
    if (ev.event_type !== 'yellow_card' && ev.event_type !== 'second_yellow_red' && ev.event_type !== 'red_card') {
      continue;
    }
    seq += 1;
    const mid = Number(ev.match_id || 0);
    const pid = ev.player_id ? Number(ev.player_id) : 0;
    const tid = ev.team_id ? Number(ev.team_id) : 0;
    const rawNote = String(ev.note || '');
    const officialKey = !pid && /^官员[:：]/.test(rawNote)
      ? rawNote.replace(/^官员[:：]\s*/, '').trim().toLowerCase()
      : !pid && ev.is_official_event && ev.player_name
      ? String(ev.player_name).trim().toLowerCase()
      : '';
    const key = pid ? `${mid}:p:${pid}` : officialKey ? `${mid}:o:${tid}:${officialKey}` : `${mid}:e:${ev.id || seq}`;
    const cur = byMatchPlayer.get(key) || {
      match_id: mid,
      player_id: pid,
      team_id: tid,
      y: 0,
      syr: 0,
      dr: 0,
      sample: ev,
    };
    if (ev.event_type === 'yellow_card') cur.y += 1;
    else if (ev.event_type === 'second_yellow_red') cur.syr += 1;
    else if (ev.event_type === 'red_card') cur.dr += 1;
    if (!cur.team_id && tid) cur.team_id = tid;
    // 优先保留携带红牌或完整球员信息的事件样本
    if (ev.event_type !== 'yellow_card' && cur.sample && cur.sample.event_type === 'yellow_card') {
      cur.sample = ev;
    }
    byMatchPlayer.set(key, cur);
  }
  const list = [];
  for (const c of byMatchPlayer.values()) {
    const effectiveYellow = c.syr > 0 ? Math.max(0, c.y - c.syr * 2) : c.y;
    const effectiveRed = c.syr + c.dr;
    list.push({
      match_id: c.match_id,
      player_id: c.player_id,
      team_id: c.team_id,
      yellow: effectiveYellow,
      red: effectiveRed,
      second_yellow_red: c.syr,
      direct_red: c.dr,
      sample: c.sample,
    });
  }
  return list;
}

// 公平竞赛积分：黄牌 -1 分，双黄变一红 -3 分，直接红牌 -4 分（分值越高越靠前）
function computeFairPlayPoints(events) {
  let score = 0;
  for (const c of aggregateNormalizedCards(events)) {
    score -= c.yellow * 1 + c.second_yellow_red * 3 + c.direct_red * 4;
  }
  return score;
}

function formatChineseRankLabel(rank) {
  const n = Number(rank || 0);
  if (n === 1) return '冠军';
  if (n === 2) return '亚军';
  if (n === 3) return '季军';
  const cn = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
  if (n >= 4 && n <= 10) return `第${cn[n]}名`;
  return `第${n}名`;
}

// 小组赛同分细化排序（6级规则）：
// 1. 相互间比赛积分 -> 2. 相互间净胜球 -> 3. 相互间进球数 -> 4. 组内净胜球 -> 5. 组内进球数 -> 6. 组内公平竞赛积分

function formatMinuteLabel(minute, extraMinute, isHalftime = false, isPostmatch = false) {
  if (isPostmatch) return '赛后';
  if (isHalftime) return '半场';
  const m = Number(minute || 0);
  const ex = Number(extraMinute || 0);
  if (ex > 0) return `${m}+${ex}'`;
  return `${m}'`;
}

function getTeamOutcome(goalsFor, goalsAgainst, penFor, penAgainst) {
  if (goalsFor > goalsAgainst) return 'win';
  if (goalsFor < goalsAgainst) return 'loss';
  if (penFor !== null && penFor !== undefined && penAgainst !== null && penAgainst !== undefined) {
    const pf = Number(penFor);
    const pa = Number(penAgainst);
    if (!Number.isNaN(pf) && !Number.isNaN(pa) && pf !== pa) {
      return pf > pa ? 'win' : 'loss';
    }
  }
  return 'draw';
}

function isKnockoutMatch(m) {
  const stage = String(m.stage || '').trim();
  if (stage === '淘汰赛') return true;
  if (stage === '小组赛' || stage === '联赛') return false;
  const rn = String(m.round_name || '');
  return /(淘汰|决赛|半决|1\/[248]|季军|三四名|附加赛|排位)/.test(rn);
}

function normalizeMatchTimeSortKey(raw) {
  const str = String(raw || '').trim();
  if (!str) return '';
  const dMatch = str.match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (!dMatch) return str;
  const datePart = `${dMatch[1]}-${dMatch[2].padStart(2, '0')}-${dMatch[3].padStart(2, '0')}`;
  const tMatch = str.match(/(\d{1,2}):(\d{2})/);
  const timePart = tMatch ? `${tMatch[1].padStart(2, '0')}:${tMatch[2]}` : '00:00';
  return `${datePart} ${timePart}`;
}

// 首页赛程滚动栏：默认定位于最近一场已完赛，可向前看 4 场已完赛、向后看 4 场未开始

function parseGroupOrderKey(raw) {
  const s = String(raw || '').trim();
  if (!s || s === '未分组') return { empty: true, kind: 9, num: 0, text: '' };
  const letterM = s.match(/^(?:第\s*)?([A-Za-z])\s*组?$|^group\s*([A-Za-z])$/i);
  if (letterM) {
    const ch = (letterM[1] || letterM[2] || '').toUpperCase();
    return { empty: false, kind: 0, num: ch.charCodeAt(0), text: s };
  }
  const numM = s.match(/^(?:第\s*)?(\d+)\s*组?$|^group\s*(\d+)$/i);
  if (numM) {
    return { empty: false, kind: 1, num: parseInt(numM[1] || numM[2], 10), text: s };
  }
  return { empty: false, kind: 2, num: 0, text: s };
}

function compareGroupNames(a, b) {
  const ka = parseGroupOrderKey(a);
  const kb = parseGroupOrderKey(b);
  if (ka.empty && kb.empty) return 0;
  if (ka.empty) return 1;
  if (kb.empty) return -1;
  if (ka.kind !== kb.kind) return ka.kind - kb.kind;
  if (ka.num !== kb.num) return ka.num - kb.num;
  return ka.text.localeCompare(kb.text, 'zh-CN', { numeric: true });
}

function extractGroupFromMatchRow(m, archiveTeamGroupMap = null) {
  if (!m) return '';
  if (m.group_name) return String(m.group_name).trim();
  const rn = String(m.round_name || '').trim();
  const gm = rn.match(/(?:^|\s|·)([A-Za-z0-9\u4e00-\u9fa5]{1,4}组)/);
  if (gm) return gm[1];
  if (archiveTeamGroupMap && m.archive_id) {
    const hg = archiveTeamGroupMap.get(`${m.archive_id}:${m.home_team_id}`) || '';
    const ag = archiveTeamGroupMap.get(`${m.archive_id}:${m.away_team_id}`) || '';
    if (hg && ag && hg === ag) return hg;
    return hg || ag || '';
  }
  return '';
}


function enrichMatchEvents(matchIds) {
  const map = new Map();
  if (!Array.isArray(matchIds) || !matchIds.length) return map;

  const placeholders = matchIds.map(() => '?').join(',');
  const rows = db.all(
    `SELECT e.*,
            a.half_time_minutes,
            p.name AS player_name,
            p.is_special_athlete AS player_is_special,
            COALESCE(NULLIF(ar1.jersey_number, ''), p.jersey_number, '') AS player_jersey,
            rp.name AS related_player_name,
            rp.is_special_athlete AS related_player_is_special,
            COALESCE(NULLIF(ar2.jersey_number, ''), rp.jersey_number, '') AS related_player_jersey,
            t.name AS team_name
     FROM match_events e
     INNER JOIN matches m ON m.id = e.match_id
     LEFT JOIN archives a ON a.id = m.archive_id
     LEFT JOIN players p ON p.id = e.player_id
     LEFT JOIN players rp ON rp.id = e.related_player_id
     LEFT JOIN archive_rosters ar1 ON ar1.archive_id = m.archive_id AND ar1.team_id = e.team_id AND ar1.player_id = e.player_id
     LEFT JOIN archive_rosters ar2 ON ar2.archive_id = m.archive_id AND ar2.team_id = e.team_id AND ar2.player_id = e.related_player_id
     LEFT JOIN teams t ON t.id = e.team_id
     WHERE e.match_id IN (${placeholders})`,
    matchIds
  );

  for (const r of rows) {
    const mid = Number(r.match_id);
    if (!map.has(mid)) map.set(mid, []);
    const isPost = Number(r.is_postmatch || 0) === 1;
    const isHalf = !isPost && Number(r.is_halftime || 0) === 1;
    const halfMin = Math.min(90, Math.max(5, Number(r.half_time_minutes || 45)));
    const minute = Number(r.minute || 0);
    const extraMinute = Number(r.extra_minute || 0);
    const period = isPost ? 4 : isHalf ? 2 : minute <= halfMin ? 1 : 3;
    const rawNote = String(r.note || '');
    const isOfficialEv = !r.player_id && /^官员[:：]/.test(rawNote);
    const officialName = isOfficialEv ? rawNote.replace(/^官员[:：]\s*/, '').trim() : '';
    map.get(mid).push({
      id: Number(r.id),
      match_id: mid,
      team_id: Number(r.team_id),
      team_name: r.team_name || '',
      minute,
      extra_minute: extraMinute,
      is_halftime: isHalf,
      is_postmatch: isPost,
      period,
      minute_label: formatMinuteLabel(minute, extraMinute, isHalf, isPost),
      event_type: r.event_type,
      event_label: EVENT_TYPE_LABELS[r.event_type] || r.event_type,
      player_id: r.player_id ? Number(r.player_id) : null,
      player_name: r.player_name || officialName || '',
      player_jersey: r.player_jersey || '',
      player_is_special: Number(r.player_is_special || 0) === 1,
      is_official_event: isOfficialEv,
      related_player_id: r.related_player_id ? Number(r.related_player_id) : null,
      related_player_name: r.related_player_name || '',
      related_player_jersey: r.related_player_jersey || '',
      related_player_is_special: Number(r.related_player_is_special || 0) === 1,
      note: isOfficialEv ? '' : rawNote,
    });
  }

  // 上半场 (<= half_time_minutes，含补时) -> 半场 (is_halftime) -> 下半场 (> half_time_minutes) -> 赛后 (is_postmatch)
  for (const list of map.values()) {
    list.sort((a, b) => a.period - b.period || a.minute - b.minute || a.extra_minute - b.extra_minute || a.id - b.id);
  }
  return map;
}

function enrichMatchLineups(matchIds) {
  const map = new Map();
  if (!Array.isArray(matchIds) || !matchIds.length) return map;

  const placeholders = matchIds.map(() => '?').join(',');
  const rows = db.all(
    `SELECT ml.id, ml.match_id, ml.team_id, ml.player_id, ml.sort_order,
            m.home_team_id, m.away_team_id,
            p.name AS player_name, p.photo_url, p.is_special_athlete,
            COALESCE(NULLIF(ar.jersey_number, ''), p.jersey_number, '') AS jersey_number,
            COALESCE(ar.is_captain, 0) AS is_captain,
            COALESCE(ar.is_goalkeeper, 0) AS is_goalkeeper
     FROM match_lineups ml
     INNER JOIN matches m ON m.id = ml.match_id
     INNER JOIN players p ON p.id = ml.player_id
     LEFT JOIN archive_rosters ar ON ar.archive_id = m.archive_id AND ar.team_id = ml.team_id AND ar.player_id = ml.player_id
     WHERE ml.match_id IN (${placeholders})`,
    matchIds
  );

  for (const r of rows) {
    const mid = Number(r.match_id);
    if (!map.has(mid)) map.set(mid, { home: [], away: [] });
    const entry = {
      player_id: Number(r.player_id),
      team_id: Number(r.team_id),
      player_name: r.player_name || '',
      photo_url: r.photo_url || '',
      jersey_number: r.jersey_number || '',
      is_special_athlete: Number(r.is_special_athlete || 0) === 1,
      is_captain: Number(r.is_captain || 0) === 1,
      is_goalkeeper: Number(r.is_goalkeeper || 0) === 1,
      sort_order: Number(r.sort_order || 0),
    };
    const bucket = map.get(mid);
    if (Number(r.team_id) === Number(r.home_team_id)) bucket.home.push(entry);
    else if (Number(r.team_id) === Number(r.away_team_id)) bucket.away.push(entry);
  }

  const sortStarters = (arr) =>
    arr.sort((a, b) => {
      if (a.is_goalkeeper !== b.is_goalkeeper) return a.is_goalkeeper ? -1 : 1;
      const ja = parseInt(a.jersey_number, 10);
      const jb = parseInt(b.jersey_number, 10);
      if (!Number.isNaN(ja) && !Number.isNaN(jb) && ja !== jb) return ja - jb;
      if (!Number.isNaN(ja) && Number.isNaN(jb)) return -1;
      if (Number.isNaN(ja) && !Number.isNaN(jb)) return 1;
      return a.sort_order - b.sort_order || String(a.player_name).localeCompare(String(b.player_name), 'zh-CN');
    });

  for (const b of map.values()) {
    sortStarters(b.home);
    sortStarters(b.away);
  }
  return map;
}

function enrichMatchesList(rows) {
  if (!Array.isArray(rows) || !rows.length) return [];
  const teamRows = db.all('SELECT id, name, logo_url, category FROM teams');
  const teamMap = new Map(teamRows.map((t) => [Number(t.id), t]));
  const archRows = db.all('SELECT id, title, academic_year, half_time_minutes FROM archives');
  const archMap = new Map(archRows.map((a) => [Number(a.id), a]));
  const refRows = db.all('SELECT id, name, level, photo_url FROM referees');
  const refMap = new Map(refRows.map((r) => [Number(r.id), r]));

  const matchIds = rows.map((r) => Number(r.id));
  const eventsByMatch = enrichMatchEvents(matchIds);
  const lineupsByMatch = enrichMatchLineups(matchIds);

  return rows.map((m) => {
    const mid = Number(m.id);
    const home = teamMap.get(Number(m.home_team_id)) || null;
    const away = teamMap.get(Number(m.away_team_id)) || null;
    const arch = archMap.get(Number(m.archive_id)) || null;
    const refMain = m.referee_id ? refMap.get(Number(m.referee_id)) : null;
    const refAr1 = m.assistant_referee_1_id ? refMap.get(Number(m.assistant_referee_1_id)) : null;
    const refAr2 = m.assistant_referee_2_id ? refMap.get(Number(m.assistant_referee_2_id)) : null;
    const refFourth = m.fourth_official_id ? refMap.get(Number(m.fourth_official_id)) : null;
    const makeRefObj = (r, roleLabel, shortRoleLabel) =>
      r
        ? {
            id: Number(r.id),
            role: roleLabel,
            short_role: shortRoleLabel || roleLabel,
            name: r.name || '',
            level: r.level || '校级裁判',
            photo_url: r.photo_url || '',
          }
        : null;
    const refereeCrew = [
      makeRefObj(refMain, '主裁判', '主裁'),
      makeRefObj(refAr1, '第一助理裁判', '一助'),
      makeRefObj(refAr2, '第二助理裁判', '二助'),
      makeRefObj(refFourth, '第四官员', '四官'),
    ].filter(Boolean);
    const lu = lineupsByMatch.get(mid) || { home: [], away: [] };
    return {
      id: mid,
      archive_id: Number(m.archive_id),
      archive_title: arch ? arch.title : '',
      academic_year: arch ? arch.academic_year : '',
      half_time_minutes: arch && arch.half_time_minutes ? Number(arch.half_time_minutes) : 45,
      match_no: m.match_no || '',
      stage: m.stage || '',
      round_name: m.round_name || '',
      match_time: m.match_time || '',
      venue: m.venue || '',
      home_team_id: Number(m.home_team_id),
      home_team_name: home ? home.name : '待定球队',
      home_team_logo: home ? home.logo_url : '',
      home_team_category: home ? home.category || '' : '',
      away_team_id: Number(m.away_team_id),
      away_team_name: away ? away.name : '待定球队',
      away_team_logo: away ? away.logo_url : '',
      away_team_category: away ? away.category || '' : '',
      home_score: m.home_score !== null && m.home_score !== undefined ? Number(m.home_score) : null,
      away_score: m.away_score !== null && m.away_score !== undefined ? Number(m.away_score) : null,
      home_penalty_score:
        m.home_penalty_score !== null && m.home_penalty_score !== undefined ? Number(m.home_penalty_score) : null,
      away_penalty_score:
        m.away_penalty_score !== null && m.away_penalty_score !== undefined ? Number(m.away_penalty_score) : null,
      referee_id: m.referee_id ? Number(m.referee_id) : null,
      referee_name: refMain ? refMain.name : '',
      assistant_referee_1_id: m.assistant_referee_1_id ? Number(m.assistant_referee_1_id) : null,
      assistant_referee_1_name: refAr1 ? refAr1.name : '',
      assistant_referee_2_id: m.assistant_referee_2_id ? Number(m.assistant_referee_2_id) : null,
      assistant_referee_2_name: refAr2 ? refAr2.name : '',
      fourth_official_id: m.fourth_official_id ? Number(m.fourth_official_id) : null,
      fourth_official_name: refFourth ? refFourth.name : '',
      referee_crew: refereeCrew,
      status: m.status,
      notes: m.notes || '',
      replay_url: m.replay_url || '',
      sort_order: Number(m.sort_order || 0),
      events: eventsByMatch.get(mid) || [],
      lineups: lu,
    };
  });
}

// 计算两支球队历史交锋（H2H）与各自近 5 场状态
function computeMatchH2HAndForm(match) {
  const homeId = Number(match.home_team_id || 0);
  const awayId = Number(match.away_team_id || 0);
  if (!homeId || !awayId) {
    return {
      h2h: { total: 0, home_wins: 0, draws: 0, away_wins: 0, home_goals: 0, away_goals: 0, matches: [] },
      recent_form: { home: [], away: [] },
    };
  }

  const allCompleted = db.all(
    `SELECT m.id, m.archive_id, m.match_no, m.stage, m.round_name, m.match_time, m.venue,
            m.home_team_id, m.away_team_id, m.home_score, m.away_score,
            m.home_penalty_score, m.away_penalty_score,
            ht.name AS home_team_name, ht.logo_url AS home_team_logo,
            at.name AS away_team_name, at.logo_url AS away_team_logo,
            a.title AS archive_title, a.academic_year
     FROM matches m
     LEFT JOIN teams ht ON ht.id = m.home_team_id
     LEFT JOIN teams at ON at.id = m.away_team_id
     LEFT JOIN archives a ON a.id = m.archive_id
     WHERE m.status = 'completed'
       AND (m.home_team_id IN (?, ?) OR m.away_team_id IN (?, ?))`,
    [homeId, awayId, homeId, awayId]
  );

  const sorted = allCompleted
    .map((r) => ({
      ...r,
      id: Number(r.id),
      archive_id: Number(r.archive_id),
      home_team_id: Number(r.home_team_id),
      away_team_id: Number(r.away_team_id),
      home_score: r.home_score !== null && r.home_score !== undefined ? Number(r.home_score) : 0,
      away_score: r.away_score !== null && r.away_score !== undefined ? Number(r.away_score) : 0,
      home_penalty_score:
        r.home_penalty_score !== null && r.home_penalty_score !== undefined ? Number(r.home_penalty_score) : null,
      away_penalty_score:
        r.away_penalty_score !== null && r.away_penalty_score !== undefined ? Number(r.away_penalty_score) : null,
      _sortKey: normalizeMatchTimeSortKey(r.match_time),
    }))
    .sort((a, b) => {
      if (a._sortKey && b._sortKey && a._sortKey !== b._sortKey) return b._sortKey.localeCompare(a._sortKey);
      if (a._sortKey && !b._sortKey) return -1;
      if (!a._sortKey && b._sortKey) return 1;
      return b.id - a.id;
    });

  let homeWins = 0;
  let draws = 0;
  let awayWins = 0;
  let homeGoals = 0;
  let awayGoals = 0;
  const h2hMatches = [];

  for (const r of sorted) {
    const isDirect =
      (r.home_team_id === homeId && r.away_team_id === awayId) ||
      (r.home_team_id === awayId && r.away_team_id === homeId);
    if (!isDirect) continue;
    const homeIsMatchHome = r.home_team_id === homeId;
    const hFor = homeIsMatchHome ? r.home_score : r.away_score;
    const aFor = homeIsMatchHome ? r.away_score : r.home_score;
    const hPen = homeIsMatchHome ? r.home_penalty_score : r.away_penalty_score;
    const aPen = homeIsMatchHome ? r.away_penalty_score : r.home_penalty_score;
    homeGoals += hFor;
    awayGoals += aFor;
    const res = getTeamOutcome(hFor, aFor, hPen, aPen);
    if (res === 'win') homeWins += 1;
    else if (res === 'loss') awayWins += 1;
    else draws += 1;

    h2hMatches.push({
      id: r.id,
      archive_id: r.archive_id,
      archive_title: r.archive_title || '',
      academic_year: r.academic_year || '',
      stage: r.stage || '',
      round_name: r.round_name || '',
      match_time: r.match_time || '',
      home_team_id: r.home_team_id,
      home_team_name: r.home_team_name || '主队',
      home_team_logo: r.home_team_logo || '',
      away_team_id: r.away_team_id,
      away_team_name: r.away_team_name || '客队',
      away_team_logo: r.away_team_logo || '',
      home_score: r.home_score,
      away_score: r.away_score,
      home_penalty_score: r.home_penalty_score,
      away_penalty_score: r.away_penalty_score,
      is_current: r.id === Number(match.id),
    });
  }

  const buildRecentForm = (tid) =>
    sorted
      .filter((r) => r.home_team_id === tid || r.away_team_id === tid)
      .slice(0, 5)
      .map((r) => {
        const isHome = r.home_team_id === tid;
        const gf = isHome ? r.home_score : r.away_score;
        const ga = isHome ? r.away_score : r.home_score;
        const pf = isHome ? r.home_penalty_score : r.away_penalty_score;
        const pa = isHome ? r.away_penalty_score : r.home_penalty_score;
        const res = getTeamOutcome(gf, ga, pf, pa);
        return {
          match_id: r.id,
          archive_title: r.archive_title || '',
          match_time: r.match_time || '',
          opponent_id: isHome ? r.away_team_id : r.home_team_id,
          opponent_name: isHome ? (r.away_team_name || '客队') : (r.home_team_name || '主队'),
          score_text: `${gf}:${ga}${pf !== null && pa !== null ? ` (${pf}:${pa})` : ''}`,
          result: res === 'win' ? 'W' : res === 'loss' ? 'L' : 'D',
        };
      });

  return {
    h2h: {
      total: h2hMatches.length,
      home_wins: homeWins,
      draws,
      away_wins: awayWins,
      home_goals: homeGoals,
      away_goals: awayGoals,
      matches: h2hMatches.slice(0, 15),
    },
    recent_form: {
      home: buildRecentForm(homeId),
      away: buildRecentForm(awayId),
    },
  };
}


module.exports = {
  safeJsonParse,
  EVENT_TYPE_LABELS,
  parseHometownTeamIds,
  aggregateNormalizedCards,
  computeFairPlayPoints,
  formatChineseRankLabel,
  formatMinuteLabel,
  getTeamOutcome,
  isKnockoutMatch,
  normalizeMatchTimeSortKey,
  parseGroupOrderKey,
  compareGroupNames,
  extractGroupFromMatchRow,
  enrichMatchEvents,
  enrichMatchLineups,
  enrichMatchesList,
  computeMatchH2HAndForm,
};
