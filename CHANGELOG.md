# 更新日志（Changelog）

本文件记录 **西安交通大学学生足球协会官方网站（XJTUFA）** 迄今为止的全部功能迭代、界面改版与问题修复，按时间倒序排列，便于在 GitHub 查阅版本历史与社团换届交接。

### 版本号规范（严格跨代 SemVer `X.Y.Z`，初始版本 `v0.1.0`）
- **重要新功能（`X.0.0`）**：仅在产品形态发生跨代跃迁、整站架构级重构，或单次落地一整套跨模块生态系统时升级；
- **新增功能（`x.Y.0`）**：仅在上线全新一级导航栏位、全新核心算法引擎或独立新管理子系统时升级；
- **修改与优化（`x.y.Z`）**：对已有模块的持续打磨、新增字段/筛选/图表、界面排版微调、性能优化、文案统一与缺陷修复（同一功能连续多轮完善统一递进第三位）。

---

## [v2.7.5] - 2027-01-02 · 修改与优化

### 全站统一学年逻辑（AAAA-AAAB学年 = AAAA年8月1日–AAAB年7月31日，B = A + 1）与 XCR 8月1日年度衰减重构
- **新增统一学年工具模块（[academic-year.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/academic-year.js)）**：集中封装 `AAAA年8月1日` 至 `AAAB年7月31日`（`B = A + 1`）的解析、格式化、日期推导与严格校验逻辑。
- **XCR 跨学年回归衰减同步改为每年 8 月 1 日自动结算（[xcr.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/stats/xcr.js)）**：
  - 每年 `YYYY-08-01 00:00`（`priority: 0`）自动结算 `(YYYY-1)-YYYY学年 → YYYY-(YYYY+1)学年` 25% 回归衰减并写入 `YYYY-08-01` 快照；
  - 7 月底及之前的旧学年比赛先于衰减结算并进入 `YYYY-08-01` 快照，8 月 1 日起的新学年比赛严格在衰减后结算并进入 `YYYY-09-01` 快照。
- **赛事 API 与协会领导归一化校验（[admin-content.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/routes/admin-content.js)、[leadership.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/leadership.js)）**：
  - `POST /archives`、`PUT /archives/:id` 强制校验 `B = A + 1`，未传 `academic_year` 时按 `event_date` 与 8 月 1 日分界自动推导；协会领导 `year_range` 自动规范为 `AAAA-(AAAA+1)学年`。
- **前后台学年选择器与回退逻辑统一（[admin.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin.js)、[football-shared.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin/football-shared.js)、[football-roster.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site/football-roster.js)）**：
  - 新增赛事默认日期采用北京时间今日，默认学年按 8 月 1 日规则推导；修改开始日期自动联动更新学年；起止下拉双向强锁定 `B = A + 1`（`#arYearEnd` 扩展至 `2037`）；
  - 协会领导与球队荣誉学年下拉动态扩展上限并规范历史值；前台球队历史成绩日期回退按 8 月 1 日规则输出 `AAAA-AAAB学年`。
- 静态资源缓存版本号统一更新为 `?v=20270102f`。

---

## [v2.7.4] - 2027-01-02 · 修改与优化

### 后台公告分类底色统一、按钮文案精简与 XCR 每月 1 日更新 / 每年 9 月 1 日自动衰减结算
- **后台通知公告分类底色与前台统一（[admin.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin.js)）**：新增 `getNoticeBadgeClass`，将 `赛事通知`（绿）、`招新公告`（金）、`训练安排`（蓝）、`常规通知`及其他（灰）与前台 `getCategoryBadgeClass` 保持完全一致。
- **后台按钮文案精简（[admin.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin.js)、[football-competition.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin/football-competition.js)、[football-entities.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin/football-entities.js)、[football-tools.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin/football-tools.js)）**：
  - `📄 一键导出秩序册` 去掉 Emoji 与「一键」→ `导出秩序册`；
  - `+ 上传 / 新增资料` → `+ 新增资料`，弹窗标题同步改为 `新增资料` / `编辑资料`；
  - 删除各按钮上多余的「一键」与「批量」（如 `生成赛程图`、`生成赛果图`、`导出赛果`、`快捷导入`、`+ 添加球员`、`+ 添加参赛球队`、`更改参赛球队分组`、`导入 Excel/CSV`、`粘贴赛况`、`+ 上传文件`、`确认添加`、`确认导入`）。
- **XCR 积分更新日期与学年衰减结算调整（[xcr.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/stats/xcr.js)、[football-xcr.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site/football-xcr.js)）**：
  - XCR 月度榜单更新日期由每月 15 日改为 **每月 1 日**（仅统计截止上个月底的比赛，本月 1 日起全部比赛归入次月 1 日结算），折线图与提示卡片默认日期同步为 `YYYY-MM-01`；
  - 学年跨年度 25% 回归衰减由“新学年首场比赛被动触发”改为 **每年 9 月 1 日自动结算**（即使尚未录入新学年比赛也按日历时间自动生成 `YYYY-09-01` 回归记录并体现在积分与月度折线图中，且严格早于同日比赛），流水行显示衰减日期。
- 静态资源缓存版本号统一更新为 `?v=20270102e`。

---

## [v2.7.3] - 2027-01-02 · 修改与优化

### 全站前后台文案梳理、格式统一、冗余清理与版面优化
- **前台文案与格式统一（[index.html](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/index.html)、[site.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site.js)、[football-archives.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site/football-archives.js)、[football-xcr.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site/football-xcr.js)、[football-roster.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site/football-roster.js)、[football-p2.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site/football-p2.js)、[poster.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/poster.js)、[site-i18n.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-i18n.js)）**：
  - 修复遗留术语与标点：`正在加载存档详情...` → `正在加载赛事详情...`，`正在加载资料下载库...` → `正在加载资料下载...`，`其他渠道说明` → `其他联系方式`，`事件标识说明` → `图例`，`暂无历届冠军档案` → `暂无历届冠军记录`；统一短空状态不加末尾句号，统一全站桌面/移动端搜索占位符。
  - 统一中文语境括号为全角（如 `（点）`、`（乌龙）`、金靴/FMVP 队名括号、`（点 X:Y）`）；精简分享链接 Toast、草稿/定时预览条、外链默认文字、XCR 回归说明与空状态副说明；同步补齐 `社长` 至前后台 `isPresidiumRole` 判定逻辑。
- **后台文案精简与冗余说明清理（[admin.html](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/admin.html)、[admin.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin.js)、[football-entities.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin/football-entities.js)、[football-competition.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin/football-competition.js)、[football-tools.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin/football-tools.js)、[cropper.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/cropper.js)、[editor.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/editor.js)）**：
  - 清理侧边栏、标题、标签、按钮、占位符与确认弹窗中的多余括号、示例长说明、装饰性 Emoji 与 HTML 开发注释（如 `协会与系统（高级管理员）` → `协会与系统`，`资料下载库` → `资料下载`，回收站 `恢复选中 (0)` / `彻底删除选中 (0)` 统一为全角括号）。
  - 精简批量导入球员/赛况、自动编排赛程、海报导出、回收站顶部横幅、首次登录唯一 ID 绑定、媒体统计与备份说明等文案，保持核心交互与按钮契约不变。
- **版面细节优化（[common.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/common.css)、[admin.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/admin.css)）**：
  - 优化空状态留白（单行标题无多余底部间距）、弹窗末尾表单组间距、后台 `.panel-header` 垂直节奏、`.trash-banner` 紧凑留白，以及 `.backup-grid` 两栏卡片等高底部对齐。
- 静态资源缓存版本号统一更新为 `?v=20270102d`。

---

## [v2.7.2] - 2027-01-02 · 修改与优化

### 移除全部榜单卡片上的「查看全部」「查看全部记录」提示
- **历史纪录榜单卡片（[football-p2.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site/football-p2.js)、[06-leadership-p2.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/src/06-leadership-p2.css)）**：删除右上角 `查看全部（N）→` 与底部 `查看全部 N 条记录 →` 文字提示及对应 CSS 规则，保留整卡点击跳转二级完整榜单交互。
- **赛事详情数据榜卡片（[football-archives.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site/football-archives.js)、[03-leaderboards-xcr.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/src/03-leaderboards-xcr.css)、[site-i18n.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-i18n.js)）**：删除射手榜、助攻榜、球员红黄牌榜、球队红黄牌榜底部的 `.lb-footer-link`（`查看全部 ... →`）文字提示、CSS 及对应英文词条，保留整卡点击跳转完整榜单页交互。
- 静态资源缓存版本号统一更新为 `?v=20270102c`。

---

## [v2.7.1] - 2027-01-02 · 修改与优化

### 精简冗余互动模块并重构「历史纪录」页面与榜单排版
- **移除冗余功能与相关元素**：
  - 删除 **生成冠军海报**、**球员生涯卡片**、**球队对比**、**球员对比** 与 **积分试算器** 的全部前后台入口、弹窗逻辑、海报绘制函数、路由、样式及 API（`GET /api/public/teams/compare`、`GET /api/public/players/compare`、`GET /api/public/teams/rankings/simulate` 已返回 `404`）。
- **「历史纪录」统一命名与榜单结构调整（[records.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/stats/records.js)、[football-p2.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site/football-p2.js)、[06-leadership-p2.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/src/06-leadership-p2.css)）**：
  - 全站 `纪录中心 / 荣誉殿堂` 入口与标题统一改名为 **「历史纪录」**；
  - 冠军墙页移除 **奖杯榜**；`个人纪录榜` 改为 **「球员纪录」**，并移除 **历史总助攻榜**；
  - `球队历史纪录` 改为 **「书院纪录」**，`历史最高 XCR` 改为 **「历史最高积分」**；
  - **球员纪录** 中的全部榜单（历史总射手榜、历史出场王、单届最高进球、单场最高进球）以及 **单场最大分差** 均只显示 **前五名**，点击榜单卡片跳转至二级完整榜单页（`#/records/board/:boardKey`）查看全部记录；
  - 新增 **「单场进球最多」** 榜单（按两队总进球数 `home_score + away_score` 降序统计），展示与二级跳转逻辑同「单场最大分差」；
  - 「书院纪录」全部榜单及二级完整榜单表头的 `书院` / `球队` 统一为 **「书院」** 并 **左对齐**；`球员`、`对阵比分`、`赛事` 表头与内容统一 **左对齐**。
- 静态资源缓存版本号统一更新为 `?v=20270102b`。

---

## [v2.7.0] - 2027-01-02 · 新增功能

### 协会领导照片墙改版、P2 互动文化生态（纪录中心/对比/试算器/海报/PWA）与 P3 工程化架构全面升级
- **协会领导排版全面升级（[leadership.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/leadership.js)、[site.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site.js)、[admin.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin.js)、[06-leadership-p2.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/src/06-leadership-p2.css)）**：
  - 每一届正式拆分为 **「主席团」** 与 **「部长团」** 两个独立分区，无损兼容历史 `members` 旧数据自动归类；
  - 支持每位成员上传与 **3:4 裁剪** 个人照片，前台展示照片卡片（点击可灯箱放大），照片下方姓名 **粗体加粗**（`font-weight: 700`），姓名下方职务 **不加粗**（`font-weight: 400`）；后台支持分区增删、上下排序、主席团/部长团一键互移及跨届套用模板；领导照片自动受 `media-cleanup.js` 保护。
- **P2 模块 1：交大足协纪录中心 / 荣誉殿堂（`#/records`，[records.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/stats/records.js)、[football-p2.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site/football-p2.js)）**：
  - 新增 `GET /api/public/records`，汇总历届冠军墙、奖杯榜、历史总射手榜（`进球/点球`）、总助攻榜、出场王、单届/单场最高进球、书院最高 XCR、最长连胜/不败与单场最大分差，支持按赛事类型筛选并严格隔离隐私字段。
- **P2 模块 2：书院/球员横向对比（`#/teams/compare`, `#/players/compare`）与 XCR 赛前积分试算器**：
  - 新增 `GET /api/public/teams/compare`（含 H2H + 双色 SVG XCR 历史曲线叠加）、`GET /api/public/players/compare`（生涯指标条形 PK）与 `GET /api/public/teams/rankings/simulate`（严格遵循 XJTUFA-SUM 基准 `1200` / scale `400` / 4 球封顶 / 点球 `0.75:0.50` / 淘汰赛保护）；试算器同时内嵌于未开赛书院赛详情页与书院排名榜单页。
- **P2 模块 3：海报工坊扩展与轻量 PWA（[poster.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/poster.js)、[sw.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/sw.js)、[server.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/server.js)）**：
  - 新增 **冠军纪念海报**（前后台赛事页直达）、**球员个人生涯荣誉卡**（球员详情页直达）与 **书院对比 PK 图**；
  - 上线动态 `/manifest.webmanifest` 与只读静态壳 `/sw.js`（仅缓存带 `?v=` 的静态 JS/CSS 与 `/assets/*`，绝不缓存 `/api/*`、`/admin` 与 `/share/*`）。
- **P3 工程化与模块化架构升级**：
  - 后端拆分 `src/utils/stats/{common,standings,xcr,entities,records}.js` 与 `src/routes/admin-football/{helpers,publishers-teams,players-referees,archives-matches}.js`（保留门面兼容）；
  - 前端拆分 `public/js/site/football-*.js`、`public/js/admin/football-*.js` 与 `public/css/src/01..06-*.css` + `scripts/build-css.js` 编译压缩生成 `public/css/site.css`（169.4 KB → 136.4 KB）；
  - 新增跨平台 `scripts/{audit,pack}.js`、`tests/{run-all,static-and-ui,e2e-full,e2e-upgrade}.test.js`、`.github/workflows/ci.yml` 与 [HANDOVER.md](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/docs/HANDOVER.md) 换届交接手册。

---

## [v2.6.1] - 2026-12-30 · 修改与优化

