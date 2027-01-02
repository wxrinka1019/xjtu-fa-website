const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const readWs = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const readConcat = (rels) => rels.map(readWs).join('\n');
const SITE_FB_FILES = [
  'public/js/site/football-shared.js',
  'public/js/site/football-p2.js',
  'public/js/site/football-archives.js',
  'public/js/site/football-xcr.js',
  'public/js/site/football-roster.js',
  'public/js/site-football.js',
];
const ADMIN_FB_FILES = [
  'public/js/admin/football-shared.js',
  'public/js/admin/football-entities.js',
  'public/js/admin/football-tools.js',
  'public/js/admin/football-competition.js',
  'public/js/admin-football.js',
];
const ADMIN_ROUTE_FILES = [
  'src/routes/admin-football/helpers.js',
  'src/routes/admin-football/publishers-teams.js',
  'src/routes/admin-football/players-referees.js',
  'src/routes/admin-football/archives-matches.js',
  'src/routes/admin-football.js',
];
const AdmZip = require('adm-zip');
const defaultZipPath = path.resolve(ROOT, '..', 'xjtu-fa-deploy.zip');
const entries = fs.existsSync(defaultZipPath) ? new AdmZip(defaultZipPath).getEntries().map((e) => e.entryName) : [];
if (entries.length) assert.ok(!entries.some((n) => n.endsWith('.pdf')), '部署包严禁包含本地 PDF 文件');

const code = readWs('public/js/site-i18n.js');
const ctx = {
  window: {},
  document: {
    title: '',
    documentElement: { setAttribute() {} },
    getElementById() { return null; },
    querySelector() { return null; },
  },
  localStorage: { getItem() { return 'en'; }, setItem() {} },
  NodeFilter: { SHOW_TEXT: 4 },
};
ctx.globalThis = ctx;
vm.runInNewContext(code, ctx);
const i18n = ctx.window.SiteI18n;

const cases = [
  ['西安交通大学学生足球协会', "XJTU Students' Football Association"],
  ['西安交通大学学生足球协会官方网站', "XJTU Students' Football Association"],
  ['© 西安交通大学学生足球协会（XJTUFA）', "© XJTU Students' Football Association (XJTUFA)"],
  ['交大足协', 'XJTUFA'],
  ['西交足协', 'XJTUFA'],
  ['当前排名', 'Current Rank'],
  ['当前积分', 'Current Points'],
  ['最高排名', 'Highest Rank'],
  ['最低排名', 'Lowest Rank'],
  ['平均排名', 'Average Rank'],
  ['进球 / 失球', 'GF / GA'],
  ['最近赛果', 'Recent Results'],
  ['历史排名', 'Ranking History'],
  ['书院足球队 第 1 名', 'College Rank 1'],
  ['老乡杯足球队 第 2 名', 'Hometown Rank 2'],
  ['第 1 名', '1st'],
  ['上半场', '1st Half'],
  ['下半场', '2nd Half'],
  ['赛后', 'Post-Match'],
  ['进球/点球', 'Goals/Pens'],
  ['显示离任裁判员', 'Show Inactive Referees'],
];
for (const [zh, en] of cases) {
  assert.strictEqual(i18n.t(zh), en, `Mismatch for ${zh}: got ${i18n.t(zh)}`);
}

// 验证 v5.5.2 折线图去蓝色面积与全写日期格式化（2026.12.15 星期二 / Thursday 15 January 2026）
const sfCode = readConcat(SITE_FB_FILES);
assert.ok(!sfCode.includes('rgba(0, 78, 151, 0.08)'), '折线图下方不得残留蓝色面积填充');
assert.ok(sfCode.includes('data-xcr-strip-dir="-1"') && sfCode.includes('data-xcr-strip-dir="1"'), '应包含最近赛果左右切换按钮');
const fnMatch = sfCode.match(/function formatTooltipFullDate\(dateStr, enMode\) \{[\s\S]*?\n    \}/);
assert.ok(fnMatch, '应存在 formatTooltipFullDate 函数');
const dateCtx = {
  EN_MONTH_FULL: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  EN_WEEKDAYS: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  ZH_WEEKDAYS: ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'],
};
vm.runInNewContext(fnMatch[0], dateCtx);
assert.strictEqual(dateCtx.formatTooltipFullDate('2026-12-15', false), '2026.12.15 星期二');
assert.strictEqual(dateCtx.formatTooltipFullDate('2026-01-15', true), 'Thursday 15 January 2026');
assert.strictEqual(dateCtx.formatTooltipFullDate('2026-07-15', true), 'Wednesday 15 July 2026');
assert.strictEqual(dateCtx.formatTooltipFullDate('2026-07-15', false), '2026.07.15 星期三');

