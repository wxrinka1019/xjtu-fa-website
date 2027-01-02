# 西安交通大学学生足球协会官方网站（XJTUFA）换届交接与运维手册

> 适用版本：**`v3.0.0`**  
> 官方全称：西安交通大学学生足球协会（中文简称：交大足协 / 西交足协；英文简称：XJTUFA）  
> 正式域名：`https://xjtufa.org`

---

## 1. 站点架构与目录说明

本项目采用 **零构建工具依赖的原生 Node.js + Express + SQLite (`sql.js`) + 原生 HTML/CSS/JS** 架构，专为低内存免费 Node.js 托管环境（如 Altare）优化，并已在 `v3.0.0` 完成全量模块化拆分：

```text
xjtu-fa-website/
├── src/
│   ├── server.js                      # HTTP 服务入口、严格 CSP、PWA (/manifest.webmanifest, /sw.js)
│   ├── db/                            # SQLite schema、迁移、种子数据 (DEFAULT_LEADERSHIP_TERMS)
│   ├── routes/
│   │   ├── public.js                  # 公开 API（含 /records, /teams/compare, /players/compare, /simulate）
│   │   ├── admin-system.js            # 系统/协会领导/标识/备份/账号/日志 API
│   │   ├── admin-football.js          # 路由门面
│   │   └── admin-football/            # 拆分子模块: helpers, publishers-teams, players-referees, archives-matches
│   └── utils/
│       ├── leadership.js              # 协会领导主席团/部长团归一化与旧数据无损兼容
│       ├── football-stats.js          # 统计引擎门面
│       ├── stats/                     # 拆分子模块: common, standings, xcr, entities, records
│       ├── match-scheduler.js         # 贝格尔小组赛自动编排与跨赛事冲突检测
│       ├── match-results-xlsx.js      # 原生零依赖赛果 .xlsx 导出
│       ├── media-cleanup.js           # 孤儿媒体扫描与保护（自动扫描 site_settings 与 recycle_bin）
│       └── backup.js                  # 本地快照 + GitHub 私有仓库异地容灾备份
├── public/
│   ├── index.html / admin.html        # 前后台入口（严格 CSP，无内联脚本与事件）
│   ├── sw.js                          # 轻量只读静态壳 Service Worker（绝不缓存 /api, /admin, /share）
│   ├── css/
│   │   ├── src/01..06-*.css           # 样式源码模块
│   │   ├── site.css                   # 由 scripts/build-css.js 编译压缩生成的生产样式
│   │   ├── common.css / admin.css     # 公共样式与后台样式
│   └── js/
│       ├── site-football.js + site/   # football-{shared,archives,xcr,roster,p2}.js
│       ├── admin-football.js + admin/ # football-{shared,entities,competition,tools}.js
│       ├── poster.js                  # Canvas 海报工坊（战报/赛程/赛果/冠军/生涯卡/书院对比 PK）
│       ├── cropper.js / editor.js     # 通用照片裁剪器与富文本编辑器
│       └── site.js / admin.js / site-i18n.js
├── scripts/
│   ├── build-css.js                   # 合并并安全压缩 public/css/src/*.css -> public/css/site.css
│   ├── audit.js                       # 跨平台静态审计（CSP/SVG/DOM ID/CSS/ctx 契约/语法/require）
│   └── pack.js                        # 生成干净生产部署包 xjtu-fa-deploy.zip
├── tests/
│   ├── run-all.js                     # 一键运行全部测试套件
│   ├── static-and-ui.test.js          # 静态与 VM 弹窗交互回归
│   ├── e2e-full.test.js               # 全量 API / 隐私 / 备份 / v3.0.0 E2E 测试
│   └── e2e-upgrade.test.js            # 旧库升级无损迁移测试
└── .github/workflows/ci.yml           # GitHub Actions 自动审计、测试与 Release 打包
```

---

## 2. 常用开发与运维命令

```bash
npm start          # 启动生产服务（默认读取环境变量 PORT, DATA_DIR, UPLOAD_DIR）
npm run dev        # 本地开发热重启模式
npm run build:css  # 编译并压缩 public/css/src/*.css -> public/css/site.css
npm run audit      # 运行全站静态审计与后端 require 冒烟检查
npm test           # 依次运行 audit + 静态回归 + 全量 E2E + 旧库升级测试
npm run pack       # 重新构建 CSS 并输出部署包（默认 ../xjtu-fa-deploy.zip）
```

> **提示**：修改 `public/css/src/*.css` 后必须执行 `npm run build:css`（`npm run pack` 会自动执行）。修改任意前端 JS/CSS 后，记得同步更新 `public/index.html` 与 `public/admin.html` 的 `?v=` 缓存版本号（保持全站一致）。

---

## 3. 管理员账号与社团换届交接

