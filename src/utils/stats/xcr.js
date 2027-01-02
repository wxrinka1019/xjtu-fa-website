const db = require('../../db/database');
const {
  safeJsonParse,
  parseHometownTeamIds,
  aggregateNormalizedCards,
  computeFairPlayPoints,
  getTeamOutcome,
  isKnockoutMatch,
  normalizeMatchTimeSortKey,
} = require('./common');
const { computeArchiveFinalStandings } = require('./standings');

// ==================== XJTUFA-SUM 书院足球实力积分引擎（XCR：交大足协书院排名） ====================
const XJTUFA_SUM_BASE_RATING = 1200;
const XJTUFA_SUM_SCALE = 400;
const XJTUFA_SUM_RETENTION = 0.75;

function roundRating1(v) {
  return Math.round(Number(v || 0) * 10) / 10;
}

function roundRating2(v) {
  return Math.round(Number(v || 0) * 100) / 100;
}

function parseAcademicSeasonInfo(academicYear, fallbackDateStr) {
  const ay = String(academicYear || '').trim();
  const mRange = ay.match(/(\d{4})\s*[-–~]\s*(\d{4})/);
  if (mRange) {
    const y1 = parseInt(mRange[1], 10);
    const y2 = parseInt(mRange[2], 10);
    return { year: y1, label: `${y1}-${y2}学年` };
  }
  const ds = String(fallbackDateStr || '').trim();
  const mDate = ds.match(/(\d{4})[-/.年](\d{1,2})/);
  if (mDate) {
    const y = parseInt(mDate[1], 10);
    const mo = parseInt(mDate[2], 10);
    const startY = mo >= 8 ? y : y - 1;
    return { year: startY, label: `${startY}-${startY + 1}学年` };
  }
  const mYear = (ay || ds).match(/(\d{4})/);
  if (mYear) {
    const y = parseInt(mYear[1], 10);
    return { year: y, label: `${y}-${y + 1}学年` };
  }
  return { year: 0, label: ay || '常规学年' };
}

function getXjtufaSumMatchConfig(arch, match, koSlotId) {
  const eventType = String((arch && arch.event_type) || '其他赛事').trim();
  if (eventType === '老乡杯' || eventType === '女足赛事') {
    return null;
  }
  const sid = String(koSlotId || '');
  const rn = String((match && match.round_name) || '');
  const isKo = (match && match.stage === '淘汰赛') || isKnockoutMatch(match) || Boolean(sid);

  const isFinal =
    sid === 'S-F-1' ||
    sid === 'GF-1' ||
    sid === 'GF-2' ||
    (/决赛/.test(rn) && !/(半决|1\/[48]|四分之一|八分之一|胜者组|败者组|季军|三四名|三、四名)/.test(rn));

  const isSemiOrThird =
    sid === 'S-3RD' ||
    sid.startsWith('S-SF-') ||
    sid === 'W-F-1' ||
    sid === 'L-F-1' ||
    /(半决|四强|1\/2|季军|三四名|三、四名|胜者组.*决赛|败者组.*决赛)/.test(rn);

  if (eventType === '春季联赛' || eventType === '秋季联赛') {
    if (!isKo) return { weight: 30, koProtected: false, tierLabel: '小组赛' };
    if (isFinal) return { weight: 50, koProtected: true, tierLabel: '总决赛' };
    if (isSemiOrThird) return { weight: 45, koProtected: true, tierLabel: '半决赛/三四名' };
    return { weight: 40, koProtected: true, tierLabel: '淘汰赛' };
  }

  if (eventType === '新生杯') {
    if (!isKo) return { weight: 15, koProtected: false, tierLabel: '小组赛' };
    if (isFinal) return { weight: 25, koProtected: true, tierLabel: '总决赛' };
    return { weight: 20, koProtected: true, tierLabel: '淘汰赛' };
  }

  // 其他赛事（超级杯、邀请赛、友谊赛等）：不触发淘汰赛保护
  if (!isKo) return { weight: 10, koProtected: false, tierLabel: '常规赛' };
  return { weight: 15, koProtected: false, tierLabel: '淘汰赛' };
}

function getXjtufaSumGdMultiplier(absGoalDiff, isPso) {
  if (isPso || absGoalDiff <= 1) return 1.0;
  if (absGoalDiff === 2) return 1.2;
  if (absGoalDiff === 3) return 1.35;
  return 1.45;
}

function getLatestPublishedReleaseMonthKey(nowDate = new Date()) {
  // 按北京时间（UTC+8）判定当前已经到达的最新一次「每月 15 日」榜单更新月份，避免提前出现未来月份
  const bj = new Date(nowDate.getTime() + 8 * 60 * 60 * 1000);
  let y = bj.getUTCFullYear();
  let mo = bj.getUTCMonth() + 1;
  const day = bj.getUTCDate();
  if (day < 15) {
    mo -= 1;
    if (mo < 1) {
      mo = 12;
      y -= 1;
    }
  }
  return `${y}-${String(mo).padStart(2, '0')}`;
}

function getXjtufaReleaseMonthKey(timeKey) {
  const m = String(timeKey || '').match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
  if (!m || m[1] === '9999') return '';
  let y = parseInt(m[1], 10);
  let mo = parseInt(m[2], 10);
  const day = m[3] ? parseInt(m[3], 10) : 15;
  // 每月 15 日统一更新：15 日及之前的比赛计入当月 15 日榜单，16 日及之后的比赛计入次月 15 日榜单
  if (day > 15) {
    mo += 1;
    if (mo > 12) {
      mo = 1;
      y += 1;
    }
  }
  return `${y}-${String(mo).padStart(2, '0')}`;
}