const cssCode = readWs('public/css/site.css');
assert.ok(/\.xcr-chart-float-tip\s*\{[^}]*background:\s*#ffffff;[^}]*color:\s*#000000;/s.test(cssCode), '浮动卡片必须为白底黑字');
assert.ok(sfCode.includes('let firstValid = -1;') && sfCode.includes('rawMonths.slice(firstValid, lastValid + 1)'), '折线图横轴必须按有数据区间自适应裁切');
assert.ok(sfCode.includes('timeline-ev-line is-syr') && sfCode.includes("renderEventSvgIcon('yellow_card', 18)"), '前台时间轴两黄变一红必须先展示黄牌再展示双黄变一红');

const afCode = readConcat(ADMIN_FB_FILES);
assert.ok(afCode.includes("const roleOptions = ['领队', '主教练', '助理教练'];"), '后台官员职务选项应统一为领队/主教练/助理教练');
assert.ok(afCode.includes('timeline-ev-line is-syr') && afCode.includes("renderEventSvgIcon('yellow_card', 18)"), '后台时间轴两黄变一红必须同步先展示黄牌再展示双黄变一红');

// v2.3.2 专项回归验证
const commonCss = readWs('public/css/common.css');
assert.ok(!commonCss.includes('.match-timeline::before'), '时间轴竖线应拆分为 .timeline-segment::before 实现半场断开');
assert.ok(commonCss.includes('.timeline-period-divider') && commonCss.includes('.timeline-segment::before'), '应包含淡灰色无框半场提示与分段竖线样式');
assert.ok(commonCss.includes('.badge-round-gold') && commonCss.includes('.badge-round-bronze'), '应包含总决赛金色与三四名决赛铜色轮次标签样式');
assert.ok(sfCode.includes('<div class="timeline-period-divider">上半场</div>') && sfCode.includes('<div class="timeline-period-divider">下半场</div>') && sfCode.includes('<div class="timeline-period-divider">赛后</div>'), '前台时间轴应包含上半场、下半场与赛后断开提示');
assert.ok(afCode.includes('<div class="timeline-period-divider">上半场</div>') && afCode.includes('<div class="timeline-period-divider">下半场</div>') && afCode.includes('<div class="timeline-period-divider">赛后</div>'), '后台时间轴应同步包含上半场、下半场与赛后断开提示');
assert.ok(afCode.includes('id="evPostMatch"') && afCode.includes('is_postmatch: isPost'), '后台赛况表单应支持勾选「赛后」');

assert.ok(!cssCode.includes('.ko-match-box.is-final-match'), '淘汰赛赛程图不得保留总决赛金色描边样式');
assert.ok(!sfCode.includes("'is-final-match'"), '淘汰赛赛程图渲染不得添加 is-final-match 类');
assert.ok(sfCode.includes('ko-bracket-canvas') && sfCode.includes('ko-third-place-row'), '三四名决赛应置于主淘汰树外正下方以保证半决赛连线对齐总决赛');
assert.ok(sfCode.includes('<div class="ko-round-title is-bronze-round">三四名决赛</div>'), '赛程图三四名决赛轮次标题应使用铜色背景');
assert.ok(sfCode.includes('getRoundPillClass(rd.title)') && sfCode.includes('<span class="ko-match-lbl">${escapeHtml(slotDef.label)}</span>'), '赛程图轮次标注按金铜区分，卡片左上角比赛名称保持原色不变');

assert.ok(!sfCode.includes('0.0 保护') && !sfCode.includes('0.0 Protected'), '积分榜赛果卡片不得显示「保护」字样');
assert.ok(!/ranking_points[^\n]*toFixed\(1\)/.test(sfCode) && !/rating_after[^\n]*toFixed\(1\)/.test(sfCode) && !/ranking_peak[^\n]*toFixed\(1\)/.test(sfCode), '所有书院积分展示必须统一保留两位小数');
assert.ok(sfCode.includes('Number(t.ranking_points || 1200).toFixed(2)') && sfCode.includes('Number(m.rating_after || 1200).toFixed(2)') && sfCode.includes('Number(p.pts ?? 1200).toFixed(2)'), '榜单、赛果卡片与折线图浮动卡片积分必须保留两位小数');

// v2.4.0 防误删机制与回收站专项静态验证
const adminHtml = readWs('public/admin.html');
const adminJs = readWs('public/js/admin.js');
const mediaCleanup = readWs('src/utils/media-cleanup.js');
assert.ok(adminHtml.includes('data-tab="trash"') && adminHtml.includes('id="confirmBackdrop"'), '后台 HTML 应包含回收站导航与独立顶层防误删确认弹窗');
assert.ok(adminJs.includes('function confirmDanger(') && adminJs.includes('async function renderTrashPanel('), '后台 JS 应包含分级防误删确认弹窗与回收站渲染模块');
assert.ok(adminJs.includes('id="confirmCheckInput"') && !adminJs.includes('id="confirmPhraseInput"'), '高危防误删确认应已从打字输入改为勾选框确认');
assert.ok(adminJs.includes('requireCheck: true') && afCode.includes('requireCheck: true'), '高危删除操作必须启用勾选框解锁防误删');
assert.ok(adminJs.includes('function confirmDuplicate(') && adminJs.includes('renderDuplicateEntityCard('), '后台 JS 应包含查重比对二级确认弹窗');
assert.ok(afCode.includes("dupErr.data.code === 'DUPLICATE_DETECTED'") && afCode.includes('confirmDuplicate(dupErr.data)'), '后台添加球队/球员/裁判员应接入查重比对弹窗');
const adminCss = readWs('public/css/admin.css');
assert.ok(adminCss.includes('.confirm-check-input') && adminCss.includes('.dup-compare-grid') && adminCss.includes('.confirm-dialog.is-wide'), '后台 CSS 应包含勾选框确认与查重双栏比对弹窗样式');
assert.ok(mediaCleanup.includes("['recycle_bin', ['payload_json']]"), '媒体清理扫描器必须保护回收站内待恢复内容引用的文件');

// v2.4.1 球员进球/点球格式 & 最近赛果下方圆角矩形按钮验证
assert.ok(sfCode.includes('${st.goals || 0}/${st.penalty_goals || 0}') && sfCode.includes('<div class="football-stat-label">进球/点球</div>'), '球员详情页进球卡片应采用 8/1 与「进球/点球」格式');
assert.ok(!sfCode.includes('xcr-expand-sec-bar'), '最近赛果切换按钮应移至最近赛果标题下方而非同行右侧');
assert.ok(/\.xcr-strip-nav-btn\s*\{[^}]*min-width:\s*58px;[^}]*border-radius:\s*10px;/s.test(cssCode), '最近赛果左右切换按钮应为圆角矩形框');
assert.ok(sfCode.includes('id="refereeShowInactiveChk"') && sfCode.includes('compareRefereesByLevelAndPinyin'), '前台裁判员页面应默认隐藏离任裁判并提供勾选框，按级别+拼音排序');
assert.ok(afCode.includes('id="adminRefShowInactiveChk"') && afCode.includes('id="mtRefShowInactive"') && afCode.includes('compareAdminReferees'), '后台裁判员名录与裁判组指派下拉应支持默认隐藏离任勾选框与级别+拼音排序');

// v2.4.3 后台小组分层与全站分组自然排序验证（前台积分榜与参赛球队保持原网格布局）
assert.ok(/\.standings-grid\s*\{[^}]*auto-fit/s.test(commonCss), '小组赛积分榜应保持响应式自适应网格布局');
assert.ok(!sfCode.includes('archive-team-groups-stack') && sfCode.includes('function compareGroupNames('), '前台参赛球队保持统一队徽网格并沿用小组自然排序器');
assert.ok(afCode.includes('function compareAdminGroupNames(') && afCode.includes('sortedBgKeys') && afCode.includes('sortedGroupKeys'), '后台参赛球队列表与批量改组弹窗应按A组在上、B组在下纵向分区');
assert.strictEqual(i18n.t('A组'), 'Group A');
assert.strictEqual(i18n.t('B组'), 'Group B');
assert.strictEqual(i18n.t('未分组'), 'Ungrouped');

// v2.4.4 手机端排版、书院排名置顶、全站总进球/点球统一、球员队徽+队名、触控拖拽排序与管理员入口文案验证
const indexHtml = readWs('public/index.html');
assert.ok(indexHtml.includes('<a href="/admin">管理员入口</a>') && !indexHtml.includes('社团管理员入口'), '页脚入口文案应已改为「管理员入口」');
assert.strictEqual(i18n.t('管理员入口'), 'Admin Portal');
assert.strictEqual(i18n.t('进球记录（8/2）'), 'Goal Records (8/2)');

assert.ok(/\.teams-page-layout\s+\.sidebar-ranking-col\s*\{[^}]*order:\s*-1[;}]/s.test(cssCode), '手机端球队页应将书院排名置于最上方（order: -1）');
assert.ok(/\.xcr-board-col-pts\s*\{[^}]*grid-row:\s*1[;}]/s.test(cssCode) && /\.xcr-board-col-form\s*\{[^}]*grid-row:\s*2[;}]/s.test(cssCode), '书院排名手机端网格应显式固定积分在第一行、最近赛果在第二行');
assert.ok(/\.player-honor-pill\s*\{[^}]*white-space:\s*normal[;}]/s.test(cssCode), '球员详情页荣誉记录徽章应允许换行避免手机端出格');
assert.ok(cssCode.includes('.player-team-chip-logo') && cssCode.includes('.lb-table-scroll'), '应包含球队标识队徽与完整榜单横向滚动样式');
assert.ok(commonCss.includes('.standings-table-scroll') && commonCss.includes('.st-team-name'), '小组赛积分榜应包含滚动容器与长队名省略号截断样式');

