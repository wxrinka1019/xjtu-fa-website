/* =========================================================
   交大足协官网 - 历史纪录模块（历届冠军墙 / 球员纪录 / 书院纪录 + 二级完整榜单）
   ========================================================= */
(function (global) {
  const { apiFetch, escapeHtml } = global.AppApi;

  const PREVIEW_LIMIT = 5;

  function renderTeamBadge(team, fallback = '', asLink = true) {
    if (!team) return escapeHtml(fallback || '—');
    const logo = team.logo_url || team.team_logo || '/assets/logo-default.svg';
    const name = team.name || team.team_name || fallback || '书院';
    const id = team.id || team.team_id || 0;
    const inner = `<img src="${escapeHtml(logo)}" alt="" class="p2-inline-logo" loading="lazy"><span>${escapeHtml(name)}</span>`;
    return asLink && id
      ? `<a href="#/teams/${id}" class="p2-team-chip">${inner}</a>`
      : `<span class="p2-team-chip">${inner}</span>`;
  }

  function renderPlayerChip(p, asLink = true) {
    if (!p) return '—';
    const photo = p.photo_url || '/assets/player-default.svg';
    const tLogo = p.team_logo || '';
    const inner = `
      <img src="${escapeHtml(photo)}" alt="" class="p2-player-avatar" loading="lazy">
      <span class="p2-player-meta">
        <strong>${escapeHtml(p.name || '球员')}</strong>
        ${
          p.team_name
            ? `<span class="p2-player-team">${tLogo ? `<img src="${escapeHtml(tLogo)}" alt="" class="p2-inline-logo-sm" loading="lazy">` : ''}${escapeHtml(p.team_name)}</span>`
            : ''
        }
      </span>
    `;
    return asLink && p.id
      ? `<a href="#/players/${p.id}" class="p2-player-chip">${inner}</a>`
      : `<span class="p2-player-chip">${inner}</span>`;
  }

  const BOARD_DEFS = {
    all_time_scorers: {
      title: '历史总射手榜',
      backTab: 'players',
      emptyText: '暂无数据',
      getRows: (d) => (Array.isArray(d.all_time_scorers) ? d.all_time_scorers : []),
      headHtml:
        '<tr><th class="p2-col-center" style="width:48px;">#</th><th class="p2-col-left">球员</th><th class="p2-col-center">进球/点球</th></tr>',
      rowHtml: (r, i, asLink) => `<tr>
        <td class="p2-col-center"><strong>${i + 1}</strong></td>
        <td class="p2-col-left">${renderPlayerChip(r.player || r, asLink)}</td>
        <td class="p2-col-center"><strong>${r.goals}/${r.penalty_goals || 0}</strong></td>
      </tr>`,
    },
    all_time_appearances: {
      title: '历史出场王',
      backTab: 'players',
      emptyText: '暂无数据',
      getRows: (d) => (Array.isArray(d.all_time_appearances) ? d.all_time_appearances : []),
      headHtml:
        '<tr><th class="p2-col-center" style="width:48px;">#</th><th class="p2-col-left">球员</th><th class="p2-col-center">出场 / 首发</th></tr>',
      rowHtml: (r, i, asLink) => `<tr>
        <td class="p2-col-center"><strong>${i + 1}</strong></td>
        <td class="p2-col-left">${renderPlayerChip(r.player || r, asLink)}</td>
        <td class="p2-col-center"><strong>${r.appearances} / ${r.starts || 0}</strong></td>
      </tr>`,
    },
    single_tournament_goals: {
      title: '单届最高进球',
      backTab: 'players',
      emptyText: '暂无数据',
      getRows: (d) => (Array.isArray(d.single_tournament_goals) ? d.single_tournament_goals : []),
      headHtml:
        '<tr><th class="p2-col-center" style="width:48px;">#</th><th class="p2-col-left">球员</th><th class="p2-col-left">赛事</th><th class="p2-col-center">进球/点球</th></tr>',
      rowHtml: (r, i, asLink) => `<tr>
        <td class="p2-col-center"><strong>${i + 1}</strong></td>
        <td class="p2-col-left">${renderPlayerChip(r.player, asLink)}</td>
        <td class="p2-col-left">${
          asLink && r.archive_id
            ? `<a href="#/archives/${r.archive_id}">${escapeHtml(r.archive_title)}</a>`
            : escapeHtml(r.archive_title)
        }</td>
        <td class="p2-col-center"><strong>${r.goals}/${r.penalty_goals || 0}</strong></td>
      </tr>`,
    },
    single_match_goals: {
      title: '单场最高进球',
      backTab: 'players',
      emptyText: '暂无单场梅开二度及以上记录',
      getRows: (d) => (Array.isArray(d.single_match_goals) ? d.single_match_goals : []),
      headHtml:
        '<tr><th class="p2-col-center" style="width:48px;">#</th><th class="p2-col-left">球员</th><th class="p2-col-left">对阵比分</th><th class="p2-col-left">赛事</th><th class="p2-col-center">进球/点球</th></tr>',
      rowHtml: (r, i, asLink) => `<tr>
        <td class="p2-col-center"><strong>${i + 1}</strong></td>
        <td class="p2-col-left">${renderPlayerChip(r.player, asLink)}</td>
        <td class="p2-col-left">${
          asLink && r.match_id
            ? `<a href="#/matches/${r.match_id}"><strong>${escapeHtml(r.matchup)}</strong></a>`
            : `<strong>${escapeHtml(r.matchup)}</strong>`
        }</td>
        <td class="p2-col-left">${escapeHtml(r.archive_title)}${
          r.match_time ? `<div class="p2-muted-sm">${escapeHtml(r.match_time)}</div>` : ''
        }</td>
        <td class="p2-col-center"><strong>${r.goals}/${r.penalty_goals || 0}</strong></td>
      </tr>`,
    },
    biggest_margins: {
      title: '单场最大分差',
      backTab: 'teams',
      emptyText: '暂无数据',
      getRows: (d) =>
        d.team_records && Array.isArray(d.team_records.biggest_margins) ? d.team_records.biggest_margins : [],
      headHtml:
        '<tr><th class="p2-col-center" style="width:48px;">#</th><th class="p2-col-left">对阵比分</th><th class="p2-col-left">赛事</th><th class="p2-col-center">分差</th></tr>',
      rowHtml: (m, i, asLink) => {
        const matchupText = `${m.home ? m.home.name : '主队'} ${m.home_score}:${m.away_score} ${m.away ? m.away.name : '客队'}`;
        return `<tr>
          <td class="p2-col-center"><strong>${i + 1}</strong></td>
          <td class="p2-col-left">${
            asLink && m.match_id
              ? `<a href="#/matches/${m.match_id}"><strong>${escapeHtml(matchupText)}</strong></a>`
              : `<strong>${escapeHtml(matchupText)}</strong>`
          }</td>
          <td class="p2-col-left">${escapeHtml(m.archive_title)} <span class="p2-muted-sm">${escapeHtml(m.round_name)}</span></td>
          <td class="p2-col-center"><span class="badge badge-gold">+${m.goal_diff}</span></td>
        </tr>`;
      },
    },
    highest_scoring_matches: {
      title: '单场进球最多',
      backTab: 'teams',
      emptyText: '暂无数据',
      getRows: (d) =>
        d.team_records && Array.isArray(d.team_records.highest_scoring_matches)
          ? d.team_records.highest_scoring_matches
          : [],
      headHtml:
        '<tr><th class="p2-col-center" style="width:48px;">#</th><th class="p2-col-left">对阵比分</th><th class="p2-col-left">赛事</th><th class="p2-col-center">总进球</th></tr>',
      rowHtml: (m, i, asLink) => {
        const matchupText = `${m.home ? m.home.name : '主队'} ${m.home_score}:${m.away_score} ${m.away ? m.away.name : '客队'}`;
        const total = m.total_goals !== undefined ? m.total_goals : Number(m.home_score || 0) + Number(m.away_score || 0);
        return `<tr>
          <td class="p2-col-center"><strong>${i + 1}</strong></td>
          <td class="p2-col-left">${
            asLink && m.match_id
              ? `<a href="#/matches/${m.match_id}"><strong>${escapeHtml(matchupText)}</strong></a>`
              : `<strong>${escapeHtml(matchupText)}</strong>`
          }</td>
          <td class="p2-col-left">${escapeHtml(m.archive_title)} <span class="p2-muted-sm">${escapeHtml(m.round_name)}</span></td>
          <td class="p2-col-center"><span class="badge badge-blue">${total} 球</span></td>
        </tr>`;
      },
    },
  };

  function renderBoardTableHtml(def, rows, asLink) {
    if (!rows.length) {
      return `<div class="empty-state" style="padding:20px;">${escapeHtml(def.emptyText)}</div>`;
    }
    return `<div class="table-scroll-x">
      <table class="p2-table">
        <thead>${def.headHtml}</thead>
        <tbody>${rows.map((r, i) => def.rowHtml(r, i, asLink)).join('')}</tbody>
      </table>
    </div>`;
  }

  function renderPreviewBoardCard(boardKey, data) {
    const def = BOARD_DEFS[boardKey];
    const allRows = def.getRows(data);
    const previewRows = allRows.slice(0, PREVIEW_LIMIT);
    const href = `#/records/board/${boardKey}?type=${encodeURIComponent(data.event_type || '全部')}`;
    return `
      <a href="${href}" class="p2-section-card p2-board-card-link">
        <div class="p2-board-head-row">
          <h2 class="p2-card-title">${escapeHtml(def.title)}</h2>
          ${allRows.length ? `<span class="p2-board-more-cue">查看全部（${allRows.length}）→</span>` : ''}
        </div>
        ${renderBoardTableHtml(def, previewRows, false)}
        ${
          allRows.length > PREVIEW_LIMIT
            ? `<div class="p2-board-footer-cue">查看全部 ${allRows.length} 条记录 →</div>`
            : ''
        }
      </a>
    `;
  }

  /* ==================== 1. 历史纪录主页（#/records） ==================== */
  async function renderRecordsPage(mainEl, eventType = '全部', activeTab = 'champions') {
    mainEl.innerHTML = '<div class="loading-box">正在汇总交大足协历史纪录...</div>';
    const data = await apiFetch(`/api/public/records?event_type=${encodeURIComponent(eventType || '全部')}`);
    const types = ['全部', ...(Array.isArray(data.event_types) ? data.event_types : [])];
    const tab = ['champions', 'players', 'teams'].includes(activeTab) ? activeTab : 'champions';
    const tr = data.team_records || {};

    const renderChampionsTab = () => {
      const wall = Array.isArray(data.champions_wall) ? data.champions_wall : [];
      return `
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

    const renderPlayersTab = () => `
      <div class="p2-two-col">
        ${renderPreviewBoardCard('all_time_scorers', data)}
        ${renderPreviewBoardCard('all_time_appearances', data)}
      </div>
      ${renderPreviewBoardCard('single_tournament_goals', data)}
      ${renderPreviewBoardCard('single_match_goals', data)}
    `;

    const renderTeamsTab = () => `
      <div class="p2-two-col">
        <div class="p2-section-card">
          <h2 class="p2-card-title">历史最高积分</h2>
          ${
            (tr.peak_xcr || []).length
              ? `<div class="table-scroll-x"><table class="p2-table"><thead><tr><th class="p2-col-center" style="width:48px;">#</th><th class="p2-col-left">书院</th><th class="p2-col-center">历史峰值</th><th class="p2-col-center">当前积分</th></tr></thead><tbody>
                ${tr.peak_xcr
                  .map(
                    (x, i) => `<tr>
                      <td class="p2-col-center"><strong>${i + 1}</strong></td>
                      <td class="p2-col-left">${renderTeamBadge(x.team)}</td>
                      <td class="p2-col-center"><strong class="p2-gold-num">${Number(x.peak_points).toFixed(2)}</strong></td>
                      <td class="p2-col-center">${Number(x.current_points).toFixed(2)}</td>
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
              ? `<div class="table-scroll-x"><table class="p2-table"><thead><tr><th class="p2-col-left">书院</th><th class="p2-col-left">球员</th><th class="p2-col-center">进球/点球</th></tr></thead><tbody>
                ${tr.club_top_scorers
                  .map(
                    (x) => `<tr>
                      <td class="p2-col-left">${renderTeamBadge(x.team)}</td>
                      <td class="p2-col-left"><a href="#/players/${x.player.id}"><strong>${escapeHtml(x.player.name)}</strong></a></td>
                      <td class="p2-col-center"><strong>${x.goals}/${x.penalty_goals || 0}</strong></td>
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
              ? `<div class="table-scroll-x"><table class="p2-table"><thead><tr><th class="p2-col-center" style="width:48px;">#</th><th class="p2-col-left">书院</th><th class="p2-col-center">连胜场次</th></tr></thead><tbody>
                ${tr.longest_win_streak
                  .map((x, i) => `<tr><td class="p2-col-center"><strong>${i + 1}</strong></td><td class="p2-col-left">${renderTeamBadge(x.team)}</td><td class="p2-col-center"><strong>${x.streak} 场</strong></td></tr>`)
                  .join('')}
              </tbody></table></div>`
              : '<div class="empty-state" style="padding:20px;">暂无数据</div>'
          }
        </div>

        <div class="p2-section-card">
          <h2 class="p2-card-title">历史最长不败</h2>
          ${
            (tr.longest_unbeaten_streak || []).length
              ? `<div class="table-scroll-x"><table class="p2-table"><thead><tr><th class="p2-col-center" style="width:48px;">#</th><th class="p2-col-left">书院</th><th class="p2-col-center">不败场次</th></tr></thead><tbody>
                ${tr.longest_unbeaten_streak
                  .map((x, i) => `<tr><td class="p2-col-center"><strong>${i + 1}</strong></td><td class="p2-col-left">${renderTeamBadge(x.team)}</td><td class="p2-col-center"><strong>${x.streak} 场</strong></td></tr>`)
                  .join('')}
              </tbody></table></div>`
              : '<div class="empty-state" style="padding:20px;">暂无数据</div>'
          }
        </div>
      </div>

      ${renderPreviewBoardCard('biggest_margins', data)}
      ${renderPreviewBoardCard('highest_scoring_matches', data)}
    `;

    mainEl.innerHTML = `
      <div class="page-banner">
        <div class="container">
          <h1>历史纪录</h1>
        </div>
      </div>
      <div class="container">
        <div class="p2-toolbar">
          <div class="p2-tab-pills">
            <a href="#/records?type=${encodeURIComponent(data.event_type)}&tab=champions" class="p2-tab-pill${tab === 'champions' ? ' active' : ''}">历届冠军墙</a>
            <a href="#/records?type=${encodeURIComponent(data.event_type)}&tab=players" class="p2-tab-pill${tab === 'players' ? ' active' : ''}">球员纪录</a>
            <a href="#/records?type=${encodeURIComponent(data.event_type)}&tab=teams" class="p2-tab-pill${tab === 'teams' ? ' active' : ''}">书院纪录</a>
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

  /* ==================== 2. 历史纪录二级完整榜单页（#/records/board/:boardKey） ==================== */
  async function renderRecordBoardPage(mainEl, boardKey, eventType = '全部') {
    const def = BOARD_DEFS[boardKey];
    if (!def) {
      return renderRecordsPage(mainEl, eventType, 'players');
    }
    mainEl.innerHTML = '<div class="loading-box">正在加载完整榜单...</div>';
    const data = await apiFetch(`/api/public/records?event_type=${encodeURIComponent(eventType || '全部')}`);
    const types = ['全部', ...(Array.isArray(data.event_types) ? data.event_types : [])];
    const rows = def.getRows(data);

    mainEl.innerHTML = `
      <div class="page-banner">
        <div class="container">
          <h1>历史纪录 · ${escapeHtml(def.title)}</h1>
        </div>
      </div>
      <div class="container">
        <div class="p2-toolbar">
          <a href="#/records?type=${encodeURIComponent(data.event_type)}&tab=${def.backTab}" class="btn btn-outline btn-sm">← 返回历史纪录</a>
          <select class="form-select" id="recordBoardTypeFilter" style="width:150px;">
            ${types.map((tp) => `<option value="${escapeHtml(tp)}" ${tp === data.event_type ? 'selected' : ''}>${escapeHtml(tp)}</option>`).join('')}
          </select>
        </div>

        <div class="p2-section-card">
          <div class="p2-board-head-row">
            <h2 class="p2-card-title">${escapeHtml(def.title)}</h2>
            <span class="p2-muted-sm">共 ${rows.length} 条记录</span>
          </div>
          ${renderBoardTableHtml(def, rows, true)}
        </div>
      </div>
    `;

    const sel = document.getElementById('recordBoardTypeFilter');
    if (sel) {
      sel.addEventListener('change', () => {
        global.location.hash = `#/records/board/${boardKey}?type=${encodeURIComponent(sel.value)}`;
      });
    }
  }

  global.SiteFootballP2 = {
    renderRecordsPage,
    renderRecordBoardPage,
  };
})(window);
