/* =========================================================
   交大足协管理后台 - 足球管理共享上下文与基础工具模块
   ========================================================= */
(function (global) {
  const { escapeHtml } = global.AppApi;

  let _ctx = null;

  function setCtx(context) {
    _ctx = context;
  }

  function getCtx() {
    return _ctx;
  }

  function getAcademicYearStartFromDate(dateInput) {
    if (!dateInput) return 0;
    if (dateInput instanceof Date) {
      if (Number.isNaN(dateInput.getTime())) return 0;
      const bj = new Date(dateInput.getTime() + 8 * 60 * 60 * 1000);
      const y = bj.getUTCFullYear();
      const mo = bj.getUTCMonth() + 1;
      return mo >= 8 ? y : y - 1;
    }
    const m = String(dateInput).trim().match(/^(\d{4})[-/.年](\d{1,2})/);
    if (!m) return 0;
    const y = parseInt(m[1], 10);
    const mo = parseInt(m[2], 10);
    if (!Number.isFinite(y) || mo < 1 || mo > 12) return 0;
    return mo >= 8 ? y : y - 1;
  }

  function formatAcademicYearLabel(startYear) {
    const y = parseInt(startYear, 10);
    if (!Number.isFinite(y) || y < 1900 || y > 2200) return '';
    return `${y}-${y + 1}学年`;
  }

  function buildAcademicYearOptions(selectedVal) {
    const list = [];
    const maxStartY = Math.max(2035, (getAcademicYearStartFromDate(new Date()) || 2026) + 5);
    for (let y = maxStartY; y >= 2012; y--) {
      list.push(formatAcademicYearLabel(y));
    }
    const curRaw = String(selectedVal || '').trim();
    const curMatch = curRaw.match(/(\d{4})\s*[-—–~]\s*(\d{4})/);
    const cur = curMatch ? formatAcademicYearLabel(parseInt(curMatch[1], 10)) : curRaw;
    if (cur && !list.includes(cur)) list.unshift(cur);
    return (
      '<option value="">选择学年</option>' +
      list.map((v) => `<option value="${escapeHtml(v)}" ${v === cur ? 'selected' : ''}>${escapeHtml(v)}</option>`).join('')
    );
  }

  function buildYearOptions(selectedVal, emptyLabel = '不填写') {
    const list = [];
    for (let y = 2032; y >= 1985; y--) list.push(String(y));
    const cur = String(selectedVal || '').trim();
    if (cur && !list.includes(cur)) list.unshift(cur);
    return (
      `<option value="">${escapeHtml(emptyLabel)}</option>` +
      list.map((v) => `<option value="${escapeHtml(v)}" ${v === cur ? 'selected' : ''}>${escapeHtml(v)}年</option>`).join('')
    );
  }

  function renderTelstarBallSvg(color, size = 18) {
    const s = Number(size) || 18;
    return `<svg class="ev-svg-icon" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.8" fill="#ffffff" stroke="${color}" stroke-width="1.5"/><polygon points="12,7.8 15.99,10.7 14.47,15.4 9.53,15.4 8.01,10.7" fill="${color}"/><path d="M12 7.8V5M15.99 10.7l2.67-.86M14.47 15.4l1.64 2.26M9.53 15.4l-1.64 2.26M8.01 10.7l-2.67-.86" stroke="${color}" stroke-width="1.35" stroke-linecap="round"/><path d="M9 2.77A9.7 9.7 0 0 1 15 2.77L12 5.05Z M19.85 6.3A9.7 9.7 0 0 1 21.7 12L18.62 9.82Z M19.85 17.7A9.7 9.7 0 0 1 15 21.23L16.1 17.64Z M9 21.23A9.7 9.7 0 0 1 4.15 17.7L7.9 17.64Z M2.3 12A9.7 9.7 0 0 1 4.15 6.3L5.38 9.82Z" fill="${color}"/></svg>`;
  }

  function renderEventSvgIcon(type, size = 18) {
    const s = Number(size) || 18;
    const cls = 'ev-svg-icon';
    if (type === 'goal') {
      return renderTelstarBallSvg('#16a34a', s);
    }
    if (type === 'assist') {
      return `<svg class="${cls}" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.2 17.5c-.9-.4-1.3-1.4-.9-2.3l3.9-9.1c.3-.7 1.1-1 1.8-.6l2.4 1.4 1.2-2.6c.4-.8 1.4-1.1 2.1-.6l4.6 3.2c.9.6 1 1.9.3 2.7l-7.2 7.8c-.7.8-1.9 1-2.9.6l-5.3-.5z" fill="#f5a623"/><path d="M12.2 7.8l2.5 1.7M10.7 10.3l2.5 1.7" stroke="#ffffff" stroke-width="1.4" stroke-linecap="round"/><path d="M14.2 17.6h3.6M13.2 20.6h6.8" stroke="#f5a623" stroke-width="2" stroke-linecap="round"/></svg>`;
    }
    if (type === 'sub_in') {
      return `<svg class="${cls}" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"><polygon points="12,4 21,19 3,19" fill="#4ade80"/></svg>`;
    }
    if (type === 'sub_out') {
      return `<svg class="${cls}" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"><polygon points="12,20 21,5 3,5" fill="#ef4444"/></svg>`;
    }
    if (type === 'penalty_goal') {
      return `<svg class="${cls}" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 16.5V5.5h18v11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="14.5" r="5.9" fill="#ffffff" stroke="#16a34a" stroke-width="1.3"/><polygon points="12,11.9 14.4,13.6 13.5,16.4 10.5,16.4 9.6,13.6" fill="#16a34a"/><path d="M12 11.9V9.1M14.4 13.6l2.5-.8M13.5 16.4l1.5 2M10.5 16.4l-1.5 2M9.6 13.6l-2.5-.8" stroke="#16a34a" stroke-width="1.05" stroke-linecap="round"/></svg>`;
    }
    if (type === 'penalty_miss') {
      return `<svg class="${cls}" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 16.5V5.5h18v11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="14.5" r="5.9" fill="#ffffff" stroke="#16a34a" stroke-width="1.25"/><polygon points="12,11.9 14.4,13.6 13.5,16.4 10.5,16.4 9.6,13.6" fill="#16a34a" opacity="0.88"/><path d="M6.8 9.2l10.4 10.6M17.2 9.2L6.8 19.8" stroke="#ef4444" stroke-width="2.7" stroke-linecap="round"/></svg>`;
    }
    if (type === 'own_goal') {
      return renderTelstarBallSvg('#6b7280', s);
    }
    if (type === 'yellow_card') {
      return `<svg class="${cls}" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="3" width="12" height="18" rx="2.2" fill="#f5a623"/></svg>`;
    }
    if (type === 'red_card') {
      return `<svg class="${cls}" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="3" width="12" height="18" rx="2.2" fill="#ef4444"/></svg>`;
    }
    if (type === 'second_yellow_red') {
      return `<svg class="${cls}" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.4" y="5.8" width="10.2" height="15.2" rx="1.8" fill="#f5a623" transform="rotate(-14 8.5 13.4)"/><rect x="8.6" y="3.2" width="11" height="16.8" rx="2" fill="#ef4444"/></svg>`;
    }
    return '';
  }

  function renderPlayerRoleBadges({ isSpecial, isCaptain, isGoalkeeper } = {}) {
    let html = '';
    if (isSpecial) html += '<span class="player-role-badge is-special" title="足球特长生">T</span>';
    if (isCaptain) html += '<span class="player-role-badge is-captain" title="队长">C</span>';
    if (isGoalkeeper) html += '<span class="player-role-badge is-gk" title="守门员">GK</span>';
    return html;
  }

  function playerBelongsToTeam(p, tid) {
    const target = Number(tid || 0);
    if (!p || !target) return false;
    if (Number(p.college_team_id) === target) return true;
    if (Array.isArray(p.hometown_team_ids) && p.hometown_team_ids.some((id) => Number(id) === target)) return true;
    return Number(p.hometown_team_id) === target;
  }

  function renderJerseyBadge(num, small = false) {
    const val = String(num || '').trim();
    if (!val) return '';
    return `<span class="jersey-num-badge${small ? ' is-sm' : ''}">${escapeHtml(val)}</span>`;
  }

  function getAdminRoundBadgeClass(roundLabel) {
    const s = String(roundLabel || '').trim();
    if (!s) return 'badge-blue';
    if (/(三四名决赛|三、四名决赛|季军争夺战|季军赛)/.test(s)) return 'badge-round-bronze';
    if (!/(半决|1\/[248]|四分之一|八分之一|胜者组|败者组|三四名|三、四名|季军)/.test(s) && /(总决赛|^决赛$|\s决赛$)/.test(s)) {
      return 'badge-round-gold';
    }
    return 'badge-blue';
  }

  function groupAdminTimelineEventsByTime(events, homeTeamId) {
    const groups = [];
    const byKey = new Map();
    for (const ev of events || []) {
      const isPost = Boolean(ev.is_postmatch);
      const isHt = !isPost && Boolean(ev.is_halftime);
      const period = isPost ? 4 : isHt ? 2 : Number(ev.period || 1);
      const key = isPost ? 'POST' : isHt ? 'HT' : `${period}:${Number(ev.minute || 0)}:${Number(ev.extra_minute || 0)}`;
      let grp = byKey.get(key);
      if (!grp) {
        grp = {
          key,
          period,
          is_halftime: isHt,
          is_postmatch: isPost,
          minute_label: ev.minute_label || (isPost ? '赛后' : isHt ? '半场' : `${Number(ev.minute || 0)}'`),
          home: [],
          away: [],
        };
        byKey.set(key, grp);
        groups.push(grp);
      }
      if (Number(ev.team_id) === Number(homeTeamId)) grp.home.push(ev);
      else grp.away.push(ev);
    }
    return groups;
  }

  function groupAdminSideEventsByPlayer(list) {
    const buckets = [];
    const byPlayer = new Map();
    (list || []).forEach((ev, idx) => {
      const key = ev.player_id
        ? `p:${Number(ev.player_id)}`
        : ev.is_official_event && ev.player_name
        ? `o:${String(ev.player_name).trim().toLowerCase()}`
        : `e:${Number(ev.id || idx)}`;
      let b = byPlayer.get(key);
      if (!b) {
        b = { primary: ev, events: [] };
        byPlayer.set(key, b);
        buckets.push(b);
      }
      b.events.push(ev);
    });
    return buckets;
  }

  function renderAdminMergedBucketHtml(bucket, isHomeSide) {
    const first = bucket.primary || {};
    const evList = Array.isArray(bucket.events) ? bucket.events : [];
    const pBadge = renderJerseyBadge(first.player_jersey, true);
    const pWho = `<span class="timeline-ev-who">${pBadge}<strong class="player-name-text">${escapeHtml(first.player_name || '球员')}</strong>${renderPlayerRoleBadges({ isSpecial: first.player_is_special })}</span>`;

    // 同步前台显示逻辑：吃到第二张黄牌两黄变一红时，先在第一行展示「黄牌」，再在第二行展示「双黄变一红」（统计仍仅计 1 张红牌）
    const syrEvents = evList.filter((ev) => ev.event_type === 'second_yellow_red');
    const hasExplicitYellow = evList.some((ev) => ev.event_type === 'yellow_card');
    const headIconRows = [];
    for (const ev of evList) {
      if (ev.event_type === 'second_yellow_red') continue;
      const isSub = ev.event_type === 'substitution';
      const iconHtml = isSub
        ? `<span class="timeline-ev-ic" title="换上">${renderEventSvgIcon('sub_in', 17)}</span>`
        : `<span class="timeline-ev-ic" title="${escapeHtml(ev.event_label || '')}">${renderEventSvgIcon(ev.event_type, 18)}</span>`;
      const delBtn = `<button type="button" class="timeline-del-btn" data-del-ev="${ev.id}" title="删除此事件">&times;</button>`;
      headIconRows.push(`<span class="timeline-ev-ic-row">${isHomeSide ? `${iconHtml}${delBtn}` : `${iconHtml}${delBtn}`}</span>`);
    }
    if (syrEvents.length > 0 && !hasExplicitYellow) {
      headIconRows.push(`<span class="timeline-ev-ic-row"><span class="timeline-ev-ic" title="黄牌">${renderEventSvgIcon('yellow_card', 18)}</span></span>`);
    }

    const rows = [
      `<div class="timeline-ev-head">${pWho}<div class="timeline-ic-stack">${headIconRows.join('')}</div></div>`,
    ];

    for (const syrEv of syrEvents) {
      const delBtn = `<button type="button" class="timeline-del-btn" data-del-ev="${syrEv.id}" title="删除此事件">&times;</button>`;
      rows.push(
        `<div class="timeline-ev-line is-syr"><span class="timeline-ev-syr-label">双黄变一红</span><span class="timeline-ev-ic-row"><span class="timeline-ev-ic" title="双黄变一红">${renderEventSvgIcon('second_yellow_red', 18)}</span>${delBtn}</span></div>`
      );
    }

    for (const ev of evList) {
      const isSub = ev.event_type === 'substitution';
      const rBadge = renderJerseyBadge(ev.related_player_jersey, true);
      const rNameHtml = ev.related_player_name
        ? isSub
          ? `<strong class="player-name-text">${escapeHtml(ev.related_player_name)}</strong>`
          : `<span class="player-name-text" style="font-weight:600;">${escapeHtml(ev.related_player_name)}</span>`
        : '';
      const rWho = rNameHtml
        ? `<span class="timeline-ev-who">${rBadge}${rNameHtml}${renderPlayerRoleBadges({ isSpecial: ev.related_player_is_special })}</span>`
        : '';

      if (isSub && rWho) {
        rows.push(`<div class="timeline-ev-line">${rWho}<span class="timeline-ev-ic" title="换下">${renderEventSvgIcon('sub_out', 17)}</span></div>`);
      } else if ((ev.event_type === 'goal' || ev.event_type === 'penalty_goal') && rWho) {
        rows.push(`<div class="timeline-ev-line is-sub">${rWho}<span class="timeline-ev-ic" title="助攻">${renderEventSvgIcon('assist', 17)}</span></div>`);
      }
    }

    for (const ev of evList) {
      if (ev.note) {
        rows.push(`<div class="timeline-ev-note">${escapeHtml(ev.note)}</div>`);
      }
    }
    return `<div class="timeline-ev-rows">${rows.join('')}</div>`;
  }


  const ADMIN_REFEREE_LEVEL_RANK = {
    国家级裁判: 1,
    国家一级裁判: 2,
    国家二级裁判: 3,
    国家三级裁判: 4,
    校级裁判: 5,
    实习裁判: 6,
  };
  const adminRefPinyinCompare =
    typeof Intl !== 'undefined' && Intl.Collator
      ? new Intl.Collator('zh-Hans-CN-u-co-pinyin', { sensitivity: 'base' }).compare
      : (a, b) => String(a).localeCompare(String(b), 'zh-CN');

  function compareAdminReferees(a, b) {
    const ra = ADMIN_REFEREE_LEVEL_RANK[String((a && a.level) || '').trim()] || 9;
    const rb = ADMIN_REFEREE_LEVEL_RANK[String((b && b.level) || '').trim()] || 9;
    if (ra !== rb) return ra - rb;
    const cmp = adminRefPinyinCompare(String((a && a.name) || ''), String((b && b.name) || ''));
    if (cmp !== 0) return cmp;
    return Number((a && a.id) || 0) - Number((b && b.id) || 0);
  }

  function buildKnockoutBracketSchema(format, teamCount, hasThirdPlace) {
    const fmt = format === 'double' ? 'double' : 'single';
    const cnt = [4, 8, 16].includes(Number(teamCount)) ? Number(teamCount) : 8;
    const makeSlots = (prefix, count, baseLabel) =>
      Array.from({ length: count }, (_, i) => ({
        id: `${prefix}-${i + 1}`,
        label: count === 1 ? baseLabel : `${baseLabel} ${i + 1}`,
      }));

    if (fmt === 'single') {
      const rounds = [];
      if (cnt === 16) rounds.push({ title: '1/8 决赛', slots: makeSlots('S-R16', 8, '1/8 决赛') });
      if (cnt >= 8) rounds.push({ title: '1/4 决赛', slots: makeSlots('S-QF', 4, '1/4 决赛') });
      rounds.push({ title: '半决赛', slots: makeSlots('S-SF', 2, '半决赛') });
      rounds.push({ title: '总决赛', slots: [{ id: 'S-F-1', label: '总决赛' }] });
      return {
        format: 'single',
        team_count: cnt,
        sections: [{ key: 'main', title: `单败淘汰赛（${cnt} 强）`, tone: 'main', rounds }],
        thirdPlace: hasThirdPlace ? { id: 'S-3RD', label: '三四名决赛' } : null,
      };
    }

    const winnersRounds = [];
    const losersRounds = [];
    if (cnt === 4) {
      winnersRounds.push({ title: '胜者组半决赛', slots: makeSlots('W-R1', 2, '胜者组半决赛') });
      winnersRounds.push({ title: '胜者组决赛', slots: [{ id: 'W-F-1', label: '胜者组决赛' }] });
      losersRounds.push({ title: '败者组第 1 轮', slots: [{ id: 'L-R1-1', label: '败者组第 1 轮' }] });
      losersRounds.push({ title: '败者组决赛', slots: [{ id: 'L-F-1', label: '败者组决赛' }] });
    } else if (cnt === 8) {
      winnersRounds.push({ title: '胜者组 1/4 决赛', slots: makeSlots('W-R1', 4, '胜者组 1/4 决赛') });
      winnersRounds.push({ title: '胜者组半决赛', slots: makeSlots('W-R2', 2, '胜者组半决赛') });
      winnersRounds.push({ title: '胜者组决赛', slots: [{ id: 'W-F-1', label: '胜者组决赛' }] });
      losersRounds.push({ title: '败者组第 1 轮', slots: makeSlots('L-R1', 2, '败者组第 1 轮') });
      losersRounds.push({ title: '败者组第 2 轮', slots: makeSlots('L-R2', 2, '败者组第 2 轮') });
      losersRounds.push({ title: '败者组半决赛', slots: [{ id: 'L-R3-1', label: '败者组半决赛' }] });
      losersRounds.push({ title: '败者组决赛', slots: [{ id: 'L-F-1', label: '败者组决赛' }] });
    } else {
      winnersRounds.push({ title: '胜者组 1/8 决赛', slots: makeSlots('W-R1', 8, '胜者组 1/8 决赛') });
      winnersRounds.push({ title: '胜者组 1/4 决赛', slots: makeSlots('W-R2', 4, '胜者组 1/4 决赛') });
      winnersRounds.push({ title: '胜者组半决赛', slots: makeSlots('W-R3', 2, '胜者组半决赛') });
      winnersRounds.push({ title: '胜者组决赛', slots: [{ id: 'W-F-1', label: '胜者组决赛' }] });
      losersRounds.push({ title: '败者组第 1 轮', slots: makeSlots('L-R1', 4, '败者组第 1 轮') });
      losersRounds.push({ title: '败者组第 2 轮', slots: makeSlots('L-R2', 4, '败者组第 2 轮') });
      losersRounds.push({ title: '败者组第 3 轮', slots: makeSlots('L-R3', 2, '败者组第 3 轮') });
      losersRounds.push({ title: '败者组第 4 轮', slots: makeSlots('L-R4', 2, '败者组第 4 轮') });
      losersRounds.push({ title: '败者组半决赛', slots: [{ id: 'L-R5-1', label: '败者组半决赛' }] });
      losersRounds.push({ title: '败者组决赛', slots: [{ id: 'L-F-1', label: '败者组决赛' }] });
    }

    return {
      format: 'double',
      team_count: cnt,
      sections: [
        { key: 'winners', title: `胜者组（${cnt} 强双败）`, tone: 'winners', rounds: winnersRounds },
        { key: 'losers', title: '败者组', tone: 'losers', rounds: losersRounds },
        {
          key: 'final',
          title: '总决赛',
          tone: 'final',
          rounds: [
            {
              title: '总决赛',
              slots: [
                { id: 'GF-1', label: '总决赛' },
                { id: 'GF-2', label: '总决赛加赛' },
              ],
            },
          ],
        },
      ],
      thirdPlace: null,
    };
  }

  function normalizeAdminMatchTimeKey(raw) {
    const str = String(raw || '').trim();
    if (!str) return '';
    const dMatch = str.match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
    if (!dMatch) return str;
    const datePart = `${dMatch[1]}-${dMatch[2].padStart(2, '0')}-${dMatch[3].padStart(2, '0')}`;
    const tMatch = str.match(/(\d{1,2}):(\d{2})/);
    const timePart = tMatch ? `${tMatch[1].padStart(2, '0')}:${tMatch[2]}` : '00:00';
    return `${datePart} ${timePart}`;
  }

  function parseAdminMatchNoNumeric(raw) {
    const str = String(raw || '').trim();
    if (!str) return null;
    const m = str.match(/\d+/);
    return m ? parseInt(m[0], 10) : null;
  }

  function parseAdminGroupOrderKey(raw) {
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

  function compareAdminGroupNames(a, b) {
    const ka = parseAdminGroupOrderKey(a);
    const kb = parseAdminGroupOrderKey(b);
    if (ka.empty && kb.empty) return 0;
    if (ka.empty) return 1;
    if (kb.empty) return -1;
    if (ka.kind !== kb.kind) return ka.kind - kb.kind;
    if (ka.num !== kb.num) return ka.num - kb.num;
    return ka.text.localeCompare(kb.text, 'zh-CN', { numeric: true });
  }

  function extractAdminMatchGroupName(m) {
    if (!m) return '';
    if (m.group_name) return String(m.group_name).trim();
    const rn = String(m.round_name || '').trim();
    const gm = rn.match(/(?:^|\s|·)([A-Za-z0-9\u4e00-\u9fa5]{1,4}组)/);
    return gm ? gm[1] : '';
  }

  function sortAdminMatchesByNoDesc(list) {
    return [...(Array.isArray(list) ? list : [])].sort((a, b) => {
      const na = parseAdminMatchNoNumeric(a && a.match_no);
      const nb = parseAdminMatchNoNumeric(b && b.match_no);
      if (na !== null && nb !== null && na !== nb) return nb - na;
      if (na !== null && nb === null) return -1;
      if (na === null && nb !== null) return 1;
      const ka = normalizeAdminMatchTimeKey(a && a.match_time);
      const kb = normalizeAdminMatchTimeKey(b && b.match_time);
      if (ka && kb && ka !== kb) return kb.localeCompare(ka);
      if (ka && !kb) return -1;
      if (!ka && kb) return 1;
      const gCmp = compareAdminGroupNames(extractAdminMatchGroupName(a), extractAdminMatchGroupName(b));
      if (gCmp !== 0) return gCmp;
      return Number((b && b.id) || 0) - Number((a && a.id) || 0);
    });
  }

  function groupAdminMatchesStructured(matches, enrolledTeams) {
    const teamGroupMap = new Map();
    (enrolledTeams || []).forEach((t) => {
      if (t.group_name) teamGroupMap.set(Number(t.team_id), String(t.group_name).trim());
    });

    const knockout = [];
    const groupMap = new Map();
    const other = [];

    (matches || []).forEach((m) => {
      const st = String(m.stage || '').trim();
      const rn = String(m.round_name || '').trim();
      const isKo =
        st === '淘汰赛' ||
        (!st && /(淘汰|决赛|半决|1\/[248]|季军|三四名|胜者组|败者组|附加赛|排位)/.test(rn));
      if (isKo) {
        knockout.push(m);
        return;
      }
      const hg = teamGroupMap.get(Number(m.home_team_id)) || '';
      const ag = teamGroupMap.get(Number(m.away_team_id)) || '';
      const isGrp =
        st === '小组赛' ||
        (st !== '联赛' && st !== '其他' && (Boolean(hg || ag) || /(小组|[A-Za-z0-9]+组)/.test(rn)));
      if (isGrp) {
        let gName = '';
        if (hg && ag && hg === ag) gName = hg;
        else {
          const gm = rn.match(/([A-Za-z0-9\u4e00-\u9fa5]{1,4}组)/);
          if (gm) gName = gm[1];
          else gName = hg || ag || '未分组';
        }
        if (!groupMap.has(gName)) groupMap.set(gName, []);
        groupMap.get(gName).push(m);
        return;
      }
      other.push(m);
    });

    const groupSections = Array.from(groupMap.keys())
      .sort(compareAdminGroupNames)
      .map((gName) => ({ groupName: gName, matches: sortAdminMatchesByNoDesc(groupMap.get(gName)) }));

    return {
      knockout: sortAdminMatchesByNoDesc(knockout),
      groupSections,
      other: sortAdminMatchesByNoDesc(other),
    };
  }

  global._AdminFootballShared = {
    setCtx,
    getCtx,
    getAcademicYearStartFromDate,
    formatAcademicYearLabel,
    buildAcademicYearOptions,
    buildYearOptions,
    renderTelstarBallSvg,
    renderEventSvgIcon,
    renderPlayerRoleBadges,
    playerBelongsToTeam,
    renderJerseyBadge,
    getAdminRoundBadgeClass,
    groupAdminTimelineEventsByTime,
    groupAdminSideEventsByPlayer,
    renderAdminMergedBucketHtml,
    ADMIN_REFEREE_LEVEL_RANK,
    adminRefPinyinCompare,
    compareAdminReferees,
    buildKnockoutBracketSchema,
    normalizeAdminMatchTimeKey,
    parseAdminMatchNoNumeric,
    parseAdminGroupOrderKey,
    compareAdminGroupNames,
    extractAdminMatchGroupName,
    sortAdminMatchesByNoDesc,
    groupAdminMatchesStructured,
  };
})(window);
