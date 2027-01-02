/* =========================================================
   交大足协官网 - 赛事详情、比赛详情、淘汰赛签表与榜单子模块
   ========================================================= */
(function (global) {
  const { apiFetch, escapeHtml } = global.AppApi;
  const {
    INITIAL_MATCHES_VISIBLE,
    LOAD_MORE_MATCHES_STEP,
    LEADERBOARD_PREVIEW_LIMIT,
    getRoundBadgeClass,
    getRoundPillClass,
    compareGroupNames,
    sortMatchesDesc,
    sortMatchesByNoDesc,
    groupArchiveMatchesStructured,
    renderJerseyBadge,
    renderPlayerRoleBadges,
    renderEventSvgIcon,
    renderArchiveStatusBadge,
    renderMatchTimelineHtml,
    renderMatchCard,
  } = global._SiteFootballShared;

  async function renderMatchDetailPage(mainEl, matchId, returnInfo = null) {
    mainEl.innerHTML = '<div class="loading-box">正在加载比赛详情...</div>';
    const data = await apiFetch(`/api/public/matches/${matchId}`);
    const m = data.item;
    const isCompleted = m.status === 'completed';
    const events = Array.isArray(m.events) ? m.events : [];
    const lineups = m.lineups && typeof m.lineups === 'object' ? m.lineups : { home: [], away: [] };
    const homeLineup = Array.isArray(lineups.home) ? lineups.home : [];
    const awayLineup = Array.isArray(lineups.away) ? lineups.away : [];
    const hasPen =
      isCompleted &&
      m.home_penalty_score !== null &&
      m.home_penalty_score !== undefined &&
      m.away_penalty_score !== null &&
      m.away_penalty_score !== undefined;

    const backHref = (returnInfo && returnInfo.href) || `#/archives/${m.archive_id}`;
    const backLabel = (returnInfo && returnInfo.label) || '← 返回赛事详情';
    // 历史交锋仅在比赛未开始（且赛事未结束）时显示，赛后隐藏
    const showH2H = !isCompleted && m.event_status !== '已结束';
    const h2h = m.h2h && typeof m.h2h === 'object' ? m.h2h : { total: 0, home_wins: 0, draws: 0, away_wins: 0, home_goals: 0, away_goals: 0, matches: [] };
    const recentForm = m.recent_form && typeof m.recent_form === 'object' ? m.recent_form : { home: [], away: [] };
    const refereeCrew = Array.isArray(m.referee_crew) ? m.referee_crew : [];

    const renderFormPills = (list) => {
      if (!Array.isArray(list) || !list.length) {
        return '<span style="font-size:12.5px;color:var(--text-muted);">暂无近期完赛记录</span>';
      }
      return list
        .map((f) => {
          const cls = f.result === 'W' ? 'is-win' : f.result === 'L' ? 'is-loss' : 'is-draw';
          const lbl = f.result === 'W' ? '胜' : f.result === 'L' ? '负' : '平';
          const tip = `${f.match_time || ''} vs ${f.opponent_name} (${f.score_text})`;
          return `<a href="#/matches/${f.match_id}" class="form-result-pill ${cls}" title="${escapeHtml(tip)}">${lbl}</a>`;
        })
        .join('');
    };

    const h2hTotal = Number(h2h.total || 0);
    const hwPct = h2hTotal > 0 ? Math.round((Number(h2h.home_wins || 0) / h2hTotal) * 100) : 33;
    const drPct = h2hTotal > 0 ? Math.round((Number(h2h.draws || 0) / h2hTotal) * 100) : 34;
    const awPct = Math.max(0, 100 - hwPct - drPct);

    const eventLegendItems = [
      { type: 'goal', label: '进球' },
      { type: 'assist', label: '助攻' },
      { type: 'sub_out', label: '换下' },
      { type: 'sub_in', label: '换上' },
      { type: 'penalty_goal', label: '打进点球' },
      { type: 'penalty_miss', label: '失点' },
      { type: 'own_goal', label: '乌龙' },
      { type: 'yellow_card', label: '黄牌' },
      { type: 'red_card', label: '红牌' },
      { type: 'second_yellow_red', label: '双黄变一红' },
    ];

    const renderTeamLineupCol = (teamId, teamName, teamLogo, starters) => `
      <div class="match-lineup-col">
        <div class="match-lineup-col-head">
          <a href="#/teams/${teamId}" class="match-lineup-team-link">
            <img src="${escapeHtml(teamLogo || '/assets/logo-default.svg')}" alt="${escapeHtml(teamName)}" class="match-lineup-team-logo" loading="lazy">
            <span class="team-name-text" style="font-weight:800;font-size:15px;">${escapeHtml(teamName || '')}</span>
          </a>
          <span class="badge badge-gray">${starters.length} 人</span>
        </div>
        ${
          starters.length
            ? `<div class="match-lineup-list">
                ${starters
                  .map(
                    (p) => `
                  <a href="#/players/${p.player_id}" class="match-lineup-row">
                    <img src="${escapeHtml(p.photo_url || '/assets/player-default.svg')}" alt="${escapeHtml(p.player_name)}" class="match-lineup-avatar" loading="lazy">
                    <div class="match-lineup-player-info">
                      ${renderJerseyBadge(p.jersey_number, true)}
                      <span class="player-name-text" style="font-weight:700;">${escapeHtml(p.player_name)}</span>
                      ${renderPlayerRoleBadges({ isSpecial: p.is_special_athlete, isCaptain: p.is_captain, isGoalkeeper: p.is_goalkeeper })}
                    </div>
                  </a>
                `
                  )
                  .join('')}
              </div>`
            : '<div class="match-lineup-empty">暂未录入首发名单</div>'
        }
      </div>
    `;

    mainEl.innerHTML = `
      <div class="container detail-container">
        <div class="detail-breadcrumb">
          <a href="${escapeHtml(backHref)}" class="btn btn-outline btn-sm">${escapeHtml(backLabel)}</a>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            ${!isCompleted ? `<a href="/api/public/matches/${m.id}/calendar.ics" class="btn btn-outline btn-sm">加入日历</a>` : ''}
            <button type="button" class="btn btn-outline btn-sm" id="genMatchPosterBtn">生成战报图</button>
            <button type="button" class="btn btn-ghost btn-sm" id="copyMatchShareBtn">复制本页分享链接</button>
            ${m.archive_id && backHref !== `#/archives/${m.archive_id}` ? `<a href="#/archives/${m.archive_id}" class="btn btn-primary btn-sm">查看所属赛事 →</a>` : ''}
          </div>
        </div>

        <article class="detail-card match-detail-hero">
          ${m.match_no ? `<div class="match-detail-no-row"><span class="match-no-pill is-lg">${escapeHtml(m.match_no)}</span></div>` : ''}
          <div class="match-detail-tags">
            ${m.academic_year ? `<span class="badge badge-gray">${escapeHtml(m.academic_year)}</span>` : ''}
            ${m.archive_title ? `<a href="#/archives/${m.archive_id}" class="badge badge-blue" style="font-size:12.5px;">${escapeHtml(m.archive_title)}</a>` : ''}
            ${m.stage ? `<span class="badge badge-gray">${escapeHtml(m.stage)}</span>` : ''}
            ${m.round_name ? `<span class="badge ${getRoundBadgeClass(m.round_name)}">${escapeHtml(m.round_name)}</span>` : ''}
            ${!isCompleted ? '<span class="badge badge-gray">未开始</span>' : ''}
          </div>

          <div class="match-detail-scoreboard">
            <a href="#/teams/${m.home_team_id}" class="match-detail-team is-home">
              <img src="${escapeHtml(m.home_team_logo || '/assets/logo-default.svg')}" alt="${escapeHtml(m.home_team_name)}" class="match-detail-logo">
              <div class="match-detail-team-name team-name-text">${escapeHtml(m.home_team_name)}</div>
            </a>

            <div class="match-detail-score-col">
              ${
                isCompleted
                  ? `<div class="match-detail-score">${m.home_score ?? 0} : ${m.away_score ?? 0}</div>
                     ${hasPen ? `<div class="match-detail-pen">点球大战 ${m.home_penalty_score} : ${m.away_penalty_score}</div>` : ''}
                     ${
                       m.replay_url
                         ? `<a href="${escapeHtml(m.replay_url)}" target="_blank" rel="noopener noreferrer" class="match-replay-btn">
                             <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6,4 20,12 6,20"></polygon></svg>
                             <span>观看回放</span>
                           </a>`
                         : ''
                     }`
                  : `<div class="match-detail-vs">VS</div>`
              }
            </div>

            <a href="#/teams/${m.away_team_id}" class="match-detail-team is-away">
              <img src="${escapeHtml(m.away_team_logo || '/assets/logo-default.svg')}" alt="${escapeHtml(m.away_team_name)}" class="match-detail-logo">
              <div class="match-detail-team-name team-name-text">${escapeHtml(m.away_team_name)}</div>
            </a>
          </div>

          <div class="match-detail-meta">
            ${m.match_time ? `<span>比赛时间：${escapeHtml(m.match_time)}</span>` : ''}
            ${m.venue ? `<span>比赛场地：${escapeHtml(m.venue)}</span>` : ''}
            ${m.notes ? `<span>备注：${escapeHtml(m.notes)}</span>` : ''}
          </div>
        </article>

        <div class="match-detail-tabs" id="matchDetailTabs" role="tablist">
          <button type="button" class="match-detail-tab active" data-match-tab="events" role="tab" aria-selected="true">赛况</button>
          <button type="button" class="match-detail-tab" data-match-tab="lineups" role="tab" aria-selected="false">首发阵容</button>
          <button type="button" class="match-detail-tab" data-match-tab="referees" role="tab" aria-selected="false">裁判组</button>
          ${showH2H ? '<button type="button" class="match-detail-tab" data-match-tab="h2h" role="tab" aria-selected="false">历史交锋</button>' : ''}
        </div>

        <div data-match-panel="events">
          <section class="detail-card match-event-legend-card">
            <div class="match-event-legend-title">事件标识说明</div>
            <div class="match-event-legend-grid">
              ${eventLegendItems
                .map(
                  (it) => `<span class="match-legend-chip"><span class="match-legend-icon">${renderEventSvgIcon(it.type, 18)}</span><span>${it.label}</span></span>`
                )
                .join('')}
            </div>
          </section>

          <section class="detail-card">
            <h2 style="margin:0 0 14px;font-size:19px;color:var(--xjtu-blue-dark);">赛况${events.length ? `（共 ${events.length} 条）` : ''}</h2>
            ${
              isCompleted
                ? renderMatchTimelineHtml(m)
                : '<div style="text-align:center;font-size:14px;color:var(--text-muted);padding:24px;">该场比赛尚未开始，开赛完赛后将在此展示赛况时间轴</div>'
            }
          </section>
        </div>

        <div data-match-panel="lineups" class="hidden">
          <section class="detail-card">
            <h2 style="margin:0 0 16px;font-size:19px;color:var(--xjtu-blue-dark);">首发阵容</h2>
            ${
              homeLineup.length || awayLineup.length
                ? `<div class="match-lineup-grid">
                    ${renderTeamLineupCol(m.home_team_id, m.home_team_name, m.home_team_logo, homeLineup)}
                    ${renderTeamLineupCol(m.away_team_id, m.away_team_name, m.away_team_logo, awayLineup)}
                  </div>`
                : '<div style="text-align:center;font-size:14px;color:var(--text-muted);padding:24px;">暂未录入本场比赛首发阵容</div>'
            }
          </section>
        </div>

        <div data-match-panel="referees" class="hidden">
          <section class="detail-card">
            <h2 style="margin:0 0 16px;font-size:19px;color:var(--xjtu-blue-dark);">裁判组</h2>
            ${
              refereeCrew.length
                ? `<div class="match-referee-grid">
                    ${refereeCrew
                      .map(
                        (rf) => `
                      <a href="#/referees/${rf.id}" class="match-referee-card">
                        <img src="${escapeHtml(rf.photo_url || '/assets/player-default.svg')}" alt="${escapeHtml(rf.name)}" class="match-referee-photo" loading="lazy">
                        <div class="match-referee-info">
                          <span class="badge ${rf.role === '主裁判' ? 'badge-gold' : 'badge-gray'}" style="margin-bottom:4px;">${escapeHtml(rf.role)}</span>
                          <div class="match-referee-name player-name-text">${escapeHtml(rf.name)}</div>
                          <span class="badge badge-blue">${escapeHtml(rf.level || '校级裁判')}</span>
                        </div>
                      </a>
                    `
                      )
                      .join('')}
                  </div>`
                : '<div style="text-align:center;font-size:14px;color:var(--text-muted);padding:24px;">暂未指派本场比赛裁判组</div>'
            }
          </section>
        </div>

        ${
          showH2H
            ? `<div data-match-panel="h2h" class="hidden">
          <section class="detail-card" style="margin-bottom:18px;">
            <h2 style="margin:0 0 14px;font-size:19px;color:var(--xjtu-blue-dark);">近期状态</h2>
            <div class="h2h-form-grid">
              <div class="h2h-form-box">
                <a href="#/teams/${m.home_team_id}" class="h2h-form-team">
                  <img src="${escapeHtml(m.home_team_logo || '/assets/logo-default.svg')}" alt="" class="h2h-mini-logo">
                  <span class="team-name-text">${escapeHtml(m.home_team_name)}</span>
                </a>
                <div class="h2h-form-pills">${renderFormPills(recentForm.home)}</div>
              </div>
              <div class="h2h-form-box">
                <a href="#/teams/${m.away_team_id}" class="h2h-form-team">
                  <img src="${escapeHtml(m.away_team_logo || '/assets/logo-default.svg')}" alt="" class="h2h-mini-logo">
                  <span class="team-name-text">${escapeHtml(m.away_team_name)}</span>
                </a>
                <div class="h2h-form-pills">${renderFormPills(recentForm.away)}</div>
              </div>
            </div>
          </section>

          <section class="detail-card">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:14px;">
              <h2 style="margin:0;font-size:19px;color:var(--xjtu-blue-dark);">历史交锋记录${h2hTotal ? `（共 ${h2hTotal} 场）` : ''}</h2>
            </div>
            ${
              h2hTotal
                ? `
                  <div class="h2h-summary-wrap">
                    <div class="h2h-summary-counts">
                      <div class="h2h-count-col is-home">
                        <strong class="h2h-count-num">${h2h.home_wins || 0}</strong>
                        <span class="team-name-text">${escapeHtml(m.home_team_name)} 胜</span>
                      </div>
                      <div class="h2h-count-col is-draw">
                        <strong class="h2h-count-num">${h2h.draws || 0}</strong>
                        <span>平局</span>
                      </div>
                      <div class="h2h-count-col is-away">
                        <strong class="h2h-count-num">${h2h.away_wins || 0}</strong>
                        <span class="team-name-text">${escapeHtml(m.away_team_name)} 胜</span>
                      </div>
                    </div>
                    <div class="h2h-ratio-bar">
                      <span class="h2h-bar-home" style="width:${hwPct}%;"></span>
                      <span class="h2h-bar-draw" style="width:${drPct}%;"></span>
                      <span class="h2h-bar-away" style="width:${awPct}%;"></span>
                    </div>
                  </div>
                  <div class="h2h-match-list">
                    ${(h2h.matches || [])
                      .map((hm) => {
                        const hmPen =
                          hm.home_penalty_score !== null &&
                          hm.home_penalty_score !== undefined &&
                          hm.away_penalty_score !== null &&
                          hm.away_penalty_score !== undefined;
                        return `
                          <a href="#/matches/${hm.id}" class="h2h-match-row ${hm.is_current ? 'is-current' : ''}">
                            <div class="h2h-match-meta">
                              ${hm.academic_year ? `<span class="badge badge-gray">${escapeHtml(hm.academic_year)}</span>` : ''}
                              <span style="font-weight:700;color:var(--xjtu-blue);">${escapeHtml(hm.archive_title)}</span>
                              ${hm.round_name ? `<span class="badge ${getRoundBadgeClass(hm.round_name)}">${escapeHtml(hm.round_name)}</span>` : ''}
                              ${hm.is_current ? '<span class="badge badge-gold">本场</span>' : ''}
                              ${hm.match_time ? `<span style="color:var(--text-muted);">${escapeHtml(hm.match_time)}</span>` : ''}
                            </div>
                            <div class="h2h-match-teams">
                              <span class="team-name-text" style="text-align:right;font-weight:800;">${escapeHtml(hm.home_team_name)}</span>
                              <span class="h2h-match-score">${hm.home_score}:${hm.away_score}${hmPen ? `<small>(${hm.home_penalty_score}:${hm.away_penalty_score})</small>` : ''}</span>
                              <span class="team-name-text" style="text-align:left;font-weight:800;">${escapeHtml(hm.away_team_name)}</span>
                            </div>
                          </a>
                        `;
                      })
                      .join('')}
                  </div>
                `
                : '<div style="text-align:center;font-size:14px;color:var(--text-muted);padding:24px;">两队暂无历史已完赛交锋记录</div>'
            }
          </section>
        </div>`
            : ''
        }
        ${
          !isCompleted && m.home_team_category === '书院足球队' && m.away_team_category === '书院足球队' && m.home_team_id && m.away_team_id
            ? '<div id="matchXcrSimMount" style="margin-top:16px;"></div>'
            : ''
        }
      </div>
    `;

    const simMount = document.getElementById('matchXcrSimMount');
    if (simMount && global.SiteFootballP2 && typeof global.SiteFootballP2.mountXcrSimulator === 'function') {
      global.SiteFootballP2.mountXcrSimulator(simMount, {
        fixedHome: { id: m.home_team_id, name: m.home_team_name },
        fixedAway: { id: m.away_team_id, name: m.away_team_name },
        eventType: m.event_type || '秋季联赛',
        stage: m.stage || '小组赛',
        roundName: m.round_name || '',
      });
    }

    const posterBtn = document.getElementById('genMatchPosterBtn');
    if (posterBtn && global.PosterGenerator) {
      posterBtn.addEventListener('click', () => global.PosterGenerator.openMatchPoster(m));
    }
    const shareMatchBtn = document.getElementById('copyMatchShareBtn');
    if (shareMatchBtn) {
      shareMatchBtn.addEventListener('click', async () => {
        const url = `${global.location.origin}/share/matches/${m.id}`;
        const ok = await global.AppApi.copyText(url);
        global.AppApi.showToast(ok ? '已复制分享链接（微信/QQ自动显示战报卡片）' : '复制失败，请手动复制地址栏', ok ? 'success' : 'warning');
      });
    }

    const tabsWrap = document.getElementById('matchDetailTabs');
    if (tabsWrap) {
      tabsWrap.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-match-tab]');
        if (!btn) return;
        const tabKey = btn.getAttribute('data-match-tab');
        tabsWrap.querySelectorAll('[data-match-tab]').forEach((b) => {
          const isAct = b === btn;
          b.classList.toggle('active', isAct);
          b.setAttribute('aria-selected', isAct ? 'true' : 'false');
        });
        mainEl.querySelectorAll('[data-match-panel]').forEach((panel) => {
          panel.classList.toggle('hidden', panel.getAttribute('data-match-panel') !== tabKey);
        });
      });
    }
  }

  /* ---------- 2.5 淘汰赛赛程图（自适应 4/8/16 强与单败/双败赛制） ---------- */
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
        sections: [{ key: 'main', title: '', tone: 'main', rounds }],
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
        { key: 'winners', title: '胜者组', tone: 'winners', rounds: winnersRounds },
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

  function formatKoShortTime(raw) {
    const str = String(raw || '').trim();
    if (!str) return '';
    const m = str.match(/\d{4}[-/.](\d{1,2})[-/.](\d{1,2})(?:\s+(\d{1,2}:\d{2}))?/);
    if (m) return `${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}${m[3] ? ` ${m[3]}` : ''}`;
    return str;
  }

  function renderKoSlotCard(slotDef, resolvedMap, extraClass = '') {
    const data = (resolvedMap && resolvedMap[slotDef.id]) || null;
    const isComp = data && data.status === 'completed';
    const linkedMatchId = data && data.match_id ? Number(data.match_id) : 0;
    const hasPen =
      isComp &&
      data.home_penalty_score !== null &&
      data.home_penalty_score !== undefined &&
      data.away_penalty_score !== null &&
      data.away_penalty_score !== undefined;

    const renderTeamLine = (side) => {
      const tid = data ? data[`${side}_team_id`] : null;
      const name = data ? data[`${side}_name`] : '';
      const logo = data ? data[`${side}_logo`] : '';
      const score = isComp ? data[`${side}_score`] : null;
      const pen = hasPen ? data[`${side}_penalty_score`] : null;
      const isWin = isComp && data.winner === side;
      const isLose = isComp && data.winner && data.winner !== side;

      const nameInner = name
        ? !linkedMatchId && tid
          ? `<a href="#/teams/${tid}" class="ko-team-name team-name-text">${escapeHtml(name)}</a>`
          : `<span class="ko-team-name team-name-text">${escapeHtml(name)}</span>`
        : '<span class="ko-team-name is-tbd">待定</span>';

      return `
        <div class="ko-team-row ${isWin ? 'is-winner' : ''} ${isLose ? 'is-loser' : ''}">
          <div class="ko-team-left">
            ${logo ? `<img src="${escapeHtml(logo)}" alt="" class="ko-team-logo" loading="lazy">` : '<span class="ko-team-dot"></span>'}
            ${nameInner}
          </div>
          <div class="ko-team-score">
            ${score !== null && score !== undefined ? `<span>${score}</span>${pen !== null ? `<small>(${pen})</small>` : ''}` : '<span class="ko-score-dash">-</span>'}
          </div>
        </div>
      `;
    };

    const timeText = data && data.match_time ? formatKoShortTime(data.match_time) : '';
    const matchNoHtml = data && data.match_no ? `<span class="match-no-pill is-sm">${escapeHtml(data.match_no)}</span>` : '';
    const innerHtml = `
      <div class="ko-match-meta ko-match-meta-3col">
        <span class="ko-match-lbl">${escapeHtml(slotDef.label)}</span>
        <span class="ko-match-no-center">${matchNoHtml}</span>
        ${timeText ? `<span class="ko-match-time">${escapeHtml(timeText)}</span>` : '<span></span>'}
      </div>
      ${renderTeamLine('home')}
      ${renderTeamLine('away')}
    `;

    if (linkedMatchId) {
      return `<a href="#/matches/${linkedMatchId}" class="ko-match-box ko-match-link ${isComp ? 'is-completed' : ''} ${extraClass}">${innerHtml}</a>`;
    }
    return `<div class="ko-match-box ${isComp ? 'is-completed' : ''} ${extraClass}">${innerHtml}</div>`;
  }

  function renderKnockoutBracketHtml(knockout) {
    if (!knockout || !knockout.enabled) return '';
    const schema = buildKnockoutBracketSchema(knockout.format, knockout.team_count, knockout.has_third_place);
    const slotsMap = knockout.slots || {};
    const fmtLabel = schema.format === 'double' ? '双败淘汰' : '单败淘汰';

    const sectionsHtml = schema.sections
      .map((sec) => {
        const isFinalSection = sec.key === 'final';
        const roundsHtml = sec.rounds
          .map((rd, rIdx) => {
            const nextRd = sec.rounds[rIdx + 1] || null;
            const visibleSlots = isFinalSection
              ? rd.slots.filter((sl) => sl.id === 'GF-1' || (slotsMap[sl.id] && (slotsMap[sl.id].match_id || slotsMap[sl.id].home_name || slotsMap[sl.id].away_name)))
              : rd.slots;

            let bodyHtml = '';
            if (nextRd && nextRd.slots.length === Math.floor(visibleSlots.length / 2) && visibleSlots.length >= 2) {
              // 成对汇聚到下一轮（标准树状连线）
              const pairs = [];
              for (let i = 0; i < visibleSlots.length; i += 2) {
                pairs.push(`
                  <div class="ko-pair-group">
                    <div class="ko-slot-wrap">${renderKoSlotCard(visibleSlots[i], slotsMap)}</div>
                    <div class="ko-slot-wrap">${renderKoSlotCard(visibleSlots[i + 1], slotsMap)}</div>
                  </div>
                `);
              }
              bodyHtml = pairs.join('');
            } else if (nextRd && nextRd.slots.length === visibleSlots.length) {
              // 败者组同场数轮次直连
              bodyHtml = visibleSlots
                .map((sl) => `<div class="ko-slot-wrap ko-straight-link">${renderKoSlotCard(sl, slotsMap)}</div>`)
                .join('');
            } else {
              // 末轮（总决赛 / 胜者组决赛 / 败者组决赛）仅保留主树卡片，使半决赛汇聚连线精准指向总决赛中轴
              bodyHtml = visibleSlots
                .map((sl) => `<div class="ko-slot-wrap">${renderKoSlotCard(sl, slotsMap)}</div>`)
                .join('');
            }

            return `
              <div class="ko-round-col ${rIdx > 0 ? 'has-prev' : ''} ${nextRd ? 'has-next' : ''}">
                <div class="ko-round-title${getRoundPillClass(rd.title)}">${escapeHtml(rd.title)}</div>
                <div class="ko-round-matches">${bodyHtml}</div>
              </div>
            `;
          })
          .join('');

        const thirdPlaceRowHtml =
          schema.format === 'single' && sec.key === 'main' && schema.thirdPlace
            ? `
              <div class="ko-third-place-row">
                <div class="ko-third-place-wrap">
                  <div class="ko-round-title is-bronze-round">三四名决赛</div>
                  ${renderKoSlotCard(schema.thirdPlace, slotsMap)}
                </div>
              </div>
            `
            : '';

        return `
          <div class="ko-zone ko-zone-${sec.tone}">
            ${sec.title ? `<div class="ko-zone-title">${sec.title}</div>` : ''}
            <div class="ko-bracket-scroll">
              <div class="ko-bracket-canvas">
                <div class="ko-bracket-tree">${roundsHtml}</div>
                ${thirdPlaceRowHtml}
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    return `
      <section class="comp-section">
        <div class="ko-section-head">
          <h3 class="comp-section-title" style="margin:0;">淘汰赛赛程图</h3>
        </div>
        ${sectionsHtml}
      </section>
    `;
  }

  /* ---------- 2.8 左侧赛事详情下方的精简「球队名次」卡片（仅显示名次和球队） ---------- */
  function renderArchiveTeamRankingsCard(comp) {
    const teamRankings = comp && Array.isArray(comp.team_rankings) ? comp.team_rankings : [];
    if (!teamRankings.length) return '';
    return `
      <article class="detail-card archive-left-rankings-card">
        <h2 style="margin:0 0 14px;font-size:18px;font-weight:800;color:var(--xjtu-blue-dark);">球队名次</h2>
        <div class="archive-simple-rank-list">
          ${teamRankings
            .map((r) => {
              let rankCell = `<span class="badge badge-gray" style="font-weight:800;min-width:60px;justify-content:center;">${escapeHtml(r.rank_label)}</span>`;
              if (r.rank === 1) {
                rankCell = `<span class="rank-medal-pill is-gold"><span>${escapeHtml(r.rank_label)}</span></span>`;
              } else if (r.rank === 2) {
                rankCell = `<span class="rank-medal-pill is-silver"><span>${escapeHtml(r.rank_label)}</span></span>`;
              } else if (r.rank === 3) {
                rankCell = `<span class="rank-medal-pill is-bronze"><span>${escapeHtml(r.rank_label)}</span></span>`;
              }
              return `
                <a href="#/teams/${r.team_id}" class="archive-simple-rank-row">
                  <span class="archive-simple-rank-pos">${rankCell}</span>
                  <img src="${escapeHtml(r.team_logo || '/assets/logo-default.svg')}" alt="" class="archive-simple-rank-logo" loading="lazy">
                  <span class="archive-simple-rank-name team-name-text">${escapeHtml(r.team_name)}</span>
                </a>
              `;
            })
            .join('')}
        </div>
      </article>
    `;
  }

  /* ---------- 2.9 榜单单行可展开场次明细（射手榜 / 球员红黄牌榜 / 球队红黄牌榜） ---------- */
  function renderLeaderboardMatchRowsHtml(kind, matches) {
    const list = Array.isArray(matches) ? matches : [];
    if (!list.length) {
      return '<div class="lb-rank-match-empty">暂无场次明细</div>';
    }
    if (kind === 'scorers') {
      return list
        .map((m) => {
          const penCnt = (m.details || []).filter((d) => d.is_penalty).length;
          const mins = (m.details || [])
            .map((d) => `${escapeHtml(d.minute_label)}${d.is_penalty ? '(点)' : ''}`)
            .filter(Boolean)
            .join('、');
          return `
            <a href="#/matches/${m.match_id}" class="lb-rank-match-row">
              <div class="lb-rank-match-left">
                ${m.round_name ? `<span class="badge ${getRoundBadgeClass(m.round_name)} lb-match-round">${escapeHtml(m.round_name)}</span>` : ''}
                <span class="lb-rank-match-score"><span class="team-name-text">${escapeHtml(m.home_team_name)}</span> <strong>${m.home_score}:${m.away_score}</strong> <span class="team-name-text">${escapeHtml(m.away_team_name)}</span></span>
              </div>
              <div class="lb-rank-match-right">
                ${mins ? `<span class="lb-rank-match-mins">${mins}</span>` : ''}
                <span class="lb-rank-match-val is-goal">${m.goals_count || 0}/${penCnt}</span>
              </div>
            </a>
          `;
        })
        .join('');
    }
    if (kind === 'player_cards') {
      return list
        .map((m) => {
          const chips = (m.details || [])
            .map(
              (d) =>
                `<span class="lb-card-ev-chip">${renderEventSvgIcon(d.event_type, 13)}${d.minute_label ? `<span>${escapeHtml(d.minute_label)}</span>` : ''}</span>`
            )
            .join('');
          const fallback = `${m.yellow_cards > 0 ? `<span class="lb-card-count is-yellow">黄牌 ${m.yellow_cards}</span>` : ''}${m.red_cards > 0 ? `<span class="lb-card-count is-red">红牌 ${m.red_cards}</span>` : ''}`;
          return `
            <a href="#/matches/${m.match_id}" class="lb-rank-match-row">
              <div class="lb-rank-match-left">
                ${m.round_name ? `<span class="badge ${getRoundBadgeClass(m.round_name)} lb-match-round">${escapeHtml(m.round_name)}</span>` : ''}
                <span class="lb-rank-match-score"><span class="team-name-text">${escapeHtml(m.home_team_name)}</span> <strong>${m.home_score}:${m.away_score}</strong> <span class="team-name-text">${escapeHtml(m.away_team_name)}</span></span>
              </div>
              <div class="lb-rank-match-right">
                ${chips || fallback}
              </div>
            </a>
          `;
        })
        .join('');
    }
    if (kind === 'team_cards') {
      return list
        .map((m) => {
          const playersHtml = (m.players || [])
            .map((p) => {
              const pChips = (p.details || [])
                .map(
                  (d) =>
                    `<span class="lb-card-ev-chip">${renderEventSvgIcon(d.event_type, 12)}${d.minute_label ? `<span>${escapeHtml(d.minute_label)}</span>` : ''}</span>`
                )
                .join('');
              return `<span class="lb-team-card-player">${renderJerseyBadge(p.jersey_number, true)}<span class="player-name-text">${escapeHtml(p.player_name || '球员')}</span>${renderPlayerRoleBadges({ isSpecial: p.is_special_athlete })}${pChips}</span>`;
            })
            .join('');
          return `
            <a href="#/matches/${m.match_id}" class="lb-rank-match-row is-team-card">
              <div class="lb-rank-match-top">
                <div class="lb-rank-match-left">
                  ${m.round_name ? `<span class="badge ${getRoundBadgeClass(m.round_name)} lb-match-round">${escapeHtml(m.round_name)}</span>` : ''}
                  <span class="lb-rank-match-score"><span class="team-name-text">${escapeHtml(m.home_team_name)}</span> <strong>${m.home_score}:${m.away_score}</strong> <span class="team-name-text">${escapeHtml(m.away_team_name)}</span></span>
                </div>
                <div class="lb-rank-match-right">
                  ${m.yellow_cards > 0 ? `<span class="lb-card-count is-yellow">黄牌 ${m.yellow_cards}</span>` : ''}
                  ${m.red_cards > 0 ? `<span class="lb-card-count is-red">红牌 ${m.red_cards}</span>` : ''}
                </div>
              </div>
              ${playersHtml ? `<div class="lb-rank-match-players">${playersHtml}</div>` : ''}
            </a>
          `;
        })
        .join('');
    }
    return '';
  }

  /* ---------- 3. 赛事详情页竞赛中心（小组赛积分榜、淘汰赛赛程图、赛程赛果、数据榜、参赛球队） ---------- */
  function renderArchiveCompetitionSection(comp, archiveId) {
    if (!comp) return '';
    const teams = Array.isArray(comp.teams) ? comp.teams : [];
    const matches = Array.isArray(comp.matches) ? comp.matches : [];
    const topScorers = Array.isArray(comp.top_scorers) ? comp.top_scorers : [];
    const topAssisters = Array.isArray(comp.top_assisters) ? comp.top_assisters : [];
    const playerCards = Array.isArray(comp.player_cards) ? comp.player_cards : [];
    const teamCards = Array.isArray(comp.team_cards) ? comp.team_cards : [];
    const groupStandings = Array.isArray(comp.group_standings) ? comp.group_standings : [];
    const knockout = comp.knockout && comp.knockout.enabled ? comp.knockout : null;
    const discipline = comp.discipline && typeof comp.discipline === 'object' ? comp.discipline : null;
    const isArchiveOngoing = String(comp.event_status || '') === '进行中';
    const redSuspended =
      isArchiveOngoing && discipline && Array.isArray(discipline.suspended)
        ? discipline.suspended.filter((it) => it.trigger_type === 'red' || /红牌|双黄/.test(it.reason || ''))
        : [];
    const hasDiscipline = redSuspended.length > 0;

    if (
      !teams.length &&
      !matches.length &&
      !topScorers.length &&
      !topAssisters.length &&
      !playerCards.length &&
      !teamCards.length &&
      !groupStandings.length &&
      !knockout &&
      !hasDiscipline
    ) {
      return '';
    }

    let html = '';

    // 0. 红牌停赛榜单（仅进行中赛事展示红牌停赛，不显示黄牌警告与右上角规则）
    if (hasDiscipline) {
      html += `
        <section class="comp-section discipline-section">
          <div class="comp-section-head" style="margin-bottom:12px;">
            <h3 class="comp-section-title" style="margin:0;">红牌停赛</h3>
          </div>
          <div class="discipline-grid">
            <div class="discipline-box is-suspended">
              <div class="discipline-box-title">下轮停赛（${redSuspended.length} 人）</div>
              <div class="discipline-list">
                ${redSuspended
                  .map(
                    (item) => `
                  <a href="#/players/${item.player_id}" class="discipline-row">
                    <div class="discipline-player">
                      <img src="${escapeHtml(item.photo_url || '/assets/player-default.svg')}" alt="" class="discipline-avatar" loading="lazy">
                      ${renderJerseyBadge(item.jersey_number, true)}
                      <strong class="player-name-text">${escapeHtml(item.player_name)}</strong>
                      ${renderPlayerRoleBadges({ isSpecial: item.is_special_athlete })}
                      <span class="badge badge-gray">${escapeHtml(item.team_name)}</span>
                    </div>
                    <span class="badge badge-red">${escapeHtml(item.reason)}${item.matches_remaining > 1 ? ` · 剩 ${item.matches_remaining} 场` : ''}</span>
                  </a>
                `
                  )
                  .join('')}
              </div>
            </div>
          </div>
        </section>
      `;
    }

    // 1. 小组赛积分榜（确认晋级绿底 / 确认淘汰红底，尚未确认保持普通底色）
    if (groupStandings.length) {
      const advCount = Number(
        (groupStandings[0] && groupStandings[0].advance_count !== undefined
          ? groupStandings[0].advance_count
          : comp.group_advance_count) || 0
      );
      html += `
        <section class="comp-section">
          <div class="standings-section-head">
            <h3 class="comp-section-title" style="margin:0;">小组赛积分榜</h3>
            ${
              advCount > 0
                ? `<div class="standings-qual-legend">
                    <span class="st-legend-item is-qualified"><i class="st-legend-dot"></i>确认晋级</span>
                    <span class="st-legend-item is-eliminated"><i class="st-legend-dot"></i>确认淘汰</span>
                  </div>`
                : ''
            }
          </div>
          <div class="standings-grid">
            ${groupStandings
              .map(
                (grp) => `
              <div class="standings-card">
                <div class="standings-card-title">${escapeHtml(grp.group_name)}</div>
                <div class="standings-table-scroll">
                  <table class="standings-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th class="st-team-col">球队</th>
                        <th>轮次</th>
                        <th>胜</th>
                        <th>平</th>
                        <th>负</th>
                        <th>进/失</th>
                        <th>净胜球</th>
                        <th>积分</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${grp.rows
                        .map((r, idx) => {
                          const qst = r.qual_status || 'none';
                          const rowCls =
                            qst === 'qualified'
                              ? 'st-row-qualified'
                              : qst === 'eliminated'
                              ? 'st-row-eliminated'
                              : '';
                          const rankCls =
                            qst === 'qualified'
                              ? 'st-rank-qualified'
                              : qst === 'eliminated'
                              ? 'st-rank-eliminated'
                              : 'st-rank-default';
                          return `
                        <tr class="${rowCls}">
                          <td><span class="st-rank-pill ${rankCls}">${idx + 1}</span></td>
                          <td class="st-team-col">
                            <a href="#/teams/${r.team_id}" class="st-team-link team-name-text" title="${escapeHtml(r.team_name)}">
                              <img src="${escapeHtml(r.team_logo || '/assets/logo-default.svg')}" alt="" class="st-team-logo">
                              <span class="st-team-name">${escapeHtml(r.team_name)}</span>
                            </a>
                          </td>
                          <td>${r.played}</td>
                          <td>${r.wins}</td>
                          <td>${r.draws}</td>
                          <td>${r.losses}</td>
                          <td>${r.goals_for}/${r.goals_against}</td>
                          <td>${r.goal_diff > 0 ? `+${r.goal_diff}` : r.goal_diff}</td>
                          <td class="standings-pts">${r.points}</td>
                        </tr>
                      `;
                        })
                        .join('')}
                    </tbody>
                  </table>
                </div>
              </div>
            `
              )
              .join('')}
          </div>
        </section>
      `;
    }

    // 1.5 淘汰赛赛程图
    if (knockout) {
      html += renderKnockoutBracketHtml(knockout);
    }

    // 2. 赛程（按场序号倒序排列，场序号大的排在上方 + 「查看全部赛程」入口）
    if (matches.length) {
      const sortedMatches = sortMatchesByNoDesc(matches);
      const initialMatches = sortedMatches.slice(0, INITIAL_MATCHES_VISIBLE);
      const remain = sortedMatches.length - initialMatches.length;
      html += `
        <section class="comp-section">
          <div class="comp-section-head">
            <h3 class="comp-section-title" style="margin:0;">赛程</h3>
            <a href="#/archives/${archiveId}/matches" class="btn btn-outline btn-sm">查看全部赛程 →</a>
          </div>
          <div class="match-card-list" id="archiveMatchListMount">
            ${initialMatches.map((m) => renderMatchCard(m, false, false)).join('')}
          </div>
          ${
            remain > 0
              ? `<div style="text-align:center;margin-top:14px;" id="archiveMatchesMoreWrap">
                  <button type="button" class="btn btn-outline" id="loadMoreArchiveMatchesBtn">查看更多（还有 ${remain} 场）</button>
                </div>`
              : ''
          }
        </section>
      `;
    }

    // 3. 本届赛事数据榜（点击榜单任意位置直接跳转至完整二级榜单页，二级榜单页内可逐项展开场次明细）
    const boardCards = [];

    if (topScorers.length) {
      const preview = topScorers.slice(0, LEADERBOARD_PREVIEW_LIMIT);
      const href = `#/archives/${archiveId}/leaderboards/scorers`;
      boardCards.push(`
        <a href="${href}" class="lb-card lb-card-link">
          <div class="lb-card-head">
            <span class="lb-card-title">射手榜</span>
            <span class="lb-card-unit lb-stat-col-goal">进球/点球</span>
          </div>
          ${preview
            .map(
              (s, idx) => `
            <div class="lb-row">
              <div class="lb-row-left">
                <span class="badge ${idx === 0 ? 'badge-gold' : 'badge-gray'}">${idx + 1}</span>
                <img src="${escapeHtml(s.photo_url || '/assets/player-default.svg')}" alt="" class="lb-avatar" loading="lazy">
                ${renderJerseyBadge(s.jersey_number, true)}
                <span class="player-name-text lb-row-player-name">${escapeHtml(s.player_name)}</span>${renderPlayerRoleBadges({ isSpecial: s.is_special_athlete })}
                <span class="team-name-text lb-row-team-name">${escapeHtml(s.team_name || '')}</span>
              </div>
              <strong class="lb-row-stat lb-stat-col-goal" style="color:var(--xjtu-blue);">${s.goals || 0}/${s.penalties || 0}</strong>
            </div>
          `
            )
            .join('')}
          ${topScorers.length > LEADERBOARD_PREVIEW_LIMIT ? `<div class="lb-footer-link">查看全部 ${topScorers.length} 人射手榜 →</div>` : ''}
        </a>
      `);
    }

    // 没有助攻记录时直接不显示助攻榜
    if (topAssisters.length) {
      const preview = topAssisters.slice(0, LEADERBOARD_PREVIEW_LIMIT);
      const href = `#/archives/${archiveId}/leaderboards/assists`;
      boardCards.push(`
        <a href="${href}" class="lb-card lb-card-link">
          <div class="lb-card-head">
            <span class="lb-card-title">助攻榜</span>
          </div>
          ${preview
            .map(
              (a, idx) => `
            <div class="lb-row">
              <div class="lb-row-left">
                <span class="badge ${idx < 3 ? 'badge-blue' : 'badge-gray'}">${idx + 1}</span>
                <img src="${escapeHtml(a.photo_url || '/assets/player-default.svg')}" alt="" class="lb-avatar" loading="lazy">
                ${renderJerseyBadge(a.jersey_number, true)}
                <span class="player-name-text lb-row-player-name">${escapeHtml(a.player_name)}</span>${renderPlayerRoleBadges({ isSpecial: a.is_special_athlete })}
                <span class="team-name-text lb-row-team-name">${escapeHtml(a.team_name || '')}</span>
              </div>
              <strong class="lb-row-stat" style="color:var(--pitch-green);">${a.assists} 次</strong>
            </div>
          `
            )
            .join('')}
          ${topAssisters.length > LEADERBOARD_PREVIEW_LIMIT ? `<div class="lb-footer-link">查看全部 ${topAssisters.length} 人助攻榜 →</div>` : ''}
        </a>
      `);
    }

    if (playerCards.length) {
      const preview = playerCards.slice(0, LEADERBOARD_PREVIEW_LIMIT);
      const href = `#/archives/${archiveId}/leaderboards/player_cards`;
      boardCards.push(`
        <a href="${href}" class="lb-card lb-card-link">
          <div class="lb-card-head">
            <span class="lb-card-title">球员红黄牌榜</span>
            <div class="lb-card-cols">
              <span class="lb-card-col-lbl">黄牌</span>
              <span class="lb-card-col-lbl">红牌</span>
            </div>
          </div>
          ${preview
            .map(
              (c, idx) => `
            <div class="lb-row">
              <div class="lb-row-left">
                <span class="badge badge-gray">${idx + 1}</span>
                <img src="${escapeHtml(c.photo_url || '/assets/player-default.svg')}" alt="" class="lb-avatar" loading="lazy">
                ${renderJerseyBadge(c.jersey_number, true)}
                <span class="player-name-text lb-row-player-name">${escapeHtml(c.player_name)}</span>${renderPlayerRoleBadges({ isSpecial: c.is_special_athlete })}
                <span class="team-name-text lb-row-team-name">${escapeHtml(c.team_name || '')}</span>
              </div>
              <div class="lb-card-cols">
                <span class="lb-card-col-val is-yellow">${c.yellow_cards || 0}</span>
                <span class="lb-card-col-val is-red">${c.red_cards || 0}</span>
              </div>
            </div>
          `
            )
            .join('')}
          ${playerCards.length > LEADERBOARD_PREVIEW_LIMIT ? `<div class="lb-footer-link">查看全部 ${playerCards.length} 人红黄牌榜 →</div>` : ''}
        </a>
      `);
    }

    if (teamCards.length) {
      const preview = teamCards.slice(0, LEADERBOARD_PREVIEW_LIMIT);
      const href = `#/archives/${archiveId}/leaderboards/team_cards`;
      boardCards.push(`
        <a href="${href}" class="lb-card lb-card-link">
          <div class="lb-card-head">
            <span class="lb-card-title">球队红黄牌榜</span>
            <div class="lb-card-cols">
              <span class="lb-card-col-lbl">黄牌</span>
              <span class="lb-card-col-lbl">红牌</span>
            </div>
          </div>
          ${preview
            .map(
              (c, idx) => `
            <div class="lb-row">
              <div class="lb-row-left">
                <span class="badge badge-gray">${idx + 1}</span>
                <img src="${escapeHtml(c.team_logo || '/assets/logo-default.svg')}" alt="" style="width:24px;height:24px;object-fit:contain;border-radius:4px;flex-shrink:0;">
                <span class="team-name-text lb-row-player-name">${escapeHtml(c.team_name)}</span>
              </div>
              <div class="lb-card-cols">
                <span class="lb-card-col-val is-yellow">${c.yellow_cards || 0}</span>
                <span class="lb-card-col-val is-red">${c.red_cards || 0}</span>
              </div>
            </div>
          `
            )
            .join('')}
          ${teamCards.length > LEADERBOARD_PREVIEW_LIMIT ? `<div class="lb-footer-link">查看全部 ${teamCards.length} 支球队红黄牌榜 →</div>` : ''}
        </a>
      `);
    }

    if (boardCards.length) {
      html += `
        <section class="comp-section">
          <h3 class="comp-section-title">本届赛事数据榜</h3>
          <div class="leaderboard-grid">${boardCards.join('')}</div>
        </section>
      `;
    }

    // 4. 参赛球队（仅展示队徽与队名，点击进入二级界面查看球队官员与球员）
    if (teams.length) {
      html += `
        <section class="comp-section">
          <h3 class="comp-section-title">参赛球队（共 ${teams.length} 支）</h3>
          <div class="archive-team-crest-grid">
            ${teams
              .map(
                (t) => `
              <a href="#/archives/${archiveId}/teams/${t.team_id}" class="archive-team-crest-card">
                <img src="${escapeHtml(t.logo_url || '/assets/logo-default.svg')}" alt="${escapeHtml(t.name)}" class="archive-team-crest-logo" loading="lazy">
                <div class="archive-team-crest-name team-name-text">${escapeHtml(t.name)}</div>
              </a>
            `
              )
              .join('')}
          </div>
        </section>
      `;
    }

    return html;
  }

  function bindArchiveCompetitionEvents(comp) {
    if (!comp || !Array.isArray(comp.matches) || comp.matches.length <= INITIAL_MATCHES_VISIBLE) return;
    const btn = document.getElementById('loadMoreArchiveMatchesBtn');
    const mount = document.getElementById('archiveMatchListMount');
    const wrap = document.getElementById('archiveMatchesMoreWrap');
    if (!btn || !mount) return;

    const sortedMatches = sortMatchesByNoDesc(comp.matches);
    let shown = INITIAL_MATCHES_VISIBLE;

    btn.addEventListener('click', () => {
      const nextSlice = sortedMatches.slice(shown, shown + LOAD_MORE_MATCHES_STEP);
      if (nextSlice.length) {
        mount.insertAdjacentHTML('beforeend', nextSlice.map((m) => renderMatchCard(m, false, false)).join(''));
        shown += nextSlice.length;
      }
      const remain = sortedMatches.length - shown;
      if (remain > 0) {
        btn.textContent = `查看更多（还有 ${remain} 场）`;
      } else if (wrap) {
        wrap.innerHTML = `<span style="font-size:12.5px;color:var(--text-muted);">已展示全部 ${sortedMatches.length} 场赛程</span>`;
      }
    });
  }

  /* ---------- 3.4 赛事全部赛程二级页面（与后台同步：按时间顺序，按淘汰赛/小组赛分阶段，小组赛内按组别分组） ---------- */
  async function renderArchiveMatchesPage(mainEl, archiveId, returnInfo = null) {
    mainEl.innerHTML = '<div class="loading-box">正在加载全部赛程...</div>';
    const data = await apiFetch(`/api/public/archives/${archiveId}`);
    const a = data.item;
    const comp = (a && a.competition) || {};
    const matches = Array.isArray(comp.matches) ? comp.matches : [];
    const enrolledTeams = Array.isArray(comp.teams) ? comp.teams : [];
    const grouped = groupArchiveMatchesStructured(matches, enrolledTeams);
    const backHref = (returnInfo && returnInfo.href) || `#/archives/${archiveId}`;
    const backLabel = (returnInfo && returnInfo.label) || `← 返回《${a.title}》`;

    const hasKo = grouped.knockout.length > 0;
    const hasGrp = grouped.groupSections.length > 0;
    const hasOther = grouped.other.length > 0;

    let bodyHtml = '';
    if (!matches.length) {
      bodyHtml = '<div class="card empty-state"><div class="empty-state-title">本届赛事暂未编排赛程</div></div>';
    } else {
      if (hasKo) {
        bodyHtml += `
          <article class="detail-card schedule-stage-card" data-stage-section="knockout" style="margin-bottom:20px;">
            <h2 style="margin:0 0 14px;font-size:19px;color:var(--xjtu-blue-dark);">淘汰赛（${grouped.knockout.length} 场）</h2>
            <div class="match-card-list">
              ${grouped.knockout.map((m) => renderMatchCard(m, false, false)).join('')}
            </div>
          </article>
        `;
      }
      if (hasGrp) {
        const totalGrpCount = grouped.groupSections.reduce((s, g) => s + g.matches.length, 0);
        bodyHtml += `
          <article class="detail-card schedule-stage-card" data-stage-section="group" style="margin-bottom:20px;">
            <h2 style="margin:0 0 16px;font-size:19px;color:var(--xjtu-blue-dark);">小组赛（共 ${totalGrpCount} 场）</h2>
            ${grouped.groupSections
              .map(
                (gs) => `
              <div class="schedule-subgroup-block">
                <div class="schedule-subgroup-title">${escapeHtml(gs.groupName)}（${gs.matches.length} 场）</div>
                <div class="match-card-list">
                  ${gs.matches.map((m) => renderMatchCard(m, false, false)).join('')}
                </div>
              </div>
            `
              )
              .join('')}
          </article>
        `;
      }
      if (hasOther) {
        bodyHtml += `
          <article class="detail-card schedule-stage-card" data-stage-section="other">
            <h2 style="margin:0 0 14px;font-size:19px;color:var(--xjtu-blue-dark);">联赛 / 其他比赛（${grouped.other.length} 场）</h2>
            <div class="match-card-list">
              ${grouped.other.map((m) => renderMatchCard(m, false, false)).join('')}
            </div>
          </article>
        `;
      }
    }

    mainEl.innerHTML = `
      <div class="container detail-container">
        <div class="detail-breadcrumb">
          <a href="${escapeHtml(backHref)}" class="btn btn-outline btn-sm">${escapeHtml(backLabel)}</a>
        </div>

        <article class="detail-card" style="margin-bottom:20px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            ${renderArchiveStatusBadge(a.event_status || '已结束')}
            <span class="badge badge-blue">${escapeHtml(a.academic_year)}</span>
            <span class="badge badge-gray">${escapeHtml(a.title)}</span>
          </div>
          <h1 class="detail-title" style="margin-bottom:${hasKo && hasGrp ? '14px' : '4px'};">全部赛程（共 ${matches.length} 场）</h1>
          ${
            hasKo && hasGrp
              ? `<div class="filter-pills" id="scheduleStageFilterPills">
                  <button type="button" class="filter-pill active" data-sched-filter="all">全部赛程（${matches.length}）</button>
                  <button type="button" class="filter-pill" data-sched-filter="knockout">淘汰赛（${grouped.knockout.length}）</button>
                  <button type="button" class="filter-pill" data-sched-filter="group">小组赛（${grouped.groupSections.reduce((s, g) => s + g.matches.length, 0)}）</button>
                </div>`
              : ''
          }
        </article>

        ${bodyHtml}
      </div>
    `;

    const pills = document.getElementById('scheduleStageFilterPills');
    if (pills) {
      pills.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-sched-filter]');
        if (!btn) return;
        const val = btn.getAttribute('data-sched-filter');
        pills.querySelectorAll('[data-sched-filter]').forEach((b) => b.classList.toggle('active', b === btn));
        mainEl.querySelectorAll('[data-stage-section]').forEach((sec) => {
          const secKey = sec.getAttribute('data-stage-section');
          sec.classList.toggle('hidden', val !== 'all' && secKey !== val);
        });
      });
    }
  }

  /* ---------- 3.6 赛事全部榜单二级页面（射手榜 / 助攻榜 / 球员红黄牌榜 / 球队红黄牌榜） ---------- */
  async function renderArchiveLeaderboardPage(mainEl, archiveId, boardKey = 'scorers', returnInfo = null) {
    mainEl.innerHTML = '<div class="loading-box">正在加载完整榜单...</div>';
    const data = await apiFetch(`/api/public/archives/${archiveId}`);
    const a = data.item;
    const comp = (a && a.competition) || {};
    const backHref = (returnInfo && returnInfo.href) || `#/archives/${archiveId}`;
    const backLabel = (returnInfo && returnInfo.label) || `← 返回《${a.title}》`;

    const boards = [
      { key: 'scorers', label: '射手榜', items: Array.isArray(comp.top_scorers) ? comp.top_scorers : [] },
      { key: 'assists', label: '助攻榜', items: Array.isArray(comp.top_assisters) ? comp.top_assisters : [] },
      { key: 'player_cards', label: '球员红黄牌榜', items: Array.isArray(comp.player_cards) ? comp.player_cards : [] },
      { key: 'team_cards', label: '球队红黄牌榜', items: Array.isArray(comp.team_cards) ? comp.team_cards : [] },
    ].filter((b) => b.key !== 'assists' || b.items.length > 0);

    const activeBoard = boards.find((b) => b.key === boardKey) || boards[0];
    const items = activeBoard ? activeBoard.items : [];
    const isTeamBoard = activeBoard && activeBoard.key === 'team_cards';
    const isExpandableBoard =
      activeBoard && (activeBoard.key === 'scorers' || activeBoard.key === 'player_cards' || activeBoard.key === 'team_cards');

    let tableHtml = '';
    if (!items.length) {
      tableHtml = '<div class="empty-state"><div class="empty-state-title">暂无该榜单数据</div></div>';
    } else if (isTeamBoard) {
      tableHtml = `
        <div class="lb-table-scroll">
          <table class="lb-full-table" id="lbFullTable">
            <thead>
              <tr>
                <th style="width:50px;">排名</th>
                <th>球队</th>
                <th style="text-align:center;">黄牌</th>
                <th style="text-align:center;">红牌</th>
                <th style="width:40px;"></th>
              </tr>
            </thead>
            <tbody>
              ${items
                .map((c, idx) => {
                  const detailId = `lbDetail_team_${idx}`;
                  return `
                <tr class="lb-expandable-tr" data-lb-target="${detailId}">
                  <td><span class="badge ${idx < 3 ? 'badge-blue' : 'badge-gray'}">${idx + 1}</span></td>
                  <td>
                    <a href="#/teams/${c.team_id}" class="team-name-text" style="display:inline-flex;align-items:center;gap:10px;font-weight:700;">
                      <img src="${escapeHtml(c.team_logo || '/assets/logo-default.svg')}" alt="" style="width:32px;height:32px;object-fit:contain;border-radius:6px;border:1px solid var(--border-color);background:#fff;padding:2px;">
                      <span>${escapeHtml(c.team_name)}</span>
                    </a>
                  </td>
                  <td class="lb-card-num is-yellow" style="text-align:center;white-space:nowrap;">${c.yellow_cards || 0}</td>
                  <td class="lb-card-num is-red" style="text-align:center;white-space:nowrap;">${c.red_cards || 0}</td>
                  <td style="text-align:center;">
                    <button type="button" class="lb-tri-btn" data-lb-toggle="${detailId}" aria-expanded="false" aria-label="展开或收起"><span class="lb-tri" aria-hidden="true">▼</span></button>
                  </td>
                </tr>
                <tr class="lb-detail-tr hidden" id="${detailId}">
                  <td colspan="5">
                    <div class="lb-rank-matches is-full">${renderLeaderboardMatchRowsHtml('team_cards', c.matches)}</div>
                  </td>
                </tr>
              `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      `;
    } else {
      const isPlayerCardsBoard = activeBoard.key === 'player_cards';
      const detailColspan = isPlayerCardsBoard ? 6 : 5;
      const statColTitle = activeBoard.key === 'scorers' ? '进球/点球' : '助攻';

      tableHtml = `
        <div class="lb-table-scroll">
          <table class="lb-full-table" id="lbFullTable">
            <thead>
              <tr>
                <th style="width:50px;">排名</th>
                <th>球员</th>
                <th>所属球队</th>
                ${
                  isPlayerCardsBoard
                    ? '<th style="text-align:center;">黄牌</th><th style="text-align:center;">红牌</th>'
                    : `<th style="text-align:${activeBoard.key === 'scorers' ? 'center' : 'right'};">${statColTitle}</th>`
                }
                ${isExpandableBoard ? '<th style="width:40px;"></th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${items
                .map((row, idx) => {
                  let statCells = '';
                  if (isPlayerCardsBoard) {
                    statCells = `<td class="lb-card-num is-yellow" style="text-align:center;white-space:nowrap;">${row.yellow_cards || 0}</td><td class="lb-card-num is-red" style="text-align:center;white-space:nowrap;">${row.red_cards || 0}</td>`;
                  } else if (activeBoard.key === 'scorers') {
                    statCells = `<td style="text-align:center;white-space:nowrap;"><strong style="color:var(--xjtu-blue);font-size:15px;">${row.goals || 0}/${row.penalties || 0}</strong></td>`;
                  } else {
                    statCells = `<td style="text-align:right;white-space:nowrap;"><strong style="color:var(--pitch-green);font-size:15px;">${row.assists} 次</strong></td>`;
                  }
                  const rankCls =
                    activeBoard.key === 'scorers'
                      ? idx === 0
                        ? 'badge-gold'
                        : 'badge-gray'
                      : idx < 3 && activeBoard.key === 'assists'
                      ? 'badge-blue'
                      : 'badge-gray';
                  const detailId = `lbDetail_${activeBoard.key}_${idx}`;
                  return `
                    <tr${isExpandableBoard ? ` class="lb-expandable-tr" data-lb-target="${detailId}"` : ''}>
                      <td><span class="badge ${rankCls}">${idx + 1}</span></td>
                      <td>
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                          <img src="${escapeHtml(row.photo_url || '/assets/player-default.svg')}" alt="${escapeHtml(row.player_name)}" class="lb-avatar" style="width:36px;height:36px;" loading="lazy">
                          ${renderJerseyBadge(row.jersey_number)}
                          <a href="#/players/${row.player_id}" class="player-name-text" style="font-weight:700;">${escapeHtml(row.player_name)}</a>${renderPlayerRoleBadges({ isSpecial: row.is_special_athlete })}
                        </div>
                      </td>
                      <td>
                        ${row.team_id ? `<a href="#/teams/${row.team_id}" class="team-name-text" style="font-weight:600;">${escapeHtml(row.team_name || '')}</a>` : `<span class="team-name-text">${escapeHtml(row.team_name || '—')}</span>`}
                      </td>
                      ${statCells}
                      ${
                        isExpandableBoard
                          ? `<td style="text-align:center;">
                              <button type="button" class="lb-tri-btn" data-lb-toggle="${detailId}" aria-expanded="false" aria-label="展开或收起"><span class="lb-tri" aria-hidden="true">▼</span></button>
                            </td>`
                          : ''
                      }
                    </tr>
                    ${
                      isExpandableBoard
                        ? `<tr class="lb-detail-tr hidden" id="${detailId}">
                            <td colspan="${detailColspan}">
                              <div class="lb-rank-matches is-full">${renderLeaderboardMatchRowsHtml(activeBoard.key, row.matches)}</div>
                            </td>
                          </tr>`
                        : ''
                    }
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    mainEl.innerHTML = `
      <div class="container detail-container">
        <div class="detail-breadcrumb">
          <a href="${escapeHtml(backHref)}" class="btn btn-outline btn-sm">${escapeHtml(backLabel)}</a>
        </div>

        <article class="detail-card">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            ${renderArchiveStatusBadge(a.event_status || '已结束')}
            <span class="badge badge-blue">${escapeHtml(a.academic_year)}</span>
            <span class="badge badge-gray">${escapeHtml(a.title)}</span>
          </div>
          <h1 class="detail-title" style="margin-bottom:16px;">${activeBoard ? activeBoard.label : '赛事榜单'}（共 ${items.length} 项）</h1>

          <div class="filter-pills" style="margin-bottom:18px;">
            ${boards
              .map(
                (b) =>
                  `<a href="#/archives/${archiveId}/leaderboards/${b.key}" class="filter-pill ${activeBoard && b.key === activeBoard.key ? 'active' : ''}">${b.label}（${b.items.length}）</a>`
              )
              .join('')}
          </div>

          ${tableHtml}
        </article>
      </div>
    `;

    const fullTable = document.getElementById('lbFullTable');
    if (fullTable && isExpandableBoard) {
      fullTable.addEventListener('click', (e) => {
        if (e.target.closest('a')) return;
        const btn = e.target.closest('[data-lb-toggle]');
        const row = btn ? btn.closest('tr') : e.target.closest('tr.lb-expandable-tr');
        if (!row) return;
        const targetId = (btn && btn.getAttribute('data-lb-toggle')) || row.getAttribute('data-lb-target');
        if (!targetId) return;
        const detailTr = document.getElementById(targetId);
        if (!detailTr) return;
        const nextOpen = detailTr.classList.contains('hidden');
        detailTr.classList.toggle('hidden', !nextOpen);
        row.classList.toggle('is-open', nextOpen);
        const toggleBtn = row.querySelector('[data-lb-toggle]');
        if (toggleBtn) {
          toggleBtn.classList.toggle('is-open', nextOpen);
          toggleBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
        }
      });
    }
  }

  /* ---------- 3.5 赛事参赛球队二级页面（展示球队官员与本届参赛球员） ---------- */
  async function renderArchiveTeamRosterPage(mainEl, archiveId, teamId, returnInfo = null) {
    mainEl.innerHTML = '<div class="loading-box">正在加载参赛球队名单...</div>';
    const data = await apiFetch(`/api/public/archives/${archiveId}`);
    const a = data.item;
    const teams = (a && a.competition && Array.isArray(a.competition.teams)) ? a.competition.teams : [];
    const team = teams.find((t) => Number(t.team_id) === Number(teamId));
    const backHref = (returnInfo && returnInfo.href) || `#/archives/${archiveId}`;
    const backLabel = (returnInfo && returnInfo.label) || `← 返回《${a.title}》`;

    if (!team) {
      mainEl.innerHTML = `
        <div class="container detail-container">
          <div class="detail-breadcrumb">
            <a href="${escapeHtml(backHref)}" class="btn btn-outline btn-sm">${escapeHtml(backLabel)}</a>
          </div>
          <div class="card empty-state">
            <div class="empty-state-title">未找到该参赛球队信息</div>
            <p style="margin:0;font-size:13.5px;">该球队可能已移出本届赛事名单</p>
          </div>
        </div>
      `;
      return;
    }

    const officials = Array.isArray(team.officials) ? team.officials : [];
    const players = Array.isArray(team.players) ? team.players : [];

    mainEl.innerHTML = `
      <div class="container detail-container">
        <div class="detail-breadcrumb">
          <a href="${escapeHtml(backHref)}" class="btn btn-outline btn-sm">${escapeHtml(backLabel)}</a>
          <a href="#/teams/${team.team_id}" class="btn btn-primary btn-sm">查看球队主页 →</a>
        </div>

        <div class="team-hero-card">
          <img src="${escapeHtml(team.logo_url || '/assets/logo-default.svg')}" alt="${escapeHtml(team.name)}" class="team-hero-logo">
          <div style="flex:1;min-width:200px;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
              <span class="badge badge-blue">${escapeHtml(a.academic_year)}</span>
              <span class="badge badge-green">${escapeHtml(a.title)}</span>
              ${team.group_name ? `<span class="badge badge-gold">${escapeHtml(team.group_name)}</span>` : ''}
            </div>
            <h1 class="team-name-text" style="margin:0 0 6px;font-size:24px;font-weight:900;">${escapeHtml(team.name)}</h1>
            <div style="font-size:13.5px;color:var(--text-secondary);">球队官员 ${officials.length} 人 · 参赛球员 ${players.length} 人</div>
          </div>
        </div>

        <article class="detail-card" style="margin-bottom:20px;">
          <h2 style="margin:0 0 14px;font-size:18px;color:var(--xjtu-blue-dark);">球队官员（${officials.length} 人）</h2>
          ${
            officials.length
              ? `<div class="roster-team-grid" style="margin-top:0;">
                  ${officials
                    .map(
                      (o) => `
                    <div class="roster-player-chip official-chip">
                      <img src="${escapeHtml(o.photo_url || '/assets/player-default.svg')}" alt="${escapeHtml(o.name)}" class="roster-player-avatar" loading="lazy">
                      <div style="min-width:0;">
                        <div style="font-weight:700;font-size:14.5px;color:var(--xjtu-blue-dark);display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                          <span class="badge badge-blue" style="padding:1px 7px;font-size:11.5px;">${escapeHtml(o.role || '领队')}</span>
                          <span>${escapeHtml(o.name)}</span>
                        </div>
                      </div>
                    </div>
                  `
                    )
                    .join('')}
                </div>`
              : '<p style="margin:0;color:var(--text-muted);font-size:14px;">暂未登记本届赛事球队官员</p>'
          }
        </article>

        <article class="detail-card">
          <h2 style="margin:0 0 14px;font-size:18px;color:var(--xjtu-blue-dark);">参赛球员（${players.length} 人）</h2>
          ${
            players.length
              ? `<div class="roster-team-grid" style="margin-top:0;">
                  ${players
                    .map(
                      (p) => `
                    <a href="#/players/${p.player_id}" class="roster-player-chip">
                      <img src="${escapeHtml(p.photo_url || '/assets/player-default.svg')}" alt="${escapeHtml(p.player_name)}" class="roster-player-avatar" loading="lazy">
                      <div style="min-width:0;">
                        <div style="font-weight:700;font-size:14px;display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                          ${renderJerseyBadge(p.jersey_number, true)}<span class="player-name-text">${escapeHtml(p.player_name)}</span>${renderPlayerRoleBadges({ isSpecial: p.is_special_athlete, isCaptain: p.is_captain, isGoalkeeper: p.is_goalkeeper })}
                        </div>
                        <div style="font-size:12px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                          ${escapeHtml(p.career_status || '现役')}
                        </div>
                      </div>
                    </a>
                  `
                    )
                    .join('')}
                </div>`
              : '<p style="margin:0;color:var(--text-muted);font-size:14px;">暂未录入该队本届赛事球员</p>'
          }
        </article>
      </div>
    `;
  }

  /* ---------- 4. 球队一级页面（书院足球队时显示右侧精简放大版交大足协书院排名，点击任意处跳转二级榜单页） ---------- */

  global._SiteFootballArchives = {
    renderMatchDetailPage,
    renderArchiveTeamRankingsCard,
    renderArchiveCompetitionSection,
    bindArchiveCompetitionEvents,
    renderArchiveMatchesPage,
    renderArchiveLeaderboardPage,
    renderArchiveTeamRosterPage,
  };
})(window);
