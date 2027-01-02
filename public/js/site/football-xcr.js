/* =========================================================
   交大足协官网 - 交大足协书院排名（XJTUFA-SUM）与积分曲线模块
   ========================================================= */
(function (global) {
  const { apiFetch, escapeHtml } = global.AppApi;

  function renderTeamRankingsSidebarHtml(rankings) {
    const list = Array.isArray(rankings) ? rankings : [];
    return `
      <a href="#/teams/ranking" class="sidebar-ranking-card sidebar-ranking-card-link" title="点击查看书院排名完整榜单与月度走势图">
        <div class="sidebar-ranking-head">
          <h2 class="sidebar-ranking-title sidebar-ranking-title-lg">交大足协书院排名</h2>
        </div>
        ${
          list.length
            ? `<div class="sidebar-ranking-list">
                ${list
                  .map((r) => {
                    const isRanked = Number(r.category_rank || 0) > 0;
                    const displayRank = isRanked ? Number(r.category_rank) : 0;
                    const rankCls =
                      displayRank === 1
                        ? 'is-gold'
                        : displayRank === 2
                        ? 'is-silver'
                        : displayRank === 3
                        ? 'is-bronze'
                        : 'is-normal';
                    const rankBadge = `<span class="rank-num-badge ${rankCls}">${isRanked ? displayRank : '—'}</span>`;
                    return `
                      <div class="sidebar-ranking-row sidebar-ranking-row-clean">
                        <span class="sidebar-rank-pos">${rankBadge}</span>
                        <img src="${escapeHtml(r.logo_url || '/assets/logo-default.svg')}" alt="" class="sidebar-rank-logo sidebar-rank-logo-lg" loading="lazy">
                        <div class="sidebar-rank-info">
                          <div class="sidebar-rank-name sidebar-rank-name-lg team-name-text">${escapeHtml(r.name)}</div>
                        </div>
                        <div class="sidebar-rank-val">${Number(r.ranking_points || 1200).toFixed(2)}<small>分</small></div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>`
            : '<div style="padding:18px;text-align:center;font-size:13px;color:var(--text-muted);">暂无积分排名数据</div>'
        }
      </a>
    `;
  }

  /* ---------- 4.5 书院排名二级榜单页（纵向可展开球队列；每个球队展开分「最近赛果」横向卡片与「历史排名」单队月度折线图两栏） ---------- */
  async function renderCollegeRankingsPage(mainEl, returnInfo = null) {
    mainEl.innerHTML = '<div class="loading-box">正在加载书院排名榜单...</div>';
    const data = await apiFetch('/api/public/teams/rankings');
    const teams = Array.isArray(data.teams) ? data.teams : [];
    const monthly = (data && data.monthly_history) || { months: [], dates: [], series: [] };
    const months = Array.isArray(monthly.months) ? monthly.months : [];
    const dates =
      Array.isArray(monthly.dates) && monthly.dates.length === months.length
        ? monthly.dates
        : months.map((ym) => `${ym}-15`);
    const backHref = (returnInfo && returnInfo.href) || '#/teams';
    const backLabel = (returnInfo && returnInfo.label) || '← 返回球队列表';
    const isEnNow = () => Boolean(global.SiteI18n && global.SiteI18n.getLang() === 'en');
    const isEn = isEnNow();

    const outcomeInfo = (code) => {
      const map = {
        win: { cls: 'is-win', zh: '胜', en: 'W' },
        loss: { cls: 'is-loss', zh: '负', en: 'L' },
        draw: { cls: 'is-draw', zh: '平', en: 'D' },
        pso_win: { cls: 'is-pso-win', zh: '点胜', en: 'PW' },
        pso_loss: { cls: 'is-pso-loss', zh: '点负', en: 'PL' },
      };
      return map[code] || map.draw;
    };

    const renderRecentMatchCard = (m) => {
      const stagePart = m.round_name || m.stage || '';
      const timePart = m.match_time ? String(m.match_time).slice(0, 10) : '';
      const dNum = Number(m.delta || 0);
      let deltaBadge = '<span class="xcr-delta-chip is-zero">0.00</span>';
      if (m.ko_protected) {
        deltaBadge = '<span class="xcr-delta-chip is-zero">0.00</span>';
      } else if (dNum > 0.005) {
        deltaBadge = `<span class="xcr-delta-chip is-pos">+${dNum.toFixed(2)}</span>`;
      } else if (dNum < -0.005) {
        deltaBadge = `<span class="xcr-delta-chip is-neg">${dNum.toFixed(2)}</span>`;
      }
      const hasPen = m.is_pso && m.home_penalty_score !== null && m.away_penalty_score !== null;
      return `
        <a href="#/matches/${m.match_id}" class="xcr-recent-card">
          <div class="xcr-rc-archive">${escapeHtml(m.archive_title || '')}</div>
          <div class="xcr-rc-stage-time">
            ${stagePart ? `<span class="xcr-rc-stage">${escapeHtml(stagePart)}</span>` : '<span></span>'}
            ${timePart ? `<span class="xcr-rc-time">${escapeHtml(timePart)}</span>` : ''}
          </div>
          <div class="xcr-rc-matchup">
            <div class="xcr-rc-team ${m.is_home ? 'is-self' : ''}">
              <img src="${escapeHtml(m.home_team_logo || '/assets/logo-default.svg')}" alt="" class="xcr-rc-logo" loading="lazy">
              <span class="team-name-text">${escapeHtml(m.home_team_name || '')}</span>
            </div>
            <div class="xcr-rc-score-col">
              <span class="xcr-rc-score">${m.home_score ?? 0} : ${m.away_score ?? 0}</span>
              ${hasPen ? `<span class="xcr-rc-pen">${isEn ? 'P ' : '点 '}${m.home_penalty_score}:${m.away_penalty_score}</span>` : ''}
            </div>
            <div class="xcr-rc-team is-away ${!m.is_home ? 'is-self' : ''}">
              <span class="team-name-text">${escapeHtml(m.away_team_name || '')}</span>
              <img src="${escapeHtml(m.away_team_logo || '/assets/logo-default.svg')}" alt="" class="xcr-rc-logo" loading="lazy">
            </div>
          </div>
          <div class="xcr-rc-footer">
            <span class="xcr-rc-after">${isEn ? 'Pts ' : '积分 '}<strong>${Number(m.rating_after || 1200).toFixed(2)}</strong></span>
            ${deltaBadge}
          </div>
        </a>
      `;
    };

    const teamMapById = new Map(teams.map((t) => [Number(t.id), t]));
    const rangeByTeam = new Map();
    const EN_MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const EN_MONTH_FULL = [
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December',
    ];
    const EN_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const ZH_WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

    function formatChartMonthLabel(ym, enMode) {
      const m = String(ym || '').match(/^(\d{4})-(\d{2})$/);
      if (!m) return String(ym || '');
      const yy = m[1].slice(-2);
      const moIdx = parseInt(m[2], 10) - 1;
      if (enMode) {
        const mon = EN_MONTH_SHORT[moIdx] || m[2];
        return `${mon} ${yy}`;
      }
      return `${yy}.${m[2]}`;
    }

    function formatTooltipFullDate(dateStr, enMode) {
      const raw = String(dateStr || '').trim();
      const m = raw.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
      if (!m) return raw;
      const y = parseInt(m[1], 10);
      const mo = parseInt(m[2], 10);
      const d = m[3] ? parseInt(m[3], 10) : 15;
      const dow = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
      if (enMode) {
        return `${EN_WEEKDAYS[dow]} ${d} ${EN_MONTH_FULL[mo - 1] || m[2]} ${y}`;
      }
      const mm = String(mo).padStart(2, '0');
      const dd = String(d).padStart(2, '0');
      return `${y}.${mm}.${dd} ${ZH_WEEKDAYS[dow]}`;
    }

    function buildSingleTeamChartHtml(team, rangeKey = 'all') {
      const enMode = isEnNow();
      const fullRanks = Array.isArray(team.monthly_ranks) ? team.monthly_ranks : [];
      const fullPts = Array.isArray(team.monthly_points) ? team.monthly_points : [];
      const totalM = months.length;
      if (!totalM || !fullRanks.length) {
        return `<div class="xcr-expand-empty">${enMode ? 'No monthly ranking history yet' : '暂无月度历史排名记录'}</div>`;
      }

      const sliceLen =
        rangeKey === '1y' ? 12 : rangeKey === '2y' ? 24 : rangeKey === '3y' ? 36 : totalM;
      const startIdx = Math.max(0, totalM - sliceLen);
      const rawMonths = months.slice(startIdx);
      const rawDates = dates.slice(startIdx);
      const rawRanks = fullRanks.slice(startIdx);
      const rawPts = fullPts.slice(startIdx);

      // 横轴按该队实际有数据的区间自适应裁切，避免在球队尚未参赛的空月份留出大段空白横轴
      let firstValid = -1;
      let lastValid = -1;
      for (let i = 0; i < rawRanks.length; i++) {
        const r = rawRanks[i];
        if (r !== null && r !== undefined && r > 0) {
          if (firstValid === -1) firstValid = i;
          lastValid = i;
        }
      }
      if (firstValid === -1) {
        return `<div class="xcr-expand-empty">${enMode ? 'No ranking history in this period' : '该时间段内暂无历史排名记录'}</div>`;
      }

      const winMonths = rawMonths.slice(firstValid, lastValid + 1);
      const winDates = rawDates.slice(firstValid, lastValid + 1);
      const ranksArr = rawRanks.slice(firstValid, lastValid + 1);
      const ptsArr = rawPts.slice(firstValid, lastValid + 1);
      const validRanks = ranksArr.filter((r) => r !== null && r !== undefined && r > 0);

      const mCount = winMonths.length;
      const svgW = Math.max(660, Math.min(1040, mCount * 54 + 100));
      const svgH = 228;
      const padL = 32;
      const padR = 30;
      const padT = 20;
      const padB = 38;
      const plotW = svgW - padL - padR;
      const plotH = svgH - padT - padB;

      // 纵轴严格按照选定时间段内该队的最高排名（数值最小）与最低排名（数值最大）动态缩放
      const minR = Math.min(...validRanks);
      const maxR = Math.max(...validRanks);
      const isFlat = minR === maxR;

      const xAt = (idx) => (mCount <= 1 ? padL + plotW / 2 : padL + (idx / (mCount - 1)) * plotW);
      const yAt = (rk) => (isFlat ? padT + plotH / 2 : padT + ((rk - minR) / (maxR - minR)) * plotH);

      const rankSpan = maxR - minR;
      const yStep = rankSpan <= 10 ? 1 : 2;
      const yGridHtml = [];
      for (let r = minR; r <= maxR; r++) {
        const y = yAt(r);
        const showLbl = r === minR || r === maxR || (r - minR) % yStep === 0;
        yGridHtml.push(`<line x1="${padL}" y1="${y.toFixed(1)}" x2="${svgW - padR}" y2="${y.toFixed(1)}" class="xcr-svg-grid" />`);
        if (showLbl) {
          yGridHtml.push(
            `<text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="xcr-svg-axis-txt">${r}</text>`
          );
        }
      }

      // 横轴刻度按实际有数据的月数与画布像素宽度自适应排布，首尾必显且相邻不重叠
      const minLabelGap = enMode ? 58 : 48;
      const stepPx = mCount > 1 ? plotW / (mCount - 1) : plotW;
      const xStep = Math.max(1, Math.ceil(minLabelGap / stepPx));
      const lastX = xAt(mCount - 1);
      const xLabelsHtml = winMonths
        .map((ym, idx) => {
          const isEdge = idx === 0 || idx === mCount - 1;
          const isTick = idx % xStep === 0 && lastX - xAt(idx) >= minLabelGap * 0.85;
          if (!isEdge && !isTick) return '';
          return `<text x="${xAt(idx).toFixed(1)}" y="${svgH - 12}" text-anchor="middle" class="xcr-svg-axis-txt">${escapeHtml(formatChartMonthLabel(ym, enMode))}</text>`;
        })
        .join('');

      const segments = [];
      let curSeg = [];
      const dots = [];
      for (let i = 0; i < mCount; i++) {
        const rk = ranksArr[i];
        if (rk !== null && rk !== undefined && rk > 0) {
          const pt = {
            x: xAt(i),
            y: yAt(rk),
            idx: i,
            rk,
            pts: ptsArr[i],
            ym: winMonths[i],
            dateStr: winDates[i] || `${winMonths[i]}-15`,
          };
          curSeg.push(pt);
          dots.push(pt);
        } else if (curSeg.length) {
          segments.push(curSeg);
          curSeg = [];
        }
      }
      if (curSeg.length) segments.push(curSeg);

      const lineColor = '#004e97';
      const pathHtml = segments
        .filter((seg) => seg.length >= 2)
        .map(
          (seg) =>
            `<polyline fill="none" stroke="${lineColor}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" points="${seg
              .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
              .join(' ')}" />`
        )
        .join('');

      const dotsHtml = dots
        .map(
          (p) =>
            `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.8" fill="${lineColor}" stroke="#ffffff" stroke-width="1.5" class="xcr-svg-dot" data-chart-dot-idx="${p.idx}" />`
        )
        .join('');

      const crosshairHtml = `<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${svgH - padB}" class="xcr-svg-crosshair hidden" data-chart-crosshair="${team.id}" />`;

      const colStep = mCount <= 1 ? plotW : plotW / (mCount - 1);
      const hitRectsHtml = dots
        .map((p) => {
          const rx = Math.max(padL, p.x - colStep / 2);
          const rw = Math.min(svgW - padR, p.x + colStep / 2) - rx;
          return `<rect x="${rx.toFixed(1)}" y="${padT}" width="${Math.max(12, rw).toFixed(1)}" height="${plotH}" fill="transparent" class="xcr-svg-hit" data-team-chart-id="${team.id}" data-team-month-idx="${p.idx}" data-tip-cx="${p.x.toFixed(1)}" data-tip-ym="${escapeHtml(p.ym)}" data-tip-date="${escapeHtml(p.dateStr)}" data-tip-rank="${p.rk}" data-tip-pts="${Number(p.pts ?? 1200).toFixed(2)}" />`;
        })
        .join('');

      return `
        <div class="xcr-chart-scroll">
          <svg viewBox="0 0 ${svgW} ${svgH}" class="xcr-trend-svg xcr-trend-svg-single" role="img" aria-label="${escapeHtml(team.name)} ${enMode ? 'Ranking History' : '历史排名走势图'}">
            ${yGridHtml.join('')}
            ${crosshairHtml}
            ${pathHtml}
            ${dotsHtml}
            ${xLabelsHtml}
            ${hitRectsHtml}
          </svg>
        </div>
      `;
    }

    const boardRowsHtml = teams.length
      ? teams
          .map((t) => {
            const isRanked = Number(t.category_rank || 0) > 0;
            const rankNum = isRanked ? Number(t.category_rank) : 0;
            const rankCls =
              rankNum === 1 ? 'is-gold' : rankNum === 2 ? 'is-silver' : rankNum === 3 ? 'is-bronze' : 'is-normal';
            const formList = Array.isArray(t.recent_form) ? t.recent_form : [];
            const recentCards = (Array.isArray(t.recent_rated_matches) ? t.recent_rated_matches : []).slice(-5);
            const formHtml = formList.length
              ? `<div class="xcr-form-dots">${formList
                  .map((f) => {
                    const oi = outcomeInfo(f.outcome);
                    const tip = `${f.opponent_name || ''} (${f.score_text || ''})`;
                    return `<span class="xcr-outcome-pill ${oi.cls}" title="${escapeHtml(tip)}">${isEn ? oi.en : oi.zh}</span>`;
                  })
                  .join('')}</div>`
              : '<span class="xcr-form-empty">暂无赛果</span>';

            return `
              <details class="xcr-board-acc" data-xcr-acc="${t.id}">
                <summary class="xcr-board-row">
                  <div class="xcr-board-col-rank">
                    <span class="rank-num-badge ${rankCls}">${isRanked ? rankNum : '—'}</span>
                  </div>
                  <div class="xcr-board-col-team">
                    <img src="${escapeHtml(t.logo_url || '/assets/logo-default.svg')}" alt="${escapeHtml(t.name)}" class="xcr-board-logo" loading="lazy">
                    <a href="#/teams/${t.id}" class="xcr-board-name xcr-board-name-link team-name-text" data-xcr-team-link="${t.id}">${escapeHtml(t.name)}</a>
                  </div>
                  <div class="xcr-board-col-form">${formHtml}</div>
                  <div class="xcr-board-col-pts">
                    <span class="xcr-board-pts">${Number(t.ranking_points || 1200).toFixed(2)}</span>
                    <span class="xcr-board-arrow" aria-hidden="true">▼</span>
                  </div>
                </summary>
                <div class="xcr-board-expand">
                  <div class="xcr-expand-section">
                    <div class="xcr-expand-sec-title">最近赛果</div>
                    ${
                      recentCards.length > 1
                        ? `<div class="xcr-strip-nav hidden" data-xcr-strip-nav="${t.id}">
                            <button type="button" class="xcr-strip-nav-btn" data-xcr-strip-dir="-1" data-xcr-strip-target="${t.id}" aria-label="${isEn ? 'Previous match' : '向左切换赛果'}" title="${isEn ? 'Scroll Left' : '向左切换'}">‹</button>
                            <button type="button" class="xcr-strip-nav-btn" data-xcr-strip-dir="1" data-xcr-strip-target="${t.id}" aria-label="${isEn ? 'Next match' : '向右切换赛果'}" title="${isEn ? 'Scroll Right' : '向右切换'}">›</button>
                          </div>`
                        : ''
                    }
                    ${
                      recentCards.length
                        ? `<div class="xcr-recent-cards-strip" data-xcr-cards-strip="${t.id}">${recentCards.map(renderRecentMatchCard).join('')}</div>`
                        : '<div class="xcr-expand-empty">该书院队暂无已计分的完赛记录</div>'
                    }
                  </div>
                  <div class="xcr-expand-section">
                    <div class="xcr-expand-sec-title">历史排名</div>
                    <div class="xcr-range-tabs" role="tablist">
                      <button type="button" class="xcr-range-btn" data-team-range-id="${t.id}" data-team-range="1y" role="tab" aria-selected="false">${isEn ? '1 Year' : '1年'}</button>
                      <button type="button" class="xcr-range-btn" data-team-range-id="${t.id}" data-team-range="2y" role="tab" aria-selected="false">${isEn ? '2 Years' : '2年'}</button>
                      <button type="button" class="xcr-range-btn" data-team-range-id="${t.id}" data-team-range="3y" role="tab" aria-selected="false">${isEn ? '3 Years' : '3年'}</button>
                      <button type="button" class="xcr-range-btn active" data-team-range-id="${t.id}" data-team-range="all" role="tab" aria-selected="true">${isEn ? 'All Years' : '全部年份'}</button>
                    </div>
                    <div class="xcr-team-chart-mount" data-team-chart-mount="${t.id}">
                      ${buildSingleTeamChartHtml(t, 'all')}
                    </div>
                  </div>
                </div>
              </details>
            `;
          })
          .join('')
      : '<div class="empty-state" style="padding:36px 16px;"><div class="empty-state-title">暂无书院足球队排名数据</div></div>';

    mainEl.innerHTML = `
      <div class="container detail-container">
        <div class="detail-breadcrumb">
          <a href="${escapeHtml(backHref)}" class="btn btn-outline btn-sm">${escapeHtml(backLabel)}</a>
          <a href="#/teams/compare" class="btn btn-outline btn-sm">书院对比</a>
        </div>

        <article class="detail-card">
          <div class="xcr-page-head">
            <h1 class="xcr-page-title">交大足协书院排名</h1>
          </div>

          <div class="xcr-board-table-head" aria-hidden="true">
            <div class="xcr-board-col-rank">排名</div>
            <div class="xcr-board-col-team">球队</div>
            <div class="xcr-board-col-form">最近赛果</div>
            <div class="xcr-board-col-pts">积分</div>
          </div>

          <div class="xcr-board-list" id="xcrBoardList">
            ${boardRowsHtml}
          </div>
        </article>

        <div id="xcrRankingsSimMount" style="margin-top:18px;"></div>

        <div class="xcr-chart-float-tip hidden" id="xcrChartFloatTip" role="status" aria-live="polite"></div>
      </div>
    `;

    const xcrSimMount = document.getElementById('xcrRankingsSimMount');
    if (xcrSimMount && teams.length >= 2 && global.SiteFootballP2 && typeof global.SiteFootballP2.mountXcrSimulator === 'function') {
      global.SiteFootballP2.mountXcrSimulator(xcrSimMount, { teams });
    }

    const boardList = document.getElementById('xcrBoardList');
    const floatTip = document.getElementById('xcrChartFloatTip');
    if (!boardList) return;

    // 仅点击球队名称时直接跳转球队详情页，不触发展开/收起
    boardList.querySelectorAll('[data-xcr-team-link]').forEach((link) => {
      link.addEventListener('click', (e) => {
        e.stopPropagation();
      });
    });

    function syncStripNav(tid) {
      const strip = boardList.querySelector(`[data-xcr-cards-strip="${tid}"]`);
      const nav = boardList.querySelector(`[data-xcr-strip-nav="${tid}"]`);
      if (!strip || !nav) return;
      const maxScroll = Math.max(0, strip.scrollWidth - strip.clientWidth);
      const hasOverflow = maxScroll > 2;
      nav.classList.toggle('hidden', !hasOverflow);
      if (!hasOverflow) return;
      const prevBtn = nav.querySelector('[data-xcr-strip-dir="-1"]');
      const nextBtn = nav.querySelector('[data-xcr-strip-dir="1"]');
      if (prevBtn) prevBtn.disabled = strip.scrollLeft <= 2;
      if (nextBtn) nextBtn.disabled = strip.scrollLeft >= maxScroll - 2;
    }

    // 展开某支球队时将横向最近赛果条默认滚到最右侧（最新比赛所在位置）并刷新左右切换按钮状态
    boardList.querySelectorAll('[data-xcr-acc]').forEach((acc) => {
      const tid = acc.getAttribute('data-xcr-acc');
      const strip = acc.querySelector(`[data-xcr-cards-strip="${tid}"]`);
      if (strip) {
        strip.addEventListener('scroll', () => syncStripNav(tid), { passive: true });
      }
      acc.addEventListener('toggle', () => {
        if (!acc.open || !strip) return;
        requestAnimationFrame(() => {
          strip.scrollLeft = strip.scrollWidth;
          syncStripNav(tid);
        });
      });
    });

    const onWinResize = () => {
      if (!document.body.contains(boardList)) {
        window.removeEventListener('resize', onWinResize);
        return;
      }
      boardList.querySelectorAll('[data-xcr-acc][open]').forEach((acc) => {
        syncStripNav(acc.getAttribute('data-xcr-acc'));
      });
    };
    window.addEventListener('resize', onWinResize);

    // 点击左右切换按钮滑动最近赛果卡片 + 历史排名年份快捷切换
    boardList.addEventListener('click', (e) => {
      const navBtn = e.target.closest('[data-xcr-strip-dir]');
      if (navBtn) {
        const tid = navBtn.getAttribute('data-xcr-strip-target');
        const dir = Number(navBtn.getAttribute('data-xcr-strip-dir')) || 1;
        const strip = boardList.querySelector(`[data-xcr-cards-strip="${tid}"]`);
        if (strip) {
          const firstCard = strip.querySelector('.xcr-recent-card');
          const step = firstCard ? firstCard.offsetWidth + 12 : 260;
          strip.scrollBy({ left: dir * step, behavior: 'smooth' });
        }
        return;
      }

      const rangeBtn = e.target.closest('[data-team-range]');
      if (!rangeBtn) return;
      const tid = Number(rangeBtn.getAttribute('data-team-range-id'));
      const nextRange = rangeBtn.getAttribute('data-team-range') || 'all';
      if (!tid) return;
      rangeByTeam.set(tid, nextRange);
      const tabGroup = rangeBtn.parentElement;
      if (tabGroup) {
        tabGroup.querySelectorAll('[data-team-range]').forEach((b) => {
          const act = b === rangeBtn;
          b.classList.toggle('active', act);
          b.setAttribute('aria-selected', act ? 'true' : 'false');
        });
      }
      const team = teamMapById.get(tid);
      const mount = boardList.querySelector(`[data-team-chart-mount="${tid}"]`);
      if (team && mount) {
        mount.innerHTML = buildSingleTeamChartHtml(team, nextRange);
        hideFloatTip();
      }
    });

    // 跟随鼠标指针白底黑字浮动提示卡片（从上到下：完整日期、名次、积分）+ 准星高亮
    let lastActiveSvg = null;
    function clearSvgHighlight(svg) {
      if (!svg) return;
      const ch = svg.querySelector('[data-chart-crosshair]');
      if (ch) ch.classList.add('hidden');
      svg.querySelectorAll('[data-chart-dot-idx]').forEach((d) => {
        d.setAttribute('r', '3.8');
        d.setAttribute('stroke-width', '1.5');
      });
    }
    function hideFloatTip() {
      if (floatTip) floatTip.classList.add('hidden');
      if (lastActiveSvg) {
        clearSvgHighlight(lastActiveSvg);
        lastActiveSvg = null;
      }
    }
    function positionFloatTip(clientX, clientY) {
      if (!floatTip) return;
      const offsetX = 14;
      const offsetY = 14;
      const w = floatTip.offsetWidth || 186;
      const h = floatTip.offsetHeight || 92;
      let left = clientX + offsetX;
      let top = clientY - h / 2;
      if (left + w + 10 > window.innerWidth) {
        left = Math.max(8, clientX - w - offsetX);
      }
      if (top < 8) top = 8;
      if (top + h + 8 > window.innerHeight) {
        top = Math.max(8, window.innerHeight - h - offsetY);
      }
      floatTip.style.left = `${Math.round(left)}px`;
      floatTip.style.top = `${Math.round(top)}px`;
    }
    function showFloatTipForHit(hit, clientX, clientY) {
      if (!hit || !floatTip) return;
      const svg = hit.closest('svg');
      if (lastActiveSvg && lastActiveSvg !== svg) clearSvgHighlight(lastActiveSvg);
      lastActiveSvg = svg;

      const idx = hit.getAttribute('data-team-month-idx');
      const cx = hit.getAttribute('data-tip-cx');
      const ym = hit.getAttribute('data-tip-ym');
      const dateStr = hit.getAttribute('data-tip-date') || (ym ? `${ym}-15` : '');
      const rk = hit.getAttribute('data-tip-rank');
      const pts = hit.getAttribute('data-tip-pts');
      const enMode = isEnNow();

      if (svg) {
        const ch = svg.querySelector('[data-chart-crosshair]');
        if (ch && cx) {
          ch.setAttribute('x1', cx);
          ch.setAttribute('x2', cx);
          ch.classList.remove('hidden');
        }
        svg.querySelectorAll('[data-chart-dot-idx]').forEach((d) => {
          const isMatch = d.getAttribute('data-chart-dot-idx') === idx;
          d.setAttribute('r', isMatch ? '6' : '3.8');
          d.setAttribute('stroke-width', isMatch ? '2.2' : '1.5');
        });
      }

      floatTip.innerHTML = `
        <div class="xcr-ft-time">${escapeHtml(formatTooltipFullDate(dateStr, enMode))}</div>
        <div class="xcr-ft-row"><span>${enMode ? 'Rank' : '名次'}</span><strong>${escapeHtml(rk)}</strong></div>
        <div class="xcr-ft-row"><span>${enMode ? 'Points' : '积分'}</span><strong>${escapeHtml(pts)}</strong></div>
      `;
      floatTip.classList.remove('hidden');
      positionFloatTip(clientX, clientY);
    }

    boardList.addEventListener('mousemove', (e) => {
      const hit = e.target.closest('[data-tip-date]');
      if (!hit) {
        hideFloatTip();
        return;
      }
      showFloatTipForHit(hit, e.clientX, e.clientY);
    });
    boardList.addEventListener('click', (e) => {
      const hit = e.target.closest('[data-tip-date]');
      if (!hit) return;
      showFloatTipForHit(hit, e.clientX, e.clientY);
    });
    boardList.addEventListener('mouseleave', hideFloatTip);
    boardList.addEventListener('scroll', hideFloatTip, true);
  }


  async function renderTeamRankingDetailPage(mainEl, teamId, returnInfo = null) {
    mainEl.innerHTML = '<div class="loading-box">正在加载 XCR 积分详情...</div>';
    const data = await apiFetch(`/api/public/teams/${teamId}`);
    const t = data.item;
    const st = t.stats || {};
    const ledger = Array.isArray(t.ranking_ledger) ? t.ranking_ledger : [];
    const breakdown = Array.isArray(t.ranking_breakdown) ? t.ranking_breakdown : [];
    const isCollegeTeam = t.category === '书院足球队';
    const displayRank = Number(st.category_rank || 0);
    const displayTotal = Number(st.category_teams_count || 0);
    const ratedCount = Number(st.rated_matches_count || 0);
    const backHref = (returnInfo && returnInfo.href) || `#/teams/${t.id}`;
    const backLabel = (returnInfo && returnInfo.label) || `← 返回《${t.name}》`;
    const isEn = Boolean(global.SiteI18n && global.SiteI18n.getLang() === 'en');

    const formatSigned = (val, digits = 2) => {
      const n = Number(val || 0);
      if (Math.abs(n) < 0.005) return (0).toFixed(digits);
      return n > 0 ? `+${n.toFixed(digits)}` : n.toFixed(digits);
    };

    const renderLedgerRow = (item) => {
      if (item.type === 'reversion') {
        const dNum = Number(item.delta || 0);
        const dCls = dNum > 0.005 ? 'is-pos' : dNum < -0.005 ? 'is-neg' : 'is-zero';
        return `
          <tr class="xcr-reversion-row">
            <td colspan="5">
              <span class="xcr-rev-badge">${isEn ? 'Seasonal Reversion' : '跨学年换血回归'}</span>
              <span>${escapeHtml(item.from_season)} → ${escapeHtml(item.to_season)}</span>
              <span class="xcr-rev-note">${isEn ? 'Retain 75% toward 1200' : '保留 75%（向基准分 1200 回归 25%）'}</span>
            </td>
            <td><span class="xcr-delta-chip ${dCls}">${formatSigned(dNum, 2)}</span></td>
            <td class="standings-pts">${Number(item.rating_after || 1200).toFixed(2)}</td>
          </tr>
        `;
      }

      const outMap = {
        win: { cls: 'is-win', zh: '胜', en: 'W' },
        loss: { cls: 'is-loss', zh: '负', en: 'L' },
        draw: { cls: 'is-draw', zh: '平', en: 'D' },
        pso_win: { cls: 'is-pso-win', zh: '点胜', en: 'PSO W' },
        pso_loss: { cls: 'is-pso-loss', zh: '点负', en: 'PSO L' },
      };
      const om = outMap[item.outcome] || outMap.draw;
      const dNum = Number(item.delta || 0);
      let deltaBadge = `<span class="xcr-delta-chip is-zero">0.00</span>`;
      if (item.ko_protected) {
        deltaBadge = `<span class="xcr-delta-chip is-zero">0.00</span>`;
      } else if (dNum > 0.005) {
        deltaBadge = `<span class="xcr-delta-chip is-pos">+${dNum.toFixed(2)}</span>`;
      } else if (dNum < -0.005) {
        deltaBadge = `<span class="xcr-delta-chip is-neg">${dNum.toFixed(2)}</span>`;
      }

      const roundText = item.round_name || item.stage || '';
      const timeShort = item.match_time ? String(item.match_time).slice(0, 10) : '';
      return `
        <tr>
          <td class="st-team-col">
            <a href="#/matches/${item.match_id}" style="font-weight:700;color:var(--xjtu-blue-dark);display:inline-block;">${escapeHtml(item.archive_title)}</a>
            <div style="font-size:11.5px;color:var(--text-muted);display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:2px;">
              ${roundText ? `<span>${escapeHtml(roundText)}</span>` : ''}
              ${timeShort ? `<span>${escapeHtml(timeShort)}</span>` : ''}
            </div>
          </td>
          <td class="st-team-col">
            <a href="#/teams/${item.opponent_id}" style="display:inline-flex;align-items:center;gap:6px;text-decoration:none;color:inherit;">
              <img src="${escapeHtml(item.opponent_logo || '/assets/logo-default.svg')}" alt="" style="width:20px;height:20px;object-fit:contain;border-radius:3px;background:#fff;border:1px solid var(--border-color);padding:1px;">
              <span class="team-name-text" style="font-weight:700;">${escapeHtml(item.opponent_name)}</span>
              <span style="font-size:11.5px;color:var(--text-muted);">(${Number(item.opponent_rating_before || 1200).toFixed(2)})</span>
            </a>
          </td>
          <td style="white-space:nowrap;">
            <span class="xcr-outcome-pill ${om.cls}">${isEn ? om.en : om.zh}</span>
            <strong style="margin-left:4px;">${escapeHtml(item.score_text)}</strong>
            ${item.penalty_text ? `<span style="font-size:11.5px;color:var(--text-muted);margin-left:2px;">(${isEn ? 'P ' : '点 '}${escapeHtml(item.penalty_text)})</span>` : ''}
          </td>
          <td style="white-space:nowrap;font-size:12.5px;">${item.importance_weight} × ${Number(item.gd_multiplier || 1).toFixed(2)}</td>
          <td style="white-space:nowrap;font-size:12.5px;">${(Number(item.expected_score || 0.5) * 100).toFixed(1)}%</td>
          <td style="white-space:nowrap;">${deltaBadge}</td>
          <td class="standings-pts" style="font-size:14.5px;white-space:nowrap;">${Number(item.rating_after || 1200).toFixed(2)}</td>
        </tr>
      `;
    };

    const INITIAL_LEDGER_ROWS = 20;
    const initLedger = ledger.slice(0, INITIAL_LEDGER_ROWS);
    const remainLedger = ledger.length - initLedger.length;

    mainEl.innerHTML = `
      <div class="container detail-container">
        <div class="detail-breadcrumb">
          <a href="${escapeHtml(backHref)}" class="btn btn-outline btn-sm">${escapeHtml(backLabel)}</a>
        </div>

        <div class="team-hero-card">
          <img src="${escapeHtml(t.logo_url || '/assets/logo-default.svg')}" alt="${escapeHtml(t.name)}" class="team-hero-logo">
          <div style="flex:1;min-width:220px;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
              <span class="badge badge-blue">交大足协书院排名</span>
            </div>
            <h1 style="margin:0 0 6px;font-size:25px;font-weight:900;color:var(--xjtu-blue-dark);"><span class="team-name-text">${escapeHtml(t.name)}</span> · XCR 实力积分详情</h1>
            ${
              isCollegeTeam
                ? `<div style="font-size:14px;color:var(--text-secondary);display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;">
                    <span>${isEn ? 'Current Rank: ' : '当前排名：'}<strong>${displayRank ? (isEn ? `${displayRank}` : `第 ${displayRank} 名`) : (isEn ? 'Unranked' : '暂未上榜')}</strong>${displayTotal ? (isEn ? ` (of ${displayTotal})` : `（共 ${displayTotal} 队）`) : ''}</span>
                    <span>${isEn ? 'Current Points: ' : '当前积分：'}<strong style="color:#b45309;font-size:16px;">${Number(st.ranking_points || 1200).toFixed(2)}${isEn ? ' pts' : ' 分'}</strong></span>
                    ${ratedCount > 0 ? `<span>${isEn ? 'Peak: ' : '历史峰值：'}<strong>${Number(st.ranking_peak || 1200).toFixed(2)}</strong></span>` : ''}
                    <span>${isEn ? 'Rated Matches: ' : '计分场次：'}<strong>${ratedCount}</strong></span>
                  </div>`
                : `<div style="font-size:14px;color:var(--text-secondary);">交大足协书院排名仅面向书院足球队统计，老乡杯足球队不参与该积分体系。</div>`
            }
          </div>
        </div>

        ${
          isCollegeTeam
            ? `<article class="detail-card">
                <div class="xcr-ledger-head">
                  <h2 style="margin:0;font-size:19px;color:var(--xjtu-blue-dark);">XJTUFA-SUM 积分变动明细</h2>
                  <div class="xcr-tabs" id="xcrViewTabs" role="tablist">
                    <button type="button" class="xcr-tab-btn active" data-xcr-tab="ledger" role="tab" aria-selected="true">逐场积分流水</button>
                    <button type="button" class="xcr-tab-btn" data-xcr-tab="archives" role="tab" aria-selected="false">按赛事汇总</button>
                  </div>
                </div>

                <div data-xcr-panel="ledger">
                  ${
                    ledger.length
                      ? `<div style="overflow-x:auto;">
                          <table class="standings-table xcr-ledger-table">
                            <thead>
                              <tr>
                                <th class="st-team-col">赛事与轮次</th>
                                <th class="st-team-col">对手（赛前分）</th>
                                <th>比分</th>
                                <th>I × G</th>
                                <th>预期 We</th>
                                <th>变动 ΔP</th>
                                <th>赛后积分</th>
                              </tr>
                            </thead>
                            <tbody id="xcrLedgerBody">
                              ${initLedger.map(renderLedgerRow).join('')}
                            </tbody>
                            <tfoot>
                              <tr>
                                <td colspan="6" style="text-align:right;font-weight:800;padding:10px 12px;">当前 XCR 实力积分：</td>
                                <td class="standings-pts" style="font-size:16px;padding:10px 8px;white-space:nowrap;">${Number(st.ranking_points || 1200).toFixed(2)} 分</td>
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                        ${
                          remainLedger > 0
                            ? `<div id="xcrLedgerMoreWrap" style="margin-top:14px;text-align:center;">
                                <button type="button" class="btn btn-outline btn-sm" id="xcrLedgerMoreBtn">查看更多（还有 ${remainLedger} 条）</button>
                              </div>`
                            : ''
                        }`
                      : '<p style="margin:0;color:var(--text-muted);font-size:14px;">该书院队暂无已计分的正式完赛记录（当前保持初始基准分 1200.00）</p>'
                  }
                </div>

                <div data-xcr-panel="archives" class="hidden">
                  ${
                    breakdown.length
                      ? `<div style="overflow-x:auto;">
                          <table class="standings-table">
                            <thead>
                              <tr>
                                <th class="st-team-col">赛事与学年</th>
                                <th>系列类别</th>
                                <th>计分场次</th>
                                <th>战绩</th>
                                <th>赛前积分</th>
                                <th>本届净变动</th>
                                <th>赛后积分</th>
                              </tr>
                            </thead>
                            <tbody>
                              ${breakdown
                                .map((b) => {
                                  const dNum = Number(b.rating_delta || 0);
                                  const dCls = dNum > 0.005 ? 'is-pos' : dNum < -0.005 ? 'is-neg' : 'is-zero';
                                  return `
                                <tr>
                                  <td class="st-team-col">
                                    <a href="#/archives/${b.archive_id}" style="font-weight:700;color:var(--xjtu-blue-dark);">${escapeHtml(b.title)}</a>
                                    <div style="font-size:11.5px;color:var(--text-muted);">${escapeHtml(b.academic_year)}</div>
                                  </td>
                                  <td><span class="badge badge-gray">${escapeHtml(b.event_type)}</span></td>
                                  <td>${b.matches_count}</td>
                                  <td>${b.wins}胜 ${b.draws}平 ${b.losses}负</td>
                                  <td>${Number(b.rating_start || 1200).toFixed(2)}</td>
                                  <td><span class="xcr-delta-chip ${dCls}">${formatSigned(dNum, 2)}</span></td>
                                  <td class="standings-pts" style="font-size:15px;">${Number(b.rating_end || 1200).toFixed(2)}</td>
                                </tr>
                              `;
                                })
                                .join('')}
                            </tbody>
                          </table>
                        </div>`
                      : '<p style="margin:0;color:var(--text-muted);font-size:14px;">暂无赛事汇总记录</p>'
                  }
                </div>
              </article>`
            : ''
        }
      </div>
    `;

    const tabBar = document.getElementById('xcrViewTabs');
    if (tabBar) {
      tabBar.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-xcr-tab]');
        if (!btn) return;
        const target = btn.getAttribute('data-xcr-tab');
        tabBar.querySelectorAll('[data-xcr-tab]').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        mainEl.querySelectorAll('[data-xcr-panel]').forEach((p) => {
          p.classList.toggle('hidden', p.getAttribute('data-xcr-panel') !== target);
        });
      });
    }

    const moreBtn = document.getElementById('xcrLedgerMoreBtn');
    const bodyEl = document.getElementById('xcrLedgerBody');
    const moreWrap = document.getElementById('xcrLedgerMoreWrap');
    if (moreBtn && bodyEl && ledger.length > INITIAL_LEDGER_ROWS) {
      let shown = INITIAL_LEDGER_ROWS;
      moreBtn.addEventListener('click', () => {
        const nextSlice = ledger.slice(shown, shown + 20);
        if (nextSlice.length) {
          bodyEl.insertAdjacentHTML('beforeend', nextSlice.map(renderLedgerRow).join(''));
          shown += nextSlice.length;
        }
        const rem = ledger.length - shown;
        if (rem > 0) {
          moreBtn.textContent = isEn ? `Show More (${rem} left)` : `查看更多（还有 ${rem} 条）`;
        } else if (moreWrap) {
          moreWrap.innerHTML = `<span style="font-size:12.5px;color:var(--text-muted);">${isEn ? `Showing all ${ledger.length} entries` : `已展示全部 ${ledger.length} 条记录`}</span>`;
        }
      });
    }
  }

  /* ---------- 5.6 球队历史荣誉详情页（仅保留冠亚季军统计卡片） ---------- */

  global._SiteFootballXcr = {
    renderTeamRankingsSidebarHtml,
    renderCollegeRankingsPage,
    renderTeamRankingDetailPage,
  };
})(window);