### 新增一键生成赛程图、一键生成赛果图与一键导出赛果 Excel（`.xlsx`）
- **一键生成赛程图 / 赛果图（[poster.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/poster.js)、[common.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/common.css)、[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin-football.js)、[admin.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/admin.css)）**：
  - 后台「赛事管理 → 赛程」新增工具栏：**「一键生成赛程图」** 与 **「一键生成赛果图」**，弹窗支持选择 **全部赛程 / 某日赛程**、**全部赛果 / 某日赛果**（自动按日期分组并列出可用比赛日与场次）；
  - 赛果图可选开启 **「显示进球球员明细」**，长图支持等比缩放防 Canvas 越界，预览弹窗顶层展示并支持纵向滚动查看与一键下载高清 PNG。
- **一键导出赛果 `.xlsx`（[match-results-xlsx.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/match-results-xlsx.js)、[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/routes/admin-football.js)）**：
  - 新增 `GET /api/admin/archives/:id/results.xlsx`（支持可选 `?date=YYYY-MM-DD` 单日筛选），零新增依赖生成原生 `.xlsx` 赛果汇总表（包含场序、阶段、轮次、比赛日期、开球时间、场地、主队、比分、点球比分、客队、胜方、进球明细与裁判组，比分与日期列强制文本格式防止 Excel 自动识别为日期）。

---

## [v2.6.0] - 2026-12-30 · 新增功能

### 小组赛自动编排（多场地均衡 + 起始日期自动推算结束日期/星期筛选）与排班冲突检测
- **小组赛贝格尔自动编排器（[match-scheduler.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/match-scheduler.js)、[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/routes/admin-football.js)、[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin-football.js)、[admin.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/admin.css)）**：
  - 后台「赛程与球队 → 赛程」新增 **「自动编排小组赛程」** 工具：支持多选小组（按 A组 → B组 自然顺序）、单/双循环、起始场序号、随机抽签与跳过已有对阵；
  - 支持添加多块比赛场地（预设快捷添加 + 自定义添加），严格限制 **每天每块场地最多 1 场比赛、每支球队每天最多 1 场**，并结合精确回溯与 2-opt 局部搜索 **将每支球队的所有比赛尽量平分至每块场地**（预览区同步呈现各队场地分配统计与差值）；
  - 仅需设置 **起始日期** 及 **可比赛星期筛选**（含全选/工作日/周末快捷按钮），**结束日期根据赛制、场地与星期条件自动计算生成**；点击 **「生成赛程」** 或写入赛程时按钮置灰并显示 **「生成中」** 状态，预览无误后一键按预览结果精确写入赛程。
- **跨赛事排班冲突检测（[match-scheduler.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/match-scheduler.js)、[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/routes/admin-football.js)、[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin-football.js)）**：
  - 新增 `POST /api/admin/matches/check-conflicts`，在手工新增/编辑比赛保存前自动跨全部赛事检测 **场地冲突**、**裁判冲突** 与 **球队同日冲突**，弹出警告清单并支持返回调整或忽略冲突继续保存。

---

## [v2.5.1] - 2026-12-30 · 修改与优化

### 本地/异地定时备份解耦、备份界面精简与比赛详情「观看回放」外链按钮
- **本地与异地定时备份完全独立（[backup.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/backup.js)、[admin-system.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/routes/admin-system.js)）**：
  - 异地备份新增独立的 `internal_remote_backup_interval_days` 定时周期设置与内存直推函数 `runRemoteBackupOnly()`，本地备份与异地备份可各自独立开启、设定周期并单独触发，互不耦合。
- **备份与恢复界面精简重组（[admin.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin.js)）**：
  - 卡片标题统一精简为 **「本地备份」**、**「异地备份」** 与 **「媒体文件统计」**，去掉冗余括号与配置长说明；两栏定时备份的 **「保存配置」** 按钮均移至 **「生成快照」** 左侧。
- **比赛详情页「观看回放」外链按钮（[schema.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/db/schema.js)、[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/routes/admin-football.js)、[football-stats.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/football-stats.js)、[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin-football.js)、[site-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-football.js)、[site.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/site.css)、[site-i18n.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-i18n.js)）**：
  - `matches` 表无损新增 `replay_url` 字段，后台比赛弹窗支持填写外链回放地址（严格校验仅允许 `http://` / `https://`）；已完赛且配置了回放链接的比赛详情页比分下方居中显示 **「观看回放」** 按钮，点击新窗口直达视频页面。

---

## [v2.5.0] - 2026-12-30 · 新增功能

### 第一期运维安全与发布体验升级：GitHub 私有仓库异地备份、会话失效加固、定时发布/草稿预览、动态 SEO 与后台手机端优化
- **GitHub 私有仓库异地容灾备份（[backup.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/backup.js)、[admin-system.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/routes/admin-system.js)、[admin.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin.js)）**：
  - 零新增依赖接入 GitHub REST API Releases：支持手动「立即快照并推送」与随定时备份自动同步推送 `.zip` 整站备份包至 **GitHub 私有仓库**，自动按保留份数清理旧 Release 及对应 tag；
  - Fine-grained PAT 使用 **AES-256-GCM** 加密存储（接口仅返回掩码状态，绝不回传明文），内置「测试连接」并 **强制拦截公开（Public）仓库** 与未初始化空仓库，杜绝隐私泄露。
- **会话安全加固与公开接口轻量防刷（[schema.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/db/schema.js)、[auth.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/middleware/auth.js)、[auth.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/routes/auth.js)、[public.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/routes/public.js)）**：
  - `users` 表新增 `token_version`，自行改密（当前设备自动续签）、超管重置密码、变更角色权限或停用账号后，旧设备 Cookie 立即失效；
  - 为 `/api/public/search`、`/api/public/resources/:id/download`、`/api/public/matches/:id/calendar.ics` 增加 IP 滑动窗口防刷限流；
  - 公开站点设置接口补全拦截 `auto_backup_*`、`remote_backup_*` 等全部内部配置键。
- **新闻/公告「定时发布 + 草稿前台预览」与动态 SEO（[scheduled-publish.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/scheduled-publish.js)、[admin-content.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/routes/admin-content.js)、[server.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/server.js)、[site.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site.js)、[site-i18n.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-i18n.js)）**：
  - `news` 与 `notices` 表新增 `scheduled_publish_at`，编辑弹窗支持「立即公开发布 / 定时发布（北京时间 UTC+8）/ 存为草稿」，内置 60 秒轮询与读取前置检查自动上线；
  - 未发布草稿与定时稿支持管理员带 `?preview=1` 在前台实景预览（顶部醒目提示横幅且不计浏览量），未登录/普通访客访问严格返回 `404`；
  - 新增动态 `GET /robots.txt` 与按 `dataVersion` 缓存的 `GET /sitemap.xml`（包含所有公开赛事、新闻、公告、球队、球员与裁判员链接）。
- **后台手机端竖屏专项优化（[admin.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/admin.css)）**：
  - 优化 `<= 640px` 视口下业务弹窗、确认弹窗、工具栏、表单多列栅格、备份卡片与横滑表格的间距、折行与触控按钮尺寸。

---

## [v2.4.5] - 2026-12-28 · 修改与优化

### 文案统一为「进球/点球」、射手榜居中对齐及红黄牌榜去图标分列展示
- **全站文案统一（[site-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-football.js)、[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin-football.js)、[share.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/routes/share.js)、[site-i18n.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-i18n.js)）**：
  - 将前后台、分享卡片及双语字典中的「总进球/点球」全部统一改为 **「进球/点球」**。
- **射手榜与生涯进球榜「进球/点球」表头与数据居中对齐（[site.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/site.css)、[site-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-football.js)）**：
  - 赛事射手榜预览卡片（`.lb-stat-col-goal`）、完整射手榜表格以及球员页生涯进球榜侧边栏（`.sidebar-career-scorers`）统一固定列宽并使表头与下方 `X/Y` 数据严格居中对齐。
- **红黄牌榜去图标并拆分为「黄牌 / 红牌」独立居中数值列（[site.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/site.css)、[site-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-football.js)、[site-i18n.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-i18n.js)）**：
  - 移除红黄牌榜预览卡片、完整球员/球队红黄牌榜表格与展开场次汇总中的红/黄牌图标，按 **「黄牌」在前、「红牌」在后** 分别标注表头并展示居中纯数字（含深色模式配色适配，`player_cards` 展开行动态适配 `colspan="6"`）。

---

## [v2.4.4] - 2026-12-28 · 修改与优化

### 手机端排版修复、书院排名置顶、全站进球格式统一、球队 logo+队名展示与触控拖拽优化
- **手机端 4 处排版问题修复（[common.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/common.css)、[site.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/site.css)、[site-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-football.js)）**：
  - 修复赛事数据榜卡片与完整榜单表在手机端出格的问题（`minmax(0, 1fr)`、弹性省略号截断、`.lb-table-scroll` 横向滚动）；
  - 修复书院排名（XCR）榜单页手机端行内网格错位（显式固定排名/球队/积分/最近赛果所在行列，断点提前至 `780px`）；
  - 修复球员详情页荣誉记录徽章因继承 `white-space: nowrap` 导致在手机端超屏出格的问题，支持自动换行；
  - 修复小组赛积分榜部分长队名与「轮次」列冲突重叠的问题（`max-width: 132px` 截断省略 + `padding-right` 间距 + `.standings-table-scroll`）。
- **手机端球队页面书院排名置顶（[site.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/site.css)）**：
  - 在 `<= 1024px` 屏幕宽度下将 `.teams-page-layout .sidebar-ranking-col` 设为 `order: -1`，使书院排名置于球队列表最上方，桌面端双栏布局保持不变。
- **全站进球显示统一为「总进球/点球」（[public.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/routes/public.js)、[football-stats.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/football-stats.js)、[share.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/routes/share.js)、[site-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-football.js)、[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin-football.js)、[site-i18n.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-i18n.js)）**：
  - 统一赛事详情射手榜预览、完整射手榜及其展开场次明细、球员页生涯进球榜、球员详情页总进球卡片/进球记录标题/赛事及单场徽章、分享卡片摘要与后台球员表格为 `总进球/点球`（如 `8/2`）格式。
- **球员界面显示书院/老乡杯队时同时展示队徽 logo 与队名（[public.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/routes/public.js)、[football-stats.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/football-stats.js)、[site-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-football.js)、[site.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/site.css)）**：
  - 球员列表卡片、生涯进球榜侧边栏、球员详情顶部所属球队标签、进球记录所属球队标签以及参赛记录全部同步显示球队 logo 与队名。
- **手机端后台新闻轮播触控拖拽排序（[admin.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin.js)、[admin.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/admin.css)）**：
  - 新增原生触控拖拽排序（`touchstart` / `touchmove` / `touchend` / `touchcancel`、手柄即时拖动、卡片长按拖动防误触、浮动跟随卡片、边缘自动滚动与实时保存顺序）。
- **页脚文案更新（[index.html](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/index.html)、[site-i18n.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-i18n.js)）**：
  - 将页脚入口文案由「社团管理员入口」改为「管理员入口」。

---

## [v2.4.3] - 2026-12-27 · 修改与优化

### 后台小组分层与全站赛程/日历/秩序册分组排序统一（A组始终排在B组上方/前面）
- **后台参赛球队与名单 & 批量更改分组弹窗按小组纵向分区（[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin-football.js)）**：
  - 后台「参赛球队与名单」与「批量更改参赛球队分组」弹窗在存在小组分组时按 **A组 → B组 → … → 未分组** 纵向分块展示（A组区在上、B组区在下），消除批量弹窗内 A组与B组球队卡片同行左右并列的情况。
- **全站小组自然排序统一（[football-stats.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/football-stats.js)、[site-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-football.js)、[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin-football.js)）**：
  - 引入统一分组自然排序器 `compareGroupNames`，全站小组赛积分榜数据顺序、全部赛程分组、后台分组赛程、同日同开球时间日历比赛、录入比赛下拉菜单以及一键导出 Word 秩序册均严格保证 **A组排在B组上方/前面**。

---

## [v2.4.2] - 2026-12-27 · 修改与优化

### 后台新增球员/球队/裁判员查重比对机制，防误删二次确认由打字改为勾选框确认
- **后台新增球员 / 球队 / 裁判员实时查重与二级比对确认弹窗（[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/routes/admin-football.js)、[admin.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin.js)、[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin-football.js)、[admin.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/admin.css)）**：
  - **现役球员查重**：新增现役球员时，若与库中现有**现役球员**重名，或在**同一支球队**（书院足球队或任一老乡杯足球队）内球衣号码相同，系统立即拦截并弹出二级比对窗口（**严格不与退役球员查重**，新增退役球员亦不触发现役查重）；
  - **球队名称查重**：新增球队时，若与数据库内已有球队名称相同，系统拦截并弹出二级比对窗口；
  - **裁判员姓名查重**：新增裁判员时，若与数据库内已有裁判员姓名相同（含在任与离任档案），系统拦截并弹出二级比对窗口；
  - **基础信息对照与一键确认**：二级比对窗口浮于表单之上（保留所有已填写内容不丢失），左右分栏清晰对照 **「待添加信息」** 与 **「数据库已有记录」** 的基础资料（照片/队徽、号码、姓名/队名、所属球队、学号、班级、生涯状态/足球特长生、裁判级别/在任状态/联系方式及冲突原因高亮），操作者核实后直接点击 **「确认仍要添加」** 即可放行（无需打字），点「返回修改」则回到原表单继续编辑。
- **高危防误删确认机制改为勾选框解锁（[admin.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin.js)、[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin-football.js)、[admin.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/admin.css)）**：
  - 将删除整届赛事、注册球队、管理员账号、批量清理未引用媒体、清空操作日志与彻底清空/删除回收站等高危防误删二次确认，由手动输入 `确认删除` 统一改造为 **「勾选确认框解锁」**，默认未勾选禁点确认按钮，勾选核对项后即可一键执行，兼顾防误删安全性与操作效率。

---

## [v2.4.1] - 2026-12-27 · 修改与优化

