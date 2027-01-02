/* =========================================================
   交大足协官网 - 球队、球员、比赛日历与裁判员展示模块
   ========================================================= */
(function (global) {
  const { apiFetch, escapeHtml } = global.AppApi;
  const {
    INITIAL_MATCHES_VISIBLE,
    LOAD_MORE_MATCHES_STEP,
    LEADERBOARD_PREVIEW_LIMIT,
    getRoundBadgeClass,
    sortMatchesDesc,
    renderJerseyBadge,
    renderPlayerRoleBadges,
    renderArchiveStatusBadge,
    renderMedalIcon,
    renderGoldenBootIcon,
    renderGoldenBallIcon,
    renderMatchCard,
  } = global._SiteFootballShared;
  const { renderTeamRankingsSidebarHtml } = global._SiteFootballXcr;

  async function renderTeamsPage(mainEl, teamFilter, onReload) {
    const cat = teamFilter.category || '书院足球队';
    const q = teamFilter.q || '';
    const showRankings = cat === '书院足球队';
    const existingMount = document.getElementById('teamListMount');

    if (existingMount) {
      existingMount.classList.add('soft-loading');
      mainEl.querySelectorAll('[data-team-cat]').forEach((el) => {
        el.classList.toggle('active', el.getAttribute('data-team-cat') === cat);
      });
    } else {
      mainEl.innerHTML = `
        <div class="page-banner">
          <div class="container" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
            <h1>球队</h1>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <a href="#/teams/compare" class="btn btn-outline btn-sm" style="background:rgba(255,255,255,.14);color:#fff;border-color:rgba(255,255,255,.35);">书院对比</a>
              <a href="#/records" class="btn btn-outline btn-sm" style="background:rgba(255,255,255,.14);color:#fff;border-color:rgba(255,255,255,.35);">荣誉殿堂</a>
            </div>
          </div>
        </div>
        <div class="container">
          <div class="filter-toolbar">
            <div class="team-category-tabs">
              <button type="button" class="team-cat-tab ${cat === '书院足球队' ? 'active' : ''}" data-team-cat="书院足球队">书院足球队</button>
              <button type="button" class="team-cat-tab ${cat === '老乡杯足球队' ? 'active' : ''}" data-team-cat="老乡杯足球队">老乡杯足球队</button>
            </div>
            <form class="filter-search" id="teamSearchForm">
              <input type="search" class="form-input" id="teamSearchInput" value="${escapeHtml(q)}" placeholder="搜索球队名称...">
              <button type="submit" class="btn btn-primary btn-sm">筛选</button>
            </form>
          </div>
          <div class="teams-page-layout ${showRankings ? '' : 'is-single-col'}" id="teamsPageLayout">
            <div id="teamListMount"><div class="loading-box">正在加载球队...</div></div>
            <aside class="sidebar-ranking-col ${showRankings ? '' : 'hidden'}" id="teamRankingsMount"></aside>
          </div>
        </div>
      `;
      const form = document.getElementById('teamSearchForm');
      if (form) {
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          teamFilter.q = document.getElementById('teamSearchInput').value.trim();
          onReload();
        });
      }
    }

    const params = new URLSearchParams({ category: cat });
    if (q) params.set('q', q);
    const data = await apiFetch(`/api/public/teams?${params.toString()}`);
    const items = Array.isArray(data.items) ? data.items : [];
    const rankings = Array.isArray(data.rankings) ? data.rankings : [];

    const layoutEl = document.getElementById('teamsPageLayout');
    if (layoutEl) layoutEl.classList.toggle('is-single-col', !showRankings);

    const mount = document.getElementById('teamListMount');
    if (mount) {
      mount.classList.remove('soft-loading');
      mount.innerHTML = items.length
        ? `<div class="team-crest-grid">
            ${items
              .map(
                (t) => `
              <a href="#/teams/${t.id}" class="team-crest-card">
                <div class="team-crest-logo-wrap">
                  <img src="${escapeHtml(t.logo_url || '/assets/logo-default.svg')}" alt="${escapeHtml(t.name)}" class="team-crest-logo" loading="lazy">
                </div>
                <h3 class="team-crest-name team-name-text">${escapeHtml(t.name)}</h3>
              </a>
            `
              )
              .join('')}
          </div>`
        : `<div class="card empty-state"><div class="empty-state-title">暂无${escapeHtml(cat)}</div></div>`;
    }

    const rankMount = document.getElementById('teamRankingsMount');
    if (rankMount) {
      rankMount.classList.toggle('hidden', !showRankings);
      rankMount.innerHTML = showRankings ? renderTeamRankingsSidebarHtml(rankings) : '';
    }
  }

  /* ---------- 5. 球队详情页 ---------- */
  function classifyTeamHonorTier(h) {
    const rank = String((h && h.rank) || '');
    const title = String((h && h.title) || '');
    if (rank === '冠军' || title.includes('冠军')) return 'gold';
    if (rank === '亚军' || title.includes('亚军')) return 'silver';
    if (rank === '季军' || title.includes('季军')) return 'bronze';
    return 'other';
  }

  function renderHonorTierGroup(tierKey, headingText, iconText, list) {
    if (!list.length) return '';
    return `
      <div class="honor-tier-group honor-tier-${tierKey}">
        <div class="honor-tier-heading">${iconText ? `${iconText} ` : ''}${headingText}（${list.length}）</div>
        <div class="honor-tier-items">
          ${list
            .map((h) => {
              const label = `${h.year ? `${escapeHtml(h.year)} ` : ''}${escapeHtml(h.title)}`;
              return h.archive_id
                ? `<a href="#/archives/${h.archive_id}" class="honor-pill-${tierKey}">${label}</a>`
                : `<span class="honor-pill-${tierKey}">${label}</span>`;
            })
            .join('')}
        </div>
      </div>
    `;
  }

  async function renderTeamDetailPage(mainEl, teamId, returnInfo = null) {
    mainEl.innerHTML = '<div class="loading-box">正在加载球队详情...</div>';
    const data = await apiFetch(`/api/public/teams/${teamId}`);
    const t = data.item;
    const st = t.stats || {};
    const historyResults = Array.isArray(t.history_results) ? t.history_results : [];
    const displayRank = Number(st.category_rank || 0);
    const displayTotal = Number(st.category_teams_count || 0);
    const isCollegeTeam = t.category === '书院足球队';
    const backHref = (returnInfo && returnInfo.href) || '#/teams';
    const backLabel = (returnInfo && returnInfo.label) || '← 返回球队列表';

    mainEl.innerHTML = `
      <div class="container detail-container">
        <div class="detail-breadcrumb">
          <a href="${escapeHtml(backHref)}" class="btn btn-outline btn-sm">${escapeHtml(backLabel)}</a>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <a href="#/teams/compare?a=${t.id}" class="btn btn-outline btn-sm">与另一支球队对比</a>
            <button type="button" class="btn btn-ghost btn-sm" id="copyTeamShareBtn">复制本页分享链接</button>
          </div>
        </div>

        <div class="team-hero-card">
          <img src="${escapeHtml(t.logo_url || '/assets/logo-default.svg')}" alt="${escapeHtml(t.name)}" class="team-hero-logo">
          <div style="flex:1;min-width:220px;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
              <span class="badge badge-blue">${escapeHtml(t.category)}</span>
              ${t.founded_year ? `<span class="badge badge-gray">成立于 ${escapeHtml(t.founded_year)}</span>` : ''}
              ${t.captain_name ? `<span class="badge badge-green">队长：${escapeHtml(t.captain_name)}</span>` : ''}
            </div>
            <h1 class="team-name-text" style="margin:0 0 8px;font-size:26px;font-weight:900;">${escapeHtml(t.name)}</h1>
            ${t.intro ? `<p style="margin:0;font-size:14.5px;color:var(--text-secondary);line-height:1.7;white-space:pre-line;">${escapeHtml(t.intro)}</p>` : ''}
          </div>
        </div>

        ${
          isCollegeTeam
            ? `<div class="football-stat-grid team-xcr-stat-grid">
                <a href="#/teams/ranking" class="football-stat-box is-clickable" title="查看交大足协书院排名">
                  <div class="football-stat-val">${displayRank ? `第 ${displayRank} 名` : '—'}</div>
                  <div class="football-stat-label">当前排名</div>
                </a>
                <a href="#/teams/ranking" class="football-stat-box is-clickable" style="border-top-color:#d97706;" title="查看交大足协书院排名">
                  <div class="football-stat-val" style="color:#b45309;">${Number(st.ranking_points || 1200).toFixed(2)}</div>
                  <div class="football-stat-label">当前积分</div>
                </a>
                <div class="football-stat-box" style="border-top-color:#15803d;">
                  <div class="football-stat-val" style="color:#15803d;">${st.highest_rank ? `第 ${st.highest_rank} 名` : '—'}</div>
                  <div class="football-stat-label">最高排名</div>
                </div>
                <div class="football-stat-box" style="border-top-color:#dc2626;">
                  <div class="football-stat-val" style="color:#dc2626;">${st.lowest_rank ? `第 ${st.lowest_rank} 名` : '—'}</div>
                  <div class="football-stat-label">最低排名</div>
                </div>
                <div class="football-stat-box" style="border-top-color:#0284c7;">
                  <div class="football-stat-val" style="color:#0369a1;">${st.average_rank ? Number(st.average_rank).toFixed(1) : '—'}</div>
                  <div class="football-stat-label">平均排名</div>
                </div>
              </div>`
            : ''
        }

        <div class="football-stat-grid team-detail-stat-grid">
          <a href="#/teams/${t.id}/honors" class="football-stat-box is-clickable" style="border-top-color:#d97706;" title="点击查看历史荣誉详情">
            <div class="football-stat-val" style="color:#b45309;">${st.honors_count || 0}</div>
            <div class="football-stat-label">荣誉数量</div>
          </a>
          <div class="football-stat-box">
            <div class="football-stat-val">${st.played || 0}</div>
            <div class="football-stat-label">历史场次</div>
          </div>
          <div class="football-stat-box" style="border-top-color:#15803d;">
            <div class="football-stat-val is-compact-val">${st.wins || 0}胜 ${st.draws || 0}平 ${st.losses || 0}负</div>
            <div class="football-stat-label">总战绩</div>
          </div>
          <div class="football-stat-box" style="border-top-color:#0284c7;">
            <div class="football-stat-val" style="color:#0369a1;">${st.win_rate || 0}%</div>
            <div class="football-stat-label">胜率</div>
          </div>
          <div class="football-stat-box">
            <div class="football-stat-val is-compact-val">${st.goals_for || 0} / ${st.goals_against || 0}</div>
            <div class="football-stat-label">进球 / 失球</div>
          </div>
          <div class="football-stat-box">
            <div class="football-stat-val">${st.players_count || 0}</div>
            <div class="football-stat-label">球队球员</div>
          </div>
        </div>

        <article class="detail-card" style="margin-bottom:20px;">
          <h2 style="margin:0 0 14px;font-size:19px;color:var(--xjtu-blue-dark);">历史成绩（共 ${historyResults.length} 届）</h2>
          ${
            historyResults.length
              ? `<div class="team-history-list">
                  ${historyResults
                    .map((hr) => {
                      let resultBadge = `<span class="badge badge-gray">${escapeHtml(hr.rank_label || hr.stage_label || '参赛')}</span>`;
                      if (hr.rank === 1) {
                        resultBadge = '<span class="rank-medal-pill is-gold"><span>冠军</span></span>';
                      } else if (hr.rank === 2) {
                        resultBadge = '<span class="rank-medal-pill is-silver"><span>亚军</span></span>';
                      } else if (hr.rank === 3) {
                        resultBadge = '<span class="rank-medal-pill is-bronze"><span>季军</span></span>';
                      } else if (hr.rank && hr.rank <= 8) {
                        resultBadge = `<span class="badge badge-blue">${escapeHtml(hr.rank_label)}${hr.stage_label && hr.stage_label !== hr.rank_label ? ` · ${escapeHtml(hr.stage_label)}` : ''}</span>`;
                      } else if (hr.event_status === '进行中' && !hr.rank) {
                        resultBadge = '<span class="badge badge-green">进行中</span>';
                      }
                      const recordText = hr.played > 0 ? `${hr.wins}胜 ${hr.draws}平 ${hr.losses}负` : '';
                      return `
                        <a href="#/archives/${hr.archive_id}" class="team-history-row">
                          <div class="team-history-left">
                            <span class="badge badge-blue">${escapeHtml(hr.academic_year || (hr.event_date || '').slice(0, 4) || '历届')}</span>
                            <span class="team-history-title">${escapeHtml(hr.title)}</span>
                            <span class="badge badge-gray" style="font-size:11px;">${escapeHtml(hr.event_type)}</span>
                          </div>
                          <div class="team-history-right">
                            ${recordText ? `<span class="team-history-rec">${escapeHtml(recordText)}</span>` : ''}
                            ${resultBadge}
                          </div>
                        </a>
                      `;
                    })
                    .join('')}
                </div>`
              : '<p style="margin:0;color:var(--text-muted);font-size:14px;">暂无参赛历史成绩记录</p>'
          }
        </article>

        <article class="detail-card" style="margin-bottom:20px;">
          <h2 style="margin:0 0 14px;font-size:19px;color:var(--xjtu-blue-dark);">近期比赛</h2>
          ${(() => {
            const sortedRecent = sortMatchesDesc(t.recent_matches || []);
            if (!sortedRecent.length) {
              return '<p style="margin:0;color:var(--text-muted);font-size:14px;">暂无关联赛程或赛果记录</p>';
            }
            const initSlice = sortedRecent.slice(0, INITIAL_MATCHES_VISIBLE);
            const remain = sortedRecent.length - initSlice.length;
            return `
              <div class="match-card-list" id="teamMatchListMount">${initSlice.map((m) => renderMatchCard(m, true, true)).join('')}</div>
              ${
                remain > 0
                  ? `<div style="text-align:center;margin-top:14px;" id="teamMatchesMoreWrap">
                      <button type="button" class="btn btn-outline" id="loadMoreTeamMatchesBtn">查看更多（还有 ${remain} 场）</button>
                    </div>`
                  : ''
              }
            `;
          })()}
        </article>

        <article class="detail-card">
          <h2 style="margin:0 0 14px;font-size:19px;color:var(--xjtu-blue-dark);">所属球员（${(t.players || []).length} 人）</h2>
          ${
            t.players && t.players.length
              ? `<div class="roster-team-grid">
                  ${t.players
                    .map(
                      (p) => `
                    <a href="#/players/${p.id}" class="roster-player-chip">
                      <img src="${escapeHtml(p.photo_url || '/assets/player-default.svg')}" alt="${escapeHtml(p.name)}" class="roster-player-avatar" loading="lazy">
                      <div style="min-width:0;flex:1;">
                        <div style="font-weight:700;font-size:14.5px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                          <span class="player-name-text">${escapeHtml(p.name)}</span>
                          ${renderPlayerRoleBadges({ isSpecial: p.is_special_athlete })}
                          <span class="badge ${p.career_status === '退役' ? 'badge-gray' : 'badge-green'}" style="padding:1px 6px;font-size:11px;">${escapeHtml(p.career_status || '现役')}</span>
                        </div>
                      </div>
                    </a>
                  `
                    )
                    .join('')}
                </div>`
              : '<p style="margin:0;color:var(--text-muted);font-size:14px;">暂未绑定球员</p>'
          }
        </article>
      </div>
    `;

    const shareTeamBtn = document.getElementById('copyTeamShareBtn');
    if (shareTeamBtn) {
      shareTeamBtn.addEventListener('click', async () => {
        const url = `${global.location.origin}/share/teams/${t.id}`;
        try {
          await navigator.clipboard.writeText(url);
          showToast('分享链接已复制，可直接发送至微信或 QQ', 'success');
        } catch (_) {
          window.prompt('复制以下链接分享：', url);
        }
      });
    }

    const sortedRecent = sortMatchesDesc(t.recent_matches || []);
    const moreBtn = document.getElementById('loadMoreTeamMatchesBtn');
    const teamMount = document.getElementById('teamMatchListMount');
    const moreWrap = document.getElementById('teamMatchesMoreWrap');
    if (moreBtn && teamMount && sortedRecent.length > INITIAL_MATCHES_VISIBLE) {
      let shown = INITIAL_MATCHES_VISIBLE;
      moreBtn.addEventListener('click', () => {
        const nextSlice = sortedRecent.slice(shown, shown + LOAD_MORE_MATCHES_STEP);
        if (nextSlice.length) {
          teamMount.insertAdjacentHTML('beforeend', nextSlice.map((m) => renderMatchCard(m, true, true)).join(''));
          shown += nextSlice.length;
        }
        const remain = sortedRecent.length - shown;
        if (remain > 0) {
          moreBtn.textContent = `查看更多（还有 ${remain} 场）`;
        } else if (moreWrap) {
          moreWrap.innerHTML = `<span style="font-size:12.5px;color:var(--text-muted);">已展示全部 ${sortedRecent.length} 场比赛</span>`;
        }
      });
    }
  }

  /* ---------- 5.5 交大足协书院排名（XCR）积分详情页（XJTUFA-SUM 算法说明 + 逐场流水与按赛事汇总） ---------- */

  async function renderTeamHonorsPage(mainEl, teamId, returnInfo = null) {
    mainEl.innerHTML = '<div class="loading-box">正在加载历史荣誉...</div>';
    const data = await apiFetch(`/api/public/teams/${teamId}`);
    const t = data.item;
    const st = t.stats || {};
    const allHonors = [
      ...(Array.isArray(t.auto_honors_list) ? t.auto_honors_list.map((h) => ({ ...h, auto: true })) : []),
      ...(Array.isArray(t.honors_list) ? t.honors_list.map((h) => ({ ...h, auto: false })) : []),
    ];
    const goldHonors = allHonors.filter((h) => classifyTeamHonorTier(h) === 'gold');
    const silverHonors = allHonors.filter((h) => classifyTeamHonorTier(h) === 'silver');
    const bronzeHonors = allHonors.filter((h) => classifyTeamHonorTier(h) === 'bronze');
    const hasPodiumHonors = goldHonors.length > 0 || silverHonors.length > 0 || bronzeHonors.length > 0;
    const backHref = (returnInfo && returnInfo.href) || `#/teams/${t.id}`;
    const backLabel = (returnInfo && returnInfo.label) || `← 返回《${t.name}》`;

    mainEl.innerHTML = `
      <div class="container detail-container">
        <div class="detail-breadcrumb">
          <a href="${escapeHtml(backHref)}" class="btn btn-outline btn-sm">${escapeHtml(backLabel)}</a>
        </div>

        <div class="team-hero-card">
          <img src="${escapeHtml(t.logo_url || '/assets/logo-default.svg')}" alt="${escapeHtml(t.name)}" class="team-hero-logo">
          <div style="flex:1;min-width:220px;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
              <span class="badge badge-blue">${escapeHtml(t.category)}</span>
            </div>
            <h1 style="margin:0 0 6px;font-size:25px;font-weight:900;color:var(--xjtu-blue-dark);"><span class="team-name-text">${escapeHtml(t.name)}</span> · 历史荣誉</h1>
            <div style="font-size:14px;color:var(--text-secondary);">
              冠军 ${goldHonors.length} 次 · 亚军 ${silverHonors.length} 次 · 季军 ${bronzeHonors.length} 次
            </div>
          </div>
        </div>

        <article class="detail-card">
          ${
            hasPodiumHonors
              ? `<div class="honor-tiers-stack">
                  ${renderHonorTierGroup('gold', '冠军荣誉', '', goldHonors)}
                  ${renderHonorTierGroup('silver', '亚军荣誉', '', silverHonors)}
                  ${renderHonorTierGroup('bronze', '季军荣誉', '', bronzeHonors)}
                </div>`
              : '<p style="margin:0;color:var(--text-muted);font-size:14px;">暂无登记冠亚季军荣誉记录</p>'
          }
        </article>
      </div>
    `;
  }

  /* ---------- 6. 球员列表页（仅显示照片、姓名、现役/退役状态与所属球队，不显示号码） ---------- */
  function renderPlayerCard(p) {
    const teamTags = [];
    if (p.college_team) {
      teamTags.push(
        `<span class="player-team-chip is-college"><img src="${escapeHtml(p.college_team.logo_url || '/assets/logo-default.svg')}" alt="" class="player-team-chip-logo" loading="lazy"><span class="team-name-text">${escapeHtml(p.college_team.name)}</span></span>`
      );
    }
    const htList =
      Array.isArray(p.hometown_teams) && p.hometown_teams.length
        ? p.hometown_teams
        : p.hometown_team
        ? [p.hometown_team]
        : [];
    htList.forEach((ht) => {
      teamTags.push(
        `<span class="player-team-chip is-hometown"><img src="${escapeHtml(ht.logo_url || '/assets/logo-default.svg')}" alt="" class="player-team-chip-logo" loading="lazy"><span class="team-name-text">${escapeHtml(ht.name)}</span></span>`
      );
    });
    const isRetired = p.career_status === '退役';

    return `
      <a href="#/players/${p.id}" class="player-card">
        <div class="player-card-top">
          <img src="${escapeHtml(p.photo_url || '/assets/player-default.svg')}" alt="${escapeHtml(p.name)}" class="player-card-photo" loading="lazy">
          <div class="player-card-meta">
            <h3 class="player-card-name" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
              <span class="player-name-text">${escapeHtml(p.name)}</span>
              ${renderPlayerRoleBadges({ isSpecial: p.is_special_athlete })}
              <span class="badge ${isRetired ? 'badge-gray' : 'badge-green'}" style="font-size:11px;padding:2px 7px;">${escapeHtml(p.career_status || '现役')}</span>
            </h3>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              ${teamTags.length ? teamTags.join('') : '<span class="badge badge-gray" style="font-size:11.5px;">暂未绑定球队</span>'}
            </div>
          </div>
        </div>
      </a>
    `;
  }

  function renderCareerScorersSidebarHtml(scorers) {
    const list = Array.isArray(scorers) ? scorers : [];
    return `
      <div class="sidebar-ranking-card sidebar-career-scorers">
        <div class="sidebar-ranking-head">
          <h2 class="sidebar-ranking-title">生涯进球榜</h2>
          <span class="sidebar-ranking-unit">进球/点球</span>
        </div>
        ${
          list.length
            ? `<div class="sidebar-ranking-list">
                ${list
                  .map((s, idx) => {
                    const isRetired = s.career_status === '退役';
                    return `
                  <a href="#/players/${s.id}" class="sidebar-ranking-row">
                    <span class="sidebar-rank-pos">
                      <span class="badge ${idx === 0 ? 'badge-gold' : 'badge-gray'}" style="min-width:24px;justify-content:center;">${idx + 1}</span>
                    </span>
                    <img src="${escapeHtml(s.photo_url || '/assets/player-default.svg')}" alt="" class="lb-avatar" loading="lazy">
                    <div class="sidebar-rank-info">
                      <div class="sidebar-rank-name" style="display:flex;align-items:center;gap:5px;">
                        <span class="player-name-text" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(s.name)}</span>
                        ${renderPlayerRoleBadges({ isSpecial: s.is_special_athlete })}
                        <span class="badge ${isRetired ? 'badge-gray' : 'badge-green'}" style="font-size:10px;padding:1px 6px;flex-shrink:0;">${escapeHtml(s.career_status || '现役')}</span>
                      </div>
                      <div class="sidebar-rank-meta sidebar-rank-meta-team team-name-text" style="opacity:.85;">${s.team_logo ? `<img src="${escapeHtml(s.team_logo)}" alt="" class="player-inline-team-logo" loading="lazy">` : ''}<span>${escapeHtml(s.team_name || '交大足协')}</span></div>
                    </div>
                    <div class="sidebar-rank-val">${s.goals || 0}/${s.penalty_goals || 0}</div>
                  </a>
                `;
                  })
                  .join('')}
              </div>`
            : '<div style="padding:18px;text-align:center;font-size:13px;color:var(--text-muted);">暂无进球记录</div>'
        }
      </div>
    `;
  }

  async function renderPlayersPage(mainEl, playerFilter, onReload) {
    const activeCat = playerFilter.category || '全部';
    const showRetired = Boolean(playerFilter.showRetired);
    const existingMount = document.getElementById('playerListMount');

    if (existingMount) {
      existingMount.classList.add('soft-loading');
      mainEl.querySelectorAll('[data-player-cat]').forEach((el) => {
        el.classList.toggle('active', el.getAttribute('data-player-cat') === activeCat);
      });
      const retChk = document.getElementById('playerShowRetiredChk');
      if (retChk) retChk.checked = showRetired;
    } else {
      mainEl.innerHTML = `
        <div class="page-banner">
          <div class="container" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
            <h1>球员</h1>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <a href="#/players/compare" class="btn btn-outline btn-sm" style="background:rgba(255,255,255,.14);color:#fff;border-color:rgba(255,255,255,.35);">球员对比</a>
              <a href="#/records" class="btn btn-outline btn-sm" style="background:rgba(255,255,255,.14);color:#fff;border-color:rgba(255,255,255,.35);">纪录中心</a>
            </div>
          </div>
        </div>
        <div class="container">
          <div class="filter-toolbar" style="flex-direction:column;align-items:stretch;gap:12px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
              <div class="filter-pills">
                ${[
                  { key: '全部', label: '全部球员' },
                  { key: '书院足球队', label: '书院足球队' },
                  { key: '老乡杯足球队', label: '老乡杯足球队' },
                ]
                  .map(
                    (c) =>
                      `<button type="button" class="filter-pill ${activeCat === c.key ? 'active' : ''}" data-player-cat="${c.key}">${c.label}</button>`
                  )
                  .join('')}
              </div>
              <form class="filter-search" id="playerSearchForm">
                <input type="search" class="form-input" id="playerSearchInput" value="${escapeHtml(playerFilter.q || '')}" placeholder="搜索球员姓名...">
                <button type="submit" class="btn btn-primary btn-sm">筛选</button>
              </form>
            </div>
            <div class="player-subfilter-row">
              <label for="publicPlayerTeamFilter" style="font-size:13px;font-weight:700;color:var(--text-muted);white-space:nowrap;">所属球队：</label>
              <select class="form-select" id="publicPlayerTeamFilter" style="width:230px;max-width:100%;">
                <option value="">全部球队</option>
              </select>
              <label class="checkbox-inline player-retired-toggle">
                <input type="checkbox" id="playerShowRetiredChk" ${showRetired ? 'checked' : ''}>
                <span>显示退役球员</span>
              </label>
            </div>
          </div>

          <div class="players-page-layout">
            <div id="playerListMount"><div class="loading-box">正在加载球员...</div></div>
            <aside class="sidebar-ranking-col" id="careerScorersMount"></aside>
          </div>
        </div>
      `;

      const sel = document.getElementById('publicPlayerTeamFilter');
      if (sel) {
        sel.addEventListener('change', () => {
          playerFilter.teamId = sel.value ? Number(sel.value) : 0;
          onReload();
        });
      }
      const retChk = document.getElementById('playerShowRetiredChk');
      if (retChk) {
        retChk.addEventListener('change', () => {
          playerFilter.showRetired = retChk.checked;
          onReload();
        });
      }
      const form = document.getElementById('playerSearchForm');
      if (form) {
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          playerFilter.q = document.getElementById('playerSearchInput').value.trim();
          onReload();
        });
      }
    }

    const params = new URLSearchParams();
    if (activeCat && activeCat !== '全部') params.set('category', activeCat);
    if (playerFilter.teamId) params.set('team_id', String(playerFilter.teamId));
    if (playerFilter.q) params.set('q', playerFilter.q);
    if (showRetired) params.set('include_retired', '1');

    const data = await apiFetch(`/api/public/players?${params.toString()}`);
    const rawItems = Array.isArray(data.items) ? data.items : [];
    // 客户端再次按汉语拼音首字母排序，保障跨平台排序一致
    const pinyinSort =
      typeof Intl !== 'undefined' && Intl.Collator
        ? new Intl.Collator('zh-Hans-CN-u-co-pinyin', { sensitivity: 'base' }).compare
        : (a, b) => String(a).localeCompare(String(b), 'zh-CN');
    const items = [...rawItems].sort((a, b) => pinyinSort(a.name || '', b.name || '') || a.id - b.id);
    const allTeams = Array.isArray(data.teams) ? data.teams : [];
    const careerScorers = Array.isArray(data.career_top_scorers) ? data.career_top_scorers : [];

    const visibleTeams =
      activeCat && activeCat !== '全部' ? allTeams.filter((t) => t.category === activeCat) : allTeams;

    const sel = document.getElementById('publicPlayerTeamFilter');
    if (sel) {
      const curTeamId = Number(playerFilter.teamId || 0);
      sel.innerHTML =
        `<option value="">${activeCat && activeCat !== '全部' ? `全部${escapeHtml(activeCat)}` : '全部球队'}</option>` +
        visibleTeams
          .map(
            (t) =>
              `<option value="${t.id}" ${curTeamId === t.id ? 'selected' : ''}>${escapeHtml(t.name)}${activeCat === '全部' ? `（${escapeHtml(t.category)}）` : ''}</option>`
          )
          .join('');
    }

    const mount = document.getElementById('playerListMount');
    if (mount) {
      mount.classList.remove('soft-loading');
      mount.innerHTML = items.length
        ? `<div class="player-grid">${items.map(renderPlayerCard).join('')}</div>`
        : '<div class="card empty-state"><div class="empty-state-title">暂无符合条件的球员</div></div>';
    }

    const scorersMount = document.getElementById('careerScorersMount');
    if (scorersMount) {
      scorersMount.innerHTML = renderCareerScorersSidebarHtml(careerScorers);
    }
  }

  /* ---------- 7. 球员详情页（智能返回来源页面） ---------- */
  function getPlayerHonorChronoKey(h) {
    const ed = String((h && h.event_date) || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(ed)) return ed.slice(0, 10);
    const ym = String((h && h.year) || '').match(/(\d{4})/);
    if (ym) return `${ym[1]}-00-00`;
    return '9999-99-99';
  }

  function sortHonorsChronologically(list) {
    return [...(Array.isArray(list) ? list : [])].sort(
      (a, b) =>
        getPlayerHonorChronoKey(a).localeCompare(getPlayerHonorChronoKey(b)) ||
        Number((a && a.archive_id) || 0) - Number((b && b.archive_id) || 0)
    );
  }

  function classifyPlayerHonorKind(h) {
    if (h && h.kind === 'personal') return 'personal';
    if (h && h.kind === 'team') return 'team';
    const title = String((h && h.title) || '');
    if (/(金靴|FMVP|MVP|最佳|射手王|助攻王)/i.test(title)) return 'personal';
    return 'team';
  }

  async function renderPlayerDetailPage(mainEl, playerId, returnInfo = null) {
    mainEl.innerHTML = '<div class="loading-box">正在加载球员档案...</div>';
    const data = await apiFetch(`/api/public/players/${playerId}`);
    const p = data.item;
    const st = p.stats || {};
    const autoHonors = Array.isArray(p.auto_honors_list) ? p.auto_honors_list : [];
    const manualHonors = Array.isArray(p.honors_list) ? p.honors_list : [];
    const allHonors = [...autoHonors, ...manualHonors];
    const teamHonors = sortHonorsChronologically(allHonors.filter((h) => classifyPlayerHonorKind(h) === 'team'));
    const personalHonors = sortHonorsChronologically(allHonors.filter((h) => classifyPlayerHonorKind(h) === 'personal'));
    const hometownTeams =
      Array.isArray(p.hometown_teams) && p.hometown_teams.length
        ? p.hometown_teams
        : p.hometown_team
        ? [p.hometown_team]
        : [];
    const goalArchives = Array.isArray(p.goal_records_by_archive) ? p.goal_records_by_archive : [];

    const backHref = (returnInfo && returnInfo.href) || '#/players';
    const backLabel = (returnInfo && returnInfo.label) || '← 返回球员列表';

    const renderHonorPills = (list, pillCls) =>
      `<div class="player-honor-pills">${list
        .map((h) => {
          const text = `${h.year ? `${escapeHtml(h.year)} ` : ''}${escapeHtml(h.title)}`;
          return h.archive_id
            ? `<a href="#/archives/${h.archive_id}" class="badge ${pillCls} player-honor-pill">${text}</a>`
            : `<span class="badge ${pillCls} player-honor-pill">${text}</span>`;
        })
        .join('')}</div>`;

    mainEl.innerHTML = `
      <div class="container detail-container">
        <div class="detail-breadcrumb">
          <a href="${escapeHtml(backHref)}" class="btn btn-outline btn-sm">${escapeHtml(backLabel)}</a>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <a href="#/players/compare?a=${p.id}" class="btn btn-outline btn-sm">对比其他球员</a>
            <button type="button" class="btn btn-primary btn-sm" id="genPlayerCareerPosterBtn">生成生涯卡</button>
            <button type="button" class="btn btn-ghost btn-sm" id="copyPlayerShareBtn">复制本页分享链接</button>
          </div>
        </div>

        <div class="player-hero-card">
          <img src="${escapeHtml(p.photo_url || '/assets/player-default.svg')}" alt="${escapeHtml(p.name)}" class="player-hero-photo">
          <div style="flex:1;min-width:0;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
              <span class="badge ${p.career_status === '退役' ? 'badge-gray' : 'badge-green'}">${escapeHtml(p.career_status || '现役')}</span>
              ${
                p.college_team
                  ? `<a href="#/teams/${p.college_team.id}" class="player-team-chip is-college is-link"><img src="${escapeHtml(p.college_team.logo_url || '/assets/logo-default.svg')}" alt="" class="player-team-chip-logo"><span class="team-name-text">${escapeHtml(p.college_team.name)}</span></a>`
                  : ''
              }
              ${hometownTeams
                .map((ht) => `<a href="#/teams/${ht.id}" class="player-team-chip is-hometown is-link"><img src="${escapeHtml(ht.logo_url || '/assets/logo-default.svg')}" alt="" class="player-team-chip-logo"><span class="team-name-text">${escapeHtml(ht.name)}</span></a>`)
                .join('')}
            </div>
            <h1 style="margin:0 0 8px;font-size:26px;font-weight:900;display:flex;align-items:center;gap:9px;flex-wrap:wrap;">
              ${renderJerseyBadge(p.jersey_number)}<span class="player-name-text">${escapeHtml(p.name)}</span>${renderPlayerRoleBadges({ isSpecial: p.is_special_athlete })}
            </h1>
            ${p.bio ? `<p style="margin:0;font-size:14px;color:var(--text-secondary);line-height:1.7;white-space:pre-line;">${escapeHtml(p.bio)}</p>` : ''}
          </div>
        </div>

        <div class="football-stat-grid">
          <div class="football-stat-box">
            <div class="football-stat-val">${st.goals || 0}/${st.penalty_goals || 0}</div>
            <div class="football-stat-label">进球/点球</div>
          </div>
          <div class="football-stat-box" style="border-top-color:#15803d;">
            <div class="football-stat-val" style="color:#15803d;">${st.assists || 0}</div>
            <div class="football-stat-label">总助攻</div>
          </div>
          <div class="football-stat-box" style="border-top-color:#d97706;">
            <div class="football-stat-val" style="color:#b45309;">${st.honors_count || 0}</div>
            <div class="football-stat-label">荣誉数量</div>
          </div>
          <div class="football-stat-box">
            <div class="football-stat-val">${st.appearances || 0} / ${st.starts || 0}</div>
            <div class="football-stat-label">出场 / 首发</div>
          </div>
          <div class="football-stat-box" style="border-top-color:#eab308;">
            <div class="football-stat-val">${st.yellow_cards || 0} / ${st.red_cards || 0}</div>
            <div class="football-stat-label">黄牌 / 红牌${st.penalty_misses > 0 ? ` · 失点 ${st.penalty_misses}` : ''}</div>
          </div>
        </div>

        <article class="detail-card" style="margin-bottom:20px;">
          <h2 style="margin:0 0 14px;font-size:19px;color:var(--xjtu-blue-dark);">荣誉记录（共 ${st.honors_count || 0} 项）</h2>
          ${
            allHonors.length
              ? `<div class="player-honors-split">
                  <div class="player-honor-group">
                    <div class="player-honor-group-title">团队荣誉（共 ${teamHonors.length} 项）</div>
                    ${teamHonors.length ? renderHonorPills(teamHonors, 'badge-gold') : '<div class="player-honor-empty">暂无团队荣誉</div>'}
                  </div>
                  <div class="player-honor-group">
                    <div class="player-honor-group-title">个人荣誉（共 ${personalHonors.length} 项）</div>
                    ${personalHonors.length ? renderHonorPills(personalHonors, 'badge-blue') : '<div class="player-honor-empty">暂无个人荣誉</div>'}
                  </div>
                </div>`
              : `<p style="margin:0;color:var(--text-muted);font-size:14px;">${st.honors_count > 0 ? `累计荣誉 ${st.honors_count} 项` : '暂无登记荣誉记录'}</p>`
          }
        </article>

        <article class="detail-card" style="margin-bottom:20px;">
          <h2 style="margin:0 0 14px;font-size:19px;color:var(--xjtu-blue-dark);">进球记录（${st.goals || 0}/${st.penalty_goals || 0}）</h2>
          ${
            goalArchives.length
              ? `<div style="display:flex;flex-direction:column;gap:10px;">
                  ${goalArchives
                    .map(
                      (ga) => `
                    <details class="term-accordion player-goal-acc">
                      <summary>
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0;">
                          ${ga.academic_year ? `<span class="badge badge-blue">${escapeHtml(ga.academic_year)}</span>` : ''}
                          <span>${escapeHtml(ga.archive_title)}</span>
                          ${ga.team_name ? `<span class="player-team-chip is-college" style="padding:2px 8px 2px 4px;"><img src="${escapeHtml(ga.team_logo || '/assets/logo-default.svg')}" alt="" class="player-inline-team-logo" loading="lazy"><span class="team-name-text">${escapeHtml(ga.team_name)}</span></span>` : ''}
                        </div>
                        <div style="display:flex;align-items:center;gap:10px;flex-shrink:0;">
                          <span class="badge badge-gold" style="font-size:12.5px;">⚽ ${ga.total_goals || 0}/${ga.penalty_goals || 0}</span>
                          <span class="term-accordion-arrow">▼</span>
                        </div>
                      </summary>
                      <div class="term-accordion-body">
                        <div style="display:flex;flex-direction:column;gap:8px;">
                          ${(ga.matches || [])
                            .map(
                              (gm) => `
                            <a href="#/matches/${gm.match_id}" class="player-goal-match-row">
                              <div class="player-goal-match-info">
                                ${gm.round_name ? `<span class="badge ${getRoundBadgeClass(gm.round_name)}" style="font-size:11px;">${escapeHtml(gm.round_name)}</span>` : ''}
                                <strong class="team-name-text">${escapeHtml(gm.home_team_name)} ${gm.home_score}:${gm.away_score} ${escapeHtml(gm.away_team_name)}</strong>
                                ${gm.match_time ? `<span style="font-size:12px;color:var(--text-muted);">${escapeHtml(gm.match_time)}</span>` : ''}
                              </div>
                              <div class="player-goal-match-right">
                                <span style="font-size:12px;color:var(--text-muted);">${(gm.goal_details || []).map((d) => `${escapeHtml(d.minute_label)}${d.is_penalty ? '(点)' : ''}`).join('、')}</span>
                                <span class="badge badge-green">${gm.goals_count || 0}/${gm.penalty_count || 0}</span>
                              </div>
                            </a>
                          `
                            )
                            .join('')}
                        </div>
                        <div style="margin-top:10px;text-align:right;">
                          <a href="#/archives/${ga.archive_id}" style="font-size:12.5px;font-weight:700;">查看本届赛事详情 →</a>
                        </div>
                      </div>
                    </details>
                  `
                    )
                    .join('')}
                </div>`
              : '<p style="margin:0;color:var(--text-muted);font-size:14px;">暂无已绑定的赛事进球记录</p>'
          }
        </article>

        ${
          p.rosters && p.rosters.length
            ? `<article class="detail-card">
                <h2 style="margin:0 0 14px;font-size:19px;color:var(--xjtu-blue-dark);">参赛记录</h2>
                <div style="display:flex;flex-direction:column;gap:8px;">
                  ${p.rosters
                    .map(
                      (r) => `
                    <a href="#/archives/${r.archive_id}" class="player-roster-history-row">
                      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                        <span class="badge badge-blue">${escapeHtml(r.academic_year)}</span>
                        <strong>${escapeHtml(r.archive_title)}</strong>
                      </div>
                      <div class="player-roster-history-right">
                        <span class="badge badge-gray" style="font-weight:700;">出场 ${r.appearances || 0} / 首发 ${r.starts || 0}</span>
                        <span style="font-size:13px;color:var(--text-secondary);display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;">代表 <img src="${escapeHtml(r.team_logo || '/assets/logo-default.svg')}" alt="" class="player-inline-team-logo" loading="lazy"><span class="team-name-text" style="font-weight:700;">${escapeHtml(r.team_name)}</span>${r.jersey_number ? renderJerseyBadge(r.jersey_number, true) : ''}${renderPlayerRoleBadges({ isCaptain: r.is_captain, isGoalkeeper: r.is_goalkeeper })}</span>
                      </div>
                    </a>
                  `
                    )
                    .join('')}
                </div>
              </article>`
            : ''
        }
      </div>
    `;

    const careerPosterBtn = document.getElementById('genPlayerCareerPosterBtn');
    if (careerPosterBtn && global.PosterGenerator && typeof global.PosterGenerator.openPlayerCareerPoster === 'function') {
      careerPosterBtn.addEventListener('click', () => {
        global.PosterGenerator.openPlayerCareerPoster(p);
      });
    }

    const sharePlayerBtn = document.getElementById('copyPlayerShareBtn');
    if (sharePlayerBtn) {
      sharePlayerBtn.addEventListener('click', async () => {
        const url = `${global.location.origin}/share/players/${p.id}`;
        const ok = await global.AppApi.copyText(url);
        global.AppApi.showToast(ok ? '已复制分享链接' : '复制失败，请手动复制地址栏', ok ? 'success' : 'warning');
      });
    }
  }

  /* ---------- 8. 跨赛事「比赛日历」页（无闪烁局部更新 + 导出 .ics 导入手机日历） ---------- */
  let calCacheKey = '';
  let calCacheItems = [];

  function shiftMonthStr(ym, delta) {
    const m = String(ym || '').match(/^(\d{4})-(\d{2})$/);
    const now = new Date();
    let y = m ? parseInt(m[1], 10) : now.getFullYear();
    let mo = m ? parseInt(m[2], 10) - 1 : now.getMonth();
    const d = new Date(y, mo + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  function formatCalDayHeader(dateStr) {
    if (!dateStr) return '待定日期';
    const todayStr = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const weekNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    const parts = dateStr.split('-').map((n) => parseInt(n, 10));
    const dt = new Date(parts[0], parts[1] - 1, parts[2]);
    const wk = Number.isNaN(dt.getTime()) ? '' : weekNames[dt.getDay()];
    const tag = dateStr === todayStr ? ' · 今天' : dateStr === tomorrow ? ' · 明天' : '';
    return `${dateStr} ${wk}${tag}`;
  }

  function buildCalListHtml(items, activeDay) {
    const visibleItems = activeDay ? items.filter((m) => m.date_str === activeDay) : items;
    const byDate = new Map();
    visibleItems.forEach((m) => {
      const key = m.date_str || '待定';
      if (!byDate.has(key)) byDate.set(key, []);
      byDate.get(key).push(m);
    });
    const groupsHtml = Array.from(byDate.entries())
      .map(
        ([dStr, list]) => `
        <div class="cal-day-group">
          <div class="cal-day-group-head">${escapeHtml(formatCalDayHeader(dStr === '待定' ? '' : dStr))} <span class="badge badge-gray">${list.length} 场</span></div>
          <div class="cal-match-list">
            ${list
              .map((m) => {
                const isComp = m.status === 'completed';
                const hasPen =
                  isComp &&
                  m.home_penalty_score !== null &&
                  m.home_penalty_score !== undefined &&
                  m.away_penalty_score !== null &&
                  m.away_penalty_score !== undefined;
                const clockMatch = String(m.match_time || '').match(/(\d{1,2}:\d{2})/);
                const clockStr = clockMatch ? clockMatch[1] : '';
                return `
                  <div class="cal-match-card">
                    <a href="#/matches/${m.id}" class="cal-match-main">
                      <div class="cal-match-top">
                        <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                          <span style="font-weight:800;color:var(--xjtu-blue);">${escapeHtml(m.archive_title || '协会赛事')}</span>
                          ${m.round_name ? `<span class="badge ${getRoundBadgeClass(m.round_name)}">${escapeHtml(m.round_name)}</span>` : ''}
                          ${!isComp ? '<span class="badge badge-green">未开始</span>' : ''}
                        </div>
                        <div style="font-size:12.5px;color:var(--text-muted);display:flex;gap:10px;flex-wrap:wrap;">
                          ${clockStr ? `<strong>${escapeHtml(clockStr)}</strong>` : ''}
                          ${m.venue ? `<span>${escapeHtml(m.venue)}</span>` : ''}
                        </div>
                      </div>
                      <div class="match-card-main" style="padding:10px 0 4px;">
                        <div class="match-team-side home">
                          <span class="team-name-text">${escapeHtml(m.home_team_name)}</span>
                          <img src="${escapeHtml(m.home_team_logo || '/assets/logo-default.svg')}" alt="" class="match-team-logo" loading="lazy">
                        </div>
                        <div class="match-score-box">
                          ${
                            isComp
                              ? `<div class="match-score-num">${m.home_score ?? 0} : ${m.away_score ?? 0}</div>
                                 ${hasPen ? `<div class="match-score-pen">点球 ${m.home_penalty_score}:${m.away_penalty_score}</div>` : ''}`
                              : '<div class="match-score-vs">VS</div>'
                          }
                        </div>
                        <div class="match-team-side">
                          <img src="${escapeHtml(m.away_team_logo || '/assets/logo-default.svg')}" alt="" class="match-team-logo" loading="lazy">
                          <span class="team-name-text">${escapeHtml(m.away_team_name)}</span>
                        </div>
                      </div>
                    </a>
                    ${
                      !isComp
                        ? `<div class="cal-match-actions">
                            <a href="/api/public/matches/${m.id}/calendar.ics" class="btn btn-outline btn-sm">加入日历 (.ics)</a>
                          </div>`
                        : ''
                    }
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>
      `
      )
      .join('');
    return (
      groupsHtml ||
      '<div class="card empty-state"><div class="empty-state-title">该条件下暂无比赛安排</div><p style="margin:0;font-size:13px;">可切换月份、场地或查看「全部月份」</p></div>'
    );
  }

  function buildCalGridHtml(activeMonth, items, activeDay) {
    if (activeMonth === 'all' || !/^\d{4}-\d{2}$/.test(activeMonth)) return '';
    const [yy, mm] = activeMonth.split('-').map((n) => parseInt(n, 10));
    const firstDay = new Date(yy, mm - 1, 1);
    const startDow = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(yy, mm, 0).getDate();
    const countByDate = new Map();
    items.forEach((m) => {
      if (m.date_str) countByDate.set(m.date_str, (countByDate.get(m.date_str) || 0) + 1);
    });
    const todayStr = new Date().toISOString().slice(0, 10);
    const cells = [];
    for (let i = 0; i < startDow; i++) cells.push('<div class="cal-cell is-pad"></div>');
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = `${yy}-${String(mm).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const cnt = countByDate.get(ds) || 0;
      const isToday = ds === todayStr;
      const isSel = activeDay === ds;
      cells.push(`
        <button type="button" class="cal-cell ${cnt > 0 ? 'has-match' : ''} ${isToday ? 'is-today' : ''} ${isSel ? 'is-selected' : ''}" data-cal-day="${ds}" ${cnt > 0 ? '' : 'disabled'}>
          <span class="cal-day-num">${d}</span>
          ${cnt > 0 ? `<span class="cal-day-dot">${cnt} 场</span>` : ''}
        </button>
      `);
    }
    return `
      <div class="detail-card cal-grid-card">
        <div class="cal-weekdays">
          <span>周一</span><span>周二</span><span>周三</span><span>周四</span><span>周五</span><span>周六</span><span>周日</span>
        </div>
        <div class="cal-days-grid">${cells.join('')}</div>
      </div>
    `;
  }

  async function renderCalendarPage(mainEl, calFilter, onReload) {
    const activeMonth = calFilter.month || new Date().toISOString().slice(0, 7);
    const activeVenue = calFilter.venue || '全部';
    const activeStatus = calFilter.status || 'all';
    const activeDay = calFilter.day || '';
    const presets = ['全部', '兴庆校区-东南足球场', '兴庆校区-西南足球场', '创新港校区-1号巨构东侧足球场', '其他'];

    const existingListMount = document.getElementById('calListMount');
    if (!existingListMount) {
      mainEl.innerHTML = `
        <div class="page-banner">
          <div class="container" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
            <h1>赛程日历</h1>
            <a href="#/archives" class="btn btn-outline btn-sm" style="background:rgba(255,255,255,.14);color:#fff;border-color:rgba(255,255,255,.35);">← 返回赛事中心</a>
          </div>
        </div>

        <div class="container">
          <div class="filter-toolbar" style="flex-direction:column;align-items:stretch;gap:12px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <button type="button" class="btn btn-outline btn-sm" id="calPrevMonthBtn">‹ 上月</button>
                <strong id="calMonthLabel" style="font-size:16px;min-width:108px;text-align:center;color:var(--xjtu-blue-dark);"></strong>
                <button type="button" class="btn btn-outline btn-sm" id="calNextMonthBtn">下月 ›</button>
                <button type="button" class="btn btn-ghost btn-sm" id="calThisMonthBtn">本月</button>
                <button type="button" class="btn btn-outline btn-sm" id="calAllMonthsBtn">全部月份</button>
              </div>
              <div class="filter-pills" id="calStatusPills">
                ${[
                  { k: 'all', l: '全部' },
                  { k: 'scheduled', l: '未开始' },
                  { k: 'completed', l: '已完赛' },
                ]
                  .map((st) => `<button type="button" class="filter-pill" data-cal-status="${st.k}">${st.l}</button>`)
                  .join('')}
              </div>
            </div>

            <div class="filter-pills" id="calVenuePills">
              <span style="font-size:13px;font-weight:700;color:var(--text-muted);">场地：</span>
              ${presets
                .map((v) => `<button type="button" class="filter-pill" data-cal-venue="${escapeHtml(v)}">${v === '全部' ? '全部场地' : escapeHtml(v)}</button>`)
                .join('')}
              <button type="button" class="btn btn-ghost btn-sm hidden" id="calClearDayBtn"></button>
            </div>
          </div>

          <div id="calGridMount"></div>
          <div id="calListMount" style="margin-top:16px;"><div class="loading-box">正在加载比赛日历...</div></div>
        </div>
      `;

      document.getElementById('calPrevMonthBtn').addEventListener('click', () => {
        const curM = calFilter.month || new Date().toISOString().slice(0, 7);
        calFilter.month = shiftMonthStr(curM === 'all' ? new Date().toISOString().slice(0, 7) : curM, -1);
        calFilter.day = '';
        onReload();
      });
      document.getElementById('calNextMonthBtn').addEventListener('click', () => {
        const curM = calFilter.month || new Date().toISOString().slice(0, 7);
        calFilter.month = shiftMonthStr(curM === 'all' ? new Date().toISOString().slice(0, 7) : curM, 1);
        calFilter.day = '';
        onReload();
      });
      document.getElementById('calThisMonthBtn').addEventListener('click', () => {
        calFilter.month = new Date().toISOString().slice(0, 7);
        calFilter.day = '';
        onReload();
      });
      document.getElementById('calAllMonthsBtn').addEventListener('click', () => {
        calFilter.month = calFilter.month === 'all' ? new Date().toISOString().slice(0, 7) : 'all';
        calFilter.day = '';
        onReload();
      });
      document.getElementById('calClearDayBtn').addEventListener('click', () => {
        calFilter.day = '';
        onReload();
      });
      document.getElementById('calStatusPills').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-cal-status]');
        if (!btn) return;
        calFilter.status = btn.getAttribute('data-cal-status');
        calFilter.day = '';
        onReload();
      });
      document.getElementById('calVenuePills').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-cal-venue]');
        if (!btn) return;
        calFilter.venue = btn.getAttribute('data-cal-venue');
        calFilter.day = '';
        onReload();
      });
      document.getElementById('calGridMount').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-cal-day]');
        if (!btn || btn.disabled) return;
        const d = btn.getAttribute('data-cal-day');
        calFilter.day = calFilter.day === d ? '' : d;
        onReload();
      });
    }

    // 同步顶部筛选栏高亮状态（零重建，无闪烁）
    const monthLbl = document.getElementById('calMonthLabel');
    if (monthLbl) monthLbl.textContent = activeMonth === 'all' ? '全部月份' : activeMonth;
    const allBtn = document.getElementById('calAllMonthsBtn');
    if (allBtn) {
      allBtn.classList.toggle('btn-primary', activeMonth === 'all');
      allBtn.classList.toggle('btn-outline', activeMonth !== 'all');
    }
    mainEl.querySelectorAll('[data-cal-status]').forEach((el) => {
      el.classList.toggle('active', el.getAttribute('data-cal-status') === activeStatus);
    });
    mainEl.querySelectorAll('[data-cal-venue]').forEach((el) => {
      el.classList.toggle('active', el.getAttribute('data-cal-venue') === activeVenue);
    });
    const clearDayBtn = document.getElementById('calClearDayBtn');
    if (clearDayBtn) {
      clearDayBtn.classList.toggle('hidden', !activeDay);
      if (activeDay) clearDayBtn.textContent = `清除日期筛选（${activeDay}）`;
    }

    const params = new URLSearchParams();
    if (activeMonth && activeMonth !== 'all') params.set('month', activeMonth);
    if (activeVenue && activeVenue !== '全部') params.set('venue', activeVenue);
    if (activeStatus && activeStatus !== 'all') params.set('status', activeStatus);
    const queryKey = params.toString();

    const gridMount = document.getElementById('calGridMount');
    const listMount = document.getElementById('calListMount');

    // 同月内点选具体日期时直接复用当前缓存，0ms 无闪烁切换
    if (existingListMount && queryKey === calCacheKey) {
      if (gridMount) {
        gridMount.querySelectorAll('[data-cal-day]').forEach((cell) => {
          cell.classList.toggle('is-selected', cell.getAttribute('data-cal-day') === activeDay);
        });
      }
      if (listMount) {
        listMount.innerHTML = buildCalListHtml(calCacheItems, activeDay);
      }
      return;
    }

    if (existingListMount && listMount) {
      listMount.classList.add('soft-loading');
    }

    const data = await apiFetch(`/api/public/calendar?${queryKey}`);
    const items = Array.isArray(data.items) ? data.items : [];
    calCacheKey = queryKey;
    calCacheItems = items;

    if (gridMount) gridMount.innerHTML = buildCalGridHtml(activeMonth, items, activeDay);
    if (listMount) {
      listMount.classList.remove('soft-loading');
      listMount.innerHTML = buildCalListHtml(items, activeDay);
    }
  }

  /* ==================== 8. 裁判员中心（一级页面展示照片、姓名、级别和状态；二级档案页精细化统计与时间倒序执裁记录） ==================== */
  function renderRefereeSimpleCard(r) {
    const isInactive = r.status === '离任';
    return `
      <a href="#/referees/${r.id}" class="referee-simple-card">
        <img src="${escapeHtml(r.photo_url || '/assets/player-default.svg')}" alt="${escapeHtml(r.name)}" class="referee-simple-photo" loading="lazy">
        <div class="referee-simple-name player-name-text">${escapeHtml(r.name)}</div>
        <div class="referee-simple-badges">
          <span class="badge badge-blue">${escapeHtml(r.level || '校级裁判')}</span>
          <span class="badge ${isInactive ? 'badge-gray' : 'badge-green'}">${escapeHtml(r.status || '在任')}</span>
        </div>
      </a>
    `;
  }

  const REFEREE_LEVEL_RANK = {
    国家级裁判: 1,
    国家一级裁判: 2,
    国家二级裁判: 3,
    国家三级裁判: 4,
    校级裁判: 5,
    实习裁判: 6,
  };
  const refereePinyinCompare =
    typeof Intl !== 'undefined' && Intl.Collator
      ? new Intl.Collator('zh-Hans-CN-u-co-pinyin', { sensitivity: 'base' }).compare
      : (a, b) => String(a).localeCompare(String(b), 'zh-CN');

  function compareRefereesByLevelAndPinyin(a, b) {
    const ra = REFEREE_LEVEL_RANK[String((a && a.level) || '').trim()] || 9;
    const rb = REFEREE_LEVEL_RANK[String((b && b.level) || '').trim()] || 9;
    if (ra !== rb) return ra - rb;
    const cmp = refereePinyinCompare(String((a && a.name) || ''), String((b && b.name) || ''));
    if (cmp !== 0) return cmp;
    return Number((a && a.id) || 0) - Number((b && b.id) || 0);
  }

  async function renderRefereesPage(mainEl, filterState, onReload) {
    const activeLevel = filterState.level || '全部';
    const q = filterState.q || '';
    const showInactive = Boolean(filterState.showInactive);

    const params = new URLSearchParams();
    if (activeLevel && activeLevel !== '全部') params.set('level', activeLevel);
    if (q) params.set('q', q);
    if (showInactive) params.set('include_inactive', '1');

    const existingMount = document.getElementById('refereesGridMount');
    if (existingMount) {
      existingMount.classList.add('soft-loading');
    } else {
      mainEl.innerHTML = '<div class="loading-box">正在加载裁判员信息...</div>';
    }

    const data = await apiFetch(`/api/public/referees${params.toString() ? `?${params.toString()}` : ''}`);
    const items = [...(Array.isArray(data.items) ? data.items : [])].sort(compareRefereesByLevelAndPinyin);
    const levels = Array.isArray(data.levels) ? data.levels : [];

    const gridHtml = items.length
      ? `<div class="referee-list-grid">${items.map(renderRefereeSimpleCard).join('')}</div>`
      : '<div class="card empty-state"><div class="empty-state-title">暂无符合条件的裁判员记录</div></div>';

    if (existingMount) {
      existingMount.classList.remove('soft-loading');
      existingMount.innerHTML = gridHtml;
      const chk = document.getElementById('refereeShowInactiveChk');
      if (chk) chk.checked = showInactive;
      return;
    }

    mainEl.innerHTML = `
      <div class="page-banner">
        <div class="container">
          <h1>裁判员</h1>
        </div>
      </div>

      <div class="container">
        <form class="filter-toolbar" id="refereeFilterForm">
          <select class="form-select" id="refereeLevelFilter" style="width:160px;">
            <option value="全部" ${activeLevel === '全部' ? 'selected' : ''}>全部级别</option>
            ${levels
              .map(
                (lv) =>
                  `<option value="${escapeHtml(lv)}" ${activeLevel === lv ? 'selected' : ''}>${escapeHtml(lv)}</option>`
              )
              .join('')}
          </select>
          <label class="checkbox-inline player-retired-toggle">
            <input type="checkbox" id="refereeShowInactiveChk" ${showInactive ? 'checked' : ''}>
            <span>显示离任裁判员</span>
          </label>
          <input type="search" class="form-input" id="refereeSearchInput" value="${escapeHtml(q)}" placeholder="搜索裁判员姓名或级别..." style="flex:1;min-width:180px;">
          <button type="submit" class="btn btn-primary btn-sm">筛选</button>
        </form>

        <div id="refereesGridMount">${gridHtml}</div>
      </div>
    `;

    const applyFilter = () => {
      filterState.level = document.getElementById('refereeLevelFilter').value;
      filterState.showInactive = document.getElementById('refereeShowInactiveChk').checked;
      filterState.q = document.getElementById('refereeSearchInput').value.trim();
      onReload();
    };
    document.getElementById('refereeLevelFilter').addEventListener('change', applyFilter);
    document.getElementById('refereeShowInactiveChk').addEventListener('change', applyFilter);
    document.getElementById('refereeFilterForm').addEventListener('submit', (e) => {
      e.preventDefault();
      applyFilter();
    });
  }

  async function renderRefereeDetailPage(mainEl, refereeId, returnInfo = null) {
    mainEl.innerHTML = '<div class="loading-box">正在加载裁判员档案...</div>';
    const data = await apiFetch(`/api/public/referees/${refereeId}`);
    const r = data.item;
    const st = r.stats || {};
    const tournaments = Array.isArray(r.tournaments) ? r.tournaments : [];
    const matches = Array.isArray(r.matches) ? r.matches : [];
    const backHref = (returnInfo && returnInfo.href) || '#/referees';
    const backLabel = (returnInfo && returnInfo.label) || '← 返回裁判员列表';

    const initSlice = matches.slice(0, INITIAL_MATCHES_VISIBLE);
    const remainCount = matches.length - initSlice.length;

    const assistantSub =
      (st.assistant_1_count || 0) > 0 || (st.assistant_2_count || 0) > 0
        ? `一助 ${st.assistant_1_count || 0} · 二助 ${st.assistant_2_count || 0}`
        : '';

    mainEl.innerHTML = `
      <div class="container detail-container">
        <div class="detail-breadcrumb">
          <a href="${escapeHtml(backHref)}" class="btn btn-outline btn-sm">${escapeHtml(backLabel)}</a>
          <button type="button" class="btn btn-ghost btn-sm" id="copyRefereeShareBtn">复制本页分享链接</button>
        </div>

        <div class="player-hero-card">
          <img src="${escapeHtml(r.photo_url || '/assets/player-default.svg')}" alt="${escapeHtml(r.name)}" class="player-hero-photo">
          <div style="flex:1;min-width:220px;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
              <span class="badge badge-blue">${escapeHtml(r.level || '校级裁判')}</span>
              <span class="badge ${r.status === '离任' ? 'badge-gray' : 'badge-green'}">${escapeHtml(r.status || '在任')}</span>
            </div>
            <h1 class="player-name-text" style="margin:0 0 8px;font-size:26px;font-weight:900;">${escapeHtml(r.name)}</h1>
            ${r.notes ? `<p style="margin:0;font-size:14px;color:var(--text-secondary);line-height:1.7;white-space:pre-line;">${escapeHtml(r.notes)}</p>` : ''}
          </div>
        </div>

        <div class="football-stat-grid referee-stat-grid" style="margin-bottom:20px;">
          <div class="football-stat-box">
            <div class="football-stat-val">${st.total_count || 0}</div>
            <div class="football-stat-label">总执裁</div>
          </div>
          <div class="football-stat-box" style="border-top-color:#d97706;">
            <div class="football-stat-val" style="color:#b45309;">${st.main_count || 0}</div>
            <div class="football-stat-label">主裁判</div>
          </div>
          <div class="football-stat-box" style="border-top-color:#15803d;">
            <div class="football-stat-val" style="color:#15803d;">${st.assistant_count || 0}</div>
            <div class="football-stat-label">助理裁判${assistantSub ? `<div class="referee-stat-sub">${escapeHtml(assistantSub)}</div>` : ''}</div>
          </div>
          <div class="football-stat-box">
            <div class="football-stat-val">${st.fourth_count || 0}</div>
            <div class="football-stat-label">第四官员</div>
          </div>
          <div class="football-stat-box" style="border-top-color:#64748b;">
            <div class="football-stat-val">${st.tournaments_count || 0}</div>
            <div class="football-stat-label">执裁赛事</div>
          </div>
        </div>

        ${
          (st.main_completed_count || 0) > 0
            ? `
              <article class="detail-card" style="margin-bottom:20px;">
                <h2 style="margin:0 0 12px;font-size:18px;color:var(--xjtu-blue-dark);">主裁出牌统计</h2>
                <div class="referee-cards-bar">
                  <div class="referee-card-metric">
                    <span class="referee-card-swatch is-yellow"></span>
                    <div>
                      <div class="referee-card-num">${st.yellow_cards_issued || 0}</div>
                      <div class="referee-card-lbl">黄牌</div>
                    </div>
                  </div>
                  <div class="referee-card-metric">
                    <span class="referee-card-swatch is-2yr"></span>
                    <div>
                      <div class="referee-card-num">${st.second_yellow_red_issued || 0}</div>
                      <div class="referee-card-lbl">双黄变一红</div>
                    </div>
                  </div>
                  <div class="referee-card-metric">
                    <span class="referee-card-swatch is-red"></span>
                    <div>
                      <div class="referee-card-num">${st.red_cards_issued || 0}</div>
                      <div class="referee-card-lbl">直接红牌</div>
                    </div>
                  </div>
                  <div class="referee-card-metric">
                    <div>
                      <div class="referee-card-num" style="color:var(--xjtu-blue);">${Number(st.avg_cards_per_match || 0).toFixed(2)}</div>
                      <div class="referee-card-lbl">场均出牌</div>
                    </div>
                  </div>
                </div>
              </article>
            `
            : ''
        }

        ${
          tournaments.length
            ? `
              <article class="detail-card" style="margin-bottom:20px;">
                <h2 style="margin:0 0 14px;font-size:18px;color:var(--xjtu-blue-dark);">历届参与赛事（${tournaments.length} 届）</h2>
                <div class="referee-tour-grid">
                  ${tournaments
                    .map(
                      (tr) => `
                    <a href="#/archives/${tr.archive_id}" class="referee-tour-card">
                      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
                        ${renderArchiveStatusBadge(tr.event_status || '已结束')}
                        <span class="badge badge-blue">${escapeHtml(tr.academic_year || '')}</span>
                      </div>
                      <div class="referee-tour-title">${escapeHtml(tr.archive_title)}</div>
                      <div class="referee-tour-meta">
                        <span style="font-weight:700;">执裁 ${tr.matches_count} 场</span>
                        <span>${escapeHtml((tr.roles || []).join('、'))}</span>
                      </div>
                    </a>
                  `
                    )
                    .join('')}
                </div>
              </article>
            `
            : ''
        }

        <article class="detail-card">
          <h2 style="margin:0 0 14px;font-size:19px;color:var(--xjtu-blue-dark);">执裁记录（${matches.length} 场）</h2>
          ${
            matches.length
              ? `
                <div class="match-card-list" id="refMatchListMount">
                  ${initSlice.map((m) => renderMatchCard(m, true, false, m.referee_role || '')).join('')}
                </div>
                ${
                  remainCount > 0
                    ? `<div id="refMatchesMoreWrap" style="margin-top:14px;text-align:center;">
                        <button type="button" class="btn btn-outline btn-sm" id="loadMoreRefMatchesBtn">查看更多（还有 ${remainCount} 场）</button>
                      </div>`
                    : ''
                }
              `
              : '<p style="margin:0;color:var(--text-muted);font-size:14px;">暂无执裁场次记录</p>'
          }
        </article>
      </div>
    `;

    const shareBtn = document.getElementById('copyRefereeShareBtn');
    if (shareBtn) {
      shareBtn.addEventListener('click', async () => {
        const url = `${global.location.origin}/share/referees/${r.id}`;
        try {
          await navigator.clipboard.writeText(url);
          showToast('分享链接已复制，可直接发送至微信或 QQ', 'success');
        } catch (_) {
          window.prompt('复制以下链接分享：', url);
        }
      });
    }

    const moreBtn = document.getElementById('loadMoreRefMatchesBtn');
    const listMount = document.getElementById('refMatchListMount');
    const moreWrap = document.getElementById('refMatchesMoreWrap');
    if (moreBtn && listMount && matches.length > INITIAL_MATCHES_VISIBLE) {
      let shown = INITIAL_MATCHES_VISIBLE;
      moreBtn.addEventListener('click', () => {
        const nextSlice = matches.slice(shown, shown + LOAD_MORE_MATCHES_STEP);
        if (nextSlice.length) {
          listMount.insertAdjacentHTML(
            'beforeend',
            nextSlice.map((m) => renderMatchCard(m, true, false, m.referee_role || '')).join('')
          );
          shown += nextSlice.length;
        }
        const remain = matches.length - shown;
        if (remain > 0) {
          moreBtn.textContent = `查看更多（还有 ${remain} 场）`;
        } else if (moreWrap) {
          moreWrap.innerHTML = `<span style="font-size:12.5px;color:var(--text-muted);">已展示全部 ${matches.length} 场执裁记录</span>`;
        }
      });
    }
  }

  global._SiteFootballRoster = {
    renderTeamsPage,
    renderTeamDetailPage,
    renderTeamHonorsPage,
    renderPlayerCard,
    renderPlayersPage,
    renderPlayerDetailPage,
    renderRefereeSimpleCard,
    renderRefereesPage,
    renderRefereeDetailPage,
    renderCalendarPage,
  };
})(window);