function buildConsecutiveMonths(startYm, endYm) {
  const m1 = String(startYm || '').match(/^(\d{4})-(\d{2})$/);
  const m2 = String(endYm || '').match(/^(\d{4})-(\d{2})$/);
  if (!m1 || !m2) return [];
  let y = parseInt(m1[1], 10);
  let mo = parseInt(m1[2], 10);
  const endY = parseInt(m2[1], 10);
  const endMo = parseInt(m2[2], 10);
  if (y > endY || (y === endY && mo > endMo)) return [];
  const totalSpan = (endY - y) * 12 + (endMo - mo) + 1;
  // 若极端脏数据跨度超过 120 个月，仅保留最近 60 个月防止图轴爆炸
  if (totalSpan > 120) {
    const startTotal = endY * 12 + (endMo - 1) - 59;
    y = Math.floor(startTotal / 12);
    mo = (startTotal % 12) + 1;
  }
  const out = [];
  while (y < endY || (y === endY && mo <= endMo)) {
    out.push(`${y}-${String(mo).padStart(2, '0')}`);
    mo += 1;
    if (mo > 12) {
      mo = 1;
      y += 1;
    }
  }
  return out;
}

function computeAllTeamStatsBundle() {
  const teams = db.all('SELECT id, name, name_en, category, logo_url, base_honors, honors_json FROM teams');
  const map = new Map();

  for (const t of teams) {
    const id = Number(t.id);
    const manualHonorsList = safeJsonParse(t.honors_json || '[]', []);
    const isCollege = (t.category || '书院足球队') === '书院足球队';
    map.set(id, {
      id,
      name: t.name || '',
      name_en: t.name_en || '',
      category: t.category || '书院足球队',
      logo_url: t.logo_url || '',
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
      base_honors: Number(t.base_honors || 0),
      manual_honors_list: Array.isArray(manualHonorsList) ? manualHonorsList : [],
      auto_honors_list: [],
      honors_count: 0,
      players_count: 0,
      ranking_points: isCollege ? XJTUFA_SUM_BASE_RATING : 0,
      ranking_base_points: XJTUFA_SUM_BASE_RATING,
      ranking_peak: isCollege ? XJTUFA_SUM_BASE_RATING : 0,
      rated_matches_count: 0,
      latest_season_delta: 0,
      latest_season_label: '',
      highest_rank: 0,
      lowest_rank: 0,
      average_rank: 0,
      overall_rank: 0,
      category_rank: 0,
      category_teams_count: 0,
      total_teams_count: teams.length,
      ranking_breakdown: [],
      ranking_ledger: [],
      history_results: [],
    });
  }

  // 统计已完成比赛的胜平负与进失球
  const completedMatches = db.all(
    `SELECT home_team_id, away_team_id, home_score, away_score, home_penalty_score, away_penalty_score
     FROM matches WHERE status = 'completed'`
  );

  for (const m of completedMatches) {
    const hId = Number(m.home_team_id);
    const aId = Number(m.away_team_id);
    const hs = Number(m.home_score || 0);
    const as = Number(m.away_score || 0);

    const homeStats = map.get(hId);
    if (homeStats) {
      homeStats.played += 1;
      homeStats.goals_for += hs;
      homeStats.goals_against += as;
      const res = getTeamOutcome(hs, as, m.home_penalty_score, m.away_penalty_score);
      if (res === 'win') {
        homeStats.wins += 1;
        homeStats.points += 3;
      } else if (res === 'draw') {
        homeStats.draws += 1;
        homeStats.points += 1;
      } else {
        homeStats.losses += 1;
      }
    }

    const awayStats = map.get(aId);
    if (awayStats) {
      awayStats.played += 1;
      awayStats.goals_for += as;
      awayStats.goals_against += hs;
      const res = getTeamOutcome(as, hs, m.away_penalty_score, m.home_penalty_score);
      if (res === 'win') {
        awayStats.wins += 1;
        awayStats.points += 3;
      } else if (res === 'draw') {
        awayStats.draws += 1;
        awayStats.points += 1;
      } else {
        awayStats.losses += 1;
      }
    }
  }

  // 统计各队累计红黄牌（双黄变一红归一化仅计红牌，不叠计黄牌）
  const cardEvents = db.all(
    `SELECT e.id, e.match_id, e.team_id, e.player_id, e.event_type, m.archive_id
     FROM match_events e
     INNER JOIN matches m ON m.id = e.match_id
     WHERE m.status = 'completed' AND e.event_type IN ('yellow_card', 'second_yellow_red', 'red_card')`
  );
  const cardEventsByArchTeam = new Map();
  for (const ev of cardEvents) {
    const aid = Number(ev.archive_id);
    if (!cardEventsByArchTeam.has(aid)) cardEventsByArchTeam.set(aid, new Map());
    const tMap = cardEventsByArchTeam.get(aid);
    const tid = Number(ev.team_id);
    if (!tMap.has(tid)) tMap.set(tid, []);
    tMap.get(tid).push(ev);
  }
  for (const c of aggregateNormalizedCards(cardEvents)) {
    const st = map.get(Number(c.team_id));
    if (st) {
      st.yellow_cards += c.yellow;
      st.red_cards += c.red;
    }
  }

  // 统计绑定赛事冠亚季军荣誉
  const podiumArchives = db.all(
    `SELECT id, title, academic_year, event_date, champion_team_id, runner_up_team_id, third_place_team_id
     FROM archives
     WHERE champion_team_id IS NOT NULL OR runner_up_team_id IS NOT NULL OR third_place_team_id IS NOT NULL
     ORDER BY academic_year DESC, event_date DESC`
  );
  for (const a of podiumArchives) {
    const yr = a.academic_year || (a.event_date || '').slice(0, 4);
    const pushHonor = (tid, rank) => {
      if (!tid) return;
      const st = map.get(Number(tid));
      if (st) {
        st.auto_honors_list.push({
          archive_id: Number(a.id),
          title: `${a.title} ${rank}`,
          year: yr,
          rank,
        });
      }
    };
    pushHonor(a.champion_team_id, '冠军');
    pushHonor(a.runner_up_team_id, '亚军');
    pushHonor(a.third_place_team_id, '季军');
  }

  // 统计各队球员数（合并球员档案主归属与赛事名单绑定）
  const teamPlayerSets = new Map();
  const addTeamPlayer = (tid, pid) => {
    if (!tid || !pid) return;
    if (!teamPlayerSets.has(tid)) teamPlayerSets.set(tid, new Set());
    teamPlayerSets.get(tid).add(pid);
  };
  for (const p of db.all('SELECT id, college_team_id, hometown_team_id, hometown_team_ids_json FROM players')) {
    if (p.college_team_id) addTeamPlayer(Number(p.college_team_id), Number(p.id));
    for (const htid of parseHometownTeamIds(p)) {
      addTeamPlayer(htid, Number(p.id));
    }
  }
  for (const r of db.all('SELECT DISTINCT team_id, player_id FROM archive_rosters')) {
    addTeamPlayer(Number(r.team_id), Number(r.player_id));
  }

  for (const [tid, st] of map.entries()) {
    st.goal_diff = st.goals_for - st.goals_against;
    st.win_rate = st.played > 0 ? Math.round((st.wins / st.played) * 100) : 0;
    st.honors_count = st.base_honors + st.manual_honors_list.length + st.auto_honors_list.length;
    st.players_count = teamPlayerSets.has(tid) ? teamPlayerSets.get(tid).size : 0;
  }

  // 计算球队实力积分明细与历届赛事历史成绩（按参加过的赛事名次与战绩计算，同系列按届数 0.75^k 几何衰减，下限 0.15）
  const allArchives = db.all(
    `SELECT id, title, event_type, event_status, academic_year, event_date, end_date,
            champion_team_id, runner_up_team_id, third_place_team_id, knockout_config_json
     FROM archives
     ORDER BY academic_year DESC, event_date DESC, id DESC`
  );
  const allArchiveTeams = db.all('SELECT archive_id, team_id, group_name FROM archive_teams');
  const enrolledRowsByArch = new Map();
  for (const row of allArchiveTeams) {
    const aid = Number(row.archive_id);
    if (!enrolledRowsByArch.has(aid)) enrolledRowsByArch.set(aid, []);
    const tBasic = map.get(Number(row.team_id));
    enrolledRowsByArch.get(aid).push({
      team_id: Number(row.team_id),
      name: tBasic ? tBasic.name : '',
      logo_url: tBasic ? tBasic.logo_url : '',
      group_name: row.group_name || '',
    });
  }
  const allCompletedByArch = new Map();
  for (const m of db.all(
    `SELECT id, archive_id, match_no, stage, round_name, match_time, home_team_id, away_team_id, home_score, away_score, home_penalty_score, away_penalty_score, status
     FROM matches WHERE status = 'completed'`
  )) {
    const aid = Number(m.archive_id);
    if (!allCompletedByArch.has(aid)) allCompletedByArch.set(aid, []);
    allCompletedByArch.get(aid).push({
      ...m,
      id: Number(m.id),
      archive_id: aid,
      home_team_id: Number(m.home_team_id),
      away_team_id: Number(m.away_team_id),
      home_score: m.home_score !== null ? Number(m.home_score) : null,
      away_score: m.away_score !== null ? Number(m.away_score) : null,
      home_penalty_score: m.home_penalty_score !== null ? Number(m.home_penalty_score) : null,
      away_penalty_score: m.away_penalty_score !== null ? Number(m.away_penalty_score) : null,
    });
  }

  // 1) 构建各队历届赛事「历史成绩」（涵盖全部有存档记录的赛事，包括仅记录名次的早年旧赛事）
  const archById = new Map();
  const koSlotByMatchId = new Map();
  const archRankLabelByArchTeam = new Map();

  for (const arch of allArchives) {
    const aid = Number(arch.id);
    archById.set(aid, arch);
    const aMatches = allCompletedByArch.get(aid) || [];
    const enrolledList = enrolledRowsByArch.get(aid) || [];
    const rawKo = safeJsonParse(arch.knockout_config_json || '{}', {});
    const koSlots = rawKo && rawKo.slots && typeof rawKo.slots === 'object' ? rawKo.slots : {};
    for (const [slotId, val] of Object.entries(koSlots)) {
      if (val && val.match_id) koSlotByMatchId.set(Number(val.match_id), slotId);
    }

    const standings = computeArchiveFinalStandings(
      arch,
      enrolledList,
      aMatches,
      rawKo,
      map,
      cardEventsByArchTeam.get(aid)
    );

    const participantSet = new Set(enrolledList.map((e) => e.team_id));
    for (const r of standings) participantSet.add(r.team_id);
    if (participantSet.size === 0) continue;

    const seriesKey = String(arch.event_type || '其他赛事').trim();
    if (standings.length > 0) {
      for (const row of standings) {
        archRankLabelByArchTeam.set(`${aid}:${row.team_id}`, {
          rank: row.rank,
          rank_label: row.rank_label,
          stage_label: row.stage_label,
        });
        const teamStat = map.get(row.team_id);
        if (!teamStat) continue;

        teamStat.history_results.push({
          archive_id: aid,
          title: arch.title,
          academic_year: arch.academic_year || '',
          event_type: seriesKey,
          event_date: arch.event_date || '',
          end_date: arch.end_date || '',
          event_status: arch.event_status || '已结束',
          rank: row.rank,
          rank_label: row.rank_label,
          stage_label: row.stage_label,
          played: row.played,
          wins: row.wins,
          draws: row.draws,
          losses: row.losses,
          goal_diff: row.goal_diff,
        });
      }
    } else {
      for (const tid of participantSet) {
        const teamStat = map.get(tid);
        if (!teamStat) continue;
        teamStat.history_results.push({
          archive_id: aid,
          title: arch.title,
          academic_year: arch.academic_year || '',
          event_type: seriesKey,
          event_date: arch.event_date || '',
          end_date: arch.end_date || '',
          event_status: arch.event_status || '进行中',
          rank: null,
          rank_label: arch.event_status === '进行中' ? '进行中' : '参赛',
          stage_label: arch.event_status === '进行中' ? '进行中' : '参赛',
          played: 0,
          wins: 0,
          draws: 0,
          losses: 0,
          goal_diff: 0,
        });
      }
    }
  }

  // 2) XJTUFA-SUM 书院足球实力积分演算引擎（纯赛果从 1200.0 起步按时间严格重放 + 跨学年 25% 换血回归）
  const collegeStates = new Map();
  for (const [tid, st] of map.entries()) {
    if (st.category === '书院足球队') {
      collegeStates.set(tid, {
        rating: XJTUFA_SUM_BASE_RATING,
        peak: XJTUFA_SUM_BASE_RATING,
        hasEntered: false,
        ratedMatchesCount: 0,
        seasonDeltas: new Map(),
        ledger: [],
        archiveMap: new Map(),
      });
    }
  }

  const eligibleMatches = [];
  for (const [aid, aMatches] of allCompletedByArch.entries()) {
    const arch = archById.get(aid);
    if (!arch) continue;
    for (const m of aMatches) {
      if (m.home_score === null || m.away_score === null) continue;
      if (m.home_team_id === m.away_team_id) continue;
      if (!collegeStates.has(m.home_team_id) || !collegeStates.has(m.away_team_id)) continue;
      const cfg = getXjtufaSumMatchConfig(arch, m, koSlotByMatchId.get(m.id));
      if (!cfg) continue;

      const seasonInfo = parseAcademicSeasonInfo(arch.academic_year, m.match_time || arch.event_date);
      const timeKey = normalizeMatchTimeSortKey(m.match_time) || normalizeMatchTimeSortKey(arch.event_date) || '9999-99-99 00:00';
      const monthKey = getXjtufaReleaseMonthKey(timeKey);
      const matchNoNum = (() => {
        const mm = String(m.match_no || '').match(/\d+/);
        return mm ? parseInt(mm[0], 10) : 999999;
      })();

      eligibleMatches.push({
        match: m,
        arch,
        cfg,
        seasonYear: seasonInfo.year,
        seasonLabel: seasonInfo.label,
        timeKey,
        monthKey,
        matchNoNum,
      });
    }
  }

  eligibleMatches.sort((a, b) => {
    if (a.seasonYear !== b.seasonYear) return a.seasonYear - b.seasonYear;
    if (a.timeKey !== b.timeKey) return a.timeKey.localeCompare(b.timeKey);
    if (a.match.archive_id === b.match.archive_id && a.matchNoNum !== b.matchNoNum) {
      return a.matchNoNum - b.matchNoNum;
    }
    return a.match.id - b.match.id;
  });

  // 生成统一按月（每月 15 日）时间轴：仅生成截至当前已到达的最新 15 日更新月，严禁提前展示未来月份（如未到 27 年 1 月时不展示 2027-01）
  const latestPublishedYm = getLatestPublishedReleaseMonthKey();
  const validMonthKeys = eligibleMatches.map((e) => e.monthKey).filter(Boolean).sort();
  const publishedMonthKeys = validMonthKeys.filter((ym) => ym <= latestPublishedYm);
  let timelineMonths = [];
  if (publishedMonthKeys.length > 0) {
    const firstMonth = publishedMonthKeys[0];
    const rawMaxMonth = validMonthKeys[validMonthKeys.length - 1];
    const endMonth = rawMaxMonth <= latestPublishedYm ? rawMaxMonth : latestPublishedYm;
    timelineMonths = buildConsecutiveMonths(firstMonth, endMonth);
  }
  const timelineDates = timelineMonths.map((ym) => `${ym}-15`);
  const monthlySnapshots = new Map(); // ym -> Map(teamId -> { rank, points })

  const h2hBySeason = new Map();
  let prevSeasonYear = null;
  let latestSeasonYear = null;
  let latestSeasonLabel = '';

  const applySingleYearReversion = (fromY, toY) => {
    const fromLabel = `${fromY}-${fromY + 1}学年`;
    const toLabel = `${toY}-${toY + 1}学年`;
    for (const cState of collegeStates.values()) {
      if (!cState.hasEntered) continue;
      const before = cState.rating;
      const after = XJTUFA_SUM_BASE_RATING + XJTUFA_SUM_RETENTION * (before - XJTUFA_SUM_BASE_RATING);
      const delta = after - before;
      cState.rating = after;
      cState.ledger.push({
        type: 'reversion',
        from_season: fromLabel,
        to_season: toLabel,
        retention: XJTUFA_SUM_RETENTION,
        rating_before: roundRating2(before),
        delta: roundRating2(delta),
        rating_after: roundRating2(after),
      });
    }
  };

  const captureMonthlySnapshot = (ym) => {
    const activeIds = [];
    for (const [tid, cState] of collegeStates.entries()) {
      if (cState.hasEntered) activeIds.push(tid);
    }
    const curH2H = latestSeasonYear !== null ? h2hBySeason.get(latestSeasonYear) : null;
    activeIds.sort((idA, idB) => {
      const ca = collegeStates.get(idA);
      const cb = collegeStates.get(idB);
      const diffExact = cb.rating - ca.rating;
      if (Math.abs(diffExact) > 1e-9) return diffExact;
      const da = latestSeasonYear !== null ? ca.seasonDeltas.get(latestSeasonYear) || 0 : 0;
      const dbv = latestSeasonYear !== null ? cb.seasonDeltas.get(latestSeasonYear) || 0 : 0;
      if (Math.abs(dbv - da) > 1e-9) return dbv - da;
      if (curH2H) {
        const hv = curH2H.get(`${idB}:${idA}`) || 0;
        if (hv !== 0) return hv;
      }
      const sa = map.get(idA);
      const sb = map.get(idB);
      return (sb ? sb.wins : 0) - (sa ? sa.wins : 0) || (sb ? sb.goal_diff : 0) - (sa ? sa.goal_diff : 0) || idA - idB;
    });
    const snap = new Map();
    activeIds.forEach((tid, idx) => {
      snap.set(tid, {
        rank: idx + 1,
        points: roundRating2(collegeStates.get(tid).rating),
      });
    });
    monthlySnapshots.set(ym, snap);
  };

  const processEligibleMatch = (item) => {
    const { match: m, arch, cfg, seasonYear, seasonLabel } = item;

    if (prevSeasonYear !== null && seasonYear > prevSeasonYear && prevSeasonYear > 0) {
      for (let y = prevSeasonYear; y < seasonYear; y++) {
        applySingleYearReversion(y, y + 1);
      }
    }
    if (seasonYear > 0) {
      prevSeasonYear = seasonYear;
      latestSeasonYear = seasonYear;
      latestSeasonLabel = seasonLabel;
    }

    const hState = collegeStates.get(m.home_team_id);
    const aState = collegeStates.get(m.away_team_id);
    const hInfo = map.get(m.home_team_id);
    const aInfo = map.get(m.away_team_id);
    if (!hState || !aState || !hInfo || !aInfo) return;

    const hs = Number(m.home_score);
    const as = Number(m.away_score);
    const hasPen =
      m.home_penalty_score !== null &&
      m.home_penalty_score !== undefined &&
      m.away_penalty_score !== null &&
      m.away_penalty_score !== undefined;
    const hp = hasPen ? Number(m.home_penalty_score) : null;
    const ap = hasPen ? Number(m.away_penalty_score) : null;
    const isPso = hs === as && hasPen && hp !== ap;

    let wHome = 0.5;
    let wAway = 0.5;
    let hOutcome = 'draw';
    let aOutcome = 'draw';
    if (isPso) {
      if (hp > ap) {
        wHome = 0.75;
        wAway = 0.5;
        hOutcome = 'pso_win';
        aOutcome = 'pso_loss';
      } else {
        wHome = 0.5;
        wAway = 0.75;
        hOutcome = 'pso_loss';
        aOutcome = 'pso_win';
      }
    } else if (hs > as) {
      wHome = 1.0;
      wAway = 0.0;
      hOutcome = 'win';
      aOutcome = 'loss';
    } else if (hs < as) {
      wHome = 0.0;
      wAway = 1.0;
      hOutcome = 'loss';
      aOutcome = 'win';
    }

    const gdMult = getXjtufaSumGdMultiplier(Math.abs(hs - as), isPso);
    const homeBefore = hState.rating;
    const awayBefore = aState.rating;
    const weHome = 1 / (Math.pow(10, -(homeBefore - awayBefore) / XJTUFA_SUM_SCALE) + 1);
    const weAway = 1 - weHome;

    const hDiff = wHome - weHome;
    const aDiff = wAway - weAway;
    const hProtected = Boolean(cfg.koProtected && hDiff < 0);
    const aProtected = Boolean(cfg.koProtected && aDiff < 0);
    const deltaHome = hProtected ? 0 : cfg.weight * gdMult * hDiff;
    const deltaAway = aProtected ? 0 : cfg.weight * gdMult * aDiff;

    const homeAfter = homeBefore + deltaHome;
    const awayAfter = awayBefore + deltaAway;

    hState.rating = homeAfter;
    aState.rating = awayAfter;
    if (homeAfter > hState.peak) hState.peak = homeAfter;
    if (awayAfter > aState.peak) aState.peak = awayAfter;
    hState.hasEntered = true;
    aState.hasEntered = true;
    hState.ratedMatchesCount += 1;
    aState.ratedMatchesCount += 1;

    if (seasonYear > 0) {
      hState.seasonDeltas.set(seasonYear, (hState.seasonDeltas.get(seasonYear) || 0) + deltaHome);
      aState.seasonDeltas.set(seasonYear, (aState.seasonDeltas.get(seasonYear) || 0) + deltaAway);
      if (wHome !== wAway) {
        if (!h2hBySeason.has(seasonYear)) h2hBySeason.set(seasonYear, new Map());
        const sH2H = h2hBySeason.get(seasonYear);
        const kHA = `${m.home_team_id}:${m.away_team_id}`;
        const kAH = `${m.away_team_id}:${m.home_team_id}`;
        const step = wHome > wAway ? 1 : -1;
        sH2H.set(kHA, (sH2H.get(kHA) || 0) + step);
        sH2H.set(kAH, (sH2H.get(kAH) || 0) - step);
      }
    }

    const recordSide = (
      sideState,
      teamId,
      isHomeSide,
      oppId,
      oppInfo,
      oppBefore,
      selfBefore,
      selfAfter,
      selfDelta,
      selfWe,
      selfW,
      selfProtected,
      selfOutcome,
      selfScore,
      oppScore,
      selfPen,
      oppPen
    ) => {
      sideState.ledger.push({
        type: 'match',
        seq: sideState.ratedMatchesCount,
        match_id: m.id,
        archive_id: m.archive_id,
        archive_title: arch.title,
        academic_year: arch.academic_year || seasonLabel,
        event_type: String(arch.event_type || '其他赛事').trim(),
        stage: m.stage || '',
        round_name: m.round_name || '',
        match_time: m.match_time || '',
        is_home: isHomeSide,
        home_team_id: m.home_team_id,
        home_team_name: hInfo.name,
        home_team_logo: hInfo.logo_url,
        away_team_id: m.away_team_id,
        away_team_name: aInfo.name,
        away_team_logo: aInfo.logo_url,
        home_score: hs,
        away_score: as,
        home_penalty_score: isPso ? hp : null,
        away_penalty_score: isPso ? ap : null,
        opponent_id: oppId,
        opponent_name: oppInfo.name,
        opponent_logo: oppInfo.logo_url,
        opponent_rating_before: roundRating2(oppBefore),
        score_text: `${selfScore}:${oppScore}`,
        penalty_text: isPso ? `${selfPen}:${oppPen}` : '',
        is_pso: isPso,
        outcome: selfOutcome,
        importance_weight: cfg.weight,
        gd_multiplier: gdMult,
        expected_score: Number(selfWe.toFixed(4)),
        actual_score: selfW,
        ko_protected: selfProtected,
        rating_before: roundRating2(selfBefore),
        delta: roundRating2(selfDelta),
        rating_after: roundRating2(selfAfter),
      });

      const aid = Number(arch.id);
      let archEntry = sideState.archiveMap.get(aid);
      if (!archEntry) {
        const rankInfo = archRankLabelByArchTeam.get(`${aid}:${teamId}`) || null;
        archEntry = {
          archive_id: aid,
          title: arch.title,
          academic_year: arch.academic_year || seasonLabel,
          event_type: String(arch.event_type || '其他赛事').trim(),
          event_date: arch.event_date || '',
          event_status: arch.event_status || '已结束',
          rank: rankInfo ? rankInfo.rank : null,
          rank_label: rankInfo ? rankInfo.rank_label : '',
          stage_label: rankInfo ? rankInfo.stage_label : '',
          matches_count: 0,
          wins: 0,
          draws: 0,
          losses: 0,
          rating_start: roundRating2(selfBefore),
          rating_delta: 0,
          rating_end: roundRating2(selfAfter),
        };
        sideState.archiveMap.set(aid, archEntry);
      }
      archEntry.matches_count += 1;
      if (selfOutcome === 'win' || selfOutcome === 'pso_win') archEntry.wins += 1;
      else if (selfOutcome === 'loss' || selfOutcome === 'pso_loss') archEntry.losses += 1;
      else archEntry.draws += 1;
      archEntry.rating_delta = roundRating2(archEntry.rating_delta + selfDelta);
      archEntry.rating_end = roundRating2(selfAfter);
    };

    recordSide(
      hState,
      m.home_team_id,
      true,
      m.away_team_id,
      aInfo,
      awayBefore,
      homeBefore,
      homeAfter,
      deltaHome,
      weHome,
      wHome,
      hProtected,
      hOutcome,
      hs,
      as,
      hp,
      ap
    );
    recordSide(
      aState,
      m.away_team_id,
      false,
      m.home_team_id,
      hInfo,
      homeBefore,
      awayBefore,
      awayAfter,
      deltaAway,
      weAway,
      wAway,
      aProtected,
      aOutcome,
      as,
      hs,
      ap,
      hp
    );
  };

  if (timelineMonths.length > 0) {
    const firstMonth = timelineMonths[0];
    const endMonth = timelineMonths[timelineMonths.length - 1];
    const matchesByMonth = new Map();
    const pendingMatches = [];
    for (const item of eligibleMatches) {
      // 当月 15 日之后的已完赛场次归入待发布的下一期 15 日快照，但仍实时计入当前积分与榜单
      if (item.monthKey && item.monthKey > endMonth) {
        pendingMatches.push(item);
        continue;
      }
      const bucket = item.monthKey && item.monthKey >= firstMonth ? item.monthKey : firstMonth;
      if (!matchesByMonth.has(bucket)) matchesByMonth.set(bucket, []);
      matchesByMonth.get(bucket).push(item);
    }
    for (const ym of timelineMonths) {
      const bucketMatches = matchesByMonth.get(ym) || [];
      for (const item of bucketMatches) {
        processEligibleMatch(item);
      }
      captureMonthlySnapshot(ym);
    }
    for (const item of pendingMatches) {
      processEligibleMatch(item);
    }
  } else {
    for (const item of eligibleMatches) {
      processEligibleMatch(item);
    }
  }

  for (const [tid, cState] of collegeStates.entries()) {
    const st = map.get(tid);
    if (!st) continue;
    st._exact_rating = cState.rating;
    st.ranking_points = roundRating2(cState.rating);
    st.ranking_peak = roundRating2(cState.peak);
    st.rated_matches_count = cState.ratedMatchesCount;
    st.latest_season_label = latestSeasonLabel;
    st.latest_season_delta =
      latestSeasonYear !== null ? roundRating2(cState.seasonDeltas.get(latestSeasonYear) || 0) : 0;
    st.ranking_ledger = cState.ledger.slice().reverse();
    st.ranking_breakdown = Array.from(cState.archiveMap.values()).reverse();
  }

  for (const st of map.values()) {
    // 历史成绩按赛事起止时间倒序排列（起止时间越近的排在最上方）
    st.history_results.sort((a, b) => {
      const endA = a.end_date || a.event_date || '';
      const endB = b.end_date || b.event_date || '';
      if (endA !== endB) return endB.localeCompare(endA);
      const startA = a.event_date || '';
      const startB = b.event_date || '';
      if (startA !== startB) return startB.localeCompare(startA);
      const yrA = a.academic_year || '';
      const yrB = b.academic_year || '';
      if (yrA !== yrB) return yrB.localeCompare(yrA);
      return b.archive_id - a.archive_id;
    });
  }

  // 3) 计算 XCR（交大足协书院排名）：仅面向「书院足球队」按 XJTUFA-SUM 实时积分与同分细则排序
  const latestH2H = latestSeasonYear !== null ? h2hBySeason.get(latestSeasonYear) : null;
  const collegeTeams = Array.from(map.values()).filter((st) => st.category === '书院足球队');
  const activeColleges = collegeTeams
    .filter((st) => st.rated_matches_count > 0)
    .sort((a, b) => {
      const diffExact = (b._exact_rating || XJTUFA_SUM_BASE_RATING) - (a._exact_rating || XJTUFA_SUM_BASE_RATING);
      if (Math.abs(diffExact) > 1e-9) return diffExact;
      const diffSeason = (b.latest_season_delta || 0) - (a.latest_season_delta || 0);
      if (Math.abs(diffSeason) > 1e-9) return diffSeason;
      if (latestH2H) {
        const h2hVal = latestH2H.get(`${b.id}:${a.id}`) || 0;
        if (h2hVal !== 0) return h2hVal;
      }
      return b.wins - a.wins || b.goal_diff - a.goal_diff || b.honors_count - a.honors_count || a.id - b.id;
    });

  activeColleges.forEach((st, idx) => {
    st.overall_rank = idx + 1;
    st.category_rank = idx + 1;
    st.category_teams_count = activeColleges.length;
  });

  // 未产生任何 XJTUFA-SUM 计分比赛的书院队保持 1200.0 基准分，暂不计入正式位次
  for (const st of collegeTeams) {
    if (st.rated_matches_count === 0) {
      st.overall_rank = 0;
      st.category_rank = 0;
      st.category_teams_count = activeColleges.length;
    }
    delete st._exact_rating;
  }

  // 计算每支书院队的月度排名历史及最高/最低/平均排名（按月统一快照统计）
  const monthlySeriesByTeamId = new Map();
  const monthlySeries = activeColleges.map((st) => {
    const ranks = timelineMonths.map((ym) => {
      const snap = monthlySnapshots.get(ym);
      const rec = snap && snap.get(st.id);
      return rec ? rec.rank : null;
    });
    const points = timelineMonths.map((ym) => {
      const snap = monthlySnapshots.get(ym);
      const rec = snap && snap.get(st.id);
      return rec ? rec.points : null;
    });
    const validRanks = ranks.filter((r) => r !== null && r > 0);
    if (!validRanks.length && st.category_rank > 0) validRanks.push(st.category_rank);
    if (validRanks.length) {
      st.highest_rank = Math.min(...validRanks);
      st.lowest_rank = Math.max(...validRanks);
      st.average_rank = roundRating1(validRanks.reduce((a, b) => a + b, 0) / validRanks.length);
    }
    const entry = {
      team_id: st.id,
      name: st.name,
      name_en: st.name_en || '',
      logo_url: st.logo_url || '',
      current_rank: st.category_rank,
      current_points: st.ranking_points,
      ranks,
      points,
    };
    monthlySeriesByTeamId.set(st.id, entry);
    return entry;
  });

  return {
    statsMap: map,
    monthlyHistory: {
      months: timelineMonths,
      dates: timelineDates,
      series: monthlySeries,
    },
    monthlySeriesByTeamId,
  };
}

