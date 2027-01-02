const {
  computeFairPlayPoints,
  formatChineseRankLabel,
  getTeamOutcome,
  isKnockoutMatch,
} = require('./common');

function sortGroupStandingsRows(rows, groupMatches) {
  if (!Array.isArray(rows) || rows.length <= 1) return rows || [];

  function sortFallback(list) {
    return [...list].sort(
      (a, b) =>
        b.goal_diff - a.goal_diff ||
        b.goals_for - a.goals_for ||
        (b.fair_play_points || 0) - (a.fair_play_points || 0) ||
        String(a.team_name || '').localeCompare(String(b.team_name || ''), 'zh-CN')
    );
  }

  function resolveTiedGroup(subset) {
    if (subset.length <= 1) return subset;
    const idSet = new Set(subset.map((r) => r.team_id));
    const h2h = new Map();
    for (const r of subset) {
      h2h.set(r.team_id, { pts: 0, gf: 0, ga: 0, gd: 0 });
    }
    let h2hPlayed = 0;
    for (const m of groupMatches) {
      if (m.status !== 'completed') continue;
      if (!idSet.has(m.home_team_id) || !idSet.has(m.away_team_id)) continue;
      h2hPlayed += 1;
      const hs = Number(m.home_score || 0);
      const as = Number(m.away_score || 0);
      const hRec = h2h.get(m.home_team_id);
      const aRec = h2h.get(m.away_team_id);
      hRec.gf += hs;
      hRec.ga += as;
      aRec.gf += as;
      aRec.ga += hs;
      if (hs > as) hRec.pts += 3;
      else if (hs < as) aRec.pts += 3;
      else {
        hRec.pts += 1;
        aRec.pts += 1;
      }
    }
    if (h2hPlayed === 0) return sortFallback(subset);

    for (const rec of h2h.values()) rec.gd = rec.gf - rec.ga;

    const ordered = [...subset].sort((a, b) => {
      const ha = h2h.get(a.team_id);
      const hb = h2h.get(b.team_id);
      return hb.pts - ha.pts || hb.gd - ha.gd || hb.gf - ha.gf;
    });

    // 按相互交锋三项指标分桶
    const buckets = [];
    for (const r of ordered) {
      const hr = h2h.get(r.team_id);
      const key = `${hr.pts}|${hr.gd}|${hr.gf}`;
      const last = buckets[buckets.length - 1];
      if (last && last.key === key) last.items.push(r);
      else buckets.push({ key, items: [r] });
    }

    if (buckets.length === 1) {
      // 相互交锋完全相同，按组内净胜球 -> 进球数 -> 公平竞赛积分排序
      return sortFallback(subset);
    }

    // 相互交锋已区分出部分球队，对仍同分的子桶递归应用规则
    const result = [];
    for (const b of buckets) {
      if (b.items.length === 1) result.push(b.items[0]);
      else result.push(...resolveTiedGroup(b.items));
    }
    return result;
  }

  // 先按小组总积分分桶
  const byPts = [...rows].sort((a, b) => b.points - a.points);
  const ptsBuckets = [];
  for (const r of byPts) {
    const last = ptsBuckets[ptsBuckets.length - 1];
    if (last && last.points === r.points) last.items.push(r);
    else ptsBuckets.push({ points: r.points, items: [r] });
  }

  const finalRows = [];
  for (const b of ptsBuckets) {
    if (b.items.length === 1) finalRows.push(b.items[0]);
    else finalRows.push(...resolveTiedGroup(b.items));
  }
  return finalRows;
}

