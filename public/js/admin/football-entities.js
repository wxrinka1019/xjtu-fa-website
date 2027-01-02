/* =========================================================
   交大足协管理后台 - 发布人、球队、球员与裁判员管理模块
   ========================================================= */
(function (global) {
  const { apiFetch, escapeHtml, showToast, copyText, uploadImageWithCompress } = global.AppApi;
  const shared = global._AdminFootballShared;
  const getCtx = () => shared.getCtx();
  const {
    buildAcademicYearOptions,
    buildYearOptions,
    renderPlayerRoleBadges,
    renderJerseyBadge,
    compareAdminReferees,
  } = shared;

  /* ==================== 1. 独立发布人管理（新闻/公告解绑后台账号） ==================== */
  async function fetchPublishers() {
    try {
      const res = await apiFetch('/api/admin/publishers');
      return Array.isArray(res.items) ? res.items : [];
    } catch (_) {
      return [];
    }
  }

  function buildPublisherOptionsHtml(publishers, selectedName) {
    const names = publishers.map((p) => p.name);
    const current = (selectedName || '').trim();
    if (current && !names.includes(current)) {
      names.unshift(current);
    }
    if (!names.length) {
      names.push('西安交通大学学生足球协会');
    }
    const target = current || names[0];
    return names
      .map((nm) => `<option value="${escapeHtml(nm)}" ${nm === target ? 'selected' : ''}>${escapeHtml(nm)}</option>`)
      .join('');
  }

  function bindInlineAddPublisher(selectId, btnId, label = '发布人') {
    const btn = document.getElementById(btnId);
    const sel = document.getElementById(selectId);
    if (!btn || !sel) return;
    btn.addEventListener('click', async () => {
      const raw = window.prompt(`请输入新${label}名称：`);
      if (!raw || !raw.trim()) return;
      const name = raw.trim();
      try {
        await apiFetch('/api/admin/publishers', { method: 'POST', body: { name } });
        const exists = Array.from(sel.options).some((o) => o.value === name);
        if (!exists) {
          const opt = document.createElement('option');
          opt.value = name;
          opt.textContent = name;
          sel.appendChild(opt);
        }
        sel.value = name;
        showToast(`已新增并选中${label}「${name}」`, 'success');
      } catch (err) {
        showToast(err.message || '新增失败', 'error');
      }
    });
  }

  async function openPublishersModal(label = '发布人') {
    async function renderModalInner() {
      const list = await fetchPublishers();
      getCtx().openModal({
        title: `${label}管理`,
        size: 'sm',
        bodyHtml: `
          <div style="display:flex;gap:8px;margin-bottom:14px;">
            <input type="text" class="form-input" id="newPubNameInput" placeholder="输入新${escapeHtml(label)}名称..." maxlength="50">
            <button type="button" class="btn btn-primary btn-sm" id="addPubModalBtn" style="white-space:nowrap;">+ 添加</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;max-height:360px;overflow-y:auto;">
            ${
              list.length
                ? list
                    .map(
                      (p) => `
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border:1px solid var(--border-color);border-radius:var(--radius-sm);background:#fafcff;">
                    <span style="font-weight:600;font-size:14px;">${escapeHtml(p.name)}</span>
                    <div style="display:flex;gap:6px;">
                      <button type="button" class="btn btn-outline btn-sm" data-rename-pub="${p.id}" data-pub-name="${escapeHtml(p.name)}" style="padding:3px 8px;">改名</button>
                      <button type="button" class="btn btn-danger-outline btn-sm" data-del-pub="${p.id}" style="padding:3px 8px;">删除</button>
                    </div>
                  </div>
                `
                    )
                    .join('')
                : `<div style="font-size:13px;color:var(--text-muted);text-align:center;padding:16px;">暂无${escapeHtml(label)}</div>`
            }
          </div>
        `,
        footerHtml: '<button type="button" class="btn btn-outline" id="closePubModalBtn">关闭</button>',
      });

      document.getElementById('closePubModalBtn').addEventListener('click', getCtx().closeModal);
      const doAdd = async () => {
        const inp = document.getElementById('newPubNameInput');
        const name = inp.value.trim();
        if (!name) return showToast(`请输入${label}名称`, 'warning');
        try {
          await apiFetch('/api/admin/publishers', { method: 'POST', body: { name } });
          showToast(`${label}已添加`, 'success');
          renderModalInner();
        } catch (err) {
          showToast(err.message || '添加失败', 'error');
        }
      };
      document.getElementById('addPubModalBtn').addEventListener('click', doAdd);
      document.getElementById('newPubNameInput').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          doAdd();
        }
      });

      document.querySelectorAll('[data-rename-pub]').forEach((b) => {
        b.addEventListener('click', async () => {
          const id = b.getAttribute('data-rename-pub');
          const oldName = b.getAttribute('data-pub-name');
          const next = window.prompt(`修改${label}名称：`, oldName);
          if (!next || !next.trim() || next.trim() === oldName) return;
          try {
            await apiFetch(`/api/admin/publishers/${id}`, { method: 'PUT', body: { name: next.trim() } });
            showToast('已更新', 'success');
            renderModalInner();
          } catch (err) {
            showToast(err.message || '修改失败', 'error');
          }
        });
      });

      document.querySelectorAll('[data-del-pub]').forEach((b) => {
        b.addEventListener('click', async () => {
          const id = Number(b.getAttribute('data-del-pub'));
          const found = list.find((p) => Number(p.id) === id);
          const ok = await getCtx().confirmDanger({
            title: `移入回收站 · ${label}选项`,
            targetName: found ? found.name : `${label} #${id}`,
            message: `确定要删除该${label}选项吗？`,
            recoverable: true,
          });
          if (!ok) return;
          try {
            const res = await apiFetch(`/api/admin/publishers/${id}`, { method: 'DELETE' });
            showToast(res.message || '已移入回收站', 'success');
            if (getCtx().refreshTrashBadge) getCtx().refreshTrashBadge();
            renderModalInner();
          } catch (err) {
            showToast(err.message || '删除失败', 'error');
          }
        });
      });
    }

    await renderModalInner();
  }

  /* ==================== 2. 球队管理（与前台同步：分为「书院足球队」与「老乡杯足球队」两大类） ==================== */
  async function renderTeamsPanel(category = '书院足球队', q = '') {
    const activeCat = category === '老乡杯足球队' ? '老乡杯足球队' : '书院足球队';
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    const query = params.toString() ? `?${params.toString()}` : '';
    const data = await apiFetch(`/api/admin/teams${query}`);
    const allItems = Array.isArray(data.items) ? data.items : [];
    const collegeCount = allItems.filter((t) => t.category === '书院足球队').length;
    const hometownCount = allItems.filter((t) => t.category === '老乡杯足球队').length;
    const items = allItems.filter((t) => t.category === activeCat);

    getCtx().adminContent.innerHTML = `
      <div class="panel-card">
        <div class="panel-header">
          <div class="toolbar-inline" style="gap:10px;">
            <div class="admin-team-cat-tabs" role="tablist">
              <button type="button" class="admin-team-cat-tab ${activeCat === '书院足球队' ? 'active' : ''}" data-admin-team-cat="书院足球队">书院足球队（${collegeCount}）</button>
              <button type="button" class="admin-team-cat-tab ${activeCat === '老乡杯足球队' ? 'active' : ''}" data-admin-team-cat="老乡杯足球队">老乡杯足球队（${hometownCount}）</button>
            </div>
            <input type="search" class="form-input" id="adminTeamSearch" value="${escapeHtml(q)}" placeholder="搜索队名或队长..." style="width:200px;">
            <button type="button" class="btn btn-outline btn-sm" id="adminTeamSearchBtn">筛选</button>
          </div>
          <button type="button" class="btn btn-primary" id="addTeamBtn">+ 新增球队</button>
        </div>

        <div class="table-responsive">
          <table class="admin-table">
            <thead>
              <tr>
                <th style="text-align:center;">队徽</th>
                <th>球队名称</th>
                <th style="text-align:center;">荣誉数</th>
                <th style="text-align:center;">历史战绩</th>
                <th style="text-align:center;">进/失球</th>
                <th style="text-align:center;">球员数</th>
                <th style="text-align:center;">操作</th>
              </tr>
            </thead>
            <tbody>
              ${
                items.length
                  ? items
                      .map((t) => {
                        const st = t.stats || {};
                        return `
                      <tr>
                        <td style="text-align:center;">
                          <img src="${escapeHtml(t.logo_url || '/assets/logo-default.svg')}" alt="队徽" style="width:42px;height:42px;object-fit:contain;border-radius:6px;border:1px solid var(--border-color);background:#fff;padding:2px;display:inline-block;">
                        </td>
                        <td>
                          <strong class="team-name-text">${escapeHtml(t.name)}</strong>
                          ${t.name_en ? `<div style="font-size:12px;color:var(--text-secondary);">${escapeHtml(t.name_en)}</div>` : ''}
                          ${t.captain_name ? `<div style="font-size:12px;color:var(--text-muted);">队长：${escapeHtml(t.captain_name)}</div>` : ''}
                        </td>
                        <td style="text-align:center;"><span class="badge badge-gold">🏆 ${st.honors_count || 0}</span></td>
                        <td style="white-space:nowrap;text-align:center;">${st.wins || 0}胜 ${st.draws || 0}平 ${st.losses || 0}负</td>
                        <td style="white-space:nowrap;text-align:center;">${st.goals_for || 0} / ${st.goals_against || 0}</td>
                        <td style="text-align:center;">${st.players_count || 0} 人</td>
                        <td style="text-align:center;">
                          <div class="table-actions">
                            <button type="button" class="btn btn-outline btn-sm" data-edit-team="${t.id}">编辑</button>
                            <button type="button" class="btn btn-danger-outline btn-sm" data-del-team="${t.id}">删除</button>
                          </div>
                        </td>
                      </tr>
                    `;
                      })
                      .join('')
                  : `<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:32px;">暂无${escapeHtml(activeCat)}，点击右上角「+ 新增球队」添加</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </div>
    `;

    const reload = (nextCat = activeCat) =>
      renderTeamsPanel(nextCat, document.getElementById('adminTeamSearch').value.trim());

    getCtx().adminContent.querySelectorAll('[data-admin-team-cat]').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        const nextCat = tabBtn.getAttribute('data-admin-team-cat');
        if (nextCat !== activeCat) reload(nextCat);
      });
    });

    document.getElementById('addTeamBtn').addEventListener('click', () => openTeamModal(null, () => reload(activeCat), activeCat));
    document.getElementById('adminTeamSearchBtn').addEventListener('click', () => reload(activeCat));
    document.getElementById('adminTeamSearch').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') reload(activeCat);
    });

    getCtx().adminContent.querySelectorAll('[data-edit-team]').forEach((b) => {
      b.addEventListener('click', () => {
        const id = Number(b.getAttribute('data-edit-team'));
        const found = items.find((t) => t.id === id);
        if (found) openTeamModal(found, () => reload(activeCat), activeCat);
      });
    });

    getCtx().adminContent.querySelectorAll('[data-del-team]').forEach((b) => {
      b.addEventListener('click', async () => {
        const id = Number(b.getAttribute('data-del-team'));
        const found = items.find((t) => Number(t.id) === id);
        const ok = await getCtx().confirmDanger({
          title: '高危防误删 · 删除注册球队',
          targetName: found ? `${found.name}（${found.category}）` : `球队 #${id}`,
          message: '即将删除该球队及与之关联的全部比赛记录与参赛名单：',
          impact: '包含该队参与的所有比赛、赛况、首发、历届参赛名单与球员归属绑定，系统将整包存入回收站以便完整恢复。',
          recoverable: true,
          requireCheck: true,
          confirmText: '移入回收站',
        });
        if (!ok) return;
        try {
          const res = await apiFetch(`/api/admin/teams/${id}`, { method: 'DELETE' });
          showToast(res.message || '球队已移入回收站', 'success');
          if (getCtx().refreshTrashBadge) getCtx().refreshTrashBadge();
          reload(activeCat);
        } catch (err) {
          showToast(err.message || '删除失败', 'error');
        }
      });
    });
  }

  function openTeamModal(existing, onSaved, defaultCategory = '书院足球队') {
    const isEdit = Boolean(existing);
    const initCat = existing ? existing.category : defaultCategory === '老乡杯足球队' ? '老乡杯足球队' : '书院足球队';
    const honors = existing && Array.isArray(existing.honors_list) ? existing.honors_list.map((h) => ({ ...h })) : [];

    getCtx().openModal({
      title: isEdit ? `编辑球队：${existing.name}` : '注册新球队',
      bodyHtml: `
        <div class="form-row-2">
          <div class="form-group">
            <label class="form-label" for="tmName">球队名称 *</label>
            <input type="text" class="form-input" id="tmName" value="${escapeHtml(existing ? existing.name : '')}" placeholder="如：仲英书院足球队 / 陕西老乡队" required>
          </div>
          <div class="form-group">
            <label class="form-label" for="tmCategory">球队类别 *</label>
            <select class="form-select" id="tmCategory">
              <option value="书院足球队" ${initCat === '书院足球队' ? 'selected' : ''}>书院足球队</option>
              <option value="老乡杯足球队" ${initCat === '老乡杯足球队' ? 'selected' : ''}>老乡杯足球队</option>
            </select>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="tmNameEn">球队英文名</label>
          <input type="text" class="form-input" id="tmNameEn" value="${escapeHtml(existing ? existing.name_en || '' : '')}" placeholder="可选，英文模式下显示，如：Zhongying College FC">
        </div>

        <div class="form-group">
          <label class="form-label">球队 Logo</label>
          <div class="upload-preview-box">
            <img src="${escapeHtml((existing && existing.logo_url) || '/assets/logo-default.svg')}" alt="球队Logo" class="upload-thumb" id="tmLogoPrev">
            <input type="file" id="tmLogoFile" accept="image/jpeg,image/png,image/webp,image/gif" class="hidden">
            <input type="hidden" id="tmLogoUrl" value="${escapeHtml(existing ? existing.logo_url : '')}">
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-outline btn-sm" id="tmLogoUploadBtn">上传队徽</button>
              <button type="button" class="btn btn-ghost btn-sm" id="tmLogoClearBtn">清除</button>
            </div>
          </div>
        </div>

        <div class="form-row-3">
          <div class="form-group">
            <label class="form-label" for="tmFounded">成立年份</label>
            <select class="form-select" id="tmFounded">${buildYearOptions(existing ? existing.founded_year : '')}</select>
          </div>
          <div class="form-group">
            <label class="form-label" for="tmCaptain">队长 / 联系人</label>
            <input type="text" class="form-input" id="tmCaptain" value="${escapeHtml(existing ? existing.captain_name : '')}">
          </div>
          <div class="form-group">
            <label class="form-label" for="tmBaseHonors">额外基础荣誉数</label>
            <input type="number" min="0" class="form-input" id="tmBaseHonors" value="${existing ? Number(existing.base_honors || 0) : 0}">
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="tmIntro">球队简介</label>
          <textarea class="form-textarea" id="tmIntro" style="min-height:76px;" placeholder="球队风格、历史战绩或特色简介">${escapeHtml(existing ? existing.intro : '')}</textarea>
        </div>

        <div class="form-group" style="margin-bottom:0;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <label class="form-label" style="margin:0;">额外荣誉明细</label>
            <button type="button" class="btn btn-outline btn-sm" id="tmAddHonorBtn">+ 添加荣誉</button>
          </div>
          <div id="tmHonorList" style="display:flex;flex-direction:column;gap:8px;"></div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="tmCancelBtn">取消</button>
        <button type="button" class="btn btn-primary" id="tmSaveBtn">${isEdit ? '保存修改' : '确认注册'}</button>
      `,
    });

    const logoFile = document.getElementById('tmLogoFile');
    document.getElementById('tmLogoUploadBtn').addEventListener('click', () => {
      logoFile.value = '';
      logoFile.click();
    });
    document.getElementById('tmLogoClearBtn').addEventListener('click', () => {
      document.getElementById('tmLogoUrl').value = '';
      document.getElementById('tmLogoPrev').src = '/assets/logo-default.svg';
    });
    logoFile.addEventListener('change', async () => {
      const f = logoFile.files && logoFile.files[0];
      if (!f) return;
      try {
        const res = await uploadImageWithCompress(f, 512, { aspect: 1, title: '裁剪球队队徽' });
        document.getElementById('tmLogoUrl').value = res.url;
        document.getElementById('tmLogoPrev').src = res.url;
        showToast('队徽上传成功', 'success');
      } catch (err) {
        if (err && err.cancelled) return;
        showToast(err.message || '上传失败', 'error');
      }
    });

    function renderHonorInputs() {
      const box = document.getElementById('tmHonorList');
      if (!honors.length) {
        box.innerHTML = '<div style="font-size:12.5px;color:var(--text-muted);">暂未添加手动荣誉条目</div>';
        return;
      }
      box.innerHTML = honors
        .map(
          (h, idx) => `
        <div style="display:grid;grid-template-columns:155px minmax(0,1fr) auto;gap:8px;align-items:center;">
          <select class="form-select" data-th-field="year" data-idx="${idx}">${buildAcademicYearOptions(h.year || '')}</select>
          <input type="text" class="form-input" data-th-field="title" data-idx="${idx}" value="${escapeHtml(h.title || '')}" placeholder="荣誉名称">
          <button type="button" class="btn btn-danger-outline btn-sm" data-th-del="${idx}">删除</button>
        </div>
      `
        )
        .join('');
      box.querySelectorAll('[data-th-field]').forEach((el) => {
        const ev = el.tagName === 'SELECT' ? 'change' : 'input';
        el.addEventListener(ev, () => {
          honors[Number(el.getAttribute('data-idx'))][el.getAttribute('data-th-field')] = el.value;
        });
      });
      box.querySelectorAll('[data-th-del]').forEach((b) => {
        b.addEventListener('click', () => {
          honors.splice(Number(b.getAttribute('data-th-del')), 1);
          renderHonorInputs();
        });
      });
    }
    renderHonorInputs();

    document.getElementById('tmAddHonorBtn').addEventListener('click', () => {
      honors.push({ year: '', title: '' });
      renderHonorInputs();
    });

    document.getElementById('tmCancelBtn').addEventListener('click', getCtx().closeModal);
    document.getElementById('tmSaveBtn').addEventListener('click', async () => {
      const saveBtn = document.getElementById('tmSaveBtn');
      const payload = {
        name: document.getElementById('tmName').value.trim(),
        name_en: document.getElementById('tmNameEn').value.trim(),
        category: document.getElementById('tmCategory').value,
        logo_url: document.getElementById('tmLogoUrl').value.trim(),
        founded_year: document.getElementById('tmFounded').value.trim(),
        captain_name: document.getElementById('tmCaptain').value.trim(),
        base_honors: Number(document.getElementById('tmBaseHonors').value || 0),
        intro: document.getElementById('tmIntro').value.trim(),
        honors_list: honors,
      };
      if (saveBtn) saveBtn.disabled = true;
      try {
        if (isEdit) {
          await apiFetch(`/api/admin/teams/${existing.id}`, { method: 'PUT', body: payload });
          showToast('球队已更新', 'success');
        } else {
          try {
            await apiFetch('/api/admin/teams', { method: 'POST', body: payload });
            showToast('球队注册成功', 'success');
          } catch (dupErr) {
            if (dupErr && dupErr.status === 409 && dupErr.data && dupErr.data.code === 'DUPLICATE_DETECTED' && typeof getCtx().confirmDuplicate === 'function') {
              const confirmed = await getCtx().confirmDuplicate(dupErr.data);
              if (!confirmed) return;
              await apiFetch('/api/admin/teams', { method: 'POST', body: { ...payload, force: true } });
              showToast('球队注册成功', 'success');
            } else {
              throw dupErr;
            }
          }
        }
        getCtx().closeModal();
        if (typeof onSaved === 'function') onSaved();
      } catch (err) {
        showToast(err.message || '保存失败', 'error');
      } finally {
        if (saveBtn) saveBtn.disabled = false;
      }
    });
  }

  /* ==================== 3. 球员管理（含现役/退役状态） ==================== */
  async function renderPlayersPanel(teamId = 0, q = '', careerStatus = '全部') {
    const params = new URLSearchParams();
    if (teamId) params.set('team_id', String(teamId));
    if (careerStatus && careerStatus !== '全部') params.set('career_status', careerStatus);
    if (q) params.set('q', q);
    const query = params.toString() ? `?${params.toString()}` : '';

    const [pData, tData] = await Promise.all([
      apiFetch(`/api/admin/players${query}`),
      apiFetch('/api/admin/teams'),
    ]);
    const items = Array.isArray(pData.items) ? pData.items : [];
    const teams = Array.isArray(tData.items) ? tData.items : [];

    getCtx().adminContent.innerHTML = `
      <div class="panel-card">
        <div class="panel-header">
          <div class="toolbar-inline">
            <h2 class="panel-title">球员列表（${items.length}）</h2>
            <select class="form-select" id="adminPlayerTeamFilter" style="width:170px;">
              <option value="0">全部所属球队</option>
              ${teams
                .map(
                  (t) =>
                    `<option value="${t.id}" ${Number(teamId) === t.id ? 'selected' : ''}>${escapeHtml(t.name)}（${escapeHtml(t.category)}）</option>`
                )
                .join('')}
            </select>
            <select class="form-select" id="adminPlayerStatusFilter" style="width:118px;">
              <option value="全部" ${careerStatus === '全部' ? 'selected' : ''}>全部状态</option>
              <option value="现役" ${careerStatus === '现役' ? 'selected' : ''}>现役</option>
              <option value="退役" ${careerStatus === '退役' ? 'selected' : ''}>退役</option>
            </select>
            <input type="search" class="form-input" id="adminPlayerSearch" value="${escapeHtml(q)}" placeholder="搜索姓名、学号或班级..." style="width:195px;">
            <button type="button" class="btn btn-outline btn-sm" id="adminPlayerSearchBtn">筛选</button>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-outline btn-sm" id="batchImportPlayersBtn">批量导入 Excel/CSV</button>
            <button type="button" class="btn btn-primary" id="addPlayerBtn">+ 新增球员</button>
          </div>
        </div>

        <div class="table-responsive">
          <table class="admin-table">
            <thead>
              <tr>
                <th style="text-align:center;">照片</th>
                <th>号码 / 姓名</th>
                <th style="text-align:center;">生涯状态</th>
                <th>学号 / 班级</th>
                <th style="text-align:center;">所属球队</th>
                <th style="text-align:center;">出场 / 首发</th>
                <th style="text-align:center;">进球/点球 · 助攻</th>
                <th style="text-align:center;">荣誉数</th>
                <th style="text-align:center;">操作</th>
              </tr>
            </thead>
            <tbody>
              ${
                items.length
                  ? items
                      .map((p) => {
                        const st = p.stats || {};
                        const isRetired = p.career_status === '退役';
                        const hTeams = Array.isArray(p.hometown_teams) ? p.hometown_teams : [];
                        return `
                      <tr>
                        <td style="text-align:center;">
                          <img src="${escapeHtml(p.photo_url || '/assets/player-default.svg')}" alt="照片" style="width:38px;height:46px;object-fit:cover;border-radius:6px;border:1px solid var(--border-color);display:inline-block;">
                        </td>
                        <td>
                          <div style="display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap;">
                            ${renderJerseyBadge(p.jersey_number, true)}
                            <strong class="player-name-text">${escapeHtml(p.name)}</strong>
                            ${renderPlayerRoleBadges({ isSpecial: p.is_special_athlete })}
                          </div>
                        </td>
                        <td style="text-align:center;"><span class="badge ${isRetired ? 'badge-gray' : 'badge-green'}">${escapeHtml(p.career_status || '现役')}</span></td>
                        <td>
                          <div>${escapeHtml(p.student_id || '—')}</div>
                          <div style="font-size:12px;color:var(--text-muted);">${escapeHtml(p.class_name || '')}</div>
                        </td>
                        <td style="text-align:center;">
                          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;justify-content:center;">
                            ${
                              p.college_team_name
                                ? `<span class="admin-team-chip is-college"><img src="${escapeHtml(p.college_team_logo || '/assets/logo-default.svg')}" alt="" class="admin-team-chip-logo"><span class="team-name-text">${escapeHtml(p.college_team_name)}</span></span>`
                                : ''
                            }
                            ${
                              hTeams.length
                                ? hTeams
                                    .map(
                                      (ht) =>
                                        `<span class="admin-team-chip is-hometown"><img src="${escapeHtml(ht.logo_url || '/assets/logo-default.svg')}" alt="" class="admin-team-chip-logo"><span class="team-name-text">${escapeHtml(ht.name)}</span></span>`
                                    )
                                    .join('')
                                : p.hometown_team_name
                                ? `<span class="admin-team-chip is-hometown"><img src="/assets/logo-default.svg" alt="" class="admin-team-chip-logo"><span class="team-name-text">${escapeHtml(p.hometown_team_name)}</span></span>`
                                : ''
                            }
                            ${!p.college_team_name && !hTeams.length && !p.hometown_team_name ? '<span style="color:var(--text-muted);">未绑定</span>' : ''}
                          </div>
                        </td>
                        <td style="white-space:nowrap;text-align:center;"><strong>${st.appearances || 0}</strong> / <strong>${st.starts || 0}</strong></td>
                        <td style="white-space:nowrap;text-align:center;"><strong>${st.goals || 0}/${st.penalty_goals || 0}</strong> · <strong>${st.assists || 0}</strong> 助</td>
                        <td style="text-align:center;"><span class="badge badge-gold">🏆 ${st.honors_count || 0}</span></td>
                        <td style="text-align:center;">
                          <div class="table-actions">
                            <button type="button" class="btn btn-outline btn-sm" data-edit-player="${p.id}">编辑</button>
                            <button type="button" class="btn btn-danger-outline btn-sm" data-del-player="${p.id}">删除</button>
                          </div>
                        </td>
                      </tr>
                    `;
                      })
                      .join('')
                  : '<tr><td colspan="9" style="text-align:center;color:var(--text-muted);padding:32px;">暂无球员，点击右上角「+ 新增球员」添加</td></tr>'
              }
            </tbody>
          </table>
        </div>
      </div>
    `;

    const reload = () =>
      renderPlayersPanel(
        Number(document.getElementById('adminPlayerTeamFilter').value || 0),
        document.getElementById('adminPlayerSearch').value.trim(),
        document.getElementById('adminPlayerStatusFilter').value
      );

    document.getElementById('batchImportPlayersBtn').addEventListener('click', () => openBatchImportPlayersModal(teams, reload));
    document.getElementById('addPlayerBtn').addEventListener('click', () => openPlayerModal(null, teams, reload));
    document.getElementById('adminPlayerTeamFilter').addEventListener('change', reload);
    document.getElementById('adminPlayerStatusFilter').addEventListener('change', reload);
    document.getElementById('adminPlayerSearchBtn').addEventListener('click', reload);
    document.getElementById('adminPlayerSearch').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') reload();
    });

    getCtx().adminContent.querySelectorAll('[data-edit-player]').forEach((b) => {
      b.addEventListener('click', () => {
        const id = Number(b.getAttribute('data-edit-player'));
        const found = items.find((p) => p.id === id);
        if (found) openPlayerModal(found, teams, reload);
      });
    });

    getCtx().adminContent.querySelectorAll('[data-del-player]').forEach((b) => {
      b.addEventListener('click', async () => {
        const id = Number(b.getAttribute('data-del-player'));
        const found = items.find((p) => Number(p.id) === id);
        const ok = await getCtx().confirmDanger({
          title: '移入回收站 · 球员档案',
          targetName: found ? `${found.jersey_number ? `${found.jersey_number}号 ` : ''}${found.name}` : `球员 #${id}`,
          message: '确定要删除该球员档案吗？',
          impact: '该球员的历届参赛名单、首发与赛况绑定将随档案一并存入回收站，恢复后自动重新关联。',
          recoverable: true,
        });
        if (!ok) return;
        try {
          const res = await apiFetch(`/api/admin/players/${id}`, { method: 'DELETE' });
          showToast(res.message || '球员已移入回收站', 'success');
          if (getCtx().refreshTrashBadge) getCtx().refreshTrashBadge();
          reload();
        } catch (err) {
          showToast(err.message || '删除失败', 'error');
        }
      });
    });
  }

  function openPlayerModal(existing, teams, onSaved) {
    const isEdit = Boolean(existing);
    const collegeTeams = teams.filter((t) => t.category === '书院足球队');
    const hometownTeams = teams.filter((t) => t.category === '老乡杯足球队');
    const initHometownIdSet = new Set(
      existing && Array.isArray(existing.hometown_team_ids) && existing.hometown_team_ids.length
        ? existing.hometown_team_ids.map((n) => Number(n))
        : existing && existing.hometown_team_id
        ? [Number(existing.hometown_team_id)]
        : []
    );

    getCtx().openModal({
      title: isEdit ? `编辑球员：${existing.name}` : '注册新球员',
      bodyHtml: `
        <div class="form-group">
          <label class="form-label">球员照片</label>
          <div class="upload-preview-box">
            <img src="${escapeHtml((existing && existing.photo_url) || '/assets/player-default.svg')}" alt="照片" class="upload-thumb" id="plPhotoPrev" style="object-fit:cover;">
            <input type="file" id="plPhotoFile" accept="image/jpeg,image/png,image/webp,image/gif" class="hidden">
            <input type="hidden" id="plPhotoUrl" value="${escapeHtml(existing ? existing.photo_url : '')}">
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-outline btn-sm" id="plPhotoUploadBtn">上传照片</button>
              <button type="button" class="btn btn-ghost btn-sm" id="plPhotoClearBtn">清除</button>
            </div>
          </div>
        </div>

        <div class="form-row-3">
          <div class="form-group">
            <label class="form-label" for="plName">姓名 *</label>
            <input type="text" class="form-input" id="plName" value="${escapeHtml(existing ? existing.name : '')}" required>
          </div>
          <div class="form-group">
            <label class="form-label" for="plJersey">球衣号码</label>
            <input type="text" class="form-input" id="plJersey" value="${escapeHtml(existing ? existing.jersey_number : '')}" placeholder="如：10">
          </div>
          <div class="form-group">
            <label class="form-label" for="plCareerStatus">生涯状态</label>
            <select class="form-select" id="plCareerStatus">
              <option value="现役" ${!existing || existing.career_status !== '退役' ? 'selected' : ''}>现役</option>
              <option value="退役" ${existing && existing.career_status === '退役' ? 'selected' : ''}>退役</option>
            </select>
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-group">
            <label class="form-label" for="plStudentId">学号</label>
            <input type="text" class="form-input" id="plStudentId" value="${escapeHtml(existing ? existing.student_id : '')}" placeholder="如：2213410001">
          </div>
          <div class="form-group">
            <label class="form-label" for="plClass">所属班级</label>
            <input type="text" class="form-input" id="plClass" value="${escapeHtml(existing ? existing.class_name : '')}" placeholder="如：计试2201">
          </div>
        </div>

        <div class="form-group" style="padding:10px 14px;background:#f8fbff;border:1px solid #d4e3f8;border-radius:var(--radius-sm);">
          <label class="checkbox-inline">
            <input type="checkbox" id="plSpecialAthlete" ${existing && existing.is_special_athlete ? 'checked' : ''}> 是否为足球特长生 <span class="player-role-badge is-special">T</span>
          </label>
        </div>

        <div class="form-group">
          <label class="form-label" for="plCollegeTeam">所属书院足球队</label>
          <select class="form-select" id="plCollegeTeam">
            <option value="">暂不绑定</option>
            ${collegeTeams
              .map(
                (t) =>
                  `<option value="${t.id}" ${existing && existing.college_team_id === t.id ? 'selected' : ''}>${escapeHtml(t.name)}</option>`
              )
              .join('')}
          </select>
        </div>

        <div class="form-group">
          <label class="form-label">所属老乡杯足球队</label>
          <div id="plHometownTeamsBox" style="display:flex;flex-wrap:wrap;gap:8px;padding:10px 12px;border:1px solid var(--border-color);border-radius:var(--radius-sm);background:#fafcff;max-height:150px;overflow-y:auto;">
            ${
              hometownTeams.length
                ? hometownTeams
                    .map((t) => {
                      const checked = initHometownIdSet.has(Number(t.id));
                      return `
                        <label style="display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border:1px solid ${checked ? 'var(--pitch-green)' : 'var(--border-color)'};border-radius:999px;background:${checked ? '#ecfdf5' : '#ffffff'};font-size:13px;font-weight:600;cursor:pointer;">
                          <input type="checkbox" data-pl-ht-id="${t.id}" ${checked ? 'checked' : ''}>
                          <span>${escapeHtml(t.name)}</span>
                        </label>
                      `;
                    })
                    .join('')
                : '<span style="font-size:12.5px;color:var(--text-muted);">暂未注册老乡杯足球队</span>'
            }
          </div>
        </div>

        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="plBio">球员简介</label>
          <textarea class="form-textarea" id="plBio" style="min-height:60px;" placeholder="可选">${escapeHtml(existing ? existing.bio : '')}</textarea>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="plCancelBtn">取消</button>
        <button type="button" class="btn btn-primary" id="plSaveBtn">${isEdit ? '保存修改' : '确认注册'}</button>
      `,
    });

    const photoFile = document.getElementById('plPhotoFile');
    document.getElementById('plPhotoUploadBtn').addEventListener('click', () => {
      photoFile.value = '';
      photoFile.click();
    });
    document.getElementById('plPhotoClearBtn').addEventListener('click', () => {
      document.getElementById('plPhotoUrl').value = '';
      document.getElementById('plPhotoPrev').src = '/assets/player-default.svg';
    });
    photoFile.addEventListener('change', async () => {
      const f = photoFile.files && photoFile.files[0];
      if (!f) return;
      try {
        const res = await uploadImageWithCompress(f, 800, { aspect: 3 / 4, title: '裁剪球员照片' });
        document.getElementById('plPhotoUrl').value = res.url;
        document.getElementById('plPhotoPrev').src = res.url;
        showToast('照片上传成功', 'success');
      } catch (err) {
        if (err && err.cancelled) return;
        showToast(err.message || '上传失败', 'error');
      }
    });

    document.querySelectorAll('#plHometownTeamsBox [data-pl-ht-id]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const lbl = chk.closest('label');
        if (lbl) {
          lbl.style.borderColor = chk.checked ? 'var(--pitch-green)' : 'var(--border-color)';
          lbl.style.background = chk.checked ? '#ecfdf5' : '#ffffff';
        }
      });
    });

    document.getElementById('plCancelBtn').addEventListener('click', getCtx().closeModal);
    document.getElementById('plSaveBtn').addEventListener('click', async () => {
      const saveBtn = document.getElementById('plSaveBtn');
      const selectedHometownIds = Array.from(document.querySelectorAll('#plHometownTeamsBox [data-pl-ht-id]:checked'))
        .map((chk) => Number(chk.getAttribute('data-pl-ht-id')))
        .filter((n) => n > 0);
      const payload = {
        name: document.getElementById('plName').value.trim(),
        jersey_number: document.getElementById('plJersey').value.trim(),
        career_status: document.getElementById('plCareerStatus').value,
        is_special_athlete: document.getElementById('plSpecialAthlete').checked,
        student_id: document.getElementById('plStudentId').value.trim(),
        class_name: document.getElementById('plClass').value.trim(),
        photo_url: document.getElementById('plPhotoUrl').value.trim(),
        college_team_id: document.getElementById('plCollegeTeam').value || null,
        hometown_team_id: selectedHometownIds[0] || null,
        hometown_team_ids: selectedHometownIds,
        bio: document.getElementById('plBio').value.trim(),
      };
      if (saveBtn) saveBtn.disabled = true;
      try {
        if (isEdit) {
          await apiFetch(`/api/admin/players/${existing.id}`, { method: 'PUT', body: payload });
          showToast('球员资料已更新并同步至参赛名单', 'success');
        } else {
          try {
            await apiFetch('/api/admin/players', { method: 'POST', body: payload });
            showToast('球员注册成功', 'success');
          } catch (dupErr) {
            if (dupErr && dupErr.status === 409 && dupErr.data && dupErr.data.code === 'DUPLICATE_DETECTED' && typeof getCtx().confirmDuplicate === 'function') {
              const confirmed = await getCtx().confirmDuplicate(dupErr.data);
              if (!confirmed) return;
              await apiFetch('/api/admin/players', { method: 'POST', body: { ...payload, force: true } });
              showToast('球员注册成功', 'success');
            } else {
              throw dupErr;
            }
          }
        }
        getCtx().closeModal();
        if (typeof onSaved === 'function') onSaved();
      } catch (err) {
        showToast(err.message || '保存失败', 'error');
      } finally {
        if (saveBtn) saveBtn.disabled = false;
      }
    });
  }

  /* ---------- 3.2 Excel / CSV 批量导入球员弹窗（支持上传 .csv 或直接粘贴表格） ---------- */
  function parseDelimitedTable(text) {
    const cleanText = String(text || '').replace(/^\uFEFF/, '').trim();
    if (!cleanText) return [];
    const firstLine = cleanText.split(/\r?\n/)[0] || '';
    const delimiter = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    for (let i = 0; i < cleanText.length; i++) {
      const ch = cleanText[i];
      if (inQuotes) {
        if (ch === '"' && cleanText[i + 1] === '"') {
          field += '"';
          i += 1;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field.trim());
        field = '';
      } else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && cleanText[i + 1] === '\n') i += 1;
        row.push(field.trim());
        if (row.some((cell) => cell !== '')) rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
    row.push(field.trim());
    if (row.some((cell) => cell !== '')) rows.push(row);
    return rows;
  }

  function mapParsedPlayerRows(matrix) {
    if (!Array.isArray(matrix) || !matrix.length) return [];
    const headerRow = matrix[0].map((h) => String(h || '').trim().toLowerCase());
    const looksLikeHeader = headerRow.some((h) => ['姓名', 'name', '学号', '球衣号码', '号码', '照片', '书院足球队'].includes(h));
    const dataRows = looksLikeHeader ? matrix.slice(1) : matrix;

    const findCol = (aliases, fallbackIdx) => {
      if (!looksLikeHeader) return fallbackIdx;
      for (let i = 0; i < headerRow.length; i++) {
        if (aliases.some((a) => headerRow[i].includes(a))) return i;
      }
      return -1;
    };

    const idxName = findCol(['姓名', 'name'], 0);
    const idxJersey = findCol(['号码', 'jersey', '号'], 1);
    const idxSid = findCol(['学号', 'student'], 2);
    const idxClass = findCol(['班级', 'class'], 3);
    const idxPhoto = findCol(['照片', '头像', 'photo', 'avatar', '图片'], 4);
    const idxStatus = findCol(['状态', 'career', '现役'], 5);
    const idxSpecial = findCol(['特长生', 'special'], 6);
    const idxCollege = findCol(['书院', 'college'], 7);
    const idxHometown = findCol(['老乡', 'hometown'], 8);

    const getCell = (r, i) => (i >= 0 && i < r.length ? String(r[i] || '').trim() : '');
    return dataRows
      .map((r) => {
        const rawPhoto = getCell(r, idxPhoto);
        return {
          name: getCell(r, idxName),
          jersey_number: getCell(r, idxJersey),
          student_id: getCell(r, idxSid),
          class_name: getCell(r, idxClass),
          photo_url: /^(\/uploads\/|https?:\/\/)/i.test(rawPhoto) ? rawPhoto : '',
          career_status: getCell(r, idxStatus) === '退役' ? '退役' : '现役',
          is_special_athlete: getCell(r, idxSpecial),
          college_team: getCell(r, idxCollege),
          hometown_teams: getCell(r, idxHometown),
        };
      })
      .filter((item) => Boolean(item.name));
  }

  function openBatchImportPlayersModal(_teams, onSaved) {
    let parsedRows = [];
    getCtx().openModal({
      title: '批量导入球员（Excel / CSV）',
      bodyHtml: `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 12px;margin-bottom:14px;border-radius:var(--radius-sm);background:#f8fbff;border:1px solid #cbdcf5;">
          <span style="font-size:13px;color:var(--text-secondary);">推荐使用原生 <code>.xlsx</code> 模板（学号已设为文本格式，生涯状态与足球特长生支持下拉选择，照片列支持直接嵌入图片或粘贴链接）。</span>
          <a href="/api/admin/players/import-template" download="xjtufa-players-template.xlsx" class="btn btn-outline btn-sm">下载 Excel 模板 (.xlsx)</a>
        </div>

        <div class="form-row-2">
          <div class="form-group">
            <label class="form-label" for="biExcelFile">上传 Excel (.xlsx) 或 CSV 文件</label>
            <input type="file" class="form-input" id="biExcelFile" accept=".xlsx,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv">
          </div>
          <div class="form-group">
            <label class="form-label" for="biDupMode">重复球员处理策略（按学号或姓名+书院队判定）</label>
            <select class="form-select" id="biDupMode">
              <option value="skip" selected>跳过已存在球员</option>
              <option value="update">覆盖更新已存在球员资料</option>
            </select>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="biPasteInput">或直接粘贴表格内容（表头：姓名,球衣号码,学号,班级,照片,生涯状态,足球特长生,书院足球队,老乡杯足球队）</label>
          <textarea class="form-textarea" id="biPasteInput" style="min-height:110px;font-family:monospace;font-size:12.5px;" placeholder="可直接从 Excel 选中多行 Ctrl+C 复制后粘贴至此（如需导入单元格内嵌照片，请通过上方上传 .xlsx 文件）..."></textarea>
        </div>

        <div id="biPreviewBox" style="max-height:240px;overflow:auto;border:1px solid var(--border-color);border-radius:var(--radius-sm);padding:10px;background:#fafcff;font-size:12.5px;color:var(--text-muted);">
          尚未解析数据，请上传 .xlsx / .csv 文件或粘贴内容。
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="biCancelBtn">取消</button>
        <button type="button" class="btn btn-primary" id="biSubmitBtn" disabled>确认导入（0 人）</button>
      `,
    });

    const fileInput = document.getElementById('biExcelFile');
    const pasteInput = document.getElementById('biPasteInput');
    const previewBox = document.getElementById('biPreviewBox');
    const submitBtn = document.getElementById('biSubmitBtn');

    function renderParsedPreview(rows, extractedPhotosCount = 0) {
      parsedRows = Array.isArray(rows) ? rows : [];
      submitBtn.disabled = parsedRows.length === 0;
      submitBtn.textContent = `确认导入（${parsedRows.length} 人）`;
      if (!parsedRows.length) {
        previewBox.innerHTML = '未识别到有效球员行（至少需包含姓名列）。';
        return;
      }
      const photoNote = extractedPhotosCount > 0 ? `，已自动提取 ${extractedPhotosCount} 张内嵌照片` : '';
      previewBox.innerHTML = `
        <div style="margin-bottom:6px;font-weight:700;color:var(--xjtu-blue-dark);">已识别 ${parsedRows.length} 名球员${photoNote}（预览前 10 条）：</div>
        <table class="admin-table" style="font-size:12px;">
          <thead>
            <tr>
              <th style="text-align:center;">照片</th>
              <th>姓名</th>
              <th>号码</th>
              <th>学号 / 班级</th>
              <th>状态 / 特长</th>
              <th>书院队</th>
              <th>老乡杯队</th>
            </tr>
          </thead>
          <tbody>
            ${parsedRows
              .slice(0, 10)
              .map(
                (r) => `
              <tr>
                <td style="text-align:center;">
                  ${
                    r.photo_url
                      ? `<img src="${escapeHtml(r.photo_url)}" alt="" style="width:28px;height:34px;object-fit:cover;border-radius:4px;border:1px solid var(--border-color);display:inline-block;">`
                      : '<span style="color:var(--text-muted);">—</span>'
                  }
                </td>
                <td><strong>${escapeHtml(r.name)}</strong></td>
                <td>${escapeHtml(r.jersey_number || '—')}</td>
                <td>${escapeHtml([r.student_id, r.class_name].filter(Boolean).join(' · ') || '—')}</td>
                <td>${escapeHtml(r.career_status)}${r.is_special_athlete ? ` / ${escapeHtml(r.is_special_athlete)}` : ''}</td>
                <td>${escapeHtml(r.college_team || '—')}</td>
                <td>${escapeHtml(r.hometown_teams || '—')}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      `;
    }

    function refreshPreviewFromText(rawText) {
      renderParsedPreview(mapParsedPlayerRows(parseDelimitedTable(rawText)), 0);
    }

    fileInput.addEventListener('change', async () => {
      const f = fileInput.files && fileInput.files[0];
      if (!f) return;
      const lower = String(f.name || '').toLowerCase();
      if (lower.endsWith('.xlsx')) {
        previewBox.innerHTML = '正在解析 Excel 文件并提取内嵌照片，请稍候...';
        submitBtn.disabled = true;
        try {
          const fd = new FormData();
          fd.append('file', f);
          const resp = await fetch('/api/admin/players/parse-xlsx', {
            method: 'POST',
            credentials: 'same-origin',
            body: fd,
          });
          const data = await resp.json().catch(() => null);
          if (!resp.ok || !data || !data.ok) {
            throw new Error((data && data.error) || `解析失败（状态码 ${resp.status}）`);
          }
          pasteInput.value = '';
          renderParsedPreview(data.rows || [], Number(data.extracted_photos_count || 0));
          showToast(`已解析 ${data.rows ? data.rows.length : 0} 名球员${data.extracted_photos_count ? `，提取照片 ${data.extracted_photos_count} 张` : ''}`, 'success');
        } catch (err) {
          previewBox.innerHTML = `<span style="color:#b91c1c;">${escapeHtml(err.message || 'Excel 解析失败')}</span>`;
          showToast(err.message || 'Excel 解析失败', 'error');
        }
        return;
      }

      try {
        const buf = await f.arrayBuffer();
        let text = '';
        try {
          text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
        } catch (_) {
          text = new TextDecoder('gb18030').decode(buf);
        }
        pasteInput.value = text;
        refreshPreviewFromText(text);
      } catch (err) {
        showToast('读取文件失败，请确认文件格式为 .xlsx 或 .csv', 'error');
      }
    });

    pasteInput.addEventListener('input', () => refreshPreviewFromText(pasteInput.value));
    document.getElementById('biCancelBtn').addEventListener('click', getCtx().closeModal);
    submitBtn.addEventListener('click', async () => {
      if (!parsedRows.length) return;
      submitBtn.disabled = true;
      submitBtn.textContent = '正在导入...';
      try {
        const res = await apiFetch('/api/admin/players/batch-import', {
          method: 'POST',
          body: {
            rows: parsedRows,
            duplicate_mode: document.getElementById('biDupMode').value,
          },
        });
        showToast(res.message || '批量导入成功', 'success', 4500);
        getCtx().closeModal();
        if (typeof onSaved === 'function') onSaved();
      } catch (err) {
        showToast(err.message || '导入失败', 'error');
        submitBtn.disabled = false;
        submitBtn.textContent = `确认导入（${parsedRows.length} 人）`;
      }
    });
  }



  async function renderRefereesPanel(q = '', showInactive = false) {
    const includeInactive = showInactive === true || showInactive === '1' || showInactive === '全部';
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    params.set('include_inactive', includeInactive ? '1' : '0');
    const query = params.toString() ? `?${params.toString()}` : '';
    const data = await apiFetch(`/api/admin/referees${query}`);
    const items = [...(Array.isArray(data.items) ? data.items : [])].sort(compareAdminReferees);

    getCtx().adminContent.innerHTML = `
      <div class="panel-card">
        <div class="panel-header">
          <div class="toolbar-inline">
            <h2 class="panel-title">裁判员名录（${items.length}）</h2>
            <label class="checkbox-inline" style="font-size:13.5px;white-space:nowrap;margin:0 4px;">
              <input type="checkbox" id="adminRefShowInactiveChk" ${includeInactive ? 'checked' : ''}> 显示离任裁判员
            </label>
            <input type="search" class="form-input" id="adminRefSearch" value="${escapeHtml(q)}" placeholder="搜索裁判姓名、等级或学号..." style="width:210px;">
            <button type="button" class="btn btn-outline btn-sm" id="adminRefSearchBtn">筛选</button>
          </div>
          <button type="button" class="btn btn-primary" id="addRefereeBtn">+ 新增裁判员</button>
        </div>

        <div class="table-responsive">
          <table class="admin-table">
            <thead>
              <tr>
                <th style="text-align:center;">照片</th>
                <th style="text-align:center;">姓名</th>
                <th style="text-align:center;">裁判等级</th>
                <th style="text-align:center;">状态</th>
                <th style="text-align:center;">学号 / 联系方式</th>
                <th style="text-align:center;">执裁场次（主裁/边裁/四官）</th>
                <th style="text-align:center;">操作</th>
              </tr>
            </thead>
            <tbody>
              ${
                items.length
                  ? items
                      .map(
                        (r) => `
                    <tr>
                      <td style="text-align:center;">
                        <img src="${escapeHtml(r.photo_url || '/assets/player-default.svg')}" alt="" style="width:36px;height:44px;object-fit:cover;border-radius:6px;border:1px solid var(--border-color);display:inline-block;">
                      </td>
                      <td style="text-align:center;"><strong>${escapeHtml(r.name)}</strong></td>
                      <td style="text-align:center;"><span class="badge badge-blue">${escapeHtml(r.level || '校级裁判')}</span></td>
                      <td style="text-align:center;"><span class="badge ${r.status === '离任' ? 'badge-gray' : 'badge-green'}">${escapeHtml(r.status || '在任')}</span></td>
                      <td style="text-align:center;">
                        <div>${escapeHtml(r.student_id || '—')}</div>
                        ${r.contact ? `<div style="font-size:12px;color:var(--text-muted);">${escapeHtml(r.contact)}</div>` : ''}
                      </td>
                      <td style="text-align:center;white-space:nowrap;">
                        <strong>${r.total_count || 0} 场</strong>
                        <span style="font-size:12px;color:var(--text-muted);">（${r.main_count || 0} / ${r.assistant_count || 0} / ${r.fourth_count || 0}）</span>
                      </td>
                      <td style="text-align:center;">
                        <div class="table-actions">
                          <button type="button" class="btn btn-outline btn-sm" data-edit-ref="${r.id}">编辑</button>
                          <button type="button" class="btn btn-danger-outline btn-sm" data-del-ref="${r.id}">删除</button>
                        </div>
                      </td>
                    </tr>
                  `
                      )
                      .join('')
                  : '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:32px;">暂无裁判员记录，点击右上角「+ 新增裁判员」添加</td></tr>'
              }
            </tbody>
          </table>
        </div>
      </div>
    `;

    const reload = () =>
      renderRefereesPanel(
        document.getElementById('adminRefSearch').value.trim(),
        document.getElementById('adminRefShowInactiveChk').checked
      );

    document.getElementById('addRefereeBtn').addEventListener('click', () => openRefereeModal(null, reload));
    document.getElementById('adminRefShowInactiveChk').addEventListener('change', reload);
    document.getElementById('adminRefSearchBtn').addEventListener('click', reload);
    document.getElementById('adminRefSearch').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') reload();
    });

    getCtx().adminContent.querySelectorAll('[data-edit-ref]').forEach((b) => {
      b.addEventListener('click', () => {
        const id = Number(b.getAttribute('data-edit-ref'));
        const found = items.find((r) => r.id === id);
        if (found) openRefereeModal(found, reload);
      });
    });

    getCtx().adminContent.querySelectorAll('[data-del-ref]').forEach((b) => {
      b.addEventListener('click', async () => {
        const id = Number(b.getAttribute('data-del-ref'));
        const found = items.find((r) => Number(r.id) === id);
        const ok = await getCtx().confirmDanger({
          title: '移入回收站 · 裁判员档案',
          targetName: found ? `${found.name}（${found.level}）` : `裁判员 #${id}`,
          message: '确定要删除该裁判员记录吗？',
          impact: '已指派场次的裁判关联会暂清空并记入快照，从回收站恢复后将自动还原所有执裁指派。',
          recoverable: true,
        });
        if (!ok) return;
        try {
          const res = await apiFetch(`/api/admin/referees/${id}`, { method: 'DELETE' });
          showToast(res.message || '裁判员已移入回收站', 'success');
          if (getCtx().refreshTrashBadge) getCtx().refreshTrashBadge();
          reload();
        } catch (err) {
          showToast(err.message || '删除失败', 'error');
        }
      });
    });
  }

  function openRefereeModal(existing, onSaved) {
    const isEdit = Boolean(existing);
    const levels = ['国家级裁判', '国家一级裁判', '国家二级裁判', '国家三级裁判', '校级裁判', '实习裁判'];
    const initLevel = (existing && existing.level) || '校级裁判';

    getCtx().openModal({
      title: isEdit ? `编辑裁判员：${existing.name}` : '新增裁判员',
      size: 'sm',
      bodyHtml: `
        <div class="form-row-2">
          <div class="form-group">
            <label class="form-label" for="rfName">姓名 *</label>
            <input type="text" class="form-input" id="rfName" value="${escapeHtml(existing ? existing.name : '')}" required>
          </div>
          <div class="form-group">
            <label class="form-label" for="rfLevel">裁判等级</label>
            <select class="form-select" id="rfLevel">
              ${levels.map((lv) => `<option value="${lv}" ${initLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="form-row-2">
          <div class="form-group">
            <label class="form-label" for="rfStudentId">学号</label>
            <input type="text" class="form-input" id="rfStudentId" value="${escapeHtml(existing ? existing.student_id : '')}">
          </div>
          <div class="form-group">
            <label class="form-label" for="rfStatus">状态</label>
            <select class="form-select" id="rfStatus">
              <option value="在任" ${!existing || existing.status !== '离任' ? 'selected' : ''}>在任</option>
              <option value="离任" ${existing && existing.status === '离任' ? 'selected' : ''}>离任</option>
            </select>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="rfContact">联系方式</label>
          <input type="text" class="form-input" id="rfContact" value="${escapeHtml(existing ? existing.contact : '')}" placeholder="手机号 / 微信号">
        </div>
        <div class="form-group">
          <label class="form-label">证件照</label>
          <div class="upload-preview-box">
            <img src="${escapeHtml((existing && existing.photo_url) || '/assets/player-default.svg')}" alt="" class="upload-thumb" id="rfPhotoPrev">
            <input type="hidden" id="rfPhotoUrl" value="${escapeHtml(existing ? existing.photo_url : '')}">
            <input type="file" id="rfPhotoFile" accept="image/jpeg,image/png,image/webp,image/gif" class="hidden">
            <button type="button" class="btn btn-outline btn-sm" id="rfPhotoBtn">上传照片</button>
          </div>
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="rfNotes">备注</label>
          <input type="text" class="form-input" id="rfNotes" value="${escapeHtml(existing ? existing.notes : '')}" placeholder="如：证书编号、执裁特长等">
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="rfCancelBtn">取消</button>
        <button type="button" class="btn btn-primary" id="rfSaveBtn">${isEdit ? '保存更改' : '添加裁判员'}</button>
      `,
    });

    const fEl = document.getElementById('rfPhotoFile');
    document.getElementById('rfPhotoBtn').addEventListener('click', () => {
      fEl.value = '';
      fEl.click();
    });
    fEl.addEventListener('change', async () => {
      const f = fEl.files && fEl.files[0];
      if (!f) return;
      try {
        const res = await uploadImageWithCompress(f, 600, { aspect: 3 / 4, title: '裁剪裁判员照片' });
        document.getElementById('rfPhotoUrl').value = res.url;
        document.getElementById('rfPhotoPrev').src = res.url;
        showToast('照片上传成功', 'success');
      } catch (err) {
        if (err && err.cancelled) return;
        showToast(err.message || '上传失败', 'error');
      }
    });

    document.getElementById('rfCancelBtn').addEventListener('click', getCtx().closeModal);
    document.getElementById('rfSaveBtn').addEventListener('click', async () => {
      const saveBtn = document.getElementById('rfSaveBtn');
      const payload = {
        name: document.getElementById('rfName').value.trim(),
        level: document.getElementById('rfLevel').value,
        student_id: document.getElementById('rfStudentId').value.trim(),
        status: document.getElementById('rfStatus').value,
        contact: document.getElementById('rfContact').value.trim(),
        photo_url: document.getElementById('rfPhotoUrl').value.trim(),
        notes: document.getElementById('rfNotes').value.trim(),
      };
      if (!payload.name) return showToast('请填写裁判员姓名', 'warning');
      if (saveBtn) saveBtn.disabled = true;
      try {
        if (isEdit) {
          await apiFetch(`/api/admin/referees/${existing.id}`, { method: 'PUT', body: payload });
          showToast('裁判员资料已更新', 'success');
        } else {
          try {
            await apiFetch('/api/admin/referees', { method: 'POST', body: payload });
            showToast('裁判员添加成功', 'success');
          } catch (dupErr) {
            if (dupErr && dupErr.status === 409 && dupErr.data && dupErr.data.code === 'DUPLICATE_DETECTED' && typeof getCtx().confirmDuplicate === 'function') {
              const confirmed = await getCtx().confirmDuplicate(dupErr.data);
              if (!confirmed) return;
              await apiFetch('/api/admin/referees', { method: 'POST', body: { ...payload, force: true } });
              showToast('裁判员添加成功', 'success');
            } else {
              throw dupErr;
            }
          }
        }
        getCtx().closeModal();
        if (typeof onSaved === 'function') onSaved();
      } catch (err) {
        showToast(err.message || '保存失败', 'error');
      } finally {
        if (saveBtn) saveBtn.disabled = false;
      }
    });
  }

  /* ==================== 4. 赛事竞赛数据中心（参赛名单 / 赛程赛果 / 赛中事件 / 淘汰赛对阵图） ==================== */

  global._AdminFootballEntities = {
    fetchPublishers,
    buildPublisherOptionsHtml,
    bindInlineAddPublisher,
    openPublishersModal,
    renderTeamsPanel,
    renderPlayersPanel,
    renderRefereesPanel,
  };
})(window);
