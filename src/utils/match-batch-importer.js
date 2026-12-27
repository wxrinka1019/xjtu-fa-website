const db = require('../db/database');
const { parseHometownTeamIds } = require('./football-stats');

/* =====================================================================
   足球中国 App（信息页 + 赛况长截图）与标准快捷文本批量导入解析引擎
   支持：
   - 多场比赛连续粘贴（以 === / --- 或新的「比赛:」行分隔）
   - 足球中国信息页字段直接粘贴（轮次、时间、场地，自动忽略赛事/赛制/城市/上下半场）
   - 球队智能模糊匹配（如「励志书院」匹配「励志书院足球队」）
   - 球员优先按本届参赛名单球衣号码匹配，支持姓名交叉校验与未注册球员自动建档
   - 球队官员（主教练/领队/教练）红黄牌识别与入库
   - 赛况进球统计与比赛比分自动交叉校验
   - 完整 Dry-Run 预览与事务级批量写入
   ===================================================================== */

function normalizeTeamKey(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[\s·・\-_（）()【】[\]]+/g, '')
    .replace(/(男子|女子)?(足球队|代表队|书院队|男足|女足|fc)$/i, '');
}

function normalizePersonName(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[\s·・.．\-_'’]+/g, '');
}

function normalizeJersey(raw) {
  const s = String(raw || '').trim().replace(/^#/, '').replace(/号$/, '');
  if (!s) return '';
  if (/^\d+$/.test(s)) return String(parseInt(s, 10));
  return s.slice(0, 12);
}

function normalizeImportedMatchTime(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  // 清洗「2026.12.02 星期三 12:30」「2026年12月2日 周三 12:30」「2026/12/2 14:00」
  const dMatch = s.match(/(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?/);
  const tMatch = s.match(/(\d{1,2})\s*[:：]\s*(\d{2})/);
  if (dMatch) {
    const y = dMatch[1];
    const mo = String(parseInt(dMatch[2], 10)).padStart(2, '0');
    const dd = String(parseInt(dMatch[3], 10)).padStart(2, '0');
    const hh = tMatch ? String(parseInt(tMatch[1], 10)).padStart(2, '0') : '12';
    const mi = tMatch ? String(parseInt(tMatch[2], 10)).padStart(2, '0') : '30';
    return `${y}-${mo}-${dd} ${hh}:${mi}`;
  }
  return s.slice(0, 40);
}

function normalizeImportedVenue(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s === '兴庆校区-东南足球场' || s === '兴庆校区-西南足球场' || s === '创新港校区-1号巨构东侧足球场') {
    return s;
  }
  if (/东南/.test(s)) return '兴庆校区-东南足球场';
  if (/西南/.test(s)) return '兴庆校区-西南足球场';
  if (/创新港|1号巨构|一号巨构|东侧足球场/.test(s)) return '创新港校区-1号巨构东侧足球场';
  return s.slice(0, 80);
}

function normalizeKoRoundName(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^(总决赛|决赛|冠亚军决赛|冠军赛)$/.test(s)) return '总决赛';
  if (/^(季军争夺战|季军赛|三四名决赛|三、四名决赛|3\/4名决赛)$/.test(s)) return '三四名决赛';
  if (/^(半决赛|1\/2\s*决赛|二分之一决赛|四强赛)$/.test(s)) return '半决赛';
  if (/^(1\/4\s*决赛|四分之一决赛|八强赛)$/.test(s)) return '1/4 决赛';
  if (/^(1\/8\s*决赛|八分之一决赛|十六强赛)$/.test(s)) return '1/8 决赛';
  return s.slice(0, 40);
}

function parseStageAndRound(rawStage, rawRound) {
  let stage = String(rawStage || '').trim();
  let round = String(rawRound || '').trim();

  // 处理足球中国「轮次: 淘汰赛 决赛」「轮次: 小组赛 A组第1轮」组合写法
  if (!stage && round) {
    const mKo = round.match(/^淘汰赛[\s·\-：:]+(.+)$/);
    const mGrp = round.match(/^小组赛[\s·\-：:]+(.+)$/);
    const mLg = round.match(/^联赛[\s·\-：:]+(.+)$/);
    if (mKo) {
      stage = '淘汰赛';
      round = mKo[1].trim();
    } else if (mGrp) {
      stage = '小组赛';
      round = mGrp[1].trim();
    } else if (mLg) {
      stage = '联赛';
      round = mLg[1].trim();
    } else if (/(决赛|半决|季军|三四名|1\/[248]|四分之一|八分之一|胜者组|败者组|淘汰)/.test(round)) {
      stage = '淘汰赛';
    } else if (/([A-Za-z]\s*组|小组)/.test(round)) {
      stage = '小组赛';
    }
  }

  if (stage === '淘汰赛') {
    round = normalizeKoRoundName(round);
  } else if (stage === '小组赛') {
    // 统一「A组 第 1 轮」→「A组第1轮」
    const gm = round.match(/^([A-Za-z0-9]+)\s*组\s*第?\s*(\d+)\s*轮?$/);
    if (gm) {
      round = `${gm[1].toUpperCase()}组第${parseInt(gm[2], 10)}轮`;
    } else {
      const gm2 = round.match(/^([A-Za-z0-9]+)\s*组\s*(补赛)$/);
      if (gm2) round = `${gm2[1].toUpperCase()}组补赛`;
    }
  }

  return { stage: stage.slice(0, 20), round_name: round.slice(0, 40) };
}

function parseMatchHeaderText(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;

  // 支持：
  // 励志书院 3-2 国际教育学院
  // 励志书院 3 : 2 国际教育学院
  // 励志书院 1-1(点4-3) 国际教育学院 / 励志书院 1-1 (4:3) 国际教育学院
  // 励志书院 vs 国际教育学院
  const scoreRe =
    /^(.+?)\s+(\d+)\s*[-:：–—]\s*(\d+)\s*(?:[（(]\s*(?:点球?|PSO|P)?\s*(\d+)\s*[-:：]\s*(\d+)\s*[）)])?\s+(.+)$/i;
  const mScore = s.match(scoreRe);
  if (mScore) {
    return {
      home_name: mScore[1].trim(),
      away_name: mScore[6].trim(),
      status: 'completed',
      home_score: parseInt(mScore[2], 10),
      away_score: parseInt(mScore[3], 10),
      home_penalty_score: mScore[4] !== undefined ? parseInt(mScore[4], 10) : null,
      away_penalty_score: mScore[5] !== undefined ? parseInt(mScore[5], 10) : null,
    };
  }

  const vsRe = /^(.+?)\s+(?:vs\.?|VS\.?|对阵)\s+(.+)$/;
  const mVs = s.match(vsRe);
  if (mVs) {
    return {
      home_name: mVs[1].trim(),
      away_name: mVs[2].trim(),
      status: 'scheduled',
      home_score: null,
      away_score: null,
      home_penalty_score: null,
      away_penalty_score: null,
    };
  }
  return null;
}

function parsePenaltyPair(raw) {
  const m = String(raw || '').trim().match(/(\d+)\s*[-:：]\s*(\d+)/);
  if (!m) return null;
  return { home: parseInt(m[1], 10), away: parseInt(m[2], 10) };
}

const EVENT_ALIAS_MAP = new Map([
  ['进', 'goal'],
  ['进球', 'goal'],
  ['破门', 'goal'],
  ['g', 'goal'],
  ['goal', 'goal'],
  ['点', 'penalty_goal'],
  ['点球', 'penalty_goal'],
  ['点进', 'penalty_goal'],
  ['打进点球', 'penalty_goal'],
  ['点球破门', 'penalty_goal'],
  ['p', 'penalty_goal'],
  ['pen', 'penalty_goal'],
  ['penalty_goal', 'penalty_goal'],
  ['失点', 'penalty_miss'],
  ['点失', 'penalty_miss'],
  ['罚失点球', 'penalty_miss'],
  ['点球不进', 'penalty_miss'],
  ['mp', 'penalty_miss'],
  ['penalty_miss', 'penalty_miss'],
  ['乌龙', 'own_goal'],
  ['乌龙球', 'own_goal'],
  ['og', 'own_goal'],
  ['own_goal', 'own_goal'],
  ['黄', 'yellow_card'],
  ['黄牌', 'yellow_card'],
  ['y', 'yellow_card'],
  ['yellow', 'yellow_card'],
  ['yellow_card', 'yellow_card'],
  ['双黄', 'second_yellow_red'],
  ['两黄', 'second_yellow_red'],
  ['双黄变一红', 'second_yellow_red'],
  ['两黄变一红', 'second_yellow_red'],
  ['两黄一红', 'second_yellow_red'],
  ['yr', 'second_yellow_red'],
  ['2y', 'second_yellow_red'],
  ['second_yellow_red', 'second_yellow_red'],
  ['红', 'red_card'],
  ['红牌', 'red_card'],
  ['直红', 'red_card'],
  ['直接红牌', 'red_card'],
  ['r', 'red_card'],
  ['red', 'red_card'],
  ['red_card', 'red_card'],
  ['换', 'substitution'],
  ['换人', 'substitution'],
  ['sub', 'substitution'],
  ['substitution', 'substitution'],
]);

function parseLineupTokens(raw) {
  const cleaned = String(raw || '').split('#')[0].trim();
  if (!cleaned) return [];
  return cleaned
    .split(/[\s,，、;；]+/)
    .map((tok) => tok.trim())
    .filter(Boolean)
    .map((tok) => {
      const mNum = tok.match(/^#?(\d+)号?$/);
      if (mNum) return { jersey: String(parseInt(mNum[1], 10)), name: '' };
      const mCombo = tok.match(/^#?(\d+)号?\s*(.+)$/);
      if (mCombo) return { jersey: String(parseInt(mCombo[1], 10)), name: mCombo[2].trim() };
      return { jersey: '', name: tok };
    });
}

function normalizeOfficialRole(rawRole) {
  const r = String(rawRole || '').trim();
  if (!r || r === '教练' || r === '主教练') return '主教练';
  return r.slice(0, 30);
}

function parseOfficialRoleAndName(rawLabel) {
  const clean = String(rawLabel || '').trim();
  const m = clean.match(/^(主教练|助理教练|领队|教练|队医)\s*(.*)$/);
  if (m) {
    const role = normalizeOfficialRole(m[1]);
    const name = String(m[2] || '').trim();
    return {
      role,
      name: name || role,
      label: name ? `${role} ${name}` : role,
    };
  }
  return {
    role: '主教练',
    name: clean || '主教练',
    label: clean ? `主教练 ${clean}` : '主教练',
  };
}

function parseActorSpec(rawSpec, commentName) {
  const s = String(rawSpec || '').trim();
  const cName = String(commentName || '').trim();

  // 球队官员（统一「教练」→「主教练」，同时兼容领队 / 助理教练 / 队医）
  const offPref = s.match(/^官员\s*[:：]\s*(.+)$/);
  if (offPref) {
    const rawBody = offPref[1].trim() || cName;
    const parsed = parseOfficialRoleAndName(rawBody);
    return {
      is_official: true,
      official_role: parsed.role,
      official_name: parsed.name,
      official_label: parsed.label,
      jersey: '',
      name: parsed.label,
    };
  }
  const offRole = s.match(/^(主教练|助理教练|领队|教练|队医)\s*(.*)$/);
  if (offRole) {
    const combined = `${offRole[1]}${offRole[2] ? ` ${offRole[2].trim()}` : cName ? ` ${cName}` : ''}`.trim();
    const parsed = parseOfficialRoleAndName(combined);
    return {
      is_official: true,
      official_role: parsed.role,
      official_name: parsed.name,
      official_label: parsed.label,
      jersey: '',
      name: parsed.label,
    };
  }

  // 纯号码
  const mNumOnly = s.match(/^#?(\d+)号?$/);
  if (mNumOnly) {
    return { is_official: false, jersey: String(parseInt(mNumOnly[1], 10)), name: cName };
  }
  // 号码 + 姓名
  const mNumName = s.match(/^#?(\d+)号?\s+(.+)$/);
  if (mNumName) {
    return { is_official: false, jersey: String(parseInt(mNumName[1], 10)), name: mNumName[2].trim() || cName };
  }
  // 纯姓名
  return { is_official: false, jersey: '', name: s || cName };
}

function parseEventLine(rawLine, lineNo) {
  const trimmed = String(rawLine || '').trim();
  if (!trimmed) return null;

  // 提取行尾 # 注释（用于传递球员姓名或换人双姓名「换上 / 换下」）
  let body = trimmed;
  let comment = '';
  const hashIdx = trimmed.indexOf('#');
  if (hashIdx >= 0) {
    body = trimmed.slice(0, hashIdx).trim();
    comment = trimmed.slice(hashIdx + 1).trim();
  }

  // <主|客> <时间> <事件类型> <主体...>
  const m = body.match(/^(主队?|客队?|home|away|H|A)\s+(半场|HT|赛后|完场后|FT|\d+(?:\s*\+\s*\d+)?['′]?)\s+(\S+)\s+(.+)$/i);
  if (!m) {
    return { error: `第 ${lineNo} 行无法解析：「${trimmed.slice(0, 60)}」`, line_no: lineNo, raw: trimmed };
  }

  const sideRaw = m[1].toLowerCase();
  const side = sideRaw.startsWith('主') || sideRaw === 'home' || sideRaw === 'h' ? 'home' : 'away';

  const timeRaw = m[2].replace(/['′\s]/g, '').toUpperCase();
  let isHalftime = false;
  let isPostmatch = false;
  let minute = 0;
  let extraMinute = 0;
  if (timeRaw === '赛后' || timeRaw === '完场后' || timeRaw === 'FT') {
    isPostmatch = true;
  } else if (timeRaw === '半场' || timeRaw === 'HT') {
    isHalftime = true;
  } else {
    const tm = timeRaw.match(/^(\d+)(?:\+(\d+))?$/);
    if (!tm) {
      return { error: `第 ${lineNo} 行时间格式无效：「${m[2]}」`, line_no: lineNo, raw: trimmed };
    }
    minute = Math.min(180, Math.max(0, parseInt(tm[1], 10)));
    extraMinute = tm[2] ? Math.min(30, Math.max(0, parseInt(tm[2], 10))) : 0;
  }

  const typeKey = m[3].trim().toLowerCase();
  const eventType = EVENT_ALIAS_MAP.get(typeKey);
  if (!eventType) {
    return { error: `第 ${lineNo} 行不支持的事件类型：「${m[3]}」`, line_no: lineNo, raw: trimmed };
  }

  const rest = m[4].trim();
  let actor = null;
  let related = null;
  let note = '';

  if (eventType === 'substitution') {
    // 解析换人注释「换上姓名 / 换下姓名」
    let inComment = '';
    let outComment = '';
    if (comment) {
      const cParts = comment.split(/\s*[/／|]\s*/);
      inComment = (cParts[0] || '').trim();
      outComment = (cParts[1] || '').trim();
    }
    // 支持：3上 44下 | 44下 3上 | 3上/44下 | 3 44 | 3->44 | 3/44
    const mInOut = rest.match(/^(.+?)\s*上\s+(.+?)\s*下$/);
    const mOutIn = rest.match(/^(.+?)\s*下\s+(.+?)\s*上$/);
    const mArrow = rest.match(/^(\S+?)\s*(?:->|→|\/|／)\s*(\S+)$/);
    const mTwo = rest.match(/^(\S+)\s+(\S+)$/);
    if (mInOut) {
      actor = parseActorSpec(mInOut[1], inComment);
      related = parseActorSpec(mInOut[2], outComment);
    } else if (mOutIn) {
      actor = parseActorSpec(mOutIn[2], inComment);
      related = parseActorSpec(mOutIn[1], outComment);
    } else if (mArrow) {
      actor = parseActorSpec(mArrow[1].replace(/上$/, ''), inComment);
      related = parseActorSpec(mArrow[2].replace(/下$/, ''), outComment);
    } else if (mTwo) {
      actor = parseActorSpec(mTwo[1].replace(/上$/, ''), inComment);
      related = parseActorSpec(mTwo[2].replace(/下$/, ''), outComment);
    } else {
      actor = parseActorSpec(rest.replace(/上$/, ''), inComment);
    }
  } else if (eventType === 'goal' || eventType === 'penalty_goal') {
    // 支持可选助攻：主 24 进 19 助 7 / 主 24 进 19 助7
    let mainPart = rest;
    let assistPart = '';
    const mAst = rest.match(/^(.+?)\s+(?:助攻|助|ast)\s*[:：]?\s*(\S+)$/i);
    if (mAst) {
      mainPart = mAst[1].trim();
      assistPart = mAst[2].trim();
    }
    let mainComment = comment;
    let astComment = '';
    if (assistPart && comment.includes('/')) {
      const cp = comment.split(/\s*[/／|]\s*/);
      mainComment = (cp[0] || '').trim();
      astComment = (cp[1] || '').trim();
    }
    actor = parseActorSpec(mainPart, mainComment);
    if (assistPart) {
      related = parseActorSpec(assistPart, astComment);
    }
  } else {
    actor = parseActorSpec(rest, comment);
  }

  if (actor && actor.is_official) {
    if (eventType !== 'yellow_card' && eventType !== 'second_yellow_red' && eventType !== 'red_card') {
      return { error: `第 ${lineNo} 行：球队官员仅支持红黄牌事件`, line_no: lineNo, raw: trimmed };
    }
    note = `官员:${actor.official_label}`;
  }

  return {
    line_no: lineNo,
    raw: trimmed,
    side,
    is_halftime: isHalftime,
    is_postmatch: isPostmatch,
    minute,
    extra_minute: extraMinute,
    event_type: eventType,
    actor,
    related,
    note,
  };
}

function parseBatchTextToBlocks(rawText, options = {}) {
  const singleMatchOnly = Boolean(options.singleMatchOnly);
  const lines = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const blocks = [];
  let cur = null;

  const ensureBlock = (startLine) => {
    if (!cur) {
      cur = {
        start_line: startLine,
        header: null,
        match_no: '',
        raw_stage: '',
        raw_round: '',
        match_time: '',
        venue: '',
        penalty: null,
        referee_name: '',
        ar1_name: '',
        ar2_name: '',
        fourth_name: '',
        notes: '',
        home_lineup_tokens: [],
        away_lineup_tokens: [],
        events: [],
        parse_errors: [],
      };
      blocks.push(cur);
    }
    return cur;
  };

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const line = lines[i].trim();
    if (!line) continue;
    if (/^[-=—─]{3,}$/.test(line)) {
      if (!singleMatchOnly) cur = null;
      continue;
    }
    if (/^(\/\/|#|上半场$|下半场$|加时赛$|点球大战$|赛后$)/.test(line)) continue;

    // 忽略足球中国信息页固定元数据行
    if (/^(赛事|赛制|城市)\s*[:：]/.test(line)) continue;

    // 比赛头行
    const mMatchKey = line.match(/^(?:比赛|对阵|场次)\s*[:：]\s*(.+)$/);
    if (mMatchKey && !singleMatchOnly) {
      const hdr = parseMatchHeaderText(mMatchKey[1]);
      cur = null;
      const b = ensureBlock(lineNo);
      if (hdr) {
        b.header = hdr;
      } else {
        b.parse_errors.push(`第 ${lineNo} 行「比赛」格式无法识别，请使用「主队 比分-比分 客队」或「主队 vs 客队」`);
      }
      continue;
    }

    // 键值字段行
    const kv = line.match(/^([^\s:：]{1,10})\s*[:：]\s*(.*)$/);
    if (kv) {
      const k = kv[1].trim();
      const v = kv[2].trim();
      const b = ensureBlock(lineNo);
      if (k === '场序' || k === '场序号') {
        b.match_no = v.replace(/[^\d]/g, '').slice(0, 10);
        continue;
      }
      if (k === '阶段') {
        b.raw_stage = v;
        continue;
      }
      if (k === '轮次') {
        b.raw_round = v;
        continue;
      }
      if (k === '时间' || k === '开球时间') {
        b.match_time = normalizeImportedMatchTime(v);
        continue;
      }
      if (k === '场地' || k === '地点') {
        b.venue = normalizeImportedVenue(v);
        continue;
      }
      if (k === '点球' || k === '点球大战') {
        b.penalty = parsePenaltyPair(v);
        continue;
      }
      if (k === '主裁判' || k === '主裁') {
        b.referee_name = v;
        continue;
      }
      if (k === '第一助理裁判' || k === '一助' || k === '边裁1') {
        b.ar1_name = v;
        continue;
      }
      if (k === '第二助理裁判' || k === '二助' || k === '边裁2') {
        b.ar2_name = v;
        continue;
      }
      if (k === '第四官员' || k === '四官') {
        b.fourth_name = v;
        continue;
      }
      if (k === '备注') {
        b.notes = v.slice(0, 300);
        continue;
      }
      if (k === '主首发' || k === '主队首发') {
        b.home_lineup_tokens = parseLineupTokens(v);
        continue;
      }
      if (k === '客首发' || k === '客队首发') {
        b.away_lineup_tokens = parseLineupTokens(v);
        continue;
      }
    }

    // 未加「比赛:」前缀的独立比分/对阵行（非事件行）
    if (!singleMatchOnly && !/^(主队?|客队?|home|away|H|A)\s+(半场|HT|赛后|完场后|FT|\d)/i.test(line)) {
      const autoHdr = parseMatchHeaderText(line);
      if (autoHdr) {
        cur = null;
        const b = ensureBlock(lineNo);
        b.header = autoHdr;
        continue;
      }
    }

    // 赛况事件行
    const b = ensureBlock(lineNo);
    const parsedEv = parseEventLine(line, lineNo);
    if (parsedEv) {
      if (parsedEv.error) b.parse_errors.push(parsedEv.error);
      else b.events.push(parsedEv);
    }
  }

  return blocks;
}

function buildArchiveMatchResolverContext(archiveId) {
  const archive = db.get('SELECT * FROM archives WHERE id = ?', [archiveId]);
  if (!archive) return null;

  const allTeams = db.all('SELECT id, name, name_en, category, logo_url FROM teams');
  const enrolledRows = db.all('SELECT team_id, group_name FROM archive_teams WHERE archive_id = ?', [archiveId]);
  const enrolledTeamMap = new Map(enrolledRows.map((r) => [Number(r.team_id), r.group_name || '']));

  const allPlayers = db.all(
    'SELECT id, name, jersey_number, college_team_id, hometown_team_id, hometown_team_ids_json, career_status FROM players'
  );
  const rosterRows = db.all(
    `SELECT ar.team_id, ar.player_id, COALESCE(NULLIF(ar.jersey_number, ''), p.jersey_number, '') AS jersey_number, p.name AS player_name
     FROM archive_rosters ar
     INNER JOIN players p ON p.id = ar.player_id
     WHERE ar.archive_id = ?`,
    [archiveId]
  );

  const rosterByTeam = new Map();
  for (const r of rosterRows) {
    const tid = Number(r.team_id);
    if (!rosterByTeam.has(tid)) rosterByTeam.set(tid, []);
    rosterByTeam.get(tid).push({
      player_id: Number(r.player_id),
      name: r.player_name || '',
      norm_name: normalizePersonName(r.player_name),
      jersey: normalizeJersey(r.jersey_number),
    });
  }

  const officialRows = db.all(
    'SELECT id, team_id, role, name FROM archive_officials WHERE archive_id = ?',
    [archiveId]
  );
  const officialsByTeam = new Map();
  for (const o of officialRows) {
    const tid = Number(o.team_id);
    if (!officialsByTeam.has(tid)) officialsByTeam.set(tid, []);
    officialsByTeam.get(tid).push({
      id: Number(o.id),
      role: normalizeOfficialRole(o.role),
      name: o.name || '',
      norm_name: normalizePersonName(o.name),
    });
  }

  const playersByTeam = new Map();
  for (const p of allPlayers) {
    const pid = Number(p.id);
    const rec = {
      player_id: pid,
      name: p.name || '',
      norm_name: normalizePersonName(p.name),
      jersey: normalizeJersey(p.jersey_number),
      career_status: p.career_status || '现役',
    };
    const tids = new Set();
    if (p.college_team_id) tids.add(Number(p.college_team_id));
    for (const htid of parseHometownTeamIds(p)) tids.add(htid);
    for (const tid of tids) {
      if (!playersByTeam.has(tid)) playersByTeam.set(tid, []);
      playersByTeam.get(tid).push(rec);
    }
  }

  const referees = db.all('SELECT id, name FROM referees');
  const refByName = new Map(referees.map((r) => [normalizePersonName(r.name), { id: Number(r.id), name: r.name }]));

  const existingMatches = db.all(
    'SELECT id, match_no, stage, round_name, match_time, home_team_id, away_team_id FROM matches WHERE archive_id = ?',
    [archiveId]
  );

  const preferCat = String(archive.event_type || '') === '老乡杯' ? '老乡杯足球队' : '书院足球队';

  function resolveTeam(rawName) {
    const q = String(rawName || '').trim();
    if (!q) return null;
    const qLower = q.toLowerCase();
    const qNorm = normalizeTeamKey(q);

    // 1. 精确匹配中文名或英文名
    const exact = allTeams.filter(
      (t) => String(t.name || '').trim().toLowerCase() === qLower || String(t.name_en || '').trim().toLowerCase() === qLower
    );
    if (exact.length === 1) return exact[0];

    // 2. 去后缀标准化匹配
    const normHits = allTeams.filter((t) => normalizeTeamKey(t.name) === qNorm && qNorm.length > 0);
    if (normHits.length === 1) return normHits[0];
    if (normHits.length > 1) {
      const enrolledPref = normHits.filter((t) => enrolledTeamMap.has(Number(t.id)));
      if (enrolledPref.length === 1) return enrolledPref[0];
      const catPref = normHits.filter((t) => t.category === preferCat);
      if (catPref.length === 1) return catPref[0];
    }

    // 3. 唯一子串包含匹配
    if (qNorm.length >= 2) {
      const subHits = allTeams.filter((t) => {
        const tn = normalizeTeamKey(t.name);
        return tn && (tn.includes(qNorm) || qNorm.includes(tn));
      });
      if (subHits.length === 1) return subHits[0];
      if (subHits.length > 1) {
        const enrolledPref = subHits.filter((t) => enrolledTeamMap.has(Number(t.id)));
        if (enrolledPref.length === 1) return enrolledPref[0];
        const catPref = subHits.filter((t) => t.category === preferCat);
        if (catPref.length === 1) return catPref[0];
      }
    }
    return null;
  }

  return {
    archive,
    allTeams,
    teamById: new Map(allTeams.map((t) => [Number(t.id), t])),
    enrolledTeamMap,
    rosterByTeam,
    officialsByTeam,
    playersByTeam,
    allPlayers,
    refByName,
    existingMatches,
    resolveTeam,
  };
}

function createPlayerPlanner(ctx, autoCreatePlayers) {
  // 记录本次批量导入中规划新建的虚拟球员（同队同号/同姓名去重）与待自动加入本届球队的官员
  const plannedNewPlayers = []; // [{ temp_key, team_id, jersey, name }]
  const plannedNewMap = new Map();
  const plannedEnrollKeys = new Set();
  const plannedNewOfficials = []; // [{ team_id, role, name, norm_name }]
  const plannedOfficialKeys = new Set();

  function resolveActor(teamId, actorSpec) {
    if (!actorSpec) return { status: 'empty' };
    if (actorSpec.is_official) {
      const tid = Number(teamId);
      const role = normalizeOfficialRole(actorSpec.official_role);
      const offName = String(actorSpec.official_name || actorSpec.official_label || '').trim().slice(0, 50);
      const normOffName = normalizePersonName(offName);
      const label = offName && offName !== role ? `${role} ${offName}` : role;
      const existingList = (ctx.officialsByTeam && ctx.officialsByTeam.get(tid)) || [];
      const alreadyExists = normOffName && existingList.some((o) => o.norm_name === normOffName);
      const offKey = `${tid}:${normOffName}`;
      if (!alreadyExists && normOffName && offName !== role && !plannedOfficialKeys.has(offKey)) {
        plannedOfficialKeys.add(offKey);
        plannedNewOfficials.push({
          team_id: tid,
          role,
          name: offName,
          norm_name: normOffName,
        });
      }
      return {
        status: 'official',
        player_id: null,
        official_role: role,
        official_name: offName,
        display_name: label,
        note: `官员:${label}`,
      };
    }

    const tid = Number(teamId);
    const jersey = normalizeJersey(actorSpec.jersey);
    const rawName = String(actorSpec.name || '').trim();
    const normName = normalizePersonName(rawName);
    const roster = ctx.rosterByTeam.get(tid) || [];
    const teamPool = ctx.playersByTeam.get(tid) || [];

    // 1. 优先在本届参赛名单匹配（号码优先，其次姓名）
    if (jersey) {
      const byJersey = roster.filter((r) => r.jersey && r.jersey === jersey);
      if (byJersey.length === 1) {
        return {
          status: 'matched_roster',
          player_id: byJersey[0].player_id,
          display_name: byJersey[0].name,
          jersey: byJersey[0].jersey,
        };
      }
      if (byJersey.length > 1 && normName) {
        const byName = byJersey.find((r) => r.norm_name === normName);
        if (byName) {
          return { status: 'matched_roster', player_id: byName.player_id, display_name: byName.name, jersey: byName.jersey };
        }
      }
    }
    if (normName) {
      const byName = roster.find((r) => r.norm_name === normName);
      if (byName) {
        return { status: 'matched_roster', player_id: byName.player_id, display_name: byName.name, jersey: byName.jersey };
      }
    }

    // 2. 在该球队历史注册球员库匹配（若带姓名优先防不同届同号撞车，并自动补加入本届名单）
    let poolHit = null;
    if (normName) {
      poolHit = teamPool.find((p) => p.norm_name === normName) || null;
    }
    if (!poolHit && jersey) {
      const jHits = teamPool.filter((p) => p.jersey && p.jersey === jersey);
      if (jHits.length === 1 && (!normName || jHits[0].norm_name === normName || jHits[0].norm_name.includes(normName) || normName.includes(jHits[0].norm_name))) {
        poolHit = jHits[0];
      } else if (jHits.length === 1 && !normName) {
        poolHit = jHits[0];
      }
    }
    if (poolHit) {
      plannedEnrollKeys.add(`${tid}:${poolHit.player_id}`);
      return {
        status: 'matched_team_auto_enroll',
        player_id: poolHit.player_id,
        display_name: poolHit.name,
        jersey: jersey || poolHit.jersey,
        need_enroll: true,
      };
    }

    // 3. 若允许自动建档未注册球员
    if (autoCreatePlayers && (rawName || jersey)) {
      const tempKey = jersey ? `${tid}:j:${jersey}:${normName || ''}` : `${tid}:n:${normName}`;
      // 同批次内若号码相同且姓名兼容则复用同一个待建档球员
      let existingPlan = plannedNewMap.get(tempKey);
      if (!existingPlan && jersey) {
        existingPlan = plannedNewPlayers.find(
          (p) => p.team_id === tid && p.jersey === jersey && (!normName || !p.norm_name || p.norm_name === normName)
        );
      }
      if (!existingPlan && normName) {
        existingPlan = plannedNewPlayers.find((p) => p.team_id === tid && p.norm_name === normName);
      }
      if (!existingPlan) {
        const cleanName = rawName || `${jersey}号球员`;
        existingPlan = {
          temp_key: tempKey,
          team_id: tid,
          jersey,
          name: cleanName.slice(0, 50),
          norm_name: normalizePersonName(cleanName),
        };
        plannedNewPlayers.push(existingPlan);
        plannedNewMap.set(tempKey, existingPlan);
      } else if (rawName && existingPlan.name.endsWith('号球员')) {
        existingPlan.name = rawName.slice(0, 50);
        existingPlan.norm_name = normalizePersonName(existingPlan.name);
      }
      return {
        status: 'auto_create',
        temp_key: existingPlan.temp_key,
        player_id: null,
        display_name: existingPlan.name,
        jersey: existingPlan.jersey,
      };
    }

    return {
      status: 'unmatched',
      player_id: null,
      display_name: rawName || (jersey ? `${jersey}号` : '未知球员'),
      jersey,
    };
  }

  return { resolveActor, plannedNewPlayers, plannedEnrollKeys, plannedNewOfficials };
}

function findExistingMatchInArchive(existingMatches, matchNo, homeTeamId, awayTeamId, matchTime, roundName) {
  if (matchNo) {
    const byNo = existingMatches.find((m) => String(m.match_no || '') === String(matchNo));
    if (byNo) return byNo;
  }
  const datePart = String(matchTime || '').slice(0, 10);
  if (datePart && /^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    const byPairDate = existingMatches.find(
      (m) =>
        Number(m.home_team_id) === Number(homeTeamId) &&
        Number(m.away_team_id) === Number(awayTeamId) &&
        String(m.match_time || '').slice(0, 10) === datePart
    );
    if (byPairDate) return byPairDate;
  }
  if (roundName) {
    const byPairRound = existingMatches.find(
      (m) =>
        Number(m.home_team_id) === Number(homeTeamId) &&
        Number(m.away_team_id) === Number(awayTeamId) &&
        String(m.round_name || '') === String(roundName)
    );
    if (byPairRound) return byPairRound;
  }
  return null;
}

function runArchiveMatchesBatchImport(archiveId, rawText, options = {}, user = null) {
  const ctx = buildArchiveMatchResolverContext(archiveId);
  if (!ctx) return { status: 404, error: '赛事不存在' };

  const dryRun = Boolean(options.dry_run);
  const duplicateMode = ['update', 'skip', 'create'].includes(options.duplicate_mode) ? options.duplicate_mode : 'update';
  const eventsMode = options.events_mode === 'append' ? 'append' : 'replace';
  const autoCreatePlayers = options.auto_create_players !== false;
  const autoEnrollTeams = options.auto_enroll_teams !== false;

  const blocks = parseBatchTextToBlocks(rawText, { singleMatchOnly: false });
  if (!blocks.length) {
    return { status: 400, error: '未识别到有效比赛内容，请检查粘贴格式（每场需以「比赛: 主队 比分-比分 客队」开头）' };
  }

  const planner = createPlayerPlanner(ctx, autoCreatePlayers);
  const halfMin = Math.min(90, Math.max(5, Number(ctx.archive.half_time_minutes || 45)));
  const previewItems = [];
  let fatalCount = 0;

  for (let idx = 0; idx < blocks.length; idx++) {
    const b = blocks[idx];
    const errors = [...b.parse_errors];
    const warnings = [];

    if (!b.header) {
      errors.push('缺少「比赛: 主队 比分-比分 客队」首行');
    }

    const homeTeam = b.header ? ctx.resolveTeam(b.header.home_name) : null;
    const awayTeam = b.header ? ctx.resolveTeam(b.header.away_name) : null;
    if (b.header && !homeTeam) errors.push(`未找到主队「${b.header.home_name}」（请先在球队管理中注册该球队）`);
    if (b.header && !awayTeam) errors.push(`未找到客队「${b.header.away_name}」（请先在球队管理中注册该球队）`);
    if (homeTeam && awayTeam && Number(homeTeam.id) === Number(awayTeam.id)) {
      errors.push('主队与客队解析为同一支球队，请核对队名');
    }

    const { stage, round_name: rawRoundName } = parseStageAndRound(b.raw_stage, b.raw_round);
    let roundName = rawRoundName;
    if (stage === '小组赛' && roundName && !/组/.test(roundName) && homeTeam && awayTeam) {
      const hg = ctx.enrolledTeamMap.get(Number(homeTeam.id)) || '';
      const ag = ctx.enrolledTeamMap.get(Number(awayTeam.id)) || '';
      if (hg && hg === ag) roundName = `${hg}${roundName}`;
    }

    const homePen =
      b.penalty ? b.penalty.home : b.header && b.header.home_penalty_score !== null ? b.header.home_penalty_score : null;
    const awayPen =
      b.penalty ? b.penalty.away : b.header && b.header.away_penalty_score !== null ? b.header.away_penalty_score : null;

    const existing =
      homeTeam && awayTeam
        ? findExistingMatchInArchive(ctx.existingMatches, b.match_no, homeTeam.id, awayTeam.id, b.match_time, roundName)
        : null;

    let action = 'create';
    if (existing) {
      if (duplicateMode === 'skip') action = 'skip';
      else if (duplicateMode === 'update') action = 'update';
    }

    const resolveRef = (nm) => {
      if (!nm) return null;
      const hit = ctx.refByName.get(normalizePersonName(nm));
      if (!hit) warnings.push(`裁判「${nm}」尚未在裁判员管理中注册，已跳过指派`);
      return hit ? hit.id : null;
    };
    const refId = resolveRef(b.referee_name);
    const ar1Id = resolveRef(b.ar1_name);
    const ar2Id = resolveRef(b.ar2_name);
    const fourthId = resolveRef(b.fourth_name);

    const resolvedEvents = [];
    let evHomeGoals = 0;
    let evAwayGoals = 0;

    if (homeTeam && awayTeam) {
      for (const ev of b.events) {
        const tid = ev.side === 'home' ? Number(homeTeam.id) : Number(awayTeam.id);
        const actorRes = planner.resolveActor(tid, ev.actor);
        const relRes = ev.related ? planner.resolveActor(tid, ev.related) : null;

        if (actorRes.status === 'unmatched') {
          errors.push(`第 ${ev.line_no} 行未匹配到球员「${actorRes.jersey ? `${actorRes.jersey}号 ` : ''}${actorRes.display_name}」`);
        }
        if (relRes && relRes.status === 'unmatched') {
          warnings.push(`第 ${ev.line_no} 行关联球员未匹配「${relRes.jersey ? `${relRes.jersey}号 ` : ''}${relRes.display_name}」`);
        }

        if (ev.event_type === 'goal' || ev.event_type === 'penalty_goal') {
          if (ev.side === 'home') evHomeGoals += 1;
          else evAwayGoals += 1;
        } else if (ev.event_type === 'own_goal') {
          if (ev.side === 'home') evAwayGoals += 1;
          else evHomeGoals += 1;
        }

        resolvedEvents.push({
          ...ev,
          team_id: tid,
          actor_resolved: actorRes,
          related_resolved: relRes,
        });
      }
    }

    const resolvedHomeLineup = [];
    const resolvedAwayLineup = [];
    if (homeTeam && b.home_lineup_tokens.length) {
      for (const tok of b.home_lineup_tokens.slice(0, 11)) {
        const r = planner.resolveActor(Number(homeTeam.id), { is_official: false, jersey: tok.jersey, name: tok.name });
        if (r.status === 'unmatched') warnings.push(`主队首发未匹配「${tok.jersey || tok.name}」`);
        else resolvedHomeLineup.push(r);
      }
    }
    if (awayTeam && b.away_lineup_tokens.length) {
      for (const tok of b.away_lineup_tokens.slice(0, 11)) {
        const r = planner.resolveActor(Number(awayTeam.id), { is_official: false, jersey: tok.jersey, name: tok.name });
        if (r.status === 'unmatched') warnings.push(`客队首发未匹配「${tok.jersey || tok.name}」`);
        else resolvedAwayLineup.push(r);
      }
    }

    // 校验赛况进球数与比赛比分
    let scoreCheck = 'none';
    if (b.header && b.header.status === 'completed' && resolvedEvents.length > 0) {
      if (evHomeGoals === b.header.home_score && evAwayGoals === b.header.away_score) {
        scoreCheck = 'ok';
      } else {
        scoreCheck = 'mismatch';
        warnings.push(
          `事件进球统计（${evHomeGoals}:${evAwayGoals}）与比赛比分（${b.header.home_score}:${b.header.away_score}）不一致，请核对是否漏录进球或乌龙`
        );
      }
    }

    if (errors.length) fatalCount += 1;

    previewItems.push({
      index: idx + 1,
      action,
      existing_match_id: existing ? Number(existing.id) : null,
      match_no: b.match_no,
      stage,
      round_name: roundName,
      match_time: b.match_time,
      venue: b.venue,
      home_team_id: homeTeam ? Number(homeTeam.id) : null,
      home_team_name: homeTeam ? homeTeam.name : b.header ? b.header.home_name : '',
      away_team_id: awayTeam ? Number(awayTeam.id) : null,
      away_team_name: awayTeam ? awayTeam.name : b.header ? b.header.away_name : '',
      status: b.header ? b.header.status : 'scheduled',
      home_score: b.header ? b.header.home_score : null,
      away_score: b.header ? b.header.away_score : null,
      home_penalty_score: homePen,
      away_penalty_score: awayPen,
      referee_id: refId,
      assistant_referee_1_id: ar1Id,
      assistant_referee_2_id: ar2Id,
      fourth_official_id: fourthId,
      notes: b.notes,
      score_check: scoreCheck,
      event_home_goals: evHomeGoals,
      event_away_goals: evAwayGoals,
      events_count: resolvedEvents.length,
      home_lineup_count: resolvedHomeLineup.length,
      away_lineup_count: resolvedAwayLineup.length,
      events: resolvedEvents,
      home_lineup: resolvedHomeLineup,
      away_lineup: resolvedAwayLineup,
      warnings,
      errors,
    });
  }

  const summaryBase = {
    dry_run: dryRun,
    archive_id: Number(archiveId),
    archive_title: ctx.archive.title,
    matches_total: previewItems.length,
    valid_matches: previewItems.filter((it) => it.errors.length === 0).length,
    error_matches: fatalCount,
    events_total: previewItems.reduce((sum, it) => sum + it.events_count, 0),
    planned_new_players: planner.plannedNewPlayers.map((p) => ({
      team_id: p.team_id,
      team_name: (ctx.teamById.get(p.team_id) && ctx.teamById.get(p.team_id).name) || '',
      jersey: p.jersey,
      name: p.name,
    })),
    planned_new_officials: planner.plannedNewOfficials.map((o) => ({
      team_id: o.team_id,
      team_name: (ctx.teamById.get(o.team_id) && ctx.teamById.get(o.team_id).name) || '',
      role: o.role,
      name: o.name,
    })),
    planned_enroll_count: planner.plannedEnrollKeys.size + planner.plannedNewPlayers.length,
  };

  if (dryRun) {
    return {
      status: 200,
      payload: {
        ...summaryBase,
        items: previewItems.map((it) => ({
          index: it.index,
          action: it.action,
          existing_match_id: it.existing_match_id,
          match_no: it.match_no,
          stage: it.stage,
          round_name: it.round_name,
          match_time: it.match_time,
          venue: it.venue,
          home_team_name: it.home_team_name,
          away_team_name: it.away_team_name,
          status: it.status,
          home_score: it.home_score,
          away_score: it.away_score,
          home_penalty_score: it.home_penalty_score,
          away_penalty_score: it.away_penalty_score,
          score_check: it.score_check,
          event_home_goals: it.event_home_goals,
          event_away_goals: it.event_away_goals,
          events_count: it.events_count,
          home_lineup_count: it.home_lineup_count,
          away_lineup_count: it.away_lineup_count,
          events_preview: it.events.map((e) => ({
            side: e.side,
            minute: e.is_postmatch ? '赛后' : e.is_halftime ? '半场' : e.extra_minute ? `${e.minute}+${e.extra_minute}'` : `${e.minute}'`,
            event_type: e.event_type,
            actor_name: e.actor_resolved.display_name || '',
            actor_jersey: e.actor_resolved.jersey || '',
            actor_status: e.actor_resolved.status,
            related_name: e.related_resolved ? e.related_resolved.display_name || '' : '',
            related_jersey: e.related_resolved ? e.related_resolved.jersey || '' : '',
          })),
          warnings: it.warnings,
          errors: it.errors,
        })),
      },
    };
  }

  if (fatalCount > 0) {
    return {
      status: 400,
      error: `存在 ${fatalCount} 场比赛解析或匹配错误，请先根据预览提示修正后再导入`,
      payload: { ...summaryBase, items: previewItems },
    };
  }

  const now = db.nowIso();
  const createdTempPlayerIds = new Map();
  let createdMatches = 0;
  let updatedMatches = 0;
  let skippedMatches = 0;
  let insertedEvents = 0;
  let createdPlayersCount = 0;
  let createdOfficialsCount = 0;

  db.transaction(() => {
    // 1. 若开启自动建档，先创建未注册球员并自动加入本届赛事参赛名单
    for (const np of planner.plannedNewPlayers) {
      const teamRow = ctx.teamById.get(np.team_id);
      const isHometown = teamRow && teamRow.category === '老乡杯足球队';
      const collegeTeamId = isHometown ? null : np.team_id;
      const hometownTeamId = isHometown ? np.team_id : null;
      const hometownIdsJson = isHometown ? JSON.stringify([np.team_id]) : '[]';

      const insP = db.run(
        `INSERT INTO players (
          name, student_id, class_name, photo_url, position, jersey_number, career_status, is_special_athlete,
          college_team_id, hometown_team_id, hometown_team_ids_json,
          base_goals, base_assists, base_honors, honors_json, bio, created_at, updated_at
        ) VALUES (?, '', '', '', '', ?, '现役', 0, ?, ?, ?, 0, 0, 0, '[]', '', ?, ?)`,
        [np.name, np.jersey, collegeTeamId, hometownTeamId, hometownIdsJson, now, now],
        { persist: false }
      );
      const newPid = Number(insP.lastInsertRowid);
      createdTempPlayerIds.set(np.temp_key, newPid);
      createdPlayersCount += 1;

      if (autoEnrollTeams) {
        db.run(
          `INSERT OR IGNORE INTO archive_teams (archive_id, team_id, group_name, created_at) VALUES (?, ?, '', ?)`,
          [archiveId, np.team_id, now],
          { persist: false }
        );
      }
      db.run(
        `INSERT OR IGNORE INTO archive_rosters (archive_id, team_id, player_id, jersey_number, position, is_captain, is_goalkeeper, created_at)
         VALUES (?, ?, ?, ?, '', 0, 0, ?)`,
        [archiveId, np.team_id, newPid, np.jersey, now],
        { persist: false }
      );
    }

    // 2. 将库内已有但未入本届名单的匹配球员自动补加入本届参赛名单
    for (const key of planner.plannedEnrollKeys) {
      const [tidStr, pidStr] = key.split(':');
      const tid = Number(tidStr);
      const pid = Number(pidStr);
      if (!tid || !pid) continue;
      if (autoEnrollTeams) {
        db.run(
          `INSERT OR IGNORE INTO archive_teams (archive_id, team_id, group_name, created_at) VALUES (?, ?, '', ?)`,
          [archiveId, tid, now],
          { persist: false }
        );
      }
      const pRow = db.get('SELECT jersey_number FROM players WHERE id = ?', [pid]);
      db.run(
        `INSERT OR IGNORE INTO archive_rosters (archive_id, team_id, player_id, jersey_number, position, is_captain, is_goalkeeper, created_at)
         VALUES (?, ?, ?, ?, '', 0, 0, ?)`,
        [archiveId, tid, pid, (pRow && pRow.jersey_number) || '', now],
        { persist: false }
      );
    }

    // 2.5. 自动将赛况中出现的球队官员（主教练/领队等）加入到当届赛事对应参赛球队的官员名单中
    for (const no of planner.plannedNewOfficials) {
      if (autoEnrollTeams) {
        db.run(
          `INSERT OR IGNORE INTO archive_teams (archive_id, team_id, group_name, created_at) VALUES (?, ?, '', ?)`,
          [archiveId, no.team_id, now],
          { persist: false }
        );
      }
      db.run(
        `INSERT INTO archive_officials (
          archive_id, team_id, role, name, student_id, class_name, contact, photo_url, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, '', '', '', '', 0, ?, ?)`,
        [archiveId, no.team_id, no.role, no.name, now, now],
        { persist: false }
      );
      createdOfficialsCount += 1;
    }

    const resolveFinalPlayerId = (resObj) => {
      if (!resObj) return null;
      if (resObj.player_id) return Number(resObj.player_id);
      if (resObj.temp_key && createdTempPlayerIds.has(resObj.temp_key)) {
        return createdTempPlayerIds.get(resObj.temp_key);
      }
      return null;
    };

    // 3. 逐场写入赛程、首发与赛况事件
    for (const it of previewItems) {
      if (it.action === 'skip') {
        skippedMatches += 1;
        continue;
      }

      if (autoEnrollTeams) {
        db.run(
          `INSERT OR IGNORE INTO archive_teams (archive_id, team_id, group_name, created_at) VALUES (?, ?, '', ?)`,
          [archiveId, it.home_team_id, now],
          { persist: false }
        );
        db.run(
          `INSERT OR IGNORE INTO archive_teams (archive_id, team_id, group_name, created_at) VALUES (?, ?, '', ?)`,
          [archiveId, it.away_team_id, now],
          { persist: false }
        );
      }

      let matchId = it.existing_match_id;
      if (it.action === 'update' && matchId) {
        db.run(
          `UPDATE matches
           SET match_no = COALESCE(NULLIF(?, ''), match_no),
               stage = COALESCE(NULLIF(?, ''), stage),
               round_name = COALESCE(NULLIF(?, ''), round_name),
               match_time = COALESCE(NULLIF(?, ''), match_time),
               venue = COALESCE(NULLIF(?, ''), venue),
               home_team_id = ?, away_team_id = ?,
               home_score = ?, away_score = ?,
               home_penalty_score = ?, away_penalty_score = ?,
               referee_id = COALESCE(?, referee_id),
               assistant_referee_1_id = COALESCE(?, assistant_referee_1_id),
               assistant_referee_2_id = COALESCE(?, assistant_referee_2_id),
               fourth_official_id = COALESCE(?, fourth_official_id),
               status = ?,
               notes = COALESCE(NULLIF(?, ''), notes),
               updated_at = ?
           WHERE id = ?`,
          [
            it.match_no,
            it.stage,
            it.round_name,
            it.match_time,
            it.venue,
            it.home_team_id,
            it.away_team_id,
            it.home_score,
            it.away_score,
            it.home_penalty_score,
            it.away_penalty_score,
            it.referee_id,
            it.assistant_referee_1_id,
            it.assistant_referee_2_id,
            it.fourth_official_id,
            it.status,
            it.notes,
            now,
            matchId,
          ],
          { persist: false }
        );
        updatedMatches += 1;
      } else {
        const insM = db.run(
          `INSERT INTO matches (
            archive_id, match_no, stage, round_name, match_time, venue,
            home_team_id, away_team_id,
            home_score, away_score, home_penalty_score, away_penalty_score,
            referee_id, assistant_referee_1_id, assistant_referee_2_id, fourth_official_id,
            status, notes, sort_order, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
          [
            archiveId,
            it.match_no,
            it.stage,
            it.round_name,
            it.match_time,
            it.venue,
            it.home_team_id,
            it.away_team_id,
            it.home_score,
            it.away_score,
            it.home_penalty_score,
            it.away_penalty_score,
            it.referee_id,
            it.assistant_referee_1_id,
            it.assistant_referee_2_id,
            it.fourth_official_id,
            it.status,
            it.notes,
            now,
            now,
          ],
          { persist: false }
        );
        matchId = Number(insM.lastInsertRowid);
        createdMatches += 1;
      }

      // 首发（若文本中提供了主/客首发）
      if (it.home_lineup.length > 0 || it.away_lineup.length > 0) {
        if (it.home_lineup.length > 0) {
          db.run('DELETE FROM match_lineups WHERE match_id = ? AND team_id = ?', [matchId, it.home_team_id], { persist: false });
          it.home_lineup.forEach((lr, idx2) => {
            const pid = resolveFinalPlayerId(lr);
            if (pid) {
              db.run(
                `INSERT OR IGNORE INTO match_lineups (match_id, team_id, player_id, sort_order, created_at) VALUES (?, ?, ?, ?, ?)`,
                [matchId, it.home_team_id, pid, idx2, now],
                { persist: false }
              );
            }
          });
        }
        if (it.away_lineup.length > 0) {
          db.run('DELETE FROM match_lineups WHERE match_id = ? AND team_id = ?', [matchId, it.away_team_id], { persist: false });
          it.away_lineup.forEach((lr, idx2) => {
            const pid = resolveFinalPlayerId(lr);
            if (pid) {
              db.run(
                `INSERT OR IGNORE INTO match_lineups (match_id, team_id, player_id, sort_order, created_at) VALUES (?, ?, ?, ?, ?)`,
                [matchId, it.away_team_id, pid, idx2, now],
                { persist: false }
              );
            }
          });
        }
      }

      // 赛况事件（仅当该场包含事件或已完赛时写入）
      if (it.events.length > 0) {
        if (eventsMode === 'replace') {
          db.run('DELETE FROM match_events WHERE match_id = ?', [matchId], { persist: false });
        }
        for (const ev of it.events) {
          const pid = resolveFinalPlayerId(ev.actor_resolved);
          const rpid = resolveFinalPlayerId(ev.related_resolved);
          const isPost = ev.is_postmatch ? 1 : 0;
          const isHalf = !isPost && ev.is_halftime ? 1 : 0;
          const minVal = isPost ? halfMin * 2 : isHalf ? halfMin : ev.minute;
          const exVal = isPost || isHalf ? 0 : ev.extra_minute;
          const noteVal = ev.actor_resolved.status === 'official' ? ev.actor_resolved.note : ev.note || '';
          db.run(
            `INSERT INTO match_events (
              match_id, team_id, minute, extra_minute, is_halftime, is_postmatch, event_type,
              player_id, related_player_id, note, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [matchId, ev.team_id, minVal, exVal, isHalf, isPost, ev.event_type, pid, rpid, noteVal, now],
            { persist: false }
          );
          insertedEvents += 1;
        }
      }
    }
  });

  if (user) {
    db.recordAudit(
      user,
      'BATCH_IMPORT_MATCHES',
      `赛事《${ctx.archive.title}》批量快捷导入：新增 ${createdMatches} 场、更新 ${updatedMatches} 场、写入赛况 ${insertedEvents} 条${createdPlayersCount ? `、自动建档 ${createdPlayersCount} 名球员` : ''}${createdOfficialsCount ? `、自动添加 ${createdOfficialsCount} 名官员` : ''}`
    );
  }

  return {
    status: 200,
    payload: {
      ...summaryBase,
      ok: true,
      created_matches: createdMatches,
      updated_matches: updatedMatches,
      skipped_matches: skippedMatches,
      inserted_events: insertedEvents,
      created_players: createdPlayersCount,
      created_officials: createdOfficialsCount,
      message: `批量导入成功：新增 ${createdMatches} 场、更新 ${updatedMatches} 场、写入 ${insertedEvents} 条赛况${createdPlayersCount ? `（自动建档 ${createdPlayersCount} 名新球员）` : ''}${createdOfficialsCount ? `（自动添加 ${createdOfficialsCount} 名球队官员）` : ''}`,
    },
  };
}

function runSingleMatchEventsBatchImport(matchId, rawText, options = {}, user = null) {
  const match = db.get('SELECT * FROM matches WHERE id = ?', [matchId]);
  if (!match) return { status: 404, error: '比赛不存在' };
  if (match.status !== 'completed') {
    return { status: 400, error: '仅已完赛的比赛可批量导入赛况，请先将比赛状态设为「已完赛」' };
  }

  const ctx = buildArchiveMatchResolverContext(Number(match.archive_id));
  if (!ctx) return { status: 404, error: '所属赛事不存在' };

  const dryRun = Boolean(options.dry_run);
  const eventsMode = options.events_mode === 'replace' ? 'replace' : 'append';
  const autoCreatePlayers = options.auto_create_players !== false;

  const blocks = parseBatchTextToBlocks(rawText, { singleMatchOnly: true });
  const block = blocks[0];
  if (!block || (!block.events.length && !block.home_lineup_tokens.length && !block.away_lineup_tokens.length)) {
    return { status: 400, error: '未识别到有效赛况或首发记录，请检查粘贴格式' };
  }

  const planner = createPlayerPlanner(ctx, autoCreatePlayers);
  const halfMin = Math.min(90, Math.max(5, Number(ctx.archive.half_time_minutes || 45)));
  const homeTeamId = Number(match.home_team_id);
  const awayTeamId = Number(match.away_team_id);
  const errors = [...block.parse_errors];
  const warnings = [];
  const resolvedEvents = [];
  let evHomeGoals = 0;
  let evAwayGoals = 0;

  for (const ev of block.events) {
    const tid = ev.side === 'home' ? homeTeamId : awayTeamId;
    const actorRes = planner.resolveActor(tid, ev.actor);
    const relRes = ev.related ? planner.resolveActor(tid, ev.related) : null;
    if (actorRes.status === 'unmatched') {
      errors.push(`第 ${ev.line_no} 行未匹配到球员「${actorRes.jersey ? `${actorRes.jersey}号 ` : ''}${actorRes.display_name}」`);
    }
    if (relRes && relRes.status === 'unmatched') {
      warnings.push(`第 ${ev.line_no} 行关联球员未匹配「${relRes.jersey ? `${relRes.jersey}号 ` : ''}${relRes.display_name}」`);
    }
    if (ev.event_type === 'goal' || ev.event_type === 'penalty_goal') {
      if (ev.side === 'home') evHomeGoals += 1;
      else evAwayGoals += 1;
    } else if (ev.event_type === 'own_goal') {
      if (ev.side === 'home') evAwayGoals += 1;
      else evHomeGoals += 1;
    }
    resolvedEvents.push({ ...ev, team_id: tid, actor_resolved: actorRes, related_resolved: relRes });
  }

  const resolvedHomeLineup = [];
  const resolvedAwayLineup = [];
  for (const tok of block.home_lineup_tokens.slice(0, 11)) {
    const r = planner.resolveActor(homeTeamId, { is_official: false, jersey: tok.jersey, name: tok.name });
    if (r.status === 'unmatched') warnings.push(`主队首发未匹配「${tok.jersey || tok.name}」`);
    else resolvedHomeLineup.push(r);
  }
  for (const tok of block.away_lineup_tokens.slice(0, 11)) {
    const r = planner.resolveActor(awayTeamId, { is_official: false, jersey: tok.jersey, name: tok.name });
    if (r.status === 'unmatched') warnings.push(`客队首发未匹配「${tok.jersey || tok.name}」`);
    else resolvedAwayLineup.push(r);
  }

  let scoreCheck = 'none';
  if (eventsMode === 'replace' && resolvedEvents.length > 0 && match.home_score !== null && match.away_score !== null) {
    if (evHomeGoals === Number(match.home_score) && evAwayGoals === Number(match.away_score)) {
      scoreCheck = 'ok';
    } else {
      scoreCheck = 'mismatch';
      warnings.push(`事件进球（${evHomeGoals}:${evAwayGoals}）与本场比分（${match.home_score}:${match.away_score}）不一致`);
    }
  }

  const summary = {
    dry_run: dryRun,
    match_id: Number(matchId),
    events_count: resolvedEvents.length,
    home_lineup_count: resolvedHomeLineup.length,
    away_lineup_count: resolvedAwayLineup.length,
    score_check: scoreCheck,
    event_home_goals: evHomeGoals,
    event_away_goals: evAwayGoals,
    planned_new_players: planner.plannedNewPlayers.map((p) => ({
      team_id: p.team_id,
      team_name: (ctx.teamById.get(p.team_id) && ctx.teamById.get(p.team_id).name) || '',
      jersey: p.jersey,
      name: p.name,
    })),
    planned_new_officials: planner.plannedNewOfficials.map((o) => ({
      team_id: o.team_id,
      team_name: (ctx.teamById.get(o.team_id) && ctx.teamById.get(o.team_id).name) || '',
      role: o.role,
      name: o.name,
    })),
    warnings,
    errors,
  };

  if (dryRun) {
    return {
      status: 200,
      payload: {
        ...summary,
        events_preview: resolvedEvents.map((e) => ({
          side: e.side,
          minute: e.is_postmatch ? '赛后' : e.is_halftime ? '半场' : e.extra_minute ? `${e.minute}+${e.extra_minute}'` : `${e.minute}'`,
          event_type: e.event_type,
          actor_name: e.actor_resolved.display_name || '',
          actor_jersey: e.actor_resolved.jersey || '',
          actor_status: e.actor_resolved.status,
          related_name: e.related_resolved ? e.related_resolved.display_name || '' : '',
          related_jersey: e.related_resolved ? e.related_resolved.jersey || '' : '',
        })),
      },
    };
  }

  if (errors.length > 0) {
    return { status: 400, error: errors[0], payload: summary };
  }

  const now = db.nowIso();
  const createdTempPlayerIds = new Map();
  let createdPlayersCount = 0;
  let createdOfficialsCount = 0;

  db.transaction(() => {
    for (const np of planner.plannedNewPlayers) {
      const teamRow = ctx.teamById.get(np.team_id);
      const isHometown = teamRow && teamRow.category === '老乡杯足球队';
      const insP = db.run(
        `INSERT INTO players (
          name, student_id, class_name, photo_url, position, jersey_number, career_status, is_special_athlete,
          college_team_id, hometown_team_id, hometown_team_ids_json,
          base_goals, base_assists, base_honors, honors_json, bio, created_at, updated_at
        ) VALUES (?, '', '', '', '', ?, '现役', 0, ?, ?, ?, 0, 0, 0, '[]', '', ?, ?)`,
        [np.name, np.jersey, isHometown ? null : np.team_id, isHometown ? np.team_id : null, isHometown ? JSON.stringify([np.team_id]) : '[]', now, now],
        { persist: false }
      );
      const newPid = Number(insP.lastInsertRowid);
      createdTempPlayerIds.set(np.temp_key, newPid);
      createdPlayersCount += 1;
      db.run(
        `INSERT OR IGNORE INTO archive_rosters (archive_id, team_id, player_id, jersey_number, position, is_captain, is_goalkeeper, created_at)
         VALUES (?, ?, ?, ?, '', 0, 0, ?)`,
        [match.archive_id, np.team_id, newPid, np.jersey, now],
        { persist: false }
      );
    }

    for (const key of planner.plannedEnrollKeys) {
      const [tidStr, pidStr] = key.split(':');
      const tid = Number(tidStr);
      const pid = Number(pidStr);
      if (!tid || !pid) continue;
      const pRow = db.get('SELECT jersey_number FROM players WHERE id = ?', [pid]);
      db.run(
        `INSERT OR IGNORE INTO archive_rosters (archive_id, team_id, player_id, jersey_number, position, is_captain, is_goalkeeper, created_at)
         VALUES (?, ?, ?, ?, '', 0, 0, ?)`,
        [match.archive_id, tid, pid, (pRow && pRow.jersey_number) || '', now],
        { persist: false }
      );
    }

    for (const no of planner.plannedNewOfficials) {
      db.run(
        `INSERT OR IGNORE INTO archive_teams (archive_id, team_id, group_name, created_at) VALUES (?, ?, '', ?)`,
        [match.archive_id, no.team_id, now],
        { persist: false }
      );
      db.run(
        `INSERT INTO archive_officials (
          archive_id, team_id, role, name, student_id, class_name, contact, photo_url, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, '', '', '', '', 0, ?, ?)`,
        [match.archive_id, no.team_id, no.role, no.name, now, now],
        { persist: false }
      );
      createdOfficialsCount += 1;
    }

    const resolveFinalPlayerId = (resObj) => {
      if (!resObj) return null;
      if (resObj.player_id) return Number(resObj.player_id);
      if (resObj.temp_key && createdTempPlayerIds.has(resObj.temp_key)) return createdTempPlayerIds.get(resObj.temp_key);
      return null;
    };

    if (resolvedHomeLineup.length > 0) {
      db.run('DELETE FROM match_lineups WHERE match_id = ? AND team_id = ?', [matchId, homeTeamId], { persist: false });
      resolvedHomeLineup.forEach((lr, idx2) => {
        const pid = resolveFinalPlayerId(lr);
        if (pid) {
          db.run(
            `INSERT OR IGNORE INTO match_lineups (match_id, team_id, player_id, sort_order, created_at) VALUES (?, ?, ?, ?, ?)`,
            [matchId, homeTeamId, pid, idx2, now],
            { persist: false }
          );
        }
      });
    }
    if (resolvedAwayLineup.length > 0) {
      db.run('DELETE FROM match_lineups WHERE match_id = ? AND team_id = ?', [matchId, awayTeamId], { persist: false });
      resolvedAwayLineup.forEach((lr, idx2) => {
        const pid = resolveFinalPlayerId(lr);
        if (pid) {
          db.run(
            `INSERT OR IGNORE INTO match_lineups (match_id, team_id, player_id, sort_order, created_at) VALUES (?, ?, ?, ?, ?)`,
            [matchId, awayTeamId, pid, idx2, now],
            { persist: false }
          );
        }
      });
    }

    if (resolvedEvents.length > 0) {
      if (eventsMode === 'replace') {
        db.run('DELETE FROM match_events WHERE match_id = ?', [matchId], { persist: false });
      }
      for (const ev of resolvedEvents) {
        const pid = resolveFinalPlayerId(ev.actor_resolved);
        const rpid = resolveFinalPlayerId(ev.related_resolved);
        const isPost = ev.is_postmatch ? 1 : 0;
        const isHalf = !isPost && ev.is_halftime ? 1 : 0;
        const minVal = isPost ? halfMin * 2 : isHalf ? halfMin : ev.minute;
        const exVal = isPost || isHalf ? 0 : ev.extra_minute;
        const noteVal = ev.actor_resolved.status === 'official' ? ev.actor_resolved.note : ev.note || '';
        db.run(
          `INSERT INTO match_events (
            match_id, team_id, minute, extra_minute, is_halftime, is_postmatch, event_type,
            player_id, related_player_id, note, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [matchId, ev.team_id, minVal, exVal, isHalf, isPost, ev.event_type, pid, rpid, noteVal, now],
          { persist: false }
        );
      }
    }
  });

  if (user) {
    db.recordAudit(
      user,
      'BATCH_IMPORT_MATCH_EVENTS',
      `比赛 #${matchId} 快捷批量写入 ${resolvedEvents.length} 条赛况${createdPlayersCount ? `（自动建档 ${createdPlayersCount} 名球员）` : ''}`
    );
  }

  return {
    status: 200,
    payload: {
      ...summary,
      ok: true,
      inserted_events: resolvedEvents.length,
      created_players: createdPlayersCount,
      created_officials: createdOfficialsCount,
      message: `已批量写入 ${resolvedEvents.length} 条赛况${createdPlayersCount ? `（自动建档 ${createdPlayersCount} 名新球员）` : ''}${createdOfficialsCount ? `（自动添加 ${createdOfficialsCount} 名球队官员）` : ''}`,
    },
  };
}

module.exports = {
  normalizeImportedMatchTime,
  normalizeImportedVenue,
  parseStageAndRound,
  parseBatchTextToBlocks,
  runArchiveMatchesBatchImport,
  runSingleMatchEventsBatchImport,
};
