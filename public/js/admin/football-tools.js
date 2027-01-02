/* =========================================================
   交大足协管理后台 - 海报导出、自动编排赛程、阵容事件录入与批量导入模块
   ========================================================= */
(function (global) {
  const { apiFetch, escapeHtml, showToast, copyText } = global.AppApi;
  const shared = global._AdminFootballShared;
  const getCtx = () => shared.getCtx();
  const {
    renderEventSvgIcon,
    renderPlayerRoleBadges,
    renderJerseyBadge,
    groupAdminTimelineEventsByTime,
    groupAdminSideEventsByPlayer,
    renderAdminMergedBucketHtml,
    compareAdminGroupNames,
  } = shared;

  function openMatchBoardPosterModal(mode, archive, matches) {
    const isResults = mode === 'results';
    const baseList = (Array.isArray(matches) ? matches : []).filter((m) =>
      isResults ? m.status === 'completed' : true
    );
    if (!baseList.length) {
      showToast(isResults ? '当前赛事暂无已完赛赛果' : '当前赛事暂无赛程', 'warning');
      return;
    }

    const wdLabels = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    const pad2 = (n) => String(n).padStart(2, '0');
    const getDateKey = (raw) => {
      const m = String(raw || '').trim().match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
      if (!m) return '';
      return `${m[1]}-${pad2(parseInt(m[2], 10))}-${pad2(parseInt(m[3], 10))}`;
    };
    const dateCountMap = new Map();
    for (const m of baseList) {
      const dk = getDateKey(m.match_time);
      if (!dk) continue;
      dateCountMap.set(dk, (dateCountMap.get(dk) || 0) + 1);
    }
    const dateEntries = Array.from(dateCountMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([dateStr, count]) => {
        const dt = new Date(`${dateStr}T00:00:00Z`);
        return { dateStr, count, weekday: wdLabels[dt.getUTCDay()] || '' };
      });

    const now = new Date();
    const todayStr = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
    let defaultDate = '';
    if (dateEntries.length) {
      if (isResults) {
        defaultDate = dateEntries[dateEntries.length - 1].dateStr;
      } else {
        const exact = dateEntries.find((d) => d.dateStr === todayStr);
        const upcoming = dateEntries.find((d) => d.dateStr >= todayStr);
        defaultDate = (exact || upcoming || dateEntries[dateEntries.length - 1]).dateStr;
      }
    }

    const kindLabel = isResults ? '赛果' : '赛程';
    const submitLabel = isResults ? '生成赛果图' : '生成赛程图';
    const defaultShowScorers = isResults && baseList.length <= 12;

    getCtx().openModal({
      title: `一键生成${kindLabel}图`,
      size: 'sm',
      bodyHtml: `
        <div class="form-group">
          <label class="form-label">选择生成范围</label>
          <div class="poster-scope-grid">
            <label class="poster-scope-option is-active" data-poster-scope-card="all">
              <input type="radio" name="posterScope" value="all" checked>
              <span>全部${kindLabel}（${baseList.length} 场）</span>
            </label>
            <label class="poster-scope-option${dateEntries.length ? '' : ' is-disabled'}" data-poster-scope-card="day">
              <input type="radio" name="posterScope" value="day" ${dateEntries.length ? '' : 'disabled'}>
              <span>某日${kindLabel}</span>
            </label>
          </div>
        </div>

        <div class="form-group hidden" id="posterDayWrap">
          <label class="form-label" for="posterDateSelect">选择比赛日期</label>
          <select class="form-select" id="posterDateSelect">
            ${dateEntries
              .map(
                (d) =>
                  `<option value="${escapeHtml(d.dateStr)}" ${d.dateStr === defaultDate ? 'selected' : ''}>${escapeHtml(d.dateStr)} ${escapeHtml(d.weekday)}（${d.count} 场）</option>`
              )
              .join('')}
          </select>
        </div>

        ${
          isResults
            ? `<div class="form-group">
                <label class="checkbox-inline">
                  <input type="checkbox" id="posterShowScorersChk" ${defaultShowScorers ? 'checked' : ''}>
                  <span>显示进球球员明细（场次较多时建议仅在单日赛果图开启）</span>
                </label>
              </div>`
            : ''
        }

        <div id="posterScopeHint" style="padding:9px 12px;border-radius:var(--radius-sm);background:#f8fbff;border:1px solid #d4e3f8;font-size:13px;color:var(--xjtu-blue-dark);">
          将生成全部 ${baseList.length} 场${kindLabel}的高清长图（PNG 格式，支持预览与下载）。
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="posterModalCancelBtn">取消</button>
        <button type="button" class="btn btn-primary" id="posterGenerateSubmitBtn">${submitLabel}</button>
      `,
    });

    const modalRoot = (getCtx() && getCtx().modalBody) || document.getElementById('modalBody');
    const dayWrap = document.getElementById('posterDayWrap');
    const dateSel = document.getElementById('posterDateSelect');
    const hintEl = document.getElementById('posterScopeHint');
    const scorersChk = document.getElementById('posterShowScorersChk');

    const syncScopeUi = () => {
      const checked = modalRoot.querySelectorAll('[name="posterScope"]:checked')[0];
      const scope = checked ? checked.value : 'all';
      modalRoot.querySelectorAll('[data-poster-scope-card]').forEach((card) => {
        card.classList.toggle('is-active', card.getAttribute('data-poster-scope-card') === scope);
      });
      if (dayWrap) dayWrap.classList.toggle('hidden', scope !== 'day');
      if (scope === 'day' && dateSel) {
        const picked = dateEntries.find((d) => d.dateStr === dateSel.value);
        const cnt = picked ? picked.count : 0;
        if (hintEl) hintEl.textContent = `将生成 ${dateSel.value} 当日 ${cnt} 场${kindLabel}的高清 PNG 图片。`;
        if (isResults && scorersChk && !scorersChk.dataset.touched) {
          scorersChk.checked = true;
        }
      } else if (hintEl) {
        hintEl.textContent = `将生成全部 ${baseList.length} 场${kindLabel}的高清长图（PNG 格式，支持预览与下载）。`;
      }
    };

    if (scorersChk) {
      scorersChk.addEventListener('change', () => {
        scorersChk.dataset.touched = '1';
      });
    }
    modalRoot.querySelectorAll('[name="posterScope"]').forEach((r) => {
      r.addEventListener('change', syncScopeUi);
    });
    if (dateSel) dateSel.addEventListener('change', syncScopeUi);

    document.getElementById('posterModalCancelBtn').addEventListener('click', getCtx().closeModal);

    document.getElementById('posterGenerateSubmitBtn').addEventListener('click', async () => {
      if (!global.PosterGenerator) {
        showToast('海报生成器未加载，请刷新页面后重试', 'error');
        return;
      }
      const checked = modalRoot.querySelectorAll('[name="posterScope"]:checked')[0];
      const scope = checked ? checked.value : 'all';
      const selectedDate = scope === 'day' && dateSel ? dateSel.value : '';
      if (scope === 'day' && !selectedDate) {
        showToast('请先选择比赛日期', 'warning');
        return;
      }

      const btn = document.getElementById('posterGenerateSubmitBtn');
      btn.disabled = true;
      btn.classList.add('is-generating');
      btn.textContent = '生成中';
      await new Promise((resolve) => {
        if (typeof global.requestAnimationFrame === 'function') {
          global.requestAnimationFrame(() => setTimeout(resolve, 0));
        } else {
          setTimeout(resolve, 0);
        }
      });

      try {
        const fn = isResults
          ? global.PosterGenerator.openResultsPoster
          : global.PosterGenerator.openSchedulePoster;
        if (typeof fn !== 'function') {
          throw new Error('当前页面海报生成组件版本过旧，请刷新页面后重试');
        }
        await fn({
          scope,
          dateStr: selectedDate,
          archive,
          matches: baseList,
          showScorers: Boolean(scorersChk && scorersChk.checked),
        });
      } catch (err) {
        showToast(err.message || `生成${kindLabel}图失败`, 'error');
      } finally {
        btn.classList.remove('is-generating');
        btn.disabled = false;
        btn.textContent = submitLabel;
      }
    });
  }

  /* ---------- 小组赛自动编排弹窗（贝格尔算法 + 多场地均衡分配 + 起始日期与星期筛选） ---------- */
  function openAutoScheduleMatchesModal(archiveId, archive, enrolledTeams, existingMatches, onSaved) {
    const pad2 = (n) => String(n).padStart(2, '0');
    const toIsoDateInput = (raw) => {
      const m = String(raw || '').trim().match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
      if (m) {
        return `${m[1]}-${pad2(parseInt(m[2], 10))}-${pad2(parseInt(m[3], 10))}`;
      }
      const now = new Date();
      return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
    };
    const defaultStartDate = toIsoDateInput(archive && archive.event_date);

    const groupMap = new Map();
    (enrolledTeams || []).forEach((t) => {
      const g = String(t.group_name || '').trim();
      if (!g) return;
      if (!groupMap.has(g)) groupMap.set(g, []);
      groupMap.get(g).push(t);
    });
    const groupNames = Array.from(groupMap.keys()).sort(compareAdminGroupNames);

    const maxMatchNo = (existingMatches || []).reduce((mx, m) => {
      const n = parseInt(String(m.match_no || '').trim(), 10);
      return Number.isFinite(n) && n > mx ? n : mx;
    }, 0);

    let selectedVenues = ['兴庆校区-东南足球场', '兴庆校区-西南足球场'];
    let lastPreviewMatches = [];
    const weekdayDefs = [
      { v: 1, lbl: '周一' },
      { v: 2, lbl: '周二' },
      { v: 3, lbl: '周三' },
      { v: 4, lbl: '周四' },
      { v: 5, lbl: '周五' },
      { v: 6, lbl: '周六' },
      { v: 0, lbl: '周日' },
    ];
    const presetVenues = [
      '兴庆校区-东南足球场',
      '兴庆校区-西南足球场',
      '创新港校区-1号巨构东侧足球场',
    ];

    getCtx().openModal({
      title: '自动编排小组赛程',
      bodyHtml: `
        <div class="form-group">
          <label class="form-label">参与编排小组</label>
          ${
            groupNames.length
              ? `<div class="as-weekday-bar">
                  ${groupNames
                    .map((g) => {
                      const cnt = (groupMap.get(g) || []).length;
                      return `<label class="as-weekday-pill"><input type="checkbox" data-as-group="${escapeHtml(g)}" ${cnt >= 2 ? 'checked' : 'disabled'}><span>${escapeHtml(g)}（${cnt} 队）</span></label>`;
                    })
                    .join('')}
                </div>`
              : '<div style="padding:10px 12px;border-radius:var(--radius-sm);background:#fffbeb;border:1px solid #fcd34d;color:#92400e;font-size:13px;">当前赛事尚未给球队分组，请先前往「参赛球队与名单」完成分组后再编排。</div>'
          }
        </div>

        <div class="form-row-3">
          <div class="form-group">
            <label class="form-label" for="asFormat">赛制</label>
            <select class="form-select" id="asFormat">
              <option value="single">单循环</option>
              <option value="double">双循环（主客对调）</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="asStartNo">起始场序号</label>
            <input type="number" min="1" class="form-input" id="asStartNo" value="${maxMatchNo + 1}">
          </div>
          <div class="form-group">
            <label class="form-label" for="asDefaultClock">默认开球时间</label>
            <input type="time" class="form-input" id="asDefaultClock" value="12:30">
          </div>
        </div>

        <div class="form-group" style="display:flex;gap:18px;flex-wrap:wrap;padding:9px 12px;background:#f8fbff;border:1px solid #d4e3f8;border-radius:var(--radius-sm);">
          <label class="checkbox-inline"><input type="checkbox" id="asSkipExisting" checked> 跳过已有对阵</label>
          <label class="checkbox-inline"><input type="checkbox" id="asShuffle"> 随机抽签位序</label>
        </div>

        <div class="form-group">
          <label class="form-label">比赛场地（每天每块场地 1 场，每支队伍尽量平分各场地）</label>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
            ${presetVenues
              .map((pv) => `<button type="button" class="btn btn-outline btn-sm" data-as-preset-venue="${escapeHtml(pv)}">+ ${escapeHtml(pv)}</button>`)
              .join('')}
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px;">
            <input type="text" class="form-input" id="asCustomVenueInput" placeholder="输入自定义场地名称..." style="flex:1;min-width:180px;">
            <button type="button" class="btn btn-outline btn-sm" id="asAddVenueBtn">+ 添加场地</button>
          </div>
          <div class="as-venue-chips" id="asVenueChips"></div>
        </div>

        <div class="form-row-2">
          <div class="form-group">
            <label class="form-label" for="asStartDate">起始日期</label>
            <input type="date" class="form-input" id="asStartDate" value="${escapeHtml(defaultStartDate)}">
          </div>
          <div class="form-group">
            <label class="form-label" for="asEndDateAuto">结束日期（自动生成）</label>
            <input type="text" class="form-input as-readonly-input" id="asEndDateAuto" readonly value="" placeholder="点击「生成赛程」后自动计算">
          </div>
        </div>

        <div class="form-group">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
            <label class="form-label" style="margin:0;">可比赛星期筛选</label>
            <div style="display:flex;gap:6px;">
              <button type="button" class="btn btn-ghost btn-sm" id="asWdAllBtn">全选</button>
              <button type="button" class="btn btn-ghost btn-sm" id="asWdWorkBtn">工作日</button>
              <button type="button" class="btn btn-ghost btn-sm" id="asWdEndBtn">周末</button>
            </div>
          </div>
          <div class="as-weekday-bar">
            ${weekdayDefs
              .map((w) => `<label class="as-weekday-pill"><input type="checkbox" data-as-weekday="${w.v}" checked><span>${w.lbl}</span></label>`)
              .join('')}
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end;margin-bottom:10px;">
          <button type="button" class="btn btn-primary btn-sm" id="asPreviewBtn">生成赛程</button>
        </div>

        <div id="asPreviewMount"></div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="asCancelBtn">取消</button>
        <button type="button" class="btn btn-green" id="asCommitBtn" disabled>确认写入赛程</button>
      `,
    });

    const modalRoot = (getCtx() && getCtx().modalBody) || document.getElementById('modalBody');

    function invalidatePreview() {
      lastPreviewMatches = [];
      const commitBtn = document.getElementById('asCommitBtn');
      if (commitBtn) {
        commitBtn.disabled = true;
        commitBtn.classList.remove('is-generating');
        commitBtn.textContent = '确认写入赛程';
      }
      const endAuto = document.getElementById('asEndDateAuto');
      if (endAuto) endAuto.value = '';
    }

    function renderVenueChips() {
      const box = document.getElementById('asVenueChips');
      if (!box) return;
      if (!selectedVenues.length) {
        box.innerHTML = '<span style="font-size:12.5px;color:var(--text-muted);">未添加场地（每日最多排 1 场且场地留空）</span>';
        return;
      }
      box.innerHTML = selectedVenues
        .map(
          (v, idx) =>
            `<span class="as-venue-chip">${escapeHtml(v)}<button type="button" data-as-rm-venue="${idx}" aria-label="移除">&times;</button></span>`
        )
        .join('');
      box.querySelectorAll('[data-as-rm-venue]').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedVenues.splice(Number(btn.getAttribute('data-as-rm-venue')), 1);
          renderVenueChips();
          invalidatePreview();
        });
      });
    }
    renderVenueChips();

    const addVenue = (name) => {
      const clean = String(name || '').trim();
      if (!clean) return;
      if (selectedVenues.includes(clean)) {
        showToast('该场地已在列表中', 'info', 1800);
        return;
      }
      selectedVenues.push(clean);
      renderVenueChips();
      invalidatePreview();
    };

    modalRoot.querySelectorAll('[data-as-preset-venue]').forEach((btn) => {
      btn.addEventListener('click', () => addVenue(btn.getAttribute('data-as-preset-venue')));
    });
    document.getElementById('asAddVenueBtn').addEventListener('click', () => {
      const inp = document.getElementById('asCustomVenueInput');
      if (!inp.value.trim()) {
        inp.focus();
        return;
      }
      addVenue(inp.value);
      inp.value = '';
    });
    document.getElementById('asCustomVenueInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addVenue(e.target.value);
        e.target.value = '';
      }
    });

    const setWeekdays = (setArr) => {
      const allow = new Set(setArr);
      modalRoot.querySelectorAll('[data-as-weekday]').forEach((chk) => {
        chk.checked = allow.has(Number(chk.getAttribute('data-as-weekday')));
      });
      invalidatePreview();
    };
    document.getElementById('asWdAllBtn').addEventListener('click', () => setWeekdays([0, 1, 2, 3, 4, 5, 6]));
    document.getElementById('asWdWorkBtn').addEventListener('click', () => setWeekdays([1, 2, 3, 4, 5]));
    document.getElementById('asWdEndBtn').addEventListener('click', () => setWeekdays([0, 6]));

    [
      'asFormat',
      'asStartNo',
      'asDefaultClock',
      'asSkipExisting',
      'asShuffle',
      'asStartDate',
    ].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('change', invalidatePreview);
        el.addEventListener('input', invalidatePreview);
      }
    });
    modalRoot.querySelectorAll('[data-as-group], [data-as-weekday]').forEach((el) => {
      el.addEventListener('change', invalidatePreview);
    });

    document.getElementById('asCancelBtn').addEventListener('click', getCtx().closeModal);

    document.getElementById('asPreviewBtn').addEventListener('click', async () => {
      const groups = Array.from(modalRoot.querySelectorAll('[data-as-group]:checked')).map((el) =>
        el.getAttribute('data-as-group')
      );
      const allowedWeekdays = Array.from(modalRoot.querySelectorAll('[data-as-weekday]:checked')).map((el) =>
        Number(el.getAttribute('data-as-weekday'))
      );
      if (!groups.length) {
        showToast('请至少选择一个参与编排的小组', 'warning');
        return;
      }
      const startDate = document.getElementById('asStartDate').value.trim();
      if (startDate && !allowedWeekdays.length) {
        showToast('请至少选择一个可比赛的星期', 'warning');
        return;
      }
      const btn = document.getElementById('asPreviewBtn');
      const commitBtn = document.getElementById('asCommitBtn');
      const endAutoInput = document.getElementById('asEndDateAuto');
      const mount = document.getElementById('asPreviewMount');
      btn.disabled = true;
      btn.classList.add('is-generating');
      btn.textContent = '生成中';
      commitBtn.disabled = true;
      lastPreviewMatches = [];
      if (endAutoInput) endAutoInput.value = '';

      await new Promise((resolve) => {
        if (typeof global.requestAnimationFrame === 'function') {
          global.requestAnimationFrame(() => setTimeout(resolve, 0));
        } else {
          setTimeout(resolve, 0);
        }
      });

      try {
        const res = await apiFetch(`/api/admin/archives/${archiveId}/matches/auto-schedule`, {
          method: 'POST',
          body: {
            dry_run: true,
            groups,
            format: document.getElementById('asFormat').value,
            start_match_no: Number(document.getElementById('asStartNo').value || 1),
            default_clock: document.getElementById('asDefaultClock').value || '12:30',
            skip_existing: document.getElementById('asSkipExisting').checked,
            shuffle: document.getElementById('asShuffle').checked,
            venues: selectedVenues,
            start_date: startDate,
            allowed_weekdays: allowedWeekdays,
          },
        });

        const previewList = Array.isArray(res.matches) ? res.matches : [];
        const balanceList = Array.isArray(res.venue_balance) ? res.venue_balance : [];
        const usedVenues = Array.isArray(res.venues) ? res.venues : [];
        const warnings = Array.isArray(res.warnings) ? res.warnings : [];
        const conflicts = Array.isArray(res.conflicts) ? res.conflicts : [];
        const st = res.stats || {};
        lastPreviewMatches = previewList;
        if (endAutoInput) {
          endAutoInput.value = res.end_date || (startDate ? '无' : '未设置起始日期');
        }

        const alertsHtml = [
          ...warnings.map((w) => `<div style="padding:8px 10px;border-radius:6px;background:#fffbeb;border:1px solid #fcd34d;color:#92400e;font-size:12.5px;margin-bottom:6px;">${escapeHtml(w)}</div>`),
          conflicts.length
            ? `<div style="padding:8px 10px;border-radius:6px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;font-size:12.5px;margin-bottom:6px;">跨赛事检测到 ${conflicts.length} 处潜在排班冲突（${escapeHtml(conflicts.slice(0, 3).map((c) => `[场${c.planned_match_no}] ${c.label}`).join('；'))}${conflicts.length > 3 ? '…' : ''}）</div>`
            : '',
        ].join('');

        const balanceHtml =
          usedVenues.length > 0 && balanceList.length > 0
            ? `<div class="table-responsive" style="margin:10px 0 12px;">
                <table class="admin-table as-balance-table">
                  <thead>
                    <tr>
                      <th>球队</th>
                      <th>小组</th>
                      <th>总场次</th>
                      ${usedVenues.map((v) => `<th>${escapeHtml(v)}</th>`).join('')}
                      <th>差值</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${balanceList
                      .map(
                        (b) => `<tr>
                          <td><strong>${escapeHtml(b.team_name)}</strong></td>
                          <td>${escapeHtml(b.group_name)}</td>
                          <td>${b.total}</td>
                          ${usedVenues.map((v) => `<td>${b.by_venue[v] || 0}</td>`).join('')}
                          <td><span class="badge ${b.spread <= 1 ? 'badge-green' : 'badge-gold'}">${b.spread}</span></td>
                        </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
            : '';

        const matchesTableHtml = previewList.length
          ? `<div class="table-responsive" style="max-height:300px;overflow-y:auto;">
              <table class="admin-table">
                <thead>
                  <tr>
                    <th>场序</th>
                    <th>轮次</th>
                    <th>日期时间</th>
                    <th>场地</th>
                    <th>对阵</th>
                  </tr>
                </thead>
                <tbody>
                  ${previewList
                    .map(
                      (m) => `<tr>
                        <td><span class="match-no-pill">${escapeHtml(m.match_no)}</span></td>
                        <td><span class="badge badge-blue">${escapeHtml(m.round_name)}</span></td>
                        <td style="white-space:nowrap;">${m.match_time ? `${escapeHtml(m.match_time)}${m.weekday_label ? ` ${escapeHtml(m.weekday_label)}` : ''}` : '<span style="color:var(--text-muted);">待定</span>'}</td>
                        <td>${escapeHtml(m.venue || '待定')}</td>
                        <td><strong>${escapeHtml(m.home_team_name)}</strong> vs <strong>${escapeHtml(m.away_team_name)}</strong></td>
                      </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
          : '';

        const dateRangeMeta =
          res.start_date && res.end_date
            ? ` · 日期：${escapeHtml(res.start_date)} ~ ${escapeHtml(res.end_date)}（共 ${st.used_days || 0} 个比赛日）`
            : '';

        mount.innerHTML = `
          <div class="as-preview-box">
            <div style="font-size:13px;font-weight:800;color:var(--xjtu-blue-dark);margin-bottom:8px;">
              编排预览：共 ${st.total_generated || 0} 场（已排日期 ${st.dated_count || 0} 场${st.undated_count ? ` / 待定 ${st.undated_count} 场` : ''}${st.skipped_existing ? ` / 跳过已有 ${st.skipped_existing} 场` : ''}）${dateRangeMeta}
            </div>
            ${alertsHtml}
            ${balanceHtml}
            ${matchesTableHtml}
          </div>
        `;

        if (previewList.length > 0) {
          commitBtn.disabled = false;
          commitBtn.textContent = `确认写入赛程（${previewList.length} 场）`;
        } else {
          commitBtn.textContent = '确认写入赛程';
        }
      } catch (err) {
        mount.innerHTML = `<div style="padding:10px 12px;border-radius:var(--radius-sm);background:#fef2f2;border:1px solid #fecaca;color:#991b1b;font-size:13px;">${escapeHtml(err.message || '编排失败')}</div>`;
      } finally {
        btn.classList.remove('is-generating');
        btn.disabled = false;
        btn.textContent = '生成赛程';
      }
    });

    document.getElementById('asCommitBtn').addEventListener('click', async () => {
      if (!lastPreviewMatches.length) return;
      const btn = document.getElementById('asCommitBtn');
      btn.disabled = true;
      btn.classList.add('is-generating');
      btn.textContent = '生成中';
      try {
        const res = await apiFetch(`/api/admin/archives/${archiveId}/matches/auto-schedule`, {
          method: 'POST',
          body: { dry_run: false, matches: lastPreviewMatches },
        });
        showToast(res.message || '已写入自动编排赛程', 'success');
        getCtx().closeModal();
        if (typeof onSaved === 'function') onSaved();
      } catch (err) {
        showToast(err.message || '写入赛程失败', 'error');
        btn.classList.remove('is-generating');
        btn.disabled = false;
        btn.textContent = `确认写入赛程（${lastPreviewMatches.length} 场）`;
      }
    });
  }

  /* ---------- 批量填写双方首发阵容公共组件（每队最多 11 人） ---------- */
  function sortRosterForLineup(players) {
    return [...(Array.isArray(players) ? players : [])].sort((a, b) => {
      const gka = a.is_goalkeeper ? 1 : 0;
      const gkb = b.is_goalkeeper ? 1 : 0;
      if (gka !== gkb) return gkb - gka;
      const ja = parseInt(a.jersey_number, 10);
      const jb = parseInt(b.jersey_number, 10);
      if (!Number.isNaN(ja) && !Number.isNaN(jb) && ja !== jb) return ja - jb;
      if (!Number.isNaN(ja) && Number.isNaN(jb)) return -1;
      if (Number.isNaN(ja) && !Number.isNaN(jb)) return 1;
      return String(a.player_name || '').localeCompare(String(b.player_name || ''), 'zh-CN');
    });
  }

  function buildDualLineupPickerHtml(homeName, homePlayers, homeSet, awayName, awayPlayers, awaySet) {
    const renderSideCol = (side, label, teamName, players, set) => {
      const sorted = sortRosterForLineup(players);
      return `
        <div class="lineup-picker-col">
          <div class="lineup-picker-head">
            <div style="min-width:0;">
              <span class="badge ${side === 'home' ? 'badge-blue' : 'badge-green'}" style="margin-right:4px;">${label}</span>
              <strong class="team-name-text" style="font-size:13.5px;">${escapeHtml(teamName)}</strong>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
              <span class="badge badge-gray" data-lineup-cnt="${side}">${set.size} / 11</span>
              <button type="button" class="btn btn-outline btn-sm" style="padding:2px 8px;font-size:12px;" data-clear-lineup="${side}">清空</button>
            </div>
          </div>
          <div class="lineup-picker-list">
            ${
              sorted.length
                ? sorted
                    .map((p) => {
                      const pid = Number(p.player_id);
                      const checked = set.has(pid);
                      return `
                        <label class="lineup-picker-item${checked ? ' is-checked' : ''}">
                          <input type="checkbox" data-lineup-side="${side}" data-lineup-pid="${pid}" ${checked ? 'checked' : ''}>
                          ${renderJerseyBadge(p.jersey_number, true)}
                          <span class="player-name-text" style="font-weight:700;font-size:13.5px;">${escapeHtml(p.player_name)}</span>
                          ${renderPlayerRoleBadges({ isSpecial: p.is_special_athlete, isCaptain: p.is_captain, isGoalkeeper: p.is_goalkeeper })}
                        </label>
                      `;
                    })
                    .join('')
                : '<div style="padding:18px 10px;text-align:center;font-size:12.5px;color:var(--text-muted);">该队在本届名单中暂无参赛球员</div>'
            }
          </div>
        </div>
      `;
    };
    return `
      <div class="lineup-picker-grid">
        ${renderSideCol('home', '主队', homeName, homePlayers, homeSet)}
        ${renderSideCol('away', '客队', awayName, awayPlayers, awaySet)}
      </div>
    `;
  }

  function bindDualLineupPickerEvents(container, homeSet, awaySet, onChange) {
    if (!container) return;
    const syncCnt = (side) => {
      const cntEl = container.querySelector(`[data-lineup-cnt="${side}"]`);
      const s = side === 'home' ? homeSet : awaySet;
      if (cntEl) cntEl.textContent = `${s.size} / 11`;
    };

    container.querySelectorAll('input[data-lineup-side]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const side = chk.getAttribute('data-lineup-side');
        const pid = Number(chk.getAttribute('data-lineup-pid'));
        const set = side === 'home' ? homeSet : awaySet;
        if (chk.checked) {
          if (set.size >= 11) {
            chk.checked = false;
            showToast('每支球队最多选择 11 名首发球员', 'warning');
            return;
          }
          set.add(pid);
        } else {
          set.delete(pid);
        }
        const item = chk.closest('.lineup-picker-item');
        if (item) item.classList.toggle('is-checked', chk.checked);
        syncCnt(side);
        if (typeof onChange === 'function') onChange();
      });
    });

    container.querySelectorAll('[data-clear-lineup]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const side = btn.getAttribute('data-clear-lineup');
        const set = side === 'home' ? homeSet : awaySet;
        set.clear();
        container.querySelectorAll(`input[data-lineup-side="${side}"]`).forEach((chk) => {
          chk.checked = false;
          const item = chk.closest('.lineup-picker-item');
          if (item) item.classList.remove('is-checked');
        });
        syncCnt(side);
        if (typeof onChange === 'function') onChange();
      });
    });
  }

  function openMatchLineupModal(match, enrolledTeams, onSaved) {
    const enrolledById = new Map((enrolledTeams || []).map((t) => [Number(t.team_id), t]));
    const homeTeam = enrolledById.get(Number(match.home_team_id));
    const awayTeam = enrolledById.get(Number(match.away_team_id));
    const homeSet = new Set(
      match.lineups && Array.isArray(match.lineups.home) ? match.lineups.home.map((x) => Number(x.player_id)) : []
    );
    const awaySet = new Set(
      match.lineups && Array.isArray(match.lineups.away) ? match.lineups.away.map((x) => Number(x.player_id)) : []
    );

    getCtx().openModal({
      title: `填写首发：${match.home_team_name} vs ${match.away_team_name}`,
      bodyHtml: `
        <div id="matchLineupModalMount">
          ${buildDualLineupPickerHtml(
            match.home_team_name || '主队',
            homeTeam ? homeTeam.players || [] : [],
            homeSet,
            match.away_team_name || '客队',
            awayTeam ? awayTeam.players || [] : [],
            awaySet
          )}
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="mlCancelBtn">取消</button>
        <button type="button" class="btn btn-primary" id="mlSaveBtn">保存首发阵容</button>
      `,
    });

    bindDualLineupPickerEvents(document.getElementById('matchLineupModalMount'), homeSet, awaySet);
    document.getElementById('mlCancelBtn').addEventListener('click', getCtx().closeModal);
    document.getElementById('mlSaveBtn').addEventListener('click', async () => {
      try {
        const res = await apiFetch(`/api/admin/matches/${match.id}/lineups`, {
          method: 'PUT',
          body: {
            home_player_ids: Array.from(homeSet),
            away_player_ids: Array.from(awaySet),
          },
        });
        showToast(res.message || '首发阵容已保存', 'success');
        getCtx().closeModal();
        if (typeof onSaved === 'function') onSaved();
      } catch (err) {
        showToast(err.message || '保存失败', 'error');
      }
    });
  }

  /* ---------- 赛况录入弹窗（仅显示所选球队球员、无单独助攻、添加后保留填写状态、前后台统一左右时间轴） ---------- */
  async function openMatchEventsModal(archiveId, matchId, allPlayers, onCloseRefresh) {
    let dirty = false;

    const compInit = await apiFetch(`/api/admin/archives/${archiveId}/competition`);
    let match = (compInit.matches || []).find((m) => m.id === matchId);
    if (!match) return;

    const rosterMap = new Map();
    (compInit.teams || []).forEach((t) => {
      rosterMap.set(Number(t.team_id), t.players || []);
    });

    // 严格仅返回本届赛事该球队的参赛球员，不展示前缀标注与“号”字，仅保留「号码 姓名」
    function buildStrictTeamPlayerOptions(teamId, emptyLabel) {
      const tid = Number(teamId);
      const roster = rosterMap.get(tid) || [];
      const seen = new Set();
      const opts = [];

      roster.forEach((r) => {
        if (!seen.has(r.player_id)) {
          seen.add(r.player_id);
          opts.push({ id: r.player_id, label: `${r.jersey_number ? `${r.jersey_number} ` : ''}${r.player_name}` });
        }
      });

      if (!opts.length) {
        return '<option value="">本届名单暂无该队球员，请先在「参赛球队与名单」添加</option>';
      }
      return (
        `<option value="">${escapeHtml(emptyLabel || '请选择球员...')}</option>` +
        opts.map((o) => `<option value="${o.id}">${escapeHtml(o.label)}</option>`).join('')
      );
    }

    getCtx().openModal({
      title: `赛况：${match.home_team_name} ${match.home_score ?? 0}:${match.away_score ?? 0} ${match.away_team_name}`,
      onClose: () => {
        if (dirty && typeof onCloseRefresh === 'function') onCloseRefresh();
      },
      bodyHtml: `
        <div style="padding:14px;background:#f8fbff;border:1px solid #cbdcf5;border-radius:var(--radius-md);margin-bottom:16px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
            <div style="font-weight:800;font-size:14px;color:var(--xjtu-blue-dark);">+ 录入赛况</div>
            <button type="button" class="btn btn-green btn-sm" id="evToggleBatchBtn" style="padding:3px 10px;font-size:12.5px;">⚡ 批量粘贴赛况</button>
          </div>

          <div id="evBatchBox" class="bi-inline-box hidden">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
              <strong style="font-size:13px;color:var(--xjtu-blue-dark);">足球中国赛况快捷粘贴导入</strong>
              <button type="button" class="btn btn-outline btn-sm" id="evCopyPromptBtn" style="padding:2px 9px;font-size:12px;">📋 复制 AI 识图提示词</button>
            </div>
            <textarea class="form-textarea bi-textarea" id="evBatchText" rows="6" placeholder="每行一条事件，例如：&#10;主 24 进 19 # 杨泽&#10;客 14 进 10 # MOHAMED TERENAH SHEK&#10;客 23 黄 官员:主教练 DMITRII ADAMOV&#10;客 42 换 3上 44下 # SOHEIL KESHMIRI / GALSTYAN RUBEN&#10;客 69 双黄 17 # RAKHIMBERDIEV AKBAR"></textarea>
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:8px;">
              <select class="form-select" id="evBatchMode" style="width:170px;padding:5px 8px;font-size:12.5px;">
                <option value="replace">替换本场现有赛况</option>
                <option value="append">追加到现有赛况</option>
              </select>
              <label class="checkbox-inline" style="font-size:12.5px;">
                <input type="checkbox" id="evBatchAutoCreate" checked> 自动为未注册球员建档
              </label>
              <div style="margin-left:auto;display:flex;gap:6px;">
                <button type="button" class="btn btn-outline btn-sm" id="evBatchPreviewBtn">🔍 解析预览</button>
                <button type="button" class="btn btn-primary btn-sm" id="evBatchCommitBtn" disabled>✅ 确认写入</button>
              </div>
            </div>
            <div id="evBatchPreviewMount" style="margin-top:8px;"></div>
          </div>

          <div class="form-row-3">
            <div class="form-group">
              <label class="form-label" for="evTeam">所属球队 *</label>
              <select class="form-select" id="evTeam">
                <option value="${match.home_team_id}">主队（左）：${escapeHtml(match.home_team_name)}</option>
                <option value="${match.away_team_id}">客队（右）：${escapeHtml(match.away_team_name)}</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="evType">事件类型 *</label>
              <select class="form-select" id="evType">
                <option value="goal">进球</option>
                <option value="penalty_goal">打进点球</option>
                <option value="penalty_miss">失点</option>
                <option value="own_goal">乌龙</option>
                <option value="yellow_card">黄牌</option>
                <option value="second_yellow_red">双黄变一红</option>
                <option value="red_card">红牌</option>
                <option value="substitution">换人</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">时间</label>
              <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                <input type="number" min="0" max="180" class="form-input" id="evMin" value="1" style="width:66px;" placeholder="分钟">
                <span style="color:var(--text-muted);">+</span>
                <input type="number" min="0" max="30" class="form-input" id="evExtra" value="0" style="width:56px;" placeholder="补时">
                <label class="checkbox-inline" style="margin-left:2px;font-size:13px;white-space:nowrap;">
                  <input type="checkbox" id="evHalfTime"> 半场
                </label>
                <label class="checkbox-inline" style="margin-left:2px;font-size:13px;white-space:nowrap;">
                  <input type="checkbox" id="evPostMatch"> 赛后
                </label>
              </div>
            </div>
          </div>

          <div class="form-row-2">
            <div class="form-group">
              <label class="form-label" for="evPlayer" id="evPlayerLabel">进球球员 *</label>
              <select class="form-select" id="evPlayer"></select>
            </div>
            <div class="form-group" id="evRelatedWrap">
              <label class="form-label" for="evRelatedPlayer" id="evRelatedLabel">助攻球员</label>
              <select class="form-select" id="evRelatedPlayer"></select>
            </div>
          </div>

          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <input type="text" class="form-input" id="evNote" placeholder="备注（如 任意球直接破门）" style="flex:1;min-width:180px;">
            <button type="button" class="btn btn-primary btn-sm" id="evSubmitBtn">+ 添加事件</button>
          </div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
          <strong style="font-size:14px;color:var(--xjtu-blue-dark);">赛况时间轴</strong>
          <span class="badge badge-blue" id="evCountBadge">${(match.events || []).length} 条</span>
        </div>
        <div id="evTimelineMount" style="max-height:360px;overflow-y:auto;border:1px solid var(--border-color);border-radius:var(--radius-md);background:#fafcff;padding:8px;"></div>
      `,
      footerHtml: '<button type="button" class="btn btn-primary" id="evDoneBtn">完成关闭</button>',
    });

    const teamSel = document.getElementById('evTeam');
    const typeSel = document.getElementById('evType');
    const pSel = document.getElementById('evPlayer');
    const rSel = document.getElementById('evRelatedPlayer');
    const pLabel = document.getElementById('evPlayerLabel');
    const rWrap = document.getElementById('evRelatedWrap');
    const rLabel = document.getElementById('evRelatedLabel');
    const minInp = document.getElementById('evMin');
    const extraInp = document.getElementById('evExtra');
    const halfTimeChk = document.getElementById('evHalfTime');
    const postMatchChk = document.getElementById('evPostMatch');

    function syncSpecialTimeFlags(changed) {
      if (changed === 'half' && halfTimeChk.checked) postMatchChk.checked = false;
      if (changed === 'post' && postMatchChk.checked) halfTimeChk.checked = false;
      const disableNumeric = halfTimeChk.checked || postMatchChk.checked;
      minInp.disabled = disableNumeric;
      extraInp.disabled = disableNumeric;
    }

    halfTimeChk.addEventListener('change', () => syncSpecialTimeFlags('half'));
    postMatchChk.addEventListener('change', () => syncSpecialTimeFlags('post'));

    function refreshPlayerSelects() {
      const tid = Number(teamSel.value);
      pSel.innerHTML = buildStrictTeamPlayerOptions(tid, '请选择球员...');
      rSel.innerHTML = buildStrictTeamPlayerOptions(tid, '无');
    }

    function refreshLabelsByType() {
      const t = typeSel.value;
      if (t === 'goal') {
        pLabel.textContent = '进球球员 *';
        rLabel.textContent = '助攻球员';
        rWrap.classList.remove('hidden');
      } else if (t === 'penalty_goal') {
        pLabel.textContent = '点球进球球员 *';
        rLabel.textContent = '助攻 / 造点球员';
        rWrap.classList.remove('hidden');
      } else if (t === 'penalty_miss') {
        pLabel.textContent = '失点球员 *';
        rWrap.classList.add('hidden');
      } else if (t === 'own_goal') {
        pLabel.textContent = '乌龙球员 *';
        rWrap.classList.add('hidden');
      } else if (t === 'yellow_card' || t === 'second_yellow_red' || t === 'red_card') {
        pLabel.textContent = '领牌球员 *';
        rWrap.classList.add('hidden');
      } else if (t === 'substitution') {
        pLabel.textContent = '换上球员 *';
        rLabel.textContent = '换下球员';
        rWrap.classList.remove('hidden');
      }
    }

    function renderTimelineMount(curMatch) {
      const mount = document.getElementById('evTimelineMount');
      const badge = document.getElementById('evCountBadge');
      const events = Array.isArray(curMatch.events) ? curMatch.events : [];
      if (badge) badge.textContent = `${events.length} 条`;
      if (!mount) return;

      if (!events.length) {
        mount.innerHTML = '<div style="font-size:13px;color:var(--text-muted);text-align:center;padding:20px;">暂无赛况记录</div>';
        return;
      }

      const groups = groupAdminTimelineEventsByTime(events, curMatch.home_team_id);
      const renderAdminSideStack = (list, isHomeSide) => {
        if (!list.length) return '';
        const buckets = groupAdminSideEventsByPlayer(list);
        return `<div class="timeline-side-stack">${buckets
          .map((bucket) => `<div class="timeline-bubble is-icon-right">${renderAdminMergedBucketHtml(bucket, isHomeSide)}</div>`)
          .join('')}</div>`;
      };
      const renderAdminRows = (list) =>
        list
          .map(
            (grp) => `
              <div class="timeline-row">
                <div class="timeline-side timeline-side-home">${renderAdminSideStack(grp.home, true)}</div>
                <div class="timeline-axis">${
                  grp.is_postmatch
                    ? ''
                    : `<span class="timeline-min-pill${grp.is_halftime ? ' is-halftime' : ''}">${escapeHtml(grp.minute_label)}</span>`
                }</div>
                <div class="timeline-side timeline-side-away">${renderAdminSideStack(grp.away, false)}</div>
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
            ? `<div class="timeline-segment">${renderAdminRows(upperGroups)}</div>`
            : '<div class="timeline-segment is-empty" aria-hidden="true"></div>'
        );
        if (secondHalfGroups.length) {
          segments.push('<div class="timeline-period-divider">下半场</div>');
          segments.push(`<div class="timeline-segment">${renderAdminRows(secondHalfGroups)}</div>`);
        }
      }
      if (postMatchGroups.length) {
        segments.push('<div class="timeline-period-divider">赛后</div>');
        segments.push(`<div class="timeline-segment">${renderAdminRows(postMatchGroups)}</div>`);
      }
      const segmentsHtml = segments.join('');

      mount.innerHTML = `
        <div class="timeline-team-legend">
          <div class="timeline-legend-home team-name-text">${escapeHtml(curMatch.home_team_name || '主队')}</div>
          <div style="text-align:center;color:var(--text-muted);font-size:11.5px;">时间</div>
          <div class="timeline-legend-away team-name-text">${escapeHtml(curMatch.away_team_name || '客队')}</div>
        </div>
        <div class="match-timeline">
          ${segmentsHtml}
        </div>
      `;

      mount.querySelectorAll('[data-del-ev]').forEach((b) => {
        b.addEventListener('click', async () => {
          const eid = Number(b.getAttribute('data-del-ev'));
          const evObj = (curMatch.events || []).find((ev) => Number(ev.id) === eid);
          const evDesc = evObj
            ? `${evObj.minute_label || ''} ${evObj.event_label || ''} · ${evObj.player_name || ''}`.trim()
            : `赛况 #${eid}`;
          const ok = await getCtx().confirmDanger({
            title: '移入回收站 · 赛况记录',
            targetName: evDesc,
            message: '确定要删除这条赛况事件吗？',
            recoverable: true,
          });
          if (!ok) return;
          try {
            const res = await apiFetch(`/api/admin/match-events/${eid}`, { method: 'DELETE' });
            dirty = true;
            showToast(res.message || '赛况已移入回收站', 'success', 2000);
            if (getCtx().refreshTrashBadge) getCtx().refreshTrashBadge();
            await refreshTimelineOnly();
          } catch (err) {
            showToast(err.message || '删除失败', 'error');
          }
        });
      });
    }

    async function refreshTimelineOnly() {
      const compNext = await apiFetch(`/api/admin/archives/${archiveId}/competition`);
      const updated = (compNext.matches || []).find((m) => m.id === matchId);
      if (updated) {
        match = updated;
        renderTimelineMount(match);
      }
    }

    refreshPlayerSelects();
    refreshLabelsByType();
    renderTimelineMount(match);

    teamSel.addEventListener('change', refreshPlayerSelects);
    typeSel.addEventListener('change', refreshLabelsByType);

    document.getElementById('evSubmitBtn').addEventListener('click', async () => {
      const isPost = postMatchChk.checked;
      const isHt = !isPost && halfTimeChk.checked;
      const payload = {
        team_id: Number(teamSel.value),
        event_type: typeSel.value,
        is_halftime: isHt,
        is_postmatch: isPost,
        minute: isHt || isPost ? 0 : Number(minInp.value || 0),
        extra_minute: isHt || isPost ? 0 : Number(extraInp.value || 0),
        player_id: Number(pSel.value || 0),
        related_player_id: !rWrap.classList.contains('hidden') && rSel.value ? Number(rSel.value) : null,
        note: document.getElementById('evNote').value.trim(),
      };
      if (!payload.player_id) return showToast('请选择关联球员', 'warning');
      try {
        await apiFetch(`/api/admin/matches/${matchId}/events`, { method: 'POST', body: payload });
        dirty = true;
        showToast('赛况已记录', 'success', 1800);
        await refreshTimelineOnly();
      } catch (err) {
        showToast(err.message || '添加失败', 'error');
      }
    });

    // 单场弹窗内的「批量粘贴赛况」交互
    const evBatchBox = document.getElementById('evBatchBox');
    const evBatchText = document.getElementById('evBatchText');
    const evBatchMode = document.getElementById('evBatchMode');
    const evBatchAutoCreate = document.getElementById('evBatchAutoCreate');
    const evBatchPreviewMount = document.getElementById('evBatchPreviewMount');
    const evBatchCommitBtn = document.getElementById('evBatchCommitBtn');
    let evBatchReady = false;

    document.getElementById('evToggleBatchBtn').addEventListener('click', () => {
      evBatchBox.classList.toggle('hidden');
      if (!evBatchBox.classList.contains('hidden')) evBatchText.focus();
    });
    document.getElementById('evCopyPromptBtn').addEventListener('click', async () => {
      const ok = await copyText(ZUQIU_CHINA_AI_PROMPT);
      showToast(ok ? '已复制足球中国 AI 识图提示词' : '复制失败，请手动复制', ok ? 'success' : 'warning');
    });
    const resetEvBatchReady = () => {
      evBatchReady = false;
      evBatchCommitBtn.disabled = true;
    };
    evBatchText.addEventListener('input', resetEvBatchReady);
    evBatchMode.addEventListener('change', resetEvBatchReady);
    evBatchAutoCreate.addEventListener('change', resetEvBatchReady);

    document.getElementById('evBatchPreviewBtn').addEventListener('click', async () => {
      const raw = evBatchText.value.trim();
      if (!raw) return showToast('请先粘贴赛况文本', 'warning');
      evBatchPreviewMount.innerHTML = '<div style="font-size:12.5px;color:var(--text-muted);">正在解析并匹配球员...</div>';
      try {
        const res = await apiFetch(`/api/admin/matches/${matchId}/events/batch-import`, {
          method: 'POST',
          body: {
            text: raw,
            dry_run: true,
            events_mode: evBatchMode.value,
            auto_create_players: evBatchAutoCreate.checked,
          },
        });
        evBatchPreviewMount.innerHTML = renderSingleEventBatchPreviewHtml(res);
        evBatchReady = !res.errors || res.errors.length === 0;
        evBatchCommitBtn.disabled = !evBatchReady;
      } catch (err) {
        evBatchReady = false;
        evBatchCommitBtn.disabled = true;
        evBatchPreviewMount.innerHTML = `<div class="bi-alert is-err">${escapeHtml(err.message || '解析失败')}</div>`;
      }
    });

    evBatchCommitBtn.addEventListener('click', async () => {
      if (!evBatchReady) return;
      evBatchCommitBtn.disabled = true;
      try {
        const res = await apiFetch(`/api/admin/matches/${matchId}/events/batch-import`, {
          method: 'POST',
          body: {
            text: evBatchText.value.trim(),
            dry_run: false,
            events_mode: evBatchMode.value,
            auto_create_players: evBatchAutoCreate.checked,
          },
        });
        dirty = true;
        showToast(res.message || '赛况已批量写入', 'success');
        evBatchText.value = '';
        evBatchPreviewMount.innerHTML = '';
        evBatchBox.classList.add('hidden');
        // 同步刷新本届名单映射与时间轴
        const compLatest = await apiFetch(`/api/admin/archives/${archiveId}/competition`);
        (compLatest.teams || []).forEach((t) => rosterMap.set(Number(t.team_id), t.players || []));
        refreshPlayerSelects();
        const updated = (compLatest.matches || []).find((m) => m.id === matchId);
        if (updated) {
          match = updated;
          renderTimelineMount(match);
        }
      } catch (err) {
        evBatchCommitBtn.disabled = false;
        showToast(err.message || '批量写入失败', 'error');
      }
    });

    document.getElementById('evDoneBtn').addEventListener('click', getCtx().closeModal);
  }

  /* ---------- 足球中国 App 赛程与赛况批量快捷导入弹窗与预览渲染 ---------- */
  const ZUQIU_CHINA_AI_PROMPT = [
    '请将我发送的足球中国 App「信息页」和「赛况页」长截图整理为以下固定导入格式，直接输出纯文本代码块，不要加多余解释（多场比赛之间用 --- 分隔）：',
    '',
    '比赛: 主队名 主队比分-客队比分 客队名',
    '轮次: （原样填写，如 淘汰赛 决赛 / 小组赛 A组第1轮）',
    '时间: （原样填写，如 2026.12.02 星期三 12:30）',
    '场地: （原样填写，如 东南足球场）',
    '场序: （有场序号时填写纯数字，没有则不要写此行）',
    '点球: （仅有点球大战时填写，如 4-3，没有则不要写此行）',
    '主 24 进 19 # 杨泽',
    '客 14 进 10 # MOHAMED TERENAH SHEK',
    '客 23 黄 官员:主教练 DMITRII ADAMOV',
    '客 36 双黄 官员:主教练 DMITRII ADAMOV',
    '客 42 换 3上 44下 # SOHEIL KESHMIRI / GALSTYAN RUBEN',
    '主 53 点 1 # 阿依别克·阿衣江',
    '客 69 双黄 17 # RAKHIMBERDIEV AKBAR',
    '',
    '严格规则：',
    '1. 左侧卡片一律标「主」，右侧卡片一律标「客」，按时间轴从上到下逐条输出；',
    '2. 事件类型仅限 8 种：进、点、失点、乌龙、黄、双黄、红、换；',
    '3. 两黄变一红规则：足球中国同一卡片内同时出现「黄牌 + 双黄变一红」时，只需输出 1 条「双黄」（系统会自动在时间轴先显示黄牌再显示双黄变一红，并在统计中仅计 1 张红牌）；前面第 1 张黄牌所在时间节点仍正常输出「黄」；',
    '4. 球员必须优先写清晰球衣号码，行尾用 # 附完整姓名（截断换行的英文名请拼回完整单词与空格）；换人格式为「换 换上号码上 换下号码下 # 换上姓名 / 换下姓名」；若有助攻可写「进 19 助 7 # 进球者 / 助攻者」；',
    '5. 球队官员职务统一规范为「主教练」「领队」「助理教练」（不要写单独的「教练」，统一写成「主教练」），格式为「官员:主教练 姓名」（导入时会自动把该官员加入当届参赛球队名单）；',
    '6. 伤停补时写如「45+2」，半场期间事件时间写「半场」，赛后事件时间写「赛后」；',
    '7. 输出前请自检：主客队全部「进 / 点 / 对方乌龙」之和必须与比赛比分完全一致。',
  ].join('\n');

  const ZUQIU_CHINA_TEMPLATE_TEXT = [
    '# ===== 单场比赛标准导入模板（多场请用 --- 分隔；括号内为填写说明，使用时直接替换） =====',
    '比赛: 主队名 主队比分-客队比分 客队名',
    '轮次: 小组赛 A组第1轮',
    '时间: 2026.12.02 星期三 12:30',
    '场地: 东南足球场',
    '# 可选行（无则整行删除）：',
    '# 场序: 1',
    '# 点球: 4-3',
    '# 主裁判: 裁判姓名',
    '# 一助: 助理裁判1姓名',
    '# 二助: 助理裁判2姓名',
    '# 四官: 第四官员姓名',
    '# 主首发: 1 4 5 7 8 9 10 11 14 18 22',
    '# 客首发: 1 2 3 6 7 9 10 13 15 17 20',
    '# 赛况事件（左侧标主、右侧标客；类型：进 / 点 / 失点 / 乌龙 / 黄 / 双黄 / 红 / 换）：',
    '主 12 进 9 # 进球球员姓名',
    '主 25 点 10 # 点球球员姓名',
    '客 30 黄 7 # 黄牌球员姓名',
    '客 38 黄 官员:主教练 教练姓名',
    '客 45+2 换 16上 14下 # 换上球员姓名 / 换下球员姓名',
    '主 半场 黄 官员:领队 领队姓名',
    '客 68 双黄 7 # 吃到第二张黄牌的球员姓名',
    '主 75 红 5 # 直接红牌球员姓名',
    '# 客 赛后 黄 10 # 赛后吃牌球员姓名',
  ].join('\n');

  const ZUQIU_CHINA_SAMPLE_TEXT = [
    '比赛: 励志书院 3-2 国际教育学院',
    '轮次: 淘汰赛 决赛',
    '时间: 2026.12.02 星期三 12:30',
    '场地: 东南足球场',
    '客 14 进 10 # MOHAMED TERENAH SHEK',
    '客 23 黄 官员:主教练 DMITRII ADAMOV',
    '客 23 黄 10 # MOHAMED TERENAH SHEK',
    '主 24 进 19 # 杨泽',
    '客 30 黄 17 # RAKHIMBERDIEV AKBAR',
    '客 35 红 8 # IBROKHIMJONOV MUKHAM',
    '客 36 双黄 官员:主教练 DMITRII ADAMOV',
    '客 42 换 3上 44下 # SOHEIL KESHMIRI / GALSTYAN RUBEN',
    '主 47 换 17上 14下 # 董永飞 / 唐博伟',
    '客 48 进 36 # ILYASS AMINY',
    '客 51 黄 36 # ILYASS AMINY',
    '主 52 换 18上 10下 # 肖宇轩 / 郝泽楠',
    '主 53 点 1 # 阿依别克·阿衣江',
    '主 60 进 1 # 阿依别克·阿衣江',
    '客 60 换 9上 7下 # MOHAMMAD TAHA VAHEDI / NADIRBEK SERIK',
    '客 64 换 4上 5下 # MUTTAWALLEE HAYEECHE / MEGHAOURI ABDERRAHIM',
    '主 65 黄 18 # 肖宇轩',
    '主 69 黄 官员:主教练 齐子昂',
    '客 69 双黄 17 # RAKHIMBERDIEV AKBAR',
    '客 69 双黄 36 # ILYASS AMINY',
  ].join('\n');

  const BI_EVENT_LABELS = {
    goal: '进球',
    penalty_goal: '打进点球',
    penalty_miss: '失点',
    own_goal: '乌龙',
    yellow_card: '黄牌',
    second_yellow_red: '双黄变一红',
    red_card: '红牌',
    substitution: '换人',
  };

  function renderActorMatchBadge(status) {
    if (status === 'matched_roster') return '<span class="badge badge-green">本届名单</span>';
    if (status === 'matched_team_auto_enroll') return '<span class="badge badge-blue">队库补录</span>';
    if (status === 'auto_create') return '<span class="badge badge-gold">自动建档</span>';
    if (status === 'official') return '<span class="badge badge-gray">球队官员</span>';
    return '<span class="badge badge-red">未匹配</span>';
  }

  function renderEventsPreviewTableHtml(evList) {
    if (!Array.isArray(evList) || !evList.length) return '';
    return `
      <div class="table-responsive" style="margin-top:8px;">
        <table class="admin-table bi-preview-table">
          <thead>
            <tr>
              <th>主/客</th>
              <th>时间</th>
              <th>类型</th>
              <th>人员</th>
              <th>关联</th>
              <th>匹配状态</th>
            </tr>
          </thead>
          <tbody>
            ${evList
              .map(
                (e) => `
              <tr>
                <td><span class="badge ${e.side === 'home' ? 'badge-blue' : 'badge-green'}">${e.side === 'home' ? '主' : '客'}</span></td>
                <td style="font-weight:700;">${escapeHtml(e.minute)}</td>
                <td>${escapeHtml(BI_EVENT_LABELS[e.event_type] || e.event_type)}</td>
                <td><strong>${e.actor_jersey ? `${escapeHtml(e.actor_jersey)} ` : ''}${escapeHtml(e.actor_name)}</strong></td>
                <td>${e.related_name ? `${e.related_jersey ? `${escapeHtml(e.related_jersey)} ` : ''}${escapeHtml(e.related_name)}` : '—'}</td>
                <td>${renderActorMatchBadge(e.actor_status)}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderSingleEventBatchPreviewHtml(res) {
    const errs = Array.isArray(res.errors) ? res.errors : [];
    const warns = Array.isArray(res.warnings) ? res.warnings : [];
    const newPls = Array.isArray(res.planned_new_players) ? res.planned_new_players : [];
    const newOffs = Array.isArray(res.planned_new_officials) ? res.planned_new_officials : [];
    let scoreHtml = '';
    if (res.score_check === 'ok') {
      scoreHtml = `<span class="badge badge-green">进球校验通过（${res.event_home_goals}:${res.event_away_goals}）</span>`;
    } else if (res.score_check === 'mismatch') {
      scoreHtml = `<span class="badge badge-gold">进球与比分不符（事件 ${res.event_home_goals}:${res.event_away_goals}）</span>`;
    }
    return `
      <div class="bi-summary-bar">
        <span>识别赛况 <strong>${res.events_count || 0}</strong> 条</span>
        ${newPls.length ? `<span>待自动建档球员 <strong>${newPls.length}</strong> 名</span>` : ''}
        ${newOffs.length ? `<span>自动加入官员 <strong>${newOffs.length}</strong> 名</span>` : ''}
        ${scoreHtml}
      </div>
      ${errs.length ? `<div class="bi-alert is-err">${errs.map((x) => `<div>• ${escapeHtml(x)}</div>`).join('')}</div>` : ''}
      ${warns.length ? `<div class="bi-alert is-warn">${warns.map((x) => `<div>• ${escapeHtml(x)}</div>`).join('')}</div>` : ''}
      ${renderEventsPreviewTableHtml(res.events_preview)}
    `;
  }

  function openBatchImportMatchesModal(archiveId, archive, onImported) {
    let previewPassed = false;

    getCtx().openModal({
      title: `批量快捷导入赛程与赛况 · ${archive.title}`,
      size: 'lg',
      bodyHtml: `
        <div class="bi-toolbar">
          <div style="font-size:13px;color:var(--text-secondary);">
            完美适配 <strong>足球中国 App</strong>「信息页 + 赛况长截图」识图文本，支持一次粘贴多场比赛（用 <code>---</code> 分隔）。
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-sm" id="biCopyPromptBtn">📋 复制 AI 识图提示词</button>
            <button type="button" class="btn btn-outline btn-sm" id="biFillTemplateBtn">📄 填入标准模板</button>
            <button type="button" class="btn btn-outline btn-sm" id="biFillSampleBtn">填入实测示例</button>
            <button type="button" class="btn btn-ghost btn-sm" id="biClearBtn">清空</button>
          </div>
        </div>

        <div class="form-group" style="margin-bottom:10px;">
          <textarea class="form-textarea bi-textarea" id="biRawText" rows="11" placeholder="粘贴单场或多场比赛的文本，例如：&#10;比赛: 励志书院 3-2 国际教育学院&#10;轮次: 淘汰赛 决赛&#10;时间: 2026.12.02 星期三 12:30&#10;场地: 东南足球场&#10;客 14 进 10 # MOHAMED TERENAH SHEK&#10;主 24 进 19 # 杨泽&#10;---&#10;比赛: 下一场主队 1-0 下一场客队 ..."></textarea>
        </div>

        <div class="bi-options-grid">
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" for="biDupMode">已有同场次时</label>
            <select class="form-select" id="biDupMode">
              <option value="update">更新场次信息（推荐）</option>
              <option value="skip">跳过已存在场次</option>
              <option value="create">始终新增场次</option>
            </select>
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" for="biEvMode">赛况写入策略</label>
            <select class="form-select" id="biEvMode">
              <option value="replace">替换该场原有赛况（推荐）</option>
              <option value="append">追加到现有赛况之后</option>
            </select>
          </div>
          <div style="display:flex;flex-direction:column;justify-content:center;gap:6px;">
            <label class="checkbox-inline" style="font-size:13px;">
              <input type="checkbox" id="biAutoCreatePlayers" checked> 未注册球员自动建档并加入本届名单
            </label>
            <label class="checkbox-inline" style="font-size:13px;">
              <input type="checkbox" id="biAutoEnrollTeams" checked> 自动将主客队加入本届参赛球队
            </label>
          </div>
        </div>

        <div id="biPreviewMount" style="margin-top:14px;"></div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="biCancelBtn">取消</button>
        <button type="button" class="btn btn-outline" id="biPreviewBtn">🔍 解析并预览校验</button>
        <button type="button" class="btn btn-primary" id="biConfirmBtn" disabled>✅ 确认批量导入</button>
      `,
    });

    const rawTextEl = document.getElementById('biRawText');
    const dupSel = document.getElementById('biDupMode');
    const evModeSel = document.getElementById('biEvMode');
    const autoCreateChk = document.getElementById('biAutoCreatePlayers');
    const autoEnrollChk = document.getElementById('biAutoEnrollTeams');
    const previewMount = document.getElementById('biPreviewMount');
    const confirmBtn = document.getElementById('biConfirmBtn');

    const invalidatePreview = () => {
      previewPassed = false;
      confirmBtn.disabled = true;
      confirmBtn.textContent = '✅ 确认批量导入';
    };

    rawTextEl.addEventListener('input', invalidatePreview);
    dupSel.addEventListener('change', invalidatePreview);
    evModeSel.addEventListener('change', invalidatePreview);
    autoCreateChk.addEventListener('change', invalidatePreview);
    autoEnrollChk.addEventListener('change', invalidatePreview);

    document.getElementById('biCopyPromptBtn').addEventListener('click', async () => {
      const ok = await copyText(ZUQIU_CHINA_AI_PROMPT);
      showToast(
        ok ? '已复制足球中国 AI 识图提示词！把截图和提示词一起发给 AI 即可生成标准导入文本' : '复制失败，请手动复制',
        ok ? 'success' : 'warning'
      );
    });

    document.getElementById('biFillTemplateBtn').addEventListener('click', () => {
      rawTextEl.value = ZUQIU_CHINA_TEMPLATE_TEXT;
      invalidatePreview();
      showToast('已填入最新标准模板（含主教练/领队官员与两黄变一红规范）', 'info');
    });

    document.getElementById('biFillSampleBtn').addEventListener('click', () => {
      rawTextEl.value = ZUQIU_CHINA_SAMPLE_TEXT;
      invalidatePreview();
      showToast('已填入足球中国实测示例文本，可点击「解析并预览校验」查看识别效果', 'info');
    });

    document.getElementById('biClearBtn').addEventListener('click', () => {
      rawTextEl.value = '';
      previewMount.innerHTML = '';
      invalidatePreview();
    });

    document.getElementById('biCancelBtn').addEventListener('click', getCtx().closeModal);

    document.getElementById('biPreviewBtn').addEventListener('click', async () => {
      const raw = rawTextEl.value.trim();
      if (!raw) return showToast('请先粘贴要导入的赛程与赛况文本', 'warning');
      previewMount.innerHTML = '<div style="text-align:center;padding:16px;color:var(--text-muted);font-size:13px;">正在解析并对照球队/球员数据...</div>';
      try {
        const res = await apiFetch(`/api/admin/archives/${archiveId}/matches/batch-import`, {
          method: 'POST',
          body: {
            text: raw,
            dry_run: true,
            duplicate_mode: dupSel.value,
            events_mode: evModeSel.value,
            auto_create_players: autoCreateChk.checked,
            auto_enroll_teams: autoEnrollChk.checked,
          },
        });
        const items = Array.isArray(res.items) ? res.items : [];
        const newPls = Array.isArray(res.planned_new_players) ? res.planned_new_players : [];
        const newOffs = Array.isArray(res.planned_new_officials) ? res.planned_new_officials : [];
        const actLabel = { create: '新增场次', update: '更新已有', skip: '跳过已有' };
        const actBadge = { create: 'badge-green', update: 'badge-blue', skip: 'badge-gray' };

        const newOffsHtml = newOffs.length
          ? `
            <details class="bi-new-players-box" style="border-color:#93c5fd;background:#eff6ff;">
              <summary style="color:#1e40af;">将自动加入到本届参赛球队的球队官员（${newOffs.length} 名，点击核对）</summary>
              <div class="bi-new-players-grid">
                ${newOffs
                  .map(
                    (o) =>
                      `<span class="badge badge-blue">${escapeHtml(o.team_name)} · ${escapeHtml(o.role)} ${escapeHtml(o.name)}</span>`
                  )
                  .join('')}
              </div>
            </details>
          `
          : '';

        const newPlsHtml = newPls.length
          ? `
            <details class="bi-new-players-box">
              <summary>将自动建档并加入本届名单的新球员（${newPls.length} 名，点击核对）</summary>
              <div class="bi-new-players-grid">
                ${newPls
                  .map(
                    (p) =>
                      `<span class="badge badge-gold">${escapeHtml(p.team_name)} · ${p.jersey ? `${escapeHtml(p.jersey)} ` : ''}${escapeHtml(p.name)}</span>`
                  )
                  .join('')}
              </div>
            </details>
          `
          : '';

        const cardsHtml = items
          .map((it) => {
            const hasErr = it.errors && it.errors.length > 0;
            const hasWarn = it.warnings && it.warnings.length > 0;
            const scoreStr =
              it.status === 'completed'
                ? `${it.home_score ?? 0} : ${it.away_score ?? 0}${it.home_penalty_score !== null && it.away_penalty_score !== null ? ` (点 ${it.home_penalty_score}:${it.away_penalty_score})` : ''}`
                : 'VS（未开始）';
            const checkBadge =
              it.score_check === 'ok'
                ? '<span class="badge badge-green">进球校验一致</span>'
                : it.score_check === 'mismatch'
                ? `<span class="badge badge-gold">事件进球 ${it.event_home_goals}:${it.event_away_goals} 与比分不符</span>`
                : '';
            return `
              <div class="bi-match-card ${hasErr ? 'is-err' : hasWarn ? 'is-warn' : 'is-ok'}">
                <div class="bi-match-head">
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <span class="badge ${actBadge[it.action] || 'badge-gray'}">#${it.index} ${actLabel[it.action] || it.action}</span>
                    <strong style="font-size:14.5px;color:#000;">${escapeHtml(it.home_team_name || '未知主队')}</strong>
                    <strong style="font-size:15px;color:var(--xjtu-blue);">${escapeHtml(scoreStr)}</strong>
                    <strong style="font-size:14.5px;color:#000;">${escapeHtml(it.away_team_name || '未知客队')}</strong>
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    ${checkBadge}
                    <span class="badge badge-blue">赛况 ${it.events_count} 条</span>
                  </div>
                </div>
                <div class="bi-match-meta">
                  ${it.match_no ? `<span>场序：${escapeHtml(it.match_no)}</span>` : ''}
                  ${it.stage || it.round_name ? `<span>阶段轮次：${escapeHtml([it.stage, it.round_name].filter(Boolean).join(' · '))}</span>` : ''}
                  ${it.match_time ? `<span>时间：${escapeHtml(it.match_time)}</span>` : ''}
                  ${it.venue ? `<span>场地：${escapeHtml(it.venue)}</span>` : ''}
                  ${it.home_lineup_count || it.away_lineup_count ? `<span>首发：主 ${it.home_lineup_count} / 客 ${it.away_lineup_count}</span>` : ''}
                </div>
                ${hasErr ? `<div class="bi-alert is-err">${it.errors.map((e) => `<div>• ${escapeHtml(e)}</div>`).join('')}</div>` : ''}
                ${hasWarn ? `<div class="bi-alert is-warn">${it.warnings.map((w) => `<div>• ${escapeHtml(w)}</div>`).join('')}</div>` : ''}
                ${
                  it.events_preview && it.events_preview.length
                    ? `<details class="bi-ev-details"${items.length === 1 ? ' open' : ''}>
                        <summary>展开核对本场赛况明细（${it.events_preview.length} 条）</summary>
                        ${renderEventsPreviewTableHtml(it.events_preview)}
                      </details>`
                    : ''
                }
              </div>
            `;
          })
          .join('');

        previewMount.innerHTML = `
          <div class="bi-summary-bar">
            <span>共识别 <strong>${res.matches_total}</strong> 场比赛</span>
            <span>校验通过 <strong>${res.valid_matches}</strong> 场</span>
            ${res.error_matches ? `<span style="color:#b91c1c;">异常 <strong>${res.error_matches}</strong> 场</span>` : ''}
            <span>赛况共 <strong>${res.events_total}</strong> 条</span>
            ${newPls.length ? `<span>自动建档球员 <strong>${newPls.length}</strong> 名</span>` : ''}
            ${newOffs.length ? `<span>自动加入官员 <strong>${newOffs.length}</strong> 名</span>` : ''}
          </div>
          ${newOffsHtml}
          ${newPlsHtml}
          <div style="display:flex;flex-direction:column;gap:10px;max-height:360px;overflow-y:auto;margin-top:10px;">
            ${cardsHtml}
          </div>
        `;

        previewPassed = res.error_matches === 0 && res.matches_total > 0;
        confirmBtn.disabled = !previewPassed;
        confirmBtn.textContent = previewPassed
          ? `✅ 确认导入（${res.matches_total} 场 · ${res.events_total} 条赛况）`
          : '请先修正标红错误';
      } catch (err) {
        invalidatePreview();
        previewMount.innerHTML = `<div class="bi-alert is-err">${escapeHtml(err.message || '解析失败')}</div>`;
      }
    });

    confirmBtn.addEventListener('click', async () => {
      if (!previewPassed) return;
      confirmBtn.disabled = true;
      confirmBtn.textContent = '正在导入...';
      try {
        const res = await apiFetch(`/api/admin/archives/${archiveId}/matches/batch-import`, {
          method: 'POST',
          body: {
            text: rawTextEl.value.trim(),
            dry_run: false,
            duplicate_mode: dupSel.value,
            events_mode: evModeSel.value,
            auto_create_players: autoCreateChk.checked,
            auto_enroll_teams: autoEnrollChk.checked,
          },
        });
        showToast(res.message || '批量导入成功', 'success');
        getCtx().closeModal();
        if (typeof onImported === 'function') onImported();
      } catch (err) {
        confirmBtn.disabled = false;
        confirmBtn.textContent = '✅ 确认批量导入';
        showToast(err.message || '批量导入失败', 'error');
      }
    });
  }

  global._AdminFootballTools = {
    openMatchBoardPosterModal,
    openAutoScheduleMatchesModal,
    openMatchLineupModal,
    openMatchEventsModal,
    openBatchImportMatchesModal,
  };
})(window);
