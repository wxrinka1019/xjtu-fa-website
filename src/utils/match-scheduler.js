const db = require('../db/database');

/* ==================== 1. 分组自然排序 ==================== */
function compareGroupNames(a, b) {
  const ga = String(a || '').trim();
  const gb = String(b || '').trim();
  const isEmptyA = !ga || ga === '未分组';
  const isEmptyB = !gb || gb === '未分组';
  if (isEmptyA !== isEmptyB) return isEmptyA ? 1 : -1;
  if (ga === gb) return 0;

  const parse = (s) => {
    const mLetter = s.match(/^([A-Za-z]+)组?$/);
    if (mLetter) return { kind: 0, val: mLetter[1].toUpperCase(), raw: s };
    const mNum = s.match(/^第?(\d+)组?$/);
    if (mNum) return { kind: 1, val: parseInt(mNum[1], 10), raw: s };
    return { kind: 2, val: s, raw: s };
  };
  const pa = parse(ga);
  const pb = parse(gb);
  if (pa.kind !== pb.kind) return pa.kind - pb.kind;
  if (pa.kind === 1) return pa.val - pb.val;
  if (pa.val < pb.val) return -1;
  if (pa.val > pb.val) return 1;
  return pa.raw.localeCompare(pb.raw, 'zh-Hans-CN');
}

/* ==================== 2. 日期时间解析与星期筛选 ==================== */
const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function parseDateOnly(raw) {
  const s = String(raw || '').trim();
  const m = s.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (!m) return null;
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const d = parseInt(m[3], 10);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return {
    y,
    mo,
    d,
    dateStr: `${y}-${pad(mo)}-${pad(d)}`,
    weekday: dt.getUTCDay(), // 0=周日, 1=周一 ... 6=周六
    utcMs: dt.getTime(),
  };
}

function parseMatchTimeInfo(rawTime) {
  const s = String(rawTime || '').trim();
  if (!s) return { dateStr: '', minutesOfDay: null, epochMs: null, weekday: null };
  const dp = parseDateOnly(s);
  if (!dp) return { dateStr: '', minutesOfDay: null, epochMs: null, weekday: null };
  const tm = s.match(/(\d{1,2}):(\d{2})/);
  if (!tm) {
    return { dateStr: dp.dateStr, minutesOfDay: null, epochMs: null, weekday: dp.weekday };
  }
  const hh = parseInt(tm[1], 10);
  const mm = parseInt(tm[2], 10);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return { dateStr: dp.dateStr, minutesOfDay: null, epochMs: null, weekday: dp.weekday };
  }
  const minutesOfDay = hh * 60 + mm;
  const epochMs = Date.UTC(dp.y, dp.mo - 1, dp.d, hh - 8, mm, 0);
  return { dateStr: dp.dateStr, minutesOfDay, epochMs, weekday: dp.weekday };
}

function normalizeAllowedWeekdays(allowedWeekdays) {
  if (allowedWeekdays === undefined || allowedWeekdays === null) {
    return { error: '', set: new Set([0, 1, 2, 3, 4, 5, 6]) };
  }
  if (!Array.isArray(allowedWeekdays)) {
    return { error: '', set: new Set([0, 1, 2, 3, 4, 5, 6]) };
  }
  const allowedSet = new Set(
    allowedWeekdays.map((w) => Number(w)).filter((w) => Number.isInteger(w) && w >= 0 && w <= 6)
  );
  if (!allowedSet.size) {
    return { error: '请至少选择一个可比赛的星期', set: null };
  }
  return { error: '', set: allowedSet };
}

function buildAvailableDates(startDateStr, endDateStr, allowedWeekdays) {
  const s = parseDateOnly(startDateStr);
  const e = parseDateOnly(endDateStr);
  if (!s || !e) return { error: '请填写有效的起止日期（YYYY-MM-DD）', dates: [] };
  if (s.utcMs > e.utcMs) return { error: '开始日期不能晚于结束日期', dates: [] };
  const spanDays = Math.round((e.utcMs - s.utcMs) / 86400000);
  if (spanDays > 366) return { error: '比赛起止日期跨度不能超过 366 天', dates: [] };

  const wdRes = normalizeAllowedWeekdays(allowedWeekdays);
  if (wdRes.error) return { error: wdRes.error, dates: [] };
  const allowedSet = wdRes.set;

  const pad = (n) => String(n).padStart(2, '0');
  const dates = [];
  for (let ms = s.utcMs; ms <= e.utcMs; ms += 86400000) {
    const dt = new Date(ms);
    const wd = dt.getUTCDay();
    if (!allowedSet.has(wd)) continue;
    const dateStr = `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
    dates.push({ dateStr, weekday: wd, weekdayLabel: WEEKDAY_LABELS[wd] });
  }
  return { error: '', dates };
}

function buildAvailableDatesFromStart(startDateStr, allowedWeekdays, targetCount, maxSpanDays = 1095) {
  const s = parseDateOnly(startDateStr);
  if (!s) return { error: '请填写有效的起始日期（YYYY-MM-DD）', dates: [] };

  const wdRes = normalizeAllowedWeekdays(allowedWeekdays);
  if (wdRes.error) return { error: wdRes.error, dates: [] };
  const allowedSet = wdRes.set;

  const need = Math.max(1, Number(targetCount) || 1);
  const pad = (n) => String(n).padStart(2, '0');
  const dates = [];
  for (let dayOffset = 0; dayOffset <= maxSpanDays && dates.length < need; dayOffset++) {
    const dt = new Date(s.utcMs + dayOffset * 86400000);
    const wd = dt.getUTCDay();
    if (!allowedSet.has(wd)) continue;
    const dateStr = `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
    dates.push({ dateStr, weekday: wd, weekdayLabel: WEEKDAY_LABELS[wd] });
  }
  return { error: '', dates };
}

