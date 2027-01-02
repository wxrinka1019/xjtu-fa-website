const db = require('../../db/database');
const { getTeamOutcome, normalizeMatchTimeSortKey, parseHometownTeamIds } = require('./common');
const { getAllTeamStatsMap } = require('./xcr');
const { getAllPlayerStatsMap } = require('./entities');

/* ==================== 历史纪录统计引擎（v3.0.1） ==================== */
// 严守全站隐私隔离：绝不输出 student_id、class_name、contact 等任何隐私字段

function getRecordsCenterData({ eventType = '全部' } = {}) {
  const typeFilter = String(eventType || '全部').trim() || '全部';

  const allArchives = db.all(
    `SELECT id, title, academic_year, event_type, event_status, event_date, end_date,
            champion_team_id, runner_up_team_id, third_place_team_id,
            golden_boot_player_id, golden_boot_team_id, fmvp_player_id, fmvp_team_id
     FROM archives
     ORDER BY academic_year DESC, event_date DESC, id DESC`
  );
  const eventTypes = Array.from(
    new Set(allArchives.map((a) => String(a.event_type || '').trim()).filter(Boolean))
  );

  const archives =
    typeFilter === '全部'
      ? allArchives
      : allArchives.filter((a) => String(a.event_type || '').trim() === typeFilter);
  const archIdSet = new Set(archives.map((a) => Number(a.id)));
  const archMap = new Map(archives.map((a) => [Number(a.id), a]));

  const teams = db.all('SELECT id, name, category, logo_url FROM teams');
  const teamMap = new Map(teams.map((t) => [Number(t.id), t]));
  const players = db.all('SELECT id, name, photo_url, jersey_number, career_status, is_special_athlete, college_team_id, hometown_team_id, hometown_team_ids_json FROM players');
  const playerMap = new Map(players.map((p) => [Number(p.id), p]));

  const pickTeamBrief = (tid) => {
    const t = teamMap.get(Number(tid || 0));
    if (!t) return null;
    return { id: Number(t.id), name: t.name || '', logo_url: t.logo_url || '', category: t.category || '' };
  };
  const pickPlayerBrief = (pid, tidFallback = 0) => {
    const p = playerMap.get(Number(pid || 0));
    if (!p) return null;
    const tId = Number(tidFallback || p.college_team_id || parseHometownTeamIds(p)[0] || 0);
    const t = teamMap.get(tId) || null;
    return {
      id: Number(p.id),
      name: p.name || '',
      photo_url: p.photo_url || '',
      jersey_number: p.jersey_number || '',
      career_status: p.career_status || '现役',
      is_special_athlete: Number(p.is_special_athlete) === 1,
      team_id: t ? Number(t.id) : null,
      team_name: t ? t.name : '',
      team_logo: t ? t.logo_url || '' : '',
    };
  };

  // 1) 历届冠军墙
  const championsWall = [];
  for (const a of archives) {
    const hasAny =
      a.champion_team_id ||
      a.runner_up_team_id ||
      a.third_place_team_id ||
      a.golden_boot_player_id ||
      a.fmvp_player_id;
    if (!hasAny) continue;

    championsWall.push({
      archive_id: Number(a.id),
      title: a.title || '',
      academic_year: a.academic_year || '',
      event_type: a.event_type || '',
      event_date: a.event_date || '',
      champion: pickTeamBrief(a.champion_team_id),
      runner_up: pickTeamBrief(a.runner_up_team_id),
      third_place: pickTeamBrief(a.third_place_team_id),
      golden_boot: pickPlayerBrief(a.golden_boot_player_id, a.golden_boot_team_id),
      fmvp: pickPlayerBrief(a.fmvp_player_id, a.fmvp_team_id),
    });
  }

  // 2) 读取所选赛事类型的全部已完赛比赛与赛况事件
  const allCompletedMatches = db
    .all(
      `SELECT id, archive_id, match_no, stage, round_name, match_time, venue,
              home_team_id, away_team_id, home_score, away_score,
              home_penalty_score, away_penalty_score, status
       FROM matches
       WHERE status = 'completed'`
    )
    .filter((m) => archIdSet.has(Number(m.archive_id)));

  const matchById = new Map(allCompletedMatches.map((m) => [Number(m.id), m]));
  const matchIds = allCompletedMatches.map((m) => Number(m.id));
  const events = matchIds.length
    ? db.all(
        `SELECT match_id, team_id, event_type, player_id, related_player_id
         FROM match_events
         WHERE match_id IN (${matchIds.map(() => '?').join(', ')})`,
        matchIds
      )
    : [];
  const lineups = matchIds.length
    ? db.all(
        `SELECT match_id, team_id, player_id
         FROM match_lineups
         WHERE match_id IN (${matchIds.map(() => '?').join(', ')})`,
        matchIds
      )
    : [];

  // 统计球员总榜、单届最高、单场最高、队史射手王
  const pGoals = new Map(); // pid -> { goals, pen, starts, appSet, teamId }
  const ensureP = (pid) => {
    const id = Number(pid || 0);
    if (!id || !playerMap.has(id)) return null;
    if (!pGoals.has(id)) {
      pGoals.set(id, { goals: 0, pen: 0, starts: 0, appSet: new Set(), teamId: 0 });
    }
    return pGoals.get(id);
  };
  const tourScorerMap = new Map(); // archId:pid -> { archId, pid, tid, goals, pen }
  const matchScorerMap = new Map(); // matchId:pid -> { matchId, pid, tid, goals, pen }
  const clubScorerMap = new Map(); // tid:pid -> { tid, pid, goals, pen }

  for (const lu of lineups) {
    const rec = ensureP(lu.player_id);
    if (rec) {
      rec.starts += 1;
      rec.appSet.add(Number(lu.match_id));
      if (!rec.teamId) rec.teamId = Number(lu.team_id || 0);
    }
  }

  for (const ev of events) {
    const mid = Number(ev.match_id);
    const m = matchById.get(mid);
    if (!m) continue;
    const aid = Number(m.archive_id);
    const tid = Number(ev.team_id || 0);

    if (ev.player_id) {
      const pr = ensureP(ev.player_id);
      if (pr) {
        pr.appSet.add(mid);
        if (!pr.teamId) pr.teamId = tid;
      }
    }
    if (ev.event_type === 'substitution' && ev.related_player_id) {
      const sr = ensureP(ev.related_player_id);
      if (sr) {
        sr.appSet.add(mid);
        if (!sr.teamId) sr.teamId = tid;
      }
    }

    if (ev.event_type === 'goal' || ev.event_type === 'penalty_goal') {
      const pid = Number(ev.player_id || 0);
      const isPen = ev.event_type === 'penalty_goal';
      if (pid && playerMap.has(pid)) {
        const pr = ensureP(pid);
        pr.goals += 1;
        if (isPen) pr.pen += 1;

        const tKey = `${aid}:${pid}`;
        if (!tourScorerMap.has(tKey)) tourScorerMap.set(tKey, { archId: aid, pid, tid, goals: 0, pen: 0 });
        const tr = tourScorerMap.get(tKey);
        tr.goals += 1;
        if (isPen) tr.pen += 1;

        const mKey = `${mid}:${pid}`;
        if (!matchScorerMap.has(mKey)) matchScorerMap.set(mKey, { matchId: mid, pid, tid, goals: 0, pen: 0 });
        const mr = matchScorerMap.get(mKey);
        mr.goals += 1;
        if (isPen) mr.pen += 1;

        if (tid && teamMap.has(tid)) {
          const cKey = `${tid}:${pid}`;
          if (!clubScorerMap.has(cKey)) clubScorerMap.set(cKey, { tid, pid, goals: 0, pen: 0 });
          const cr = clubScorerMap.get(cKey);
          cr.goals += 1;
          if (isPen) cr.pen += 1;
        }
      }
      if (ev.related_player_id) {
        const ar = ensureP(ev.related_player_id);
        if (ar) {
          ar.appSet.add(mid);
          if (!ar.teamId) ar.teamId = tid;
        }
      }
    }
  }

  // 全量榜单（不设截断上限，供二级完整榜单页面查看全部）
  let allTimeScorers = [];
  let allTimeAppearances = [];

  if (typeFilter === '全部') {
    const pStatsMap = getAllPlayerStatsMap();
    const enrichedPlayers = players.map((p) => {
      const pid = Number(p.id);
      const st = pStatsMap.get(pid) || { goals: 0, penalty_goals: 0, appearances: 0, starts: 0 };
      const pb = pickPlayerBrief(pid, p.college_team_id || 0);
      return {
        ...pb,
        goals: st.goals || 0,
        penalty_goals: st.penalty_goals || 0,
        appearances: st.appearances || 0,
        starts: st.starts || 0,
      };
    });
    allTimeScorers = enrichedPlayers
      .filter((p) => p.goals > 0)
      .sort((a, b) => b.goals - a.goals || a.penalty_goals - b.penalty_goals || a.id - b.id);
    allTimeAppearances = enrichedPlayers
      .filter((p) => p.appearances > 0 || p.starts > 0)
      .sort((a, b) => b.appearances - a.appearances || b.starts - a.starts || b.goals - a.goals || a.id - b.id);
  } else {
    const rows = Array.from(pGoals.entries()).map(([pid, st]) => {
      const pb = pickPlayerBrief(pid, st.teamId);
      return {
        ...pb,
        goals: st.goals,
        penalty_goals: st.pen,
        appearances: st.appSet.size,
        starts: st.starts,
      };
    });
    allTimeScorers = [...rows]
      .filter((p) => p.goals > 0)
      .sort((a, b) => b.goals - a.goals || a.penalty_goals - b.penalty_goals || a.id - b.id);
    allTimeAppearances = [...rows]
      .filter((p) => p.appearances > 0)
      .sort((a, b) => b.appearances - a.appearances || b.starts - a.starts || b.goals - a.goals || a.id - b.id);
  }

  const singleTournamentGoals = Array.from(tourScorerMap.values())
    .sort((a, b) => b.goals - a.goals || a.pen - b.pen || a.pid - b.pid)
    .map((r) => {
      const a = archMap.get(r.archId);
      return {
        player: pickPlayerBrief(r.pid, r.tid),
        archive_id: r.archId,
        archive_title: a ? a.title : '',
        academic_year: a ? a.academic_year : '',
        goals: r.goals,
        penalty_goals: r.pen,
      };
    });

  const singleMatchGoals = Array.from(matchScorerMap.values())
    .filter((r) => r.goals >= 2)
    .sort((a, b) => b.goals - a.goals || a.pen - b.pen || b.matchId - a.matchId)
    .map((r) => {
      const m = matchById.get(r.matchId);
      const a = m ? archMap.get(Number(m.archive_id)) : null;
      const ht = m ? pickTeamBrief(m.home_team_id) : null;
      const at = m ? pickTeamBrief(m.away_team_id) : null;
      return {
        player: pickPlayerBrief(r.pid, r.tid),
        match_id: r.matchId,
        archive_title: a ? a.title : '',
        match_time: m ? m.match_time : '',
        matchup: `${ht ? ht.name : '主队'} ${m.home_score ?? 0}:${m.away_score ?? 0} ${at ? at.name : '客队'}`,
        goals: r.goals,
        penalty_goals: r.pen,
      };
    });

  // 3) 书院历史纪录（历史最高积分、队史射手王、最长连胜、最长不败、单场最大分差、单场进球最多）
  const sortedMatchesChrono = [...allCompletedMatches].sort((a, b) => {
    const ka = normalizeMatchTimeSortKey(a.match_time) || '9999-99-99 00:00';
    const kb = normalizeMatchTimeSortKey(b.match_time) || '9999-99-99 00:00';
    if (ka !== kb) return ka.localeCompare(kb);
    return Number(a.id) - Number(b.id);
  });

  const streakByTeam = new Map();
  const ensureStreak = (tid) => {
    const id = Number(tid || 0);
    if (!id || !teamMap.has(id)) return null;
    if (!streakByTeam.has(id)) {
      streakByTeam.set(id, {
        curWin: 0,
        maxWin: 0,
        curUnbeaten: 0,
        maxUnbeaten: 0,
        matches: 0,
      });
    }
    return streakByTeam.get(id);
  };

  const marginCandidates = [];
  const totalGoalCandidates = [];
  for (const m of sortedMatchesChrono) {
    const hs = Number(m.home_score ?? 0);
    const as = Number(m.away_score ?? 0);
    const ht = ensureStreak(m.home_team_id);
    const at = ensureStreak(m.away_team_id);
    const outcome = getTeamOutcome(hs, as, m.home_penalty_score, m.away_penalty_score);

    const stepTeam = (rec, isWin, isLoss) => {
      if (!rec) return;
      rec.matches += 1;
      if (isWin) {
        rec.curWin += 1;
        if (rec.curWin > rec.maxWin) rec.maxWin = rec.curWin;
      } else {
        rec.curWin = 0;
      }
      if (!isLoss) {
        rec.curUnbeaten += 1;
        if (rec.curUnbeaten > rec.maxUnbeaten) rec.maxUnbeaten = rec.curUnbeaten;
      } else {
        rec.curUnbeaten = 0;
      }
    };
    stepTeam(ht, hs > as, outcome === 'loss');
    stepTeam(at, as > hs, outcome === 'win');

    const gd = Math.abs(hs - as);
    const totalGoals = hs + as;
    const a = archMap.get(Number(m.archive_id));
    const hBrief = pickTeamBrief(m.home_team_id);
    const aBrief = pickTeamBrief(m.away_team_id);
    const matchEntry = {
      match_id: Number(m.id),
      archive_title: a ? a.title : '',
      academic_year: a ? a.academic_year : '',
      round_name: m.round_name || m.stage || '',
      match_time: m.match_time || '',
      home: hBrief,
      away: aBrief,
      home_score: hs,
      away_score: as,
      goal_diff: gd,
      total_goals: totalGoals,
    };

    if (gd >= 1) marginCandidates.push(matchEntry);
    if (totalGoals > 0) totalGoalCandidates.push(matchEntry);
  }

  const longestWinStreak = Array.from(streakByTeam.entries())
    .map(([tid, st]) => ({ team: pickTeamBrief(tid), streak: st.maxWin, matches: st.matches }))
    .filter((x) => x.team && x.streak >= 2)
    .sort((a, b) => b.streak - a.streak || b.matches - a.matches || a.team.id - b.team.id)
    .slice(0, 15);

  const longestUnbeatenStreak = Array.from(streakByTeam.entries())
    .map(([tid, st]) => ({ team: pickTeamBrief(tid), streak: st.maxUnbeaten, matches: st.matches }))
    .filter((x) => x.team && x.streak >= 2)
    .sort((a, b) => b.streak - a.streak || b.matches - a.matches || a.team.id - b.team.id)
    .slice(0, 15);

  const biggestMargins = marginCandidates
    .sort((a, b) => b.goal_diff - a.goal_diff || b.total_goals - a.total_goals || b.match_id - a.match_id);

  const highestScoringMatches = totalGoalCandidates
    .sort((a, b) => b.total_goals - a.total_goals || b.goal_diff - a.goal_diff || b.match_id - a.match_id);

  const bestScorerByClub = new Map();
  for (const cr of clubScorerMap.values()) {
    const prev = bestScorerByClub.get(cr.tid);
    if (!prev || cr.goals > prev.goals || (cr.goals === prev.goals && cr.pen < prev.pen)) {
      bestScorerByClub.set(cr.tid, cr);
    }
  }
  const clubTopScorers = Array.from(bestScorerByClub.values())
    .sort((a, b) => b.goals - a.goals || a.tid - b.tid)
    .map((cr) => ({
      team: pickTeamBrief(cr.tid),
      player: pickPlayerBrief(cr.pid, cr.tid),
      goals: cr.goals,
      penalty_goals: cr.pen,
    }))
    .filter((x) => x.team && x.player);

  const statsMap = getAllTeamStatsMap();
  const peakXcr = Array.from(statsMap.values())
    .filter((st) => st.category === '书院足球队' && Number(st.rated_matches_count || 0) > 0)
    .map((st) => ({
      team: pickTeamBrief(st.id),
      peak_points: Number((st.ranking_peak || st.ranking_points || 1200).toFixed(2)),
      current_points: Number((st.ranking_points || 1200).toFixed(2)),
      category_rank: st.category_rank || 0,
    }))
    .sort((a, b) => b.peak_points - a.peak_points || b.current_points - a.current_points)
    .slice(0, 15);

  return {
    event_type: typeFilter,
    event_types: eventTypes,
    champions_wall: championsWall,
    all_time_scorers: allTimeScorers,
    all_time_appearances: allTimeAppearances,
    single_tournament_goals: singleTournamentGoals,
    single_match_goals: singleMatchGoals,
    team_records: {
      peak_xcr: peakXcr,
      longest_win_streak: longestWinStreak,
      longest_unbeaten_streak: longestUnbeatenStreak,
      biggest_margins: biggestMargins,
      highest_scoring_matches: highestScoringMatches,
      club_top_scorers: clubTopScorers,
    },
  };
}

module.exports = {
  getRecordsCenterData,
};
