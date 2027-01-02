const db = require('../../db/database');
const {
  EVENT_TYPE_LABELS,
  safeJsonParse,
  parseHometownTeamIds,
  aggregateNormalizedCards,
  computeFairPlayPoints,
  formatMinuteLabel,
  getTeamOutcome,
  isKnockoutMatch,
  normalizeMatchTimeSortKey,
  compareGroupNames,
  extractGroupFromMatchRow,
  enrichMatchesList,
  computeMatchH2HAndForm,
} = require('./common');
const { sortGroupStandingsRows, computeArchiveFinalStandings } = require('./standings');
const {
  XJTUFA_SUM_BASE_RATING,
  getAllTeamStatsMap,
  getTeamRankingsList,
} = require('./xcr');

function getHomeMatchTickerData() {
  const rows = db.all(
    `SELECT m.id, m.archive_id, m.stage, m.round_name, m.match_time, m.venue,
            m.home_team_id, m.away_team_id, m.home_score, m.away_score,
            m.home_penalty_score, m.away_penalty_score, m.status,
            ht.name AS home_team_name, ht.logo_url AS home_team_logo,
            at.name AS away_team_name, at.logo_url AS away_team_logo,
            a.title AS archive_title
     FROM matches m
     LEFT JOIN teams ht ON ht.id = m.home_team_id
     LEFT JOIN teams at ON at.id = m.away_team_id
     LEFT JOIN archives a ON a.id = m.archive_id`
  );
  if (!rows.length) {
    return { items: [], defaultIndex: 0, completedCount: 0, scheduledCount: 0 };
  }

  const formatted = rows.map((r) => ({
    id: Number(r.id),
    archive_id: Number(r.archive_id),
    archive_title: r.archive_title || '',
    stage: r.stage || '',
    round_name: r.round_name || '',
    match_time: r.match_time || '',
    sort_key: normalizeMatchTimeSortKey(r.match_time),
    venue: r.venue || '',
    home_team_id: Number(r.home_team_id),
    home_team_name: r.home_team_name || '主队',
    home_team_logo: r.home_team_logo || '',
    away_team_id: Number(r.away_team_id),
    away_team_name: r.away_team_name || '客队',
    away_team_logo: r.away_team_logo || '',
    home_score: r.home_score !== null && r.home_score !== undefined ? Number(r.home_score) : null,
    away_score: r.away_score !== null && r.away_score !== undefined ? Number(r.away_score) : null,
    home_penalty_score:
      r.home_penalty_score !== null && r.home_penalty_score !== undefined ? Number(r.home_penalty_score) : null,
    away_penalty_score:
      r.away_penalty_score !== null && r.away_penalty_score !== undefined ? Number(r.away_penalty_score) : null,
    status: r.status,
  }));

  // 已完赛：取时间最近的 5 场（最近 1 场 + 向前 4 场），按时间正序排布使最近完赛位于最右侧锚点
  const completedLatest5 = formatted
    .filter((m) => m.status === 'completed')
    .sort((a, b) => {
      if (a.sort_key && b.sort_key && a.sort_key !== b.sort_key) return b.sort_key.localeCompare(a.sort_key);
      if (a.sort_key && !b.sort_key) return -1;
      if (!a.sort_key && b.sort_key) return 1;
      return b.id - a.id;
    })
    .slice(0, 5)
    .reverse();

  // 未开始：取接下来时间最近的 4 场，按时间正序排布紧接在最近完赛之后
  const upcomingNext4 = formatted
    .filter((m) => m.status !== 'completed')
    .sort((a, b) => {
      if (a.sort_key && b.sort_key && a.sort_key !== b.sort_key) return a.sort_key.localeCompare(b.sort_key);
      if (a.sort_key && !b.sort_key) return -1;
      if (!a.sort_key && b.sort_key) return 1;
      return a.id - b.id;
    })
    .slice(0, 4);

  const items = [...completedLatest5, ...upcomingNext4].map(({ sort_key, ...rest }) => rest);
  const defaultIndex = completedLatest5.length > 0 ? completedLatest5.length - 1 : 0;

  return {
    items,
    defaultIndex,
    completedCount: completedLatest5.length,
    scheduledCount: upcomingNext4.length,
  };
}


function getAllPlayerStatsMap() {
  const players = db.all('SELECT id, base_goals, base_assists, base_honors, honors_json FROM players');
  const map = new Map();

  for (const p of players) {
    const id = Number(p.id);
    const manualHonorsList = safeJsonParse(p.honors_json || '[]', []);
    map.set(id, {
      base_goals: Number(p.base_goals || 0),
      base_assists: Number(p.base_assists || 0),
      base_honors: Number(p.base_honors || 0),
      match_goals: 0,
      goals: Number(p.base_goals || 0),
      penalty_goals: 0,
      penalty_misses: 0,
      own_goals: 0,
      match_assists: 0,
      assists: Number(p.base_assists || 0),
      yellow_cards: 0,
      red_cards: 0,
      appearances: 0,
      starts: 0,
      _appearedMatches: new Set(),
      _startedMatches: new Set(),
      tournaments_count: 0,
      manual_honors_list: Array.isArray(manualHonorsList) ? manualHonorsList : [],
      auto_honors_list: [],
      honors_count: 0,
    });
  }

  // 统计已完赛场次的首发与出场（首发计入首发+出场；替补上场计入出场；同场去重）
  const completedLineupRows = db.all(
    `SELECT ml.match_id, ml.player_id
     FROM match_lineups ml
     INNER JOIN matches m ON m.id = ml.match_id
     WHERE m.status = 'completed'`
  );
  for (const lr of completedLineupRows) {
    const pStat = lr.player_id ? map.get(Number(lr.player_id)) : null;
    if (pStat) {
      const mid = Number(lr.match_id);
      pStat._startedMatches.add(mid);
      pStat._appearedMatches.add(mid);
    }
  }

  // 仅统计已完赛场次的赛况事件
  const events = db.all(
    `SELECT e.id, e.match_id, e.team_id, e.event_type, e.player_id, e.related_player_id
     FROM match_events e
     INNER JOIN matches m ON m.id = e.match_id
     WHERE m.status = 'completed'`
  );

  for (const ev of events) {
    const pId = ev.player_id ? Number(ev.player_id) : null;
    const relId = ev.related_player_id ? Number(ev.related_player_id) : null;
    const pStat = pId ? map.get(pId) : null;
    const relStat = relId ? map.get(relId) : null;

    if (ev.event_type === 'goal') {
      if (pStat) pStat.match_goals += 1;
      if (relStat) relStat.match_assists += 1;
    } else if (ev.event_type === 'penalty_goal') {
      if (pStat) {
        pStat.match_goals += 1;
        pStat.penalty_goals += 1;
      }
      if (relStat) relStat.match_assists += 1;
    } else if (ev.event_type === 'penalty_miss') {
      if (pStat) pStat.penalty_misses += 1;
    } else if (ev.event_type === 'own_goal') {
      if (pStat) pStat.own_goals += 1;
    } else if (ev.event_type === 'assist') {
      if (pStat) pStat.match_assists += 1;
    } else if (ev.event_type === 'substitution') {
      if (pStat) pStat._appearedMatches.add(Number(ev.match_id));
    }
  }

  for (const c of aggregateNormalizedCards(events)) {
    const pStat = c.player_id ? map.get(c.player_id) : null;
    if (pStat) {
      pStat.yellow_cards += c.yellow;
      pStat.red_cards += c.red;
    }
  }

  // 统计参赛赛事数
  const rosterArchiveCounts = db.all(
    `SELECT player_id, COUNT(DISTINCT archive_id) AS cnt FROM archive_rosters GROUP BY player_id`
  );
  for (const row of rosterArchiveCounts) {
    const st = map.get(Number(row.player_id));
    if (st) st.tournaments_count = Number(row.cnt || 0);
  }

  // 1) 团队赛事荣誉绑定：球员在某届赛事注册名单中代表的球队取得冠/亚/季军，自动记入该球员荣誉
  const playerPodiumRows = db.all(
    `SELECT DISTINCT r.player_id, r.team_id, a.id AS archive_id, a.title, a.academic_year, a.event_date,
            a.champion_team_id, a.runner_up_team_id, a.third_place_team_id, t.name AS team_name
     FROM archive_rosters r
     INNER JOIN archives a ON a.id = r.archive_id
     LEFT JOIN teams t ON t.id = r.team_id
     WHERE r.team_id = a.champion_team_id OR r.team_id = a.runner_up_team_id OR r.team_id = a.third_place_team_id
     ORDER BY a.event_date ASC, a.academic_year ASC, a.id ASC`
  );
  for (const row of playerPodiumRows) {
    const st = map.get(Number(row.player_id));
    if (!st) continue;
    const tid = Number(row.team_id);
    const yr = row.academic_year || (row.event_date || '').slice(0, 4);
    let rank = '';
    if (Number(row.champion_team_id) === tid) rank = '冠军';
    else if (Number(row.runner_up_team_id) === tid) rank = '亚军';
    else if (Number(row.third_place_team_id) === tid) rank = '季军';
    if (rank) {
      st.auto_honors_list.push({
        archive_id: Number(row.archive_id),
        kind: 'team',
        rank,
        title: `${row.title} ${rank}${row.team_name ? `（${row.team_name}）` : ''}`,
        year: yr,
        event_date: row.event_date || '',
      });
    }
  }

  // 2) 个人赛事荣誉绑定：金靴奖 & FMVP
  const personalAwardArchives = db.all(
    `SELECT id, title, academic_year, event_date, golden_boot_player_id, fmvp_player_id
     FROM archives
     WHERE golden_boot_player_id IS NOT NULL OR fmvp_player_id IS NOT NULL
     ORDER BY event_date ASC, academic_year ASC, id ASC`
  );
  for (const a of personalAwardArchives) {
    const yr = a.academic_year || (a.event_date || '').slice(0, 4);
    if (a.golden_boot_player_id) {
      const st = map.get(Number(a.golden_boot_player_id));
      if (st) {
        st.auto_honors_list.push({
          archive_id: Number(a.id),
          kind: 'personal',
          title: `${a.title} 金靴奖`,
          year: yr,
          event_date: a.event_date || '',
        });
      }
    }
    if (a.fmvp_player_id) {
      const st = map.get(Number(a.fmvp_player_id));
      if (st) {
        st.auto_honors_list.push({
          archive_id: Number(a.id),
          kind: 'personal',
          title: `${a.title} FMVP`,
          year: yr,
          event_date: a.event_date || '',
        });
      }
    }
  }

  const getHonorSortKey = (h) => {
    const ed = String((h && h.event_date) || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(ed)) return ed.slice(0, 10);
    const ym = String((h && h.year) || '').match(/(\d{4})/);
    if (ym) return `${ym[1]}-00-00`;
    return '9999-99-99';
  };

  for (const st of map.values()) {
    st.auto_honors_list.sort(
      (a, b) => getHonorSortKey(a).localeCompare(getHonorSortKey(b)) || Number(a.archive_id || 0) - Number(b.archive_id || 0)
    );
    st.starts = st._startedMatches ? st._startedMatches.size : 0;
    st.appearances = st._appearedMatches ? st._appearedMatches.size : 0;
    delete st._startedMatches;
    delete st._appearedMatches;
    st.goals = st.base_goals + st.match_goals;
    st.assists = st.base_assists + st.match_assists;
    st.honors_count = st.base_honors + st.manual_honors_list.length + st.auto_honors_list.length;
  }

  return map;
}