/* ==================== 3. 跨赛事排班冲突检测 ==================== */
function timesConflict(infoA, infoB, windowMinutes) {
  if (!infoA.dateStr || !infoB.dateStr) return false;
  if (infoA.epochMs !== null && infoB.epochMs !== null) {
    return Math.abs(infoA.epochMs - infoB.epochMs) < windowMinutes * 60 * 1000;
  }
  return infoA.dateStr === infoB.dateStr;
}

function detectMatchConflicts(candidate = {}, { excludeMatchId = 0, windowMinutes = 90 } = {}) {
  const timeInfo = parseMatchTimeInfo(candidate.match_time);
  if (!timeInfo.dateStr) return [];

  const venue = String(candidate.venue || '').trim();
  const homeId = Number(candidate.home_team_id || 0);
  const awayId = Number(candidate.away_team_id || 0);
  const teamIds = new Set([homeId, awayId].filter((x) => x > 0));
  const refIds = new Set(
    [
      candidate.referee_id,
      candidate.assistant_referee_1_id,
      candidate.assistant_referee_2_id,
      candidate.fourth_official_id,
    ]
      .map((x) => Number(x || 0))
      .filter((x) => x > 0)
  );

  const rows = db.all(
    `SELECT m.id, m.archive_id, m.match_no, m.round_name, m.match_time, m.venue,
            m.home_team_id, m.away_team_id,
            m.referee_id, m.assistant_referee_1_id, m.assistant_referee_2_id, m.fourth_official_id,
            a.title AS archive_title,
            ht.name AS home_team_name, at.name AS away_team_name
     FROM matches m
     LEFT JOIN archives a ON a.id = m.archive_id
     LEFT JOIN teams ht ON ht.id = m.home_team_id
     LEFT JOIN teams at ON at.id = m.away_team_id
     WHERE m.match_time != '' AND m.id != ?`,
    [Number(excludeMatchId || 0)]
  );

  const refNameMap = new Map(
    db.all('SELECT id, name FROM referees').map((r) => [Number(r.id), String(r.name || '')])
  );
  const teamNameMap = new Map(
    db.all('SELECT id, name FROM teams').map((t) => [Number(t.id), String(t.name || '')])
  );

  const conflicts = [];
  for (const m of rows) {
    const otherInfo = parseMatchTimeInfo(m.match_time);
    if (!otherInfo.dateStr) continue;
    const sameDay = otherInfo.dateStr === timeInfo.dateStr;
    const closeTime = timesConflict(timeInfo, otherInfo, windowMinutes);
    if (!sameDay && !closeTime) continue;

    const matchup = `${m.home_team_name || '主队'} vs ${m.away_team_name || '客队'}`;
    const base = {
      match_id: Number(m.id),
      archive_title: m.archive_title || '',
      round_name: m.round_name || '',
      match_time: m.match_time || '',
      venue: m.venue || '',
      matchup,
    };

    if (venue && m.venue && String(m.venue).trim() === venue && closeTime) {
      conflicts.push({
        type: 'venue',
        label: '场地冲突',
        detail: `「${venue}」在相近时段已有比赛：${m.match_time} ${matchup}`,
        ...base,
      });
    }

    if (refIds.size > 0 && closeTime) {
      const otherRefs = [
        m.referee_id,
        m.assistant_referee_1_id,
        m.assistant_referee_2_id,
        m.fourth_official_id,
      ]
        .map((x) => Number(x || 0))
        .filter((x) => x > 0);
      const hitRefs = Array.from(new Set(otherRefs.filter((rid) => refIds.has(rid))));
      if (hitRefs.length > 0) {
        const names = hitRefs.map((rid) => refNameMap.get(rid) || `#${rid}`).join('、');
        conflicts.push({
          type: 'referee',
          label: '裁判冲突',
          detail: `裁判员「${names}」在相近时段已有执裁：${m.match_time} ${matchup}`,
          ...base,
        });
      }
    }

    if (teamIds.size > 0 && sameDay) {
      const hitTeams = [Number(m.home_team_id || 0), Number(m.away_team_id || 0)].filter(
        (tid) => tid > 0 && teamIds.has(tid)
      );
      if (hitTeams.length > 0) {
        const names = Array.from(new Set(hitTeams)).map((tid) => teamNameMap.get(tid) || `#${tid}`).join('、');
        conflicts.push({
          type: 'team',
          label: '球队同日冲突',
          detail: `「${names}」在 ${timeInfo.dateStr} 当天已有比赛：${m.match_time} ${matchup}`,
          ...base,
        });
      }
    }
  }

  return conflicts;
}

