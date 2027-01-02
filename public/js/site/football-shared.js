/* =========================================================
   交大足协官网 - 赛事与足球数据共享基础工具模块
   ========================================================= */
(function (global) {
  const { apiFetch, escapeHtml } = global.AppApi;

  function formatDateRange(startDate, endDate) {
    const s = String(startDate || '').trim();
    const e = String(endDate || '').trim();
    if (s && e && e !== s) return `${s} 至 ${e}`;
    return s || e || '待定';
  }

  function getRoundTier(roundLabel) {
    const s = String(roundLabel || '').trim();
    if (!s) return '';
    if (/(三四名决赛|三、四名决赛|季军争夺战|季军赛)/.test(s)) return 'bronze';
    if (!/(半决|1\/[248]|四分之一|八分之一|胜者组|败者组|三四名|三、四名|季军)/.test(s) && /(总决赛|^决赛$|\s决赛$)/.test(s)) {
      return 'gold';
    }
    return '';
  }

  function getRoundBadgeClass(roundLabel) {
    const tier = getRoundTier(roundLabel);
    if (tier === 'gold') return 'badge-round-gold';
    if (tier === 'bronze') return 'badge-round-bronze';
    return 'badge-blue';
  }

  function getRoundPillClass(roundLabel) {
    const tier = getRoundTier(roundLabel);
    if (tier === 'gold') return ' is-gold-round';
    if (tier === 'bronze') return ' is-bronze-round';
    return '';
  }

  function normalizeMatchTimeKey(raw) {
    const str = String(raw || '').trim();
    if (!str) return '';
    const dMatch = str.match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
    if (!dMatch) return str;
    const datePart = `${dMatch[1]}-${dMatch[2].padStart(2, '0')}-${dMatch[3].padStart(2, '0')}`;
    const tMatch = str.match(/(\d{1,2}):(\d{2})/);
    const timePart = tMatch ? `${tMatch[1].padStart(2, '0')}:${tMatch[2]}` : '00:00';
    return `${datePart} ${timePart}`;
  }

  function parseMatchNoNumeric(raw) {
    const str = String(raw || '').trim();
    if (!str) return null;
    const m = str.match(/\d+/);
    return m ? parseInt(m[0], 10) : null;
  }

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

  function extractMatchGroupName(m) {
    if (!m) return '';
    if (m.group_name) return String(m.group_name).trim();
    const rn = String(m.round_name || '').trim();
    const gm = rn.match(/(?:^|\s|·)([A-Za-z0-9\u4e00-\u9fa5]{1,4}组)/);
    return gm ? gm[1] : '';
  }

  function sortMatchesDesc(list) {
    return [...(Array.isArray(list) ? list : [])].sort((a, b) => {
      const ka = normalizeMatchTimeKey(a && a.match_time);
      const kb = normalizeMatchTimeKey(b && b.match_time);
      if (ka && kb && ka !== kb) return kb.localeCompare(ka);
      if (ka && !kb) return -1;
      if (!ka && kb) return 1;
      const na = parseMatchNoNumeric(a && a.match_no);
      const nb = parseMatchNoNumeric(b && b.match_no);
      if (na !== null && nb !== null && na !== nb) return nb - na;
      const gCmp = compareGroupNames(extractMatchGroupName(a), extractMatchGroupName(b));
      if (gCmp !== 0) return gCmp;
      return Number((b && b.id) || 0) - Number((a && a.id) || 0);
    });
  }

  function sortMatchesByNoDesc(list) {
    return [...(Array.isArray(list) ? list : [])].sort((a, b) => {
      const na = parseMatchNoNumeric(a && a.match_no);
      const nb = parseMatchNoNumeric(b && b.match_no);
      if (na !== null && nb !== null && na !== nb) return nb - na;
      if (na !== null && nb === null) return -1;
      if (na === null && nb !== null) return 1;
      const ka = normalizeMatchTimeKey(a && a.match_time);
      const kb = normalizeMatchTimeKey(b && b.match_time);
      if (ka && kb && ka !== kb) return kb.localeCompare(ka);
      if (ka && !kb) return -1;
      if (!ka && kb) return 1;
      const gCmp = compareGroupNames(extractMatchGroupName(a), extractMatchGroupName(b));
      if (gCmp !== 0) return gCmp;
      return Number((b && b.id) || 0) - Number((a && a.id) || 0);
    });
  }

  function groupArchiveMatchesStructured(matches, enrolledTeams) {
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
      .sort(compareGroupNames)
      .map((gName) => ({ groupName: gName, matches: sortMatchesByNoDesc(groupMap.get(gName)) }));

    return {
      knockout: sortMatchesByNoDesc(knockout),
      groupSections,
      other: sortMatchesByNoDesc(other),
    };
  }

  const INITIAL_MATCHES_VISIBLE = 5;
  const LOAD_MORE_MATCHES_STEP = 6;
  const LEADERBOARD_PREVIEW_LIMIT = 5;

  function renderJerseyBadge(num, small = false) {
    const val = String(num || '').trim();
    if (!val) return '';
    return `<span class="jersey-num-badge${small ? ' is-sm' : ''}">${escapeHtml(val)}</span>`;
  }

  function renderPlayerRoleBadges({ isSpecial, isCaptain, isGoalkeeper } = {}) {
    let html = '';
    if (isSpecial) html += '<span class="player-role-badge is-special" title="足球特长生">T</span>';
    if (isCaptain) html += '<span class="player-role-badge is-captain" title="队长">C</span>';
    if (isGoalkeeper) html += '<span class="player-role-badge is-gk" title="守门员">GK</span>';
    return html;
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

  function renderArchiveStatusBadge(status) {
    const isOngoing = status === '进行中';
    return `<span class="${isOngoing ? 'badge-status-ongoing' : 'badge-status-finished'}">${isOngoing ? '进行中' : '已结束'}</span>`;
  }

  /* ---------- 定制矢量奖项图标（金靴奖球鞋 / FMVP 金球 / 冠亚季军奖牌） ---------- */
  function renderMedalIcon(tier = 'gold', size = 18) {
    const palettes = {
      gold: { outer: '#d97706', face: '#fde047', rim: '#b45309', text: '#78350f', ribbonL: '#dc2626', ribbonR: '#004e97', num: '1' },
      silver: { outer: '#64748b', face: '#f1f5f9', rim: '#475569', text: '#1e293b', ribbonL: '#2563eb', ribbonR: '#0284c7', num: '2' },
      bronze: { outer: '#c2410c', face: '#fdba74', rim: '#9a3412', text: '#7c2d12', ribbonL: '#b45309', ribbonR: '#7c2d12', num: '3' },
    };
    const p = palettes[tier] || palettes.gold;
    return `<svg class="award-svg-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M7.5 2h4l1.5 6.2H9.8L7.5 2z" fill="${p.ribbonL}"/>
      <path d="M16.5 2h-4l-1.5 6.2h3.2L16.5 2z" fill="${p.ribbonR}"/>
      <circle cx="12" cy="14.5" r="7.2" fill="${p.outer}" stroke="${p.rim}" stroke-width="1.2"/>
      <circle cx="12" cy="14.5" r="5.3" fill="${p.face}"/>
      <text x="12" y="17.2" text-anchor="middle" font-size="8.2" font-weight="900" fill="${p.text}" font-family="Arial, sans-serif">${p.num}</text>
    </svg>`;
  }

  function renderGoldenBootIcon(size = 20) {
    return `<svg class="award-svg-icon" width="${size}" height="${size}" viewBox="0 0 28 24" fill="none" aria-hidden="true">
      <path d="M5 5.5c0-.8.7-1.5 1.5-1.5h4.2c.6 0 1.2.4 1.4 1l1.1 3.3c.3.9 1.1 1.6 2 1.8l5.8 1.4c2.4.6 4 2.2 4 4.3 0 1.2-.9 2.2-2.2 2.2H5.8C4.8 18 4 17.2 4 16.2V7c0-.8.4-1.5 1-1.5z" fill="#f59e0b" stroke="#92400e" stroke-width="1.3" stroke-linejoin="round"/>
      <path d="M7 6h2.8l.9 2.9c.4 1.3 1.5 2.3 2.9 2.6l5.4 1.3c1.6.4 2.8 1.2 3 2.3H6.4V6.8C6.4 6.3 6.6 6 7 6z" fill="#fde047"/>
      <path d="M11.6 9.8l2-1.1M13.4 11.2l2-1M15.4 12.2l1.8-.9" stroke="#92400e" stroke-width="1.2" stroke-linecap="round"/>
      <rect x="4.5" y="17.5" width="20" height="2" rx="1" fill="#92400e"/>
      <rect x="6.5" y="19.5" width="2.1" height="2.6" rx="0.6" fill="#b45309"/>
      <rect x="11.5" y="19.5" width="2.1" height="2.6" rx="0.6" fill="#b45309"/>
      <rect x="17" y="19.5" width="2.1" height="2.6" rx="0.6" fill="#b45309"/>
      <rect x="21.2" y="19.5" width="2.1" height="2.6" rx="0.6" fill="#b45309"/>
    </svg>`;
  }

  function renderGoldenBallIcon(size = 20) {
    return `<svg class="award-svg-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9.6" fill="#f59e0b" stroke="#92400e" stroke-width="1.3"/>
      <circle cx="10.6" cy="10.2" r="7.2" fill="#fde047" opacity="0.72"/>
      <polygon points="12,7.6 15.6,10.2 14.2,14.4 9.8,14.4 8.4,10.2" fill="#b45309"/>
      <path d="M12 7.6V2.6M15.6 10.2l4.8-1.5M14.2 14.4l3 4.2M9.8 14.4l-3 4.2M8.4 10.2L3.6 8.7" stroke="#92400e" stroke-width="1.2" stroke-linecap="round"/>
      <path d="M9.6 3.1L12 2.4l2.4.7M19.8 6.8l.9 2.3-.7 2.2M18.9 17.4l-1.9 1.6-2.4.4M5.1 17.4l1.9 1.6 2.4.4M4.2 6.8l-.9 2.3.7 2.2" stroke="#92400e" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="8.8" cy="7.2" r="1.4" fill="#fef9c3" opacity="0.9"/>
    </svg>`;
  }

  /* ---------- 0. 首页赛程滚动栏（新闻动态上方，默认定位于最近完赛，向前4完赛/向后4未赛） ---------- */
  function formatTickerTimeHtml(raw) {
    const str = String(raw || '').trim();
    if (!str) return '<div class="match-ticker-date">时间待定</div>';
    const dMatch = str.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    const tMatch = str.match(/(\d{1,2}:\d{2})/);
    if (dMatch) {
      const md = `${dMatch[2].padStart(2, '0')}-${dMatch[3].padStart(2, '0')}`;
      return `<div class="match-ticker-date">${escapeHtml(md)}</div>${tMatch ? `<div class="match-ticker-clock">${escapeHtml(tMatch[1])}</div>` : ''}`;
    }
    return `<div class="match-ticker-date">${escapeHtml(str)}</div>`;
  }

  function renderHomeMatchTicker(ticker) {
    const items = ticker && Array.isArray(ticker.items) ? ticker.items : [];
    if (!items.length) return '';
    const defaultIdx = Math.min(Math.max(0, Number(ticker.defaultIndex || 0)), items.length - 1);
    const completedCnt = Number(ticker.completedCount || 0);
    const scheduledCnt = Number(ticker.scheduledCount || 0);

    return `
      <section class="match-ticker-section" aria-label="赛程速览">
        <div class="match-ticker-head">
          <h2 class="match-ticker-title">
            <span>赛程速览</span>
            ${completedCnt > 0 ? `<span class="badge badge-blue" style="font-size:11.5px;">近期赛果 ${completedCnt}</span>` : ''}
            ${scheduledCnt > 0 ? `<span class="badge badge-green" style="font-size:11.5px;">即将开赛 ${scheduledCnt}</span>` : ''}
          </h2>
          <div style="display:flex;align-items:center;gap:12px;">
            <span id="matchTickerPos" style="font-size:12.5px;color:var(--text-muted);font-weight:600;">${defaultIdx + 1} / ${items.length}</span>
            <a href="#/calendar" class="section-more" style="font-size:13px;">赛程日历 →</a>
          </div>
        </div>

        <div class="match-ticker-shell">
          <button type="button" class="match-ticker-arrow" id="matchTickerPrevBtn" aria-label="查看更早比赛" ${defaultIdx <= 0 ? 'disabled' : ''}>&#8249;</button>
          <div class="match-ticker-viewport" id="matchTickerViewport">
            <div class="match-ticker-track" id="matchTickerTrack">
              ${items
                .map((m, idx) => {
                  const isComp = m.status === 'completed';
                  const hasPen =
                    isComp &&
                    m.home_penalty_score !== null &&
                    m.home_penalty_score !== undefined &&
                    m.away_penalty_score !== null &&
                    m.away_penalty_score !== undefined;
                  const roundLabel = String(m.round_name || m.stage || '').trim();
                  return `
                    <a href="#/matches/${m.id}" class="match-ticker-card ${idx === defaultIdx ? 'is-active' : ''}" data-ticker-idx="${idx}">
                      <div class="match-ticker-top">
                        <div class="match-ticker-archive" title="${escapeHtml(m.archive_title)}">${escapeHtml(m.archive_title || '协会赛事')}</div>
                        ${roundLabel ? `<div class="match-ticker-round${getRoundPillClass(roundLabel)}" title="${escapeHtml(roundLabel)}">${escapeHtml(roundLabel)}</div>` : ''}
                      </div>
                      <div class="match-ticker-main">
                        <img src="${escapeHtml(m.home_team_logo || '/assets/logo-default.svg')}" alt="${escapeHtml(m.home_team_name)}" title="${escapeHtml(m.home_team_name)}" class="match-ticker-logo" loading="lazy">
                        <div class="match-ticker-center">
                          ${
                            isComp
                              ? `<div class="match-ticker-score">${m.home_score ?? 0} : ${m.away_score ?? 0}</div>
                                 ${hasPen ? `<div class="match-ticker-pen">点 ${m.home_penalty_score}:${m.away_penalty_score}</div>` : ''}`
                              : `<div class="match-ticker-time">${formatTickerTimeHtml(m.match_time)}</div>
                                 <div class="match-ticker-upcoming-wrap"><span class="match-ticker-upcoming-tag">未开始</span></div>`
                          }
                        </div>
                        <img src="${escapeHtml(m.away_team_logo || '/assets/logo-default.svg')}" alt="${escapeHtml(m.away_team_name)}" title="${escapeHtml(m.away_team_name)}" class="match-ticker-logo" loading="lazy">
                      </div>
                      <div class="match-ticker-meta">
                        <div class="match-ticker-venue" title="${escapeHtml(m.venue || '')}">${escapeHtml(m.venue || '场地待定')}</div>
                      </div>
                    </a>
                  `;
                })
                .join('')}
            </div>
          </div>
          <button type="button" class="match-ticker-arrow" id="matchTickerNextBtn" aria-label="查看后续比赛" ${defaultIdx >= items.length - 1 ? 'disabled' : ''}>&#8250;</button>
        </div>
      </section>
    `;
  }

  function bindHomeMatchTicker(ticker) {
    const items = ticker && Array.isArray(ticker.items) ? ticker.items : [];
    if (!items.length) return;
    const viewport = document.getElementById('matchTickerViewport');
    const prevBtn = document.getElementById('matchTickerPrevBtn');
    const nextBtn = document.getElementById('matchTickerNextBtn');
    const posEl = document.getElementById('matchTickerPos');
    if (!viewport || !prevBtn || !nextBtn) return;

    let activeIdx = Math.min(Math.max(0, Number(ticker.defaultIndex || 0)), items.length - 1);

    function syncTicker(smooth) {
      const cards = viewport.querySelectorAll('.match-ticker-card');
      cards.forEach((c, i) => c.classList.toggle('is-active', i === activeIdx));
      prevBtn.disabled = activeIdx <= 0;
      nextBtn.disabled = activeIdx >= items.length - 1;
      if (posEl) posEl.textContent = `${activeIdx + 1} / ${items.length}`;

      const activeCard = cards[activeIdx];
      if (activeCard) {
        const targetLeft = Math.max(
          0,
          Math.min(
            viewport.scrollWidth - viewport.clientWidth,
            activeCard.offsetLeft - (viewport.clientWidth - activeCard.offsetWidth) / 2
          )
        );
        viewport.scrollTo({ left: targetLeft, behavior: smooth ? 'smooth' : 'auto' });
      }
    }

    prevBtn.addEventListener('click', () => {
      if (activeIdx <= 0) return;
      activeIdx -= 1;
      syncTicker(true);
    });

    nextBtn.addEventListener('click', () => {
      if (activeIdx >= items.length - 1) return;
      activeIdx += 1;
      syncTicker(true);
    });

    window.requestAnimationFrame(() => syncTicker(false));
  }

  function groupTimelineEventsByTime(events, homeTeamId) {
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

  function groupSideEventsByPlayer(list) {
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

  function renderMergedBucketRowsHtml(bucket) {
    const first = bucket.primary || {};
    const evList = Array.isArray(bucket.events) ? bucket.events : [];
    const pBadge = renderJerseyBadge(first.player_jersey, true);
    const pName = first.player_id
      ? `<a href="#/players/${first.player_id}" class="player-name-text" style="font-weight:700;">${escapeHtml(first.player_name || '球员')}</a>`
      : `<strong class="player-name-text">${escapeHtml(first.player_name || '球员')}</strong>`;
    const pWho = `<span class="timeline-ev-who">${pBadge}${pName}${renderPlayerRoleBadges({ isSpecial: first.player_is_special })}</span>`;

    // 若该节点包含「双黄变一红」，时间轴视觉上先在第一行展示「黄牌」，随后在第二行展示「双黄变一红」（统计口径仍仅计 1 张红牌）
    const syrEvents = evList.filter((ev) => ev.event_type === 'second_yellow_red');
    const hasExplicitYellow = evList.some((ev) => ev.event_type === 'yellow_card');
    const headIcons = [];
    for (const ev of evList) {
      if (ev.event_type === 'second_yellow_red') continue;
      if (ev.event_type === 'substitution') {
        headIcons.push(`<span class="timeline-ev-ic" title="换上">${renderEventSvgIcon('sub_in', 17)}</span>`);
      } else {
        const tip = ev.event_type === 'penalty_goal' ? '打进点球' : ev.event_type === 'goal' ? '进球' : (ev.event_label || '');
        headIcons.push(`<span class="timeline-ev-ic" title="${escapeHtml(tip)}">${renderEventSvgIcon(ev.event_type, 18)}</span>`);
      }
    }
    if (syrEvents.length > 0 && !hasExplicitYellow) {
      headIcons.push(`<span class="timeline-ev-ic" title="黄牌">${renderEventSvgIcon('yellow_card', 18)}</span>`);
    }

    const rows = [
      `<div class="timeline-ev-head">${pWho}<div class="timeline-ic-stack">${headIcons.join('')}</div></div>`,
    ];

    for (let i = 0; i < syrEvents.length; i++) {
      rows.push(
        `<div class="timeline-ev-line is-syr"><span class="timeline-ev-syr-label">双黄变一红</span><span class="timeline-ev-ic" title="双黄变一红">${renderEventSvgIcon('second_yellow_red', 18)}</span></div>`
      );
    }

    for (const ev of evList) {
      const isSub = ev.event_type === 'substitution';
      const rBadge = renderJerseyBadge(ev.related_player_jersey, true);
      const rWeight = isSub ? '700' : '600';
      const rName = ev.related_player_id
        ? `<a href="#/players/${ev.related_player_id}" class="player-name-text" style="font-weight:${rWeight};">${escapeHtml(ev.related_player_name || '球员')}</a>`
        : ev.related_player_name
        ? isSub
          ? `<strong class="player-name-text">${escapeHtml(ev.related_player_name)}</strong>`
          : `<span class="player-name-text" style="font-weight:600;">${escapeHtml(ev.related_player_name)}</span>`
        : '';
      const rWho = rName
        ? `<span class="timeline-ev-who">${rBadge}${rName}${renderPlayerRoleBadges({ isSpecial: ev.related_player_is_special })}</span>`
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

  /* ---------- 左右分列赛况时间轴（同人同时间合并于一框并上对齐，图形标识统一居卡片最右侧） ---------- */
  function renderMatchTimelineHtml(match) {
    const events = Array.isArray(match.events) ? match.events : [];
    if (!events.length) {
      return '<div style="text-align:center;font-size:13px;color:var(--text-muted);padding:14px;">暂无赛况记录</div>';
    }
    const groups = groupTimelineEventsByTime(events, match.home_team_id);
    const renderSideStack = (list) => {
      if (!list.length) return '';
      const buckets = groupSideEventsByPlayer(list);
      return `<div class="timeline-side-stack">${buckets
        .map((bucket) => `<div class="timeline-bubble is-icon-right">${renderMergedBucketRowsHtml(bucket)}</div>`)
        .join('')}</div>`;
    };
    const renderRows = (list) =>
      list
        .map(
          (grp) => `
            <div class="timeline-row">
              <div class="timeline-side timeline-side-home">${renderSideStack(grp.home)}</div>
              <div class="timeline-axis">${
                grp.is_postmatch
                  ? ''
                  : `<span class="timeline-min-pill${grp.is_halftime ? ' is-halftime' : ''}">${escapeHtml(grp.minute_label)}</span>`
              }</div>
              <div class="timeline-side timeline-side-away">${renderSideStack(grp.away)}</div>
            </div>
          `
        )
        .join('');

    const upperGroups = groups.filter((g) => !g.is_postmatch && (g.is_halftime || Number(g.period || 1) <= 2));
    const secondHalfGroups = groups.filter((g) => !g.is_postmatch && !g.is_halftime && Number(g.period || 1) === 3);
    const postMatchGroups = groups.filter((g) => g.is_postmatch || Number(g.period || 1) >= 4);
    const segments = [];
    if (upperGroups.length || secondHalfGroups.length) {
      segments.push('<div class="timeline-period-divider">上半场</div>');
      segments.push(
        upperGroups.length
          ? `<div class="timeline-segment">${renderRows(upperGroups)}</div>`
          : '<div class="timeline-segment is-empty" aria-hidden="true"></div>'
      );
      if (secondHalfGroups.length) {
        segments.push('<div class="timeline-period-divider">下半场</div>');
        segments.push(`<div class="timeline-segment">${renderRows(secondHalfGroups)}</div>`);
      }
    }
    if (postMatchGroups.length) {
      segments.push('<div class="timeline-period-divider">赛后</div>');
      segments.push(`<div class="timeline-segment">${renderRows(postMatchGroups)}</div>`);
    }
    const segmentsHtml = segments.join('');

    return `
      <div class="timeline-team-legend">
        <div class="timeline-legend-home team-name-text">${escapeHtml(match.home_team_name || '主队')}</div>
        <div style="text-align:center;color:var(--text-muted);font-size:11.5px;">时间</div>
        <div class="timeline-legend-away team-name-text">${escapeHtml(match.away_team_name || '客队')}</div>
      </div>
      <div class="match-timeline">
        ${segmentsHtml}
      </div>
    `;
  }

  /* ---------- 1. 赛事纵向横栏卡片（封面、状态、赛事名称、学年和起止日期） ---------- */
  function renderArchiveRowCard(a) {
    const cover = a.cover_image || '/assets/hero-default.svg';
    const dateRange = formatDateRange(a.event_date, a.end_date);
    return `
      <a class="archive-row-card" href="#/archives/${a.id}">
        <div class="archive-row-cover">
          <img src="${escapeHtml(cover)}" alt="${escapeHtml(a.title)}" loading="lazy">
        </div>
        <div class="archive-row-info">
          <h3 class="archive-row-title">${escapeHtml(a.title)}</h3>
          <div class="archive-row-meta">
            ${renderArchiveStatusBadge(a.event_status || '已结束')}
            <span class="badge badge-blue">${escapeHtml(a.academic_year)}</span>
            <span>起止日期：${escapeHtml(dateRange)}</span>
          </div>
        </div>
        <div class="archive-row-arrow">查看详情 →</div>
      </a>
    `;
  }

  /* ---------- 2. 比赛卡片（仅未开始标注、上方居中数字场序、可选执裁职务徽标、点击卡片直达比赛详情） ---------- */
  function renderMatchCard(m, showArchiveLink = false, showOutcome = false, extraRoleLabel = '') {
    const isCompleted = m.status === 'completed';
    const hasPen =
      isCompleted &&
      m.home_penalty_score !== null &&
      m.home_penalty_score !== undefined &&
      m.away_penalty_score !== null &&
      m.away_penalty_score !== undefined;

    let outcomeHtml = '';
    if (showOutcome) {
      const labelMap = { win: '胜', draw: '平', loss: '负', scheduled: '未赛' };
      const cls = `outcome-${m.outcome || 'scheduled'}`;
      outcomeHtml = `<span class="outcome-pill ${cls}">${labelMap[m.outcome] || '未赛'}</span>`;
    }

    const roleBadgeHtml = extraRoleLabel
      ? `<span class="badge ${String(extraRoleLabel).includes('主裁判') ? 'badge-gold' : 'badge-green'}">${escapeHtml(extraRoleLabel)}</span>`
      : '';

    return `
      <a href="#/matches/${m.id}" class="match-card match-card-link">
        <div class="match-card-head match-card-head-3col">
          <div class="match-card-head-left">
            ${outcomeHtml}
            ${roleBadgeHtml}
            ${showArchiveLink && m.archive_title ? `<span style="font-weight:700;color:var(--xjtu-blue);">${escapeHtml(m.archive_title)}</span>` : ''}
            ${m.stage ? `<span class="badge badge-gray">${escapeHtml(m.stage)}</span>` : ''}
            ${m.round_name ? `<span class="badge ${getRoundBadgeClass(m.round_name)}">${escapeHtml(m.round_name)}</span>` : ''}
            ${!isCompleted ? '<span class="badge badge-gray">未开始</span>' : ''}
          </div>
          <div class="match-card-head-center">
            ${m.match_no ? `<span class="match-no-pill">${escapeHtml(m.match_no)}</span>` : ''}
          </div>
          <div class="match-card-head-right">
            ${m.match_time ? `<span>${escapeHtml(m.match_time)}</span>` : ''}
            ${m.venue ? `<span>${escapeHtml(m.venue)}</span>` : ''}
          </div>
        </div>

        <div class="match-card-main">
          <div class="match-team-side home">
            <span class="team-name-text">${escapeHtml(m.home_team_name)}</span>
            <img src="${escapeHtml(m.home_team_logo || '/assets/logo-default.svg')}" alt="${escapeHtml(m.home_team_name)}" class="match-team-logo" loading="lazy">
          </div>

          <div class="match-score-box">
            ${
              isCompleted
                ? `<div class="match-score-num">${m.home_score ?? 0} : ${m.away_score ?? 0}</div>
                   ${hasPen ? `<div class="match-score-pen">点球 ${m.home_penalty_score} : ${m.away_penalty_score}</div>` : ''}`
                : `<div class="match-score-vs">VS</div>`
            }
          </div>

          <div class="match-team-side">
            <img src="${escapeHtml(m.away_team_logo || '/assets/logo-default.svg')}" alt="${escapeHtml(m.away_team_name)}" class="match-team-logo" loading="lazy">
            <span class="team-name-text">${escapeHtml(m.away_team_name)}</span>
          </div>
        </div>

        ${
          m.notes
            ? `<div style="padding:0 18px 12px;font-size:12.5px;color:var(--text-muted);text-align:center;">${escapeHtml(m.notes)}</div>`
            : ''
        }
      </a>
    `;
  }

  /* ---------- 2.2 比赛详情二级页面（上方居中场序号 + 双方比分/赛事/阶段 + 全事件图标图例 + 赛中事件时间轴） ---------- */

  global._SiteFootballShared = {
    formatDateRange,
    getRoundTier,
    getRoundBadgeClass,
    getRoundPillClass,
    normalizeMatchTimeKey,
    parseMatchNoNumeric,
    parseGroupOrderKey,
    compareGroupNames,
    extractMatchGroupName,
    sortMatchesDesc,
    sortMatchesByNoDesc,
    groupArchiveMatchesStructured,
    INITIAL_MATCHES_VISIBLE,
    LOAD_MORE_MATCHES_STEP,
    LEADERBOARD_PREVIEW_LIMIT,
    renderJerseyBadge,
    renderPlayerRoleBadges,
    renderTelstarBallSvg,
    renderEventSvgIcon,
    renderArchiveStatusBadge,
    renderMedalIcon,
    renderGoldenBootIcon,
    renderGoldenBallIcon,
    formatTickerTimeHtml,
    renderHomeMatchTicker,
    bindHomeMatchTicker,
    groupTimelineEventsByTime,
    groupSideEventsByPlayer,
    renderMergedBucketRowsHtml,
    renderMatchTimelineHtml,
    renderArchiveRowCard,
    renderMatchCard,
  };
})(window);