assert.ok(
  sfCode.includes('进球/点球') &&
    sfCode.includes('${s.goals || 0}/${s.penalties || 0}') &&
    sfCode.includes('${row.goals || 0}/${row.penalties || 0}') &&
    sfCode.includes('${s.goals || 0}/${s.penalty_goals || 0}') &&
    sfCode.includes('${ga.total_goals || 0}/${ga.penalty_goals || 0}') &&
    sfCode.includes('${gm.goals_count || 0}/${gm.penalty_count || 0}'),
  '前台所有进球展示应统一为 进球/点球 格式'
);
assert.ok(
  sfCode.includes('player-team-chip-logo') && sfCode.includes('player-inline-team-logo') && sfCode.includes('standings-table-scroll'),
  '球员界面应同步展示队徽与队名，且积分榜使用滚动容器'
);
assert.ok(afCode.includes('${st.goals || 0}/${st.penalty_goals || 0}') && afCode.includes('进球/点球 · 助攻'), '后台球员表格应统一显示进球/点球格式');
assert.ok(
  adminJs.includes('touch-dragging-ghost') && adminJs.includes('touchstart') && adminJs.includes('touchmove') && adminJs.includes('elementFromPoint') && adminCss.includes('.carousel-sort-card.touch-dragging-ghost'),
  '后台新闻轮播排序应支持移动端触控拖拽排序'
);

// v2.4.5 文案统一为「进球/点球」、射手榜居中对齐与红黄牌榜去图标分列展示验证
const shareCode = readWs('src/routes/share.js');
assert.ok(!sfCode.includes('总进球/点球'), 'site-football.js 不得残留「总进球/点球」');
assert.ok(!afCode.includes('总进球/点球'), 'admin-football.js 不得残留「总进球/点球」');
assert.ok(!shareCode.includes('总进球/点球'), 'share.js 不得残留「总进球/点球」');
assert.ok(!code.includes('总进球/点球'), 'site-i18n.js 不得残留「总进球/点球」');
assert.ok(!sfCode.includes('🟥') && !sfCode.includes('🟨'), '红黄牌榜及展开明细不得残留红/黄牌图标');
assert.ok(
  cssCode.includes('.lb-stat-col-goal') &&
    cssCode.includes('.lb-card-cols') &&
    cssCode.includes('.lb-card-col-lbl') &&
    cssCode.includes('.sidebar-career-scorers .sidebar-ranking-unit'),
  'site.css 应包含射手榜、生涯进球榜与红黄牌榜居中对齐样式'
);
assert.ok(
  sfCode.includes('lb-stat-col-goal') &&
    sfCode.includes('sidebar-career-scorers') &&
    sfCode.includes('<th style="text-align:center;">黄牌</th>') &&
    sfCode.includes('<th style="text-align:center;">红牌</th>') &&
    sfCode.includes('colspan="${detailColspan}"'),
  '射手榜、生涯进球榜居中列与红黄牌榜独立黄牌/红牌居中表头应就位'
);
assert.strictEqual(i18n.t('黄牌 2'), 'Yellow 2');
assert.strictEqual(i18n.t('红牌 1'), 'Red 1');

// v2.5.0 第一期：GitHub 私有仓库异地备份、token_version 会话失效、定时发布/草稿预览、动态 SEO 与后台手机端优化验证
const backupCode = readWs('src/utils/backup.js');
const authMidCode = readWs('src/middleware/auth.js');
const schedCode = readWs('src/utils/scheduled-publish.js');
const serverCode = readWs('src/server.js');
const siteJsCode = readWs('public/js/site.js');
const pubRouteCode = readWs('src/routes/public.js');