### 球员详情页总进球/点球合一展示，书院排名最近赛果切换按钮移至标题下方圆角矩形框样式
- **球员详情页统计卡片优化（[site-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-football.js)、[site-i18n.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-i18n.js)）**：
  - 删除球员详情页「总进球」标签后方的 `（含 X 点球）` 统计说明，将点球数上移至数值栏以 **`总进球/点球`**（如 `8/1`）格式展示，下方标注文字统一改为 **`总进球/点球`**（英文版同步显示 `Goals/Pens`）。
- **书院排名展开区「最近赛果」切换按钮排版统一（[site-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-football.js)、[site.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/site.css)）**：
  - 将「最近赛果」右侧的左右切换按钮移至「最近赛果」标题正下方并左对齐，改为圆角矩形按钮样式，与下方「历史排名」的年份快捷切换按钮视觉保持一致。
- **前后台裁判员排序与离任默认隐藏优化（[public.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/routes/public.js)、[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/routes/admin-football.js)、[site-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-football.js)、[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin-football.js)）**：
  - 前台裁判员列表、后台裁判员名录及比赛弹窗「裁判组指派」下拉选项全部统一按 **裁判等级从高到低** 排列，同级别内部按 **姓名汉语拼音首字母** 升序排列；
  - 前台裁判员页面、后台裁判员名录及后台裁判组指派下拉均 **默认隐藏离任裁判员**，并同步新增 **「显示离任裁判员」** 勾选框按需显示（编辑历史比赛时若已指派离任裁判则自动保留回显）。

---

## [v2.4.0] - 2026-12-27 · 新增功能

### 全新上线后台「分级防误删确认机制」与「回收站」找回子系统（支持全站 13 类实体深层关联快照、30 天无损恢复与媒体文件自动保护）
- **全新独立「回收站」后台一级模块与深层快照恢复引擎（[trash-bin.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/trash-bin.js)、[admin-trash.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/routes/admin-trash.js)、[schema.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/db/schema.js)）**：
  - 新增 `recycle_bin` 回收站表及 `/api/admin/trash` 完整接口，覆盖后台全部 **13 类可删除业务内容**（新闻动态、通知公告、资料下载、发布人选项、整届赛事、注册球队、球员档案、裁判员档案、比赛场次、赛况记录、参赛球队名单、球队官员、参赛名单球员）；
  - **深层关联无损快照与一键完整还原**：删除整届赛事、球队、比赛、球员或裁判员时，自动打包保存全部级联子记录与外键关联（如赛程、赛况、首发、参赛名单、球队官员、冠亚季军与执裁指派），恢复时按原 ID 优先完整还原所有关联数据，支持单条与按依赖顺序批量恢复；
  - **30 天自动保留期 & 上传文件保护（[media-cleanup.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/media-cleanup.js)）**：回收站内容默认保留 30 天（到期自动清理），期间关联的图片与资料附件受未引用媒体扫描器自动保护不会被误删，仅在彻底清除或到期后才释放对应磁盘文件；
  - **三级权限隔离与侧栏实时角标**：赛务管理员仅可见并恢复赛事/球队/球员/裁判类记录；中级与高级管理员可管理全部业务回收站；**彻底删除与清空回收站仅限高级管理员执行**；侧栏「回收站」按钮实时显示可恢复数量角标，并已纳入「页面名称设置」。
- **全站分级「防误删二次确认弹窗」（[admin.html](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/admin.html)、[admin.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin.js)、[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin-football.js)、[admin.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/admin.css)）**：
  - 全面替换原有浏览器原生 `confirm` 弹窗与无确认直接删除按钮（如赛况事件 `×`、移出参赛名单），升级为独立顶层防误删确认弹窗（浮于业务弹窗之上、点击空白不误关、默认聚焦取消按钮防回车误触）；
  - **二级高危关键词解锁**：删除整届赛事、注册球队、彻底清空回收站、永久删除管理员账号、批量清理全部未引用文件与清空操作日志时，需手动输入 **`确认删除`** 方可解锁确认按钮，从交互层彻底杜绝手误删库。

---

## [v2.3.3] - 2026-12-27 · 修改与优化

### 赛况时间轴全面支持「赛后」阶段（手动录入、批量快捷导入与无框断开样式均与上半场/下半场保持一致）
- **数据库与后端排序支持（[schema.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/db/schema.js)、[football-stats.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/football-stats.js)、[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/routes/admin-football.js)）**：
  - 为 `match_events` 表无损新增 `is_postmatch` 字段，事件按 **上半场 → 半场 → 下半场 → 赛后（`period = 4`）** 严格排序，确保「赛后」事件始终显示在比赛所有时间点之后；
  - 榜单明细、球员事件记录与审计日志中的 `minute_label` 自动标识为 `赛后`。
- **前后台赛况时间轴展示与录入（[site-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-football.js)、[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin-football.js)、[site-i18n.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-i18n.js)）**：
  - 存在赛后事件时，时间轴在所有比赛时间点之后断开竖线，采用与「上半场」「下半场」完全一致的淡灰色无框文字展示 **`赛后`**（英文版同步显示 **`Post-Match`**），并在其下方分段竖线上左右对称展示主客队赛后事件；
  - 后台手动录入赛况弹窗在「半场」旁新增互斥的 **「赛后」** 勾选框；
  - 足球中国批量快捷导入引擎（[match-batch-importer.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/match-batch-importer.js)）、内置 AI 识图提示词与标准模板同步支持 `赛后` / `FT` 时间写法（如 `客 赛后 黄 10 # 球员姓名`）。

---

## [v2.3.2] - 2026-12-27 · 修改与优化

### 赛况时间轴增加上半场/下半场断开提示、修复淘汰赛半决赛连线与总决赛/三四名金铜标注、统一书院积分保留两位小数并移除赛果卡片「保护」字样
- **赛况时间轴新增「上半场 / 下半场」断开提示**：
  - 将前后台赛况时间轴（[site-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-football.js)、[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin-football.js)、[common.css](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/css/common.css)）拆分为按半场分段的竖线轴，在时间轴最前方显示淡灰色无框的 **「上半场」**，在半场之后与下半场首个时间点前断开时间轴并显示淡灰色无框的 **「下半场」**，并同步适配英文版（`1st Half` / `2nd Half`）与夜间模式。
- **修复淘汰赛赛程图连线结构与金铜轮次标注**：
  - 将单败淘汰赛的 **「三四名决赛」** 独立置于「总决赛」正下方（主树容器外对齐），使半决赛两根汇聚连接线精准指向总决赛卡片中轴，不再被三四名决赛挤偏；
  - 去掉淘汰赛赛程图中总决赛卡片边上的金色描边与阴影，统一使用常规卡片边框；
  - 为赛程图轮次标题栏及前后台赛程卡片/详情页/日历/榜单中带框的 **「总决赛」** 与 **「三四名决赛」** 轮次标注分别赋予 **金色背景** 与 **铜色背景**（同步适配夜间模式），同时保持赛程图卡片左上角比赛名称（`.ko-match-lbl`）颜色不变。
- **书院排名（XCR）全站积分统一保留两位小数 & 赛果卡片去掉「保护」字样**：
  - 后端 [football-stats.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/football-stats.js) 与前台 [site-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-football.js) 将所有书院实时积分、历史峰值、月度折线快照积分与赛后积分统一保留小数点后两位，与单场积分加减值位数完全对齐；
  - 书院排名赛果卡片与积分流水中触发淘汰赛保护的场次去掉 **「保护」** 字样，统一简洁展示为 `0.00`。

---

## [v2.3.1] - 2026-12-27 · 修改与优化

### 统一球队官员「主教练」称呼、导入赛况自动将官员加入本届参赛球队、优化两黄变一红时间轴先黄牌后双黄变一红分步显示
- **统一球队官员称呼为「主教练」**：
  - 精简后台球队官员职务选项为 **领队 / 主教练 / 助理教练**，移除与「主教练」并存的「教练」选项；
  - 后端接口、批量导入引擎与数据库启动无损迁移（[schema.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/db/schema.js)）自动将存量与导入的「教练」统一规范为 **「主教练」**。
- **赛况中出现的球队官员自动加入当届参赛球队**：
  - [match-batch-importer.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/match-batch-importer.js) 在批量导入（整届与单场）及单条手动录入官员吃牌时，自动检测并将未登记的官员（如主教练、领队）去重加入当届赛事对应参赛球队的 `archive_officials` 名单，预览界面同步展示待自动加入的官员列表。
- **两黄变一红时间轴分步显示 & 全站统计统一仅计 1 张红牌**：
  - 前台（[site-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-football.js)）与管理后台（[admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/admin-football.js)）赛况时间轴中，吃到第二张黄牌触发双黄变一红时，同一卡片内 **第一行先显示球员/官员与黄牌图标，第二行再显示「双黄变一红」与双黄变一红图标**；
  - 全站数据统计（球员红黄牌榜、球队红黄牌榜、球员生涯统计、公平竞赛积分及裁判员主裁出牌统计）统一按归一化口径将两黄变一红 **仅计为 1 张红牌、不叠计黄牌**；
  - 同步更新管理后台批量快捷导入弹窗内置的 **「📋 复制 AI 识图提示词」** 并新增 **「📄 填入标准模板」** 按钮，使提示词与标准模板与上述规范完全一致。

---

## [v2.3.0] - 2026-12-27 · 新增功能

### 全新上线「足球中国赛程与赛况批量快捷导入工具」（支持多场粘贴、自动建档、号码匹配、比分校验、球队官员红黄牌与一键复制 AI 识图提示词）
- **全新后端批量解析与校验引擎（[match-batch-importer.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/match-batch-importer.js)）**：
  - 新增 `POST /api/admin/archives/:id/matches/batch-import`（支持单场或多场连续粘贴，`dry_run` 预校验 + 事务级批量写入）与 `POST /api/admin/matches/:id/events/batch-import`（单场赛况快捷批量写入）；
  - **1:1 对照适配足球中国 App「信息页 + 赛况长截图」格式**：自动识别主客队与比分/点球、自动拆解规范化阶段与轮次（如 `淘汰赛 决赛` → `淘汰赛 · 总决赛`）、自动清洗时间格式（如 `2026.12.02 星期三 12:30` → `2026-12-02 12:30`）、自动映射校内标准预设场地（如 `东南足球场` → `兴庆校区-东南足球场`），并自动忽略 `赛事/赛制/城市` 等冗余信息行；
  - **智能球队模糊匹配与球员球衣号码优先绑定**：如 `励志书院` 自动匹配 `励志书院足球队`，赛况事件优先按 **本届参赛名单球衣号码** 绑定球员（完美兼容留学生超长英文名换行与少数民族姓名），支持队内历史球员库自动补录，并支持一键勾选 **未注册球员自动建档并加入本届参赛名单**；
  - **自动比分交叉校验与增量更新**：预览阶段自动核对所有「进球 + 点球 + 对方乌龙」总和是否与比赛比分一致，支持「更新已有场次 / 跳过已有 / 始终新增」与「替换 / 追加赛况」策略。
- **全面支持「球队官员（主教练 / 领队）」红黄牌事件**：
  - [admin-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/routes/admin-football.js) 与 [football-stats.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/football-stats.js) 支持记录与展示主教练/领队等球队官员的黄牌、双黄变一红与直接红牌（含同一官员单场双黄变一红自动归一化，计入球队红黄牌与公平竞赛积分，不混入球员红黄牌榜与球员停赛名单）。
- **管理后台双入口交互与内置 AI 识图提示词**：
  - 在赛事竞赛中心「赛程」顶部新增 **「⚡ 批量快捷导入」** 弹窗，并在单场比赛「赛况」弹窗内新增 **「⚡ 批量粘贴赛况」** 面板；
  - 内置 **「📋 复制 AI 识图提示词」** 与 **「填入示例」** 按钮，将足球中国 App 长截图配合提示词发给任意识图 AI 即可直接生成零错漏导入文本，预览核对无误后一键整届入库。

---

## [v2.2.5] - 2026-12-27 · 修改与优化

### 修复历史排名折线图提前出现未到达的未来月份（如 2027 年 1 月）问题，并升级横轴按实际有数据区间与画布宽度自适应
- **按北京时间封顶每月 15 日已发布节点，彻底杜绝未来月份提前显示**：
  - [football-stats.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/football-stats.js) 新增北京时间（UTC+8）已发布 15 日节点校验：当月 16 日至月底完赛的场次不再提前生成下月 15 日的未来折线节点（如在 2026 年 12 月下旬不再提前显示 `27.01` / 2027 年 1 月），而是留待次月 15 日到达后自动发布，同时实时积分与榜单仍立即计入当场赛果；
  - [public.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/routes/public.js) 为书院排名与球队接口缓存引入北京时间日期键，确保跨入每月 15 日零点时无需重启即可自动更新月度折线节点。
- **历史排名折线图横轴按有数据区间自适应**：
  - [site-football.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-football.js) 自动裁切所选时间段内单支球队首尾无数据的空月份，横轴严格从该队最早有排名数据的月份延展至最新有数据月份，不再出现大段空白横轴；
  - 横轴年月标签升级为按有效月数与像素间距动态排布（首尾必显且相邻不重叠）。

---

## [v2.2.4] - 2026-12-27 · 修改与优化

### 书院排名放大「胜/平/负」最近赛果徽章、展开区左对齐与近 5 场左右切换、折线图按每月 15 日更新去蓝色面积并升级白底黑字全写日期浮动卡
- **放大「胜/平/负」最近赛果徽章 & 展开区近 5 场左右切换**：
  - 放大书院排名榜单主行「最近赛果」列中的 **胜 / 平 / 负 / 点胜 / 点负** 彩色徽章尺寸与字号，并适度拓宽列宽确保 5 枚徽章单行清爽排布；
  - 后端 `GET /api/public/teams/rankings` 与展开区「最近赛果」精确限定为最近 **5 场**已完赛计分比赛（按时间从左到右排列、最右侧为最新比赛），展开后的赛果详情卡片保持原有紧凑尺寸，当超出可视宽度时自动在「最近赛果」同行右侧显示 `‹` / `›` 左右平滑切换按钮，同时支持滑动浏览。