/* ==================== 4. 贝格尔编排法（Berger Tables） ==================== */
function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function generateBergerRounds(teams, { isDouble = false, shuffle = false } = {}) {
  const list = shuffle ? shuffleArray(teams) : [...teams];
  if (list.length < 2) return [];

  const hasBye = list.length % 2 === 1;
  const slots = hasBye ? [...list, null] : [...list];
  const n = slots.length;
  const totalRounds = n - 1;
  const half = n / 2;

  const firstLeg = [];
  const fixed = slots[0];
  const rotating = slots.slice(1);

  for (let r = 0; r < totalRounds; r++) {
    const roundMatches = [];
    const opp0 = rotating[rotating.length - 1];
    if (fixed && opp0) {
      const home = r % 2 === 0 ? fixed : opp0;
      const away = r % 2 === 0 ? opp0 : fixed;
      roundMatches.push({ round_num: r + 1, home, away });
    }
    for (let i = 0; i < half - 1; i++) {
      const a = rotating[i];
      const b = rotating[rotating.length - 2 - i];
      if (!a || !b) continue;
      const flip = (r + i) % 2 === 1;
      roundMatches.push({ round_num: r + 1, home: flip ? b : a, away: flip ? a : b });
    }
    firstLeg.push(roundMatches);
    rotating.unshift(rotating.pop());
  }

  if (!isDouble) return firstLeg;

  const secondLeg = firstLeg.map((matches, idx) =>
    matches.map((m) => ({
      round_num: totalRounds + idx + 1,
      home: m.away,
      away: m.home,
    }))
  );
  return [...firstLeg, ...secondLeg];
}