function getAllTeamStatsMap() {
  return computeAllTeamStatsBundle().statsMap;
}

function getCollegeRankingsPageData() {
  const { statsMap, monthlyHistory, monthlySeriesByTeamId } = computeAllTeamStatsBundle();
  const collegeList = Array.from(statsMap.values())
    .filter((st) => st.category === '书院足球队')
    .sort((a, b) => {
      const aRanked = a.category_rank > 0 ? 1 : 0;
      const bRanked = b.category_rank > 0 ? 1 : 0;
      if (aRanked !== bRanked) return bRanked - aRanked;
      if (aRanked && bRanked) return a.category_rank - b.category_rank;
      return a.id - b.id;
    })
    .map((st) => {
      const matchOnlyLedger = (Array.isArray(st.ranking_ledger) ? st.ranking_ledger : []).filter(
        (e) => e && e.type === 'match'
      );
      // 最近赛果仅显示近 5 场已完赛计分比赛，按时间从左到右排列（最右侧为最新比赛）
      const recentMatches = matchOnlyLedger.slice(0, 5).reverse();
      const recentForm = matchOnlyLedger
        .slice(0, 5)
        .reverse()
        .map((m) => ({
          match_id: m.match_id,
          outcome: m.outcome,
          score_text: m.score_text,
          opponent_name: m.opponent_name,
        }));
      const seriesObj = monthlySeriesByTeamId.get(st.id) || null;
      return {
        id: st.id,
        name: st.name,
        name_en: st.name_en || '',
        logo_url: st.logo_url || '',
        category_rank: st.category_rank,
        ranking_points: st.ranking_points,
        ranking_peak: st.ranking_peak || XJTUFA_SUM_BASE_RATING,
        highest_rank: st.highest_rank || 0,
        lowest_rank: st.lowest_rank || 0,
        average_rank: st.average_rank || 0,
        rated_matches_count: st.rated_matches_count || 0,
        latest_season_delta: st.latest_season_delta || 0,
        played: st.played,
        wins: st.wins,
        draws: st.draws,
        losses: st.losses,
        recent_form: recentForm,
        recent_rated_matches: recentMatches,
        monthly_ranks: seriesObj ? seriesObj.ranks : [],
        monthly_points: seriesObj ? seriesObj.points : [],
      };
    });

  return {
    ranking_system: 'XCR',
    ranking_algorithm: 'XJTUFA-SUM',
    teams: collegeList,
    monthly_history: monthlyHistory,
  };
}

