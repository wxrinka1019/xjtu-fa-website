/* =========================================================
   交大足协官网 - 极简高级版 Canvas 赛果战报图 / 赛事预告海报生成器
   （纯客户端 Canvas 合成，长姓名自动换行完整展示，零外部依赖，兼容严格 CSP）
   ========================================================= */
(function (global) {
  function loadImageSafe(src) {
    return new Promise((resolve) => {
      if (!src) return resolve(null);
      const img = new Image();
      if (/^https?:\/\//i.test(src) && !src.startsWith(global.location.origin)) {
        img.crossOrigin = 'anonymous';
      }
      const timer = setTimeout(() => resolve(null), 5000);
      img.onload = () => {
        clearTimeout(timer);
        resolve(img);
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      img.src = src;
    });
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function drawClippedImage(ctx, img, x, y, w, h, mode = 'contain') {
    if (!img || !img.naturalWidth || !img.naturalHeight) return;
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const scale = mode === 'cover' ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih);
    const sw = iw * scale;
    const sh = ih * scale;
    ctx.drawImage(img, x + (w - sw) / 2, y + (h - sh) / 2, sw, sh);
  }

  // 自动换行拆行（永不截断人名或队名）
  function wrapTextLines(ctx, text, maxWidth) {
    const raw = String(text || '').trim();
    if (!raw) return [];
    const lines = [];
    let current = '';
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (ch === '\n') {
        if (current) lines.push(current);
        current = '';
        continue;
      }
      const next = current + ch;
      if (ctx.measureText(next).width > maxWidth && current.length > 0) {
        lines.push(current.trimEnd());
        current = ch === ' ' ? '' : ch;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current.trimEnd());
    return lines;
  }

  function drawCrestBadge(ctx, img, cx, cy, radius, fallbackText = '队') {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 14, 34, 0.34)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.stroke();
    ctx.clip();
    if (img) {
      const pad = Math.round(radius * 0.16);
      drawClippedImage(ctx, img, cx - radius + pad, cy - radius + pad, (radius - pad) * 2, (radius - pad) * 2, 'contain');
    } else {
      ctx.fillStyle = '#004e97';
      ctx.font = 'bold 46px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(fallbackText || '队').slice(0, 1), cx, cy);
    }
    ctx.restore();
  }

  function showPosterModal(canvas, filename, titleText, options = {}) {
    const existing = document.querySelector('.poster-modal-overlay');
    if (existing) existing.remove();

    const dataUrl = canvas.toDataURL('image/png');
    const overlay = document.createElement('div');
    overlay.className = 'poster-modal-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.innerHTML = `
      <div class="poster-modal-dialog${options && options.isLongPoster ? ' is-long-poster' : ''}">
        <div class="poster-modal-head">
          <h3 class="poster-modal-title"></h3>
          <button type="button" class="poster-modal-close" aria-label="关闭">&times;</button>
        </div>
        <div class="poster-modal-body">
          <img class="poster-modal-img" alt="海报预览">
        </div>
        <div class="poster-modal-foot">
          <span style="font-size:12.5px;color:var(--text-muted);">手机端可长按图片或点击下载保存分享</span>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-outline btn-sm poster-cancel-btn">关闭</button>
            <a class="btn btn-primary btn-sm poster-download-link">下载高清 PNG</a>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    overlay.querySelector('.poster-modal-title').textContent = titleText || '图片预览';
    overlay.querySelector('.poster-modal-img').src = dataUrl;
    const dlLink = overlay.querySelector('.poster-download-link');
    dlLink.href = dataUrl;
    dlLink.download = filename;

    const closeFn = () => overlay.remove();
    overlay.querySelector('.poster-modal-close').addEventListener('click', closeFn);
    overlay.querySelector('.poster-cancel-btn').addEventListener('click', closeFn);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeFn();
    });
  }

  function getDefaultSiteLogoUrl() {
    const logo = document.querySelector('#siteLogo, #adminSidebarLogo');
    return (logo && logo.getAttribute('src')) || '/assets/logo-default.svg';
  }

  /* ==================== 极简高颜值比赛赛果战报图 / 赛事预告海报 ==================== */
  async function openMatchPoster(matchData, customLogoUrl) {
    if (!matchData) return;
    const isCompleted = matchData.status === 'completed';
    const W = 1080;

    // 预测量文本换行行数，动态调整高度，确保过长队名与全部进球球员姓名完整展示
    const measureCanvas = document.createElement('canvas');
    const mctx = measureCanvas.getContext('2d');

    const homeName = matchData.home_team_name || '主队';
    const awayName = matchData.away_team_name || '客队';
    mctx.font = '700 30px "Microsoft YaHei", "PingFang SC", sans-serif';
    const homeNameLines = wrapTextLines(mctx, homeName, 310);
    const awayNameLines = wrapTextLines(mctx, awayName, 310);
    const maxNameLines = Math.max(homeNameLines.length, awayNameLines.length, 1);

    const events = Array.isArray(matchData.events) ? matchData.events : [];
    const goalTypes = new Set(['goal', 'penalty_goal', 'own_goal']);
    const homeGoals = [];
    const awayGoals = [];

    const GOAL_FONT = '600 24px "Microsoft YaHei", "PingFang SC", sans-serif';
    const GOAL_LINE_H = 34;
    const GOAL_ITEM_GAP = 14;
    const GOAL_COL_W = 415;

    mctx.font = GOAL_FONT;
    for (const ev of events) {
      if (!goalTypes.has(ev.event_type)) continue;
      const isHomeCredit =
        (ev.event_type === 'own_goal' && Number(ev.team_id) === Number(matchData.away_team_id)) ||
        (ev.event_type !== 'own_goal' && Number(ev.team_id) === Number(matchData.home_team_id));
      const minLabel = ev.minute_label || `${ev.minute || 0}'`;
      const numStr = ev.player_jersey ? `${ev.player_jersey} ` : '';
      const suffix = ev.event_type === 'penalty_goal' ? ' (点)' : ev.event_type === 'own_goal' ? ' (乌龙)' : '';
      const fullText = `${minLabel}  ${numStr}${ev.player_name || '球员'}${suffix}`;
      const wrapped = wrapTextLines(mctx, fullText, GOAL_COL_W);
      if (isHomeCredit) homeGoals.push(wrapped);
      else awayGoals.push(wrapped);
    }

    const calcGoalsH = (entries) => {
      if (!entries.length) return 0;
      let total = 0;
      entries.forEach((lines, idx) => {
        total += lines.length * GOAL_LINE_H;
        if (idx < entries.length - 1) total += GOAL_ITEM_GAP;
      });
      return total;
    };

    const hasPen =
      isCompleted &&
      matchData.home_penalty_score !== null &&
      matchData.home_penalty_score !== undefined &&
      matchData.away_penalty_score !== null &&
      matchData.away_penalty_score !== undefined;

    const headerTopY = 112;
    const crestCenterY = 398;
    const nameStartY = crestCenterY + 132;
    const metaY = nameStartY + (maxNameLines - 1) * 38 + 64;

    const hasGoals = isCompleted && (homeGoals.length > 0 || awayGoals.length > 0);
    const dividerY = metaY + 54;
    const goalsStartY = dividerY + 46;
    const maxGoalsH = Math.max(calcGoalsH(homeGoals), calcGoalsH(awayGoals));

    const contentBottomY = hasGoals ? goalsStartY + maxGoalsH + 66 : metaY + 96;
    const H = Math.max(960, contentBottomY + 118);

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    const [siteLogo, homeLogo, awayLogo] = await Promise.all([
      loadImageSafe(customLogoUrl || getDefaultSiteLogoUrl()),
      loadImageSafe(matchData.home_team_logo || '/assets/logo-default.svg'),
      loadImageSafe(matchData.away_team_logo || '/assets/logo-default.svg'),
    ]);

    // 层次感深交大蓝渐变背景 + 中央柔光
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, '#001e3c');
    bgGrad.addColorStop(0.45, '#004e97');
    bgGrad.addColorStop(1, '#051f3e');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    const glow = ctx.createRadialGradient(W / 2, crestCenterY, 30, W / 2, crestCenterY, 460);
    glow.addColorStop(0, 'rgba(96, 165, 250, 0.22)');
    glow.addColorStop(1, 'rgba(0, 78, 151, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // 极淡几何球场底纹（不喧宾夺主）
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(W / 2, crestCenterY, 270, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(72, crestCenterY);
    ctx.lineTo(W - 72, crestCenterY);
    ctx.stroke();
    ctx.restore();

    // 顶部细金边
    ctx.fillStyle = '#e5c46a';
    ctx.fillRect(0, 0, W, 6);

    // 顶部赛事标题与轮次（精简留白）
    const archiveLine = [matchData.academic_year, matchData.archive_title].filter(Boolean).join(' · ') || '校园足球赛事';
    const roundLine = [matchData.stage, matchData.round_name].filter(Boolean).join(' · ');

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f3d88b';
    ctx.font = '700 32px "Microsoft YaHei", "PingFang SC", sans-serif';
    const archLines = wrapTextLines(ctx, archiveLine, 920).slice(0, 2);
    archLines.forEach((ln, idx) => {
      ctx.fillText(ln, W / 2, headerTopY + idx * 42);
    });

    if (roundLine) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.font = '600 23px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText(roundLine, W / 2, headerTopY + archLines.length * 42 + 12);
    }

    // 视觉主体：主客队队徽 + 超大比分 / VS
    const homeX = 228;
    const awayX = W - 228;
    drawCrestBadge(ctx, homeLogo, homeX, crestCenterY, 92, homeName);
    drawCrestBadge(ctx, awayLogo, awayX, crestCenterY, 92, awayName);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 30px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    homeNameLines.forEach((ln, idx) => {
      ctx.fillText(ln, homeX, nameStartY + idx * 38);
    });
    awayNameLines.forEach((ln, idx) => {
      ctx.fillText(ln, awayX, nameStartY + idx * 38);
    });

    if (isCompleted) {
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 116px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.fillText(`${matchData.home_score ?? 0} - ${matchData.away_score ?? 0}`, W / 2, crestCenterY - (hasPen ? 12 : 0));

      if (hasPen) {
        roundRectPath(ctx, W / 2 - 110, crestCenterY + 62, 220, 40, 20);
        ctx.fillStyle = 'rgba(229, 196, 106, 0.2)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(229, 196, 106, 0.75)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#f8e29a';
        ctx.font = '700 22px "Microsoft YaHei", sans-serif';
        ctx.fillText(`点球 ${matchData.home_penalty_score} - ${matchData.away_penalty_score}`, W / 2, crestCenterY + 83);
      }
    } else {
      ctx.fillStyle = '#f3d88b';
      ctx.font = '900 88px "Segoe UI", sans-serif';
      ctx.fillText('VS', W / 2, crestCenterY);
    }

    // 精简时间与场地单行
    const metaText = [matchData.match_time, matchData.venue].filter(Boolean).join('  ·  ');
    if (metaText) {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
      ctx.font = '500 22px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText(metaText, W / 2, metaY);
    }

    // 极简透明分栏进球记录（仅在完赛且有进球时绘制，长姓名自动多行完整显示）
    if (hasGoals) {
      const lineGrad = ctx.createLinearGradient(88, 0, W - 88, 0);
      lineGrad.addColorStop(0, 'rgba(255,255,255,0)');
      lineGrad.addColorStop(0.5, 'rgba(255,255,255,0.28)');
      lineGrad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = lineGrad;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(88, dividerY);
      ctx.lineTo(W - 88, dividerY);
      ctx.stroke();

      // 中央极细竖线
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(W / 2, goalsStartY - 8);
      ctx.lineTo(W / 2, goalsStartY + maxGoalsH + 4);
      ctx.stroke();

      ctx.font = GOAL_FONT;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.textBaseline = 'top';

      // 主队进球（靠中线右对齐，视觉对称高级）
      ctx.textAlign = 'right';
      let hy = goalsStartY;
      homeGoals.forEach((lines) => {
        lines.forEach((ln) => {
          ctx.fillText(ln, W / 2 - 36, hy);
          hy += GOAL_LINE_H;
        });
        hy += GOAL_ITEM_GAP;
      });

      // 客队进球（靠中线左对齐）
      ctx.textAlign = 'left';
      let ay = goalsStartY;
      awayGoals.forEach((lines) => {
        lines.forEach((ln) => {
          ctx.fillText(ln, W / 2 + 36, ay);
          ay += GOAL_LINE_H;
        });
        ay += GOAL_ITEM_GAP;
      });
    }

    // 底部低调精致品牌水印
    const footY = H - 56;
    ctx.textBaseline = 'middle';
    if (siteLogo) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(W / 2 - 142, footY, 18, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.clip();
      drawClippedImage(ctx, siteLogo, W / 2 - 157, footY - 15, 30, 30, 'contain');
      ctx.restore();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.font = '600 20px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('西安交通大学学生足球协会', W / 2 - 114, footY);
    } else {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.font = '600 20px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('西安交通大学学生足球协会', W / 2, footY);
    }

    const safeName = `${homeName}vs${awayName}`.replace(/[\\/:*?"<>|]+/g, '_');
    showPosterModal(
      canvas,
      `${safeName}-${isCompleted ? '战报' : '预告'}.png`,
      isCompleted ? '赛果战报图' : '赛事预告海报'
    );
  }

  /* ==================== 批量赛程图 / 赛果图生成器（全部 / 某日） ==================== */
  const BOARD_WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  function extractMatchDateParts(rawTime) {
    const s = String(rawTime || '').trim();
    if (!s) return { dateStr: '', displayDate: '待定日期', weekdayLabel: '', clock: '' };
    const dm = s.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
    const tm = s.match(/(\d{1,2}:\d{2})/);
    const pad2 = (v) => String(parseInt(v, 10)).padStart(2, '0');
    const clock = tm ? `${pad2(tm[1].split(':')[0])}:${tm[1].split(':')[1]}` : '';
    if (!dm) {
      return { dateStr: '', displayDate: '待定日期', weekdayLabel: '', clock };
    }
    const y = parseInt(dm[1], 10);
    const mo = parseInt(dm[2], 10);
    const d = parseInt(dm[3], 10);
    const dateStr = `${y}-${pad2(mo)}-${pad2(d)}`;
    const dt = new Date(Date.UTC(y, mo - 1, d));
    const weekdayLabel = BOARD_WEEKDAYS[dt.getUTCDay()] || '';
    return {
      dateStr,
      displayDate: `${y}年${pad2(mo)}月${pad2(d)}日`,
      weekdayLabel,
      clock,
    };
  }

  function compareGroupNatural(a, b) {
    const ga = String(a || '').trim();
    const gb = String(b || '').trim();
    if (ga === gb) return 0;
    const parse = (s) => {
      const mLetter = s.match(/^([A-Za-z]+)组/);
      if (mLetter) return { kind: 0, val: mLetter[1].toUpperCase(), raw: s };
      const mNum = s.match(/^第?(\d+)组/);
      if (mNum) return { kind: 1, val: parseInt(mNum[1], 10), raw: s };
      return { kind: 2, val: s, raw: s };
    };
    const pa = parse(ga);
    const pb = parse(gb);
    if (pa.kind !== pb.kind) return pa.kind - pb.kind;
    if (pa.kind === 1) return pa.val - pb.val;
    if (pa.val < pb.val) return -1;
    if (pa.val > pb.val) return 1;
    return pa.raw.localeCompare(pb.raw, 'zh-Hans-CN');
  }

  function sortMatchesForBoard(matches) {
    return [...(Array.isArray(matches) ? matches : [])].sort((a, b) => {
      const ta = extractMatchDateParts(a.match_time);
      const tb = extractMatchDateParts(b.match_time);
      const da = ta.dateStr || '9999-99-99';
      const dbStr = tb.dateStr || '9999-99-99';
      if (da !== dbStr) return da.localeCompare(dbStr);
      if (ta.clock !== tb.clock) return (ta.clock || '99:99').localeCompare(tb.clock || '99:99');
      const gCmp = compareGroupNatural(a.round_name || '', b.round_name || '');
      if (gCmp !== 0) return gCmp;
      const na = parseInt(String(a.match_no || '').trim(), 10);
      const nb = parseInt(String(b.match_no || '').trim(), 10);
      if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
      return Number(a.id || 0) - Number(b.id || 0);
    });
  }

  function collectMatchGoalLines(match, mctx, maxW) {
    const events = Array.isArray(match && match.events) ? match.events : [];
    const goalTypes = new Set(['goal', 'penalty_goal', 'own_goal']);
    const homeItems = [];
    const awayItems = [];
    for (const ev of events) {
      if (!ev || !goalTypes.has(ev.event_type)) continue;
      const isHomeCredit =
        (ev.event_type === 'own_goal' && Number(ev.team_id) === Number(match.away_team_id)) ||
        (ev.event_type !== 'own_goal' && Number(ev.team_id) === Number(match.home_team_id));
      const minLbl = ev.minute_label || `${ev.minute ?? 0}'`;
      const suffix = ev.event_type === 'penalty_goal' ? '(点)' : ev.event_type === 'own_goal' ? '(乌龙)' : '';
      const txt = `${ev.player_name || '球员'}${suffix} ${minLbl}`;
      if (isHomeCredit) homeItems.push(txt);
      else awayItems.push(txt);
    }
    mctx.font = '500 18px "Microsoft YaHei", "PingFang SC", sans-serif';
    const homeLines = homeItems.length ? wrapTextLines(mctx, homeItems.join(' · '), maxW) : [];
    const awayLines = awayItems.length ? wrapTextLines(mctx, awayItems.join(' · '), maxW) : [];
    return { homeLines, awayLines };
  }

  function drawSmallCrest(ctx, img, cx, cy, radius, fallbackText) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.stroke();
    ctx.clip();
    if (img) {
      const pad = Math.round(radius * 0.14);
      drawClippedImage(ctx, img, cx - radius + pad, cy - radius + pad, (radius - pad) * 2, (radius - pad) * 2, 'contain');
    } else {
      ctx.fillStyle = '#004e97';
      ctx.font = `700 ${Math.round(radius * 0.86)}px "Microsoft YaHei", "PingFang SC", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(fallbackText || '队').slice(0, 1), cx, cy);
    }
    ctx.restore();
  }

  async function renderMatchBoardPoster({
    mode = 'schedule',
    scope = 'all',
    dateStr = '',
    archive = {},
    matches = [],
    showScorers = false,
    customLogoUrl = '',
  }) {
    const isResults = mode === 'results';
    const sortedAll = sortMatchesForBoard(
      (Array.isArray(matches) ? matches : []).filter((m) => (isResults ? m.status === 'completed' : true))
    );
    const filtered =
      scope === 'day' && dateStr
        ? sortedAll.filter((m) => extractMatchDateParts(m.match_time).dateStr === dateStr)
        : sortedAll;
    if (!filtered.length) return;

    const W = 1080;
    const CARD_X = 48;
    const CARD_W = W - CARD_X * 2; // 984
    const CARD_GAP = 16;
    const SECTION_GAP = 26;
    const SECTION_HEAD_H = 54;
    const NAME_MAX_W = 268;
    const NAME_LINE_H = 32;
    const GOAL_LINE_H = 26;
    const GOAL_COL_W = 420;

    // 预测量所有文本与卡片高度
    const measureCanvas = document.createElement('canvas');
    const mctx = measureCanvas.getContext('2d');

    const archLine = [archive.academic_year, archive.title].filter(Boolean).join(' · ') || '校园足球赛事';
    mctx.font = '800 38px "Microsoft YaHei", "PingFang SC", sans-serif';
    const archTitleLines = wrapTextLines(mctx, archLine, 920).slice(0, 3);

    const groups = [];
    if (scope === 'day' && dateStr) {
      groups.push({ key: dateStr, info: extractMatchDateParts(dateStr), items: filtered });
    } else {
      const gMap = new Map();
      for (const m of filtered) {
        const dp = extractMatchDateParts(m.match_time);
        const key = dp.dateStr || '__undated__';
        if (!gMap.has(key)) gMap.set(key, { key, info: dp, items: [] });
        gMap.get(key).items.push(m);
      }
      for (const g of gMap.values()) groups.push(g);
    }

    const measuredGroups = groups.map((g) => {
      const cards = g.items.map((m) => {
        const dp = extractMatchDateParts(m.match_time);
        mctx.font = '700 25px "Microsoft YaHei", "PingFang SC", sans-serif';
        const homeLines = wrapTextLines(mctx, m.home_team_name || '主队', NAME_MAX_W);
        const awayLines = wrapTextLines(mctx, m.away_team_name || '客队', NAME_MAX_W);
        const maxNameLines = Math.max(homeLines.length, awayLines.length, 1);

        const hasPen =
          isResults &&
          m.home_penalty_score !== null &&
          m.home_penalty_score !== undefined &&
          m.away_penalty_score !== null &&
          m.away_penalty_score !== undefined;

        const goalInfo = isResults && showScorers ? collectMatchGoalLines(m, mctx, GOAL_COL_W) : { homeLines: [], awayLines: [] };
        const hasGoalLines = goalInfo.homeLines.length > 0 || goalInfo.awayLines.length > 0;
        const maxGoalLines = Math.max(goalInfo.homeLines.length, goalInfo.awayLines.length);

        const topMetaH = 44;
        const matchupH = Math.max(76, maxNameLines * NAME_LINE_H + 18 + (hasPen ? 28 : 0));
        const goalsH = hasGoalLines ? 18 + maxGoalLines * GOAL_LINE_H + 14 : 0;
        const cardH = topMetaH + matchupH + goalsH + 18;
        return {
          match: m,
          dp,
          homeLines,
          awayLines,
          hasPen,
          goalInfo,
          hasGoalLines,
          topMetaH,
          matchupH,
          cardH,
        };
      });
      const cardsTotalH = cards.reduce((sum, c, idx) => sum + c.cardH + (idx > 0 ? CARD_GAP : 0), 0);
      return {
        ...g,
        cards,
        totalH: (scope === 'all' ? SECTION_HEAD_H : 0) + cardsTotalH,
      };
    });

    const headerTopY = 58;
    const brandY = headerTopY + 24;
    const archStartY = brandY + 62;
    const pillY = archStartY + archTitleLines.length * 48 + 14;
    const subY = pillY + 46;
    const contentStartY = subY + 44;
    const bodyH = measuredGroups.reduce((sum, g, idx) => sum + g.totalH + (idx > 0 ? SECTION_GAP : 0), 0);
    const footerH = 112;
    const logicalH = contentStartY + bodyH + footerH;

    // 防止超长赛事触发浏览器 Canvas 高度上限（超过 14000px 等比缩放）
    const MAX_CANVAS_H = 14000;
    const scale = logicalH > MAX_CANVAS_H ? MAX_CANVAS_H / logicalH : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(W * scale);
    canvas.height = Math.round(logicalH * scale);
    const ctx = canvas.getContext('2d');
    if (scale !== 1) ctx.scale(scale, scale);

    // 并发预加载会徽与全部唯一球队队徽
    const uniqueLogoUrls = Array.from(
      new Set(
        filtered
          .flatMap((m) => [m.home_team_logo || '/assets/logo-default.svg', m.away_team_logo || '/assets/logo-default.svg'])
          .filter(Boolean)
      )
    );
    const [siteLogo, ...loadedLogos] = await Promise.all([
      loadImageSafe(customLogoUrl || getDefaultSiteLogoUrl()),
      ...uniqueLogoUrls.map((u) => loadImageSafe(u)),
    ]);
    const logoMap = new Map();
    uniqueLogoUrls.forEach((u, i) => logoMap.set(u, loadedLogos[i]));

    // 深交大蓝渐变背景
    const bgGrad = ctx.createLinearGradient(0, 0, W, logicalH);
    bgGrad.addColorStop(0, '#001b38');
    bgGrad.addColorStop(0.5, '#004e97');
    bgGrad.addColorStop(1, '#041c38');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, logicalH);

    const topGlow = ctx.createRadialGradient(W / 2, 180, 20, W / 2, 180, 560);
    topGlow.addColorStop(0, 'rgba(96, 165, 250, 0.22)');
    topGlow.addColorStop(1, 'rgba(0, 78, 151, 0)');
    ctx.fillStyle = topGlow;
    ctx.fillRect(0, 0, W, Math.min(logicalH, 760));

    // 淡雅球场中圈装饰
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(W / 2, 220, 260, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(64, 220);
    ctx.lineTo(W - 64, 220);
    ctx.stroke();
    ctx.restore();

    // 顶部细金条
    ctx.fillStyle = '#e5c46a';
    ctx.fillRect(0, 0, W, 6);

    // 头部品牌
    ctx.textBaseline = 'middle';
    if (siteLogo) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(W / 2 - 196, brandY, 20, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.clip();
      drawClippedImage(ctx, siteLogo, W / 2 - 213, brandY - 17, 34, 34, 'contain');
      ctx.restore();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.font = '600 22px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('西安交通大学学生足球协会 · XJTUFA', W / 2 - 166, brandY);
    } else {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.font = '600 22px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('西安交通大学学生足球协会 · XJTUFA', W / 2, brandY);
    }

    // 赛事名称（金色醒目）
    ctx.fillStyle = '#f3d88b';
    ctx.font = '800 38px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    archTitleLines.forEach((ln, idx) => {
      ctx.fillText(ln, W / 2, archStartY + idx * 48);
    });

    // 类型标签胶囊
    const pillLabel = isResults
      ? scope === 'day'
        ? '比赛日赛果'
        : '全部赛果'
      : scope === 'day'
      ? '比赛日赛程'
      : '全部赛程';
    ctx.font = '700 22px "Microsoft YaHei", "PingFang SC", sans-serif';
    const pillW = Math.max(180, ctx.measureText(pillLabel).width + 54);
    roundRectPath(ctx, W / 2 - pillW / 2, pillY - 21, pillW, 42, 21);
    ctx.fillStyle = isResults ? 'rgba(229, 196, 106, 0.22)' : 'rgba(96, 165, 250, 0.22)';
    ctx.fill();
    ctx.strokeStyle = isResults ? 'rgba(229, 196, 106, 0.82)' : 'rgba(147, 197, 253, 0.8)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = isResults ? '#f8e29a' : '#dbeafe';
    ctx.fillText(pillLabel, W / 2, pillY);

    // 副标题（日期 + 场次）
    const dayParts = scope === 'day' && dateStr ? extractMatchDateParts(dateStr) : null;
    const subText = dayParts
      ? `${dayParts.displayDate} ${dayParts.weekdayLabel}  ·  共 ${filtered.length} 场比赛`
      : `共 ${filtered.length} 场比赛  ·  ${groups.length} 个比赛日`;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.82)';
    ctx.font = '500 21px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(subText, W / 2, subY);

    // 绘制分组与比赛卡片
    let curY = contentStartY;
    for (const g of measuredGroups) {
      if (scope === 'all') {
        const barH = 40;
        roundRectPath(ctx, CARD_X, curY, CARD_W, barH, 10);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
        ctx.fill();
        ctx.fillStyle = '#f3d88b';
        ctx.fillRect(CARD_X, curY + 8, 5, barH - 16);

        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillStyle = '#f8e29a';
        ctx.font = '700 22px "Microsoft YaHei", "PingFang SC", sans-serif';
        const dateHeading = g.info.dateStr
          ? `${g.info.displayDate}  ${g.info.weekdayLabel}`
          : '待定日期';
        ctx.fillText(dateHeading, CARD_X + 20, curY + barH / 2);

        ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
        ctx.font = '600 18px "Microsoft YaHei", "PingFang SC", sans-serif';
        ctx.fillText(`${g.cards.length} 场`, CARD_X + CARD_W - 18, curY + barH / 2);

        curY += SECTION_HEAD_H;
      }

      for (let ci = 0; ci < g.cards.length; ci++) {
        const c = g.cards[ci];
        const m = c.match;

        // 磨砂玻璃卡片
        roundRectPath(ctx, CARD_X, curY, CARD_W, c.cardH, 16);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // 顶部元信息行
        const metaY = curY + 24;
        let leftX = CARD_X + 20;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';

        if (m.match_no) {
          const noTxt = `#${m.match_no}`;
          ctx.font = '700 16px "Segoe UI", "Microsoft YaHei", sans-serif';
          const noW = ctx.measureText(noTxt).width + 18;
          roundRectPath(ctx, leftX, metaY - 12, noW, 24, 12);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
          ctx.fill();
          ctx.fillStyle = '#e2e8f0';
          ctx.fillText(noTxt, leftX + 9, metaY);
          leftX += noW + 8;
        }

        const roundTxt = [m.stage, m.round_name].filter(Boolean).join(' · ') || (isResults ? '已完赛' : '未开始');
        const isFinal = /总决赛|(?<!半)决赛/.test(m.round_name || '') && !/三四名|季军/.test(m.round_name || '');
        const isBronze = /三四名|季军/.test(m.round_name || '');
        ctx.font = '700 16px "Microsoft YaHei", "PingFang SC", sans-serif';
        const rdW = Math.min(340, ctx.measureText(roundTxt).width + 20);
        roundRectPath(ctx, leftX, metaY - 12, rdW, 24, 12);
        if (isFinal) {
          ctx.fillStyle = 'rgba(234, 179, 8, 0.28)';
          ctx.fill();
          ctx.fillStyle = '#fde047';
        } else if (isBronze) {
          ctx.fillStyle = 'rgba(234, 88, 12, 0.30)';
          ctx.fill();
          ctx.fillStyle = '#fdba74';
        } else {
          ctx.fillStyle = 'rgba(59, 130, 246, 0.26)';
          ctx.fill();
          ctx.fillStyle = '#bfdbfe';
        }
        ctx.fillText(roundTxt, leftX + 10, metaY);

        // 右侧场地 / 时间
        const rightMetaParts = [];
        if (isResults && c.dp.clock) rightMetaParts.push(c.dp.clock);
        if (m.venue) rightMetaParts.push(m.venue);
        const rightMetaTxt = rightMetaParts.join(' · ');
        if (rightMetaTxt) {
          ctx.textAlign = 'right';
          ctx.fillStyle = 'rgba(226, 232, 240, 0.8)';
          ctx.font = '500 17px "Microsoft YaHei", "PingFang SC", sans-serif';
          ctx.fillText(rightMetaTxt, CARD_X + CARD_W - 20, metaY);
        }

        // 细分隔线
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(CARD_X + 20, curY + c.topMetaH);
        ctx.lineTo(CARD_X + CARD_W - 20, curY + c.topMetaH);
        ctx.stroke();

        // 对阵主行
        const matchCenterY = curY + c.topMetaH + c.matchupH / 2 - (c.hasPen ? 8 : 0);
        const centerX = W / 2;
        const homeCrestX = centerX - 122;
        const awayCrestX = centerX + 122;

        drawSmallCrest(
          ctx,
          logoMap.get(m.home_team_logo || '/assets/logo-default.svg'),
          homeCrestX,
          matchCenterY,
          26,
          m.home_team_name
        );
        drawSmallCrest(
          ctx,
          logoMap.get(m.away_team_logo || '/assets/logo-default.svg'),
          awayCrestX,
          matchCenterY,
          26,
          m.away_team_name
        );

        ctx.fillStyle = '#ffffff';
        ctx.font = '700 25px "Microsoft YaHei", "PingFang SC", sans-serif';
        ctx.textBaseline = 'middle';

        const hStartY = matchCenterY - ((c.homeLines.length - 1) * NAME_LINE_H) / 2;
        ctx.textAlign = 'right';
        c.homeLines.forEach((ln, idx) => {
          ctx.fillText(ln, homeCrestX - 38, hStartY + idx * NAME_LINE_H);
        });

        const aStartY = matchCenterY - ((c.awayLines.length - 1) * NAME_LINE_H) / 2;
        ctx.textAlign = 'left';
        c.awayLines.forEach((ln, idx) => {
          ctx.fillText(ln, awayCrestX + 38, aStartY + idx * NAME_LINE_H);
        });

        ctx.textAlign = 'center';
        if (isResults) {
          ctx.fillStyle = '#ffffff';
          ctx.font = '900 40px "Segoe UI", "Microsoft YaHei", sans-serif';
          ctx.fillText(`${m.home_score ?? 0} - ${m.away_score ?? 0}`, centerX, matchCenterY);
          if (c.hasPen) {
            roundRectPath(ctx, centerX - 72, matchCenterY + 24, 144, 24, 12);
            ctx.fillStyle = 'rgba(229, 196, 106, 0.22)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(229, 196, 106, 0.72)';
            ctx.lineWidth = 1.2;
            ctx.stroke();
            ctx.fillStyle = '#f8e29a';
            ctx.font = '700 15px "Microsoft YaHei", sans-serif';
            ctx.fillText(`点球 ${m.home_penalty_score}-${m.away_penalty_score}`, centerX, matchCenterY + 36);
          }
        } else {
          if (c.dp.clock) {
            ctx.fillStyle = '#f3d88b';
            ctx.font = '800 26px "Segoe UI", "Microsoft YaHei", sans-serif';
            ctx.fillText(c.dp.clock, centerX, matchCenterY - 12);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
            ctx.font = '700 17px "Segoe UI", sans-serif';
            ctx.fillText('VS', centerX, matchCenterY + 16);
          } else {
            ctx.fillStyle = '#f3d88b';
            ctx.font = '800 32px "Segoe UI", sans-serif';
            ctx.fillText('VS', centerX, matchCenterY);
          }
        }

        // 赛果模式下可选显示进球球员明细
        if (c.hasGoalLines) {
          const gTopY = curY + c.topMetaH + c.matchupH;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(CARD_X + 24, gTopY);
          ctx.lineTo(CARD_X + CARD_W - 24, gTopY);
          ctx.stroke();

          ctx.font = '500 18px "Microsoft YaHei", "PingFang SC", sans-serif';
          ctx.fillStyle = 'rgba(226, 232, 240, 0.88)';
          ctx.textBaseline = 'top';
          ctx.textAlign = 'right';
          c.goalInfo.homeLines.forEach((ln, idx) => {
            ctx.fillText(ln, centerX - 24, gTopY + 12 + idx * GOAL_LINE_H);
          });
          ctx.textAlign = 'left';
          c.goalInfo.awayLines.forEach((ln, idx) => {
            ctx.fillText(ln, centerX + 24, gTopY + 12 + idx * GOAL_LINE_H);
          });
        }

        curY += c.cardH + (ci < g.cards.length - 1 ? CARD_GAP : 0);
      }

      curY += SECTION_GAP;
    }

    // 底部水印
    const footY = logicalH - 52;
    ctx.textBaseline = 'middle';
    if (siteLogo) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(W / 2 - 142, footY, 17, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.clip();
      drawClippedImage(ctx, siteLogo, W / 2 - 156, footY - 14, 28, 28, 'contain');
      ctx.restore();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.font = '600 19px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('西安交通大学学生足球协会', W / 2 - 116, footY);
    } else {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.font = '600 19px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('西安交通大学学生足球协会', W / 2, footY);
    }

    const safeTitle = String(archive.title || '赛事').replace(/[\\/:*?"<>|]+/g, '_');
    const suffix = isResults
      ? scope === 'day' && dateStr
        ? `赛果-${dateStr}`
        : '全部赛果'
      : scope === 'day' && dateStr
      ? `赛程-${dateStr}`
      : '全部赛程';
    showPosterModal(
      canvas,
      `${safeTitle}-${suffix}.png`,
      isResults
        ? scope === 'day' && dateStr
          ? `赛果图 · ${dateStr}`
          : '全部赛果图'
        : scope === 'day' && dateStr
        ? `赛程图 · ${dateStr}`
        : '全部赛程图',
      { isLongPoster: logicalH > 1200 }
    );
  }

  async function openSchedulePoster(opts = {}) {
    return renderMatchBoardPoster({ ...opts, mode: 'schedule' });
  }

  async function openResultsPoster(opts = {}) {
    return renderMatchBoardPoster({ ...opts, mode: 'results' });
  }

  /* ==================== 冠军纪念海报 / 球员生涯卡 / 书院对比 PK 长图 ==================== */
  async function openChampionPoster({ archive = {}, competition = {}, customLogoUrl = '' } = {}) {
    const podium = (competition && Array.isArray(competition.final_standings) ? competition.final_standings : []);
    const champTeamId = Number(archive.champion_team_id || (podium[0] && podium[0].team_id) || 0);
    const enrolled = Array.isArray(competition.teams) ? competition.teams : [];
    const champTeam = enrolled.find((t) => Number(t.team_id) === champTeamId) || podium[0] || null;
    if (!champTeam) {
      throw new Error('当前赛事尚未设置冠军球队');
    }

    const champName = champTeam.name || champTeam.team_name || archive.champion_team_name || '冠军球队';
    const champLogoUrl = champTeam.logo_url || champTeam.team_logo || archive.champion_team_logo || '/assets/logo-default.svg';
    const players = Array.isArray(champTeam.players) ? champTeam.players : [];
    const officials = Array.isArray(champTeam.officials) ? champTeam.officials : [];
    const matches = Array.isArray(competition.matches) ? competition.matches : [];
    const finalMatch = [...matches]
      .reverse()
      .find(
        (m) =>
          m.status === 'completed' &&
          /决赛/.test(m.round_name || '') &&
          !/半决|1\/[48]|四分之一|八分之一|三四名|季军/.test(m.round_name || '') &&
          (Number(m.home_team_id) === champTeamId || Number(m.away_team_id) === champTeamId)
      );

    const W = 1080;
    const mc = document.createElement('canvas').getContext('2d');
    const archTitle = [archive.academic_year, archive.title].filter(Boolean).join(' · ') || '校园足球赛事';
    mc.font = '800 38px "Microsoft YaHei", "PingFang SC", sans-serif';
    const archLines = wrapTextLines(mc, archTitle, 900).slice(0, 3);
    mc.font = '800 44px "Microsoft YaHei", "PingFang SC", sans-serif';
    const nameLines = wrapTextLines(mc, champName, 860).slice(0, 2);

    const rosterStr = players
      .map((p) => `${p.jersey_number ? `${p.jersey_number} ` : ''}${p.player_name || ''}`.trim())
      .filter(Boolean)
      .join('  ·  ');
    const offStr = officials
      .map((o) => `${o.role || '官员'} ${o.name || ''}`.trim())
      .filter(Boolean)
      .join('  ·  ');

    mc.font = '500 21px "Microsoft YaHei", "PingFang SC", sans-serif';
    const rosterLines = rosterStr ? wrapTextLines(mc, rosterStr, 860) : [];
    const offLines = offStr ? wrapTextLines(mc, offStr, 860) : [];

    const hasAwards = Boolean(archive.golden_boot_player_name || archive.fmvp_player_name);
    let cursor = 138 + archLines.length * 48 + 300 + nameLines.length * 54 + 42;
    if (finalMatch) cursor += 84;
    if (hasAwards) cursor += 76;
    if (offLines.length) cursor += 54 + offLines.length * 32;
    if (rosterLines.length) cursor += 64 + rosterLines.length * 34;
    const H = Math.max(1060, cursor + 136);

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = Math.min(14000, H);
    const ctx = canvas.getContext('2d');

    const [siteLogo, champLogo] = await Promise.all([
      loadImageSafe(customLogoUrl || getDefaultSiteLogoUrl()),
      loadImageSafe(champLogoUrl),
    ]);

    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, '#071b33');
    bgGrad.addColorStop(0.5, '#0b3568');
    bgGrad.addColorStop(1, '#121c2c');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    const goldGlow = ctx.createRadialGradient(W / 2, 340, 20, W / 2, 340, 440);
    goldGlow.addColorStop(0, 'rgba(245, 198, 74, 0.30)');
    goldGlow.addColorStop(1, 'rgba(245, 198, 74, 0)');
    ctx.fillStyle = goldGlow;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = '#e5c46a';
    ctx.fillRect(0, 0, W, 8);
    ctx.strokeStyle = 'rgba(229, 196, 106, 0.35)';
    ctx.lineWidth = 2;
    roundRectPath(ctx, 28, 30, W - 56, H - 60, 24);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fde68a';
    ctx.font = '700 24px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText('CHAMPIONS · 冠军纪念海报', W / 2, 82);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 38px "Microsoft YaHei", "PingFang SC", sans-serif';
    let y = 138;
    archLines.forEach((ln) => {
      ctx.fillText(ln, W / 2, y);
      y += 48;
    });

    const crestY = y + 132;
    drawCrestBadge(ctx, champLogo, W / 2, crestY, 108, champName);

    // 简易金色奖杯星冠装饰
    ctx.fillStyle = '#facc15';
    ctx.font = '700 30px "Microsoft YaHei", sans-serif';
    ctx.fillText('★  总 冠 军  ★', W / 2, crestY + 142);

    y = crestY + 206;
    ctx.fillStyle = '#fde68a';
    ctx.font = '800 44px "Microsoft YaHei", "PingFang SC", sans-serif';
    nameLines.forEach((ln) => {
      ctx.fillText(ln, W / 2, y);
      y += 54;
    });

    if (finalMatch) {
      y += 22;
      const penTxt =
        finalMatch.home_penalty_score !== null && finalMatch.away_penalty_score !== null
          ? `（点球 ${finalMatch.home_penalty_score}-${finalMatch.away_penalty_score}）`
          : '';
      const fTxt = `决赛战报：${finalMatch.home_team_name}  ${finalMatch.home_score ?? 0} - ${finalMatch.away_score ?? 0}  ${finalMatch.away_team_name}${penTxt}`;
      roundRectPath(ctx, 90, y - 24, W - 180, 48, 24);
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 22px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText(fTxt, W / 2, y);
      y += 56;
    }

    if (hasAwards) {
      y += 16;
      const awardParts = [];
      if (archive.golden_boot_player_name) awardParts.push(`金靴奖：${archive.golden_boot_player_name}`);
      if (archive.fmvp_player_name) awardParts.push(`最有价值球员：${archive.fmvp_player_name}`);
      ctx.fillStyle = '#f5d06d';
      ctx.font = '700 22px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText(awardParts.join('    |    '), W / 2, y);
      y += 56;
    }

    if (offLines.length) {
      y += 16;
      ctx.fillStyle = 'rgba(229,196,106,0.9)';
      ctx.font = '700 20px "Microsoft YaHei", sans-serif';
      ctx.fillText('球队官员', W / 2, y);
      y += 34;
      ctx.fillStyle = 'rgba(241,245,249,0.9)';
      ctx.font = '500 21px "Microsoft YaHei", sans-serif';
      offLines.forEach((ln) => {
        ctx.fillText(ln, W / 2, y);
        y += 32;
      });
    }

    if (rosterLines.length) {
      y += 26;
      ctx.fillStyle = 'rgba(229,196,106,0.9)';
      ctx.font = '700 20px "Microsoft YaHei", sans-serif';
      ctx.fillText(`冠军阵容（${players.length} 人）`, W / 2, y);
      y += 36;
      ctx.fillStyle = 'rgba(241,245,249,0.92)';
      ctx.font = '500 21px "Microsoft YaHei", sans-serif';
      rosterLines.forEach((ln) => {
        ctx.fillText(ln, W / 2, y);
        y += 34;
      });
    }

    const footY = H - 64;
    if (siteLogo) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(W / 2 - 142, footY, 17, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.clip();
      drawClippedImage(ctx, siteLogo, W / 2 - 156, footY - 14, 28, 28, 'contain');
      ctx.restore();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.font = '600 19px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('西安交通大学学生足球协会', W / 2 - 116, footY);
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.font = '600 19px "Microsoft YaHei", sans-serif';
      ctx.fillText('西安交通大学学生足球协会', W / 2, footY);
    }

    const safeName = `${archive.title || '赛事'}-${champName}-冠军海报`.replace(/[\\/:*?"<>|]+/g, '_');
    showPosterModal(canvas, `${safeName}.png`, '冠军纪念海报', { isLongPoster: H > 1250 });
  }

  async function openPlayerCareerPoster(player, customLogoUrl = '') {
    if (!player) return;
    const W = 1080;
    const H = 1360;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    const primaryTeam = player.college_team || (Array.isArray(player.hometown_teams) && player.hometown_teams[0]) || null;
    const [siteLogo, playerImg, teamLogo] = await Promise.all([
      loadImageSafe(customLogoUrl || getDefaultSiteLogoUrl()),
      loadImageSafe(player.photo_url || '/assets/player-default.svg'),
      loadImageSafe((primaryTeam && primaryTeam.logo_url) || '/assets/logo-default.svg'),
    ]);

    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, '#001e3c');
    bgGrad.addColorStop(0.5, '#004e97');
    bgGrad.addColorStop(1, '#071b33');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#e5c46a';
    ctx.fillRect(0, 0, W, 8);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f3d88b';
    ctx.font = '700 22px "Microsoft YaHei", sans-serif';
    ctx.fillText('PLAYER CAREER CARD · 球员生涯荣誉卡', W / 2, 68);

    // 3:4 人像框
    const pw = 360;
    const ph = 480;
    const px = W / 2 - pw / 2;
    const py = 118;
    ctx.save();
    roundRectPath(ctx, px, py, pw, ph, 26);
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();
    ctx.clip();
    drawClippedImage(ctx, playerImg, px, py, pw, ph, 'cover');
    ctx.restore();
    ctx.strokeStyle = 'rgba(229,196,106,0.8)';
    ctx.lineWidth = 4;
    roundRectPath(ctx, px, py, pw, ph, 26);
    ctx.stroke();

    if (player.jersey_number) {
      roundRectPath(ctx, px + pw - 84, py + 16, 68, 52, 14);
      ctx.fillStyle = '#00356b';
      ctx.fill();
      ctx.fillStyle = '#fde68a';
      ctx.font = '900 30px "Segoe UI", sans-serif';
      ctx.fillText(`#${player.jersey_number}`, px + pw - 50, py + 43);
    }

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 52px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(String(player.name || '球员'), W / 2, 660);

    const teamLabel = [
      player.college_team ? player.college_team.name : '',
      ...(Array.isArray(player.hometown_teams) ? player.hometown_teams.map((t) => t.name) : []),
    ].filter(Boolean).join(' · ') || '西安交通大学学生足球协会';
    if (teamLogo && primaryTeam) {
      drawSmallCrest(ctx, teamLogo, W / 2 - Math.min(340, ctx.measureText(teamLabel).width / 2) + 22, 720, 22, teamLabel);
    }
    ctx.fillStyle = 'rgba(226,232,240,0.9)';
    ctx.font = '600 24px "Microsoft YaHei", sans-serif';
    ctx.fillText(teamLabel, W / 2, 720);

    const st = player.stats || {};
    const statItems = [
      { label: '出场', val: String(st.appearances || 0) },
      { label: '首发', val: String(st.starts || 0) },
      { label: '进球/点球', val: `${st.goals || 0}/${st.penalty_goals || 0}` },
      { label: '助攻', val: String(st.assists || 0) },
    ];
    const cardW = 216;
    const cardGap = 24;
    const startX = (W - (cardW * 4 + cardGap * 3)) / 2;
    const sy = 790;
    statItems.forEach((it, idx) => {
      const cx = startX + idx * (cardW + cardGap);
      roundRectPath(ctx, cx, sy, cardW, 134, 18);
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.20)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#fde68a';
      ctx.font = '900 44px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.fillText(it.val, cx + cardW / 2, sy + 52);
      ctx.fillStyle = 'rgba(226,232,240,0.85)';
      ctx.font = '600 20px "Microsoft YaHei", sans-serif';
      ctx.fillText(it.label, cx + cardW / 2, sy + 100);
    });

    const honors = [...(player.auto_honors_list || []), ...(player.honors_list || [])];
    ctx.fillStyle = '#f3d88b';
    ctx.font = '700 22px "Microsoft YaHei", sans-serif';
    ctx.fillText(`荣誉与赛事履历（荣誉 ${st.honors_count || honors.length} · 参赛 ${st.tournaments_count || 0} 届）`, W / 2, 982);
    const honorLines = honors.length
      ? wrapTextLines(ctx, honors.slice(0, 8).map((h) => `${h.year ? `${h.year} ` : ''}${h.title || ''}`).join('  ·  '), 880).slice(0, 5)
      : ['持续书写绿茵篇章'];
    ctx.fillStyle = 'rgba(241,245,249,0.92)';
    ctx.font = '500 21px "Microsoft YaHei", sans-serif';
    honorLines.forEach((ln, idx) => {
      ctx.fillText(ln, W / 2, 1034 + idx * 36);
    });

    const footY = H - 64;
    if (siteLogo) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(W / 2 - 142, footY, 17, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.clip();
      drawClippedImage(ctx, siteLogo, W / 2 - 156, footY - 14, 28, 28, 'contain');
      ctx.restore();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.font = '600 19px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('西安交通大学学生足球协会', W / 2 - 116, footY);
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.font = '600 19px "Microsoft YaHei", sans-serif';
      ctx.fillText('西安交通大学学生足球协会', W / 2, footY);
    }

    const safeName = `${player.name || '球员'}-生涯荣誉卡`.replace(/[\\/:*?"<>|]+/g, '_');
    showPosterModal(canvas, `${safeName}.png`, '球员生涯荣誉卡');
  }

  async function openTeamComparePoster(compareData, customLogoUrl = '') {
    if (!compareData || !compareData.team_a || !compareData.team_b) return;
    const a = compareData.team_a;
    const b = compareData.team_b;
    const h2h = compareData.h2h || { total: 0, wins_a: 0, draws: 0, wins_b: 0 };
    const W = 1080;
    const H = 1120;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    const [siteLogo, logoA, logoB] = await Promise.all([
      loadImageSafe(customLogoUrl || getDefaultSiteLogoUrl()),
      loadImageSafe(a.logo_url || '/assets/logo-default.svg'),
      loadImageSafe(b.logo_url || '/assets/logo-default.svg'),
    ]);

    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, '#001c39');
    bgGrad.addColorStop(0.5, '#004e97');
    bgGrad.addColorStop(1, '#091f3b');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#e5c46a';
    ctx.fillRect(0, 0, W, 8);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f3d88b';
    ctx.font = '700 22px "Microsoft YaHei", sans-serif';
    ctx.fillText('TEAM HEAD-TO-HEAD · 书院实力对比', W / 2, 70);

    drawCrestBadge(ctx, logoA, 240, 238, 86, a.name);
    drawCrestBadge(ctx, logoB, W - 240, 238, 86, b.name);
    ctx.fillStyle = '#f3d88b';
    ctx.font = '900 58px "Segoe UI", sans-serif';
    ctx.fillText('VS', W / 2, 238);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 30px "Microsoft YaHei", sans-serif';
    wrapTextLines(ctx, a.name, 300).slice(0, 2).forEach((ln, idx) => ctx.fillText(ln, 240, 360 + idx * 38));
    wrapTextLines(ctx, b.name, 300).slice(0, 2).forEach((ln, idx) => ctx.fillText(ln, W - 240, 360 + idx * 38));

    const sa = a.stats || {};
    const sb = b.stats || {};
    const ra = a.ranking || {};
    const rb = b.ranking || {};
    const rows = [
      { lbl: 'XCR 当前积分', va: Number(ra.ranking_points || sa.ranking_points || 1200).toFixed(2), vb: Number(rb.ranking_points || sb.ranking_points || 1200).toFixed(2) },
      { lbl: '当前排名', va: ra.category_rank ? `第 ${ra.category_rank} 名` : '未上榜', vb: rb.category_rank ? `第 ${rb.category_rank} 名` : '未上榜' },
      { lbl: '历史交锋 (胜/平/胜)', va: `${h2h.wins_a} 胜`, vb: `${h2h.wins_b} 胜`, mid: `${h2h.draws} 平` },
      { lbl: '历史胜率', va: `${sa.win_rate || 0}%`, vb: `${sb.win_rate || 0}%` },
      { lbl: '总进球 / 失球', va: `${sa.goals_for || 0} / ${sa.goals_against || 0}`, vb: `${sb.goals_for || 0} / ${sb.goals_against || 0}` },
      { lbl: '总冠军 / 荣誉数', va: `${a.championships || 0} / ${a.honors_count || 0}`, vb: `${b.championships || 0} / ${b.honors_count || 0}` },
    ];
    let ry = 468;
    for (const r of rows) {
      roundRectPath(ctx, 76, ry, W - 152, 74, 14);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 28px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(r.va, 114, ry + 38);
      ctx.textAlign = 'right';
      ctx.fillText(r.vb, W - 114, ry + 38);
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(226,232,240,0.8)';
      ctx.font = '600 18px "Microsoft YaHei", sans-serif';
      ctx.fillText(r.mid ? `${r.lbl} · ${r.mid}` : r.lbl, W / 2, ry + 38);
      ry += 90;
    }

    const footY = H - 56;
    if (siteLogo) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(W / 2 - 142, footY, 17, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.clip();
      drawClippedImage(ctx, siteLogo, W / 2 - 156, footY - 14, 28, 28, 'contain');
      ctx.restore();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.font = '600 19px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('西安交通大学学生足球协会', W / 2 - 116, footY);
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.font = '600 19px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('西安交通大学学生足球协会', W / 2, footY);
    }

    const safeName = `${a.name}vs${b.name}-书院对比`.replace(/[\\/:*?"<>|]+/g, '_');
    showPosterModal(canvas, `${safeName}.png`, '书院实力对比海报');
  }

  global.PosterGenerator = {
    openMatchPoster,
    openSchedulePoster,
    openResultsPoster,
    openChampionPoster,
    openPlayerCareerPoster,
    openTeamComparePoster,
  };
})(window);