function getMatchDetail(matchId) {
  const row = db.get('SELECT * FROM matches WHERE id = ?', [matchId]);
  if (!row) return null;
  const enriched = enrichMatchesList([row])[0];
  if (!enriched) return null;
  const arch = db.get('SELECT id, title, academic_year, event_type, event_status FROM archives WHERE id = ?', [
    enriched.archive_id,
  ]);
  const extra = computeMatchH2HAndForm(enriched);
  return {
    ...enriched,
    archive_title: (arch && arch.title) || enriched.archive_title || '',
    academic_year: (arch && arch.academic_year) || enriched.academic_year || '',
    event_type: (arch && arch.event_type) || '',
    event_status: (arch && arch.event_status) || '已结束',
    h2h: extra.h2h,
    recent_form: extra.recent_form,
  };
}

function getTeamDetail(teamId, options = {}) {
  const includePrivate = Boolean(options && options.includePrivate);
  const row = db.get('SELECT * FROM teams WHERE id = ?', [teamId]);
  if (!row) return null;

  const teamStatsMap = getAllTeamStatsMap();
  const playerStatsMap = getAllPlayerStatsMap();
  const st = teamStatsMap.get(Number(row.id)) || {
    played: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    goals_for: 0,
    goals_against: 0,
    goal_diff: 0,
    points: 0,
    win_rate: 0,
    yellow_cards: 0,
    red_cards: 0,
    base_honors: Number(row.base_honors || 0),
    manual_honors_list: [],
    auto_honors_list: [],
    honors_count: Number(row.base_honors || 0),
    players_count: 0,
    ranking_points: 0,
    overall_rank: 0,
    category_rank: 0,
    category_teams_count: 0,
    total_teams_count: teamStatsMap.size,
    ranking_breakdown: [],
    history_results: [],
  };

  const matchRows = db.all(
    `SELECT * FROM matches
     WHERE home_team_id = ? OR away_team_id = ?
     ORDER BY CASE status WHEN 'completed' THEN 0 ELSE 1 END, match_time DESC, id DESC
     LIMIT 20`,
    [teamId, teamId]
  );
  const recentMatches = enrichMatchesList(matchRows).map((m) => {
    const isHome = m.home_team_id === Number(row.id);
    let outcome = 'scheduled';
    if (m.status === 'completed' && m.home_score !== null && m.away_score !== null) {
      outcome = isHome
        ? getTeamOutcome(m.home_score, m.away_score, m.home_penalty_score, m.away_penalty_score)
        : getTeamOutcome(m.away_score, m.home_score, m.away_penalty_score, m.home_penalty_score);
    }
    return { ...m, outcome };
  });

  const rosterPlayerIds = new Set(
    db.all('SELECT DISTINCT player_id FROM archive_rosters WHERE team_id = ?', [teamId]).map((r) => Number(r.player_id))
  );
  const targetTeamId = Number(teamId);
  const playerRows = db
    .all(
      `SELECT * FROM players
       ORDER BY CASE career_status WHEN '现役' THEN 0 ELSE 1 END, CAST(jersey_number AS INTEGER) ASC, name ASC`
    )
    .filter(
      (p) =>
        Number(p.college_team_id) === targetTeamId ||
        parseHometownTeamIds(p).includes(targetTeamId) ||
        rosterPlayerIds.has(Number(p.id))
    );

  const players = playerRows.map((p) => {
    const ps = playerStatsMap.get(Number(p.id)) || { goals: 0, assists: 0, honors_count: 0, yellow_cards: 0, red_cards: 0 };
    const item = {
      id: Number(p.id),
      name: p.name,
      photo_url: p.photo_url,
      jersey_number: p.jersey_number,
      career_status: p.career_status || '现役',
      is_special_athlete: Number(p.is_special_athlete) === 1,
      goals: ps.goals,
      assists: ps.assists,
      honors_count: ps.honors_count,
      yellow_cards: ps.yellow_cards,
      red_cards: ps.red_cards,
    };
    if (includePrivate) {
      item.student_id = p.student_id || '';
      item.class_name = p.class_name || '';
    }
    return item;
  });

  const tournaments = db.all(
    `SELECT DISTINCT a.id, a.title, a.academic_year, a.event_date, a.end_date, a.champion_team_id
     FROM archives a
     LEFT JOIN archive_teams at ON at.archive_id = a.id
     LEFT JOIN matches m ON m.archive_id = a.id
     WHERE at.team_id = ? OR m.home_team_id = ? OR m.away_team_id = ?
        OR a.champion_team_id = ? OR a.runner_up_team_id = ? OR a.third_place_team_id = ?
     ORDER BY a.academic_year DESC, a.event_date DESC`,
    [teamId, teamId, teamId, teamId, teamId, teamId]
  );

  return {
    id: Number(row.id),
    name: row.name,
    name_en: row.name_en || '',
    category: row.category,
    logo_url: row.logo_url,
    founded_year: row.founded_year,
    captain_name: row.captain_name,
    intro: row.intro,
    base_honors: Number(row.base_honors || 0),
    honors_list: st.manual_honors_list,
    auto_honors_list: st.auto_honors_list,
    stats: {
      played: st.played,
      wins: st.wins,
      draws: st.draws,
      losses: st.losses,
      goals_for: st.goals_for,
      goals_against: st.goals_against,
      goal_diff: st.goal_diff,
      points: st.points,
      win_rate: st.win_rate,
      yellow_cards: st.yellow_cards,
      red_cards: st.red_cards,
      honors_count: st.honors_count,
      players_count: players.length,
      ranking_points: st.ranking_points || 0,
      ranking_base_points: st.ranking_base_points || XJTUFA_SUM_BASE_RATING,
      ranking_peak: st.ranking_peak || 0,
      rated_matches_count: st.rated_matches_count || 0,
      latest_season_delta: st.latest_season_delta || 0,
      latest_season_label: st.latest_season_label || '',
      highest_rank: st.highest_rank || 0,
      lowest_rank: st.lowest_rank || 0,
      average_rank: st.average_rank || 0,
      overall_rank: st.overall_rank || 0,
      category_rank: st.category_rank || 0,
      category_teams_count: st.category_teams_count || 0,
      total_teams_count: st.total_teams_count || teamStatsMap.size,
    },
    ranking_algorithm: 'XJTUFA-SUM',
    ranking_system: 'XCR',
    ranking_breakdown: Array.isArray(st.ranking_breakdown) ? st.ranking_breakdown : [],
    ranking_ledger: Array.isArray(st.ranking_ledger) ? st.ranking_ledger : [],
    history_results: Array.isArray(st.history_results) ? st.history_results : [],
    recent_matches: recentMatches,
    players,
    tournaments: tournaments.map((t) => ({
      id: Number(t.id),
      title: t.title,
      academic_year: t.academic_year,
      event_date: t.event_date,
      end_date: t.end_date || '',
      is_champion: Number(t.champion_team_id) === Number(row.id),
    })),
  };
}