assert.ok(backupCode.includes('internal_remote_backup_') && backupCode.includes('aes-256-gcm') && backupCode.includes('repoInfo.private !== true'), '异地备份应使用 AES-256-GCM 加密并强制拦截公开仓库');
assert.ok(authMidCode.includes('token_version') && authMidCode.includes('payload.tv'), '鉴权中间件应校验 token_version 实现旧会话立即失效');
assert.ok(schedCode.includes('publishDueScheduledContent') && schedCode.includes('scheduled_publish_at'), '应包含定时发布轮询引擎');
assert.ok(serverCode.includes("app.get('/robots.txt'") && serverCode.includes("app.get('/sitemap.xml'"), 'server.js 应提供动态 robots.txt 与 sitemap.xml');
assert.ok(pubRouteCode.includes("row.key.startsWith('auto_backup_')") && pubRouteCode.includes("row.key.startsWith('remote_backup_')"), '公开站点配置必须屏蔽全部备份内部键');
assert.ok(siteJsCode.includes('preview-mode-banner') && cssCode.includes('.preview-mode-banner'), '前台草稿/定时稿预览应包含横幅提示');
assert.ok(adminJs.includes('pushRemoteBkNowBtn') && adminJs.includes('nwPublishMode') && adminJs.includes('ntPublishMode'), '后台应包含异地备份与定时发布控件');
assert.ok(adminCss.includes('.remote-backup-status-box') && /@media \(max-width:\s*640px\)\s*\{[\s\S]*\.modal-dialog/.test(adminCss), '后台 CSS 应包含异地备份状态条与手机端弹窗适配');

// v2.5.1 本地/异地定时备份解耦、精简备份界面与比赛详情「观看回放」按钮验证
assert.ok(backupCode.includes('runRemoteBackupOnly') && backupCode.includes('interval_days'), '本地与异地定时备份应支持独立周期与独立推送');
assert.ok(
  adminJs.includes('<h2 class="panel-title">本地备份</h2>') &&
    adminJs.includes('<h2 class="panel-title">异地备份</h2>') &&
    adminJs.includes('<h2 class="panel-title">媒体文件统计</h2>') &&
    adminJs.includes('id="remoteBkDays"'),
  '备份与恢复界面标题应已精简并新增独立异地备份周期输入'
);
assert.ok(
  adminJs.indexOf('id="saveAutoBackupCfgBtn"') < adminJs.indexOf('id="runAutoBackupNowBtn"') &&
    adminJs.indexOf('id="saveRemoteBkCfgBtn"') < adminJs.indexOf('id="pushRemoteBkNowBtn"'),
  '两栏保存配置按钮必须位于生成快照按钮左侧'
);
assert.ok(!adminJs.includes('定时自动备份（服务器本地快照）') && !adminJs.includes('媒体空间统计与孤立文件清理'), '旧的冗余备份标题应已移除');
assert.ok(
  afCode.includes('id="mtReplayUrl"') &&
    sfCode.includes('class="match-replay-btn"') &&
    sfCode.includes('观看回放') &&
    cssCode.includes('.match-replay-btn'),
  '前后台比赛设置与详情页应支持回放外链及观看回放按钮'
);
assert.strictEqual(i18n.t('观看回放'), 'Watch Replay');

// v2.6.0 小组赛自动编排（多场地均衡 + 起始日期自动推算结束日期/星期筛选 + 生成中灰态按钮）与排班冲突检测验证（已移除新增 Excel 报表导出）
const schedEngine = readWs('src/utils/match-scheduler.js');
const afRouteCode = readConcat(ADMIN_ROUTE_FILES);
assert.ok(!fs.existsSync(path.join(ROOT, 'src/utils/xlsx-builder.js')), 'xlsx-builder.js 应已删除');
assert.ok(!entries.includes('src/utils/xlsx-builder.js'), '部署包不得再包含 src/utils/xlsx-builder.js');
assert.ok(
  !afRouteCode.includes('xlsx-builder') &&
    !afRouteCode.includes('/export-xlsx') &&
    !afCode.includes('exportArchiveXlsxBtn') &&
    !afCode.includes('exportRefereesXlsxBtn') &&
    !afCode.includes('adminRefYearFilter') &&
    !afCode.includes('id="asEndDate"'),
  '前后台不得残留新增导出统计报表功能或旧结束日期输入框'
);
assert.ok(
  schedEngine.includes('generateBergerRounds') &&
    schedEngine.includes('detectMatchConflicts') &&
    schedEngine.includes('buildAvailableDatesFromStart'),
  'match-scheduler.js 应包含贝格尔编排、冲突检测与仅起始日期自动扩展日期逻辑'
);
assert.ok(
  afCode.includes('id="autoScheduleMatchesBtn"') &&
    afCode.includes('id="asEndDateAuto"') &&
    afCode.includes('>生成赛程<') &&
    afCode.includes('is-generating') &&
    afCode.includes("'生成中'") &&
    afCode.includes('/api/admin/matches/check-conflicts') &&
    afCode.includes('data-as-weekday=') &&
    adminCss.includes('.btn.is-generating'),
  '后台应包含自动编排按钮、自动结束日期只读框、生成中灰色加载状态与星期筛选/冲突检测'
);

// v2.6.1 一键生成赛程图 / 赛果图（全部 / 某日）与一键导出赛果 (.xlsx) 静态校验
const posterCode = readWs('public/js/poster.js');
assert.ok(fs.existsSync(path.join(ROOT, 'src/utils/match-results-xlsx.js')), 'match-results-xlsx.js 应已创建');
assert.ok(entries.includes('src/utils/match-results-xlsx.js'), '部署包应包含 src/utils/match-results-xlsx.js');
assert.ok(
  posterCode.includes('openSchedulePoster') &&
    posterCode.includes('openResultsPoster') &&
    posterCode.includes('renderMatchBoardPoster') &&
    posterCode.includes('isLongPoster'),
  'poster.js 应导出 openSchedulePoster 与 openResultsPoster 并支持长图预览'
);
assert.ok(
  commonCss.includes('.poster-modal-dialog.is-long-poster') &&
    /\.poster-modal-overlay\s*\{[^}]*z-index:\s*1300;/s.test(commonCss),
  'common.css 应提升海报预览层 z-index 并包含长图滚动样式'
);
assert.ok(
  afRouteCode.includes('/archives/:id/results.xlsx') &&
    afRouteCode.includes('buildMatchResultsXlsxBuffer') &&
    afCode.includes('id="genSchedulePosterBtn"') &&
    afCode.includes('id="genResultsPosterBtn"') &&
    afCode.includes('id="exportResultsXlsxBtn"') &&
    afCode.includes('function openMatchBoardPosterModal(') &&
    adminCss.includes('.match-tools-bar') &&
    adminCss.includes('.poster-scope-grid'),
  '前后台应完整接入一键生成赛程图、赛果图与导出赛果 .xlsx 入口及样式'
);

// 静态契约检查：admin-football.js 使用的所有 ctx.<prop> 必须由 admin.js 的 AdminFootball.init({...}) 提供
const initBlockMatch = adminJs.match(/window\.AdminFootball\.init\(\{([\s\S]*?)\}\);/);
assert.ok(initBlockMatch, 'admin.js 中应存在 window.AdminFootball.init({...}) 调用');
const providedCtxProps = new Set(
  Array.from(initBlockMatch[1].matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*(?:,|:)/gm)).map((m) => m[1])
);
const usedCtxProps = Array.from(
  new Set(Array.from(afCode.matchAll(/\bctx\.([A-Za-z_][A-Za-z0-9_]*)\b/g)).map((m) => m[1]))
);
for (const prop of usedCtxProps) {
  assert.ok(providedCtxProps.has(prop), `AdminFootball.init 缺少 admin-football.js 使用的 ctx.${prop}`);
}
assert.ok(providedCtxProps.has('modalBody') && providedCtxProps.has('modalFooter'), 'AdminFootball.init 应传入 modalBody 与 modalFooter');