// 统一计算单届赛事的完整球队名次（冠军、亚军、季军、第四名、第五名...）
// 小组赛未晋级及同淘汰轮次出局球队严格按：场均积分 -> 净胜球 -> 进球数 -> 公平竞赛积分 排序
function computeArchiveFinalStandings(archRow, enrolledTeams, matches, knockoutRawObj, teamBasicMap, cardEventsByTeam) {
  const completedMatches = (matches || []).filter((m) => m.status === 'completed');
  const hasPodium = Boolean(
    archRow && (archRow.champion_team_id || archRow.runner_up_team_id || archRow.third_place_team_id)
  );
  if (!hasPodium && completedMatches.length === 0) {
    return [];
  }

  const teamStats = new Map();
  const groupNameByTeam = new Map();
  for (const t of enrolledTeams || []) {
    const tid = Number(t.team_id);
    if (t.group_name) groupNameByTeam.set(tid, t.group_name);
    teamStats.set(tid, {
      team_id: tid,
      team_name: t.name || '',
      team_logo: t.logo_url || '',
      group_name: t.group_name || '',
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      points: 0,
      goals_for: 0,
      goals_against: 0,
      goal_diff: 0,
      avg_points: 0,
      fair_play_points: 0,
      best_ko_depth: 0,
    });
  }

  const ensureTeam = (tid, fallbackName = '', fallbackLogo = '') => {
    const id = Number(tid);
    if (!id) return null;
    if (!teamStats.has(id)) {
      const info = teamBasicMap && teamBasicMap.get(id);
      teamStats.set(id, {
        team_id: id,
        team_name: (info && info.name) || fallbackName || '待定球队',
        team_logo: (info && info.logo_url) || fallbackLogo || '',
        group_name: groupNameByTeam.get(id) || '',
        played: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        points: 0,
        goals_for: 0,
        goals_against: 0,
        goal_diff: 0,
        avg_points: 0,
        fair_play_points: 0,
        best_ko_depth: 0,
      });
    }
    return teamStats.get(id);
  };

  if (archRow) {
    if (archRow.champion_team_id) ensureTeam(archRow.champion_team_id);
    if (archRow.runner_up_team_id) ensureTeam(archRow.runner_up_team_id);
    if (archRow.third_place_team_id) ensureTeam(archRow.third_place_team_id);
  }

  // 解析淘汰赛对阵图槽位绑定（若配置了淘汰赛对阵图，可精准识别决赛/季军赛/半决赛/八强等轮次）
  const slotByMatchId = new Map();
  const koSlots = knockoutRawObj && knockoutRawObj.slots && typeof knockoutRawObj.slots === 'object' ? knockoutRawObj.slots : {};
  for (const [slotId, val] of Object.entries(koSlots)) {
    if (val && val.match_id) slotByMatchId.set(Number(val.match_id), slotId);
  }

  const getMatchKoDepth = (m) => {
    const sid = slotByMatchId.get(Number(m.id)) || '';
    if (sid === 'S-F-1' || sid === 'GF-1' || sid === 'GF-2') return 5;
    if (sid === 'S-3RD') return 4.5;
    if (sid.startsWith('S-SF-') || sid === 'W-F-1' || sid === 'L-F-1') return 4;
    if (sid.startsWith('S-QF-') || sid.startsWith('W-R2-') || sid.startsWith('L-R3-') || sid.startsWith('L-R2-')) return 3;
    if (sid.startsWith('S-R16-') || sid.startsWith('W-R1-') || sid.startsWith('L-R1-')) return 2;

    if (!isKnockoutMatch(m)) return 0;
    const rn = String(m.round_name || '');
    if (/(季军|三四名|三、四名)/.test(rn)) return 4.5;
    if (/决赛/.test(rn) && !/(半决|1\/[48]|四分之一|八分之一|胜者组|败者组)/.test(rn)) return 5;
    if (/(半决|四强|1\/2|胜者组.*决赛|败者组.*决赛)/.test(rn)) return 4;
    if (/(八强|1\/4|四分之一)/.test(rn)) return 3;
    if (/(十六强|1\/8|八分之一)/.test(rn)) return 2;
    return 1;
  };

  let finalMatch = null;
  let thirdPlaceMatch = null;

  for (const m of completedMatches) {
    const h = ensureTeam(m.home_team_id, m.home_team_name, m.home_team_logo);
    const a = ensureTeam(m.away_team_id, m.away_team_name, m.away_team_logo);
    if (!h || !a) continue;

    const hs = Number(m.home_score || 0);
    const as = Number(m.away_score || 0);
    const depth = getMatchKoDepth(m);
    if (depth === 5) finalMatch = m;
    if (depth === 4.5) thirdPlaceMatch = m;

    h.played += 1;
    a.played += 1;
    h.goals_for += hs;
    h.goals_against += as;
    a.goals_for += as;
    a.goals_against += hs;
    if (depth > h.best_ko_depth) h.best_ko_depth = depth;
    if (depth > a.best_ko_depth) a.best_ko_depth = depth;

    const res = getTeamOutcome(hs, as, m.home_penalty_score, m.away_penalty_score);
    if (res === 'win') {
      h.wins += 1;
      h.points += 3;
      a.losses += 1;
    } else if (res === 'loss') {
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

  for (const st of teamStats.values()) {
    st.goal_diff = st.goals_for - st.goals_against;
    st.avg_points = st.played > 0 ? Math.round((st.points / st.played) * 100) / 100 : 0;
    const evList = (cardEventsByTeam && cardEventsByTeam.get(st.team_id)) || [];
    st.fair_play_points = computeFairPlayPoints(evList);
  }

  const getWinnerLoser = (m) => {
    if (!m || m.status !== 'completed') return { winner: null, loser: null };
    const res = getTeamOutcome(Number(m.home_score || 0), Number(m.away_score || 0), m.home_penalty_score, m.away_penalty_score);
    if (res === 'win') return { winner: Number(m.home_team_id), loser: Number(m.away_team_id) };
    if (res === 'loss') return { winner: Number(m.away_team_id), loser: Number(m.home_team_id) };
    return { winner: null, loser: null };
  };

  const finalWL = getWinnerLoser(finalMatch);
  const thirdWL = getWinnerLoser(thirdPlaceMatch);

  const placedIds = new Set();
  const ordered = [];
  const pushPlaced = (tid, stageLabel) => {
    const id = Number(tid || 0);
    if (!id || placedIds.has(id) || !teamStats.has(id)) return;
    placedIds.add(id);
    ordered.push({ ...teamStats.get(id), stage_label: stageLabel });
  };

  pushPlaced((archRow && archRow.champion_team_id) || finalWL.winner, '冠军');
  pushPlaced((archRow && archRow.runner_up_team_id) || finalWL.loser, '亚军');
  pushPlaced((archRow && archRow.third_place_team_id) || thirdWL.winner, '季军');
  if (thirdWL.loser && !placedIds.has(thirdWL.loser)) {
    pushPlaced(thirdWL.loser, '殿军');
  }

  const remaining = Array.from(teamStats.values()).filter((st) => !placedIds.has(st.team_id));
  const depthStageLabel = (d, played) => {
    if (d >= 4) return '四强';
    if (d >= 3) return '八强';
    if (d >= 2) return '十六强';
    if (d >= 1) return '淘汰赛';
    return played > 0 ? '小组赛' : '参赛';
  };

  // 同层级（含所有小组赛未晋级球队）严格按：场均积分 -> 净胜球 -> 进球数 -> 公平竞赛积分 排序
  remaining.sort((a, b) => {
    const tierA = a.best_ko_depth >= 4 ? 4 : a.best_ko_depth >= 3 ? 3 : a.best_ko_depth >= 2 ? 2 : a.best_ko_depth >= 1 ? 1 : 0;
    const tierB = b.best_ko_depth >= 4 ? 4 : b.best_ko_depth >= 3 ? 3 : b.best_ko_depth >= 2 ? 2 : b.best_ko_depth >= 1 ? 1 : 0;
    if (tierB !== tierA) return tierB - tierA;
    // 有完赛记录的球队排在尚未出战球队前
    if ((b.played > 0 ? 1 : 0) !== (a.played > 0 ? 1 : 0)) return (b.played > 0 ? 1 : 0) - (a.played > 0 ? 1 : 0);
    const avgA = a.played > 0 ? a.points / a.played : -1;
    const avgB = b.played > 0 ? b.points / b.played : -1;
    if (Math.abs(avgB - avgA) > 1e-6) return avgB - avgA;
    if (b.goal_diff !== a.goal_diff) return b.goal_diff - a.goal_diff;
    if (b.goals_for !== a.goals_for) return b.goals_for - a.goals_for;
    if (b.fair_play_points !== a.fair_play_points) return b.fair_play_points - a.fair_play_points;
    return String(a.team_name || '').localeCompare(String(b.team_name || ''), 'zh-CN');
  });

  for (const st of remaining) {
    ordered.push({ ...st, stage_label: depthStageLabel(st.best_ko_depth, st.played) });
  }

  return ordered.map((row, idx) => {
    const rank = idx + 1;
    let stageLbl = row.stage_label;
    if (rank === 4 && stageLbl === '四强') stageLbl = '殿军';
    return {
      rank,
      rank_label: formatChineseRankLabel(rank),
      stage_label: stageLbl,
      team_id: row.team_id,
      team_name: row.team_name,
      team_logo: row.team_logo,
      group_name: row.group_name,
      played: row.played,
      wins: row.wins,
      draws: row.draws,
      losses: row.losses,
      points: row.points,
      avg_points: row.avg_points,
      goals_for: row.goals_for,
      goals_against: row.goals_against,
      goal_diff: row.goal_diff,
      fair_play_points: row.fair_play_points,
    };
  });
}


module.exports = {
  sortGroupStandingsRows,
  computeArchiveFinalStandings,
};