- **展开区整体左对齐与年份大按钮移至「历史排名」下方**：
  - 将「1年 / 2年 / 3年 / 全部年份」（英文：`1 Year / 2 Years / 3 Years / All Years`）快捷切换按钮移至 **「历史排名」** 标题正下方，升级为独立 **圆角矩形大按钮**；
  - 严格统一「最近赛果」标题、赛果卡片起点、「历史排名」标题与年份快捷切换按钮的左侧对齐基准线。
- **历史排名折线图按每月 15 日统一更新、去蓝色面积填充与白底黑字全写日期浮动卡**：
  - 后端月度快照引擎升级为默认按 **每月 15 日** 统一结算（15 日及之前完赛计入当月 15 日榜单，16 日及之后计入次月 15 日榜单），接口同步返回 `monthly_history.dates`（`YYYY-MM-15`）；
  - 删除折线图下方的淡蓝色面积填充，仅保留简洁清晰的蓝色折线与节点；横轴仍只显示年月（中文 `26.12` / 英文 `Jul 26`）；
  - 跟随指针浮动提示卡片改为 **白底黑字**，顶部日期采用完整全写格式：中文为 `2026.12.15 星期二`，英文为 `Thursday 15 January 2026`（星期 + 日期 + 月份全称 + 年份全称）。

---

## [v2.2.3] - 2026-12-27 · 修改与优化

### 精简后台赛事列表英文副行、升级历史排名折线图时间段切换/跟随指针浮动提示/自适应纯数字纵轴及中英文月度横轴格式
- **精简后台赛事列表展示**：移除后台「赛事管理」列表中赛事名称下方的英文名副行（仍可在编辑弹窗内完整维护赛事英文名供前台英文模式展示）。
- **全面升级书院排名页「历史排名」单队折线图交互与坐标轴**：
  - **时间段筛选**：每个球队展开卡片的「历史排名」区新增 **1年 / 2年 / 3年 / 全部年份**（英文：`1 Year / 2 Years / 3 Years / All Years`）快捷切换按钮；
  - **跟随鼠标指针浮动提示卡片**：取消原固定文本栏，改为鼠标悬停/点选月度节点时在指针旁流畅跟随显示浮动卡片（自上而下依次展示 **时间、名次、积分**，自动防边界裁切）；
  - **动态自适应纯数字纵轴**：纵轴范围严格依据选定时间段内该队的最高排名与最低排名自动缩放（例如区间内仅在 1～3 名浮动时纵轴仅显示 `1`、`2`、`3`），且中英文纵轴排名均采用纯数字并全面移除英文排名中的 `#` 符号；
  - **中英文横轴日期规范化**：中文模式采用 `26.12` 格式（表示 2026 年 12 月），英文模式采用 `Jul 26` 格式（月份三字母缩写 + 两位年份）。

---

## [v2.2.2] - 2026-12-27 · 修改与优化

### 书院排名展开卡片重构（右最新赛果卡 + 单队历史排名折线图）、球队详情页新增五项排名统计卡居中放大、全站统一标准中英文名称与本地 FIFA 格式规则 PDF
- **重构书院排名二级页（`#/teams/ranking`）展开结构与点击交互**：
  - **最近赛果卡片**：严格按时间先后从左到右排列（最右侧为最新已完赛场次，展开时自动滚动至右侧最新比赛），不包含未开始比赛；卡片底部「赛后」文案统一改为 **「积分」**；
  - **展开卡片分两栏（最近赛果 + 历史排名）**：删除页面底部多队合并走势图，改为在每支球队展开卡片下方独立展示仅属于该队的 **月度「历史排名」折线图**（悬停/点击月份可查看该队当月统一更新的排名与积分）；
  - 移除展开区右下方的「查看球队主页」「完整积分流水与算法说明」按钮及站内全部积分算法说明文案；
  - 交互精准分工：主行 **当且仅当点击球队名称** 时跳转至球队详情页，点击该行其余任意区域均展开或收起卡片。
- **球队详情页（`#/teams/:id`）排名与战绩卡片全面升级**：
  - 移除顶部横栏右侧的排名与积分挂件；
  - 书院足球队详情页新增独立一排 **5 项居中放大排名统计卡片**：**当前排名**（点击跳转书院排名榜）、**当前积分**（点击跳转书院排名榜）、**最高排名**、**最低排名**、**平均排名**（后端基于全部月度统一快照自动计算）；
  - 精简原有 6 张战绩卡片：去掉「荣誉数量」下方的「查看详情 →」小字（整卡点击仍直达历史荣誉页），去掉「进球 / 失球」后的净胜球标注；球队详情页全部统计卡片文字均采用居中放大排版并适配夜间与英文模式。
- **全站统一足协中英文标准名称**：
  - 全站前台、管理后台、默认矢量会徽/名称图、双语词典与数据库默认配置全面统一为：中文全称 **西安交通大学学生足球协会**、英文全称 **XJTU Students' Football Association**、英文简称 **XJTUFA**、中文简称 **交大足协 / 西交足协**（清理全部历史非标准写法 `西交大足协` 与 `Student Football`）。
- **本地生成仿 FIFA 排版格式的 `XJTUFA-SUM` 规则说明 PDF**：
  - 在项目根目录生成 3 页 A4 规范文档 `XJTUFA-SUM_书院足球队积分规则说明.pdf`，并配置 `.gitignore` 与打包脚本自动排除，仅供本地查阅打印，不会上传至公开仓库或部署包。

---

## [v2.2.1] - 2026-12-27 · 修改与优化

### 全新上线「交大足协书院排名」二级榜单页（可展开横向最近赛果卡片 + 按月统一更新排名走势折线图）并精简球队页/详情页排名卡片
- **精简并放大球队页右侧书院排名榜**：
  - 标题去掉 `（XCR）` 及下方小字标签，放大显示为 **「交大足协书院排名」**；
  - 移除榜单内各球队名称下方的副标题小字并放大球队名称；
  - 整张排行榜卡片升级为整块可点击入口，点击任意位置直接跳转至全新 **书院排名二级页面（`#/teams/ranking`）**。
- **全新书院排名二级榜单页（`#/teams/ranking`）与后端按月统一快照接口（`GET /api/public/teams/rankings`）**：
  - **纵向可展开球队列**：所有书院队按排名纵向排列，主行清晰横向呈现 **球队排名、队徽与名称、最近赛果、积分**；
  - **展开横向最近赛果卡片**：点击任意书院行即可展开该队最近计分赛果，卡片按时间横向排开，每张卡片自上而下依次展示 **赛事名称 → 比赛阶段与时间 → 对阵球队与比分（含点球）→ 赛后积分与单场正负值（含淘汰赛保护标识）**，点击卡片可直达比赛详情，并附直达球队主页与完整 `XJTUFA-SUM` 积分流水的入口；
  - **按月统一更新的交互式排名走势折线图**：后端从最早计分月份至最新计分月份按自然月生成统一更新快照（所有活跃书院队每月同步结算排名与积分），前台零依赖矢量 SVG 折线图默认按 **排名走势（#1 居顶）** 展示并支持一键切换 **按积分走势**，支持鼠标悬停/点击任意月份查看当月全校书院统一快照，点击图例可高亮聚焦单支书院队轨迹。
- **球队详情页右侧排名卡片极简优化**：
  - 仅保留 **排名** 与 **积分** 两项核心数字，移除多余标题与说明文字，点击卡片直接跳转至书院排名二级榜单页（完整遵守全局“从哪来回哪去”返回栈逻辑）；全面适配中英文双语与夜间模式。

---

## [v2.2.0] - 2026-12-27 · 新增功能

### 全新上线「交大足协书院排名（XCR）」与基于 FIFA 规则校园化改造的「XJTUFA-SUM」实力积分引擎
- **全新后端 `XJTUFA-SUM` 实时实力积分算法（[football-stats.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/src/utils/football-stats.js)）**：
  - 借鉴 FIFA/Coca-Cola 男子世界排名 SUM 算法并深度适配高校书院足球特性，面向全校 **书院足球队** 建立纯赛果驱动的客观战力体系（老乡杯与女足赛事不计入 XCR，历史荣誉与历史成绩完整保留早年存档）；
  - **统一冷启动与核心公式**：所有书院队自首场完整正式比赛统一以 `1200.0` 起步，按时间顺序逐场实时演进 `P = P赛前 + I × G × (W - We)`，校园化分差常数采用 `400`；
  - **分级赛事权重 `I`**：春/秋联赛（小组赛 `30` / 1/8与1/4决赛 `40` / 半决赛与三四名 `45` / 总决赛 `50`）、新生杯（小组赛 `15` / 淘汰赛 `20` / 总决赛 `25`，50% 权重）、其他赛事（常规 `10` / 淘汰 `15`）；
  - **FIFA 点球规则 & 4 球封顶净胜球系数 `G`**：常规胜/平/负对应 `1.0 / 0.5 / 0`，点球大战胜方 `0.75`、负方 `0.50`；常规分胜负按净胜球乘以 `G`（1球 `1.00` / 2球 `1.20` / 3球 `1.35` / 4球及以上封顶 `1.45`），既反映强弱差距又杜绝刷分；
  - **FIFA 淘汰赛保护 & 跨学年 25% 换血回归**：春/秋联赛与新生杯淘汰赛阶段若 `W - We < 0` 则本场扣 `0` 分（保护晋级强队）；每进入新学年自动执行 `25%` 向 `1200` 的软回归 `1200 + 0.75 × (P - 1200)`，精准贴合高校本科四年换血周期。
- **全面升级「交大足协书院排名（XCR）」排行榜与积分详情页**：
  - 球队页右侧排行榜更名为 **交大足协书院排名（XCR）**（英文：`XJTUFA College Ranking (XCR)`），并展示 `XJTUFA-SUM` 标识、计分场次与本学年净变动；
  - 书院详情页展示 XCR 实时位次与积分（老乡杯球队自动隐藏该卡片）；
  - 全新升级积分详情页（`#/teams/:id/ranking`）：完整展示 `XJTUFA-SUM` 四大规则卡片、当前积分与历史峰值，并提供 **「逐场积分流水」**（清晰呈现每场对手赛前分、预期胜率 `We`、权重 `I×G`、保护标记与跨学年换血回归节点）与 **「按赛事汇总」** 双视图切换，中英文双语与夜间模式全面适配。

---

## [v2.1.3] - 2026-12-26 · 修改与优化

### 球队与赛事自定义英文名及英文模式自动展示、比赛录入阶段智能联动轮次选择、英文名次/分类缺陷修复与裁判员五卡放大居中
- **支持球队与赛事自定义英文名，英文模式全站自动展示**：
  - 数据库无损迁移新增 `teams.name_en` 与 `archives.title_en` 字段（兼容存量历史数据库，无需重建）；
  - 后台 **球队编辑弹窗** 新增「球队英文名」输入框、**赛事编辑弹窗** 新增「赛事英文名」输入框，列表同步展示已填写的英文名并支持英文关键词检索；
  - 公开接口 `/api/public/site` 与 `/api/public/home` 下发精简中英文名称映射表 `i18n_names`（含球队与赛事），切换到英文模式（EN）时全站导航卡片、积分榜、赛程、淘汰赛对阵图、榜单、荣誉、返回按钮及详情页自动替换为对应英文名，未填写的实体仍安全保留原中文名称。
- **后台比赛录入阶段智能联动下拉菜单**：
  - 在赛事「赛程与球队」弹窗中，当比赛阶段选择 **「小组赛」** 时，原自由文本轮次栏位升级为 **「组别」**（自动优先汇总本届已分组别并补全 A–H 组，选定主客队时智能匹配其所属组别）与 **「轮次」**（第 1–14 轮及补赛）两个联动下拉菜单，自动组合保存为「某组第 N 轮」并在编辑历史比赛时无损回填；
  - 当比赛阶段选择 **「淘汰赛」** 时，轮次自动切换为根据本届赛事已配置的淘汰赛赛制（单败 / 双败、4 / 8 / 16 强、是否含三四名决赛）动态生成的 **「淘汰赛轮次」** 下拉菜单（如 `1/8 决赛`、`1/4 决赛`、`半决赛`、`三四名决赛`、`总决赛` 或双败胜/败者组轮次），同时兼容并保留历史自定义轮次；
  - 同步补全英文模式下小组赛与淘汰赛轮次（如 `Group A · Matchday 1`、`Quarter-Finals`、`Winners SF` 等）翻译。
- **修复英文模式最终名次与资料下载分类翻译缺陷**：
  - 修复赛事详情页「球队名次」及球队历史成绩在英文模式下自第四名起错误显示为 `#四`、`#五` 等混合乱码的问题，改为标准英文序数词（`4th`、`5th`、`10th`、`11th`、`21st` 等）；
  - 修复资料下载页面分类「宣传与其他」在英文模式下未翻译的缺陷（补全为 `Media & Other`），并同步补全下载次数、附件数、提取码、场地及点球大战等英文文案。
- **裁判员详情页五卡放大居中与英文模式同步**：
  - 移除裁判员详情页「总执裁」卡片下方的「已完赛」辅助小字；
  - 升级裁判员横排 5 项核心统计卡片（总执裁、主裁判、助理裁判、第四官员、执裁赛事）为 5 列对称居中布局，放大数字与标签字号并优化移动端自适应排布，英文模式完整同步翻译（含执裁场次、多职务组合与参与赛事名称）。

---

## [v2.1.2] - 2026-12-26 · 修改与优化

### 球员汉语拼音排序与退役球员勾选显隐、精简红牌停赛与积分/淘汰赛标注、去除冠亚季军图形、球队积分榜金银铜 1/2/3 与英文版布局冲突修复
- **球员页面按汉语拼音首字母排序 & 退役球员默认隐藏**：
  - `GET /api/public/players` 与前台球员列表全面切换为按姓名汉语拼音首字母（A–Z）升序排列；
  - 球员列表默认隐藏退役球员，工具栏新增 **「显示退役球员」** 勾选框按需展开；右侧 **生涯进球榜** 始终保留全部现役与退役球员的历史进球数据不受影响。