function getTeamRankingsList(category = '书院足球队') {
  const statsMap = getAllTeamStatsMap();
  const targetCat = !category || category === '全部' ? '书院足球队' : category;
  return Array.from(statsMap.values())
    .filter((st) => st.category === targetCat)
    .sort((a, b) => {
      const aRanked = a.category_rank > 0 ? 1 : 0;
      const bRanked = b.category_rank > 0 ? 1 : 0;
      if (aRanked !== bRanked) return bRanked - aRanked;
      if (aRanked && bRanked) return a.category_rank - b.category_rank;
      return a.id - b.id;
    })
    .map((st) => ({
      id: st.id,
      name: st.name,
      category: st.category,
      logo_url: st.logo_url,
      ranking_points: st.ranking_points,
      ranking_peak: st.ranking_peak || XJTUFA_SUM_BASE_RATING,
      rated_matches_count: st.rated_matches_count || 0,
      latest_season_delta: st.latest_season_delta || 0,
      overall_rank: st.overall_rank,
      category_rank: st.category_rank,
      honors_count: st.honors_count,
      played: st.played,
      wins: st.wins,
      win_rate: st.win_rate,
    }));
}


function simulateCollegeMatchXcr({
  homeTeamId,
  awayTeamId,
  eventType = '秋季联赛',
  stage = '小组赛',
  roundName = '',
  homeScore = 0,
  awayScore = 0,
  penaltyWinner = '',
} = {}) {
  const hid = Number(homeTeamId || 0);
  const aid = Number(awayTeamId || 0);
  if (!hid || !aid || hid === aid) {
    throw new Error('请选择两支不同的书院足球队');
  }
  const hs = Math.max(0, Math.min(99, parseInt(homeScore, 10) || 0));
  const as = Math.max(0, Math.min(99, parseInt(awayScore, 10) || 0));

  const pageData = getCollegeRankingsPageData();
  const collegeTeams = Array.isArray(pageData.teams) ? pageData.teams : [];
  const teamById = new Map(collegeTeams.map((t) => [Number(t.id), t]));
  const homeTeam = teamById.get(hid);
  const awayTeam = teamById.get(aid);
  if (!homeTeam || !awayTeam) {
    throw new Error('仅支持对「书院足球队」进行 XCR 积分试算');
  }

  const fakeArch = { event_type: String(eventType || '秋季联赛').trim() };
  const fakeMatch = {
    stage: String(stage || '小组赛').trim(),
    round_name: String(roundName || '').trim(),
  };
  const cfg = getXjtufaSumMatchConfig(fakeArch, fakeMatch, '');
  if (!cfg) {
    throw new Error('该赛事类型不计入 XCR 书院排名积分');
  }

  const isPso = hs === as && (penaltyWinner === 'home' || penaltyWinner === 'away');
  let wHome = 0.5;
  let wAway = 0.5;
  let outcomeLabel = '平局';
  if (isPso) {
    if (penaltyWinner === 'home') {
      wHome = 0.75;
      wAway = 0.5;
      outcomeLabel = '主队点球胜';
    } else {
      wHome = 0.5;
      wAway = 0.75;
      outcomeLabel = '客队点球胜';
    }
  } else if (hs > as) {
    wHome = 1.0;
    wAway = 0.0;
    outcomeLabel = '主队胜';
  } else if (hs < as) {
    wHome = 0.0;
    wAway = 1.0;
    outcomeLabel = '客队胜';
  }

  const gdMult = getXjtufaSumGdMultiplier(Math.abs(hs - as), isPso);
  const homeBefore = Number(homeTeam.ranking_points || XJTUFA_SUM_BASE_RATING);
  const awayBefore = Number(awayTeam.ranking_points || XJTUFA_SUM_BASE_RATING);
  const weHome = 1 / (Math.pow(10, -(homeBefore - awayBefore) / XJTUFA_SUM_SCALE) + 1);
  const weAway = 1 - weHome;

  const hDiff = wHome - weHome;
  const aDiff = wAway - weAway;
  const hProtected = Boolean(cfg.koProtected && hDiff < 0);
  const aProtected = Boolean(cfg.koProtected && aDiff < 0);
  const deltaHome = hProtected ? 0 : cfg.weight * gdMult * hDiff;
  const deltaAway = aProtected ? 0 : cfg.weight * gdMult * aDiff;
  const homeAfter = homeBefore + deltaHome;
  const awayAfter = awayBefore + deltaAway;

  // 演练最新排名（未进入榜单的书院以 1200 分计入比较）
  const simulatedBoard = collegeTeams
    .map((t) => {
      const tid = Number(t.id);
      let pts = Number(t.ranking_points || XJTUFA_SUM_BASE_RATING);
      let entered = Number(t.rated_matches_count || 0) > 0;
      if (tid === hid) { pts = homeAfter; entered = true; }
      if (tid === aid) { pts = awayAfter; entered = true; }
      return { id: tid, name: t.name, pts, entered };
    })
    .filter((x) => x.entered)
    .sort((a, b) => b.pts - a.pts || a.id - b.id);

  const afterRankMap = new Map();
  simulatedBoard.forEach((row, idx) => afterRankMap.set(row.id, idx + 1));

  const homeBeforeRank = Number(homeTeam.category_rank || 0);
  const awayBeforeRank = Number(awayTeam.category_rank || 0);
  const homeAfterRank = afterRankMap.get(hid) || 0;
  const awayAfterRank = afterRankMap.get(aid) || 0;

  return {
    algorithm: 'XJTUFA-SUM',
    event_type: fakeArch.event_type,
    stage: fakeMatch.stage,
    round_name: fakeMatch.round_name,
    weight: cfg.weight,
    tier_label: cfg.tierLabel,
    ko_protected: cfg.koProtected,
    gd_multiplier: gdMult,
    home_score: hs,
    away_score: as,
    is_pso: isPso,
    penalty_winner: isPso ? penaltyWinner : '',
    outcome_label: outcomeLabel,
    home: {
      id: hid,
      name: homeTeam.name,
      logo_url: homeTeam.logo_url || '',
      before_pts: roundRating2(homeBefore),
      delta: roundRating2(deltaHome),
      after_pts: roundRating2(homeAfter),
      expected_win: roundRating2(weHome * 100),
      before_rank: homeBeforeRank,
      after_rank: homeAfterRank,
      rank_delta: homeBeforeRank > 0 && homeAfterRank > 0 ? homeBeforeRank - homeAfterRank : 0,
      knockout_protected: hProtected,
    },
    away: {
      id: aid,
      name: awayTeam.name,
      logo_url: awayTeam.logo_url || '',
      before_pts: roundRating2(awayBefore),
      delta: roundRating2(deltaAway),
      after_pts: roundRating2(awayAfter),
      expected_win: roundRating2(weAway * 100),
      before_rank: awayBeforeRank,
      after_rank: awayAfterRank,
      rank_delta: awayBeforeRank > 0 && awayAfterRank > 0 ? awayBeforeRank - awayAfterRank : 0,
      knockout_protected: aProtected,
    },
  };
}

module.exports = {
  XJTUFA_SUM_BASE_RATING,
  XJTUFA_SUM_SCALE,
  XJTUFA_SUM_RETENTION,
  roundRating1,
  roundRating2,
  parseAcademicSeasonInfo,
  getXjtufaSumMatchConfig,
  getXjtufaSumGdMultiplier,
  getLatestPublishedReleaseMonthKey,
  getXjtufaReleaseMonthKey,
  buildConsecutiveMonths,
  computeAllTeamStatsBundle,
  getAllTeamStatsMap,
  getCollegeRankingsPageData,
  getTeamRankingsList,
  simulateCollegeMatchXcr,
};
