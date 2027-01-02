/* =========================================================
   交大足协管理后台 - 赛事竞赛中心（赛程、球队报名、名单、签表与比赛编辑）
   ========================================================= */
(function (global) {
  const { apiFetch, escapeHtml, showToast, uploadImageWithCompress } = global.AppApi;
  const shared = global._AdminFootballShared;
  const getCtx = () => shared.getCtx();
  const {
    renderPlayerRoleBadges,
    playerBelongsToTeam,
    renderJerseyBadge,
    getAdminRoundBadgeClass,
    compareAdminReferees,
    buildKnockoutBracketSchema,
    compareAdminGroupNames,
    groupAdminMatchesStructured,
  } = shared;
  const {
    openMatchBoardPosterModal,
    openAutoScheduleMatchesModal,
    openMatchLineupModal,
    openMatchEventsModal,
    openBatchImportMatchesModal,
  } = global._AdminFootballTools;

  async function renderArchiveCompetitionPanel(archiveId, activeSub = 'matches', expandedTeamIds = new Set()) {
    const [compData, teamsRes, playersRes] = await Promise.all([
      apiFetch(`/api/admin/archives/${archiveId}/competition`),
      apiFetch('/api/admin/teams'),
      apiFetch('/api/admin/players'),
    ]);

    const archive = compData.archive;
    const enrolledTeams = Array.isArray(compData.teams) ? compData.teams : [];
    const matches = Array.isArray(compData.matches) ? compData.matches : [];
    const refereesList = Array.isArray(compData.referees) ? compData.referees : [];
    const discipline = compData.discipline && typeof compData.discipline === 'object' ? compData.discipline : null;
    const knockout = compData.knockout || {
      enabled: false,
      format: 'single',
      team_count: 8,
      has_third_place: true,
      raw_slots: {},
    };
    const allTeams = Array.isArray(teamsRes.items) ? teamsRes.items : [];
    const allPlayers = Array.isArray(playersRes.items) ? playersRes.items : [];

    const reload = (nextSub = activeSub) => renderArchiveCompetitionPanel(archiveId, nextSub, expandedTeamIds);

    let subBodyHtml = '';
    if (activeSub === 'matches') {
      const grouped = groupAdminMatchesStructured(matches, enrolledTeams);
      const renderAdminMatchesTable = (list) => `
        <div class="table-responsive">
          <table class="admin-table">
            <thead>
              <tr>
                <th style="width:66px;text-align:center;">场序</th>
                <th>轮次 / 时间 / 场地</th>
                <th style="text-align:center;">主队 vs 客队</th>
                <th style="text-align:center;">比分 / 状态</th>
                <th style="text-align:center;">赛况</th>
                <th style="text-align:center;">操作</th>
              </tr>
            </thead>
            <tbody>
              ${list
                .map((m) => {
                  const isComp = m.status === 'completed';
                  const hasPen =
                    isComp &&
                    m.home_penalty_score !== null &&
                    m.away_penalty_score !== null;
                  const hLuCnt = (m.lineups && Array.isArray(m.lineups.home) ? m.lineups.home.length : 0);
                  const aLuCnt = (m.lineups && Array.isArray(m.lineups.away) ? m.lineups.away.length : 0);
                  const luLabel = hLuCnt > 0 || aLuCnt > 0 ? `填写首发（${hLuCnt}/${aLuCnt}）` : '填写首发';
                  return `
                    <tr>
                      <td style="text-align:center;">
                        ${m.match_no ? `<span class="match-no-pill">${escapeHtml(m.match_no)}</span>` : '<span style="color:var(--text-muted);">—</span>'}
                      </td>
                      <td>
                        <div style="display:flex;gap:4px;flex-wrap:wrap;">
                          ${m.stage ? `<span class="badge badge-gray">${escapeHtml(m.stage)}</span>` : ''}
                          ${m.round_name ? `<span class="badge ${getAdminRoundBadgeClass(m.round_name)}">${escapeHtml(m.round_name)}</span>` : ''}
                        </div>
                        <div style="font-size:12.5px;color:var(--text-secondary);margin-top:3px;">${escapeHtml(m.match_time || '待定')}</div>
                        ${m.venue ? `<div style="font-size:12px;color:var(--text-muted);">${escapeHtml(m.venue)}</div>` : ''}
                        ${m.referee_name ? `<div style="font-size:11.5px;color:var(--xjtu-blue);">主裁：${escapeHtml(m.referee_name)}</div>` : ''}
                      </td>
                      <td style="text-align:center;">
                        <strong class="team-name-text">${escapeHtml(m.home_team_name)}</strong>
                        <span style="color:var(--text-muted);margin:0 6px;">vs</span>
                        <strong class="team-name-text">${escapeHtml(m.away_team_name)}</strong>
                      </td>
                      <td style="white-space:nowrap;text-align:center;">
                        ${
                          isComp
                            ? `<strong style="font-size:16px;color:var(--xjtu-blue-dark);">${m.home_score ?? 0} : ${m.away_score ?? 0}</strong>${hasPen ? `<div style="margin-top:3px;"><span style="display:inline-block;padding:1px 7px;border-radius:5px;background:#eaf3fc;border:1px solid #96bee8;color:#004e97;font-size:11.5px;font-weight:800;">点球 ${m.home_penalty_score}:${m.away_penalty_score}</span></div>` : ''}`
                            : '<span class="badge badge-gray">未开始</span>'
                        }
                      </td>
                      <td style="text-align:center;">
                        <div style="display:inline-flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;">
                          <button type="button" class="btn btn-outline btn-sm" data-match-lineup="${m.id}">${luLabel}</button>
                          ${
                            isComp
                              ? `<button type="button" class="btn btn-green btn-sm" data-match-events="${m.id}">赛况（${(m.events || []).length}）</button>`
                              : ''
                          }
                        </div>
                      </td>
                      <td style="text-align:center;">
                        <div class="table-actions">
                          <button type="button" class="btn btn-outline btn-sm" data-match-poster="${m.id}">战报图</button>
                          <button type="button" class="btn btn-outline btn-sm" data-edit-match="${m.id}">编辑</button>
                          <button type="button" class="btn btn-danger-outline btn-sm" data-del-match="${m.id}">删除</button>
                        </div>
                      </td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      `;

      let matchGroupsHtml = '';
      if (!matches.length) {
        matchGroupsHtml = '<div style="text-align:center;color:var(--text-muted);padding:36px;">暂未添加比赛赛程，点击右上角「+ 新增比赛」开始编排</div>';
      } else {
        if (grouped.knockout.length) {
          matchGroupsHtml += `
            <div style="margin-bottom:20px;">
              <div style="padding:10px 16px;background:#eef5fc;border-bottom:1px solid var(--border-color);font-size:15px;font-weight:800;color:var(--xjtu-blue-dark);">淘汰赛（${grouped.knockout.length} 场）</div>
              ${renderAdminMatchesTable(grouped.knockout)}
            </div>
          `;
        }
        if (grouped.groupSections.length) {
          const totalGrpMatches = grouped.groupSections.reduce((sum, g) => sum + g.matches.length, 0);
          matchGroupsHtml += `
            <div style="margin-bottom:20px;">
              <div style="padding:10px 16px;background:#eef5fc;border-bottom:1px solid var(--border-color);font-size:15px;font-weight:800;color:var(--xjtu-blue-dark);">小组赛（共 ${totalGrpMatches} 场）</div>
              ${grouped.groupSections
                .map(
                  (gs) => `
                <div style="border-bottom:1px solid var(--border-color);">
                  <div style="padding:8px 16px;background:#f8fbff;border-bottom:1px solid var(--border-color);font-size:13.5px;font-weight:800;color:var(--xjtu-blue);">${escapeHtml(gs.groupName)}（${gs.matches.length} 场）</div>
                  ${renderAdminMatchesTable(gs.matches)}
                </div>
              `
                )
                .join('')}
            </div>
          `;
        }
        if (grouped.other.length) {
          matchGroupsHtml += `
            <div>
              <div style="padding:10px 16px;background:#f1f5f9;border-bottom:1px solid var(--border-color);font-size:15px;font-weight:800;color:var(--text-secondary);">联赛 / 其他比赛（${grouped.other.length} 场）</div>
              ${renderAdminMatchesTable(grouped.other)}
            </div>
          `;
        }
      }

      const isArchiveOngoing = String(archive.event_status || '') === '进行中';
      const discSusp =
        isArchiveOngoing && discipline && Array.isArray(discipline.suspended)
          ? discipline.suspended.filter((s) => s.trigger_type === 'red' || /红牌|双黄/.test(s.reason || ''))
          : [];
      const discAlertHtml =
        isArchiveOngoing && discSusp.length
          ? `
            <div class="panel-card" style="margin-bottom:16px;">
              <div class="panel-header">
                <h2 class="panel-title">红牌停赛</h2>
              </div>
              <div class="panel-body" style="display:flex;flex-direction:column;gap:10px;">
                <div>
                  <strong style="font-size:13px;color:#b91c1c;display:block;margin-bottom:6px;">下轮停赛（${discSusp.length} 人）</strong>
                  <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    ${discSusp
                      .map(
                        (s) =>
                          `<span class="badge badge-red">${escapeHtml(s.team_name)} · ${s.jersey_number ? `${escapeHtml(s.jersey_number)} ` : ''}${escapeHtml(s.player_name)}（${escapeHtml(s.reason)}）</span>`
                      )
                      .join('')}
                  </div>
                </div>
              </div>
            </div>
          `
          : '';

      const completedMatchesCount = matches.filter((m) => m.status === 'completed').length;

      subBodyHtml = `
        ${discAlertHtml}
        <div class="panel-card">
          <div class="panel-header">
            <h2 class="panel-title">赛程（${matches.length} 场）</h2>
            <div class="toolbar-inline">
              <button type="button" class="btn btn-outline btn-sm" id="autoScheduleMatchesBtn">自动编排小组赛程</button>
              <button type="button" class="btn btn-green btn-sm" id="batchImportMatchesBtn">⚡ 批量快捷导入</button>
              <button type="button" class="btn btn-primary btn-sm" id="addMatchBtn">+ 新增比赛</button>
            </div>
          </div>
          <div class="match-tools-bar">
            <span class="match-tools-label">一键生成 / 导出：</span>
            <button type="button" class="btn btn-outline btn-sm" id="genSchedulePosterBtn" ${matches.length ? '' : 'disabled'}>一键生成赛程图</button>
            <button type="button" class="btn btn-outline btn-sm" id="genResultsPosterBtn" ${completedMatchesCount ? '' : 'disabled'}>一键生成赛果图</button>
            <button type="button" class="btn btn-green btn-sm" id="exportResultsXlsxBtn" ${completedMatchesCount ? '' : 'disabled'}>一键导出赛果 (.xlsx)</button>
            <button type="button" class="btn btn-outline btn-sm" id="genChampionPosterBtn" ${archive.champion ? '' : 'disabled'}>生成冠军海报</button>
          </div>
          ${matchGroupsHtml}
        </div>
      `;
    } else if (activeSub === 'bracket') {
      subBodyHtml = `
        <div class="panel-card">
          <div class="panel-header">
            <h2 class="panel-title">淘汰赛赛程图配置</h2>
            <div class="toolbar-inline">
              <button type="button" class="btn btn-outline btn-sm" id="koAutoMatchBtn">智能关联淘汰赛场次</button>
              <button type="button" class="btn btn-primary btn-sm" id="koSaveBtn">保存赛程图配置</button>
            </div>
          </div>
          <div class="panel-body">
            <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:14px 16px;background:#f8fbff;border:1px solid #d4e3f8;border-radius:var(--radius-md);margin-bottom:16px;">
              <label class="checkbox-inline" style="font-weight:700;color:var(--xjtu-blue-dark);">
                <input type="checkbox" id="koEnabledChk" ${knockout.enabled ? 'checked' : ''}> 在前台赛事页展示淘汰赛赛程图
              </label>
              <div style="display:flex;align-items:center;gap:6px;">
                <label class="form-label" for="koFormatSel" style="margin:0;white-space:nowrap;">赛制：</label>
                <select class="form-select" id="koFormatSel" style="width:140px;">
                  <option value="single" ${knockout.format !== 'double' ? 'selected' : ''}>单败淘汰</option>
                  <option value="double" ${knockout.format === 'double' ? 'selected' : ''}>双败淘汰</option>
                </select>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                <label class="form-label" for="koTeamCountSel" style="margin:0;white-space:nowrap;">晋级队数：</label>
                <select class="form-select" id="koTeamCountSel" style="width:118px;">
                  <option value="4" ${Number(knockout.team_count) === 4 ? 'selected' : ''}>4 强</option>
                  <option value="8" ${Number(knockout.team_count) === 8 || ![4, 16].includes(Number(knockout.team_count)) ? 'selected' : ''}>8 强</option>
                  <option value="16" ${Number(knockout.team_count) === 16 ? 'selected' : ''}>16 强</option>
                </select>
              </div>
              <label class="checkbox-inline ${knockout.format === 'double' ? 'hidden' : ''}" id="koThirdWrap">
                <input type="checkbox" id="koThirdChk" ${knockout.has_third_place !== false ? 'checked' : ''}> 包含三四名决赛
              </label>
            </div>
            <div id="koSlotsMount"></div>
          </div>
        </div>
      `;
    } else {
      const renderEnrolledTeamAccordion = (t) => {
        const isOpen = expandedTeamIds.has(t.team_id);
        const officials = Array.isArray(t.officials) ? t.officials : [];
        const inRosterIds = new Set(t.players.map((p) => p.player_id));
        const teamOwn = allPlayers.filter(
          (p) => !inRosterIds.has(p.id) && playerBelongsToTeam(p, t.team_id)
        );
        const activeOwn = teamOwn.filter((p) => p.career_status !== '退役');
        const retiredOwn = teamOwn.filter((p) => p.career_status === '退役');
        return `
                    <div class="admin-accordion ${isOpen ? 'is-open' : ''}" data-roster-acc="${t.team_id}">
                      <div class="admin-accordion-head" data-roster-toggle="${t.team_id}">
                        <div class="admin-accordion-title-area">
                          <span class="admin-accordion-chevron">▸</span>
                          <img src="${escapeHtml(t.logo_url || '/assets/logo-default.svg')}" alt="队徽" style="width:28px;height:28px;object-fit:contain;border-radius:5px;background:#fff;border:1px solid var(--border-color);">
                          <strong class="team-name-text" style="font-size:15px;">${escapeHtml(t.name)}</strong>
                          ${
                            t.group_name
                              ? `<span class="badge badge-blue">${escapeHtml(t.group_name)}</span>`
                              : '<span class="badge badge-gray">未分组</span>'
                          }
                          <span class="accordion-meta-count">官员 ${officials.length} 人 · 球员 ${t.players.length} 人</span>
                        </div>
                        <div class="admin-accordion-actions">
                          <button type="button" class="btn btn-outline btn-sm" data-edit-team-group="${t.team_id}" style="padding:4px 9px;">更改分组</button>
                          <button type="button" class="btn btn-green btn-sm" data-batch-add-players="${t.team_id}" style="padding:4px 9px;">+ 一键批量添加球员</button>
                          <button type="button" class="btn btn-danger-outline btn-sm" data-rm-enrolled="${t.team_id}" style="padding:4px 8px;">移除</button>
                        </div>
                      </div>
                      <div class="admin-accordion-body">
                        <div style="margin-bottom:16px;padding:12px;background:#f8fbff;border:1px solid #d4e3f8;border-radius:var(--radius-sm);">
                          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
                            <strong style="font-size:13.5px;color:var(--xjtu-blue-dark);">球队官员（${officials.length} 人）</strong>
                            <button type="button" class="btn btn-outline btn-sm" data-add-official-inner="${t.team_id}" style="padding:3px 9px;font-size:12.5px;">+ 添加球队官员</button>
                          </div>
                          ${
                            officials.length
                              ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(265px,1fr));gap:8px;">
                                  ${officials
                                    .map(
                                      (o) => `
                                    <div style="display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid var(--border-color);border-radius:var(--radius-sm);background:#ffffff;">
                                      <img src="${escapeHtml(o.photo_url || '/assets/player-default.svg')}" alt="${escapeHtml(o.name)}" style="width:40px;height:48px;object-fit:cover;border-radius:6px;border:1px solid var(--border-color);flex-shrink:0;">
                                      <div style="min-width:0;flex:1;">
                                        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                                          <span class="badge badge-blue" style="padding:1px 6px;font-size:11px;">${escapeHtml(o.role || '领队')}</span>
                                          <strong style="font-size:13.5px;color:var(--xjtu-blue-dark);">${escapeHtml(o.name)}</strong>
                                        </div>
                                        <div style="font-size:12px;color:var(--text-secondary);margin-top:4px;">
                                          联系方式：${escapeHtml(o.contact || '未填写')}
                                        </div>
                                      </div>
                                      <div style="display:flex;flex-direction:column;gap:4px;flex-shrink:0;">
                                        <button type="button" class="btn btn-outline btn-sm" data-edit-official="${t.team_id}:${o.id}" style="padding:2px 7px;font-size:11.5px;">编辑</button>
                                        <button type="button" class="btn btn-danger-outline btn-sm" data-del-official="${o.id}" style="padding:2px 7px;font-size:11.5px;">删除</button>
                                      </div>
                                    </div>
                                  `
                                    )
                                    .join('')}
                                </div>`
                              : '<div style="font-size:12.5px;color:var(--text-muted);">暂无球队官员</div>'
                          }
                        </div>

                        <div style="font-size:13.5px;font-weight:700;color:var(--xjtu-blue-dark);margin-bottom:8px;">参赛球员名单（${t.players.length} 人）</div>
                        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px;">
                          <select class="form-select" data-add-rp-select="${t.team_id}" style="width:260px;">
                            <option value="">单选本队球员加入名单...</option>
                            ${activeOwn
                              .map(
                                (p) =>
                                  `<option value="${p.id}">[现役] ${p.jersey_number ? `${escapeHtml(p.jersey_number)} ` : ''}${escapeHtml(p.name)}${p.is_special_athlete ? ' [T]' : ''}${p.class_name ? ` (${escapeHtml(p.class_name)})` : ''}</option>`
                              )
                              .join('')}
                            ${retiredOwn
                              .map(
                                (p) =>
                                  `<option value="${p.id}">[退役] ${p.jersey_number ? `${escapeHtml(p.jersey_number)} ` : ''}${escapeHtml(p.name)}${p.is_special_athlete ? ' [T]' : ''}</option>`
                              )
                              .join('')}
                          </select>
                          <input type="text" class="form-input" data-add-rp-num="${t.team_id}" placeholder="本届号码" style="width:110px;">
                          <button type="button" class="btn btn-primary btn-sm" data-add-rp-btn="${t.team_id}">+ 加入</button>
                        </div>

                        ${
                          t.players.length
                            ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:8px;">
                                ${t.players
                                  .map(
                                    (rp) => `
                                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border:1px solid var(--border-color);border-radius:var(--radius-sm);background:#fafcff;">
                                    <div style="min-width:0;flex:1;">
                                      <div style="font-weight:700;font-size:13.5px;display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                                        ${renderJerseyBadge(rp.jersey_number, true)}
                                        <span class="player-name-text">${escapeHtml(rp.player_name)}</span>
                                        ${renderPlayerRoleBadges({ isSpecial: rp.is_special_athlete, isCaptain: rp.is_captain, isGoalkeeper: rp.is_goalkeeper })}
                                      </div>
                                      <div style="font-size:11.5px;color:var(--text-muted);">${escapeHtml(rp.class_name || '') || '参赛球员'}</div>
                                    </div>
                                    <div style="display:flex;align-items:center;gap:4px;flex-shrink:0;">
                                      <button type="button" class="roster-role-toggle is-captain${rp.is_captain ? ' is-active' : ''}" data-toggle-captain="${rp.id}" data-cur-cap="${rp.is_captain ? '1' : '0'}" data-cur-gk="${rp.is_goalkeeper ? '1' : '0'}" title="${rp.is_captain ? '取消队长' : '设为队长'}">C</button>
                                      <button type="button" class="roster-role-toggle is-gk${rp.is_goalkeeper ? ' is-active' : ''}" data-toggle-gk="${rp.id}" data-cur-cap="${rp.is_captain ? '1' : '0'}" data-cur-gk="${rp.is_goalkeeper ? '1' : '0'}" title="${rp.is_goalkeeper ? '取消守门员' : '设为守门员'}">GK</button>
                                      <button type="button" class="btn btn-danger-outline btn-sm" data-del-roster="${rp.id}" style="padding:2px 7px;font-size:12px;">移出</button>
                                    </div>
                                  </div>
                                `
                                  )
                                  .join('')}
                              </div>`
                            : '<div style="font-size:13px;color:var(--text-muted);">暂无参赛球员</div>'
                        }
                      </div>
                    </div>
                  `;
      };

      const hasTeamGroups = enrolledTeams.some((t) => String(t.group_name || '').trim() !== '');
      let enrolledTeamsListHtml = '';
      if (!enrolledTeams.length) {
        enrolledTeamsListHtml = '<div class="empty-state"><div class="empty-state-title">暂未添加参赛球队</div></div>';
      } else if (hasTeamGroups) {
        const gTeamsMap = new Map();
        enrolledTeams.forEach((t) => {
          const gKey = String(t.group_name || '').trim() || '未分组';
          if (!gTeamsMap.has(gKey)) gTeamsMap.set(gKey, []);
          gTeamsMap.get(gKey).push(t);
        });
        const sortedGroupKeys = Array.from(gTeamsMap.keys()).sort(compareAdminGroupNames);
        enrolledTeamsListHtml = sortedGroupKeys
          .map(
            (gKey) => `
              <div style="margin-bottom:16px;">
                <div style="padding:7px 12px;margin-bottom:10px;background:#f2f7fc;border-left:3.5px solid var(--xjtu-blue);border-radius:0 var(--radius-sm) var(--radius-sm) 0;font-size:13.5px;font-weight:800;color:var(--xjtu-blue-dark);">${escapeHtml(gKey)}（${gTeamsMap.get(gKey).length} 队）</div>
                ${gTeamsMap.get(gKey).map(renderEnrolledTeamAccordion).join('')}
              </div>
            `
          )
          .join('');
      } else {
        enrolledTeamsListHtml = enrolledTeams.map(renderEnrolledTeamAccordion).join('');
      }

      subBodyHtml = `
        <div class="panel-card">
          <div class="panel-header">
            <div class="toolbar-inline">
              <h2 class="panel-title">参赛球队与名单（${enrolledTeams.length} 队）</h2>
              ${
                enrolledTeams.length
                  ? `<button type="button" class="btn btn-outline btn-sm" id="expAllRostersBtn">全部展开</button>
                     <button type="button" class="btn btn-outline btn-sm" id="colAllRostersBtn">全部收起</button>`
                  : ''
              }
            </div>
            <div class="toolbar-inline">
              <button type="button" class="btn btn-primary btn-sm" id="batchAddTeamsBtn">+ 批量添加参赛球队</button>
              <button type="button" class="btn btn-outline btn-sm" id="batchEditTeamGroupsBtn" ${enrolledTeams.length ? '' : 'disabled'}>批量更改参赛球队分组</button>
              <button type="button" class="btn btn-green btn-sm" id="exportOrderBookBtn" ${enrolledTeams.length ? '' : 'disabled'}>📄 一键导出秩序册</button>
            </div>
          </div>
          <div class="panel-body">
            ${enrolledTeamsListHtml}
          </div>
        </div>
      `;
    }

    getCtx().adminContent.innerHTML = `
      <div class="sticky-action-bar">
        <div class="sticky-bar-group">
          <button type="button" class="btn btn-outline btn-sm" id="backToArchivesBtn">← 返回赛事列表</button>
          <strong style="font-size:15px;color:var(--xjtu-blue-dark);">${escapeHtml(archive.title)}</strong>
          <span class="badge badge-blue">${escapeHtml(archive.academic_year)}</span>
        </div>
        <div class="sticky-bar-group">
          <button type="button" class="btn ${activeSub === 'matches' ? 'btn-primary' : 'btn-outline'} btn-sm" id="compTabMatchesBtn">赛程（${matches.length}）</button>
          <button type="button" class="btn ${activeSub === 'rosters' ? 'btn-primary' : 'btn-outline'} btn-sm" id="compTabRostersBtn">参赛球队与名单（${enrolledTeams.length}）</button>
          <button type="button" class="btn ${activeSub === 'bracket' ? 'btn-primary' : 'btn-outline'} btn-sm" id="compTabBracketBtn">淘汰赛对阵图${knockout.enabled ? ' ✓' : ''}</button>
        </div>
      </div>

      ${subBodyHtml}
    `;

    document.getElementById('backToArchivesBtn').addEventListener('click', () => getCtx().switchTab('archives'));
    document.getElementById('compTabMatchesBtn').addEventListener('click', () => reload('matches'));
    document.getElementById('compTabRostersBtn').addEventListener('click', () => reload('rosters'));
    document.getElementById('compTabBracketBtn').addEventListener('click', () => reload('bracket'));

    if (activeSub === 'matches') {
      document.getElementById('autoScheduleMatchesBtn').addEventListener('click', () =>
        openAutoScheduleMatchesModal(archiveId, archive, enrolledTeams, matches, () => reload('matches'))
      );

      document.getElementById('batchImportMatchesBtn').addEventListener('click', () =>
        openBatchImportMatchesModal(archiveId, archive, () => reload('matches'))
      );

      document.getElementById('addMatchBtn').addEventListener('click', () =>
        openMatchModal(archiveId, null, allTeams, enrolledTeams, refereesList, knockout, () => reload('matches'))
      );

      document.getElementById('genSchedulePosterBtn').addEventListener('click', () =>
        openMatchBoardPosterModal('schedule', archive, matches)
      );
      document.getElementById('genResultsPosterBtn').addEventListener('click', () =>
        openMatchBoardPosterModal('results', archive, matches)
      );
      const genChampionPosterBtn = document.getElementById('genChampionPosterBtn');
      if (genChampionPosterBtn) {
        genChampionPosterBtn.addEventListener('click', () => {
          if (global.PosterGenerator && typeof global.PosterGenerator.openChampionPoster === 'function') {
            global.PosterGenerator.openChampionPoster({ archive, competition: compData });
          } else {
            showToast('海报生成组件未加载，请刷新页面', 'error');
          }
        });
      }
      const exportResultsXlsxBtn = document.getElementById('exportResultsXlsxBtn');
      if (exportResultsXlsxBtn) {
        exportResultsXlsxBtn.addEventListener('click', async () => {
          const origText = exportResultsXlsxBtn.textContent;
          exportResultsXlsxBtn.disabled = true;
          exportResultsXlsxBtn.classList.add('is-generating');
          exportResultsXlsxBtn.textContent = '导出中...';
          try {
            const resp = await fetch(`/api/admin/archives/${archiveId}/results.xlsx`, {
              credentials: 'same-origin',
            });
            if (!resp.ok) {
              const errData = await resp.json().catch(() => null);
              throw new Error((errData && errData.error) || `导出失败（状态码 ${resp.status}）`);
            }
            const blob = await resp.blob();
            const safeName = String(archive.title || `赛事${archiveId}`).replace(/[\\/:*?"<>|]+/g, '_');
            const dlUrl = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = dlUrl;
            a.download = `${safeName}-赛果汇总.xlsx`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(dlUrl), 3000);
            showToast('赛果汇总 Excel 已开始下载', 'success');
          } catch (err) {
            showToast(err.message || '导出赛果失败', 'error');
          } finally {
            exportResultsXlsxBtn.classList.remove('is-generating');
            exportResultsXlsxBtn.disabled = !completedMatchesCount;
            exportResultsXlsxBtn.textContent = origText;
          }
        });
      }

      getCtx().adminContent.querySelectorAll('[data-match-poster]').forEach((b) => {
        b.addEventListener('click', () => {
          const mid = Number(b.getAttribute('data-match-poster'));
          const found = matches.find((m) => m.id === mid);
          if (found && global.PosterGenerator) {
            global.PosterGenerator.openMatchPoster({
              ...found,
              archive_title: archive.title,
              academic_year: archive.academic_year,
            });
          }
        });
      });

      getCtx().adminContent.querySelectorAll('[data-edit-match]').forEach((b) => {
        b.addEventListener('click', () => {
          const mid = Number(b.getAttribute('data-edit-match'));
          const found = matches.find((m) => m.id === mid);
          if (found) openMatchModal(archiveId, found, allTeams, enrolledTeams, refereesList, knockout, () => reload('matches'));
        });
      });

      getCtx().adminContent.querySelectorAll('[data-del-match]').forEach((b) => {
        b.addEventListener('click', async () => {
          const mid = Number(b.getAttribute('data-del-match'));
          const found = matches.find((m) => Number(m.id) === mid);
          const evCnt = found && Array.isArray(found.events) ? found.events.length : 0;
          const ok = await getCtx().confirmDanger({
            title: '移入回收站 · 比赛场次',
            targetName: found
              ? `${found.home_team_name} ${found.status === 'completed' ? `${found.home_score ?? 0}:${found.away_score ?? 0}` : 'vs'} ${found.away_team_name}${found.round_name ? `（${found.round_name}）` : ''}`
              : `比赛 #${mid}`,
            message: '确定要删除这场比赛吗？',
            impact: evCnt > 0 ? `该场比赛包含 ${evCnt} 条赛况与首发记录，将一并存入回收站以便随时恢复。` : '该场比赛及首发记录将存入回收站以便随时恢复。',
            recoverable: true,
          });
          if (!ok) return;
          try {
            const res = await apiFetch(`/api/admin/matches/${mid}`, { method: 'DELETE' });
            showToast(res.message || '比赛已移入回收站', 'success');
            if (getCtx().refreshTrashBadge) getCtx().refreshTrashBadge();
            reload('matches');
          } catch (err) {
            showToast(err.message || '删除失败', 'error');
          }
        });
      });

      getCtx().adminContent.querySelectorAll('[data-match-lineup]').forEach((b) => {
        b.addEventListener('click', () => {
          const mid = Number(b.getAttribute('data-match-lineup'));
          const found = matches.find((m) => m.id === mid);
          if (found) {
            openMatchLineupModal(found, enrolledTeams, () => reload('matches'));
          }
        });
      });

      getCtx().adminContent.querySelectorAll('[data-match-events]').forEach((b) => {
        b.addEventListener('click', () => {
          const mid = Number(b.getAttribute('data-match-events'));
          const found = matches.find((m) => m.id === mid);
          if (found) {
            openMatchEventsModal(archiveId, found.id, allPlayers, () => reload('matches'));
          }
        });
      });
    } else if (activeSub === 'bracket') {
      const koDraft = {
        enabled: Boolean(knockout.enabled),
        format: knockout.format === 'double' ? 'double' : 'single',
        team_count: [4, 8, 16].includes(Number(knockout.team_count)) ? Number(knockout.team_count) : 8,
        has_third_place: knockout.has_third_place !== false,
        slots: JSON.parse(JSON.stringify(knockout.raw_slots || {})),
      };

      const koMatchesOrdered = [
        ...matches.filter((m) => m.stage === '淘汰赛' || /(淘汰|决赛|半决|1\/[248]|季军|三四名|胜者组|败者组)/.test(m.round_name || '')),
        ...matches.filter((m) => !(m.stage === '淘汰赛' || /(淘汰|决赛|半决|1\/[248]|季军|三四名|胜者组|败者组)/.test(m.round_name || ''))),
      ];

      function buildMatchSelectOpts(selectedMatchId) {
        return (
          '<option value="">— 不绑定比赛（使用下方手动占位/球队）—</option>' +
          koMatchesOrdered
            .map((m) => {
              const isKo = m.stage === '淘汰赛' || /(淘汰|决赛|半决|1\/[248]|季军|三四名|胜者组|败者组)/.test(m.round_name || '');
              const scoreText = m.status === 'completed' ? ` ${m.home_score ?? 0}:${m.away_score ?? 0}` : ' 未开赛';
              const label = `${isKo ? '★ ' : ''}${m.round_name ? `[${m.round_name}] ` : ''}${m.home_team_name} vs ${m.away_team_name}${scoreText}${m.match_time ? ` (${m.match_time})` : ''}`;
              return `<option value="${m.id}" ${Number(selectedMatchId) === m.id ? 'selected' : ''}>${escapeHtml(label)}</option>`;
            })
            .join('')
        );
      }

      function buildEnrolledTeamOpts(selectedTeamId, placeholderText) {
        return (
          `<option value="">${escapeHtml(placeholderText)}</option>` +
          enrolledTeams
            .map(
              (t) =>
                `<option value="${t.team_id}" ${Number(selectedTeamId) === Number(t.team_id) ? 'selected' : ''}>${escapeHtml(t.name)}${t.group_name ? ` (${escapeHtml(t.group_name)})` : ''}</option>`
            )
            .join('')
        );
      }

      function renderSlotCard(slot) {
        const val = koDraft.slots[slot.id] || {};
        const hasMatch = Boolean(val.match_id);
        return `
          <div class="ko-admin-slot" data-ko-slot-card="${slot.id}" style="border:1px solid var(--border-color);border-radius:var(--radius-sm);padding:12px;background:#ffffff;display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <strong style="font-size:13.5px;color:var(--xjtu-blue-dark);">${escapeHtml(slot.label)}</strong>
              <span style="font-size:11px;color:var(--text-muted);font-family:monospace;">${escapeHtml(slot.id)}</span>
            </div>
            <div>
              <select class="form-select" data-ko-match="${slot.id}" style="font-size:12.5px;">
                ${buildMatchSelectOpts(val.match_id)}
              </select>
            </div>
            <div data-ko-manual="${slot.id}" style="display:grid;grid-template-columns:1fr 1fr;gap:6px;${hasMatch ? 'opacity:0.45;pointer-events:none;' : ''}">
              <select class="form-select" data-ko-home-team="${slot.id}" style="font-size:12px;">
                ${buildEnrolledTeamOpts(val.home_team_id, '上方球队（可选）')}
              </select>
              <select class="form-select" data-ko-away-team="${slot.id}" style="font-size:12px;">
                ${buildEnrolledTeamOpts(val.away_team_id, '下方球队（可选）')}
              </select>
              <input type="text" class="form-input" data-ko-home-lbl="${slot.id}" value="${escapeHtml(val.home_label || '')}" placeholder="上方占位文字（如 A组第1）" style="font-size:12px;padding:6px 8px;">
              <input type="text" class="form-input" data-ko-away-lbl="${slot.id}" value="${escapeHtml(val.away_label || '')}" placeholder="下方占位文字（如 B组第2）" style="font-size:12px;padding:6px 8px;">
              <input type="text" class="form-input" data-ko-time="${slot.id}" value="${escapeHtml(val.time_label || '')}" placeholder="时间备注（可选，如 05-20 16:00）" style="grid-column:1/-1;font-size:12px;padding:6px 8px;">
            </div>
          </div>
        `;
      }

      function renderKoEditor() {
        const mount = document.getElementById('koSlotsMount');
        if (!mount) return;
        const schema = buildKnockoutBracketSchema(koDraft.format, koDraft.team_count, koDraft.has_third_place);
        const thirdWrap = document.getElementById('koThirdWrap');
        if (thirdWrap) thirdWrap.classList.toggle('hidden', koDraft.format === 'double');

        let html = schema.sections
          .map(
            (sec) => `
          <div style="margin-bottom:20px;">
            <h3 style="margin:0 0 12px;font-size:15.5px;font-weight:800;color:var(--xjtu-blue-dark);padding-bottom:6px;border-bottom:2px solid var(--border-color);">${escapeHtml(sec.title)}</h3>
            ${sec.rounds
              .map(
                (rd) => `
              <div style="margin-bottom:14px;">
                <div style="font-size:13px;font-weight:700;color:var(--text-secondary);margin-bottom:8px;">${escapeHtml(rd.title)}（${rd.slots.length} 场）</div>
                <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:10px;">
                  ${rd.slots.map(renderSlotCard).join('')}
                </div>
              </div>
            `
              )
              .join('')}
          </div>
        `
          )
          .join('');

        if (schema.thirdPlace) {
          html += `
            <div style="margin-bottom:16px;">
              <h3 style="margin:0 0 12px;font-size:15.5px;font-weight:800;color:#b45309;padding-bottom:6px;border-bottom:2px solid var(--border-color);">三四名决赛</h3>
              <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:10px;">
                ${renderSlotCard(schema.thirdPlace)}
              </div>
            </div>
          `;
        }

        mount.innerHTML = html;

        const updateSlotField = (slotId, field, value) => {
          if (!koDraft.slots[slotId]) koDraft.slots[slotId] = {};
          koDraft.slots[slotId][field] = value;
        };

        mount.querySelectorAll('[data-ko-match]').forEach((sel) => {
          sel.addEventListener('change', () => {
            const sid = sel.getAttribute('data-ko-match');
            const mid = sel.value ? Number(sel.value) : null;
            updateSlotField(sid, 'match_id', mid);
            const manualBox = mount.querySelector(`[data-ko-manual="${sid}"]`);
            if (manualBox) {
              manualBox.style.opacity = mid ? '0.45' : '1';
              manualBox.style.pointerEvents = mid ? 'none' : '';
            }
          });
        });
        mount.querySelectorAll('[data-ko-home-team]').forEach((sel) => {
          sel.addEventListener('change', () => updateSlotField(sel.getAttribute('data-ko-home-team'), 'home_team_id', sel.value ? Number(sel.value) : null));
        });
        mount.querySelectorAll('[data-ko-away-team]').forEach((sel) => {
          sel.addEventListener('change', () => updateSlotField(sel.getAttribute('data-ko-away-team'), 'away_team_id', sel.value ? Number(sel.value) : null));
        });
        mount.querySelectorAll('[data-ko-home-lbl]').forEach((inp) => {
          inp.addEventListener('input', () => updateSlotField(inp.getAttribute('data-ko-home-lbl'), 'home_label', inp.value));
        });
        mount.querySelectorAll('[data-ko-away-lbl]').forEach((inp) => {
          inp.addEventListener('input', () => updateSlotField(inp.getAttribute('data-ko-away-lbl'), 'away_label', inp.value));
        });
        mount.querySelectorAll('[data-ko-time]').forEach((inp) => {
          inp.addEventListener('input', () => updateSlotField(inp.getAttribute('data-ko-time'), 'time_label', inp.value));
        });
      }

      renderKoEditor();

      document.getElementById('koEnabledChk').addEventListener('change', (e) => {
        koDraft.enabled = e.target.checked;
      });
      document.getElementById('koFormatSel').addEventListener('change', (e) => {
        koDraft.format = e.target.value === 'double' ? 'double' : 'single';
        renderKoEditor();
      });
      document.getElementById('koTeamCountSel').addEventListener('change', (e) => {
        koDraft.team_count = Number(e.target.value) || 8;
        renderKoEditor();
      });
      document.getElementById('koThirdChk').addEventListener('change', (e) => {
        koDraft.has_third_place = e.target.checked;
        renderKoEditor();
      });

      document.getElementById('koAutoMatchBtn').addEventListener('click', () => {
        const schema = buildKnockoutBracketSchema(koDraft.format, koDraft.team_count, koDraft.has_third_place);
        const usedMatchIds = new Set(
          Object.values(koDraft.slots)
            .map((s) => Number(s && s.match_id))
            .filter((n) => n > 0)
        );
        const koPool = matches.filter((m) => m.stage === '淘汰赛' || /(淘汰|决赛|半决|1\/[248]|季军|三四名|胜者组|败者组)/.test(m.round_name || ''));
        const allSlots = [];
        schema.sections.forEach((sec) => sec.rounds.forEach((rd) => rd.slots.forEach((sl) => allSlots.push({ ...sl, roundTitle: rd.title }))));
        if (schema.thirdPlace) allSlots.push({ ...schema.thirdPlace, roundTitle: '三四名决赛' });

        let matchedCount = 0;
        const pickMatch = (predicate) => {
          const found = koPool.find((m) => !usedMatchIds.has(m.id) && predicate(m));
          if (found) usedMatchIds.add(found.id);
          return found || null;
        };

        allSlots.forEach((sl) => {
          if (koDraft.slots[sl.id] && koDraft.slots[sl.id].match_id) return;
          let picked = null;
          if (sl.id === 'S-3RD') {
            picked = pickMatch((m) => /(季军|三四名|三、四名)/.test(m.round_name || ''));
          } else if (sl.id === 'S-F-1' || sl.id === 'GF-1') {
            picked = pickMatch((m) => /决赛/.test(m.round_name || '') && !/(半决|1\/[48]|四分之一|八分之一|季军|三四名|胜者组|败者组)/.test(m.round_name || ''));
          } else if (sl.id.startsWith('S-SF-')) {
            picked = pickMatch((m) => /(半决|1\/2|四强)/.test(m.round_name || ''));
          } else if (sl.id.startsWith('S-QF-')) {
            picked = pickMatch((m) => /(1\/4|四分之一|八强)/.test(m.round_name || ''));
          } else if (sl.id.startsWith('S-R16-')) {
            picked = pickMatch((m) => /(1\/8|八分之一|十六强)/.test(m.round_name || ''));
          } else if (sl.id === 'W-F-1') {
            picked = pickMatch((m) => /胜者组.*决赛/.test(m.round_name || ''));
          } else if (sl.id === 'L-F-1') {
            picked = pickMatch((m) => /败者组.*决赛/.test(m.round_name || ''));
          } else if (sl.id.startsWith('W-')) {
            picked = pickMatch((m) => /胜者组/.test(m.round_name || ''));
          } else if (sl.id.startsWith('L-')) {
            picked = pickMatch((m) => /败者组/.test(m.round_name || ''));
          }
          if (picked) {
            koDraft.slots[sl.id] = { ...(koDraft.slots[sl.id] || {}), match_id: picked.id };
            matchedCount += 1;
          }
        });

        renderKoEditor();
        showToast(matchedCount > 0 ? `已智能关联 ${matchedCount} 场淘汰赛，请核对后点击保存` : '未找到更多可自动匹配的淘汰赛场次，可手动逐槽选择', matchedCount > 0 ? 'success' : 'info');
      });

      document.getElementById('koSaveBtn').addEventListener('click', async () => {
        try {
          const res = await apiFetch(`/api/admin/archives/${archiveId}/knockout`, {
            method: 'PUT',
            body: koDraft,
          });
          showToast(res.message || '淘汰赛赛程图已保存', 'success');
          reload('bracket');
        } catch (err) {
          showToast(err.message || '保存失败', 'error');
        }
      });
    } else {
      const expBtn = document.getElementById('expAllRostersBtn');
      if (expBtn) {
        expBtn.addEventListener('click', () => {
          enrolledTeams.forEach((t) => expandedTeamIds.add(t.team_id));
          reload('rosters');
        });
      }
      const colBtn = document.getElementById('colAllRostersBtn');
      if (colBtn) {
        colBtn.addEventListener('click', () => {
          expandedTeamIds.clear();
          reload('rosters');
        });
      }

      getCtx().adminContent.querySelectorAll('[data-roster-toggle]').forEach((head) => {
        head.addEventListener('click', (e) => {
          if (e.target.closest('.admin-accordion-actions')) return;
          const tid = Number(head.getAttribute('data-roster-toggle'));
          const acc = head.closest('.admin-accordion');
          if (expandedTeamIds.has(tid)) {
            expandedTeamIds.delete(tid);
            if (acc) acc.classList.remove('is-open');
          } else {
            expandedTeamIds.add(tid);
            if (acc) acc.classList.add('is-open');
          }
        });
      });

      document.getElementById('batchAddTeamsBtn').addEventListener('click', () => {
        openBatchEnrollTeamsModal(archiveId, allTeams, enrolledTeams, () => reload('rosters'));
      });

      const batchEditGroupsBtn = document.getElementById('batchEditTeamGroupsBtn');
      if (batchEditGroupsBtn) {
        batchEditGroupsBtn.addEventListener('click', () => {
          openBatchEditGroupsModal(archiveId, enrolledTeams, () => reload('rosters'));
        });
      }

      const exportOrderBookBtn = document.getElementById('exportOrderBookBtn');
      if (exportOrderBookBtn) {
        exportOrderBookBtn.addEventListener('click', async () => {
          const origText = exportOrderBookBtn.textContent;
          exportOrderBookBtn.disabled = true;
          exportOrderBookBtn.textContent = '正在生成 Word 秩序册...';
          try {
            const resp = await fetch(`/api/admin/archives/${archiveId}/order-book.docx`, {
              credentials: 'same-origin',
            });
            if (!resp.ok) {
              const errData = await resp.json().catch(() => null);
              throw new Error((errData && errData.error) || `导出失败（状态码 ${resp.status}）`);
            }
            const blob = await resp.blob();
            const safeName = String(archive.title || `赛事${archiveId}`).replace(/[\\/:*?"<>|]+/g, '_');
            const dlUrl = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = dlUrl;
            a.download = `${safeName}-秩序册.docx`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(dlUrl), 3000);
            showToast('秩序册 Word 文档已开始下载', 'success');
          } catch (err) {
            showToast(err.message || '导出秩序册失败', 'error');
          } finally {
            exportOrderBookBtn.disabled = !enrolledTeams.length;
            exportOrderBookBtn.textContent = origText;
          }
        });
      }

      getCtx().adminContent.querySelectorAll('[data-edit-team-group]').forEach((b) => {
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          const tid = Number(b.getAttribute('data-edit-team-group'));
          const teamObj = enrolledTeams.find((t) => t.team_id === tid);
          if (!teamObj) return;
          openEditTeamGroupModal(archiveId, teamObj, () => reload('rosters'));
        });
      });

      const handleOpenAddOfficial = (tid) => {
        const teamObj = enrolledTeams.find((t) => t.team_id === tid);
        if (!teamObj) return;
        openOfficialModal(archiveId, teamObj, null, () => {
          expandedTeamIds.add(tid);
          reload('rosters');
        });
      };

      getCtx().adminContent.querySelectorAll('[data-add-official-inner]').forEach((b) => {
        b.addEventListener('click', () => {
          handleOpenAddOfficial(Number(b.getAttribute('data-add-official-inner')));
        });
      });
      getCtx().adminContent.querySelectorAll('[data-edit-official]').forEach((b) => {
        b.addEventListener('click', () => {
          const [tidStr, oidStr] = b.getAttribute('data-edit-official').split(':');
          const tid = Number(tidStr);
          const oid = Number(oidStr);
          const teamObj = enrolledTeams.find((t) => t.team_id === tid);
          if (!teamObj) return;
          const off = (teamObj.officials || []).find((o) => o.id === oid);
          if (!off) return;
          openOfficialModal(archiveId, teamObj, off, () => {
            expandedTeamIds.add(tid);
            reload('rosters');
          });
        });
      });
      getCtx().adminContent.querySelectorAll('[data-del-official]').forEach((b) => {
        b.addEventListener('click', async () => {
          const oid = Number(b.getAttribute('data-del-official'));
          const ok = await getCtx().confirmDanger({
            title: '移入回收站 · 球队官员',
            targetName: `球队官员记录 #${oid}`,
            message: '确定要移除该球队官员记录吗？',
            recoverable: true,
          });
          if (!ok) return;
          try {
            const res = await apiFetch(`/api/admin/archives/${archiveId}/officials/${oid}`, { method: 'DELETE' });
            showToast(res.message || '球队官员已移入回收站', 'success');
            if (getCtx().refreshTrashBadge) getCtx().refreshTrashBadge();
            reload('rosters');
          } catch (err) {
            showToast(err.message || '删除失败', 'error');
          }
        });
      });

      getCtx().adminContent.querySelectorAll('[data-batch-add-players]').forEach((b) => {
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          const tid = Number(b.getAttribute('data-batch-add-players'));
          const teamObj = enrolledTeams.find((t) => t.team_id === tid);
          if (!teamObj) return;
          openBatchAddPlayersModal(archiveId, teamObj, allPlayers, () => {
            expandedTeamIds.add(tid);
            reload('rosters');
          });
        });
      });

      getCtx().adminContent.querySelectorAll('[data-rm-enrolled]').forEach((b) => {
        b.addEventListener('click', async (e) => {
          e.stopPropagation();
          const tid = Number(b.getAttribute('data-rm-enrolled'));
          const teamObj = enrolledTeams.find((t) => Number(t.team_id) === tid);
          const ok = await getCtx().confirmDanger({
            title: '移入回收站 · 参赛球队名单',
            targetName: teamObj ? `${teamObj.name}` : `参赛球队 #${tid}`,
            message: '确定移除该参赛球队及其本届官员和球员名单吗？',
            impact: '该队在本届赛事的参赛报名、官员与球员注册名单将一并存入回收站。',
            recoverable: true,
          });
          if (!ok) return;
          try {
            const res = await apiFetch(`/api/admin/archives/${archiveId}/teams/${tid}`, { method: 'DELETE' });
            expandedTeamIds.delete(tid);
            showToast(res.message || '已移入回收站', 'success');
            if (getCtx().refreshTrashBadge) getCtx().refreshTrashBadge();
            reload('rosters');
          } catch (err) {
            showToast(err.message || '移除失败', 'error');
          }
        });
      });

      getCtx().adminContent.querySelectorAll('[data-add-rp-btn]').forEach((b) => {
        b.addEventListener('click', async () => {
          const tid = Number(b.getAttribute('data-add-rp-btn'));
          const sel = getCtx().adminContent.querySelector(`[data-add-rp-select="${tid}"]`);
          const numInp = getCtx().adminContent.querySelector(`[data-add-rp-num="${tid}"]`);
          const pid = Number(sel && sel.value ? sel.value : 0);
          if (!pid) return showToast('请先选择球员', 'warning');
          try {
            await apiFetch(`/api/admin/archives/${archiveId}/rosters`, {
              method: 'POST',
              body: {
                team_id: tid,
                player_id: pid,
                jersey_number: numInp ? numInp.value.trim() : '',
              },
            });
            showToast('已加入名单', 'success');
            reload('rosters');
          } catch (err) {
            showToast(err.message || '添加失败', 'error');
          }
        });
      });

      getCtx().adminContent.querySelectorAll('[data-toggle-captain]').forEach((b) => {
        b.addEventListener('click', async () => {
          const rid = b.getAttribute('data-toggle-captain');
          const nextCap = b.getAttribute('data-cur-cap') !== '1';
          const curGk = b.getAttribute('data-cur-gk') === '1';
          try {
            await apiFetch(`/api/admin/archives/${archiveId}/rosters/${rid}`, {
              method: 'PUT',
              body: { is_captain: nextCap, is_goalkeeper: curGk },
            });
            showToast(nextCap ? '已设为队长（C）' : '已取消队长标记', 'success', 1600);
            reload('rosters');
          } catch (err) {
            showToast(err.message || '更新失败', 'error');
          }
        });
      });

      getCtx().adminContent.querySelectorAll('[data-toggle-gk]').forEach((b) => {
        b.addEventListener('click', async () => {
          const rid = b.getAttribute('data-toggle-gk');
          const curCap = b.getAttribute('data-cur-cap') === '1';
          const nextGk = b.getAttribute('data-cur-gk') !== '1';
          try {
            await apiFetch(`/api/admin/archives/${archiveId}/rosters/${rid}`, {
              method: 'PUT',
              body: { is_captain: curCap, is_goalkeeper: nextGk },
            });
            showToast(nextGk ? '已设为守门员（GK）' : '已取消守门员标记', 'success', 1600);
            reload('rosters');
          } catch (err) {
            showToast(err.message || '更新失败', 'error');
          }
        });
      });

      getCtx().adminContent.querySelectorAll('[data-del-roster]').forEach((b) => {
        b.addEventListener('click', async () => {
          const rid = b.getAttribute('data-del-roster');
          const ok = await getCtx().confirmDanger({
            title: '移出参赛名单',
            targetName: `参赛名单记录 #${rid}`,
            message: '确定将该球员移出本届参赛名单吗？',
            recoverable: true,
          });
          if (!ok) return;
          try {
            const res = await apiFetch(`/api/admin/archives/${archiveId}/rosters/${rid}`, { method: 'DELETE' });
            showToast(res.message || '已移出名单并存入回收站', 'success');
            if (getCtx().refreshTrashBadge) getCtx().refreshTrashBadge();
            reload('rosters');
          } catch (err) {
            showToast(err.message || '移除失败', 'error');
          }
        });
      });
    }
  }

  /* ---------- 批量添加参赛球队弹窗（多选未参赛球队并统一/逐队分配分组） ---------- */
  function openBatchEnrollTeamsModal(archiveId, allTeams, enrolledTeams, onSaved) {
    const enrolledIdSet = new Set((enrolledTeams || []).map((t) => Number(t.team_id)));
    const candidates = (allTeams || []).filter((t) => !enrolledIdSet.has(Number(t.id)));
    const selectedGroups = new Map(); // teamId -> group_name

    getCtx().openModal({
      title: '批量添加参赛球队',
      bodyHtml: `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <select class="form-select" id="batchTeamCatFilter" style="width:136px;">
              <option value="全部">全部类别</option>
              <option value="书院足球队">书院足球队</option>
              <option value="老乡杯足球队">老乡杯足球队</option>
            </select>
            <input type="search" class="form-input" id="batchTeamSearch" placeholder="搜索队名..." style="width:170px;">
          </div>
          <label class="checkbox-inline" style="font-size:13.5px;">
            <input type="checkbox" id="batchTeamSelectAll"> 全选当前显示（可选 ${candidates.length} 队）
          </label>
        </div>

        <div style="padding:10px 12px;background:#f8fbff;border:1px solid #cbdcf5;border-radius:var(--radius-sm);margin-bottom:12px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span style="font-size:13px;font-weight:700;color:var(--xjtu-blue-dark);">统一分配分组：</span>
          <input type="text" class="form-input" id="batchDefaultGroup" placeholder="如 A组 / B组" style="width:130px;padding:5px 9px;">
          ${['A组', 'B组', 'C组', 'D组', 'E组', 'F组']
            .map((g) => `<button type="button" class="btn btn-outline btn-sm" data-bt-preset="${g}" style="padding:3px 8px;">${g}</button>`)
            .join('')}
          <button type="button" class="btn btn-outline btn-sm" data-bt-preset="" style="padding:3px 8px;">不分组</button>
          <button type="button" class="btn btn-primary btn-sm" id="batchApplyGroupBtn" style="margin-left:auto;">应用到已勾选球队</button>
        </div>

        <div id="batchTeamsList" style="display:flex;flex-direction:column;gap:8px;max-height:360px;overflow-y:auto;"></div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="batchTeamCancelBtn">取消</button>
        <button type="button" class="btn btn-primary" id="batchTeamConfirmBtn">确认批量添加（0 队）</button>
      `,
    });

    const catSel = document.getElementById('batchTeamCatFilter');
    const searchInp = document.getElementById('batchTeamSearch');
    const defGroupInp = document.getElementById('batchDefaultGroup');
    const selectAllChk = document.getElementById('batchTeamSelectAll');

    function updateConfirmBtn() {
      const btn = document.getElementById('batchTeamConfirmBtn');
      if (btn) btn.textContent = `确认批量添加（${selectedGroups.size} 队）`;
    }

    function getFilteredCandidates() {
      const cat = catSel.value;
      const kw = searchInp.value.trim().toLowerCase();
      return candidates.filter((t) => {
        if (cat !== '全部' && t.category !== cat) return false;
        if (kw && !(t.name || '').toLowerCase().includes(kw)) return false;
        return true;
      });
    }

    function renderList() {
      const box = document.getElementById('batchTeamsList');
      const filtered = getFilteredCandidates();
      if (!filtered.length) {
        box.innerHTML =
          '<div style="text-align:center;color:var(--text-muted);padding:26px;font-size:13.5px;">暂无可添加的未参赛球队</div>';
        selectAllChk.checked = false;
        return;
      }

      box.innerHTML = filtered
        .map((t) => {
          const tid = Number(t.id);
          const isChecked = selectedGroups.has(tid);
          const grpVal = isChecked ? selectedGroups.get(tid) : '';
          return `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid ${isChecked ? 'var(--xjtu-blue)' : 'var(--border-color)'};border-radius:var(--radius-sm);background:${isChecked ? '#eef5fc' : '#fafcff'};flex-wrap:wrap;" data-bt-row="${tid}">
              <label style="display:flex;align-items:center;gap:10px;cursor:pointer;flex:1;min-width:180px;">
                <input type="checkbox" data-bt-chk="${tid}" ${isChecked ? 'checked' : ''}>
                <img src="${escapeHtml(t.logo_url || '/assets/logo-default.svg')}" alt="" style="width:28px;height:28px;object-fit:contain;border-radius:5px;background:#fff;border:1px solid var(--border-color);flex-shrink:0;">
                <strong style="font-size:14px;color:var(--xjtu-blue-dark);">${escapeHtml(t.name)}</strong>
                <span class="badge ${t.category === '书院足球队' ? 'badge-blue' : 'badge-green'}">${escapeHtml(t.category)}</span>
              </label>
              <input type="text" class="form-input" data-bt-grp="${tid}" value="${escapeHtml(grpVal)}" placeholder="分组（如 A组）" style="width:130px;padding:5px 8px;font-size:13px;">
            </div>
          `;
        })
        .join('');

      selectAllChk.checked = filtered.every((t) => selectedGroups.has(Number(t.id)));

      box.querySelectorAll('[data-bt-chk]').forEach((chk) => {
        chk.addEventListener('change', () => {
          const tid = Number(chk.getAttribute('data-bt-chk'));
          const row = box.querySelector(`[data-bt-row="${tid}"]`);
          const grpInp = box.querySelector(`[data-bt-grp="${tid}"]`);
          if (chk.checked) {
            const existingVal = grpInp ? grpInp.value.trim() : '';
            const val = existingVal || defGroupInp.value.trim();
            selectedGroups.set(tid, val);
            if (grpInp && !existingVal && val) grpInp.value = val;
          } else {
            selectedGroups.delete(tid);
          }
          if (row) {
            row.style.borderColor = chk.checked ? 'var(--xjtu-blue)' : 'var(--border-color)';
            row.style.background = chk.checked ? '#eef5fc' : '#fafcff';
          }
          selectAllChk.checked = filtered.every((t) => selectedGroups.has(Number(t.id)));
          updateConfirmBtn();
        });
      });

      box.querySelectorAll('[data-bt-grp]').forEach((inp) => {
        inp.addEventListener('input', () => {
          const tid = Number(inp.getAttribute('data-bt-grp'));
          const val = inp.value.trim();
          const chk = box.querySelector(`[data-bt-chk="${tid}"]`);
          const row = box.querySelector(`[data-bt-row="${tid}"]`);
          if (val && !selectedGroups.has(tid)) {
            selectedGroups.set(tid, val);
            if (chk) chk.checked = true;
            if (row) {
              row.style.borderColor = 'var(--xjtu-blue)';
              row.style.background = '#eef5fc';
            }
            updateConfirmBtn();
          } else if (selectedGroups.has(tid)) {
            selectedGroups.set(tid, val);
          }
        });
      });
    }

    renderList();

    catSel.addEventListener('change', renderList);
    searchInp.addEventListener('input', renderList);

    document.querySelectorAll('[data-bt-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        defGroupInp.value = btn.getAttribute('data-bt-preset') || '';
      });
    });

    document.getElementById('batchApplyGroupBtn').addEventListener('click', () => {
      if (!selectedGroups.size) return showToast('请先勾选至少一支球队', 'warning');
      const g = defGroupInp.value.trim();
      for (const tid of selectedGroups.keys()) {
        selectedGroups.set(tid, g);
      }
      renderList();
      showToast(g ? `已为选中的 ${selectedGroups.size} 支球队设为「${g}」` : `已清空选中球队分组`, 'info', 1600);
    });

    selectAllChk.addEventListener('change', () => {
      const filtered = getFilteredCandidates();
      const defG = defGroupInp.value.trim();
      filtered.forEach((t) => {
        const tid = Number(t.id);
        if (selectAllChk.checked) {
          if (!selectedGroups.has(tid)) selectedGroups.set(tid, defG);
        } else {
          selectedGroups.delete(tid);
        }
      });
      renderList();
      updateConfirmBtn();
    });

    document.getElementById('batchTeamCancelBtn').addEventListener('click', getCtx().closeModal);
    document.getElementById('batchTeamConfirmBtn').addEventListener('click', async () => {
      if (!selectedGroups.size) return showToast('请至少勾选一支参赛球队', 'warning');
      const items = Array.from(selectedGroups.entries()).map(([team_id, group_name]) => ({
        team_id,
        group_name,
      }));
      try {
        const res = await apiFetch(`/api/admin/archives/${archiveId}/teams/batch`, {
          method: 'POST',
          body: { items },
        });
        showToast(res.message || '批量添加成功', 'success');
        getCtx().closeModal();
        if (typeof onSaved === 'function') onSaved();
      } catch (err) {
        showToast(err.message || '批量添加失败', 'error');
      }
    });
  }

  /* ---------- 批量更改已参赛球队分组弹窗 ---------- */
  function openBatchEditGroupsModal(archiveId, enrolledTeams, onSaved) {
    const teams = Array.isArray(enrolledTeams) ? enrolledTeams : [];
    const selectedIds = new Set();

    getCtx().openModal({
      title: '批量更改参赛球队分组',
      bodyHtml: `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <select class="form-select" id="bgFilterSelect" style="width:130px;">
              <option value="全部">全部参赛球队</option>
              <option value="__ungrouped__">仅看未分组</option>
              <option value="__grouped__">仅看已分组</option>
            </select>
            <input type="search" class="form-input" id="bgSearchInput" placeholder="搜索球队名称..." style="width:165px;">
          </div>
          <label class="checkbox-inline" style="font-size:13.5px;">
            <input type="checkbox" id="bgSelectAllChk"> 全选当前显示
          </label>
        </div>

        <div style="padding:10px 12px;background:#f8fbff;border:1px solid #cbdcf5;border-radius:var(--radius-sm);margin-bottom:12px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="font-size:13px;font-weight:700;color:var(--xjtu-blue-dark);">统一分配至分组：</span>
            <input type="text" class="form-input" id="bgTargetGroupInput" placeholder="如 A组 / B组（留空则清空分组）" style="width:190px;padding:5px 9px;">
            ${['A组', 'B组', 'C组', 'D组', 'E组', 'F组', 'G组', 'H组']
              .map((g) => `<button type="button" class="btn btn-outline btn-sm" data-bg-preset="${g}" style="padding:3px 8px;">${g}</button>`)
              .join('')}
            <button type="button" class="btn btn-danger-outline btn-sm" data-bg-preset="" style="padding:3px 8px;">清空分组</button>
          </div>
        </div>

        <div id="bgTeamsList" style="display:flex;flex-direction:column;gap:12px;max-height:360px;overflow-y:auto;"></div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="bgCancelBtn">取消</button>
        <button type="button" class="btn btn-primary" id="bgConfirmBtn">保存分组（已选 0 队）</button>
      `,
    });

    const filterSel = document.getElementById('bgFilterSelect');
    const searchInp = document.getElementById('bgSearchInput');
    const targetGrpInp = document.getElementById('bgTargetGroupInput');
    const selectAllChk = document.getElementById('bgSelectAllChk');

    function updateBtn() {
      const btn = document.getElementById('bgConfirmBtn');
      if (btn) btn.textContent = `保存分组（已选 ${selectedIds.size} 队）`;
    }

    function getFiltered() {
      const mode = filterSel.value;
      const kw = searchInp.value.trim().toLowerCase();
      return teams.filter((t) => {
        if (mode === '__ungrouped__' && t.group_name) return false;
        if (mode === '__grouped__' && !t.group_name) return false;
        if (kw && !(t.name || '').toLowerCase().includes(kw)) return false;
        return true;
      });
    }

    function renderList() {
      const box = document.getElementById('bgTeamsList');
      const filtered = getFiltered();
      if (!filtered.length) {
        box.innerHTML = '<div style="text-align:center;color:var(--text-muted);padding:24px;font-size:13.5px;">暂无符合条件的参赛球队</div>';
        selectAllChk.checked = false;
        return;
      }
      const renderBgTeamCard = (t) => {
        const tid = Number(t.team_id);
        const checked = selectedIds.has(tid);
        return `
          <label style="display:flex;align-items:center;gap:9px;padding:8px 10px;border:1px solid ${checked ? 'var(--xjtu-blue)' : 'var(--border-color)'};border-radius:var(--radius-sm);background:${checked ? '#eef5fc' : '#fafcff'};cursor:pointer;">
            <input type="checkbox" data-bg-chk="${tid}" ${checked ? 'checked' : ''}>
            <img src="${escapeHtml(t.logo_url || '/assets/logo-default.svg')}" alt="" style="width:26px;height:26px;object-fit:contain;border-radius:4px;background:#fff;border:1px solid var(--border-color);flex-shrink:0;">
            <div style="min-width:0;flex:1;">
              <div class="team-name-text" style="font-weight:700;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(t.name)}</div>
              <div style="margin-top:2px;">
                ${t.group_name ? `<span class="badge badge-blue" style="padding:1px 6px;font-size:11px;">当前：${escapeHtml(t.group_name)}</span>` : '<span class="badge badge-gray" style="padding:1px 6px;font-size:11px;">当前：未分组</span>'}
              </div>
            </div>
          </label>
        `;
      };

      const hasGrouped = filtered.some((t) => String(t.group_name || '').trim() !== '');
      if (hasGrouped) {
        const bgGroupMap = new Map();
        filtered.forEach((t) => {
          const gKey = String(t.group_name || '').trim() || '未分组';
          if (!bgGroupMap.has(gKey)) bgGroupMap.set(gKey, []);
          bgGroupMap.get(gKey).push(t);
        });
        const sortedBgKeys = Array.from(bgGroupMap.keys()).sort(compareAdminGroupNames);
        box.innerHTML = sortedBgKeys
          .map(
            (gKey) => `
              <div>
                <div style="font-size:12.5px;font-weight:800;color:var(--xjtu-blue-dark);padding:4px 9px;margin-bottom:6px;background:#f2f7fc;border-left:3px solid var(--xjtu-blue);border-radius:0 4px 4px 0;">${escapeHtml(gKey)}（${bgGroupMap.get(gKey).length} 队）</div>
                <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:8px;">
                  ${bgGroupMap.get(gKey).map(renderBgTeamCard).join('')}
                </div>
              </div>
            `
          )
          .join('');
      } else {
        box.innerHTML = `
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:8px;">
            ${filtered.map(renderBgTeamCard).join('')}
          </div>
        `;
      }

      selectAllChk.checked = filtered.every((t) => selectedIds.has(Number(t.team_id)));

      box.querySelectorAll('[data-bg-chk]').forEach((chk) => {
        chk.addEventListener('change', () => {
          const tid = Number(chk.getAttribute('data-bg-chk'));
          if (chk.checked) selectedIds.add(tid);
          else selectedIds.delete(tid);
          const lbl = chk.closest('label');
          if (lbl) {
            lbl.style.borderColor = chk.checked ? 'var(--xjtu-blue)' : 'var(--border-color)';
            lbl.style.background = chk.checked ? '#eef5fc' : '#fafcff';
          }
          selectAllChk.checked = filtered.every((t) => selectedIds.has(Number(t.team_id)));
          updateBtn();
        });
      });
    }

    renderList();
    filterSel.addEventListener('change', renderList);
    searchInp.addEventListener('input', renderList);

    document.querySelectorAll('[data-bg-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        targetGrpInp.value = btn.getAttribute('data-bg-preset') || '';
        targetGrpInp.focus();
      });
    });

    selectAllChk.addEventListener('change', () => {
      const filtered = getFiltered();
      filtered.forEach((t) => {
        const tid = Number(t.team_id);
        if (selectAllChk.checked) selectedIds.add(tid);
        else selectedIds.delete(tid);
      });
      renderList();
      updateBtn();
    });

    document.getElementById('bgCancelBtn').addEventListener('click', getCtx().closeModal);
    document.getElementById('bgConfirmBtn').addEventListener('click', async () => {
      if (!selectedIds.size) return showToast('请至少勾选一支参赛球队', 'warning');
      const groupName = targetGrpInp.value.trim();
      try {
        const res = await apiFetch(`/api/admin/archives/${archiveId}/teams/batch-groups`, {
          method: 'PUT',
          body: { team_ids: Array.from(selectedIds), group_name: groupName },
        });
        showToast(res.message || '批量更改分组成功', 'success');
        getCtx().closeModal();
        if (typeof onSaved === 'function') onSaved();
      } catch (err) {
        showToast(err.message || '批量更改分组失败', 'error');
      }
    });
  }

  /* ---------- 球队官员（主教练 / 领队）添加与编辑弹窗 ---------- */
  function openOfficialModal(archiveId, teamObj, existing, onSaved) {
    const isEdit = Boolean(existing);
    const roleOptions = ['领队', '主教练', '助理教练'];
    const rawRole = existing && existing.role ? existing.role : '领队';
    const curRole = rawRole === '教练' ? '主教练' : rawRole;
    if (!roleOptions.includes(curRole)) roleOptions.unshift(curRole);

    getCtx().openModal({
      title: `${isEdit ? '编辑球队官员' : '添加球队官员'} · ${teamObj.name}`,
      size: 'sm',
      bodyHtml: `
        <div class="form-group">
          <label class="form-label">照片</label>
          <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
            <img src="${escapeHtml((existing && existing.photo_url) || '/assets/player-default.svg')}" alt="照片预览" id="offPhotoPrev" style="width:68px;height:82px;object-fit:cover;border-radius:8px;border:1px solid var(--border-color);background:#fff;">
            <input type="hidden" id="offPhotoUrl" value="${escapeHtml(existing ? existing.photo_url : '')}">
            <input type="file" id="offPhotoFile" accept="image/*" class="hidden">
            <button type="button" class="btn btn-outline btn-sm" id="offPhotoUploadBtn">上传照片</button>
            <button type="button" class="btn btn-danger-outline btn-sm" id="offPhotoClearBtn">清除</button>
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-group">
            <label class="form-label" for="offRole">职务 *</label>
            <select class="form-select" id="offRole">
              ${roleOptions.map((r) => `<option value="${escapeHtml(r)}" ${r === curRole ? 'selected' : ''}>${escapeHtml(r)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="offName">姓名 *</label>
            <input type="text" class="form-input" id="offName" value="${escapeHtml(existing ? existing.name : '')}" placeholder="官员姓名">
          </div>
        </div>

        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="offContact">联系方式</label>
          <input type="text" class="form-input" id="offContact" value="${escapeHtml(existing ? existing.contact : '')}" placeholder="手机号 / 微信号（将写入导出秩序册）">
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="offCancelBtn">取消</button>
        <button type="button" class="btn btn-primary" id="offSaveBtn">${isEdit ? '保存修改' : '确认添加'}</button>
      `,
    });

    const photoFile = document.getElementById('offPhotoFile');
    document.getElementById('offPhotoUploadBtn').addEventListener('click', () => {
      photoFile.value = '';
      photoFile.click();
    });
    document.getElementById('offPhotoClearBtn').addEventListener('click', () => {
      document.getElementById('offPhotoUrl').value = '';
      document.getElementById('offPhotoPrev').src = '/assets/player-default.svg';
    });
    photoFile.addEventListener('change', async () => {
      const f = photoFile.files && photoFile.files[0];
      if (!f) return;
      try {
        const res = await uploadImageWithCompress(f, 800, { aspect: 3 / 4, title: '裁剪球队官员照片' });
        document.getElementById('offPhotoUrl').value = res.url;
        document.getElementById('offPhotoPrev').src = res.url;
        showToast('照片上传成功', 'success');
      } catch (err) {
        if (err && err.cancelled) return;
        showToast(err.message || '上传失败', 'error');
      }
    });

    document.getElementById('offCancelBtn').addEventListener('click', getCtx().closeModal);
    document.getElementById('offSaveBtn').addEventListener('click', async () => {
      const payload = {
        team_id: teamObj.team_id,
        role: document.getElementById('offRole').value,
        name: document.getElementById('offName').value.trim(),
        contact: document.getElementById('offContact').value.trim(),
        photo_url: document.getElementById('offPhotoUrl').value.trim(),
      };
      if (!payload.name) return showToast('请填写官员姓名', 'warning');
      try {
        if (isEdit) {
          await apiFetch(`/api/admin/archives/${archiveId}/officials/${existing.id}`, { method: 'PUT', body: payload });
          showToast('球队官员已更新', 'success');
        } else {
          await apiFetch(`/api/admin/archives/${archiveId}/officials`, { method: 'POST', body: payload });
          showToast('已添加球队官员', 'success');
        }
        getCtx().closeModal();
        if (typeof onSaved === 'function') onSaved();
      } catch (err) {
        showToast(err.message || '保存失败', 'error');
      }
    });
  }

  /* ---------- 修改已参赛球队分组弹窗 ---------- */
  function openEditTeamGroupModal(archiveId, teamObj, onSaved) {
    getCtx().openModal({
      title: `更改小组分组 · ${teamObj.name}`,
      size: 'sm',
      bodyHtml: `
        <div class="form-group">
          <label class="form-label" for="editTeamGroupInput">小组名称</label>
          <input type="text" class="form-input" id="editTeamGroupInput" value="${escapeHtml(teamObj.group_name || '')}" placeholder="如：A组、B组（留空表示未分组）">
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
          ${['A组', 'B组', 'C组', 'D组', 'E组', 'F组', 'G组', 'H组']
            .map((g) => `<button type="button" class="btn btn-outline btn-sm" data-quick-grp="${g}" style="padding:3px 9px;">${g}</button>`)
            .join('')}
          <button type="button" class="btn btn-danger-outline btn-sm" data-quick-grp="" style="padding:3px 9px;">清空分组</button>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="editGrpCancelBtn">取消</button>
        <button type="button" class="btn btn-primary" id="editGrpSaveBtn">保存分组</button>
      `,
    });

    const grpInp = document.getElementById('editTeamGroupInput');
    document.querySelectorAll('[data-quick-grp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        grpInp.value = btn.getAttribute('data-quick-grp') || '';
        grpInp.focus();
      });
    });

    document.getElementById('editGrpCancelBtn').addEventListener('click', getCtx().closeModal);
    document.getElementById('editGrpSaveBtn').addEventListener('click', async () => {
      const groupName = grpInp.value.trim();
      try {
        const res = await apiFetch(`/api/admin/archives/${archiveId}/teams/${teamObj.team_id}`, {
          method: 'PUT',
          body: { group_name: groupName },
        });
        showToast(res.message || '分组已更新', 'success');
        getCtx().closeModal();
        if (typeof onSaved === 'function') onSaved();
      } catch (err) {
        showToast(err.message || '更新失败', 'error');
      }
    });
  }

  /* ---------- 批量选择添加现役球员弹窗 ---------- */
  function openBatchAddPlayersModal(archiveId, teamObj, allPlayers, onSaved) {
    const tid = Number(teamObj.team_id);
    const existingIds = new Set((teamObj.players || []).map((p) => Number(p.player_id)));
    const teamAll = allPlayers.filter((p) => playerBelongsToTeam(p, tid));
    const retiredHiddenCount = teamAll.filter((p) => p.career_status === '退役' && !existingIds.has(p.id)).length;
    const candidates = teamAll.filter((p) => p.career_status !== '退役' && !existingIds.has(p.id));
    const selectedSet = new Set();

    getCtx().openModal({
      title: `批量添加现役球员 · ${teamObj.name}`,
      bodyHtml: `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px;">
          <label class="checkbox-inline" style="font-size:13.5px;">
            <input type="checkbox" id="batchSelectAllChk"> 全选当前显示（可添加 ${candidates.length} 名现役球员）
          </label>
          <input type="search" class="form-input" id="batchPlayerSearch" placeholder="按姓名/学号/班级筛选..." style="width:210px;">
        </div>
        <div id="batchPlayersList" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:8px;max-height:380px;overflow-y:auto;"></div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="batchCancelBtn">取消</button>
        <button type="button" class="btn btn-primary" id="batchConfirmBtn">确认批量添加（0 人）</button>
      `,
    });

    function updateConfirmText() {
      const btn = document.getElementById('batchConfirmBtn');
      if (btn) btn.textContent = `确认批量添加（${selectedSet.size} 人）`;
    }

    function renderCandidateList(kw = '') {
      const box = document.getElementById('batchPlayersList');
      const key = kw.trim().toLowerCase();
      const filtered = key
        ? candidates.filter(
            (p) =>
              (p.name || '').toLowerCase().includes(key) ||
              (p.student_id || '').toLowerCase().includes(key) ||
              (p.class_name || '').toLowerCase().includes(key)
          )
        : candidates;

      if (!filtered.length) {
        box.innerHTML =
          '<div style="grid-column:1/-1;text-align:center;color:var(--text-muted);padding:24px;font-size:13.5px;">暂无可添加的现役球员</div>';
        return;
      }

      box.innerHTML = filtered
        .map(
          (p) => `
        <label style="display:flex;align-items:center;gap:10px;padding:9px 10px;border:1px solid ${selectedSet.has(p.id) ? 'var(--xjtu-blue)' : 'var(--border-color)'};border-radius:var(--radius-sm);background:${selectedSet.has(p.id) ? '#eef5fc' : '#fafcff'};cursor:pointer;">
          <input type="checkbox" data-batch-pid="${p.id}" ${selectedSet.has(p.id) ? 'checked' : ''}>
          <img src="${escapeHtml(p.photo_url || '/assets/player-default.svg')}" alt="" style="width:34px;height:34px;border-radius:50%;object-fit:cover;flex-shrink:0;border:1px solid var(--border-color);">
          <div style="min-width:0;flex:1;">
            <div style="font-weight:700;font-size:13.5px;display:flex;align-items:center;gap:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              ${renderJerseyBadge(p.jersey_number, true)}<span class="player-name-text" style="overflow:hidden;text-overflow:ellipsis;">${escapeHtml(p.name)}</span>${renderPlayerRoleBadges({ isSpecial: p.is_special_athlete })}
            </div>
            <div style="font-size:11.5px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              ${[p.class_name, p.student_id].filter(Boolean).map(escapeHtml).join(' · ') || '现役队员'}
            </div>
          </div>
        </label>
      `
        )
        .join('');

      box.querySelectorAll('[data-batch-pid]').forEach((chk) => {
        chk.addEventListener('change', () => {
          const pid = Number(chk.getAttribute('data-batch-pid'));
          if (chk.checked) selectedSet.add(pid);
          else selectedSet.delete(pid);
          const lbl = chk.closest('label');
          if (lbl) {
            lbl.style.borderColor = chk.checked ? 'var(--xjtu-blue)' : 'var(--border-color)';
            lbl.style.background = chk.checked ? '#eef5fc' : '#fafcff';
          }
          updateConfirmText();
        });
      });
    }

    renderCandidateList('');

    document.getElementById('batchPlayerSearch').addEventListener('input', (e) => {
      renderCandidateList(e.target.value);
    });

    document.getElementById('batchSelectAllChk').addEventListener('change', (e) => {
      const checked = e.target.checked;
      document.querySelectorAll('#batchPlayersList [data-batch-pid]').forEach((chk) => {
        const pid = Number(chk.getAttribute('data-batch-pid'));
        chk.checked = checked;
        if (checked) selectedSet.add(pid);
        else selectedSet.delete(pid);
        const lbl = chk.closest('label');
        if (lbl) {
          lbl.style.borderColor = checked ? 'var(--xjtu-blue)' : 'var(--border-color)';
          lbl.style.background = checked ? '#eef5fc' : '#fafcff';
        }
      });
      updateConfirmText();
    });

    document.getElementById('batchCancelBtn').addEventListener('click', getCtx().closeModal);
    document.getElementById('batchConfirmBtn').addEventListener('click', async () => {
      if (!selectedSet.size) return showToast('请至少勾选一名球员', 'warning');
      try {
        const res = await apiFetch(`/api/admin/archives/${archiveId}/rosters/batch`, {
          method: 'POST',
          body: { team_id: tid, player_ids: Array.from(selectedSet) },
        });
        showToast(res.message || '批量添加成功', 'success');
        getCtx().closeModal();
        if (typeof onSaved === 'function') onSaved();
      } catch (err) {
        showToast(err.message || '批量添加失败', 'error');
      }
    });
  }

  /* ---------- 新增 / 编辑比赛弹窗（仅列本届参赛球队 + 阶段联动组别/轮次/淘汰赛配置 + 裁判组指派） ---------- */
  function openMatchModal(archiveId, existing, allTeams, enrolledTeams, refereesList, knockoutConfig, onSaved) {
    if (typeof refereesList === 'function') {
      onSaved = refereesList;
      refereesList = [];
      knockoutConfig = null;
    } else if (typeof knockoutConfig === 'function') {
      onSaved = knockoutConfig;
      knockoutConfig = null;
    }
    const safeRefs = [...(Array.isArray(refereesList) ? refereesList : [])].sort(compareAdminReferees);
    const safeKo = knockoutConfig && typeof knockoutConfig === 'object' ? knockoutConfig : {};
    const buildRefOpts = (selectedId, includeInactive = false) => {
      const selNum = Number(selectedId || 0);
      return (
        '<option value="">暂未指派</option>' +
        safeRefs
          .filter((r) => includeInactive || r.status !== '离任' || (selNum > 0 && Number(r.id) === selNum))
          .map(
            (r) =>
              `<option value="${r.id}" ${selNum === Number(r.id) ? 'selected' : ''}>${escapeHtml(r.name)}${r.level ? ` (${escapeHtml(r.level)})` : ''}${r.status === '离任' ? ' [离任]' : ''}</option>`
          )
          .join('')
      );
    };
    const isEdit = Boolean(existing);
    const enrolledList = (Array.isArray(enrolledTeams) ? enrolledTeams : []).map((t) => ({
      id: Number(t.team_id),
      team_id: Number(t.team_id),
      name: t.name,
      category: t.category || '',
      group_name: t.group_name || '',
      players: Array.isArray(t.players) ? t.players : [],
      isLegacy: false,
    }));
    const enrolledIds = new Set(enrolledList.map((t) => t.id));
    const selectableTeams = [...enrolledList];

    // 编辑历史比赛时若原参赛球队后续被移出名单，仅保留该场已选球队以免数据丢失
    if (isEdit) {
      [Number(existing.home_team_id || 0), Number(existing.away_team_id || 0)].forEach((tid) => {
        if (tid && !enrolledIds.has(tid)) {
          const found = (allTeams || []).find((t) => Number(t.id) === tid);
          if (found) {
            enrolledIds.add(tid);
            selectableTeams.push({
              id: tid,
              team_id: tid,
              name: found.name,
              category: found.category || '',
              group_name: '',
              players: [],
              isLegacy: true,
            });
          }
        }
      });
    }

    const teamOpts = (selectedId) =>
      selectableTeams
        .map(
          (t) =>
            `<option value="${t.id}" ${Number(selectedId) === t.id ? 'selected' : ''}>${escapeHtml(t.name)}${t.group_name ? ` [${escapeHtml(t.group_name)}]` : ''}${t.isLegacy ? '（已移出本届参赛名单）' : ''}</option>`
        )
        .join('');

    const noEnoughEnrolledWarn =
      enrolledList.length < 2
        ? `<div style="padding:10px 12px;margin-bottom:14px;border-radius:var(--radius-sm);background:#fffbeb;border:1px solid #f59e0b;color:#92400e;font-size:13px;font-weight:600;">当前本届赛事仅添加了 ${enrolledList.length} 支参赛球队。请先在「参赛球队与名单」中添加参赛球队，再排期比赛。</div>`
        : '';

    const initCompleted = existing && existing.status === 'completed';
    const rawTime = String(existing ? existing.match_time || '' : '').trim();
    const dateMatch = rawTime.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    const clockMatch = rawTime.match(/(\d{1,2}):(\d{2})/);
    const initDate = dateMatch
      ? `${dateMatch[1]}-${dateMatch[2].padStart(2, '0')}-${dateMatch[3].padStart(2, '0')}`
      : new Date().toISOString().slice(0, 10);
    const initClock = clockMatch ? `${clockMatch[1].padStart(2, '0')}:${clockMatch[2]}` : isEdit ? '' : '12:30';
    const initStage = existing && existing.stage ? existing.stage : '小组赛';
    const existingRoundRaw = String(existing ? existing.round_name || '' : '').trim();

    // 1. 构建小组赛「组别」与「轮次」下拉选项，并反向解析已有轮次名称
    const enrolledGroupSet = new Set();
    enrolledList.forEach((t) => {
      const gn = String(t.group_name || '').trim();
      if (gn) enrolledGroupSet.add(gn);
    });
    const defaultGroups = ['A组', 'B组', 'C组', 'D组', 'E组', 'F组', 'G组', 'H组'];
    const groupOptions = Array.from(new Set([...Array.from(enrolledGroupSet).sort(compareAdminGroupNames), ...defaultGroups]));
    const baseGroupRounds = Array.from({ length: 14 }, (_, i) => `第${i + 1}轮`).concat(['补赛']);
    const groupRoundOptions = [...baseGroupRounds];

    let initGroupVal = '';
    let initGroupRoundVal = '';
    if (initStage === '小组赛') {
      if (existingRoundRaw) {
        const mBoth = existingRoundRaw.match(/^([A-Za-z0-9\u4e00-\u9fa5]+?组)\s*(第\s*\d+\s*轮|补赛)$/);
        const mRoundOnly = existingRoundRaw.match(/^(第\s*\d+\s*轮|补赛)$/);
        const mGroupOnly = existingRoundRaw.match(/^([A-Za-z0-9\u4e00-\u9fa5]+?组)$/);
        if (mBoth) {
          initGroupVal = mBoth[1].trim();
          initGroupRoundVal = mBoth[2].replace(/\s+/g, '');
        } else if (mRoundOnly) {
          initGroupRoundVal = mRoundOnly[1].replace(/\s+/g, '');
          const hTeam = enrolledList.find((t) => t.id === Number(existing && existing.home_team_id));
          const aTeam = enrolledList.find((t) => t.id === Number(existing && existing.away_team_id));
          if (hTeam && hTeam.group_name && (!aTeam || !aTeam.group_name || aTeam.group_name === hTeam.group_name)) {
            initGroupVal = hTeam.group_name;
          }
        } else if (mGroupOnly) {
          initGroupVal = mGroupOnly[1].trim();
        } else {
          initGroupRoundVal = existingRoundRaw;
        }
      } else if (!isEdit) {
        initGroupVal = enrolledGroupSet.size > 0 ? Array.from(enrolledGroupSet).sort(compareAdminGroupNames)[0] : 'A组';
        initGroupRoundVal = '第1轮';
      }
    } else {
      initGroupVal = enrolledGroupSet.size > 0 ? Array.from(enrolledGroupSet).sort(compareAdminGroupNames)[0] : 'A组';
      initGroupRoundVal = '第1轮';
    }
    if (initGroupVal && !groupOptions.includes(initGroupVal)) groupOptions.unshift(initGroupVal);
    if (initGroupRoundVal && !groupRoundOptions.includes(initGroupRoundVal)) groupRoundOptions.unshift(initGroupRoundVal);

    // 2. 根据本届赛事已配置的淘汰赛赛制动态生成「淘汰赛轮次」选项
    const koRoundOptions = [];
    const pushKoOpt = (lbl) => {
      const s = String(lbl || '').trim();
      if (s && !koRoundOptions.includes(s)) koRoundOptions.push(s);
    };
    if (safeKo.enabled) {
      const koSchema = buildKnockoutBracketSchema(
        safeKo.format === 'double' ? 'double' : 'single',
        [4, 8, 16].includes(Number(safeKo.team_count)) ? Number(safeKo.team_count) : 8,
        safeKo.has_third_place !== false
      );
      koSchema.sections.forEach((sec) => {
        (sec.rounds || []).forEach((rd) => {
          if (sec.key === 'final') {
            (rd.slots || []).forEach((sl) => pushKoOpt(sl.label));
          } else {
            if (koSchema.thirdPlace && rd.title === '总决赛') {
              pushKoOpt(koSchema.thirdPlace.label);
            }
            pushKoOpt(rd.title);
          }
        });
      });
    } else {
      ['1/8 决赛', '1/4 决赛', '半决赛', '三四名决赛', '总决赛'].forEach(pushKoOpt);
    }
    let initKoRoundVal = initStage === '淘汰赛' ? existingRoundRaw : '';
    if (initKoRoundVal && !koRoundOptions.includes(initKoRoundVal)) {
      koRoundOptions.unshift(initKoRoundVal);
    }
    if (!initKoRoundVal && koRoundOptions.length) {
      initKoRoundVal = koRoundOptions[0];
    }

    const MATCH_VENUE_PRESETS = [
      '兴庆校区-东南足球场',
      '兴庆校区-西南足球场',
      '创新港校区-1号巨构东侧足球场',
    ];
    const existingVenue = String(existing ? existing.venue || '' : '').trim();
    const isPresetVenue = MATCH_VENUE_PRESETS.includes(existingVenue);
    const isOtherVenue = Boolean(existingVenue && !isPresetVenue);
    const initVenueSel = isPresetVenue ? existingVenue : isOtherVenue ? '其他' : '';

    getCtx().openModal({
      title: isEdit ? '编辑比赛赛程' : '新增比赛',
      bodyHtml: `
        ${noEnoughEnrolledWarn}
        <div class="form-row-2">
          <div class="form-group">
            <label class="form-label" for="mtMatchNo">场序号</label>
            <input type="text" inputmode="numeric" class="form-input" id="mtMatchNo" value="${escapeHtml(existing ? existing.match_no || '' : '')}" placeholder="数字，如：1">
          </div>
          <div class="form-group">
            <label class="form-label" for="mtStage">比赛阶段</label>
            <select class="form-select" id="mtStage">
              ${['小组赛', '淘汰赛', '联赛', '其他']
                .map((st) => `<option value="${st}" ${initStage === st ? 'selected' : ''}>${st}</option>`)
                .join('')}
            </select>
          </div>
        </div>

        <div id="mtRoundGroupWrap" class="form-row-2 ${initStage === '小组赛' ? '' : 'hidden'}">
          <div class="form-group">
            <label class="form-label" for="mtGroupSelect">组别</label>
            <select class="form-select" id="mtGroupSelect">
              <option value="" ${!initGroupVal ? 'selected' : ''}>不指定组别</option>
              ${groupOptions
                .map((g) => `<option value="${escapeHtml(g)}" ${initGroupVal === g ? 'selected' : ''}>${escapeHtml(g)}</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="mtGroupRoundSelect">轮次</label>
            <select class="form-select" id="mtGroupRoundSelect">
              <option value="" ${!initGroupRoundVal ? 'selected' : ''}>请选择轮次...</option>
              ${groupRoundOptions
                .map((r) => `<option value="${escapeHtml(r)}" ${initGroupRoundVal === r ? 'selected' : ''}>${escapeHtml(r)}</option>`)
                .join('')}
            </select>
          </div>
        </div>

        <div id="mtRoundKoWrap" class="form-group ${initStage === '淘汰赛' ? '' : 'hidden'}">
          <label class="form-label" for="mtKoRoundSelect">淘汰赛轮次</label>
          <select class="form-select" id="mtKoRoundSelect">
            <option value="">请选择轮次...</option>
            ${koRoundOptions
              .map((r) => `<option value="${escapeHtml(r)}" ${initKoRoundVal === r ? 'selected' : ''}>${escapeHtml(r)}</option>`)
              .join('')}
          </select>
        </div>

        <div id="mtRoundFreeWrap" class="form-group ${initStage !== '小组赛' && initStage !== '淘汰赛' ? '' : 'hidden'}">
          <label class="form-label" for="mtRound">轮次名称</label>
          <input type="text" class="form-input" id="mtRound" value="${escapeHtml(initStage !== '小组赛' && initStage !== '淘汰赛' ? existingRoundRaw : '')}" placeholder="如：第1轮 / 揭幕战 / 友谊赛">
        </div>

        <div class="form-group">
          <label class="form-label" for="mtVenueSelect">场地</label>
          <select class="form-select" id="mtVenueSelect">
            <option value="" ${!initVenueSel ? 'selected' : ''}>请选择场地...</option>
            ${MATCH_VENUE_PRESETS.map(
              (v) => `<option value="${escapeHtml(v)}" ${initVenueSel === v ? 'selected' : ''}>${escapeHtml(v)}</option>`
            ).join('')}
            <option value="其他" ${initVenueSel === '其他' ? 'selected' : ''}>其他</option>
          </select>
          <input type="text" class="form-input ${isOtherVenue ? '' : 'hidden'}" id="mtVenueCustom" style="margin-top:8px;" value="${escapeHtml(isOtherVenue ? existingVenue : '')}" placeholder="请输入自定义场地名称">
        </div>

        <div class="form-row-2">
          <div class="form-group">
            <label class="form-label" for="mtDate">比赛日期 *</label>
            <input type="date" class="form-input" id="mtDate" value="${escapeHtml(initDate)}">
          </div>
          <div class="form-group">
            <label class="form-label" for="mtClock">开球时间</label>
            <input type="time" class="form-input" id="mtClock" value="${escapeHtml(initClock)}">
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-group">
            <label class="form-label" for="mtHomeTeam">主队 *</label>
            <select class="form-select" id="mtHomeTeam">
              <option value="">请选择主队...</option>
              ${teamOpts(existing ? existing.home_team_id : 0)}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="mtAwayTeam">客队 *</label>
            <select class="form-select" id="mtAwayTeam">
              <option value="">请选择客队...</option>
              ${teamOpts(existing ? existing.away_team_id : 0)}
            </select>
          </div>
        </div>

        ${
          !isEdit
            ? `<div class="form-group">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:10px 12px;border:1px solid #cbdcf5;border-radius:var(--radius-sm);background:#f8fbff;">
                  <div>
                    <strong style="font-size:13.5px;color:var(--xjtu-blue-dark);">首发阵容</strong>
                    <span id="mtLineupSummary" style="font-size:12.5px;color:var(--text-secondary);margin-left:8px;"></span>
                  </div>
                  <button type="button" class="btn btn-outline btn-sm" id="mtToggleLineupBtn">填写首发</button>
                </div>
                <div id="mtLineupPanel" class="hidden" style="margin-top:10px;"></div>
              </div>`
            : ''
        }

        <div class="form-group">
          <label class="form-label" for="mtStatus">比赛状态</label>
          <select class="form-select" id="mtStatus">
            <option value="scheduled" ${!initCompleted ? 'selected' : ''}>未开始</option>
            <option value="completed" ${initCompleted ? 'selected' : ''}>已完赛</option>
          </select>
        </div>

        <div id="mtScoreBox" class="${initCompleted ? '' : 'hidden'}">
          <div class="form-row-2">
            <div class="form-group">
              <label class="form-label" for="mtHomeScore">主队比分</label>
              <input type="number" min="0" class="form-input" id="mtHomeScore" value="${existing && existing.home_score !== null ? existing.home_score : 0}">
            </div>
            <div class="form-group">
              <label class="form-label" for="mtAwayScore">客队比分</label>
              <input type="number" min="0" class="form-input" id="mtAwayScore" value="${existing && existing.away_score !== null ? existing.away_score : 0}">
            </div>
          </div>
          <div class="form-row-2">
            <div class="form-group">
              <label class="form-label" for="mtHomePen">主队点球大战</label>
              <input type="number" min="0" class="form-input" id="mtHomePen" value="${existing && existing.home_penalty_score !== null ? existing.home_penalty_score : ''}" placeholder="无点球大战留空">
            </div>
            <div class="form-group">
              <label class="form-label" for="mtAwayPen">客队点球大战</label>
              <input type="number" min="0" class="form-input" id="mtAwayPen" value="${existing && existing.away_penalty_score !== null ? existing.away_penalty_score : ''}" placeholder="无点球大战留空">
            </div>
          </div>
        </div>

        <div class="form-group">
          <div style="padding:10px 12px;border:1px solid var(--border-color);border-radius:var(--radius-sm);background:#fafcff;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
              <div style="font-size:13px;font-weight:800;color:var(--xjtu-blue-dark);">裁判组指派</div>
              <label class="checkbox-inline" style="font-size:12.5px;font-weight:500;white-space:nowrap;">
                <input type="checkbox" id="mtRefShowInactive"> 显示离任裁判员
              </label>
            </div>
            <div class="form-row-2" style="margin-bottom:8px;">
              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label" for="mtRefMain">主裁判</label>
                <select class="form-select" id="mtRefMain">${buildRefOpts(existing ? existing.referee_id : 0, false)}</select>
              </div>
              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label" for="mtRefAr1">第一助理裁判</label>
                <select class="form-select" id="mtRefAr1">${buildRefOpts(existing ? existing.assistant_referee_1_id : 0, false)}</select>
              </div>
            </div>
            <div class="form-row-2">
              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label" for="mtRefAr2">第二助理裁判</label>
                <select class="form-select" id="mtRefAr2">${buildRefOpts(existing ? existing.assistant_referee_2_id : 0, false)}</select>
              </div>
              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label" for="mtRefFourth">第四官员</label>
                <select class="form-select" id="mtRefFourth">${buildRefOpts(existing ? existing.fourth_official_id : 0, false)}</select>
              </div>
            </div>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="mtReplayUrl">比赛回放链接</label>
          <input type="url" class="form-input" id="mtReplayUrl" value="${escapeHtml(existing && existing.replay_url ? existing.replay_url : '')}" placeholder="https://...（可选，已完赛详情页显示观看回放按钮）">
        </div>

        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="mtNotes">备注</label>
          <input type="text" class="form-input" id="mtNotes" value="${escapeHtml(existing ? existing.notes : '')}" placeholder="可选">
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="mtCancelBtn">取消</button>
        <button type="button" class="btn btn-primary" id="mtSaveBtn">${isEdit ? '保存修改' : '添加比赛'}</button>
      `,
    });

    const stageSel = document.getElementById('mtStage');
    const roundGroupWrap = document.getElementById('mtRoundGroupWrap');
    const roundKoWrap = document.getElementById('mtRoundKoWrap');
    const roundFreeWrap = document.getElementById('mtRoundFreeWrap');
    const groupSel = document.getElementById('mtGroupSelect');
    const groupRoundSel = document.getElementById('mtGroupRoundSelect');
    const koRoundSel = document.getElementById('mtKoRoundSelect');
    let groupManuallyChosen = isEdit;

    function syncStageRoundUi() {
      const st = stageSel.value;
      roundGroupWrap.classList.toggle('hidden', st !== '小组赛');
      roundKoWrap.classList.toggle('hidden', st !== '淘汰赛');
      roundFreeWrap.classList.toggle('hidden', st === '小组赛' || st === '淘汰赛');
    }
    stageSel.addEventListener('change', syncStageRoundUi);
    groupSel.addEventListener('change', () => {
      groupManuallyChosen = true;
    });

    const mtRefShowInactiveChk = document.getElementById('mtRefShowInactive');
    if (mtRefShowInactiveChk) {
      mtRefShowInactiveChk.addEventListener('change', () => {
        const inc = mtRefShowInactiveChk.checked;
        ['mtRefMain', 'mtRefAr1', 'mtRefAr2', 'mtRefFourth'].forEach((sid) => {
          const sel = document.getElementById(sid);
          if (!sel) return;
          const curVal = sel.value;
          sel.innerHTML = buildRefOpts(curVal, inc);
          sel.value = curVal;
        });
      });
    }

    const homeTeamSel = document.getElementById('mtHomeTeam');
    const awayTeamSel = document.getElementById('mtAwayTeam');
    const lineupPanel = document.getElementById('mtLineupPanel');
    const lineupSummary = document.getElementById('mtLineupSummary');
    const toggleLineupBtn = document.getElementById('mtToggleLineupBtn');

    const homeLineupSet = new Set(
      existing && existing.lineups && Array.isArray(existing.lineups.home)
        ? existing.lineups.home.map((x) => Number(x.player_id))
        : []
    );
    const awayLineupSet = new Set(
      existing && existing.lineups && Array.isArray(existing.lineups.away)
        ? existing.lineups.away.map((x) => Number(x.player_id))
        : []
    );
    let lineupTouched = false;

    const enrolledById = new Map(enrolledList.map((t) => [Number(t.team_id), t]));
    function autoSyncGroupFromTeams() {
      if (stageSel.value !== '小组赛' || groupManuallyChosen) return;
      const hTeam = enrolledById.get(Number(homeTeamSel.value || 0));
      const aTeam = enrolledById.get(Number(awayTeamSel.value || 0));
      const detected = (hTeam && hTeam.group_name) || (aTeam && aTeam.group_name) || '';
      if (detected && Array.from(groupSel.options).some((o) => o.value === detected)) {
        groupSel.value = detected;
      }
    }
    homeTeamSel.addEventListener('change', autoSyncGroupFromTeams);
    awayTeamSel.addEventListener('change', autoSyncGroupFromTeams);

    function syncInlineLineupSummary() {
      if (lineupSummary) {
        lineupSummary.textContent = `主队 ${homeLineupSet.size} / 11 人 · 客队 ${awayLineupSet.size} / 11 人`;
      }
    }
    function renderInlineLineupPicker() {
      const hId = Number(homeTeamSel.value || 0);
      const aId = Number(awayTeamSel.value || 0);
      const hTeam = enrolledById.get(hId);
      const aTeam = enrolledById.get(aId);
      lineupPanel.innerHTML = buildDualLineupPickerHtml(
        hTeam ? hTeam.name : '主队',
        hTeam ? hTeam.players || [] : [],
        homeLineupSet,
        aTeam ? aTeam.name : '客队',
        aTeam ? aTeam.players || [] : [],
        awayLineupSet
      );
      bindDualLineupPickerEvents(lineupPanel, homeLineupSet, awayLineupSet, () => {
        lineupTouched = true;
        syncInlineLineupSummary();
      });
      syncInlineLineupSummary();
    }

    syncInlineLineupSummary();
    if (toggleLineupBtn && lineupPanel) {
      toggleLineupBtn.addEventListener('click', () => {
        const hId = Number(homeTeamSel.value || 0);
        const aId = Number(awayTeamSel.value || 0);
        if (!hId || !aId) {
          showToast('请先选择主队和客队', 'warning');
          return;
        }
        const willOpen = lineupPanel.classList.contains('hidden');
        lineupPanel.classList.toggle('hidden', !willOpen);
        toggleLineupBtn.textContent = willOpen ? '收起首发' : '填写首发';
        if (willOpen) renderInlineLineupPicker();
      });
      homeTeamSel.addEventListener('change', () => {
        homeLineupSet.clear();
        lineupTouched = true;
        syncInlineLineupSummary();
        if (!lineupPanel.classList.contains('hidden')) renderInlineLineupPicker();
      });
      awayTeamSel.addEventListener('change', () => {
        awayLineupSet.clear();
        lineupTouched = true;
        syncInlineLineupSummary();
        if (!lineupPanel.classList.contains('hidden')) renderInlineLineupPicker();
      });
    }

    const venueSel = document.getElementById('mtVenueSelect');
    const venueCustom = document.getElementById('mtVenueCustom');
    venueSel.addEventListener('change', () => {
      const showCustom = venueSel.value === '其他';
      venueCustom.classList.toggle('hidden', !showCustom);
      if (showCustom) venueCustom.focus();
    });

    const statusSel = document.getElementById('mtStatus');
    statusSel.addEventListener('change', () => {
      document.getElementById('mtScoreBox').classList.toggle('hidden', statusSel.value !== 'completed');
    });

    document.getElementById('mtCancelBtn').addEventListener('click', getCtx().closeModal);
    document.getElementById('mtSaveBtn').addEventListener('click', async () => {
      const st = statusSel.value;
      const stageVal = stageSel.value;
      let composedRound = '';
      if (stageVal === '小组赛') {
        const gVal = groupSel.value.trim();
        const rVal = groupRoundSel.value.trim();
        composedRound = gVal && rVal ? `${gVal}${rVal}` : gVal || rVal;
      } else if (stageVal === '淘汰赛') {
        composedRound = koRoundSel.value.trim();
      } else {
        composedRound = document.getElementById('mtRound').value.trim();
      }
      const dStr = document.getElementById('mtDate').value.trim();
      const cStr = document.getElementById('mtClock').value.trim();
      const matchTime = dStr ? (cStr ? `${dStr} ${cStr}` : dStr) : cStr;
      const venueVal = venueSel.value === '其他' ? venueCustom.value.trim() : venueSel.value.trim();
      if (venueSel.value === '其他' && !venueVal) {
        showToast('请手动填写场地名称', 'warning');
        venueCustom.focus();
        return;
      }
      const replayUrl = document.getElementById('mtReplayUrl').value.trim();
      if (replayUrl && !/^https?:\/\//i.test(replayUrl)) {
        showToast('回放链接需以 http:// 或 https:// 开头', 'warning');
        document.getElementById('mtReplayUrl').focus();
        return;
      }
      const payload = {
        match_no: document.getElementById('mtMatchNo').value.trim(),
        stage: stageVal,
        round_name: composedRound,
        match_time: matchTime,
        venue: venueVal,
        home_team_id: Number(homeTeamSel.value || 0),
        away_team_id: Number(awayTeamSel.value || 0),
        status: st,
        home_score: st === 'completed' ? document.getElementById('mtHomeScore').value : null,
        away_score: st === 'completed' ? document.getElementById('mtAwayScore').value : null,
        home_penalty_score: st === 'completed' ? document.getElementById('mtHomePen').value : null,
        away_penalty_score: st === 'completed' ? document.getElementById('mtAwayPen').value : null,
        referee_id: document.getElementById('mtRefMain').value || null,
        assistant_referee_1_id: document.getElementById('mtRefAr1').value || null,
        assistant_referee_2_id: document.getElementById('mtRefAr2').value || null,
        fourth_official_id: document.getElementById('mtRefFourth').value || null,
        replay_url: replayUrl,
        notes: document.getElementById('mtNotes').value.trim(),
      };
      if (lineupTouched || homeLineupSet.size > 0 || awayLineupSet.size > 0) {
        payload.home_lineup_ids = Array.from(homeLineupSet);
        payload.away_lineup_ids = Array.from(awayLineupSet);
      }
      try {
        // 保存前执行跨赛事场地 / 裁判 / 球队同日排班冲突检测
        if (payload.match_time) {
          const cfRes = await apiFetch('/api/admin/matches/check-conflicts', {
            method: 'POST',
            body: { ...payload, exclude_match_id: isEdit ? existing.id : 0 },
          }).catch(() => ({ conflicts: [] }));
          const conflicts = Array.isArray(cfRes && cfRes.conflicts) ? cfRes.conflicts : [];
          if (conflicts.length > 0) {
            const summaryText = conflicts
              .slice(0, 6)
              .map((c) => `• [${c.label}] ${c.detail}${c.archive_title ? `（${c.archive_title}）` : ''}`)
              .join('\n');
            const proceed = await getCtx().confirmDanger({
              title: `检测到 ${conflicts.length} 处排班冲突`,
              targetName: `${payload.match_time}${payload.venue ? ` · ${payload.venue}` : ''}`,
              message: summaryText,
              impact: conflicts.length > 6 ? `另有 ${conflicts.length - 6} 处冲突未展开显示，确认仍要继续保存吗？` : '确认忽略上述冲突并继续保存该场比赛吗？',
              recoverable: true,
              tone: 'warn',
              confirmText: '忽略冲突仍保存',
            });
            if (!proceed) return;
          }
        }
        if (isEdit) {
          await apiFetch(`/api/admin/matches/${existing.id}`, { method: 'PUT', body: payload });
          showToast('比赛已更新', 'success');
        } else {
          await apiFetch(`/api/admin/archives/${archiveId}/matches`, { method: 'POST', body: payload });
          showToast('比赛已添加', 'success');
        }
        getCtx().closeModal();
        if (typeof onSaved === 'function') onSaved();
      } catch (err) {
        showToast(err.message || '保存失败', 'error');
      }
    });
  }

  /* ---------- 批量赛程图 / 赛果图生成范围选择弹窗（全部 / 某日） ---------- */

  global._AdminFootballCompetition = {
    renderArchiveCompetitionPanel,
  };
})(window);