- **停赛榜单仅显示红牌停赛并精简赛事卡片冗余标注**：
  - 前后台进行中赛事的停赛模块改为仅展示 **红牌停赛**（含直接红牌与双黄变一红），移除黄牌预警板块及右上角规则标注；
  - 去掉小组赛积分榜图例「确认晋级」后面的括号说明（`（前 N 名）`）；
  - 去掉淘汰赛赛程图右上方的赛制与强数标记；
  - 精简裁判员详情页：移除顶部「在任」右侧重复的累计执裁徽标，以及「主裁出牌统计」「执裁记录」右上角的辅助说明小字。
- **去除全部冠亚季军前置图形 & 球队积分排行榜金/银/铜数字 1/2/3**：
  - 全面移除赛事结果、球队名次、球队历史成绩与球队历史荣誉页中冠、亚、季军文字前的奖牌图形；
  - 球队积分排行榜前 3 名改为清晰的纯数字 **1、2、3**，分别采用金、银、铜渐变底色区分（同时移除标题前图标）。
- **修复英文模式（EN）元素重叠与样式冲突**：
  - 在 `public/css/site.css` 中修复英文长文案在主导航与搜索框、左侧球队名次固定宽度（`width: 74px` 改为自适应 `min-width`）、赛事卡片双角标、球队排名指标卡、赛程三栏头部、历史成绩行与积分榜表头中的挤压/重叠问题；
  - 补全 `public/js/site-i18n.js` 中英文映射与动态文本监听（`characterData: true`），并严格保护球员与球队姓名节点不被误译。

---

## [v2.1.1] - 2026-12-26 · 修改与优化

### 裁判员照片展示与档案页精细化、修复裁判页完赛误标「未赛」、全站隐私数据全面清除与后台标题列左对齐
- **裁判员列表展示照片与档案页精细化**：
  - `GET /api/public/referees` 同步返回裁判员照片，裁判员一级页面（`#/referees`）新增裁判员竖版照片展示（配合姓名、级别与在任/离任状态）；
  - 精细化升级裁判员二级详情页（`#/referees/:id`）：新增 5 项执裁核心数据卡片（总执裁含已完赛/待执裁明细、主裁判、助理裁判含一助/二助明细、第四官员、执裁赛事届数）、**主裁出牌统计**（黄牌 / 双黄变一红 / 直接红牌 / 场均出牌）以及 **历届参与赛事** 卡片直达入口。
- **修复裁判员详情页已完赛比赛误显「未赛」缺陷 & 优化执裁记录卡片**：
  - 修复 `renderRefereeDetailPage` 调用 `renderMatchCard` 时误启用球队胜负徽标导致完赛场次显示「未赛」的问题；
  - 执裁记录严格按比赛时间由近及远上下排列（不按职务分组），并在每场比赛卡片左上角直接标注本场担任职务（主裁判 / 第一助理裁判 / 第二助理裁判 / 第四官员），超过 8 场支持「查看更多」渐进展开。
- **全站公开接口与前台隐私全面清除与加固**：
  - 前台球员详情页、参赛球队名单页与球员搜索框全面移除球员 **学号** 与 **所属班级** 展示；
  - 后端所有 `/api/public/*` 接口（`players`、`players/:id`、`teams/:id`、`archives/:id`、`referees`、`referees/:id`、`search`）严格剥离球员学号、班级及球队官员/裁判员学号与联系方式，并移除按学号/班级进行的公开检索条件，防止隐私探测；
  - `/api/public/site` 与 `/api/public/home` 自动过滤后台内部配置项（如自动备份配置、后台导航标签与内部迁移标记），彻底消除内部设置泄露风险。
- **后台标题列与赛事名称列排版微调**：
  - 新增 `.admin-cell-left` 单元格样式，将后台全部涉及标题的列（新闻标题、通知标题、资料名称）及赛事管理中的 **「赛事名称」** 列调整为 **表头居中、下方内容左对齐**，其余列继续保持整体居中。

---

## [v2.1.0] - 2026-12-26 · 新增功能

### 官网「裁判员」独立栏位、全局照片交互裁剪器、战报图极简美化、未引用图片预览与后台全表居中规范
- **官网新增「裁判员」主导航栏位（`#/referees` 与 `#/referees/:id`）**：
  - 主导航与移动端抽屉菜单在「球员」右侧、「资料下载」左侧新增 **「裁判员」** 一级栏位；
  - 新增公开接口 `GET /api/public/referees`、`GET /api/public/referees/:id` 及分享路由 `/share/referees/:id`（严格隐藏学号与联系方式等隐私字段），并纳入全站跨板块搜索；
  - 裁判员一级列表页精简仅展示 **姓名、裁判级别与在任/离任状态**（支持按状态、级别与关键词无闪烁筛选），点击进入二级档案页可查看裁判员照片、执裁场次统计及历史执裁赛程记录（遵循全局历史返回栈）。
- **全局交互式照片裁剪器（`public/js/cropper.js`）**：
  - 零外部依赖、严格遵循 CSP、兼容桌面鼠标与移动触屏；
  - 统一接入管理后台全部图片/照片上传入口（球员照片、裁判员照片、球队官员照片、球队队徽、新闻/赛事封面、赛事图集、站点品牌标识、页首扩展标识、协会标识与富文本正文插图）；
  - 按上传场景自动匹配默认裁剪比例（如人像 `3:4`、队徽/会徽/二维码 `1:1`、封面 `16:9`、图集/插图自由比例），支持实时切换 `自由 / 1:1 / 3:4 / 4:3 / 16:9`、八方向手柄拖拽缩放、实时选区像素读数、重置选区与「直接上传原图」快捷跳过。
- **赛果战报图极简高级视觉重设计（`public/js/poster.js`）**：
  - 移除冗余卡片边框与杂乱装饰，采用深交大蓝层次渐变 + 中央柔光 + 极淡球场中圈底纹的无边框杂志风排版；
  - 保留超大比分、主客队队徽、自动换行队名、时间场地单行、对称双栏自动换行完整进球名单与底部极简协会水印。
- **历史交锋精简与前后台裁判组顺序/称呼规范**：
  - 删除比赛详情页「历史交锋」顶部的「总进球」统计；
  - 前后台所有裁判组展示与指派界面均严格按照 **主裁判 → 第一助理裁判 → 第二助理裁判 → 第四官员** 顺序排列；空间充足处（比赛指派弹窗、比赛详情裁判组卡片、裁判员档案）统一显示「第四官员」全称，表格紧凑表头等空间受限处保留「四官」简称；比赛详情裁判组卡片支持直接点击跳转至对应裁判员档案。
- **后台全部表格统一居中 & 未引用图片预览与详情查看**：
  - 在 `public/css/admin.css` 统一将后台所有 `.admin-table` 表头、单元格及内嵌图文/按钮元素居中对齐；
  - 升级后台「媒体空间统计与孤立文件清理」清单：新增未引用图片缩略图列，点击缩略图或「查看详情」可打开高清晰度预览详情弹窗（透明棋盘底纹、原图预览、自动读取图片分辨率 `宽 × 高 px`、文件体积/格式/路径/修改时间、上下切换浏览、复制路径、新窗口打开与一键清理）。

---

## [v2.0.1] - 2026-12-26 · 修改与优化

### 比赛详情页分栏与裁判组独立视图、原生 Excel (.xlsx) 球员模板与照片导入、赛果战报长名换行、赛程日历零闪烁、微信/QQ 分享卡片与移动端页首单行优化
- **历史交锋（H2H）与纪律停赛预警按赛事状态条件展示**：
  - 比赛详情页的「历史交锋」分栏改为仅在比赛未开始且所属赛事未结束时展示，比赛或赛事结束后自动隐藏；
  - 前台赛事详情页与后台赛程管理中的「纪律停赛与黄牌预警」改为仅在「进行中」的赛事展示，「已结束」的赛事自动隐藏。
- **删除球员生涯荣誉卡与赛果战报图长名自动换行排版**：
  - 移除球员详情页「生成生涯卡」入口及 `openPlayerCardPoster` 模块，保持界面聚焦；
  - 重构 `public/js/poster.js` 赛果战报图排版算法：球队名称与全部进球队员姓名均支持自动多行换行与画布高度动态延展，彻底杜绝超长姓名被省略号截断，确保完整显示每一位进球球员姓名。
- **赛程日历零闪烁局部更新**：
  - 重构 `#/calendar` 赛程日历页渲染架构，保留页头与筛选工具栏壳层不变，同月内点选日期 0ms 本地筛选、切换月份/场地/状态时仅无感刷新日历网格与赛程列表，彻底消除切屏闪烁。
- **裁判组独立分栏、「四官」简称与比赛详情页单行横滑分栏**：
  - 将前后台「第四官员」统一简称为「四官」；
  - 删除比赛详情页顶部信息栏中的小字裁判组文本，在比赛详情页新增独立的 **「裁判组」** 分栏，卡片化展示每位执裁裁判的照片、职务（主裁判 / 助理裁判 / 四官）、姓名与裁判等级；
  - 比赛详情页全部功能分栏（赛况 / 首发阵容 / 裁判组 / 历史交锋）改为单行横向排列，手机端窄屏支持平滑左右拖动浏览。
- **原生 Excel（`.xlsx`）球员批量导入模板与单元格照片提取**：
  - 新增 `src/utils/player-import-xlsx.js` 与 `POST /api/admin/players/parse-xlsx`，模板下载升级为原生 `.xlsx`（`xjtufa-players-template.xlsx`）：「学号」与「球衣号码」列强制设置为 Excel 文本格式（`@` / `numFmtId="49"`）防止科学计数法失真；新增「照片」列；「生涯状态」（现役/退役）与「足球特长生」（否/是）内置 Excel 原生下拉列表校验；删除「个人简介」列；
  - 上传 `.xlsx` 时自动提取标准 Excel 锚定图、WPS 嵌入式 `DISPIMG` 及 Excel 365 单元格内照片并直接入库展示缩略图预览。
- **修复微信 / QQ 分享链接自动生成卡片预览**：
  - 升级 `src/routes/share.js` 与 `src/server.js`：移除干扰爬虫的 `<meta http-equiv="refresh">`，补齐 QQ 必需的 Schema.org `<meta itemprop="name|description|image">` 与标准 Open Graph 标签；
  - 新增 `400×400` 交大蓝位图兜底徽标 `public/assets/share-default.png`，确保所有 `/share/*` 与首页均输出绝对 HTTPS 位图 URL（绝不使用被微信/QQ 拒收的 `.svg`），并在 `<body>` 首部注入 `400×400` 离屏首图供微信抓取器识别；同时修复球队详情页分享按钮绑定。
- **手机端首页页首单行紧凑排版**：
  - 优化 `@media (max-width: 760px)` 及小屏断点样式，等比缩小会徽、文字标识与右侧扩展标识并强制单行对齐，电脑端尺寸与排版保持完全不变。

---

## [v2.0.0] - 2026-12-26 · 重要新功能

### 历史交锋（H2H）、高清战报与生涯卡生成、跨赛事比赛日历（.ics）、红黄牌停赛预警与裁判系统、CSV 批量导入球员、Open Graph 分享预览、定时自动备份与媒体空间清理
- **比赛「历史交锋（H2H）」与近期状态**：
  - `GET /api/public/matches/:id` 自动计算两支球队跨历届赛事的全部直接交手胜/平/负战绩、总进球统计及双方各自近 5 场状态走势；
  - 前台比赛详情页升级为 **「赛况」「首发阵容」「历史交锋」** 三栏位切换，支持走势徽章直达历史场次与交手比例可视化。
- **一键生成「赛果战报图」与「球员生涯荣誉卡」**：
  - 新增纯客户端 Canvas 海报引擎 `public/js/poster.js`（零外部依赖、严格遵循 CSP），前台比赛详情页与后台赛程表支持一键合成 `1080×1440` 高清 **赛果战报图 / 赛事预告海报**；
  - 球员详情页支持一键合成 `1080×1350` 交大蓝荣誉金 **球员生涯荣誉卡**，预览弹窗支持一键下载 PNG。
- **跨赛事「赛程日历」与 `.ics` 一键导入手机日历**：
  - 新增 `GET /api/public/calendar` 与 `GET /api/public/matches/:id/calendar.ics`（RFC 5545 标准 UTC 时间戳）；
  - 前台新增 `#/calendar` 赛程日历页（从首页赛程速览与赛事页直达），提供月历网格点选、校区场地筛选、完赛状态切换及未赛场次一键导出 `.ics` 导入手机日历。
- **红黄牌停赛自动预警与裁判员执裁系统**：
  - `archives` 表无损新增 `yellow_suspend_threshold`（默认累计 2 黄停赛 1 场，0 为关闭），自动按时间顺序演算红牌/双黄变一红及累计黄牌停赛，并在前台赛事页与后台赛程管理顶部实时展示 **「下轮停赛名单」** 与 **「黄牌预警名单」**；
  - 新增 `referees` 裁判员数据表及后台 **「裁判员管理」** 模块（高级/中级/赛务管理员可用），自动统计主裁/边裁/第四官员及总执裁场次；比赛弹窗支持指派裁判组，前台比赛详情页同步展示执裁名单。
- **Excel / CSV 批量导入球员名单**：
  - 新增 `GET /api/admin/players/import-template`（UTF-8 BOM Excel 标准模板）与 `POST /api/admin/players/batch-import`；
  - 后台球员管理新增 **「批量导入 CSV」** 弹窗，支持上传 `.csv`（自动兼容 UTF-8 与 GBK/GB18030 中文编码）或直接从 Excel 复制单元格粘贴，支持实时预览、自动匹配书院队与多支老乡杯队及按学号/姓名去重策略。
