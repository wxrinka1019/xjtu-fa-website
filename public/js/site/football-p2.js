/* =========================================================
   交大足协官网 - P2 互动文化模块：纪录中心/荣誉殿堂、书院/球员对比、XCR 积分试算器
   ========================================================= */
(function (global) {
  const { apiFetch, escapeHtml, showToast } = global.AppApi;

  function renderTeamBadge(team, fallback = '') {
    if (!team) return escapeHtml(fallback || '—');
    const logo = team.logo_url || team.team_logo || '/assets/logo-default.svg';
    const name = team.name || team.team_name || fallback || '球队';
    const id = team.id || team.team_id || 0;
    const inner = `<img src="${escapeHtml(logo)}" alt="" class="p2-inline-logo" loading="lazy"><span>${escapeHtml(name)}</span>`;
    return id ? `<a href="#/teams/${id}" class="p2-team-chip">${inner}</a>` : `<span class="p2-team-chip">${inner}</span>`;
  }

  function renderPlayerChip(p) {
    if (!p) return '—';
    const photo = p.photo_url || '/assets/player-default.svg';
    const tLogo = p.team_logo || '';
    return `
      <a href="#/players/${p.id}" class="p2-player-chip">
        <img src="${escapeHtml(photo)}" alt="" class="p2-player-avatar" loading="lazy">
        <span class="p2-player-meta">
          <strong>${escapeHtml(p.name || '球员')}</strong>
          ${
            p.team_name
              ? `<span class="p2-player-team">${tLogo ? `<img src="${escapeHtml(tLogo)}" alt="" class="p2-inline-logo-sm" loading="lazy">` : ''}${escapeHtml(p.team_name)}</span>`
              : ''
          }
        </span>
      </a>
    `;
  }

  /* ==================== 1. XCR 赛前积分试算器（支持内嵌于未开赛详情页与书院排名页弹窗） ==================== */
  function buildXcrSimulatorInnerHtml({ homeOptionsHtml, awayOptionsHtml, showSelectors = true, eventType = '秋季联赛', stage = '小组赛', roundName = '', homeName = '', awayName = '' }) {
    return `
      <div class="xcr-sim-card">
        <div class="xcr-sim-head">
          <div>
            <h3 class="xcr-sim-title">XCR 赛前积分试算器</h3>
            <div class="xcr-sim-sub">严格遵循 XJTUFA-SUM 实时积分算法（基准 1200、4 球封顶、淘汰赛保护）</div>
          </div>
          <span class="badge badge-blue">实时演算</span>
        </div>

        ${
          showSelectors
            ? `<div class="xcr-sim-grid-4">
                <label class="xcr-sim-field">
                  <span>主队</span>
                  <select class="form-select" data-sim-field="home">${homeOptionsHtml}</select>
                </label>
                <label class="xcr-sim-field">
                  <span>客队</span>
                  <select class="form-select" data-sim-field="away">${awayOptionsHtml}</select>
                </label>
                <label class="xcr-sim-field">
                  <span>赛事类型</span>
                  <select class="form-select" data-sim-field="event_type">
                    <option value="秋季联赛" ${eventType === '秋季联赛' ? 'selected' : ''}>秋季联赛</option>
                    <option value="春季联赛" ${eventType === '春季联赛' ? 'selected' : ''}>春季联赛</option>
                    <option value="新生杯" ${eventType === '新生杯' ? 'selected' : ''}>新生杯</option>
                    <option value="其他赛事" ${!['秋季联赛', '春季联赛', '新生杯'].includes(eventType) ? 'selected' : ''}>其他赛事</option>
                  </select>
                </label>
                <label class="xcr-sim-field">
                  <span>比赛阶段</span>
                  <select class="form-select" data-sim-field="stage">
                    <option value="小组赛" ${stage !== '淘汰赛' ? 'selected' : ''}>小组赛</option>
                    <option value="淘汰赛" ${stage === '淘汰赛' ? 'selected' : ''}>淘汰赛</option>
                  </select>
                </label>
              </div>`
            : `<div class="xcr-sim-preset-meta">
                <span>${escapeHtml(eventType)} · ${escapeHtml(roundName || stage)}</span>
              </div>`
        }

        <div class="xcr-sim-score-bar">
          <div class="xcr-sim-score-team" data-sim-home-label>${escapeHtml(homeName || '主队')}</div>
          <div class="xcr-sim-score-inputs">
            <input type="number" min="0" max="99" value="2" class="form-input xcr-sim-num" data-sim-field="home_score" aria-label="主队假设进球">
            <span class="xcr-sim-colon">:</span>
            <input type="number" min="0" max="99" value="1" class="form-input xcr-sim-num" data-sim-field="away_score" aria-label="客队假设进球">
          </div>
          <div class="xcr-sim-score-team is-right" data-sim-away-label>${escapeHtml(awayName || '客队')}</div>
        </div>

        <div class="xcr-sim-pso-row hidden" data-sim-pso-wrap>
          <span>平局点球胜方：</span>
          <label class="checkbox-inline"><input type="radio" name="simPsoWinner_${Math.random().toString(36).slice(2, 7)}" value="" checked data-sim-pso> 无点球（平局）</label>
          <label class="checkbox-inline"><input type="radio" name="simPsoWinner" value="home" data-sim-pso> 主队点球胜</label>
          <label class="checkbox-inline"><input type="radio" name="simPsoWinner" value="away" data-sim-pso> 客队点球胜</label>
        </div>

        <div class="xcr-sim-actions">
          <button type="button" class="btn btn-primary btn-sm" data-sim-submit>开始试算</button>
        </div>

        <div class="xcr-sim-result" data-sim-result></div>
      </div>
    `;
  }

  function renderSimulationResultHtml(sim) {
    if (!sim || !sim.home || !sim.away) return '';
    const fmtDelta = (d) => (d > 0 ? `+${Number(d).toFixed(2)}` : Number(d).toFixed(2));
    const fmtRankShift = (rd) => {
      if (rd > 0) return `<span class="xcr-sim-shift is-up">↑${rd}</span>`;
      if (rd < 0) return `<span class="xcr-sim-shift is-down">↓${Math.abs(rd)}</span>`;
      return '<span class="xcr-sim-shift">—</span>';
    };
    const renderSide = (s) => `
      <div class="xcr-sim-side">
        <div class="xcr-sim-side-head">
          ${s.logo_url ? `<img src="${escapeHtml(s.logo_url)}" alt="" class="p2-inline-logo">` : ''}
          <strong>${escapeHtml(s.name)}</strong>
        </div>
        <div class="xcr-sim-side-metrics">
          <div>
            <span class="xcr-sim-lbl">预计积分变动</span>
            <strong class="xcr-sim-delta ${s.delta > 0 ? 'is-pos' : s.delta < 0 ? 'is-neg' : ''}">${fmtDelta(s.delta)}</strong>
            ${s.knockout_protected ? '<span class="badge badge-gray" style="margin-left:4px;">淘汰赛保护</span>' : ''}
          </div>
          <div>
            <span class="xcr-sim-lbl">赛后积分</span>
            <strong>${Number(s.before_pts).toFixed(2)} → ${Number(s.after_pts).toFixed(2)}</strong>
          </div>
          <div>
            <span class="xcr-sim-lbl">预计排名</span>
            <strong>${s.after_rank ? `第 ${s.after_rank} 名` : '未上榜'} ${s.before_rank ? fmtRankShift(s.rank_delta) : ''}</strong>
          </div>
          <div>
            <span class="xcr-sim-lbl">模型胜率期望</span>
            <strong>${Number(s.expected_win).toFixed(1)}%</strong>
          </div>
        </div>
      </div>
    `;

    return `
      <div class="xcr-sim-res-meta">
        <span>赛果：<strong>${escapeHtml(sim.outcome_label)}</strong>（${sim.home_score}:${sim.away_score}）</span>
        <span>权重 I = <strong>${sim.weight}</strong>（${escapeHtml(sim.tier_label)}）</span>
        <span>分差系数 G = <strong>${sim.gd_multiplier}</strong></span>
      </div>
      <div class="xcr-sim-sides">
        ${renderSide(sim.home)}
        ${renderSide(sim.away)}
      </div>
    `;
  }

  function mountXcrSimulator(containerEl, opts = {}) {
    if (!containerEl) return;
    const teams = Array.isArray(opts.teams) ? opts.teams : [];
    const fixedHome = opts.fixedHome || null;
    const fixedAway = opts.fixedAway || null;
    const showSelectors = !fixedHome || !fixedAway;

    const radioGroupName = `simPso_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const defaultHomeId = fixedHome ? fixedHome.id : teams[0] ? teams[0].id : 0;
    const defaultAwayId = fixedAway ? fixedAway.id : teams[1] ? teams[1].id : 0;
    const buildOpts = (selId) =>
      teams
        .map((t) => `<option value="${t.id}" ${Number(t.id) === Number(selId) ? 'selected' : ''}>${escapeHtml(t.name)}</option>`)
        .join('');

    const html = buildXcrSimulatorInnerHtml({
      homeOptionsHtml: buildOpts(defaultHomeId),
      awayOptionsHtml: buildOpts(defaultAwayId),
      showSelectors,
      eventType: opts.eventType || '秋季联赛',
      stage: opts.stage || '小组赛',
      roundName: opts.roundName || '',
      homeName: fixedHome ? fixedHome.name : (teams[0] && teams[0].name) || '主队',
      awayName: fixedAway ? fixedAway.name : (teams[1] && teams[1].name) || '客队',
    }).replace(/name="simPsoWinner[^"]*"/g, `name="${radioGroupName}"`);
    containerEl.innerHTML = html;

    const homeScoreInp = containerEl.querySelector('[data-sim-field="home_score"]');
    const awayScoreInp = containerEl.querySelector('[data-sim-field="away_score"]');
    const homeSel = containerEl.querySelector('[data-sim-field="home"]');
    const awaySel = containerEl.querySelector('[data-sim-field="away"]');
    const typeSel = containerEl.querySelector('[data-sim-field="event_type"]');
    const stageSel = containerEl.querySelector('[data-sim-field="stage"]');
    const psoWrap = containerEl.querySelector('[data-sim-pso-wrap]');
    const homeLbl = containerEl.querySelector('[data-sim-home-label]');
    const awayLbl = containerEl.querySelector('[data-sim-away-label]');
    const submitBtn = containerEl.querySelector('[data-sim-submit]');
    const resultEl = containerEl.querySelector('[data-sim-result]');

    const syncPso = () => {
      const hs = parseInt(homeScoreInp.value, 10) || 0;
      const as = parseInt(awayScoreInp.value, 10) || 0;
      const st = stageSel ? stageSel.value : opts.stage || '小组赛';
      const isKoRound = /(淘汰|决赛|半决|1\/[248]|季军|三四名)/.test(String(opts.roundName || ''));
      const showPso = hs === as && (st === '淘汰赛' || isKoRound);
      if (psoWrap) psoWrap.classList.toggle('hidden', !showPso);
      if (homeSel && homeLbl) {
        const hit = teams.find((t) => Number(t.id) === Number(homeSel.value));
        if (hit) homeLbl.textContent = hit.name;
      }
      if (awaySel && awayLbl) {
        const hit = teams.find((t) => Number(t.id) === Number(awaySel.value));
        if (hit) awayLbl.textContent = hit.name;
      }
    };

    const runSim = async () => {
      const hid = fixedHome ? fixedHome.id : Number(homeSel && homeSel.value);
      const aid = fixedAway ? fixedAway.id : Number(awaySel && awaySel.value);
      if (!hid || !aid || hid === aid) {
        resultEl.innerHTML = '<div class="xcr-sim-err">请选择两支不同的书院足球队</div>';
        return;
      }
      const hs = Math.max(0, parseInt(homeScoreInp.value, 10) || 0);
      const as = Math.max(0, parseInt(awayScoreInp.value, 10) || 0);
      const checkedPso = containerEl.querySelector(`input[name="${radioGroupName}"]:checked`);
      const psoVal = hs === as && checkedPso ? checkedPso.value : '';
      const q = new URLSearchParams({
        home_id: String(hid),
        away_id: String(aid),
        home_score: String(hs),
        away_score: String(as),
        event_type: typeSel ? typeSel.value : opts.eventType || '秋季联赛',
        stage: stageSel ? stageSel.value : opts.stage || '小组赛',
        round_name: opts.roundName || '',
        penalty_winner: psoVal,
      });
      submitBtn.disabled = true;
      submitBtn.textContent = '演算中...';
      try {
        const res = await apiFetch(`/api/public/teams/rankings/simulate?${q.toString()}`);
        resultEl.innerHTML = renderSimulationResultHtml(res.simulation);
      } catch (err) {
        resultEl.innerHTML = `<div class="xcr-sim-err">${escapeHtml(err.message || '试算失败')}</div>`;
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = '开始试算';
      }
    };

    [homeScoreInp, awayScoreInp, homeSel, awaySel, typeSel, stageSel].forEach((el) => {
      if (!el) return;
      el.addEventListener('change', syncPso);
      el.addEventListener('input', syncPso);
    });
    submitBtn.addEventListener('click', runSim);
    syncPso();
    if (opts.autoRun) runSim();
  }

  /* ==================== 2. 交大足协纪录中心 / 荣誉殿堂（#/records） ==================== */
  async function renderRecordsPage(mainEl, eventType = '全部', activeTab = 'champions') {
    mainEl.innerHTML = '<div class="loading-box">正在汇总交大足协历史纪录...</div>';
    const data = await apiFetch(`/api/public/records?event_type=${encodeURIComponent(eventType || '全部')}`);
    const types = ['全部', ...(Array.isArray(data.event_types) ? data.event_types : [])];
    const tab = ['champions', 'players', 'teams'].includes(activeTab) ? activeTab : 'champions';
    const tr = data.team_records || {};

    const renderChampionsTab = () => {
      const wall = Array.isArray(data.champions_wall) ? data.champions_wall : [];
      const trophy = Array.isArray(data.trophy_leaderboard) ? data.trophy_leaderboard : [];
      return `
        <div class="p2-section-card">
          <h2 class="p2-card-title">奖杯榜（总冠军数）</h2>
          ${
            trophy.length
              ? `<div class="table-scroll-x">
                  <table class="p2-table">
                    <thead><tr><th style="width:54px;">排名</th><th>球队</th><th>冠军</th><th>亚军</th><th>季军</th><th>领奖台</th></tr></thead>
                    <tbody>
                      ${trophy
                        .map(
                          (t, i) => `<tr>
                            <td style="text-align:center;"><strong>${i + 1}</strong></td>
                            <td>${renderTeamBadge(t)}</td>
                            <td style="text-align:center;"><strong class="p2-gold-num">${t.gold}</strong></td>
                            <td style="text-align:center;">${t.silver}</td>
                            <td style="text-align:center;">${t.bronze}</td>
                            <td style="text-align:center;"><strong>${t.total_podiums}</strong></td>
                          </tr>`
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>`
              : '<div class="empty-state" style="padding:24px;">暂无已登记奖杯数据</div>'
          }
        </div>

        <div class="p2-section-card">
          <h2 class="p2-card-title">历届冠军墙</h2>
          ${
            wall.length
              ? `<div class="p2-champ-grid">
                  ${wall
                    .map(
                      (w) => `
                    <a href="#/archives/${w.archive_id}" class="p2-champ-card">
                      <div class="p2-champ-head">
                        <span class="badge badge-blue">${escapeHtml(w.academic_year || w.event_type)}</span>
                        <span class="badge badge-gray">${escapeHtml(w.event_type)}</span>
                      </div>
                      <h3 class="p2-champ-title">${escapeHtml(w.title)}</h3>
                      ${
                        w.champion
                          ? `<div class="p2-champ-winner">
                              <img src="${escapeHtml(w.champion.logo_url || '/assets/logo-default.svg')}" alt="" class="p2-champ-logo">
                              <div>
                                <div class="p2-champ-label">冠军</div>
                                <strong>${escapeHtml(w.champion.name)}</strong>
                              </div>
                            </div>`
                          : ''
                      }
                      <div class="p2-champ-sub">
                        ${w.runner_up ? `<span>亚军：${escapeHtml(w.runner_up.name)}</span>` : ''}
                        ${w.third_place ? `<span>季军：${escapeHtml(w.third_place.name)}</span>` : ''}
                        ${w.golden_boot ? `<span>金靴：${escapeHtml(w.golden_boot.name)}</span>` : ''}
                        ${w.fmvp ? `<span>MVP：${escapeHtml(w.fmvp.name)}</span>` : ''}
                      </div>
                    </a>
                  `
                    )
                    .join('')}
                </div>`
              : '<div class="empty-state" style="padding:24px;">暂无历届冠军档案</div>'
          }
        </div>
      `;
    };

    const renderPlayersTab = () => {
      const renderMiniBoard = (title, rows, colLabel, fmtVal) => `
        <div class="p2-section-card">
          <h2 class="p2-card-title">${escapeHtml(title)}</h2>
          ${
            rows.length
              ? `<div class="table-scroll-x">
                  <table class="p2-table">
                    <thead><tr><th style="width:48px;">#</th><th>球员</th><th style="text-align:center;">${escapeHtml(colLabel)}</th></tr></thead>
                    <tbody>
                      ${rows
                        .map(
                          (r, i) => `<tr>
                            <td style="text-align:center;"><strong>${i + 1}</strong></td>
                            <td>${renderPlayerChip(r.player || r)}</td>
                            <td style="text-align:center;"><strong>${fmtVal(r)}</strong></td>
                          </tr>`
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>`
              : '<div class="empty-state" style="padding:20px;">暂无数据</div>'
          }
        </div>
      `;

      return `
        <div class="p2-two-col">
          ${renderMiniBoard('历史总射手榜', data.all_time_scorers || [], '进球/点球', (r) => `${r.goals}/${r.penalty_goals || 0}`)}
          ${renderMiniBoard('历史总助攻榜', data.all_time_assisters || [], '助攻', (r) => `${r.assists}`)}
          ${renderMiniBoard('历史出场王', data.all_time_appearances || [], '出场 / 首发', (r) => `${r.appearances} / ${r.starts || 0}`)}
          ${renderMiniBoard('单届最高进球', data.single_tournament_goals || [], '赛事 · 进球/点球', (r) => `<a href="#/archives/${r.archive_id}">${escapeHtml(r.archive_title)}</a> · ${r.goals}/${r.penalty_goals || 0}`)}
        </div>
        <div class="p2-section-card">
          <h2 class="p2-card-title">单场最高进球</h2>
          ${
            (data.single_match_goals || []).length
              ? `<div class="table-scroll-x">
                  <table class="p2-table">
                    <thead><tr><th style="width:48px;">#</th><th>球员</th><th>场次</th><th style="text-align:center;">进球/点球</th></tr></thead>
                    <tbody>
                      ${data.single_match_goals
                        .map(
                          (r, i) => `<tr>
                            <td style="text-align:center;"><strong>${i + 1}</strong></td>
                            <td>${renderPlayerChip(r.player)}</td>
                            <td><a href="#/matches/${r.match_id}">${escapeHtml(r.matchup)}</a><div class="p2-muted-sm">${escapeHtml(r.archive_title)} ${escapeHtml(r.match_time || '')}</div></td>
                            <td style="text-align:center;"><strong>${r.goals}/${r.penalty_goals || 0}</strong></td>
                          </tr>`
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>`
              : '<div class="empty-state" style="padding:20px;">暂无单场梅开二度及以上记录</div>'
          }
        </div>
      `;
    };

    const renderTeamsTab = () => `
      <div class="p2-two-col">
        <div class="p2-section-card">
          <h2 class="p2-card-title">历史最高 XCR</h2>
          ${
            (tr.peak_xcr || []).length
              ? `<div class="table-scroll-x"><table class="p2-table"><thead><tr><th style="width:48px;">#</th><th>书院</th><th style="text-align:center;">历史峰值</th><th style="text-align:center;">当前积分</th></tr></thead><tbody>
                ${tr.peak_xcr
                  .map(
                    (x, i) => `<tr>
                      <td style="text-align:center;"><strong>${i + 1}</strong></td>
                      <td>${renderTeamBadge(x.team)}</td>
                      <td style="text-align:center;"><strong class="p2-gold-num">${Number(x.peak_points).toFixed(2)}</strong></td>
                      <td style="text-align:center;">${Number(x.current_points).toFixed(2)}</td>
                    </tr>`
                  )
                  .join('')}
              </tbody></table></div>`
              : '<div class="empty-state" style="padding:20px;">暂无数据</div>'
          }
        </div>

        <div class="p2-section-card">
          <h2 class="p2-card-title">队史射手王</h2>
          ${
            (tr.club_top_scorers || []).length
              ? `<div class="table-scroll-x"><table class="p2-table"><thead><tr><th>球队</th><th>球员</th><th style="text-align:center;">进球/点球</th></tr></thead><tbody>
                ${tr.club_top_scorers
                  .map(
                    (x) => `<tr>
                      <td>${renderTeamBadge(x.team)}</td>
                      <td><a href="#/players/${x.player.id}"><strong>${escapeHtml(x.player.name)}</strong></a></td>
                      <td style="text-align:center;"><strong>${x.goals}/${x.penalty_goals || 0}</strong></td>
                    </tr>`
                  )
                  .join('')}
              </tbody></table></div>`
              : '<div class="empty-state" style="padding:20px;">暂无数据</div>'
          }
        </div>

        <div class="p2-section-card">
          <h2 class="p2-card-title">历史最长连胜</h2>
          ${
            (tr.longest_win_streak || []).length
              ? `<div class="table-scroll-x"><table class="p2-table"><thead><tr><th style="width:48px;">#</th><th>球队</th><th style="text-align:center;">连胜场次</th></tr></thead><tbody>
                ${tr.longest_win_streak
                  .map((x, i) => `<tr><td style="text-align:center;"><strong>${i + 1}</strong></td><td>${renderTeamBadge(x.team)}</td><td style="text-align:center;"><strong>${x.streak} 场</strong></td></tr>`)
                  .join('')}
              </tbody></table></div>`
              : '<div class="empty-state" style="padding:20px;">暂无数据</div>'
          }
        </div>

        <div class="p2-section-card">
          <h2 class="p2-card-title">历史最长不败</h2>
          ${
            (tr.longest_unbeaten_streak || []).length
              ? `<div class="table-scroll-x"><table class="p2-table"><thead><tr><th style="width:48px;">#</th><th>球队</th><th style="text-align:center;">不败场次</th></tr></thead><tbody>
                ${tr.longest_unbeaten_streak
                  .map((x, i) => `<tr><td style="text-align:center;"><strong>${i + 1}</strong></td><td>${renderTeamBadge(x.team)}</td><td style="text-align:center;"><strong>${x.streak} 场</strong></td></tr>`)
                  .join('')}
              </tbody></table></div>`
              : '<div class="empty-state" style="padding:20px;">暂无数据</div>'
          }
        </div>
      </div>

      <div class="p2-section-card">
        <h2 class="p2-card-title">单场最大分差</h2>
        ${
          (tr.biggest_margins || []).length
            ? `<div class="table-scroll-x"><table class="p2-table"><thead><tr><th style="width:48px;">#</th><th>对阵比分</th><th>赛事</th><th style="text-align:center;">分差</th></tr></thead><tbody>
              ${tr.biggest_margins
                .map(
                  (m, i) => `<tr>
                    <td style="text-align:center;"><strong>${i + 1}</strong></td>
                    <td><a href="#/matches/${m.match_id}"><strong>${escapeHtml(m.home ? m.home.name : '主队')} ${m.home_score}:${m.away_score} ${escapeHtml(m.away ? m.away.name : '客队')}</strong></a></td>
                    <td>${escapeHtml(m.archive_title)} <span class="p2-muted-sm">${escapeHtml(m.round_name)}</span></td>
                    <td style="text-align:center;"><span class="badge badge-gold">+${m.goal_diff}</span></td>
                  </tr>`
                )
                .join('')}
            </tbody></table></div>`
            : '<div class="empty-state" style="padding:20px;">暂无数据</div>'
        }
      </div>
    `;

    mainEl.innerHTML = `
      <div class="page-banner">
        <div class="container">
          <h1>纪录中心 · 荣誉殿堂</h1>
        </div>
      </div>
      <div class="container">
        <div class="p2-toolbar">
          <div class="p2-tab-pills">
            <a href="#/records?type=${encodeURIComponent(data.event_type)}&tab=champions" class="p2-tab-pill${tab === 'champions' ? ' active' : ''}">历届冠军墙</a>
            <a href="#/records?type=${encodeURIComponent(data.event_type)}&tab=players" class="p2-tab-pill${tab === 'players' ? ' active' : ''}">个人纪录榜</a>
            <a href="#/records?type=${encodeURIComponent(data.event_type)}&tab=teams" class="p2-tab-pill${tab === 'teams' ? ' active' : ''}">球队历史纪录</a>
          </div>
          <select class="form-select" id="recordsTypeFilter" style="width:150px;">
            ${types.map((tp) => `<option value="${escapeHtml(tp)}" ${tp === data.event_type ? 'selected' : ''}>${escapeHtml(tp)}</option>`).join('')}
          </select>
        </div>

        ${tab === 'champions' ? renderChampionsTab() : tab === 'players' ? renderPlayersTab() : renderTeamsTab()}
      </div>
    `;

    const sel = document.getElementById('recordsTypeFilter');
    if (sel) {
      sel.addEventListener('change', () => {
        global.location.hash = `#/records?type=${encodeURIComponent(sel.value)}&tab=${tab}`;
      });
    }
  }

  /* ==================== 3. 书院 / 球队横向对比页（#/teams/compare） ==================== */
  function buildOverlayChartSvg(overlay, nameA, nameB) {
    const dates = Array.isArray(overlay.dates) ? overlay.dates : [];
    const sA = Array.isArray(overlay.series_a) ? overlay.series_a : [];
    const sB = Array.isArray(overlay.series_b) ? overlay.series_b : [];
    if (!dates.length || (!sA.some((v) => v > 0) && !sB.some((v) => v > 0))) {
      return '<div class="empty-state" style="padding:20px;">暂无可叠加的历史排名数据</div>';
    }
    const vals = [...sA, ...sB].filter((v) => v !== null && v !== undefined && Number(v) > 0).map(Number);
    const minR = Math.max(1, Math.min(...vals));
    const maxR = Math.max(minR + 1, Math.max(...vals));

    const W = 760;
    const H = 260;
    const padL = 44;
    const padR = 24;
    const padT = 20;
    const padB = 34;
    const pw = W - padL - padR;
    const ph = H - padT - padB;
    const xAt = (i) => (dates.length <= 1 ? padL + pw / 2 : padL + (i / (dates.length - 1)) * pw);
    const yAt = (r) => padT + ((r - minR) / (maxR - minR)) * ph;

    const makePath = (arr) => {
      let d = '';
      arr.forEach((v, i) => {
        if (!v || Number(v) <= 0) return;
        const cmd = d ? 'L' : 'M';
        d += `${cmd}${xAt(i).toFixed(1)},${yAt(Number(v)).toFixed(1)} `;
      });
      return d.trim();
    };

    const yTicks = [];
    for (let r = minR; r <= maxR; r++) yTicks.push(r);
    const stepLbl = Math.max(1, Math.ceil(dates.length / 8));

    return `
      <div class="p2-chart-legend">
        <span><i class="p2-dot is-a"></i>${escapeHtml(nameA)}</span>
        <span><i class="p2-dot is-b"></i>${escapeHtml(nameB)}</span>
      </div>
      <div class="table-scroll-x">
        <svg viewBox="0 0 ${W} ${H}" class="p2-overlay-svg" role="img" aria-label="双队历史排名曲线">
          ${yTicks
            .filter((_, i) => yTicks.length <= 8 || i === 0 || i === yTicks.length - 1 || i % Math.ceil(yTicks.length / 6) === 0)
            .map((r) => `<line x1="${padL}" y1="${yAt(r).toFixed(1)}" x2="${W - padR}" y2="${yAt(r).toFixed(1)}" class="p2-grid-line"/><text x="${padL - 8}" y="${(yAt(r) + 4).toFixed(1)}" text-anchor="end" class="p2-axis-txt">${r}</text>`)
            .join('')}
          ${dates
            .map((dt, i) => (i === 0 || i === dates.length - 1 || i % stepLbl === 0 ? `<text x="${xAt(i).toFixed(1)}" y="${H - 10}" text-anchor="middle" class="p2-axis-txt">${escapeHtml(dt.slice(2, 7).replace('-', '.'))}</text>` : ''))
            .join('')}
          ${makePath(sA) ? `<path d="${makePath(sA)}" fill="none" stroke="#004e97" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>` : ''}
          ${makePath(sB) ? `<path d="${makePath(sB)}" fill="none" stroke="#d97706" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>` : ''}
        </svg>
      </div>
    `;
  }

  async function renderTeamComparePage(mainEl, teamAIdRaw = '', teamBIdRaw = '') {
    mainEl.innerHTML = '<div class="loading-box">正在加载书院/球队列表...</div>';
    const teamsRes = await apiFetch('/api/public/teams');
    const allTeams = Array.isArray(teamsRes.items) ? teamsRes.items : [];
    const collegeTeams = allTeams.filter((t) => t.category === '书院足球队');
    const pool = collegeTeams.length >= 2 ? collegeTeams : allTeams;

    let idA = parseInt(teamAIdRaw, 10) || (pool[0] && pool[0].id) || 0;
    let idB = parseInt(teamBIdRaw, 10) || (pool.find((t) => Number(t.id) !== Number(idA)) && pool.find((t) => Number(t.id) !== Number(idA)).id) || 0;

    let compareData = null;
    if (idA && idB && idA !== idB) {
      compareData = await apiFetch(`/api/public/teams/compare?a=${idA}&b=${idB}`).catch(() => null);
    }

    const buildOpts = (selId) =>
      allTeams.map((t) => `<option value="${t.id}" ${Number(t.id) === Number(selId) ? 'selected' : ''}>${escapeHtml(t.name)}（${escapeHtml(t.category === '书院足球队' ? '书院' : '老乡杯')}）</option>`).join('');

    const bodyHtml = compareData
      ? (() => {
          const a = compareData.team_a;
          const b = compareData.team_b;
          const sa = a.stats || {};
          const sb = b.stats || {};
          const ra = a.ranking || {};
          const rb = b.ranking || {};
          const h2h = compareData.h2h || { total: 0, wins_a: 0, draws: 0, wins_b: 0, matches: [] };
          const rowHtml = (label, va, vb, numA = 0, numB = 0) => {
            const sum = Math.max(1, Math.abs(numA) + Math.abs(numB));
            const pctA = numA === 0 && numB === 0 ? 50 : Math.round((Math.abs(numA) / sum) * 100);
            return `
              <div class="p2-cmp-row">
                <div class="p2-cmp-vals"><strong>${va}</strong><span>${escapeHtml(label)}</span><strong>${vb}</strong></div>
                <div class="p2-cmp-bar"><i class="is-a" style="width:${pctA}%"></i><i class="is-b" style="width:${100 - pctA}%"></i></div>
              </div>
            `;
          };
          return `
            <div class="p2-section-card">
              <div class="p2-cmp-hero">
                <div class="p2-cmp-side">${renderTeamBadge(a)}</div>
                <div class="p2-cmp-vs">VS</div>
                <div class="p2-cmp-side is-right">${renderTeamBadge(b)}</div>
              </div>
              <div style="text-align:center;margin-bottom:14px;">
                <button type="button" class="btn btn-outline btn-sm" id="genTeamComparePosterBtn">生成对比海报</button>
              </div>
              ${rowHtml('XCR 当前积分', Number(ra.ranking_points || sa.ranking_points || 1200).toFixed(2), Number(rb.ranking_points || sb.ranking_points || 1200).toFixed(2), Number(ra.ranking_points || sa.ranking_points || 1200), Number(rb.ranking_points || sb.ranking_points || 1200))}
              ${rowHtml('当前排名', ra.category_rank ? `第 ${ra.category_rank} 名` : '—', rb.category_rank ? `第 ${rb.category_rank} 名` : '—', rb.category_rank || 0, ra.category_rank || 0)}
              ${rowHtml('胜率', `${sa.win_rate || 0}%`, `${sb.win_rate || 0}%`, Number(sa.win_rate || 0), Number(sb.win_rate || 0))}
              ${rowHtml('总进球 / 失球', `${sa.goals_for || 0} / ${sa.goals_against || 0}`, `${sb.goals_for || 0} / ${sb.goals_against || 0}`, Number(sa.goals_for || 0), Number(sb.goals_for || 0))}
              ${rowHtml('冠 / 亚 / 季军', `${a.championships}/${a.runner_ups}/${a.third_places}`, `${b.championships}/${b.runner_ups}/${b.third_places}`, a.championships * 3 + a.runner_ups * 2 + a.third_places, b.championships * 3 + b.runner_ups * 2 + b.third_places)}
              ${rowHtml('荣誉总数', `${a.honors_count || 0}`, `${b.honors_count || 0}`, Number(a.honors_count || 0), Number(b.honors_count || 0))}
            </div>

            <div class="p2-section-card">
              <h2 class="p2-card-title">双队历史排名曲线</h2>
              ${buildOverlayChartSvg(compareData.monthly_overlay || {}, a.name, b.name)}
            </div>

            <div class="p2-section-card">
              <h2 class="p2-card-title">历史直接交锋（共 ${h2h.total} 场 · ${h2h.wins_a} 胜 ${h2h.draws} 平 ${h2h.wins_b} 胜）</h2>
              ${
                h2h.matches.length
                  ? `<div class="table-scroll-x"><table class="p2-table"><thead><tr><th>赛事</th><th>时间</th><th style="text-align:center;">比分</th></tr></thead><tbody>
                    ${h2h.matches
                      .map((m) => `<tr><td>${escapeHtml(m.archive_title)} <span class="p2-muted-sm">${escapeHtml(m.round_name)}</span></td><td>${escapeHtml(m.match_time || '—')}</td><td style="text-align:center;"><a href="#/matches/${m.id}"><strong>${escapeHtml(m.home_team_name)} ${m.home_score}:${m.away_score} ${escapeHtml(m.away_team_name)}</strong></a></td></tr>`)
                      .join('')}
                  </tbody></table></div>`
                  : '<div class="empty-state" style="padding:20px;">两队暂无历史交锋记录</div>'
              }
            </div>
          `;
        })()
      : '<div class="p2-section-card"><div class="empty-state">请选择两支不同的球队开始对比</div></div>';

    mainEl.innerHTML = `
      <div class="page-banner">
        <div class="container">
          <h1>书院对比</h1>
        </div>
      </div>
      <div class="container">
        <div class="p2-toolbar">
          <a href="#/teams/ranking" class="btn btn-outline btn-sm">← 返回书院排名</a>
          <div class="p2-compare-selectors">
            <select class="form-select" id="cmpTeamASel">${buildOpts(idA)}</select>
            <span>VS</span>
            <select class="form-select" id="cmpTeamBSel">${buildOpts(idB)}</select>
            <button type="button" class="btn btn-primary btn-sm" id="cmpTeamGoBtn">对比</button>
          </div>
        </div>
        ${bodyHtml}
      </div>
    `;

    document.getElementById('cmpTeamGoBtn').addEventListener('click', () => {
      const a = document.getElementById('cmpTeamASel').value;
      const b = document.getElementById('cmpTeamBSel').value;
      if (a === b) return showToast('请选择两支不同的球队', 'warning');
      global.location.hash = `#/teams/compare?a=${a}&b=${b}`;
    });
    const posterBtn = document.getElementById('genTeamComparePosterBtn');
    if (posterBtn && compareData && global.PosterGenerator && typeof global.PosterGenerator.openTeamComparePoster === 'function') {
      posterBtn.addEventListener('click', () => global.PosterGenerator.openTeamComparePoster(compareData));
    }
  }

  /* ==================== 4. 球员横向对比页（#/players/compare） ==================== */
  async function renderPlayerComparePage(mainEl, playerAIdRaw = '', playerBIdRaw = '') {
    mainEl.innerHTML = '<div class="loading-box">正在加载球员列表...</div>';
    const plRes = await apiFetch('/api/public/players?include_retired=1');
    const allPlayers = Array.isArray(plRes.items) ? plRes.items : [];
    const sorted = [...allPlayers].sort((a, b) => (b.goals || 0) - (a.goals || 0) || a.id - b.id);

    let idA = parseInt(playerAIdRaw, 10) || (sorted[0] && sorted[0].id) || 0;
    let idB = parseInt(playerBIdRaw, 10) || (sorted.find((p) => Number(p.id) !== Number(idA)) && sorted.find((p) => Number(p.id) !== Number(idA)).id) || 0;

    let compareData = null;
    if (idA && idB && idA !== idB) {
      compareData = await apiFetch(`/api/public/players/compare?a=${idA}&b=${idB}`).catch(() => null);
    }

    const buildOpts = (selId) =>
      sorted
        .map((p) => {
          const teamStr = p.college_team ? ` · ${p.college_team.name}` : '';
          return `<option value="${p.id}" ${Number(p.id) === Number(selId) ? 'selected' : ''}>${escapeHtml(p.name)}${escapeHtml(teamStr)}</option>`;
        })
        .join('');

    const bodyHtml = compareData
      ? (() => {
          const a = compareData.player_a;
          const b = compareData.player_b;
          const sa = a.stats || {};
          const sb = b.stats || {};
          const rowHtml = (label, va, vb, numA = 0, numB = 0) => {
            const sum = Math.max(1, Math.abs(numA) + Math.abs(numB));
            const pctA = numA === 0 && numB === 0 ? 50 : Math.round((Math.abs(numA) / sum) * 100);
            return `
              <div class="p2-cmp-row">
                <div class="p2-cmp-vals"><strong>${va}</strong><span>${escapeHtml(label)}</span><strong>${vb}</strong></div>
                <div class="p2-cmp-bar"><i class="is-a" style="width:${pctA}%"></i><i class="is-b" style="width:${100 - pctA}%"></i></div>
              </div>
            `;
          };
          const renderHead = (p) => `
            <a href="#/players/${p.id}" class="p2-pcmp-head">
              <img src="${escapeHtml(p.photo_url || '/assets/player-default.svg')}" alt="" class="p2-pcmp-photo">
              <strong>${escapeHtml(p.name)}</strong>
              <span class="p2-muted-sm">${escapeHtml((p.college_team && p.college_team.name) || (p.hometown_teams && p.hometown_teams[0] && p.hometown_teams[0].name) || '')}</span>
            </a>
          `;
          return `
            <div class="p2-section-card">
              <div class="p2-cmp-hero">
                <div class="p2-cmp-side">${renderHead(a)}</div>
                <div class="p2-cmp-vs">VS</div>
                <div class="p2-cmp-side is-right">${renderHead(b)}</div>
              </div>
              ${rowHtml('出场 / 首发', `${sa.appearances} / ${sa.starts}`, `${sb.appearances} / ${sb.starts}`, sa.appearances, sb.appearances)}
              ${rowHtml('进球/点球', `${sa.goals}/${sa.penalty_goals}`, `${sb.goals}/${sb.penalty_goals}`, sa.goals, sb.goals)}
              ${rowHtml('场均进球', `${sa.goals_per_match}`, `${sb.goals_per_match}`, sa.goals_per_match, sb.goals_per_match)}
              ${rowHtml('助攻', `${sa.assists}`, `${sb.assists}`, sa.assists, sb.assists)}
              ${rowHtml('参赛届数', `${sa.tournaments_count}`, `${sb.tournaments_count}`, sa.tournaments_count, sb.tournaments_count)}
              ${rowHtml('荣誉数量', `${sa.honors_count}`, `${sb.honors_count}`, sa.honors_count, sb.honors_count)}
              ${rowHtml('黄牌', `${sa.yellow_cards}`, `${sb.yellow_cards}`, sb.yellow_cards, sa.yellow_cards)}
              ${rowHtml('红牌', `${sa.red_cards}`, `${sb.red_cards}`, sb.red_cards, sa.red_cards)}
            </div>
          `;
        })()
      : '<div class="p2-section-card"><div class="empty-state">请选择两名不同的球员开始对比</div></div>';

    mainEl.innerHTML = `
      <div class="page-banner">
        <div class="container">
          <h1>球员对比</h1>
        </div>
      </div>
      <div class="container">
        <div class="p2-toolbar">
          <a href="#/players" class="btn btn-outline btn-sm">← 返回球员列表</a>
          <div class="p2-compare-selectors">
            <select class="form-select" id="cmpPlayerASel">${buildOpts(idA)}</select>
            <span>VS</span>
            <select class="form-select" id="cmpPlayerBSel">${buildOpts(idB)}</select>
            <button type="button" class="btn btn-primary btn-sm" id="cmpPlayerGoBtn">对比</button>
          </div>
        </div>
        ${bodyHtml}
      </div>
    `;

    document.getElementById('cmpPlayerGoBtn').addEventListener('click', () => {
      const a = document.getElementById('cmpPlayerASel').value;
      const b = document.getElementById('cmpPlayerBSel').value;
      if (a === b) return showToast('请选择两名不同的球员', 'warning');
      global.location.hash = `#/players/compare?a=${a}&b=${b}`;
    });
  }

  global.SiteFootballP2 = {
    mountXcrSimulator,
    renderRecordsPage,
    renderTeamComparePage,
    renderPlayerComparePage,
  };
})(window);