/* ==================== 5. 小组赛自动编排 + 多场地均衡分配 ==================== */
function normalizeVenuesList(rawVenues) {
  if (!Array.isArray(rawVenues)) return [];
  const seen = new Set();
  const out = [];
  for (const v of rawVenues) {
    const name = String(v || '').trim().slice(0, 80);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}

function buildAutoGroupSchedule(archiveId, options = {}) {
  const warnings = [];
  const isDouble = options.format === 'double';
  const shuffle = Boolean(options.shuffle);
  const skipExisting = options.skip_existing !== false;
  const rawClock = String(options.default_clock || '12:30').trim();
  const defaultClock = /^\d{2}:\d{2}$/.test(rawClock) ? rawClock : '12:30';
  const venues = normalizeVenuesList(options.venues);
  const startDateRaw = String(options.start_date || '').trim();
  const allowedWeekdays = options.allowed_weekdays;

  const enrolledRows = db.all(
    `SELECT at.team_id, at.group_name, t.name AS team_name
     FROM archive_teams at
     INNER JOIN teams t ON t.id = at.team_id
     WHERE at.archive_id = ?
     ORDER BY at.team_id ASC`,
    [archiveId]
  );

  const byGroup = new Map();
  for (const r of enrolledRows) {
    const gName = String(r.group_name || '').trim();
    if (!gName) continue;
    if (!byGroup.has(gName)) byGroup.set(gName, []);
    byGroup.get(gName).push({ team_id: Number(r.team_id), team_name: r.team_name, group_name: gName });
  }

  const allGroupNames = Array.from(byGroup.keys()).sort(compareGroupNames);
  const requestedGroups =
    Array.isArray(options.groups) && options.groups.length
      ? options.groups.map((g) => String(g || '').trim()).filter(Boolean)
      : allGroupNames;
  const selectedGroups = Array.from(new Set(requestedGroups))
    .filter((g) => byGroup.has(g))
    .sort(compareGroupNames);

  if (!selectedGroups.length) {
    throw new Error('没有可用于自动编排的小组，请先在「参赛球队与名单」中完成球队分组');
  }

  // 读取本赛事已有比赛（用于去重、计算起始场序、占用日场地、种子化各队已有场地计数）
  const existingMatches = db.all(
    `SELECT id, match_no, stage, round_name, match_time, venue, home_team_id, away_team_id
     FROM matches WHERE archive_id = ?`,
    [archiveId]
  );
  const existingPairCount = new Map();
  const maxExistingNo = existingMatches.reduce((mx, m) => {
    const n = parseInt(String(m.match_no || '').trim(), 10);
    return Number.isFinite(n) && n > mx ? n : mx;
  }, 0);
  const startMatchNoRaw = parseInt(options.start_match_no, 10);
  const startMatchNo = Number.isFinite(startMatchNoRaw) && startMatchNoRaw > 0 ? startMatchNoRaw : maxExistingNo + 1;

  const usedDayVenues = new Map(); // dateStr -> Set<venue>
  const usedDayTeams = new Map(); // dateStr -> Set<teamId>
  const teamVenueCount = new Map(); // teamId -> number[venues.length]
  const venueTotalCount = venues.map(() => 0);
  const venueIdxMap = new Map(venues.map((v, idx) => [v, idx]));

  const ensureTeamVenueArr = (tid) => {
    if (!teamVenueCount.has(tid)) {
      teamVenueCount.set(tid, venues.map(() => 0));
    }
    return teamVenueCount.get(tid);
  };

  for (const r of enrolledRows) {
    if (selectedGroups.includes(String(r.group_name || '').trim())) {
      ensureTeamVenueArr(Number(r.team_id));
    }
  }

  for (const m of existingMatches) {
    const h = Number(m.home_team_id || 0);
    const a = Number(m.away_team_id || 0);
    if (h > 0 && a > 0) {
      const pairKey = [h, a].sort((x, y) => x - y).join(':');
      existingPairCount.set(pairKey, (existingPairCount.get(pairKey) || 0) + 1);
    }
    const ti = parseMatchTimeInfo(m.match_time);
    if (ti.dateStr) {
      if (!usedDayTeams.has(ti.dateStr)) usedDayTeams.set(ti.dateStr, new Set());
      if (h > 0) usedDayTeams.get(ti.dateStr).add(h);
      if (a > 0) usedDayTeams.get(ti.dateStr).add(a);
      if (m.venue) {
        if (!usedDayVenues.has(ti.dateStr)) usedDayVenues.set(ti.dateStr, new Set());
        usedDayVenues.get(ti.dateStr).add(String(m.venue).trim());
      }
    }
    if (venues.length > 0 && m.venue && venueIdxMap.has(String(m.venue).trim())) {
      const vi = venueIdxMap.get(String(m.venue).trim());
      venueTotalCount[vi] += 1;
      if (teamVenueCount.has(h)) teamVenueCount.get(h)[vi] += 1;
      if (teamVenueCount.has(a)) teamVenueCount.get(a)[vi] += 1;
    }
  }

  // 生成各小组贝格尔赛程并交错排布（按轮次升序 → 组别 A→B→...）
  const groupOrderMap = new Map(selectedGroups.map((g, i) => [g, i]));
  const rawPool = [];
  const usedPairInNew = new Map();
  let skippedCount = 0;

  const maxRoundsByGroup = [];
  for (const gName of selectedGroups) {
    const teams = byGroup.get(gName) || [];
    if (teams.length < 2) {
      warnings.push(`${gName} 仅有 ${teams.length} 支球队，已跳过编排`);
      continue;
    }
    const rounds = generateBergerRounds(teams, { isDouble, shuffle });
    maxRoundsByGroup.push({ gName, rounds });
  }

  const maxRounds = maxRoundsByGroup.reduce((mx, x) => Math.max(mx, x.rounds.length), 0);
  for (let rIdx = 0; rIdx < maxRounds; rIdx++) {
    for (const { gName, rounds } of maxRoundsByGroup) {
      const roundList = rounds[rIdx];
      if (!roundList) continue;
      for (const m of roundList) {
        const pairKey = [m.home.team_id, m.away.team_id].sort((x, y) => x - y).join(':');
        if (skipExisting) {
          const already = existingPairCount.get(pairKey) || 0;
          const planned = usedPairInNew.get(pairKey) || 0;
          const limit = isDouble ? 2 : 1;
          if (already + planned >= limit) {
            skippedCount += 1;
            continue;
          }
          usedPairInNew.set(pairKey, planned + 1);
        }
        rawPool.push({
          group_name: gName,
          group_order: groupOrderMap.get(gName) || 0,
          round_num: m.round_num,
          stage: '小组赛',
          round_name: `${gName}第${m.round_num}轮`,
          home_team_id: m.home.team_id,
          home_team_name: m.home.team_name,
          away_team_id: m.away.team_id,
          away_team_name: m.away.team_name,
          date_str: '',
          weekday_label: '',
          match_time: '',
          venue: '',
          venue_idx: -1,
          _day_idx: -1,
        });
      }
    }
  }

  if (!rawPool.length) {
    return {
      matches: [],
      start_date: startDateRaw,
      end_date: '',
      venue_balance: [],
      venue_totals: {},
      stats: {
        total_generated: 0,
        dated_count: 0,
        undated_count: 0,
        skipped_existing: skippedCount,
        available_days: 0,
        used_days: 0,
        start_date: startDateRaw,
        end_date: '',
        venues_count: venues.length,
        conflicts_count: 0,
      },
      warnings: warnings.length ? warnings : ['所选小组的对阵已全部存在，未生成新比赛'],
      conflicts: [],
    };
  }

  // 解析可用日期（仅设置起始日期，结束日期根据赛制/场地/星期条件自动生成）
  let availableDates = [];
  if (startDateRaw) {
    const startParsed = parseDateOnly(startDateRaw);
    if (!startParsed) {
      throw new Error('请填写有效的起始日期（YYYY-MM-DD）');
    }
    const existingFutureDateSet = new Set();
    for (const em of existingMatches) {
      const ti = parseMatchTimeInfo(em.match_time);
      if (ti.dateStr && ti.dateStr >= startParsed.dateStr) {
        existingFutureDateSet.add(ti.dateStr);
      }
    }
    const targetCount = rawPool.length + existingFutureDateSet.size + Math.max(14, rawPool.length);
    const built = buildAvailableDatesFromStart(startDateRaw, allowedWeekdays, targetCount);
    if (built.error) throw new Error(built.error);
    availableDates = built.dates;
    if (!availableDates.length) {
      throw new Error('所选起始日期与星期筛选条件下没有可用的比赛日期');
    }
  }

  const remaining = [...rawPool];
  const scheduled = [];
  const lastPlayedDayIdx = new Map(); // teamId -> last day index

  // 辅助：为当天确定的一组比赛分配互不重复的空闲场地（最小化各队场地平方偏差）
  function assignDayVenuesOptimally(dayMatches, freeVenueIdxs) {
    const mLen = dayMatches.length;
    if (!mLen || !freeVenueIdxs.length) return;

    const costFor = (match, vIdx) => {
      const ch = ensureTeamVenueArr(match.home_team_id)[vIdx];
      const ca = ensureTeamVenueArr(match.away_team_id)[vIdx];
      return (2 * ch + 1) + (2 * ca + 1) + 0.05 * venueTotalCount[vIdx];
    };

    if (mLen <= 6 && freeVenueIdxs.length <= 6) {
      let bestCost = Infinity;
      let bestAssign = null;
      const used = new Set();
      const curAssign = new Array(mLen);

      const dfs = (pos, accCost) => {
        if (accCost >= bestCost) return;
        if (pos === mLen) {
          bestCost = accCost;
          bestAssign = [...curAssign];
          return;
        }
        for (const vIdx of freeVenueIdxs) {
          if (used.has(vIdx)) continue;
          used.add(vIdx);
          curAssign[pos] = vIdx;
          dfs(pos + 1, accCost + costFor(dayMatches[pos], vIdx));
          used.delete(vIdx);
        }
      };
      dfs(0, 0);

      if (bestAssign) {
        for (let i = 0; i < mLen; i++) {
          const vi = bestAssign[i];
          const m = dayMatches[i];
          m.venue_idx = vi;
          m.venue = venues[vi];
          ensureTeamVenueArr(m.home_team_id)[vi] += 1;
          ensureTeamVenueArr(m.away_team_id)[vi] += 1;
          venueTotalCount[vi] += 1;
        }
        return;
      }
    }

    // 兜底贪心分配（保证场地不重复）
    const used = new Set();
    for (const m of dayMatches) {
      let bestVi = freeVenueIdxs[0];
      let bestC = Infinity;
      for (const vi of freeVenueIdxs) {
        if (used.has(vi)) continue;
        const c = costFor(m, vi);
        if (c < bestC) {
          bestC = c;
          bestVi = vi;
        }
      }
      used.add(bestVi);
      m.venue_idx = bestVi;
      m.venue = venues[bestVi];
      ensureTeamVenueArr(m.home_team_id)[bestVi] += 1;
      ensureTeamVenueArr(m.away_team_id)[bestVi] += 1;
      venueTotalCount[bestVi] += 1;
    }
  }

  for (let dIdx = 0; dIdx < availableDates.length && remaining.length > 0; dIdx++) {
    const dayObj = availableDates[dIdx];
    const busyTeams = usedDayTeams.get(dayObj.dateStr) || new Set();
    const busyVenues = usedDayVenues.get(dayObj.dateStr) || new Set();

    const freeVenueIdxs = venues.length
      ? venues.map((_, idx) => idx).filter((idx) => !busyVenues.has(venues[idx]))
      : [];
    const capacity = venues.length ? freeVenueIdxs.length : 1;
    if (capacity <= 0) continue;

    const pickedToday = [];
    for (let slot = 0; slot < capacity; slot++) {
      // 挑选优先级：轮次小 → 双方距上一场休息天数多 → 小组序 A->B
      let bestPos = -1;
      let bestScore = null;
      for (let i = 0; i < remaining.length; i++) {
        const cand = remaining[i];
        if (busyTeams.has(cand.home_team_id) || busyTeams.has(cand.away_team_id)) continue;
        const lh = lastPlayedDayIdx.has(cand.home_team_id) ? lastPlayedDayIdx.get(cand.home_team_id) : -999;
        const la = lastPlayedDayIdx.has(cand.away_team_id) ? lastPlayedDayIdx.get(cand.away_team_id) : -999;
        const lastBoth = Math.max(lh, la);
        const key = [cand.round_num, lastBoth, cand.group_order, i];
        if (
          !bestScore ||
          key[0] < bestScore[0] ||
          (key[0] === bestScore[0] && key[1] < bestScore[1]) ||
          (key[0] === bestScore[0] && key[1] === bestScore[1] && key[2] < bestScore[2])
        ) {
          bestScore = key;
          bestPos = i;
        }
      }
      if (bestPos === -1) break;
      const chosen = remaining.splice(bestPos, 1)[0];
      chosen.date_str = dayObj.dateStr;
      chosen.weekday_label = dayObj.weekdayLabel;
      chosen.match_time = `${dayObj.dateStr} ${defaultClock}`;
      chosen._day_idx = dIdx;
      pickedToday.push(chosen);
      busyTeams.add(chosen.home_team_id);
      busyTeams.add(chosen.away_team_id);
      lastPlayedDayIdx.set(chosen.home_team_id, dIdx);
      lastPlayedDayIdx.set(chosen.away_team_id, dIdx);
    }

    if (pickedToday.length && venues.length) {
      assignDayVenuesOptimally(pickedToday, freeVenueIdxs);
    }
    usedDayTeams.set(dayObj.dateStr, busyTeams);
    scheduled.push(...pickedToday);
  }

  // 超出日期容量的比赛仍保留在预览中（日期留空，并明确提醒）
  if (remaining.length > 0) {
    if (availableDates.length > 0) {
      warnings.push(
        `所选日期范围容量不足，有 ${remaining.length} 场比赛未能排入具体日期（时间留空，建议扩大起止日期、勾选更多星期或增加场地）。`
      );
    }
    for (const m of remaining) {
      if (venues.length > 0) {
        let bestVi = 0;
        let bestC = Infinity;
        for (let vi = 0; vi < venues.length; vi++) {
          const ch = ensureTeamVenueArr(m.home_team_id)[vi];
          const ca = ensureTeamVenueArr(m.away_team_id)[vi];
          const c = (2 * ch + 1) + (2 * ca + 1) + 0.05 * venueTotalCount[vi];
          if (c < bestC) {
            bestC = c;
            bestVi = vi;
          }
        }
        m.venue_idx = bestVi;
        m.venue = venues[bestVi];
        ensureTeamVenueArr(m.home_team_id)[bestVi] += 1;
        ensureTeamVenueArr(m.away_team_id)[bestVi] += 1;
        venueTotalCount[bestVi] += 1;
      }
      scheduled.push(m);
    }
  }

  // 全局 2-opt 场地均衡优化（严格保持同日每块场地至多 1 场比赛）
  if (venues.length > 1) {
    const computeObjective = () => {
      let score = 0;
      for (const counts of teamVenueCount.values()) {
        let mn = Infinity;
        let mx = -Infinity;
        let sq = 0;
        for (let i = 0; i < counts.length; i++) {
          if (counts[i] < mn) mn = counts[i];
          if (counts[i] > mx) mx = counts[i];
          sq += counts[i] * counts[i];
        }
        score += 12 * (mx - mn) + sq;
      }
      for (let i = 0; i < venueTotalCount.length; i++) {
        score += 0.05 * venueTotalCount[i] * venueTotalCount[i];
      }
      return score;
    };

    const byDate = new Map();
    const undated = [];
    for (const m of scheduled) {
      if (m.date_str) {
        if (!byDate.has(m.date_str)) byDate.set(m.date_str, []);
        byDate.get(m.date_str).push(m);
      } else {
        undated.push(m);
      }
    }

    const applyMoveVenue = (m, nextVi) => {
      const prevVi = m.venue_idx;
      if (prevVi === nextVi) return;
      ensureTeamVenueArr(m.home_team_id)[prevVi] -= 1;
      ensureTeamVenueArr(m.away_team_id)[prevVi] -= 1;
      venueTotalCount[prevVi] -= 1;
      ensureTeamVenueArr(m.home_team_id)[nextVi] += 1;
      ensureTeamVenueArr(m.away_team_id)[nextVi] += 1;
      venueTotalCount[nextVi] += 1;
      m.venue_idx = nextVi;
      m.venue = venues[nextVi];
    };

    const applySwapVenues = (m1, m2) => {
      const v1 = m1.venue_idx;
      const v2 = m2.venue_idx;
      if (v1 === v2) return;
      ensureTeamVenueArr(m1.home_team_id)[v1] -= 1;
      ensureTeamVenueArr(m1.away_team_id)[v1] -= 1;
      ensureTeamVenueArr(m1.home_team_id)[v2] += 1;
      ensureTeamVenueArr(m1.away_team_id)[v2] += 1;
      ensureTeamVenueArr(m2.home_team_id)[v2] -= 1;
      ensureTeamVenueArr(m2.away_team_id)[v2] -= 1;
      ensureTeamVenueArr(m2.home_team_id)[v1] += 1;
      ensureTeamVenueArr(m2.away_team_id)[v1] += 1;
      m1.venue_idx = v2;
      m1.venue = venues[v2];
      m2.venue_idx = v1;
      m2.venue = venues[v1];
    };

    let curObj = computeObjective();
    for (let pass = 0; pass < 25; pass++) {
      let improved = false;
      for (const [dateStr, dayList] of byDate.entries()) {
        // A) 交换同日两场比赛的场地
        for (let i = 0; i < dayList.length; i++) {
          for (let j = i + 1; j < dayList.length; j++) {
            const m1 = dayList[i];
            const m2 = dayList[j];
            if (m1.venue_idx === m2.venue_idx) continue;
            applySwapVenues(m1, m2);
            const nextObj = computeObjective();
            if (nextObj < curObj - 1e-6) {
              curObj = nextObj;
              improved = true;
            } else {
              applySwapVenues(m1, m2);
            }
          }
        }
        // B) 将某场移到当天未使用的空闲场地
        const existingBusy = usedDayVenues.get(dateStr) || new Set();
        const dayAssigned = new Set(dayList.map((m) => m.venue_idx));
        const freeToday = venues
          .map((_, idx) => idx)
          .filter((idx) => !existingBusy.has(venues[idx]) && !dayAssigned.has(idx));
        for (const m of dayList) {
          for (const freeVi of freeToday) {
            const oldVi = m.venue_idx;
            applyMoveVenue(m, freeVi);
            const nextObj = computeObjective();
            if (nextObj < curObj - 1e-6) {
              curObj = nextObj;
              improved = true;
              const fi = freeToday.indexOf(freeVi);
              if (fi >= 0) freeToday[fi] = oldVi;
            } else {
              applyMoveVenue(m, oldVi);
            }
          }
        }
      }
      // C) 未定日期比赛直接选最优场地
      for (const m of undated) {
        for (let vi = 0; vi < venues.length; vi++) {
          if (vi === m.venue_idx) continue;
          const oldVi = m.venue_idx;
          applyMoveVenue(m, vi);
          const nextObj = computeObjective();
          if (nextObj < curObj - 1e-6) {
            curObj = nextObj;
            improved = true;
          } else {
            applyMoveVenue(m, oldVi);
          }
        }
      }
      if (!improved) break;
    }

    // D) 若仍有球队场地差值 >= 2（例如 4 队单循环受 3 天×2 场地并行约束形成星图/三角图），
    //    先尝试单场跨日迁移，再尝试共享球队的双场场地互换（2-edge alternating move）并迁移至空闲 (日期, 场地)，
    //    严格保持每天每场地至多 1 场、每队每天至多 1 场
    const hasLargeSpread = () => {
      for (const counts of teamVenueCount.values()) {
        if (Math.max(...counts) - Math.min(...counts) >= 2) return true;
      }
      return false;
    };

    if (availableDates.length > 0 && hasLargeSpread()) {
      const fixedDayTeams = new Map(); // dateStr -> Set<teamId> (仅含数据库中原有赛程)
      for (const em of existingMatches) {
        const ti = parseMatchTimeInfo(em.match_time);
        if (!ti.dateStr) continue;
        if (!fixedDayTeams.has(ti.dateStr)) fixedDayTeams.set(ti.dateStr, new Set());
        const eh = Number(em.home_team_id || 0);
        const ea = Number(em.away_team_id || 0);
        if (eh > 0) fixedDayTeams.get(ti.dateStr).add(eh);
        if (ea > 0) fixedDayTeams.get(ti.dateStr).add(ea);
      }

      const canPlaceOn = (m, dateStr, vi, ignoreSet, virtualList) => {
        const existingBusyV = usedDayVenues.get(dateStr);
        if (existingBusyV && existingBusyV.has(venues[vi])) return false;
        const fixedT = fixedDayTeams.get(dateStr);
        if (fixedT && (fixedT.has(m.home_team_id) || fixedT.has(m.away_team_id))) return false;
        const dayMatches = byDate.get(dateStr) || [];
        for (const om of dayMatches) {
          if (ignoreSet.has(om)) continue;
          if (om.venue_idx === vi) return false;
          if (
            om.home_team_id === m.home_team_id ||
            om.away_team_id === m.home_team_id ||
            om.home_team_id === m.away_team_id ||
            om.away_team_id === m.away_team_id
          ) {
            return false;
          }
        }
        for (const vp of virtualList) {
          if (vp.dateStr !== dateStr) continue;
          if (vp.vi === vi) return false;
          if (
            vp.home === m.home_team_id ||
            vp.away === m.home_team_id ||
            vp.home === m.away_team_id ||
            vp.away === m.away_team_id
          ) {
            return false;
          }
        }
        return true;
      };

      const findSlotFor = (m, vi, ignoreSet, virtualList) => {
        if (m.date_str && m._day_idx >= 0 && canPlaceOn(m, m.date_str, vi, ignoreSet, virtualList)) {
          return { di: m._day_idx, targetDay: availableDates[m._day_idx], vi };
        }
        for (let di = 0; di < availableDates.length; di++) {
          const targetDay = availableDates[di];
          if (canPlaceOn(m, targetDay.dateStr, vi, ignoreSet, virtualList)) {
            return { di, targetDay, vi };
          }
        }
        return null;
      };

      const commitRelocate = (m, slot) => {
        const oldDate = m.date_str;
        if (oldDate !== slot.targetDay.dateStr) {
          const oldArr = byDate.get(oldDate);
          if (oldArr) {
            const idx = oldArr.indexOf(m);
            if (idx >= 0) oldArr.splice(idx, 1);
          }
          if (!byDate.has(slot.targetDay.dateStr)) {
            byDate.set(slot.targetDay.dateStr, []);
          }
          byDate.get(slot.targetDay.dateStr).push(m);
          m.date_str = slot.targetDay.dateStr;
          m.weekday_label = slot.targetDay.weekdayLabel;
          m.match_time = `${slot.targetDay.dateStr} ${defaultClock}`;
          m._day_idx = slot.di;
        }
        applyMoveVenue(m, slot.vi);
      };

      const findPairSlots = (m1, v1Next, m2, v2Next) => {
        const ignoreSet = new Set([m1, m2]);
        // 先排 m1 再排 m2
        const s1a = findSlotFor(m1, v1Next, ignoreSet, []);
        if (s1a) {
          const s2a = findSlotFor(m2, v2Next, ignoreSet, [
            { dateStr: s1a.targetDay.dateStr, vi: v1Next, home: m1.home_team_id, away: m1.away_team_id },
          ]);
          if (s2a) return [s1a, s2a];
        }
        // 反向再尝试先排 m2 再排 m1
        const s2b = findSlotFor(m2, v2Next, ignoreSet, []);
        if (s2b) {
          const s1b = findSlotFor(m1, v1Next, ignoreSet, [
            { dateStr: s2b.targetDay.dateStr, vi: v2Next, home: m2.home_team_id, away: m2.away_team_id },
          ]);
          if (s1b) return [s1b, s2b];
        }
        return null;
      };

      const sharesTeam = (m1, m2) =>
        m1.home_team_id === m2.home_team_id ||
        m1.home_team_id === m2.away_team_id ||
        m1.away_team_id === m2.home_team_id ||
        m1.away_team_id === m2.away_team_id;

      for (let dPass = 0; dPass < 40 && hasLargeSpread(); dPass++) {
        let movedAny = false;
        const datedList = scheduled.filter((m) => Boolean(m.date_str));

        // D.1) 单场跨日改场地（若直接降低目标函数）
        for (const m of datedList) {
          const oldVi = m.venue_idx;
          const hCount = ensureTeamVenueArr(m.home_team_id);
          const aCount = ensureTeamVenueArr(m.away_team_id);
          if (Math.max(...hCount) - Math.min(...hCount) < 2 && Math.max(...aCount) - Math.min(...aCount) < 2) {
            continue;
          }
          let bestMove = null;
          let bestObj = curObj - 1e-6;
          const ignoreSet = new Set([m]);
          for (let vi = 0; vi < venues.length; vi++) {
            if (vi === oldVi) continue;
            applyMoveVenue(m, vi);
            const nextObj = computeObjective();
            applyMoveVenue(m, oldVi);
            if (nextObj >= bestObj) continue;
            const slot = findSlotFor(m, vi, ignoreSet, []);
            if (slot) {
              bestObj = nextObj;
              bestMove = slot;
            }
          }
          if (bestMove) {
            commitRelocate(m, bestMove);
            curObj = bestObj;
            movedAny = true;
            break;
          }
        }
        if (movedAny) continue;

        // D.2) 双场交替互换场地（破除 3 天×2 场地星图/三角图平台：如 T1:[3,0] T2/T3/T4:[1,2]）
        let bestPair = null;
        let bestPairObj = curObj - 1e-6;
        let bestPairMaxDi = Infinity;
        for (let i = 0; i < datedList.length; i++) {
          const m1 = datedList[i];
          const h1 = ensureTeamVenueArr(m1.home_team_id);
          const a1 = ensureTeamVenueArr(m1.away_team_id);
          if (Math.max(...h1) - Math.min(...h1) < 2 && Math.max(...a1) - Math.min(...a1) < 2) {
            continue;
          }
          for (let j = 0; j < datedList.length; j++) {
            if (i === j) continue;
            const m2 = datedList[j];
            if (m1.venue_idx === m2.venue_idx) continue;
            if (!sharesTeam(m1, m2)) continue;
            const v1Next = m2.venue_idx;
            const v2Next = m1.venue_idx;
            applySwapVenues(m1, m2);
            const nextObj = computeObjective();
            applySwapVenues(m1, m2);
            if (nextObj > bestPairObj + 1e-6) continue;
            const slots = findPairSlots(m1, v1Next, m2, v2Next);
            if (!slots) continue;
            const pairMaxDi = Math.max(slots[0].di, slots[1].di);
            if (nextObj < bestPairObj - 1e-6 || (Math.abs(nextObj - bestPairObj) < 1e-6 && pairMaxDi < bestPairMaxDi)) {
              bestPairObj = nextObj;
              bestPairMaxDi = pairMaxDi;
              bestPair = { m1, m2, slot1: slots[0], slot2: slots[1] };
            }
          }
        }
        if (bestPair) {
          commitRelocate(bestPair.m1, bestPair.slot1);
          commitRelocate(bestPair.m2, bestPair.slot2);
          curObj = bestPairObj;
          movedAny = true;
        }
        if (!movedAny) break;
      }
    }
  }

  // 最终排序：有日期按 日期升序 -> 场地序 -> 轮次 -> A组→B组，无日期置后
  scheduled.sort((a, b) => {
    const da = a.date_str || '9999-99-99';
    const dbStr = b.date_str || '9999-99-99';
    if (da !== dbStr) return da.localeCompare(dbStr);
    if (a.venue_idx !== b.venue_idx) return a.venue_idx - b.venue_idx;
    if (a.round_num !== b.round_num) return a.round_num - b.round_num;
    return a.group_order - b.group_order;
  });

  // 分配连续场序号并执行跨赛事冲突检测
  const conflicts = [];
  const finalMatches = scheduled.map((m, idx) => {
    const out = {
      match_no: String(startMatchNo + idx),
      stage: m.stage,
      round_name: m.round_name,
      group_name: m.group_name,
      round_num: m.round_num,
      match_time: m.match_time,
      date_str: m.date_str,
      weekday_label: m.weekday_label,
      venue: m.venue,
      home_team_id: m.home_team_id,
      home_team_name: m.home_team_name,
      away_team_id: m.away_team_id,
      away_team_name: m.away_team_name,
    };
    if (out.match_time) {
      const cList = detectMatchConflicts(out, { excludeMatchId: 0, windowMinutes: 90 });
      if (cList.length) {
        conflicts.push(
          ...cList.map((c) => ({
            ...c,
            planned_match_no: out.match_no,
            planned_round: out.round_name,
            planned_matchup: `${out.home_team_name} vs ${out.away_team_name}`,
          }))
        );
      }
    }
    return out;
  });

  // 计算每支球队在各场地的分配统计（供预览界面核对均衡性）
  const venueBalance = [];
  for (const gName of selectedGroups) {
    for (const t of byGroup.get(gName) || []) {
      const arr = teamVenueCount.get(t.team_id) || venues.map(() => 0);
      const byVenue = {};
      venues.forEach((v, vi) => {
        byVenue[v] = arr[vi] || 0;
      });
      const total = arr.reduce((sum, x) => sum + x, 0);
      const spread = venues.length > 0 ? Math.max(...arr) - Math.min(...arr) : 0;
      venueBalance.push({
        team_id: t.team_id,
        team_name: t.team_name,
        group_name: gName,
        total,
        by_venue: byVenue,
        spread,
      });
    }
  }
  const venueTotals = {};
  venues.forEach((v, vi) => {
    venueTotals[v] = venueTotalCount[vi] || 0;
  });

  const datedMatches = finalMatches.filter((m) => Boolean(m.date_str));
  const computedStartDate = datedMatches.length ? datedMatches[0].date_str : startDateRaw;
  const computedEndDate = datedMatches.length ? datedMatches[datedMatches.length - 1].date_str : '';
  const usedDays = new Set(datedMatches.map((m) => m.date_str)).size;

  return {
    matches: finalMatches,
    start_date: computedStartDate,
    end_date: computedEndDate,
    venues,
    venue_balance: venueBalance,
    venue_totals: venueTotals,
    stats: {
      total_generated: finalMatches.length,
      dated_count: datedMatches.length,
      undated_count: finalMatches.length - datedMatches.length,
      skipped_existing: skippedCount,
      available_days: availableDates.length,
      used_days: usedDays,
      start_date: computedStartDate,
      end_date: computedEndDate,
      venues_count: venues.length,
      conflicts_count: conflicts.length,
    },
    warnings,
    conflicts,
  };
}

module.exports = {
  compareGroupNames,
  generateBergerRounds,
  buildAvailableDates,
  buildAvailableDatesFromStart,
  parseMatchTimeInfo,
  detectMatchConflicts,
  buildAutoGroupSchedule,
};