function getPlayerDetail(playerId, options = {}) {
  const includePrivate = Boolean(options && options.includePrivate);
  const row = db.get('SELECT * FROM players WHERE id = ?', [playerId]);
  if (!row) return null;

  const playerStatsMap = getAllPlayerStatsMap();
  const ps = playerStatsMap.get(Number(row.id)) || {
    base_goals: 0,
    base_assists: 0,
    base_honors: 0,
    match_goals: 0,
    goals: 0,
    penalty_goals: 0,
    penalty_misses: 0,
    own_goals: 0,
    match_assists: 0,
    assists: 0,
    yellow_cards: 0,
    red_cards: 0,
    tournaments_count: 0,
    manual_honors_list: [],
    auto_honors_list: [],
    honors_count: 0,
  };

  const collegeTeam = row.college_team_id
    ? db.get('SELECT id, name, logo_url, category FROM teams WHERE id = ?', [row.college_team_id])
    : null;
  const htIds = parseHometownTeamIds(row);
  const hometownTeams = htIds.length
    ? db
        .all(
          `SELECT id, name, logo_url, category FROM teams WHERE id IN (${htIds.map(() => '?').join(',')}) ORDER BY sort_order ASC, id ASC`,
          htIds
        )
        .map((t) => ({ id: Number(t.id), name: t.name, logo_url: t.logo_url || '', category: t.category }))
    : [];
  const hometownTeam = hometownTeams[0] || null;

  const eventRows = db.all(
    `SELECT e.*, m.archive_id, m.round_name, m.match_time, m.home_team_id, m.away_team_id,
            m.home_score, m.away_score, m.status,
            a.title AS archive_title, a.academic_year,
            ht.name AS home_team_name, at.name AS away_team_name,
            t.name AS team_name, t.logo_url AS team_logo,
            p.name AS player_name, rp.name AS related_player_name
     FROM match_events e
     INNER JOIN matches m ON m.id = e.match_id
     LEFT JOIN archives a ON a.id = m.archive_id
     LEFT JOIN teams ht ON ht.id = m.home_team_id
     LEFT JOIN teams at ON at.id = m.away_team_id
     LEFT JOIN teams t ON t.id = e.team_id
     LEFT JOIN players p ON p.id = e.player_id
     LEFT JOIN players rp ON rp.id = e.related_player_id
     WHERE (e.player_id = ? OR e.related_player_id = ?) AND m.status = 'completed'
     ORDER BY m.match_time DESC, e.id DESC
     LIMIT 60`,
    [playerId, playerId]
  );

  const matchEvents = eventRows.map((ev) => {
    const isPrimary = Number(ev.player_id) === Number(row.id);
    let roleDesc = EVENT_TYPE_LABELS[ev.event_type] || ev.event_type;
    if (!isPrimary && (ev.event_type === 'goal' || ev.event_type === 'penalty_goal')) {
      roleDesc = `助攻（${ev.player_name || '队友'}进球）`;
    } else if (ev.event_type === 'substitution') {
      roleDesc = isPrimary
        ? `替补上场（换下 ${ev.related_player_name || '队友'}）`
        : `被换下场（换上 ${ev.player_name || '队友'}）`;
    } else if (isPrimary && ev.event_type === 'goal' && ev.related_player_name) {
      roleDesc = `进球（${ev.related_player_name}助攻）`;
    }
    return {
      id: Number(ev.id),
      match_id: Number(ev.match_id),
      archive_id: Number(ev.archive_id),
      archive_title: ev.archive_title || '',
      academic_year: ev.academic_year || '',
      round_name: ev.round_name || '',
      match_time: ev.match_time || '',
      home_team_name: ev.home_team_name || '',
      away_team_name: ev.away_team_name || '',
      home_score: ev.home_score,
      away_score: ev.away_score,
      team_name: ev.team_name || '',
      minute_label: formatMinuteLabel(ev.minute, ev.extra_minute, Number(ev.is_halftime || 0) === 1, Number(ev.is_postmatch || 0) === 1),
      event_type: ev.event_type,
      role_desc: roleDesc,
      note: ev.note || '',
    };
  });

  // 按赛事聚合该球员的进球记录（支持点击当届赛事展开查看每场比赛进了几球）
  const goalRows = db.all(
    `SELECT e.id, e.match_id, e.minute, e.extra_minute, e.event_type, e.team_id,
            m.archive_id, m.round_name, m.match_time, m.home_team_id, m.away_team_id,
            m.home_score, m.away_score,
            a.title AS archive_title, a.academic_year, a.event_date,
            ht.name AS home_team_name, at.name AS away_team_name,
            t.name AS team_name, t.logo_url AS team_logo
     FROM match_events e
     INNER JOIN matches m ON m.id = e.match_id
     LEFT JOIN archives a ON a.id = m.archive_id
     LEFT JOIN teams ht ON ht.id = m.home_team_id
     LEFT JOIN teams at ON at.id = m.away_team_id
     LEFT JOIN teams t ON t.id = e.team_id
     WHERE e.player_id = ? AND e.event_type IN ('goal', 'penalty_goal') AND m.status = 'completed'
     ORDER BY a.academic_year DESC, a.event_date DESC, m.match_time ASC, e.minute ASC, e.extra_minute ASC, e.id ASC`,
    [playerId]
  );
  const goalArchMap = new Map();
  for (const g of goalRows) {
    const aid = Number(g.archive_id);
    if (!goalArchMap.has(aid)) {
      goalArchMap.set(aid, {
        archive_id: aid,
        archive_title: g.archive_title || '赛事',
        academic_year: g.academic_year || '',
        event_date: g.event_date || '',
        team_name: g.team_name || '',
        team_logo: g.team_logo || '',
        total_goals: 0,
        penalty_goals: 0,
        _matchMap: new Map(),
      });
    }
    const aEntry = goalArchMap.get(aid);
    aEntry.total_goals += 1;
    if (g.event_type === 'penalty_goal') aEntry.penalty_goals += 1;
    const mid = Number(g.match_id);
    if (!aEntry._matchMap.has(mid)) {
      aEntry._matchMap.set(mid, {
        match_id: mid,
        round_name: g.round_name || '',
        match_time: g.match_time || '',
        home_team_name: g.home_team_name || '主队',
        away_team_name: g.away_team_name || '客队',
        home_score: g.home_score !== null ? Number(g.home_score) : 0,
        away_score: g.away_score !== null ? Number(g.away_score) : 0,
        team_name: g.team_name || '',
        goals_count: 0,
        penalty_count: 0,
        goal_details: [],
      });
    }
    const mEntry = aEntry._matchMap.get(mid);
    mEntry.goals_count += 1;
    if (g.event_type === 'penalty_goal') mEntry.penalty_count += 1;
    mEntry.goal_details.push({
      minute_label: formatMinuteLabel(g.minute, g.extra_minute),
      is_penalty: g.event_type === 'penalty_goal',
    });
  }
  const goalRecordsByArchive = Array.from(goalArchMap.values()).map(({ _matchMap, ...rest }) => ({
    ...rest,
    matches: Array.from(_matchMap.values()),
  }));

  const rosters = db.all(
    `SELECT r.archive_id, r.team_id, r.jersey_number, r.position, r.is_captain, r.is_goalkeeper,
            a.title AS archive_title, a.academic_year, a.event_date, a.end_date,
            t.name AS team_name, t.logo_url AS team_logo
     FROM archive_rosters r
     INNER JOIN archives a ON a.id = r.archive_id
     LEFT JOIN teams t ON t.id = r.team_id
     WHERE r.player_id = ?
     ORDER BY a.academic_year DESC, a.event_date DESC`,
    [playerId]
  );

  // 按（赛事, 球队）聚合该球员的出场/首发次数（仅计入已完赛场次）
  const startsByArchTeam = new Map();
  const appsByArchTeam = new Map();
  const addArchTeamMatch = (mp, key, mid) => {
    if (!mp.has(key)) mp.set(key, new Set());
    mp.get(key).add(mid);
  };
  const playerArchLineups = db.all(
    `SELECT m.archive_id, ml.team_id, ml.match_id
     FROM match_lineups ml
     INNER JOIN matches m ON m.id = ml.match_id
     WHERE ml.player_id = ? AND m.status = 'completed'`,
    [playerId]
  );
  for (const lr of playerArchLineups) {
    const k = `${Number(lr.archive_id)}:${Number(lr.team_id)}`;
    addArchTeamMatch(startsByArchTeam, k, Number(lr.match_id));
    addArchTeamMatch(appsByArchTeam, k, Number(lr.match_id));
  }
  const playerArchSubs = db.all(
    `SELECT m.archive_id, e.team_id, e.match_id
     FROM match_events e
     INNER JOIN matches m ON m.id = e.match_id
     WHERE e.player_id = ? AND e.event_type = 'substitution' AND m.status = 'completed'`,
    [playerId]
  );
  for (const sr of playerArchSubs) {
    const k = `${Number(sr.archive_id)}:${Number(sr.team_id)}`;
    addArchTeamMatch(appsByArchTeam, k, Number(sr.match_id));
  }

  const detailObj = {
    id: Number(row.id),
    name: row.name,
    photo_url: row.photo_url,
    jersey_number: row.jersey_number,
    career_status: row.career_status || '现役',
    is_special_athlete: Number(row.is_special_athlete) === 1,
    bio: row.bio,
    college_team: collegeTeam
      ? { id: Number(collegeTeam.id), name: collegeTeam.name, logo_url: collegeTeam.logo_url, category: collegeTeam.category }
      : null,
    hometown_team: hometownTeam,
    hometown_teams: hometownTeams,
    base_goals: ps.base_goals,
    base_assists: ps.base_assists,
    base_honors: ps.base_honors,
    honors_list: ps.manual_honors_list,
    auto_honors_list: ps.auto_honors_list,
    stats: {
      goals: ps.goals,
      match_goals: ps.match_goals,
      penalty_goals: ps.penalty_goals,
      penalty_misses: ps.penalty_misses,
      own_goals: ps.own_goals,
      assists: ps.assists,
      match_assists: ps.match_assists,
      yellow_cards: ps.yellow_cards,
      red_cards: ps.red_cards,
      appearances: ps.appearances || 0,
      starts: ps.starts || 0,
      honors_count: ps.honors_count,
      tournaments_count: ps.tournaments_count,
    },
    match_events: matchEvents,
    goal_records_by_archive: goalRecordsByArchive,
    rosters: rosters.map((r) => {
      const ak = `${Number(r.archive_id)}:${Number(r.team_id)}`;
      return {
        archive_id: Number(r.archive_id),
        archive_title: r.archive_title,
        academic_year: r.academic_year,
        event_date: r.event_date,
        end_date: r.end_date || '',
        team_id: Number(r.team_id),
        team_name: r.team_name || '',
        team_logo: r.team_logo || '',
        jersey_number: r.jersey_number || row.jersey_number || '',
        is_captain: Number(r.is_captain || 0) === 1,
        is_goalkeeper: Number(r.is_goalkeeper || 0) === 1,
        appearances: appsByArchTeam.has(ak) ? appsByArchTeam.get(ak).size : 0,
        starts: startsByArchTeam.has(ak) ? startsByArchTeam.get(ak).size : 0,
      };
    }),
  };
  if (includePrivate) {
    detailObj.student_id = row.student_id || '';
    detailObj.class_name = row.class_name || '';
  }
  return detailObj;
}