### 3.1 角色权限
- **高级管理员（`superadmin`）**：拥有全部权限，包括站点设置、协会领导、标识管理、页面名称、管理员账号管理、备份与恢复、操作留痕日志。
- **普通管理员（`admin`）**：维护新闻轮播、公告、赛事、球队、球员、裁判员、资料下载与回收站。
- **赛事管理员（`match_admin`）**：聚焦赛事、球队、球员、裁判员与回收站。

### 3.2 换届标准步骤
1. 新任技术/宣传负责人在「管理员账号管理」中创建独立账号（初始登录会提示修改密码）。
2. 新负责人在后台登录确认可正常操作并完成密码修改后，停用或交接上一届不再维护的账号（**请勿直接删空所有高级管理员账号**）。
3. 进入「**协会领导管理**」→ 新增新一届条目：
   - 每一届已拆分为 **「主席团」** 与 **「部长团」** 两个独立区域；
   - 可点击成员行上传照片（自动弹出 **3:4 竖版裁剪框**），也可使用「↑↓ 排序」与「移至部长团 / 移至主席团」快捷调整；
   - 如职位结构与上届相近，可使用「复制上届模板」快速创建；
   - 完成后点击 **「保存全部」**，前台「协会概况 → 协会领导」即刻按 **照片 → 粗体姓名 → 非粗体职务** 卡片样式展示，且照片自动受媒体清理器保护不会被误删。
4. 在「整站备份与恢复」中核对 GitHub 私有仓库异地备份 Token 归属权并触发一次手动快照。

---

## 4. 日常竞赛运营 SOP

1. **创建赛事**：后台「赛事管理」新增赛事（填写学年、类别、起止日期、赛事状态、半场时长）。
2. **球队报名与大名单**：进入「赛程与球队 → 球队/名单」，批量报名参赛球队并维护小组（A组/B组...）及球员名单。
3. **赛程编排**：点击 **「自动编排小组赛程」**：
   - 添加可用场地（每天每块场地一场，自动为每支队伍尽量均衡分配场地）；
   - 设置起始日期与允许比赛的星期，结束日期自动推算；
   - 点击「生成赛程」预览无误后「确认写入赛程」。
4. **录入赛果与事件**：赛后录入比分、点球（如有）、首发阵容、进球/助攻/红黄牌及「观看回放」外链；保存后前台积分榜、射手榜、红黄牌榜、书院 XCR 积分与纪录中心全部实时更新。
5. **宣传素材导出**：
   - 赛程面板顶部一键生成 **赛程图**（全部/某日）、**赛果图**（全部/某日，可选进球明细）、**冠军纪念海报** 以及原生 **`.xlsx` 赛果表**；
   - 前台比赛详情页可生成单场战报海报，球员详情页可生成个人生涯荣誉卡，书院对比页可生成对比 PK 图。

---

## 5. 备份、容灾与一键恢复

1. **本地备份**：在 `DATA_DIR/backups` 自动保留最近快照，可独立开关并设置定时周期（天）。
2. **GitHub 私有仓库异地备份**：
   - 新建私有仓库（如 `xjtu-fa-backups`），在 GitHub 生成仅授予该仓库 `Contents: Read and write` 权限的 Fine-grained Personal Access Token；
   - 在后台「异地备份」填入仓库名（`owner/repo`）、分支与 Token，保存配置后可与本地备份完全解耦独立定时推送。
3. **恢复流程**：在「整站备份与恢复」选择快照（或上传备份 `.zip`），勾选二次确认后自动完成数据库与媒体文件还原；建议恢复前先生成一份当前状态快照以备回退。

---

## 6. 常见问题排查

- **前台页面仍是旧样式/旧脚本**：确认已运行 `npm run build:css` 并统一递增 `index.html`/`admin.html` 的 `?v=` 版本号，或在浏览器执行强制刷新（`Ctrl+Shift+R`）。
- **PWA 离线缓存异常**：`/sw.js` 响应头为 `no-cache`，且严格只缓存带 `?v=` 的静态 JS/CSS 与 `/assets/*`，绝不缓存 `/api/*`、`/admin` 或 `/share/*`。更新静态资源版本号后浏览器会自动清理旧缓存。
- **XJTUFA-SUM 书院排名规则**：仅统计「书院足球队」已完赛场次；基准分 `1200.00`，缩放因子 `400`，净胜球 4 球封顶，点球胜负按 `0.75 / 0.50` 计权，淘汰赛阶段保护（负方不扣分）。前台「书院排名」页与未开赛书院赛详情页均已内置 **XCR 赛前积分试算器**。
- **严格隐私隔离**：公开接口（包括 `/api/public/records`、`/teams/compare`、`/players/compare`）绝不输出 `student_id`（学号）、`class_name`（班级）与 `contact`（联系方式）。
- **上传图片被误删检查**：运行回收站清理前，`src/utils/media-cleanup.js` 会扫描所有业务表、`recycle_bin` 与 `site_settings.value`（含协会领导照片 URL），确认无引用才会清理。