- **微信 / QQ 分享卡片预览优化（Open Graph）**：
  - 新增 `src/routes/share.js`（`/share/news|notices|archives|matches|teams|players/:id`）与 CSP 安全跳转脚本 `public/js/share-redirect.js`，为微信/QQ 等抓取器输出独立标题、摘要与封面图 `og:*` Meta，浏览器访问瞬间无感跳转对应前台页面；前后台分享按钮同步升级为复制 `/share/*` 链接。
- **定时自动备份与媒体空间孤立文件清理**：
  - `src/utils/backup.js` 新增服务器定时自动本地快照调度器（`data/auto-backups/`，支持自定义周期天数、保留份数、立即快照、下载与删除）；
  - 新增 `src/utils/media-cleanup.js` 与 `GET /api/admin/system/media/scan`、`POST /api/admin/system/media/cleanup`，全表扫描识别未引用上传图片与附件并支持一键安全释放磁盘空间。
- **全站双语翻译、夜间模式与 `README.md` 全面更新**：
  - 补全 [site-i18n.js](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/public/js/site-i18n.js) 英文词典及动态模板（覆盖首发阵容、H2H、赛程日历、停赛预警、裁判组、战报/生涯卡等）；
  - 完善夜间模式对所有新增卡片与球队/球员姓名的深色高对比度适配；全面重写 [README.md](file:///C:/Users/Rinka/.gemini/antigravity/scratch/xjtu-fa-website/README.md) 同步至 `v2.0.0`。

---

## [v1.6.1] - 2026-12-26 · 修改与优化

### 后台登录用户名忽略大小写、管理员账号新增中文「所有人」字段与居中排版及资料下载「发布部门」统一
- **后台登录用户名忽略大小写验证**：
  - `POST /api/auth/login` 改为不区分大小写匹配用户名（优先精确匹配并保留原用户名显示）；
  - 新增/编辑管理员账号接口同步按不区分大小写校验用户名重名，避免大小写变体冲突。
- **管理员账号新增「所有人」字段与「用户名」居中对齐**：
  - `users` 表无损新增 `owner_name` 字段，支持输入中文姓名用于账号实名管理，后台账号列表新增居中的 **「所有人」** 列并在新增/编辑账号弹窗中支持填写修改；
  - 后台管理员账号列表的 **「用户名」** 表头及其下属单元格同步改为居中对齐。
- **资料下载「分类」「发布部门」居中并完善发布部门选择**：
  - 后台「资料下载管理」列表的 **「分类」** 与 **「发布部门」**（原「发布人」更名）表头及数据列改为居中对齐；
  - 新增/编辑资料弹窗同步补全「发布部门」下拉选择与快捷新增功能（并在顶部栏新增「发布部门管理」入口），后端 `POST /api/admin/resources` 与 `PUT /api/admin/resources/:id` 同步保存并更新 `author_name`。

---

## [v1.6.0] - 2026-12-26 · 新增功能

### 管理员账号系统全面革新（唯一 ID 永久绑定、三级权限体系重构、日志归属绑定与历史迁移）及赛程场地预设选择器
- **管理员账号唯一 ID 系统（永久绑定）**：
  - 彻底取消「显示名称」字段及其前后台全部相关元素（侧边栏、欢迎提示、账号列表与编辑弹窗、工作台与操作日志页面）；
  - 新增 `users.account_uid`（唯一索引）与 `audit_logs.account_uid` 字段，实现 **账号 ↔ 唯一 ID 一对一永久绑定**；
  - 新增管理员账号时不设置唯一 ID；新账号 **首次登录后台** 以及 **现有尚未绑定 ID 的管理员账号** 将自动弹出不可跳过的「设置永久唯一 ID」绑定弹窗（`POST /api/auth/account-uid`），提供一次自助填写机会，**一经提交永久不可更改**（重复占用返回 `409`，二次修改返回 `403`，高级管理员编辑弹窗仅只读展示）；
  - 更改用户名不影响唯一 ID，也不影响日志归属：操作日志查询（`GET /api/admin/system/logs`、`GET /api/admin/dashboard`）与每账号 1000 条自动清理均严格通过 `user_id` 关联账号实时信息，并按账号维度的 `uid:<id>` 进行筛选与清空。
- **三级权限体系重构（权限范围不变）**：
  - 权限等级自高至低正式更名为：**高级管理员**（原超级管理员，`superadmin`）、**中级管理员**（原普通干事，`admin`）、**赛务管理员**（原赛事管理，`match_admin`），各等级后台权限范围保持不变；
  - 管理员账号列表排版优化：新增居中「唯一 ID」列，原「角色」列更名为 **「权限」**，并将 **「所属部门」「权限」「状态」「最近登录」「操作」** 及下属元素全部调整为居中对齐。
- **既有历史日志一次性自动迁移**：
  - 在 `src/db/schema.js` 中新增一次性幂等迁移（`migrated_audit_logs_rinka1019_v400`），服务启动时自动将既有全部操作日志统一归属至用户名为 `Rinka1019` 的管理员账号下；该管理员首次绑定永久唯一 ID 后，全部历史日志同步补全其唯一 ID。
- **比赛赛程场地预设下拉选择器**：
  - 后台新增/编辑比赛赛程弹窗中的「场地」输入栏升级为下拉选择框，预设 **「兴庆校区-东南足球场」「兴庆校区-西南足球场」「创新港校区-1号巨构东侧足球场」** 及 **「其他」** 四个选项；选择「其他」时展开手动输入框填写自定义场地名称，编辑历史非预设场地比赛时自动回显至「其他」输入框。

---

## [v1.5.2] - 2026-12-25 · 修改与优化

### 操作日志扩容至每账号 1000 条、支持按账号/类型筛选与超管删除，新闻作者与公告发布部门列居中
- **操作日志扩容与多维筛选**：
  - `src/db/database.js` 升级日志存储机制为 **每个账号独立保留最近 1000 条操作日志**（超出自动清理该账号最早记录），并新增 `idx_audit_username_id` 联合索引保证查询与清理性能；
  - `GET /api/admin/system/logs` 支持按 **操作账号** 与 **操作类型** 联合筛选及分页浏览，后台「操作留痕日志」同步升级双筛选下拉框与翻页条。
- **仅超级管理员拥有删除日志权限**：
  - 新增 `DELETE /api/admin/system/logs/:id` 与 `DELETE /api/admin/system/logs` 接口（严格校验 `requireSuperAdmin`，普通干事与赛事管理账号均被拒绝 `403`）；
  - 后台日志界面支持超管单条删除、勾选批量删除与清空当前筛选日志。
- **后台新闻与公告列居中补齐**：
  - 后台「新闻动态与轮播」的 **「作者」** 列与「通知公告管理」的 **「发布部门」** 列及其下属元素均调整为居中对齐。

---

## [v1.5.1] - 2026-12-25 · 修改与优化

### 赛况时间轴同人同时间合并上对齐、后台表格居中统一与前后台精简清理
- **赛况时间轴同人同时间行为合并**：
  - 前后台赛况时间轴在相同时间节点自动合并同一名球员的多个行为于同一个事件框内，左侧仅保留一个号码和姓名并与右侧首条动作图标 **上对齐**；后台合并卡片内每条动作均保留独立删除按钮，便于单条纠错。
- **后台表格列全量居中规范**：
  - 后台全部列表（新闻动态、通知公告、资料下载、赛事、球队、球员、赛程、管理员账号）的 **「操作」** 表头与按钮组统一居中对齐；
  - 通知公告管理的 **「分类」「状态」「发布日期」「浏览」** 与新闻动态和轮播的 **「封面」「分类」「首页滚动」「状态」「发布日期」「浏览」** 表头与内容全部改为居中对齐。
- **新闻「作者」与公告「发布部门」称呼统一**：
  - 前后台新闻动态的「编辑」「发布人」统一改为 **「作者」**（含「作者管理」弹窗）；
  - 前后台通知公告的「发布人」统一改为 **「发布部门」**（含「发布部门管理」弹窗）。
- **前后台重复按钮合并与冗余说明精简**：
  - 合并后台参赛球队卡片头部与内部的重复「添加球队官员」按钮；去掉比赛详情页与来源赛事重复的「查看所属赛事」按钮及球队积分详情页重复的「查看全部球队」按钮；
  - 清理前后台多处冗余提示语、重复徽章及面向普通访客的后台操作说明。

---

## [v1.5.0] - 2026-12-25 · 新增功能

### 新增比赛「首发阵容」与球员「出场 / 首发」统计、统一更名为「赛况」及后台表格居中规范
- **新增比赛首发阵容管理与前台展示**：
  - 新增 `match_lineups` 数据表及 `PUT /api/admin/matches/:id/lineups` 接口，支持无损自动建表，并在创建/编辑赛程接口同步支持首发写入；
  - 后台赛程列表与新增/编辑比赛弹窗均新增 **「填写首发」** 按钮，可双栏批量勾选参赛球员，每支球队严格上限 **11 人**；
  - 前台比赛详情页升级为 **「赛况」** 与 **「首发阵容」** 双栏位切换展示，全站前后台所有「赛中事件」统一更名为 **「赛况」**。
- **新增球员「出场 / 首发」生涯及单届赛事统计**：
  - 后端基于已完赛场次自动计算每名球员的 **首发次数**（进入首发阵容）与 **出场次数**（首发或替补登场，单场自动去重）；
  - 后台「球员管理」新增 **「出场 / 首发」** 统计列；前台「球员详情页」顶部统计卡片以 **「出场 / 首发」** 替换原「注册参赛届数」；球员详情页下方 **「参赛记录」** 逐届显示该球员当届赛事的「出场 X / 首发 Y」次数。
- **赛事详情榜单精简与后台表格居中规范**：
  - 去掉赛事详情页「本届赛事数据榜」各榜单卡片右上角的「全部榜单 →」按钮；
  - 后台「赛事列表」的「学年」「状态」、「赛事赛程」的「主队 vs 客队」「比分 / 状态」「赛况」、「球队管理」的「队徽」「荣誉数」「历史战绩」（原「完赛战绩」改名）「进/失球」「球员数」，以及「球员管理」的「照片」「生涯状态」「所属球队」「出场 / 首发」「进球 / 助攻」「荣誉数」表头与数据列全部改为 **居中对齐**。

---

## [v1.4.10] - 2026-12-25 · 修改与优化

### 时间轴上对齐、前后台赛程场序倒序统一与全站文案/图标精修
- **时间轴上对齐与元信息精简**：
  - 前后台赛中事件时间轴同一时间节点改为 **上对齐**（`align-items: start`），最上方事件卡片与时间轴标签顶端对齐；
  - 去掉比赛详情/时间轴页「比赛时间」「比赛场地」「备注」以及所有「赛事名称」标签前面的装饰图形。
- **赛程命名统一与按场序号倒序排序**：
  - 前后台所有「赛程与赛果」统一更名为 **「赛程」**，并去掉赛事详情页「赛程」标题后方的「共 X 场」统计字样；
  - 前台赛事详情页、全部赛程二级页及后台赛事赛程列表（含淘汰赛、各小组赛与联赛/其他比赛分组）统一改为 **按场序号倒序排列（场序号大的排在上方）**，无场序号时按比赛时间倒序兜底。
- **赛事数据榜跳转交互与淘汰赛「三四名决赛」样式统一**：
  - 赛事详情页「本届赛事数据榜」恢复整卡点击直达对应二级完整榜单页，进入完整榜单页后再逐项点击三角展开查看进球/红黄牌场次明细；
  - 淘汰赛赛程图中的 **「三四名决赛」** 改为与上方「半决赛」「总决赛」完全一致的常规标注与卡片样式，去掉特殊铜色与奖牌符号。
- **其余界面精简**：
  - 去掉首页「赛程速览」前面的足球符号；
  - 去掉球员详情页生涯「黄牌 / 红牌」卡片数字前的红黄牌符号，并将字号与左侧其余统计卡片统一对齐；
  - 去掉后台录入比赛弹窗中「比赛状态」下拉选项后面的括号说明文字；
  - 去掉后台赛程管理中「淘汰赛」「小组赛」「联赛 / 其他比赛」分组标题前面的装饰图形。

---

## [v1.4.9] - 2026-12-25 · 修改与优化

### 修复服务端启动报变量重复声明错误
- 修复 `src/utils/football-stats.js` 的 `getArchiveCompetitionData()` 中 `const matchById` 重复声明导致的 Node.js 启动语法错误（`SyntaxError: Identifier 'matchById' has already been declared`），解决 Altare 部署启动时出现 `Reconciliation failed: Server exited before startup completed.` 的问题。

---

## [v1.4.8] - 2026-12-25 · 修改与优化

### 赛事榜单可展开场次明细、球员荣誉分类时间轴统计与全站视觉精简
- **赛事射手榜与红黄牌榜新增逐项展开场次明细**：
  - 赛事详情页及二级完整榜单页中的 **射手榜**、**球员红黄牌榜** 与 **球队红黄牌榜** 均支持点击每条排名直接展开/收起，查看对应进球场次与分钟（含点球标记）或被出示黄牌/红牌/双黄变一红的具体场次与球员明细，点击场次可直接跳转至该场比赛时间轴；
  - 展开与收起仅使用简洁正反三角形指示，不添加冗余提示文字。
- **球员荣誉记录升级为「团队荣誉 / 个人荣誉」分栏并按时间顺序统计**：
  - 后端自动绑定团队冠亚季军荣誉与个人金靴奖/FMVP荣誉并携带赛事日期，按时间顺序（由早到晚）分别归类统计展示 **团队荣誉** 与 **个人荣誉**，并移除所有球队与球员荣誉记录条目之前的装饰小符号。
- **时间轴「进球 / 乌龙」替换为经典足球图形**：
  - 前后台比赛时间轴及图例中的 **进球**（绿色）与 **乌龙**（灰色）事件图标统一替换为经典黑白五边形结构的足球图形并按事件类型随色变化，点球破门与失点球内嵌足球同步统一造型。
- **全站界面标题去装饰符号与精简优化**：
  - 去掉赛事详情页全部子栏目标题（球队名次、小组赛积分榜、淘汰赛赛程图及各分区、赛程与赛果、本届赛事数据榜、射手榜、助攻榜、球员/球队红黄牌榜、参赛球队及二级页子标题）、球员页「生涯进球榜」与三个子栏目（荣誉记录、进球记录、参赛记录）、球队详情页子栏目（历史成绩、近期比赛、所属球员）及球队赛事积分详情页两个子栏目标题前面的符号；
  - 去掉球队历史荣誉详情页的「共 X 项荣誉」标签与球队赛事积分详情页的「实力积分详情」标签；
  - 去掉首页「加入我们」区块标题上方重复的绿色小徽章并放大区块主标题字号。

---

## [v1.4.7] - 2026-12-25 · 修改与优化

### 彻底消除协会名称图加载时由黑跳白及夜间模式首屏闪烁
- **后台采样背景图亮度并持久化入库**：后台「协会与站点设置」在上传或保存页首背景图时，同步采样背景图左侧品牌区平均亮度并写入数据库（`header_bg_dark` 与 `header_bg_dark_key`），且实时更新判定状态标签。
- **服务端首字节直出反白状态与背景图预加载**：`src/server.js` 在首字节 HTML 渲染时优先依据已校验的背景图亮度状态直接输出 `header-is-dark` 并预加载页首背景图，免去等待前端二次切换；对于升级前已上传但尚未重新保存的旧背景图，自动平滑隐藏待定帧直至亮度采样完成后直接以目标颜色淡入，彻底避免「先黑后白」跳变。
- **新增 `<head>` 同步预引导脚本（`early-boot.js`）**：严格遵循 `script-src 'self'` 策略，在页面首次绘制前同步恢复夜间模式（`data-theme`）与本地缓存的页首反色状态，实现二次访问 0ms 零闪变。

---

## [v1.4.6] - 2026-12-25 · 修改与优化

### 全站加载速度与网络缓存专项优化
- **静态资源强缓存与 Cloudflare 边缘命中**：
  - 保留 HTML 入口页面 `no-store` 策略（确保版本更新零延迟生效），同时为所有带 `?v=` 版本查询参数的 `.css`/`.js` 静态脚本样式及带随机哈希文件名的 `/uploads/images/*` 上传图片启用 `public, max-age=31536000, immutable` 强缓存（同时覆盖浏览器本地缓存与 Cloudflare CDN 边缘缓存），大幅减少跨国回源次数；
  - 服务端将 `index.html` / `admin.html` 模板常驻内存并基于数据库版本号缓存实时品牌注入结果，免去每次请求的同步磁盘读取。
- **消除首屏串行瀑布流与服务端计算开销**：
  - 服务端在首页 HTML `<head>` 中自动注入 `/api/public/home` 与首张焦点轮播图的 `<link rel="preload">` 并行预加载提示，配合脚本 `defer` 属性实现首屏数据、脚本与主图同步并行拉取；
  - 新增基于数据库写入版本号（`dataVersion`）的公开只读接口内存缓存（覆盖首页聚合、站点配置、赛事详情、比赛详情、球队/球员列表与档案，后台任意修改立即自动失效零脏读）；
  - 新闻/公告阅读量与资料下载次数更新改为防抖异步落盘（进程退出自动刷盘），避免访客浏览触发同步整库写盘阻塞。
- **高质量图片上传压缩与轮播非首帧按需加载**：
  - 升级浏览器端上传压缩策略：在保证清晰基本画质（`0.88~0.92` 质量）前提下，对大尺寸封面、图集、横幅等 PNG/JPG 图片自动优先转为 **高质量 WebP**（完整保留透明通道，体积大幅缩减），对队徽、球员/官员头像等小尺寸图片（`<= 800px`）自动保持 PNG/JPEG 以完全兼容 Word 秩序册导出；
  - 首页新闻滚动大展板改为首屏仅优先加载第 1 张焦点图（`fetchpriority="high"`），其余轮播帧按需/切换前静默预热，避免首屏同时下载全部轮播大图。

---

## [v1.4.5] - 2026-12-25 · 修改与优化

### 时间轴并行优化、双黄变一红统计修复、名称图自适应反色与赛程展示精修
- **比赛详情与时间轴体验优化**：
  - 比赛详情 / 时间轴页顶部标签栏将 **「学年」** 移至 **「赛事名称」** 之前；
  - 统一前后台换人事件双行卡片中换上与换下两名球员姓名的字体为 **粗体**；
  - 前后台赛中事件时间轴按时间节点聚合：**同一时间发生的多个事件不再重复显示时间戳**，主客双方同时间事件左右并行对齐，同侧多个事件围绕同一时间标签纵向聚合排布。
- **修复「双黄变一红」红黄牌榜统计规则**：
  - 重构单场单人红黄牌归一化统计逻辑，单场比赛中出现 **双黄变一红** 的球员（无论是否同时录入前置黄牌）在球员红黄牌榜、球队红黄牌榜及个人/球队统计中均 **仅计为 1 张红牌**，不再叠加计入黄牌（公平竞赛分保持 -3 分规则不变）。
- **后台赛事与球队管理交互优化**：
  - 后台赛事管理列表中的操作按钮「名单与赛程」更名为 **「赛程与球队」**；
  - 后台球队管理同步前台两类分页逻辑：顶部设 **「书院足球队」** 与 **「老乡杯足球队」** 切换页签（实时显示队数），新增球队时自动默认选中当前类别；
  - 后台新增比赛时，开球时间默认填充为 **`12:30`**。
- **协会名称图片按背景颜色自适应反色**：
  - 移除后台手动反白勾选框，明确默认上传黑色文字名称图；
  - 服务端首字节与前端渲染统一基于背景色感知亮度（及页首背景图左侧品牌区采样亮度）**自动判定原色或反白**（深色页首、深蓝页脚及夜间模式自动反白为纯白色）。
- **淘汰赛文案与赛程细节精修**：
  - 淘汰赛赛程图及后台配置中的「决赛」更名为 **「总决赛」**，「季军争夺战」更名为 **「三四名决赛」**；
  - 首页赛程速览、赛程大卡片、比赛详情页、淘汰赛对阵图及后台赛程表中的 **点球大战比分** 统一采用清爽醒目的交大蓝计分牌微标样式展示；
  - 首页赛程速览卡片顶部新增比赛 **轮次名称** 标注。

---

## [v1.4.4] - 2026-12-25 · 修改与优化

### 特长生/队长/门将身份标记体系、半场事件轴与新版事件矢量图标
- **精简球员注册字段与自动同步机制**：
  - 全站前后台与导出 Word 秩序册彻底移除球员 **「场上位置」** 字段；
  - 移除注册/编辑球员弹窗中的 **「基础进球数」「基础助攻数」「额外荣誉数」「额外荣誉明细」** 手动填写项，数据全量自动统计；
  - 将 **「球衣号码」** 移至紧跟 **「姓名」** 之后；新增 **「是否为足球特长生」** 勾选框（`players.is_special_athlete`），特长生在前后台及秩序册中姓名后统一标注 **`T`** 徽章；
  - 修改球员注册资料后自动同步更新其已加入的历届赛事参赛名单。
- **赛事参赛名单新增队长「C」与守门员「GK」标识**：
  - 数据库 `archive_rosters` 新增 `is_captain` / `is_goalkeeper` 字段，后台支持一键切换 **`C`** 与 **`GK`**，前台参赛球队页、球员参赛记录与导出 Word 秩序册均在姓名后方清晰展示。
- **赛事半场时间设置 & 赛中事件「半场」节点**：
  - 后台赛事选项新增 **「半场时间（分钟）」** 设置（默认 `45`）；录入赛中事件时间栏旁新增 **「半场」** 勾选框，勾选后该事件精准排布于时间轴 **上半场与下半场之间**；
  - 后台事件选人下拉框严格仅展示 **本届参赛球员**，移除冗余前缀与「号」字，只保留简洁的 **`号码 姓名`**。
- **新版 10 套事件矢量图标与双行换人卡片**：
  - 全站统一将「两黄变一红」更名为 **「双黄变一红」**，并清理全站标题/栏位后多余的括号说明；
  - 定制 10 套事件矢量 SVG 图标（进球、助攻、换下、换上、打进点球、失点、乌龙、黄牌、红牌、双黄变一红），换人事件升级为 **双行卡片**（上行换上绿 ▲、下行换下红 ▼），前后台所有事件卡片图形标识统一对齐至 **卡片最右侧**；
  - 全站统一 **号码在前、姓名在后**，后台球员列表所属球队列同时展示 **队徽 + 队名**。

---

## [v1.4.3] - 2026-12-25 · 修改与优化

### 比赛场序号、前后台结构化分组赛程同步与纯黑队名/球员名规范
- **新增比赛「场序号」与赛程卡片精简**：
  - 数据库 `matches` 表新增 `match_no` 字段，在赛程大卡片、比赛详情页顶部大卡片及淘汰赛对阵图卡片 **上方正中央** 仅以数字形式展示场序号（首页卡片不显示）；
  - 去除所有比赛的「已完赛」标记，仅保留 **「未开始」** 标记；移除赛程大卡片底部文字提示条，保持点击整卡直达详情页。
- **结构化分组赛程同步（「全部赛程」二级页面）**：
  - 后台「赛程与赛果」重构为 **按时间正序** 排列，顶层按 **「淘汰赛」**、**「小组赛」** 分类，小组赛内按组别分组；
  - 前台赛事详情页新增 **「查看全部赛程 →」** 入口，专属二级页面（`#/archives/:id/matches`）采用与后台完全同步的分组与时间正序排版（支持阶段快捷筛选）。
- **修复淘汰赛对阵图点击跳转 & 全站纯黑队名/球员名规范**：
  - 修复淘汰赛赛程图中关联比赛卡片无法跳转比赛详情的问题，升级为整卡可点击；
  - 全站前后台所有涉及 **球队队名** 与 **球员姓名** 的展示均统一采用纯黑色 `#000000`（夜间模式自动反白）。

---

## [v1.4.2] - 2026-12-25 · 修改与优化

### 独立比赛详情二级页、全站历史栈智能返回与页面信息精简
- **赛中事件时间轴升级为独立比赛详情二级页（`#/matches/:id`）**：
  - 新增 `GET /api/public/matches/:id` 单场比赛详情接口；
  - 赛事赛程、球队近期比赛、首页速览、淘汰赛对阵图及球员进球记录中的赛程卡片统一跳转至专属比赛详情页，依次呈现双方对阵比分、赛事与阶段、事件图标图例及左右分列事件时间轴。
- **全站统一「从哪来、回哪去」历史栈返回机制**：
  - 在前台路由器建立持久化历史导航栈（`navStack`），覆盖全部 10 类二级与详情页面，彻底解决从小组赛积分榜/名次进入球队详情后返回错跳列表的问题。
- **文档重写与页面信息精简**：
  - 按最新功能完整重写 `README.md` 并彻底清理所有隐私信息；
  - 赛事「荣誉与名次摘要」更名为 **「赛事结果」**，「🏅 球队名次」移至左侧赛事概览下方并精简为仅显示名次与球队；
  - 球队详情页「所属球员」精简为仅展示姓名与现役状态，「历史成绩」改为按起止时间倒序排列，「荣誉数量」点入页更名为 **「历史荣誉」** 且仅保留冠亚季军统计卡片。

---

## [v1.4.1] - 2026-12-25 · 修改与优化

### 赛事球队名次、6 级同分规则、球员多队归属与积分/荣誉详情子页
- **赛事「🏅 球队名次」分栏与小组赛 6 级细化同分规则**：
  - 赛事详情页新增按 **冠军、亚军、季军、第四名…** 排列的完整名次表（未晋级及同轮次出局球队按场均积分 → 净胜球 → 进球数 → 公平竞赛积分排序）；
  - 小组赛同分排序升级为完整 6 级规则：**相互间积分 → 相互间净胜球 → 相互间进球数 → 组内净胜球 → 组内进球数 → 组内公平竞赛积分**；尚未确认晋级/淘汰的球队恢复普通底色显示；
  - 赛中时间轴新增 **两黄变一红** 事件类型（公平竞赛扣 3 分）。
- **球员多队归属升级（1 支书院队 + 多支老乡杯队）**：
  - 数据库 `players` 表新增 `hometown_team_ids_json`，支持单名球员同时关联 1 支书院足球队与多支老乡杯足球队并汇总于同一档案页；
  - 球员列表卡片与右侧生涯进球榜改为展示 **现役/退役状态**，不显示球衣号码。
- **球队与球员详情二级页升级**：
  - 球队积分排行榜改为 **仅在「书院足球队」页签显示**；点击球队详情页「球队排名」可进入 **积分详情页**（`#/teams/:id/ranking`）查看公式与逐届明细；点击「荣誉数量」可进入 **冠亚季军荣誉详情页**（`#/teams/:id/honors`）；原「荣誉记录」改为按时间排列的 **「历史成绩」**；
  - 球员详情页升级为按届折叠展开的 **「⚽ 进球记录」** 与 **「📋 参赛记录」**；
  - 首页「未开始」标签移至日期下方；移除赛事「归档人」与「更新时间」；金靴奖与 FMVP 获奖球员姓名前补充号码徽章。

---

## [v1.4.0] - 2026-12-25 · 新增功能

### 球队实力积分排名引擎 + 可视化单/双败淘汰赛赛程图 + 小组三色晋级自动判定
- **全新球队实力积分排名系统**：
  - 新增基于历届赛事名次与战绩的 **实力积分引擎**（同系列赛事按届数 `0.75^k` 几何衰减，下限 `0.15`），真实反映各队当前竞技实力；
  - 球队详情页横栏右侧新增 **「球队排名」** 面板，球队一级页面右侧新增 **「🏆 球队积分排行榜」** 侧边栏。
- **全新可视化淘汰赛赛程图（4 / 8 / 16 强，单败 / 双败自适应）**：
  - 数据库 `archives` 表新增 `knockout_config_json`，后台竞赛中心新增 **「淘汰赛对阵图」** 可视化配置页，支持单败/双败赛制、4/8/16 强规模、季军赛开关及 **一键智能关联淘汰赛场次**；
  - 前台自适应渲染带树状连线的对阵图（双败自动分区呈现胜者组/败者组/总决赛），自动同步比分与晋级高亮。
- **小组赛积分榜三色晋级状态自动判定**：
  - 数据库 `archives` 表新增 `group_advance_count`（小组前 N 名晋级），结合已赛积分与剩余场次自动以绿/琥珀/红三色标注晋级态势。
- **球员栏筛选重构、夜间模式全面修复与定制矢量奖项图标**：
  - 球员栏重构为「全部球员 / 书院足球队 / 老乡杯足球队」+ 具体球队二级联动筛选，右侧新增 **「⚽ 生涯进球榜」**；
  - 彻底修复夜间模式下正文文字看不清与部分卡片残留白色背景的问题；
  - 定制 **金色球鞋 SVG（金靴奖）**、**金球 SVG（FMVP）** 及 **金/银/铜奖牌 SVG**；射手榜统一仅第 1 名标注金色；后台新增赛程严格过滤仅列出本届参赛球队；首页速览放大比分日期并向内收拢队徽；联络文案精简为「联系邮箱」「活动地点」。

---

## [v1.3.0] - 2026-12-25 · 新增功能

### 全站正式上线「夜间模式」与「中英双语切换」+ 新闻展板与富文本编辑器升级
- **正式上线夜间模式与中英双语国际化**：
  - 顶部右上角 **夜间模式（Dark / Light）** 与 **语言切换（中文 / EN）** 正式启用并本地持久化；
  - 新增全站深色视觉令牌与组件暗色适配，并上线独立双语翻译引擎 `public/js/site-i18n.js`，支持全站静态与动态内容实时无损中英切换。
- **首页新闻滚动双比例兼容与富文本编辑器升级**：
  - 首页新闻轮播升级为 **同图模糊氛围背景 + 3:2 居中舞台框**，优雅兼容 4:3 与 16:9 两类封面比例；
  - 富文本编辑器新增 **左/中/右/两端对齐**、**首行缩进（2 字符）**、**分割线** 与清除格式，同步扩展服务端 HTML 安全白名单；
  - 后台新闻封面支持 **「从正文图片选择」**，前台新闻详情页不再重复展示顶部封面大图。
- **榜单交互与视觉精修**：
  - 赛事数据榜单改为整卡跳转至完整二级榜单页，球员详情页升级来源感知返回；
  - 球员列表卡片精简为照片、姓名、号码与所属球队；「进行中 / 已结束」升级为鲜绿脉动/鲜红醒目徽章；首页赛程速览将赛事名称移至卡片顶部。

---

## [v1.2.2] - 2026-12-25 · 修改与优化

### 首页赛程速览滚动栏、赛事状态标注与完整榜单二级页
- **「赛事记录」更名为「赛事」并新增状态标注**：
  - 全站更名为 **「赛事」**（后台「赛事管理」），数据库新增 `event_status` 字段支持设置 **「进行中」/「已结束」**，进行中赛事优先置前展示。
- **首页新闻动态上方新增赛程速览滚动栏**：
  - 自动定位最近一场已完赛比赛，支持左右箭头查看向前至多 4 场已完赛与向后至多 4 场未开始比赛（无未开始比赛时自动禁用右箭头），卡片展示双方队徽、居中比分/时间及场地与赛事名称。
- **号码徽章与完整榜单二级页**：
  - 全站去除球员号码前的 `#` 符号，改用交大蓝渐变号码徽章；
  - 所有赛事数据榜单补充球员照片与号码，点击榜单跳转至专属完整二级榜单页（`#/archives/:id/leaderboards/:board`）；
  - 首页各栏目「全部…」入口统一更名为放大版 **「查看更多 →」**。

---

## [v1.2.1] - 2026-12-25 · 修改与优化

### 赛事详情左右分栏、球队官员精简与球队荣誉分色优化
- **球队官员字段精简**：后台、前台与 Word 秩序册均去除球队官员学号与班级，仅保留照片、职务、姓名与联系方式（前台隐藏私人联系方式）。
- **赛事详情宽屏左右分栏与参赛球队二级页**：电脑端赛事页改为左赛事总览 + 右竞赛中心双栏布局；参赛球队改为队徽 + 队名网格，点击进入二级页面（`#/archives/:id/teams/:teamId`）查看官员与球员名单。
- **球队详情页荣誉分色与统计栏精修**：荣誉按金/银/铜背景分区展示，「已完赛场次」改为 **「历史场次」**，移除球队红黄牌统计并将 **「胜率」** 提升至与总战绩平级。

---

## [v1.2.0] - 2026-12-25 · 新增功能

### 球队官员管理、Word 秩序册一键导出与全站宽屏/移动端排版重构
- **参赛球队官员管理 & 原生 Word（`.docx`）秩序册一键导出**：
  - 新增 `archive_officials` 表与完整前后台管理，支持维护每队教练与领队信息；
  - 零外部依赖原生生成标准 **`.docx` 赛事秩序册**，每支球队独立占据一页 A4，完整嵌入队徽、队名、官员与球员照片/学号/班级/号码。
- **批量操作整合与排版/称呼全面统一**：
  - 整合为「+ 批量添加参赛球队」与「批量更改参赛球队分组」双按钮；
  - 电脑端主容器放宽至 `1440px`（详情页 `1280px`），手机端赛果卡片优化为紧凑三栏确保队名与比分同行展示；
  - 赛中事件显示球员号码；全站称呼统一为 **「球队」** 与 **「球员」**。

---

## [v1.1.1] - 2026-12-25 · 修改与优化

### 「赛事管理」独立角色权限、超管改用户名与参赛队批量分组
- **新增「赛事管理」独立角色 & 超管修改用户名**：
  - 精简管理员角色显示并新增 **`赛事管理`（`match_admin`）** 权限，前后台双重鉴权限定其仅可维护赛事、球队与球员模块；
  - 新增仅超级管理员可修改任意账号用户名功能。
- **后台参赛队批量管理与前台分页优化**：
  - 新增批量选择参赛队与分组弹窗、已参赛球队快捷更改分组；
  - 前台赛程赛果改为按时间倒序分页并提供「查看更多」展开；小组积分榜表头优化为「轮次 / 净胜球 / 积分」；页首右侧其他标识高度统一与会徽一致。

---

## [v1.1.0] - 2026-12-25 · 新增功能

### 左右事件时间轴、积分/红黄牌榜、固定个人奖项与日期标准化
- **竞赛数据展示与榜单升级**：
  - 前后台赛中事件统一升级为 **左主队 / 中间时间轴 / 右客队** 模式；
  - 新增 **小组赛积分榜**、**球员红黄牌榜** 与 **球队红黄牌榜**，无助攻记录时自动隐藏助攻榜；
  - 赛事分类固定为「新生杯」「春季联赛」「秋季联赛」「老乡杯」「女足赛事」「其他赛事」，冠亚季军改为下拉选择球队，个人奖项固定为 **金靴奖** 与 **FMVP**（球队→球员二级联动）；
  - 球员新增 **现役 / 退役** 生涯状态，批量加人弹窗仅列现役球员，荣誉全自动关联球队成绩与个人奖项。
- **交互修复与表单标准化**：
  - 修复前台切换子分类时整页闪烁问题；后台弹窗禁用点击外部空白误关闭；
  - 全后台日期/学年统一改为原生日期与 `XXXX-XXXX学年` 下拉选择器；事件录入严格按队联动选人、移除独立助攻选项且添加后保留表单状态。

---

## [v1.0.0] - 2026-12-25 · 重要新功能

### 校园足球竞赛数据平台正式成型（球队 + 球员 + 赛事数据全自动联动）
- **全新「队伍」与「球员」一级栏目及后台注册体系**：
  - 官网上线 **「队伍」**（书院足球队 / 老乡杯足球队，一级页仅展示队徽与队名，详情页展示战绩、荣誉与阵容）与 **「球员」**（照片、学号、班级、进球/荣誉与多维检索）两大核心栏目及后台管理模块。
- **赛事竞赛数据中心全自动联动**：
  - 官网赛事列表重构为纵向单列横栏卡片（封面、名称、学年、起止日期）；
  - 后台赛事新增名单、赛程、赛果（含点球大战）与完整赛中事件（进球、点球、失点、乌龙、红黄牌、换人）录入，与注册球队和球员深度绑定，全站战绩、榜单与荣誉自动实时更新。
- **发布人解绑与页首导航整体改版**：
  - 新增独立 `publishers` 发布人管理，新闻与公告署名彻底与后台登录账号解绑；
  - 主导航与搜索框整体移至首页轮播下方并吸顶；顶部会徽横栏支持自定义背景色/背景图与右对齐其他标识，细眉栏右侧预留夜间模式与语言切换按键；
  - 服务端首字节实时注入顶部标语与页首配置彻底消除弱网闪烁；协会标识子页仅在点击后展开，联络方式空渠道默认隐藏。

---

## [v0.3.3] - 2026-12-25 · 修改与优化

### 仓库地址配置同步
- 同步更新前端页脚默认入口与后端默认配置中的 GitHub 仓库地址为 `https://github.com/wxrinka1019/xjtu-fa-website`，并为既有数据库补充一次性自动平滑迁移逻辑。

---

## [v0.3.2] - 2026-12-24 · 修改与优化

### 后台交互重构与快捷排序体验优化
- 合并「协会与站点设置」「协会领导管理」「协会标识管理」「页面名称设置」重复的保存/跳转/上传按钮，统一升级为顶部 **吸顶操作栏（Sticky Bar）**，清理冗余说明文字；
- 「协会领导管理」与「协会标识管理」各子模块改为默认收起的折叠卡片（支持全部展开/全部收起并保留编辑展开状态）；
- 全后台所有排序按钮（↑/↓、←/→）支持按住 **`Shift` 点击一键置顶或置底**。

---

## [v0.3.1] - 2026-12-24 · 修改与优化

### 其他标识四色子分类、协会领导模板与页脚开源入口
- 去掉「会徽」与「会徽组合规范」上方默认占位块；「周年纪念标识」更名为 **「其他标识」**，新增 **周年标识 / 赛事标识 / 赛季标识 / 标语** 四色子分类及默认折叠展示；
- 后台「协会领导管理」支持单职位多人录入与跨届 **「使用模板」** 功能，前台采用固定职位列宽 + 单人姓名绝不折行对齐排版；
- 页脚版权右侧新增 **「本网站由铃加Rinka提供制作及技术支持」** 与可配置 **GitHub 仓库入口**；后台拆分「加入我们」与「联系我们」独立卡片；移除顶栏管理后台入口仅保留页脚入口。

---

## [v0.3.0] - 2026-12-24 · 新增功能

### 协会标识三子页、历届领导独立后台、社交入口与标准交大蓝统一
- 前台「协会标识」拆分为 **会徽 / 会徽组合规范 / 周年纪念标识** 三子页，后台新增独立 **「协会标识管理」** 页面（多文件批量上传 + 自定义多组 X 周年标识）；
- 前台「协会领导」支持展示最新一届「第X届主席团部长团」与可展开的往届折叠列表（职位与姓名分色），后台新增独立 **「协会领导管理」** 页面；
- 页脚「联系我们」旁新增可配置跳转链接的 **哔哩哔哩** 与 **抖音** 官方账号按钮；
- 全站蓝色视觉资产统一规范为标准交大蓝 **`RGB(0, 78, 151)`（`#004E97`）**。

---

## [v0.2.1] - 2026-12-24 · 修改与优化

### 轮播卡片拖拽排序、全后台分类筛选、页面名称自定义与首字节品牌注入
- 后台「新闻动态与轮播」一级页面新增可视化 **卡片拖拽排序** 并自动保存，取代二级权重输入；
- 为后台新闻、公告、赛事、资料与日志全面补齐分类下拉筛选框；
- 新增独立 **「页面名称设置」** 后台页，支持随时自定义全部一级菜单名称；
- 实现 `src/server.js` 服务端首字节品牌注入与 `/favicon.ico` 动态映射，彻底修复弱网闪现默认 Logo 与默认缩略图问题；精简并放大主页板块大标题，区分各新闻分类配色。

---

## [v0.2.0] - 2026-12-24 · 新增功能

### 新闻动态全栈模块与首页新闻滚动大展板
- 新增「新闻动态」数据表、前后台管理及首页顶部焦点新闻自动轮播展板；
- 「记录存档」更名为「赛事记录」，导航栏重组为横向放大单行排版，主页按 **新闻动态 → 通知公告 → 赛事记录 → 资料下载** 排布，精简「加入我们」并限定仅首页显示；
- 为静态资源响应头添加 Cloudflare 防旧缓存策略与版本查询参数，解决前后端资源错配问题。

---

## [v0.1.1] - 2026-12-24 · 修改与优化

### 多字体协会名称图、友情链接与「协会概况」侧边栏
- 放大官网 Logo 与名称展示，将文字名称改为上传正式多字体 **「协会名称图片」**；
- 底部「快速导航」改为可后台配置的 **「友情链接」**；
- 「协会介绍」更名为 **「协会概况」**，下设协会简介、协会领导、会史沿革、协会标识四栏侧边导航；
- 修复后台更换会徽后登录页、侧边栏与浏览器标签图标未同步更新的 Bug。

---

## [v0.1.0] - 2026-12-24 · 初始发布

### 官方网站与轻量级内容管理系统（CMS）上线
- 完成面向轻量 Node.js 容器环境的单体全栈架构（Express + 纯 JS/WASM `sql.js` SQLite + 零外网 CDN 原生前端）；
- 上线访客官网（协会介绍、通知公告、资料下载本地/外链双模式、记录存档、全站搜索与移动端适配）；
- 上线管理后台两级权限体系（超级管理员 + 普通干事）、所见即所得富文本编辑器、图片自动压缩上传、操作留痕日志与 **整站 `.zip` 一键防丢备份/热恢复**。