function getArchiveCompetitionData(archiveId, options = {}) {
  const includePrivateContact = Boolean(options && options.includePrivateContact);
  const enrolledRows = db.all(
    `SELECT at.id, at.team_id, at.group_name, t.name, t.category, t.logo_url
     FROM archive_teams at
     INNER JOIN teams t ON t.id = at.team_id
     WHERE at.archive_id = ?
     ORDER BY CASE WHEN at.group_name = '' THEN 1 ELSE 0 END, at.group_name ASC, t.sort_order ASC, t.id ASC`,
    [archiveId]
  );

  const rosterRows = db.all(
    `SELECT r.id, r.team_id, r.player_id, r.jersey_number, r.is_captain, r.is_goalkeeper,
            p.name AS player_name, p.student_id, p.class_name, p.photo_url, p.career_status,
            p.is_special_athlete, p.jersey_number AS default_jersey
     FROM archive_rosters r
     INNER JOIN players p ON p.id = r.player_id
     WHERE r.archive_id = ?
     ORDER BY CASE WHEN COALESCE(NULLIF(r.jersey_number, ''), p.jersey_number, '') = '' THEN 1 ELSE 0 END,
              CAST(COALESCE(NULLIF(r.jersey_number, ''), p.jersey_number) AS INTEGER) ASC,
              p.name ASC`,
    [archiveId]
  );

  const officialRows = db.all(
    `SELECT * FROM archive_officials
     WHERE archive_id = ?
     ORDER BY CASE role WHEN '领队' THEN 0 WHEN '主教练' THEN 1 WHEN '助理教练' THEN 2 ELSE 3 END, sort_order ASC, id ASC`,
    [archiveId]
  );

  const rosterByTeam = new Map();
  for (const r of rosterRows) {
    const tid = Number(r.team_id);
    if (!rosterByTeam.has(tid)) rosterByTeam.set(tid, []);
    const item = {
      id: Number(r.id),
      team_id: tid,
      player_id: Number(r.player_id),
      player_name: r.player_name,
      photo_url: r.photo_url || '',
      career_status: r.career_status || '现役',
      is_special_athlete: Number(r.is_special_athlete) === 1,
      is_captain: Number(r.is_captain) === 1,
      is_goalkeeper: Number(r.is_goalkeeper) === 1,
      jersey_number: r.jersey_number || r.default_jersey || '',
    };
    if (includePrivateContact) {
      item.student_id = r.student_id || '';
      item.class_name = r.class_name || '';
    }
    rosterByTeam.get(tid).push(item);
  }

  const officialsByTeam = new Map();
  for (const o of officialRows) {
    const tid = Number(o.team_id);
    if (!officialsByTeam.has(tid)) officialsByTeam.set(tid, []);
    const offItem = {
      id: Number(o.id),
      archive_id: Number(o.archive_id),
      team_id: tid,
      role: o.role || '领队',
      name: o.name || '',
      photo_url: o.photo_url || '',
      sort_order: Number(o.sort_order || 0),
    };
    if (includePrivateContact) {
      offItem.student_id = o.student_id || '';
      offItem.class_name = o.class_name || '';
      offItem.contact = o.contact || '';
    }
    officialsByTeam.get(tid).push(offItem);
  }

  const enrolledMap = new Map();
  for (const row of enrolledRows) {
    const tid = Number(row.team_id);
    enrolledMap.set(tid, {
      enrollment_id: Number(row.id),
      team_id: tid,
      name: row.name,
      category: row.category,
      logo_url: row.logo_url || '',
      group_name: row.group_name || '',
      players: rosterByTeam.get(tid) || [],
      officials: officialsByTeam.get(tid) || [],
    });
  }
  const extraTeamIds = new Set([...rosterByTeam.keys(), ...officialsByTeam.keys()]);
  for (const tid of extraTeamIds) {
    if (!enrolledMap.has(tid)) {
      const t = db.get('SELECT id, name, category, logo_url FROM teams WHERE id = ?', [tid]);
      if (t) {
        enrolledMap.set(tid, {
          enrollment_id: null,
          team_id: tid,
          name: t.name,
          category: t.category,
          logo_url: t.logo_url || '',
          group_name: '',
          players: rosterByTeam.get(tid) || [],
          officials: officialsByTeam.get(tid) || [],
        });
      }
    }
  }

  const teamsList = Array.from(enrolledMap.values()).sort((a, b) => compareGroupNames(a.group_name, b.group_name));
  const teamInfoMap = new Map(teamsList.map((t) => [t.team_id, t]));

  const matchRows = db.all(
    `SELECT * FROM matches
     WHERE archive_id = ?
     ORDER BY sort_order ASC, match_time ASC, id ASC`,
    [archiveId]
  );
  const matches = enrichMatchesList(matchRows);

  // 射手榜、助攻榜、球员红黄牌榜、球队红黄牌榜（均携带球员照片与号码，且返回完整榜单供二级页查看）
  const playerPhotoMap = new Map();
  const playerDefaultJerseyMap = new Map();
  const playerSpecialMap = new Map();
  for (const pr of db.all('SELECT id, photo_url, jersey_number, is_special_athlete FROM players')) {
    const pid = Number(pr.id);
    playerPhotoMap.set(pid, pr.photo_url || '');
    playerDefaultJerseyMap.set(pid, pr.jersey_number || '');
    playerSpecialMap.set(pid, Number(pr.is_special_athlete) === 1);
  }
  const rosterJerseyMap = new Map();
  for (const rr of rosterRows) {
    const pid = Number(rr.player_id);
    const jn = rr.jersey_number || rr.default_jersey || '';
    if (jn) rosterJerseyMap.set(pid, jn);
  }
  const getPlayerPhoto = (pid) => playerPhotoMap.get(Number(pid)) || '';
  const getPlayerSpecial = (pid) => Boolean(playerSpecialMap.get(Number(pid)));
  const getPlayerJersey = (pid, evJersey) =>
    evJersey || rosterJerseyMap.get(Number(pid)) || playerDefaultJerseyMap.get(Number(pid)) || '';

  const scorerMap = new Map();
  const assisterMap = new Map();
  const playerCardMap = new Map();
  const teamCardMap = new Map();
  const matchById = new Map(matches.map((m) => [Number(m.id), m]));

  const makeMatchBrief = (m) => ({
    match_id: Number(m.id),
    match_no: m.match_no || '',
    stage: m.stage || '',
    round_name: m.round_name || '',
    match_time: m.match_time || '',
    home_team_id: Number(m.home_team_id || 0),
    home_team_name: m.home_team_name || '主队',
    away_team_id: Number(m.away_team_id || 0),
    away_team_name: m.away_team_name || '客队',
    home_score: m.home_score !== null && m.home_score !== undefined ? Number(m.home_score) : 0,
    away_score: m.away_score !== null && m.away_score !== undefined ? Number(m.away_score) : 0,
  });

  const completedCardEvents = [];
  const rawCardsByMatchPlayer = new Map();
  for (const m of matches) {
    if (m.status !== 'completed') continue;
    for (const ev of m.events) {
      if ((ev.event_type === 'goal' || ev.event_type === 'penalty_goal') && ev.player_id) {
        const cur = scorerMap.get(ev.player_id) || {
          player_id: ev.player_id,
          player_name: ev.player_name,
          photo_url: getPlayerPhoto(ev.player_id),
          jersey_number: getPlayerJersey(ev.player_id, ev.player_jersey),
          is_special_athlete: getPlayerSpecial(ev.player_id),
          team_id: ev.team_id,
          team_name: ev.team_name,
          goals: 0,
          penalties: 0,
          _matchMap: new Map(),
        };
        cur.goals += 1;
        if (ev.event_type === 'penalty_goal') cur.penalties += 1;
        const mid = Number(m.id);
        let sm = cur._matchMap.get(mid);
        if (!sm) {
          sm = {
            ...makeMatchBrief(m),
            goals_count: 0,
            penalty_count: 0,
            details: [],
          };
          cur._matchMap.set(mid, sm);
        }
        sm.goals_count += 1;
        if (ev.event_type === 'penalty_goal') sm.penalty_count += 1;
        sm.details.push({
          minute_label: ev.minute_label || formatMinuteLabel(ev.minute, ev.extra_minute, ev.is_halftime, ev.is_postmatch),
          is_penalty: ev.event_type === 'penalty_goal',
        });
        scorerMap.set(ev.player_id, cur);

        if (ev.related_player_id) {
          const ac = assisterMap.get(ev.related_player_id) || {
            player_id: ev.related_player_id,
            player_name: ev.related_player_name,
            photo_url: getPlayerPhoto(ev.related_player_id),
            jersey_number: getPlayerJersey(ev.related_player_id, ev.related_player_jersey),
            is_special_athlete: getPlayerSpecial(ev.related_player_id),
            team_id: ev.team_id,
            team_name: ev.team_name,
            assists: 0,
          };
          ac.assists += 1;
          assisterMap.set(ev.related_player_id, ac);
        }
      } else if (ev.event_type === 'assist' && ev.player_id) {
        const ac = assisterMap.get(ev.player_id) || {
          player_id: ev.player_id,
          player_name: ev.player_name,
          photo_url: getPlayerPhoto(ev.player_id),
          jersey_number: getPlayerJersey(ev.player_id, ev.player_jersey),
          is_special_athlete: getPlayerSpecial(ev.player_id),
          team_id: ev.team_id,
          team_name: ev.team_name,
          assists: 0,
        };
        ac.assists += 1;
        assisterMap.set(ev.player_id, ac);
      } else if (ev.event_type === 'yellow_card' || ev.event_type === 'second_yellow_red' || ev.event_type === 'red_card') {
        completedCardEvents.push(ev);
        const mpKey = `${Number(m.id)}:${Number(ev.player_id || 0)}`;
        if (!rawCardsByMatchPlayer.has(mpKey)) rawCardsByMatchPlayer.set(mpKey, []);
        rawCardsByMatchPlayer.get(mpKey).push(ev);
      }
    }
  }

  for (const c of aggregateNormalizedCards(completedCardEvents)) {
    if (c.yellow <= 0 && c.red <= 0) continue;
    const ev = c.sample || {};
    const m = matchById.get(Number(c.match_id));
    const rawList = rawCardsByMatchPlayer.get(`${Number(c.match_id)}:${Number(c.player_id || 0)}`) || (ev.event_type ? [ev] : []);
    const cardDetails = [];
    if (c.second_yellow_red > 0) {
      let remYellow = c.yellow;
      for (const re of rawList) {
        const minLbl = re.minute_label || formatMinuteLabel(re.minute, re.extra_minute, re.is_halftime, re.is_postmatch);
        if (re.event_type === 'second_yellow_red' || re.event_type === 'red_card') {
          cardDetails.push({ event_type: re.event_type, minute_label: minLbl });
        } else if (re.event_type === 'yellow_card' && remYellow > 0) {
          cardDetails.push({ event_type: 'yellow_card', minute_label: minLbl });
          remYellow -= 1;
        }
      }
    } else {
      for (const re of rawList) {
        const minLbl = re.minute_label || formatMinuteLabel(re.minute, re.extra_minute, re.is_halftime, re.is_postmatch);
        cardDetails.push({ event_type: re.event_type, minute_label: minLbl });
      }
    }

    if (c.player_id) {
      const pc = playerCardMap.get(c.player_id) || {
        player_id: c.player_id,
        player_name: ev.player_name || '',
        photo_url: getPlayerPhoto(c.player_id),
        jersey_number: getPlayerJersey(c.player_id, ev.player_jersey),
        is_special_athlete: getPlayerSpecial(c.player_id),
        team_id: c.team_id,
        team_name: ev.team_name || '',
        yellow_cards: 0,
        red_cards: 0,
        _matchMap: new Map(),
      };
      pc.yellow_cards += c.yellow;
      pc.red_cards += c.red;
      if (m) {
        const mid = Number(m.id);
        let pm = pc._matchMap.get(mid);
        if (!pm) {
          pm = {
            ...makeMatchBrief(m),
            yellow_cards: 0,
            red_cards: 0,
            details: [],
          };
          pc._matchMap.set(mid, pm);
        }
        pm.yellow_cards += c.yellow;
        pm.red_cards += c.red;
        pm.details.push(...cardDetails);
      }
      playerCardMap.set(c.player_id, pc);
    }
    if (c.team_id) {
      const tInfo = teamInfoMap.get(c.team_id);
      const tc = teamCardMap.get(c.team_id) || {
        team_id: c.team_id,
        team_name: ev.team_name || (tInfo ? tInfo.name : ''),
        team_logo: tInfo ? tInfo.logo_url : '',
        yellow_cards: 0,
        red_cards: 0,
        _matchMap: new Map(),
      };
      tc.yellow_cards += c.yellow;
      tc.red_cards += c.red;
      if (m) {
        const mid = Number(m.id);
        let tm = tc._matchMap.get(mid);
        if (!tm) {
          tm = {
            ...makeMatchBrief(m),
            yellow_cards: 0,
            red_cards: 0,
            players: [],
          };
          tc._matchMap.set(mid, tm);
        }
        tm.yellow_cards += c.yellow;
        tm.red_cards += c.red;
        tm.players.push({
          player_id: c.player_id || 0,
          player_name: ev.player_name || '',
          jersey_number: c.player_id ? getPlayerJersey(c.player_id, ev.player_jersey) : '',
          is_special_athlete: c.player_id ? getPlayerSpecial(c.player_id) : false,
          yellow_cards: c.yellow,
          red_cards: c.red,
          details: cardDetails,
        });
      }
      teamCardMap.set(c.team_id, tc);
    }
  }

  const finalizeMatchMap = (mp) =>
    Array.from(mp.values()).sort(
      (a, b) => String(a.match_time || '').localeCompare(String(b.match_time || '')) || Number(a.match_id) - Number(b.match_id)
    );

  const topScorers = Array.from(scorerMap.values())
    .sort((a, b) => b.goals - a.goals || a.penalties - b.penalties)
    .map(({ _matchMap, ...rest }) => ({ ...rest, matches: finalizeMatchMap(_matchMap) }));
  const topAssisters = Array.from(assisterMap.values())
    .sort((a, b) => b.assists - a.assists);
  const playerCards = Array.from(playerCardMap.values())
    .sort((a, b) => b.red_cards - a.red_cards || b.yellow_cards - a.yellow_cards)
    .map(({ _matchMap, ...rest }) => ({ ...rest, matches: finalizeMatchMap(_matchMap) }));
  const teamCards = Array.from(teamCardMap.values())
    .sort((a, b) => b.red_cards - a.red_cards || b.yellow_cards - a.yellow_cards)
    .map(({ _matchMap, ...rest }) => ({ ...rest, matches: finalizeMatchMap(_matchMap) }));

  // 读取赛事配置（小组前 N 名晋级、黄牌停赛阈值、赛事状态、淘汰赛赛程图配置、冠亚季军）
  const archMetaRow = db.get(
    `SELECT event_status, group_advance_count, yellow_suspend_threshold, knockout_config_json,
            champion_team_id, runner_up_team_id, third_place_team_id,
            golden_boot_team_id, golden_boot_player_id, fmvp_team_id, fmvp_player_id
     FROM archives WHERE id = ?`,
    [archiveId]
  );
  const archiveEnded = archMetaRow && archMetaRow.event_status === '已结束';
  const groupAdvanceCount =
    archMetaRow && archMetaRow.group_advance_count !== null && archMetaRow.group_advance_count !== undefined
      ? Math.max(0, Number(archMetaRow.group_advance_count))
      : 2;

  function applyQualificationStatus(rows, groupTeamIdsSet) {
    const M = rows.length;
    const N = groupAdvanceCount;
    if (N <= 0 || M === 0) {
      return rows.map((r) => ({ ...r, remaining: 0, qual_status: 'none' }));
    }
    if (N >= M) {
      return rows.map((r) => ({ ...r, remaining: 0, qual_status: 'qualified' }));
    }

    // 计算小组内已排期但未完赛的比赛场次
    const schedCounts = new Map();
    let totalScheduledInGroup = 0;
    for (const m of matches) {
      if (m.status === 'completed' || isKnockoutMatch(m)) continue;
      if (groupTeamIdsSet.has(m.home_team_id) && groupTeamIdsSet.has(m.away_team_id)) {
        schedCounts.set(m.home_team_id, (schedCounts.get(m.home_team_id) || 0) + 1);
        schedCounts.set(m.away_team_id, (schedCounts.get(m.away_team_id) || 0) + 1);
        totalScheduledInGroup += 1;
      }
    }

    const maxPlayed = rows.reduce((mx, r) => Math.max(mx, r.played), 0);
    const expectedGamesPerTeam = maxPlayed > M - 1 ? 2 * (M - 1) : M - 1;

    const enriched = rows.map((r, idx) => {
      let rem = 0;
      if (!archiveEnded) {
        rem =
          totalScheduledInGroup > 0
            ? (schedCounts.get(r.team_id) || 0)
            : Math.max(0, expectedGamesPerTeam - r.played);
      }
      return {
        ...r,
        _rank: idx,
        remaining: rem,
        _maxPts: r.points + rem * 3,
      };
    });

    return enriched.map((r) => {
      let canFinishAhead = 0;
      let guaranteedAhead = 0;
      for (const o of enriched) {
        if (o.team_id === r.team_id) continue;
        // 若两人均无剩余比赛，按当前积分/净胜球排序已确定名次
        if (r.remaining === 0 && o.remaining === 0) {
          if (o._rank < r._rank) {
            canFinishAhead += 1;
            guaranteedAhead += 1;
          }
          continue;
        }
        // 对方最高可能积分高于或等于自己当前积分（且有变数），对方就有可能排在自己前面
        if (o._maxPts > r.points || (o._maxPts === r.points && (o.remaining > 0 || r.remaining > 0 || o._rank < r._rank))) {
          canFinishAhead += 1;
        }
        // 对方当前积分已严格超过自己最高可能积分，对方已稳稳排在自己前面
        if (o.points > r._maxPts) {
          guaranteedAhead += 1;
        }
      }

      let qualStatus = 'undecided';
      if (canFinishAhead < N) qualStatus = 'qualified';
      else if (guaranteedAhead >= N) qualStatus = 'eliminated';

      const { _rank, _maxPts, ...cleanRow } = r;
      return { ...cleanRow, qual_status: qualStatus };
    });
  }

  // 小组赛积分榜计算（含数学确认晋级 / 尚未确认 / 确认淘汰三态标注）
  const groupMap = new Map();
  for (const t of teamsList) {
    const g = String(t.group_name || '').trim();
    if (!g) continue;
    if (!groupMap.has(g)) groupMap.set(g, new Map());
    groupMap.get(g).set(t.team_id, {
      team_id: t.team_id,
      team_name: t.name,
      team_logo: t.logo_url || '',
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      goals_for: 0,
      goals_against: 0,
      goal_diff: 0,
      points: 0,
    });
  }

  const groupStandings = [];
  if (groupMap.size > 0) {
    const groupMatchesMap = new Map();
    const groupCardEventsMap = new Map();
    for (const m of matches) {
      if (m.status !== 'completed' || isKnockoutMatch(m)) continue;
      for (const [gName, rowsMap] of groupMap.entries()) {
        const h = rowsMap.get(m.home_team_id);
        const a = rowsMap.get(m.away_team_id);
        if (!h || !a) continue;
        if (!groupMatchesMap.has(gName)) groupMatchesMap.set(gName, []);
        groupMatchesMap.get(gName).push(m);
        if (!groupCardEventsMap.has(gName)) groupCardEventsMap.set(gName, new Map());
        const gEvByTeam = groupCardEventsMap.get(gName);
        for (const ev of m.events || []) {
          if (ev.event_type === 'yellow_card' || ev.event_type === 'second_yellow_red' || ev.event_type === 'red_card') {
            if (!gEvByTeam.has(ev.team_id)) gEvByTeam.set(ev.team_id, []);
            gEvByTeam.get(ev.team_id).push(ev);
          }
        }
        const hs = Number(m.home_score || 0);
        const as = Number(m.away_score || 0);
        h.played += 1;
        a.played += 1;
        h.goals_for += hs;
        h.goals_against += as;
        a.goals_for += as;
        a.goals_against += hs;
        if (hs > as) {
          h.wins += 1;
          h.points += 3;
          a.losses += 1;
        } else if (hs < as) {
          a.wins += 1;
          a.points += 3;
          h.losses += 1;
        } else {
          h.draws += 1;
          a.draws += 1;
          h.points += 1;
          a.points += 1;
        }
      }
    }
    const sortedGroupNames = Array.from(groupMap.keys()).sort(compareGroupNames);
    for (const gName of sortedGroupNames) {
      const gTeamSet = new Set(groupMap.get(gName).keys());
      const gEvByTeam = groupCardEventsMap.get(gName) || new Map();
      const rows = Array.from(groupMap.get(gName).values()).map((r) => ({
        ...r,
        goal_diff: r.goals_for - r.goals_against,
        fair_play_points: computeFairPlayPoints(gEvByTeam.get(r.team_id) || []),
      }));
      const sortedRows = sortGroupStandingsRows(rows, groupMatchesMap.get(gName) || []);
      groupStandings.push({
        group_name: gName,
        advance_count: groupAdvanceCount,
        rows: applyQualificationStatus(sortedRows, gTeamSet),
      });
    }
  } else {
    // 若未设置分组但存在标记为小组赛/联赛的已完赛场次，自动生成总积分榜
    const leagueMatches = matches.filter(
      (m) =>
        m.status === 'completed' &&
        (m.stage === '小组赛' || m.stage === '联赛' || (!m.stage && /(小组|联赛|积分)/.test(m.round_name || '') && !isKnockoutMatch(m)))
    );
    if (leagueMatches.length > 0) {
      const rowsMap = new Map();
      const lgEvByTeam = new Map();
      const ensureRow = (tid, name, logo) => {
        if (!rowsMap.has(tid)) {
          rowsMap.set(tid, {
            team_id: tid,
            team_name: name,
            team_logo: logo || '',
            played: 0,
            wins: 0,
            draws: 0,
            losses: 0,
            goals_for: 0,
            goals_against: 0,
            goal_diff: 0,
            points: 0,
          });
        }
        return rowsMap.get(tid);
      };
      for (const m of leagueMatches) {
        const h = ensureRow(m.home_team_id, m.home_team_name, m.home_team_logo);
        const a = ensureRow(m.away_team_id, m.away_team_name, m.away_team_logo);
        for (const ev of m.events || []) {
          if (ev.event_type === 'yellow_card' || ev.event_type === 'second_yellow_red' || ev.event_type === 'red_card') {
            if (!lgEvByTeam.has(ev.team_id)) lgEvByTeam.set(ev.team_id, []);
            lgEvByTeam.get(ev.team_id).push(ev);
          }
        }
        const hs = Number(m.home_score || 0);
        const as = Number(m.away_score || 0);
        h.played += 1;
        a.played += 1;
        h.goals_for += hs;
        h.goals_against += as;
        a.goals_for += as;
        a.goals_against += hs;
        if (hs > as) {
          h.wins += 1;
          h.points += 3;
          a.losses += 1;
        } else if (hs < as) {
          a.wins += 1;
          a.points += 3;
          h.losses += 1;
        } else {
          h.draws += 1;
          a.draws += 1;
          h.points += 1;
          a.points += 1;
        }
      }
      const gTeamSet = new Set(rowsMap.keys());
      const rows = Array.from(rowsMap.values()).map((r) => ({
        ...r,
        goal_diff: r.goals_for - r.goals_against,
        fair_play_points: computeFairPlayPoints(lgEvByTeam.get(r.team_id) || []),
      }));
      const sortedRows = sortGroupStandingsRows(rows, leagueMatches);
      groupStandings.push({
        group_name: '积分榜',
        advance_count: groupAdvanceCount,
        rows: applyQualificationStatus(sortedRows, gTeamSet),
      });
    }
  }

  // 解析淘汰赛对阵图配置并自动关联实时比赛比分与球队信息（复用上方构建的 matchById 索引）
  const rawKo = safeJsonParse((archMetaRow && archMetaRow.knockout_config_json) || '{}', {});
  const allTeamBasicMap = new Map(db.all('SELECT id, name, logo_url FROM teams').map((t) => [Number(t.id), t]));
  const resolvedSlots = {};
  const rawSlots = rawKo && rawKo.slots && typeof rawKo.slots === 'object' ? rawKo.slots : {};

  for (const [slotId, slotVal] of Object.entries(rawSlots)) {
    if (!slotVal || typeof slotVal !== 'object') continue;
    const mid = slotVal.match_id ? Number(slotVal.match_id) : null;
    if (mid && matchById.has(mid)) {
      const m = matchById.get(mid);
      let winner = null;
      if (m.status === 'completed') {
        const res = getTeamOutcome(m.home_score ?? 0, m.away_score ?? 0, m.home_penalty_score, m.away_penalty_score);
        if (res === 'win') winner = 'home';
        else if (res === 'loss') winner = 'away';
      }
      resolvedSlots[slotId] = {
        match_id: mid,
        match_no: m.match_no || '',
        home_team_id: m.home_team_id,
        home_name: m.home_team_name,
        home_logo: m.home_team_logo || '',
        away_team_id: m.away_team_id,
        away_name: m.away_team_name,
        away_logo: m.away_team_logo || '',
        home_score: m.home_score,
        away_score: m.away_score,
        home_penalty_score: m.home_penalty_score,
        away_penalty_score: m.away_penalty_score,
        status: m.status,
        match_time: m.match_time || '',
        winner,
      };
    } else {
      const htid = slotVal.home_team_id ? Number(slotVal.home_team_id) : null;
      const atid = slotVal.away_team_id ? Number(slotVal.away_team_id) : null;
      const ht = htid ? allTeamBasicMap.get(htid) : null;
      const at = atid ? allTeamBasicMap.get(atid) : null;
      resolvedSlots[slotId] = {
        match_id: null,
        home_team_id: htid,
        home_name: ht ? ht.name : (slotVal.home_label || ''),
        home_logo: ht ? ht.logo_url || '' : '',
        away_team_id: atid,
        away_name: at ? at.name : (slotVal.away_label || ''),
        away_logo: at ? at.logo_url || '' : '',
        home_score: null,
        away_score: null,
        home_penalty_score: null,
        away_penalty_score: null,
        status: 'scheduled',
        match_time: slotVal.time_label || '',
        winner: null,
      };
    }
  }

  const knockoutConfig = {
    enabled: Boolean(rawKo && rawKo.enabled),
    format: rawKo && rawKo.format === 'double' ? 'double' : 'single',
    team_count: [4, 8, 16].includes(Number(rawKo && rawKo.team_count)) ? Number(rawKo.team_count) : 8,
    has_third_place: rawKo && rawKo.has_third_place !== undefined ? Boolean(rawKo.has_third_place) : true,
    slots: resolvedSlots,
    raw_slots: rawSlots,
  };

  // 解析赛事固定个人奖项（金靴奖 & FMVP，优先读取本届参赛名单球衣号码）
  const resolveAward = (tid, pid) => {
    if (!pid) return null;
    const p = db.get('SELECT id, name, photo_url, jersey_number, is_special_athlete FROM players WHERE id = ?', [pid]);
    if (!p) return null;
    const t = tid ? db.get('SELECT id, name, logo_url FROM teams WHERE id = ?', [tid]) : null;
    const rosterNum = rosterJerseyMap.get(Number(p.id)) || '';
    return {
      player_id: Number(p.id),
      player_name: p.name,
      photo_url: p.photo_url || '',
      jersey_number: rosterNum || p.jersey_number || '',
      is_special_athlete: Number(p.is_special_athlete) === 1,
      team_id: t ? Number(t.id) : null,
      team_name: t ? t.name : '',
      team_logo: t ? t.logo_url || '' : '',
    };
  };

  // 计算本届赛事完整球队名次（冠军、亚军、季军、第四名、第五名...）
  const allArchiveCardEventsByTeam = new Map();
  for (const m of matches) {
    if (m.status !== 'completed') continue;
    for (const ev of m.events || []) {
      if (ev.event_type === 'yellow_card' || ev.event_type === 'second_yellow_red' || ev.event_type === 'red_card') {
        if (!allArchiveCardEventsByTeam.has(ev.team_id)) allArchiveCardEventsByTeam.set(ev.team_id, []);
        allArchiveCardEventsByTeam.get(ev.team_id).push(ev);
      }
    }
  }
  const teamRankings = computeArchiveFinalStandings(
    archMetaRow,
    teamsList,
    matches,
    rawKo,
    allTeamBasicMap,
    allArchiveCardEventsByTeam
  );

  // 计算本届赛事纪律停赛与黄牌预警（红牌/双黄变一红停赛 1 场；累计 N 张黄牌停赛 1 场，N=0 关闭）
  const yellowThreshold =
    archMetaRow && archMetaRow.yellow_suspend_threshold !== null && archMetaRow.yellow_suspend_threshold !== undefined
      ? Math.max(0, Math.min(10, Number(archMetaRow.yellow_suspend_threshold)))
      : 2;

  const disciplineState = new Map();
  const completedChronological = matches
    .filter((m) => m.status === 'completed')
    .sort((a, b) => {
      const ka = normalizeMatchTimeSortKey(a.match_time);
      const kb = normalizeMatchTimeSortKey(b.match_time);
      if (ka && kb && ka !== kb) return ka.localeCompare(kb);
      const na = parseInt(a.match_no, 10);
      const nb = parseInt(b.match_no, 10);
      if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
      return a.id - b.id;
    });

  for (const m of completedChronological) {
    // 1) 本场参赛球队中此前处于停赛状态的球员自动执行 1 场停赛
    for (const st of disciplineState.values()) {
      if ((st.team_id === m.home_team_id || st.team_id === m.away_team_id) && st.pending_suspensions > 0) {
        st.pending_suspensions = Math.max(0, st.pending_suspensions - 1);
      }
    }
    // 2) 应用本场红黄牌（双黄变一红按 1 张红牌计，不重复叠黄牌）
    const cardEvents = (m.events || []).filter(
      (ev) => ev.event_type === 'yellow_card' || ev.event_type === 'second_yellow_red' || ev.event_type === 'red_card'
    );
    for (const c of aggregateNormalizedCards(cardEvents)) {
      if (!c.player_id) continue;
      const key = `${Number(c.team_id)}:${Number(c.player_id)}`;
      let st = disciplineState.get(key);
      if (!st) {
        const teamMeta = allTeamBasicMap.get(Number(c.team_id)) || null;
        const ev = c.sample || {};
        st = {
          player_id: Number(c.player_id),
          player_name: ev.player_name || '球员',
          photo_url: getPlayerPhoto(c.player_id),
          jersey_number: getPlayerJersey(c.player_id, ev.player_jersey),
          is_special_athlete: getPlayerSpecial(c.player_id),
          team_id: Number(c.team_id),
          team_name: (teamMeta && teamMeta.name) || ev.team_name || '',
          team_logo: (teamMeta && teamMeta.logo_url) || '',
          yellow_cycle: 0,
          total_yellows: 0,
          total_reds: 0,
          pending_suspensions: 0,
          reason: '',
          trigger_type: '',
          trigger_match: null,
        };
        disciplineState.set(key, st);
      }
      if (c.red > 0) {
        st.total_reds += c.red;
        st.pending_suspensions += c.red;
        st.reason = c.second_yellow_red > 0 ? '双黄变一红停赛' : '红牌停赛';
        st.trigger_type = 'red';
        st.trigger_match = makeMatchBrief(m);
      }
      if (c.yellow > 0) {
        st.total_yellows += c.yellow;
        st.yellow_cycle += c.yellow;
        if (yellowThreshold > 0 && st.yellow_cycle >= yellowThreshold) {
          const times = Math.floor(st.yellow_cycle / yellowThreshold);
          st.pending_suspensions += times;
          st.yellow_cycle = st.yellow_cycle % yellowThreshold;
          st.reason = `累计 ${yellowThreshold} 张黄牌停赛`;
          st.trigger_type = 'yellow';
          st.trigger_match = makeMatchBrief(m);
        }
      }
    }
  }

  const suspendedList = [];
  const warnedList = [];
  for (const st of disciplineState.values()) {
    if (st.pending_suspensions > 0) {
      suspendedList.push({
        player_id: st.player_id,
        player_name: st.player_name,
        photo_url: st.photo_url,
        jersey_number: st.jersey_number,
        is_special_athlete: st.is_special_athlete,
        team_id: st.team_id,
        team_name: st.team_name,
        team_logo: st.team_logo,
        matches_remaining: st.pending_suspensions,
        reason: st.reason,
        trigger_type: st.trigger_type || (/红牌|双黄/.test(st.reason || '') ? 'red' : 'yellow'),
        trigger_match: st.trigger_match,
      });
    } else if (yellowThreshold > 1 && st.yellow_cycle === yellowThreshold - 1) {
      warnedList.push({
        player_id: st.player_id,
        player_name: st.player_name,
        photo_url: st.photo_url,
        jersey_number: st.jersey_number,
        is_special_athlete: st.is_special_athlete,
        team_id: st.team_id,
        team_name: st.team_name,
        team_logo: st.team_logo,
        active_yellows: st.yellow_cycle,
        threshold: yellowThreshold,
        reason: `已累计 ${st.yellow_cycle} 黄，再得 1 黄停赛`,
      });
    }
  }
  suspendedList.sort((a, b) => a.team_name.localeCompare(b.team_name, 'zh-CN') || a.player_name.localeCompare(b.player_name, 'zh-CN'));
  warnedList.sort((a, b) => a.team_name.localeCompare(b.team_name, 'zh-CN') || a.player_name.localeCompare(b.player_name, 'zh-CN'));

  const discipline = {
    yellow_suspend_threshold: yellowThreshold,
    suspended: suspendedList,
    warned: warnedList,
  };

  const personalAwards = archMetaRow
    ? {
        golden_boot: resolveAward(archMetaRow.golden_boot_team_id, archMetaRow.golden_boot_player_id),
        fmvp: resolveAward(archMetaRow.fmvp_team_id, archMetaRow.fmvp_player_id),
      }
    : { golden_boot: null, fmvp: null };

  return {
    event_status: (archMetaRow && archMetaRow.event_status) || '已结束',
    teams: teamsList,
    matches,
    top_scorers: topScorers,
    top_assisters: topAssisters,
    player_cards: playerCards,
    team_cards: teamCards,
    group_advance_count: groupAdvanceCount,
    yellow_suspend_threshold: yellowThreshold,
    group_standings: groupStandings,
    team_rankings: teamRankings,
    knockout: knockoutConfig,
    personal_awards: personalAwards,
    discipline,
  };
}