// 运行时交互测试：通过轻量 DOM mock 完整跑通「自动编排弹窗 -> 删空场地 -> 重新添加预设与自定义场地 -> 点击生成赛程(灰态生成中) -> 确认写入」
(async () => {
  function makeClassList(initial = '') {
    const set = new Set(String(initial || '').split(/\s+/).filter(Boolean));
    return {
      add: (...cs) => cs.forEach((c) => c && set.add(c)),
      remove: (...cs) => cs.forEach((c) => set.delete(c)),
      contains: (c) => set.has(c),
      toggle: (c, force) => {
        if (force === undefined) {
          if (set.has(c)) { set.delete(c); return false; }
          set.add(c); return true;
        }
        if (force) set.add(c); else set.delete(c);
        return Boolean(force);
      },
      toString: () => Array.from(set).join(' '),
    };
  }

  function parseAttrs(rawAttrs) {
    const attrs = {};
    for (const m of rawAttrs.matchAll(/([a-zA-Z0-9_-]+)(?:="([^"]*)")?/g)) {
      attrs[m[1]] = m[2] !== undefined ? m[2] : '';
    }
    return attrs;
  }

  function createMockContainer() {
    let elements = [];
    const byId = new Map();
    let htmlStr = '';

    function makeEl(tag, attrs, checkedDefault = false) {
      const listeners = {};
      const el = {
        tagName: tag.toUpperCase(),
        id: attrs.id || '',
        value: attrs.value !== undefined ? attrs.value : '',
        checked: Boolean(checkedDefault || 'checked' in attrs),
        disabled: 'disabled' in attrs,
        textContent: '',
        innerHTML: '',
        classList: makeClassList(attrs.class || ''),
        attrs,
        dataset: {},
        focused: false,
        getAttribute: (k) => (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null),
        setAttribute: (k, v) => { attrs[k] = String(v); },
        addEventListener: (ev, fn) => {
          if (!listeners[ev]) listeners[ev] = [];
          listeners[ev].push(fn);
        },
        click: () => Promise.all((listeners.click || []).map((fn) => fn({ preventDefault() {} }))),
        dispatchEvent: (evObj) => (listeners[evObj.type] || []).forEach((fn) => fn(evObj)),
        focus: () => { el.focused = true; },
        querySelectorAll: (sel) => queryElements(elements, sel),
      };
      return el;
    }

    function queryElements(list, selector) {
      const parts = selector.split(',').map((s) => s.trim()).filter(Boolean);
      const out = [];
      for (const el of list) {
        let hit = false;
        for (const p of parts) {
          const mAttrValChecked = p.match(/^\[([a-zA-Z0-9_-]+)="([^"]*)"\]:checked$/);
          if (mAttrValChecked) {
            if (el.getAttribute(mAttrValChecked[1]) === mAttrValChecked[2] && el.checked) { hit = true; break; }
            continue;
          }
          const mChecked = p.match(/^\[([a-zA-Z0-9_-]+):checked\]$/) || p.match(/^\[([a-zA-Z0-9_-]+)\]:checked$/);
          if (mChecked) {
            if (el.getAttribute(mChecked[1]) !== null && el.checked) { hit = true; break; }
            continue;
          }
          const mAttrVal = p.match(/^\[([a-zA-Z0-9_-]+)="([^"]*)"\]$/);
          if (mAttrVal) {
            if (el.getAttribute(mAttrVal[1]) === mAttrVal[2]) { hit = true; break; }
            continue;
          }
          const mAttr = p.match(/^\[([a-zA-Z0-9_-]+)\]$/);
          if (mAttr) {
            if (el.getAttribute(mAttr[1]) !== null) { hit = true; break; }
            continue;
          }
        }
        if (hit) out.push(el);
      }
      return out;
    }

    function rebuild(html) {
      htmlStr = String(html || '');
      elements = [];
      byId.clear();
      const tagRe = /<(input|select|button|div|span|textarea)\b([^>]*)>/gi;
      for (const m of htmlStr.matchAll(tagRe)) {
        const tag = m[1];
        const attrs = parseAttrs(m[2] || '');
        const el = makeEl(tag, attrs);
        if (tag.toLowerCase() === 'select' && !el.value) {
          el.value = 'single';
        }
        elements.push(el);
        if (el.id) byId.set(el.id, el);
      }
      // Make venueChips container support dynamic innerHTML re-rendering of [data-as-rm-venue] buttons
      const venueChips = byId.get('asVenueChips');
      if (venueChips) {
        let chipEls = [];
        let chipHtml = '';
        Object.defineProperty(venueChips, 'innerHTML', {
          get: () => chipHtml,
          set: (val) => {
            chipHtml = String(val || '');
            chipEls = [];
            for (const cm of chipHtml.matchAll(/<button\b([^>]*)>/gi)) {
              const cEl = makeEl('button', parseAttrs(cm[1] || ''));
              chipEls.push(cEl);
            }
          },
        });
        venueChips.querySelectorAll = (sel) => queryElements(chipEls, sel);
      }
    }

    return {
      get innerHTML() { return htmlStr; },
      set innerHTML(val) { rebuild(val); },
      getById: (id) => byId.get(id) || null,
      querySelectorAll: (sel) => queryElements(elements, sel),
    };
  }

  const adminContentMock = createMockContainer();
  const modalBodyMock = createMockContainer();
  const modalFooterMock = createMockContainer();
  const allContainers = [modalBodyMock, modalFooterMock, adminContentMock];
  const calls = [];
  let modalClosed = false;
  let previewBtnStateDuringFetch = null;
  const mockDoc = {
    getElementById: (id) => {
      for (const c of allContainers) {
        const found = c.getById(id);
        if (found) return found;
      }
      return null;
    },
    querySelectorAll: () => [],
    addEventListener: () => {},
  };

  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    Promise,
    URLSearchParams,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    JSON,
    RegExp,
    Intl,
    document: mockDoc,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    AppApi: {
      apiFetch: async (url, opts) => {
        calls.push({ url, opts });
        if (url === '/api/admin/teams' || url === '/api/admin/players') {
          return { items: [] };
        }
        if (url === '/api/admin/archives/99/competition') {
          return {
            archive: { id: 99, title: '测试杯', academic_year: '2025-2026学年', event_date: '2026-06-01' },
            teams: [
              { team_id: 1, team_name: '甲队', group_name: 'A组', players: [], officials: [] },
              { team_id: 2, team_name: '乙队', group_name: 'A组', players: [], officials: [] },
              { team_id: 3, team_name: '丙队', group_name: 'A组', players: [], officials: [] },
              { team_id: 4, team_name: '丁队', group_name: 'A组', players: [], officials: [] },
            ],
            matches: [
              {
                id: 501,
                match_no: '1',
                stage: '小组赛',
                round_name: 'A组第1轮',
                match_time: '2026-06-01 12:30',
                venue: '兴庆校区-东南足球场',
                home_team_id: 1,
                home_team_name: '甲队',
                away_team_id: 2,
                away_team_name: '乙队',
                home_score: 2,
                away_score: 1,
                status: 'completed',
                events: [],
              },
              {
                id: 502,
                match_no: '2',
                stage: '小组赛',
                round_name: 'A组第2轮',
                match_time: '2026-06-03 12:30',
                venue: '兴庆校区-西南足球场',
                home_team_id: 3,
                home_team_name: '丙队',
                away_team_id: 4,
                away_team_name: '丁队',
                status: 'scheduled',
                events: [],
              },
            ],
            referees: [],
            knockout: { enabled: false, format: 'single', team_count: 8, has_third_place: true, raw_slots: {} },
          };
        }
        if (url === '/api/admin/archives/99/matches/auto-schedule' && opts && opts.body && opts.body.dry_run === true) {
          const pb = mockDoc.getElementById('asPreviewBtn');
          previewBtnStateDuringFetch = {
            disabled: pb.disabled,
            isGenerating: pb.classList.contains('is-generating'),
            textContent: pb.textContent,
          };
          return {
            ok: true,
            dry_run: true,
            start_date: '2026-06-01',
            end_date: '2026-06-12',
            venues: opts.body.venues,
            matches: [
              {
                match_no: '1',
                round_name: 'A组第1轮',
                match_time: '2026-06-01 12:30',
                date_str: '2026-06-01',
                weekday_label: '周一',
                venue: opts.body.venues[0] || '',
                home_team_id: 1,
                home_team_name: '甲队',
                away_team_id: 4,
                away_team_name: '丁队',
              },
            ],
            venue_balance: [],
            warnings: [],
            conflicts: [],
            stats: { total_generated: 1, dated_count: 1, undated_count: 0, used_days: 1, skipped_existing: 0 },
          };
        }
        if (url === '/api/admin/archives/99/matches/auto-schedule' && opts && opts.body && opts.body.dry_run === false) {
          return { ok: true, created: 1, message: '已成功创建 1 场比赛' };
        }
        throw new Error(`Unexpected apiFetch: ${url}`);
      },
      escapeHtml: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
      showToast: () => {},
      copyText: async () => true,
      uploadImageWithCompress: async () => ({}),
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  for (const rel of ADMIN_FB_FILES) { vm.runInNewContext(readWs(rel), sandbox, { filename: rel }); }

  sandbox.AdminFootball.init({
    adminContent: adminContentMock,
    modalBody: modalBodyMock,
    modalFooter: modalFooterMock,
    openModal: ({ bodyHtml, footerHtml }) => {
      modalClosed = false;
      modalBodyMock.innerHTML = bodyHtml;
      modalFooterMock.innerHTML = footerHtml || '';
    },
    closeModal: () => { modalClosed = true; },
    confirmDanger: async () => true,
    confirmDuplicate: async () => true,
    refreshTrashBadge: async () => {},
    reorderArray: (a) => a,
    showToast: () => {},
    switchTab: () => {},
  });

  await sandbox.AdminFootball.renderArchiveCompetitionPanel(99, 'matches');
  const openBtn = adminContentMock.getById('autoScheduleMatchesBtn');
  assert.ok(openBtn, '应渲染 #autoScheduleMatchesBtn');
  await openBtn.click();

  const chipsEl = modalBodyMock.getById('asVenueChips');
  // 1) 删除全部默认场地
  for (let guard = 0; guard < 5; guard++) {
    const rmBtns = chipsEl.querySelectorAll('[data-as-rm-venue]');
    if (!rmBtns.length) break;
    await rmBtns[0].click();
  }
  assert.strictEqual(chipsEl.querySelectorAll('[data-as-rm-venue]').length, 0, '删除后默认场地应清空');

  // 2) 重新点击预设场地 + 输入自定义场地并点击添加
  const presetBtn = modalBodyMock.querySelectorAll('[data-as-preset-venue]')[0];
  assert.ok(presetBtn, '应存在预设场地按钮');
  await presetBtn.click();
  assert.strictEqual(chipsEl.querySelectorAll('[data-as-rm-venue]').length, 1, '删除后点击预设场地应能重新添加');

  const customInp = modalBodyMock.getById('asCustomVenueInput');
  customInp.value = '自定义测试场地';
  await modalBodyMock.getById('asAddVenueBtn').click();
  assert.strictEqual(chipsEl.querySelectorAll('[data-as-rm-venue]').length, 2, '添加自定义场地后应显示 2 块场地');
  assert.strictEqual(customInp.value, '', '添加自定义场地后输入框应清空');

  // 3) 点击「生成赛程」按钮
  const previewBtn = modalBodyMock.getById('asPreviewBtn');
  assert.ok(previewBtn, '应存在 #asPreviewBtn');
  await previewBtn.click();
  assert.deepStrictEqual(previewBtnStateDuringFetch, { disabled: true, isGenerating: true, textContent: '生成中' }, '请求期间按钮应为灰色禁用且显示「生成中」');
  const previewCall = calls.find((c) => c.url === '/api/admin/archives/99/matches/auto-schedule' && c.opts.body.dry_run === true);
  assert.ok(previewCall, '点击生成赛程应调用预排接口');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(previewCall.opts.body.venues)), ['兴庆校区-东南足球场', '自定义测试场地'], '请求体应携带删除后重新添加的两块场地');
  assert.strictEqual(modalBodyMock.getById('asEndDateAuto').value, '2026-06-12', '结束日期应自动回填');
  assert.strictEqual(previewBtn.disabled, false, '生成完成后按钮应恢复可点');
  assert.strictEqual(previewBtn.classList.contains('is-generating'), false, '生成完成后应移除灰色状态');
  assert.strictEqual(previewBtn.textContent, '生成赛程', '生成完成后文案应恢复为「生成赛程」');

  // 4) 点击「确认写入赛程」
  const commitBtn = modalFooterMock.getById('asCommitBtn');
  assert.strictEqual(commitBtn.disabled, false, '预览完成后确认写入按钮应解锁');
  await commitBtn.click();
  assert.strictEqual(modalClosed, true, '确认写入后应关闭弹窗');

  // 5) 验证「一键生成赛程图」与「一键生成赛果图」弹窗范围切换与 PosterGenerator 调用
  const posterCalls = [];
  sandbox.PosterGenerator = {
    openSchedulePoster: async (opts) => { posterCalls.push({ kind: 'schedule', opts: JSON.parse(JSON.stringify(opts)) }); },
    openResultsPoster: async (opts) => { posterCalls.push({ kind: 'results', opts: JSON.parse(JSON.stringify(opts)) }); },
  };
  const schedPosterBtn = adminContentMock.getById('genSchedulePosterBtn');
  const resPosterBtn = adminContentMock.getById('genResultsPosterBtn');
  const exportResBtn = adminContentMock.getById('exportResultsXlsxBtn');
  assert.ok(schedPosterBtn && resPosterBtn && exportResBtn, '赛程面板应渲染赛程图、赛果图与导出赛果按钮');
  assert.strictEqual(schedPosterBtn.disabled, false);
  assert.strictEqual(resPosterBtn.disabled, false);
  assert.strictEqual(exportResBtn.disabled, false);

  await schedPosterBtn.click();
  await modalFooterMock.getById('posterGenerateSubmitBtn').click();
  assert.strictEqual(posterCalls.length, 1);
  assert.strictEqual(posterCalls[0].kind, 'schedule');
  assert.strictEqual(posterCalls[0].opts.scope, 'all');
  assert.strictEqual(posterCalls[0].opts.matches.length, 2);

  // 切换至「某日赛程」
  const scopeRadiosSched = modalBodyMock.querySelectorAll('[name="posterScope"]');
  scopeRadiosSched[0].checked = false;
  scopeRadiosSched[1].checked = true;
  scopeRadiosSched[1].dispatchEvent({ type: 'change' });
  assert.strictEqual(modalBodyMock.getById('posterDayWrap').classList.contains('hidden'), false, '切换某日赛程后应显示日期选择');
  modalBodyMock.getById('posterDateSelect').value = '2026-06-03';
  await modalFooterMock.getById('posterGenerateSubmitBtn').click();
  assert.strictEqual(posterCalls[1].opts.scope, 'day');
  assert.strictEqual(posterCalls[1].opts.dateStr, '2026-06-03');

  // 打开「一键生成赛果图」
  await resPosterBtn.click();
  await modalFooterMock.getById('posterGenerateSubmitBtn').click();
  assert.strictEqual(posterCalls[2].kind, 'results');
  assert.strictEqual(posterCalls[2].opts.matches.length, 1, '赛果图应仅包含已完赛场次');
  assert.strictEqual(posterCalls[2].opts.showScorers, true, '场次 <= 12 时默认勾选进球明细');

  // === v2.7.1 静态与 UI 专项验证 ===
  // 1) 协会领导：主席团/部长团拆分 + 照片 3:4 裁剪 + 粗体姓名 / 非粗体职务
  assert.ok(siteJsCode.includes('主席团') && siteJsCode.includes('部长团'), '前台协会领导应拆分展示主席团与部长团');
  assert.ok(siteJsCode.includes('leader-card-name') && siteJsCode.includes('leader-card-role'), '前台协会领导应使用照片卡片姓名与职务类');
  assert.ok(/\.leader-card-name\{[^}]*font-weight:\s*700/.test(cssCode), '协会领导姓名必须加粗 (font-weight: 700)');
  assert.ok(/\.leader-card-role\{[^}]*font-weight:\s*400/.test(cssCode), '协会领导职务必须不加粗 (font-weight: 400)');
  assert.ok(adminJs.includes('uploadImageWithCompress(file, 800, {') && adminJs.includes('aspect: 3 / 4'), '后台协会领导照片上传应使用正确签名 uploadImageWithCompress(file, 800, { aspect: 3 / 4 })');
  assert.ok(adminJs.includes('data-lphoto-file') && adminJs.includes('data-lm-move='), '后台协会领导应支持照片上传与主席团/部长团互移');

  // 2) 确认已移除的功能与元素彻底清理
  const posterCode = readWs('public/js/poster.js');
  const p2Code = readWs('public/js/site/football-p2.js');
  const recordsSrc = readWs('src/utils/stats/records.js');
  const xcrSrc = readWs('src/utils/stats/xcr.js');
  const statsFacade = readWs('src/utils/football-stats.js');
  const allPublicCombined = siteJsCode + '\n' + sfCode + '\n' + posterCode + '\n' + afCode + '\n' + pubRouteCode + '\n' + recordsSrc + '\n' + xcrSrc + '\n' + statsFacade;
  for (const banned of [
    'openChampionPoster',
    'openPlayerCareerPoster',
    'openTeamComparePoster',
    'genChampionPosterBtn',
    'genPlayerCareerPosterBtn',
    'matchXcrSimMount',
    'xcrRankingsSimMount',
    'simulateCollegeMatchXcr',
    'getTeamsCompareData',
    'getPlayersCompareData',
    "'/teams/compare'",
    "'/players/compare'",
    'trophy_leaderboard',
    'all_time_assisters',
  ]) {
    assert.ok(!allPublicCombined.includes(banned), '已删除功能残留: ' + banned);
  }

  // 3) 历史纪录结构、前五名预览 + 二级完整榜单、新增单场进球最多、表头与左对齐校验
  assert.ok(siteJsCode.includes("'/records'") && siteJsCode.includes('records\\/board\\/([a-z_]+)'), 'site.js 应注册历史纪录与二级完整榜单路由');
  assert.ok(siteJsCode.includes('历史纪录') && !siteJsCode.includes('纪录中心 / 荣誉殿堂'), '赛事页入口应统一改名为「历史纪录」');
  assert.ok(p2Code.includes('<h1>历史纪录</h1>') && p2Code.includes('球员纪录') && p2Code.includes('书院纪录'), '历史纪录主标题与标签名应已更新');
  assert.ok(p2Code.includes('历史最高积分') && !p2Code.includes('历史最高 XCR'), '历史最高XCR 应已改名为「历史最高积分」');
  assert.ok(p2Code.includes('单场进球最多') && p2Code.includes('highest_scoring_matches') && recordsSrc.includes('highest_scoring_matches'), '应新增「单场进球最多」榜单');
  assert.ok(p2Code.includes('const PREVIEW_LIMIT = 5;') && p2Code.includes('.slice(0, PREVIEW_LIMIT)'), '球员纪录与单场榜单应仅显示前五名并支持点击查看全部');
  assert.ok(p2Code.includes('renderRecordBoardPage') && p2Code.includes('#/records/board/'), '应支持跳转二级界面查看全部榜单');
  assert.ok(!p2Code.includes('>球队<'), '书院纪录页表头不得再出现「球队」，应统一为「书院」');
  assert.ok(/\.p2-col-left\{text-align:\s*left/.test(cssCode), 'site.css 应包含 .p2-col-left 左对齐样式');
  assert.ok(
    p2Code.includes('<th class="p2-col-left">书院</th>') &&
      p2Code.includes('<th class="p2-col-left">球员</th>') &&
      p2Code.includes('<th class="p2-col-left">对阵比分</th>') &&
      p2Code.includes('<th class="p2-col-left">赛事</th>'),
    '历史纪录表头的书院、球员、对阵比分、赛事必须统一左对齐'
  );
  assert.ok(!cssCode.includes('.xcr-sim-card') && !cssCode.includes('.p2-overlay-svg'), 'CSS 中已移除的试算器与对比样式应已清理');

  // 4) PWA manifest & 只读 Service Worker 安全约束
  const indexHtml = readWs('public/index.html');
  assert.ok(indexHtml.includes('href="/manifest.webmanifest"'), 'index.html 应引入 PWA manifest');
  const swCode = readWs('public/sw.js');
  assert.ok(swCode.includes('/api/') && swCode.includes('/admin') && swCode.includes('/share/'), 'sw.js 必须显式绕过 /api/、/admin 与 /share/');

  // 5) P3 模块化文件清单检查
  for (const modFile of [
    'src/utils/leadership.js',
    'src/utils/stats/common.js',
    'src/utils/stats/standings.js',
    'src/utils/stats/xcr.js',
    'src/utils/stats/entities.js',
    'src/utils/stats/records.js',
    'src/routes/admin-football/helpers.js',
    'src/routes/admin-football/publishers-teams.js',
    'src/routes/admin-football/players-referees.js',
    'src/routes/admin-football/archives-matches.js',
    'public/css/src/01-layout-home.css',
    'public/css/src/06-leadership-p2.css',
    'scripts/build-css.js',
    'scripts/audit.js',
    'scripts/pack.js',
    'docs/HANDOVER.md',
    '.github/workflows/ci.yml',
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, modFile)), '缺少模块化文件: ' + modFile);
  }

  // 6) v2.7.2 所有榜单卡片移除「查看全部」「查看全部记录」提示
  assert.ok(!p2Code.includes('查看全部') && !sfCode.includes('lb-footer-link') && !cssCode.includes('.p2-board-more-cue') && !cssCode.includes('.p2-board-footer-cue'), '所有榜单应已移除「查看全部」「查看全部记录」提示');

  // 7) v2.7.3 文案梳理、格式统一、冗余清理回归断言
  const adminHtml = readWs('public/admin.html');
  const ftToolsCode = readWs('public/js/admin/football-tools.js');
  const ftCompCode = readWs('public/js/admin/football-competition.js');
  const ftEntCode = readWs('public/js/admin/football-entities.js');
  const siteXcrCode = readWs('public/js/site/football-xcr.js');
  assert.ok(!siteJsCode.includes('存档详情') && !siteJsCode.includes('（外部链接）') && !siteJsCode.includes('（发到微信/QQ自动显示'), 'site.js 应已清理旧词「存档详情」与冗余括号提示');
  assert.ok(!adminHtml.includes('协会与系统（高级管理员）'), 'admin.html 侧边栏分组不应再带冗余「（高级管理员）」');
  assert.ok(!adminJs.includes('恢复选中 (0)') && !adminJs.includes('彻底删除选中 (0)') && !adminJs.includes('建议上传黑色文字图片'), 'admin.js 应已统一全角括号并删除多余提示');
  assert.ok(siteJsCode.includes('社长|会长|主席') && adminJs.includes('社长|会长|主席'), '前后台 isPresidiumRole 均应包含「社长」');
  assert.ok(!ftToolsCode.includes('比赛场地（每天每块场地') && !ftToolsCode.includes('结束日期（自动生成）') && !ftToolsCode.includes('双循环（主客对调）'), 'football-tools.js 应已精简自动编排冗余括号');

  // 8) v2.7.4 后台公告分类底色统一、按钮文案精简与 XCR 每月 1 日 / 9 月 1 日自动衰减回归断言
  assert.ok(
    adminJs.includes('function getNoticeBadgeClass(cat)') &&
      adminJs.includes('getNoticeBadgeClass(n.category)') &&
      adminJs.includes("if (cat === '赛事通知') return 'badge-green';") &&
      adminJs.includes("if (cat === '招新公告') return 'badge-gold';") &&
      adminJs.includes("if (cat === '训练安排') return 'badge-blue';"),
    '后台通知公告分类底色应与前台保持一致'
  );
  assert.ok(adminJs.includes('+ 新增资料'), '资料按钮文案应为「+ 新增资料」');
  const adminAllUi = adminJs + '\n' + ftCompCode + '\n' + ftEntCode + '\n' + ftToolsCode;
  const adminBtnMatches = Array.from(adminAllUi.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)).map((m) => m[1]).join('\n');
  for (const removedLabel of [
    '📄 一键导出秩序册',
    '+ 上传 / 新增资料',
    '+ 批量上传文件',
    '+ 一键批量添加球员',
    '+ 批量添加参赛球队',
    '批量更改参赛球队分组',
    '一键生成赛程图',
    '一键生成赛果图',
    '一键导出赛果',
    '批量快捷导入',
    '批量导入 Excel/CSV',
    '批量粘贴赛况',
    '确认批量导入',
    '确认批量添加',
  ]) {
    assert.ok(!adminBtnMatches.includes(removedLabel), '后台按钮文案不应再残留: ' + removedLabel);
  }
  assert.ok(!adminAllUi.includes("'确认批量导入'") && !adminAllUi.includes("'确认批量添加"), '动态按钮文案不应再残留「确认批量导入/添加」');
  assert.ok(!siteXcrCode.includes('-15'), 'football-xcr.js 不应再残留 -15 默认更新日期');
  assert.strictEqual(dateCtx.formatTooltipFullDate('2026-09-01', false), '2026.09.01 星期二');
  assert.strictEqual(dateCtx.formatTooltipFullDate('2026-09-01', true), 'Tuesday 1 September 2026');

  const xcrMod = require(path.join(ROOT, 'src/utils/stats/xcr.js'));
  assert.strictEqual(xcrMod.getLatestPublishedReleaseMonthKey(new Date('2026-07-31T15:59:00Z')), '2026-07', '北京时间 2026-07-31 23:59 最新更新月应为 2026-07');
  assert.strictEqual(xcrMod.getLatestPublishedReleaseMonthKey(new Date('2026-07-31T16:00:00Z')), '2026-08', '北京时间 2026-08-01 00:00 最新更新月应切换为 2026-08');
  assert.strictEqual(xcrMod.getLatestPublishedReleaseMonthKey(new Date('2026-08-31T15:59:00Z')), '2026-08', '北京时间 2026-08-31 23:59 最新更新月应为 2026-08');
  assert.strictEqual(xcrMod.getLatestPublishedReleaseMonthKey(new Date('2026-08-31T16:00:00Z')), '2026-09', '北京时间 2026-09-01 00:00 最新更新月应切换为 2026-09');
  assert.strictEqual(xcrMod.getXjtufaReleaseMonthKey('2026-04-30 23:59'), '2026-05', '4 月 30 日比赛计入 2026-05-01 榜单');
  assert.strictEqual(xcrMod.getXjtufaReleaseMonthKey('2026-05-01 00:00'), '2026-06', '5 月 1 日 00:00 比赛计入次月 2026-06-01 榜单');
  assert.strictEqual(xcrMod.getXjtufaReleaseMonthKey('2026-05-01 16:00'), '2026-06', '5 月 1 日比赛计入次月 2026-06-01 榜单');
  assert.strictEqual(xcrMod.getXjtufaReleaseMonthKey('2026-12-31 23:59'), '2027-01', '12 月 31 日比赛计入次年 2027-01-01 榜单');
  assert.strictEqual(xcrMod.getXjtufaReleaseMonthKey('2027-01-01 12:00'), '2027-02', '1 月 1 日比赛计入 2027-02-01 榜单');

  // 9) v2.7.5 全站统一学年逻辑（AAAA年8月1日–AAAB年7月31日，B = A + 1）
  const ayMod = require(path.join(ROOT, 'src/utils/academic-year.js'));
  assert.strictEqual(ayMod.getAcademicYearFromDate('2026-07-31').label, '2025-2026学年', '7 月 31 日属于上一学年');
  assert.strictEqual(ayMod.getAcademicYearFromDate('2026-08-01').label, '2026-2027学年', '8 月 1 日进入新学年');
  assert.strictEqual(ayMod.getAcademicYearFromDate('2027-01-02').label, '2026-2027学年', '1 月 2 日属于上年 8 月起算的学年');
  assert.strictEqual(ayMod.getAcademicYearFromDate(new Date('2026-07-31T15:59:00Z')).label, '2025-2026学年', '北京时间 2026-07-31 23:59 属于 2025-2026学年');
  assert.strictEqual(ayMod.getAcademicYearFromDate(new Date('2026-07-31T16:00:00Z')).label, '2026-2027学年', '北京时间 2026-08-01 00:00 进入 2026-2027学年');
  assert.strictEqual(ayMod.validateAndNormalizeAcademicYear('2025-2027学年').ok, false, '不满足 B=A+1 的学年应被拒绝');
  assert.strictEqual(ayMod.validateAndNormalizeAcademicYear('2025-2026').label, '2025-2026学年', '合法学年应规范化后缀');
  assert.strictEqual(ayMod.validateAndNormalizeAcademicYear('', '2026-07-31').label, '2025-2026学年', '空学年应按开始日期自动推导');
  assert.strictEqual(ayMod.validateAndNormalizeAcademicYear('', '2026-08-01').label, '2026-2027学年', '空学年按 8 月 1 日自动推导为新学年');
  assert.ok(adminJs.includes('getAcademicYearStartFromDate') && adminJs.includes('syncAcademicYearByStart') && adminJs.includes("arDateInp.addEventListener('change'"), '后台赛事弹窗应支持日期联动与 B=A+1 双向锁定');

  console.log('=== ALL v2.7.5 STATIC & UI ASSERTIONS PASSED! ===');
})().catch((err) => {
  console.error('verify_v550 FAILED:', err);
  process.exit(1);
});