// 跨赛事比赛日历数据（支持按月份、场地与状态筛选）

function getPublicCalendarData(filters = {}) {
  const monthFilter = String(filters.month || '').trim();
  const venueFilter = String(filters.venue || '').trim();
  const statusFilter = String(filters.status || '').trim();

  const rows = db.all(
    `SELECT m.id, m.archive_id, m.match_no, m.stage, m.round_name, m.match_time, m.venue,
            m.home_team_id, m.away_team_id, m.home_score, m.away_score,
            m.home_penalty_score, m.away_penalty_score, m.status, m.notes,
            ht.name AS home_team_name, ht.logo_url AS home_team_logo,
            at.name AS away_team_name, at.logo_url AS away_team_logo,
            a.title AS archive_title, a.academic_year, a.event_type
     FROM matches m
     LEFT JOIN teams ht ON ht.id = m.home_team_id
     LEFT JOIN teams at ON at.id = m.away_team_id
     LEFT JOIN archives a ON a.id = m.archive_id`
  );

  const monthSet = new Set();
  const venueSet = new Set([
    '兴庆校区-东南足球场',
    '兴庆校区-西南足球场',
    '创新港校区-1号巨构东侧足球场',
  ]);

  const archiveTeamRows = db.all('SELECT archive_id, team_id, group_name FROM archive_teams WHERE group_name != \'\'');
  const archiveTeamGroupMap = new Map();
  for (const at of archiveTeamRows) {
    archiveTeamGroupMap.set(`${Number(at.archive_id)}:${Number(at.team_id)}`, String(at.group_name || '').trim());
  }

  const parsed = rows.map((r) => {
    const sortKey = normalizeMatchTimeSortKey(r.match_time);
    const dateStr = sortKey ? sortKey.slice(0, 10) : '';
    const monthStr = dateStr ? dateStr.slice(0, 7) : '';
    if (monthStr) monthSet.add(monthStr);
    const venueStr = String(r.venue || '').trim();
    if (venueStr) venueSet.add(venueStr);
    return {
      id: Number(r.id),
      archive_id: Number(r.archive_id),
      archive_title: r.archive_title || '',
      academic_year: r.academic_year || '',
      event_type: r.event_type || '',
      match_no: r.match_no || '',
      stage: r.stage || '',
      round_name: r.round_name || '',
      match_time: r.match_time || '',
      date_str: dateStr,
      month_str: monthStr,
      venue: venueStr,
      home_team_id: Number(r.home_team_id),
      home_team_name: r.home_team_name || '主队',
      home_team_logo: r.home_team_logo || '',
      away_team_id: Number(r.away_team_id),
      away_team_name: r.away_team_name || '客队',
      away_team_logo: r.away_team_logo || '',
      home_score: r.home_score !== null && r.home_score !== undefined ? Number(r.home_score) : null,
      away_score: r.away_score !== null && r.away_score !== undefined ? Number(r.away_score) : null,
      home_penalty_score:
        r.home_penalty_score !== null && r.home_penalty_score !== undefined ? Number(r.home_penalty_score) : null,
      away_penalty_score:
        r.away_penalty_score !== null && r.away_penalty_score !== undefined ? Number(r.away_penalty_score) : null,
      status: r.status,
      notes: r.notes || '',
      _groupName: extractGroupFromMatchRow(r, archiveTeamGroupMap),
      _sortKey: sortKey,
    };
  });

  const filtered = parsed
    .filter((m) => {
      if (monthFilter && monthFilter !== 'all' && m.month_str !== monthFilter) return false;
      if (venueFilter && venueFilter !== '全部') {
        if (venueFilter === '其他') {
          if (
            m.venue === '兴庆校区-东南足球场' ||
            m.venue === '兴庆校区-西南足球场' ||
            m.venue === '创新港校区-1号巨构东侧足球场'
          ) {
            return false;
          }
        } else if (m.venue !== venueFilter) {
          return false;
        }
      }
      if (statusFilter === 'scheduled' && m.status !== 'scheduled') return false;
      if (statusFilter === 'completed' && m.status !== 'completed') return false;
      return true;
    })
    .sort((a, b) => {
      if (a._sortKey && b._sortKey && a._sortKey !== b._sortKey) return a._sortKey.localeCompare(b._sortKey);
      if (a._sortKey && !b._sortKey) return -1;
      if (!a._sortKey && b._sortKey) return 1;
      const gCmp = compareGroupNames(a._groupName, b._groupName);
      if (gCmp !== 0) return gCmp;
      return a.id - b.id;
    })
    .map(({ _sortKey, _groupName, ...rest }) => rest);

  const months = Array.from(monthSet).sort((a, b) => b.localeCompare(a));
  const venues = Array.from(venueSet);
  const scheduledCount = filtered.filter((m) => m.status !== 'completed').length;
  const completedCount = filtered.length - scheduledCount;

  return {
    items: filtered,
    months,
    venues,
    summary: {
      total: filtered.length,
      scheduled: scheduledCount,
      completed: completedCount,
    },
  };
}

// 公开裁判员详情与历史执裁场次（严格不暴露学号与联系方式等隐私字段；执裁记录严格按时间从近到远排列）
function getPublicRefereeDetail(refereeId) {
  const rid = Number(refereeId);
  if (!Number.isInteger(rid) || rid <= 0) return null;
  const row = db.get(
    'SELECT id, name, level, photo_url, status, notes FROM referees WHERE id = ?',
    [rid]
  );
  if (!row) return null;

  const rawMatches = db.all(
    `SELECT * FROM matches
     WHERE referee_id = ? OR assistant_referee_1_id = ? OR assistant_referee_2_id = ? OR fourth_official_id = ?`,
    [rid, rid, rid, rid]
  );
  const enriched = enrichMatchesList(rawMatches);

  // 严格按比赛时间从近到远排序（空时间排最后，同时间按 id 倒序）
  const parseTimeKey = (str) => {
    const s = String(str || '').trim();
    if (!s) return -1;
    const normalized = s.replace(/\//g, '-').replace(' ', 'T');
    const ms = Date.parse(normalized);
    if (!Number.isNaN(ms)) return ms;
    return 0;
  };
  enriched.sort((a, b) => {
    const ta = parseTimeKey(a.match_time);
    const tb = parseTimeKey(b.match_time);
    if (tb !== ta) return tb - ta;
    const cmp = String(b.match_time || '').localeCompare(String(a.match_time || ''));
    if (cmp !== 0) return cmp;
    return Number(b.id) - Number(a.id);
  });

  const archStatusMap = new Map(
    db.all('SELECT id, event_status FROM archives').map((a) => [Number(a.id), a.event_status || '已结束'])
  );

  let mainCount = 0;
  let ar1Count = 0;
  let ar2Count = 0;
  let fourthCount = 0;
  let completedCount = 0;
  let upcomingCount = 0;
  let mainCompletedCount = 0;
  let yellowIssued = 0;
  let secondYellowRedIssued = 0;
  let redIssued = 0;

  const tourMap = new Map();

  const matches = enriched.map((m) => {
    const roles = [];
    const isMain = Number(m.referee_id) === rid;
    if (isMain) {
      roles.push('主裁判');
      mainCount += 1;
    }
    if (Number(m.assistant_referee_1_id) === rid) {
      roles.push('第一助理裁判');
      ar1Count += 1;
    }
    if (Number(m.assistant_referee_2_id) === rid) {
      roles.push('第二助理裁判');
      ar2Count += 1;
    }
    if (Number(m.fourth_official_id) === rid) {
      roles.push('第四官员');
      fourthCount += 1;
    }

    if (m.status === 'completed') {
      completedCount += 1;
      if (isMain) {
        mainCompletedCount += 1;
        for (const c of aggregateNormalizedCards(m.events || [])) {
          yellowIssued += c.yellow;
          secondYellowRedIssued += c.second_yellow_red;
          redIssued += c.direct_red;
        }
      }
    } else {
      upcomingCount += 1;
    }

    if (m.archive_id) {
      if (!tourMap.has(m.archive_id)) {
        tourMap.set(m.archive_id, {
          archive_id: m.archive_id,
          archive_title: m.archive_title || '校园足球赛事',
          academic_year: m.academic_year || '',
          event_status: archStatusMap.get(m.archive_id) || '已结束',
          matches_count: 0,
          roles_set: new Set(),
        });
      }
      const tEntry = tourMap.get(m.archive_id);
      tEntry.matches_count += 1;
      roles.forEach((rl) => tEntry.roles_set.add(rl));
    }

    return {
      ...m,
      referee_role: roles.join(' / '),
    };
  });

  const roleOrder = { 主裁判: 1, 第一助理裁判: 2, 第二助理裁判: 3, 第四官员: 4 };
  const tournaments = Array.from(tourMap.values())
    .map((t) => ({
      archive_id: t.archive_id,
      archive_title: t.archive_title,
      academic_year: t.academic_year,
      event_status: t.event_status,
      matches_count: t.matches_count,
      roles: Array.from(t.roles_set).sort((a, b) => (roleOrder[a] || 9) - (roleOrder[b] || 9)),
    }))
    .sort((a, b) => String(b.academic_year).localeCompare(String(a.academic_year)) || b.archive_id - a.archive_id);

  const totalCardsIssued = yellowIssued + secondYellowRedIssued + redIssued;
  const avgCardsPerMatch = mainCompletedCount > 0 ? Number((totalCardsIssued / mainCompletedCount).toFixed(2)) : 0;

  return {
    id: Number(row.id),
    name: row.name || '',
    level: row.level || '校级裁判',
    photo_url: row.photo_url || '',
    status: row.status || '在任',
    notes: row.notes || '',
    stats: {
      main_count: mainCount,
      assistant_1_count: ar1Count,
      assistant_2_count: ar2Count,
      assistant_count: ar1Count + ar2Count,
      fourth_count: fourthCount,
      total_count: matches.length,
      completed_count: completedCount,
      upcoming_count: upcomingCount,
      tournaments_count: tournaments.length,
      main_completed_count: mainCompletedCount,
      yellow_cards_issued: yellowIssued,
      second_yellow_red_issued: secondYellowRedIssued,
      red_cards_issued: redIssued,
      avg_cards_per_match: avgCardsPerMatch,
    },
    tournaments,
    matches,
  };
}

module.exports = {
  getHomeMatchTickerData,
  getAllPlayerStatsMap,
  getMatchDetail,
  getTeamDetail,
  getPlayerDetail,
  getArchiveCompetitionData,
  getPublicCalendarData,
  getPublicRefereeDetail,
};
