const fs = require('fs');
const path = require('path');
const http = require('http');
const assert = require('assert');
const { spawn } = require('child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const NODE_BIN = process.execPath;
const SCRATCH_DATA = path.join(__dirname, 'e2e_v400_data');
const SCRATCH_UPLOADS = path.join(__dirname, 'e2e_v400_uploads');
const PORT = 39400;

fs.rmSync(SCRATCH_DATA, { recursive: true, force: true });
fs.rmSync(SCRATCH_UPLOADS, { recursive: true, force: true });
fs.mkdirSync(SCRATCH_DATA, { recursive: true });
fs.mkdirSync(SCRATCH_UPLOADS, { recursive: true });

function reqJson(method, urlPath, body = null, cookie = '') {
  return new Promise((resolve, reject) => {
    const payload = body !== null ? JSON.stringify(body) : null;
    const headers = {};
    if (payload !== null) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    if (cookie) headers.Cookie = cookie;
    const req = http.request(
      { hostname: '127.0.0.1', port: PORT, path: urlPath, method, headers },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(raw);
          } catch (_) {
            json = { raw };
          }
          const setCookies = res.headers['set-cookie'] || [];
          const nextCookie = setCookies.map((s) => s.split(';')[0]).join('; ');
          resolve({ status: res.statusCode, body: json, cookie: nextCookie || cookie });
        });
      }
    );
    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

function startServer() {
  return new Promise((resolve, reject) => {
    const child = spawn(NODE_BIN, [path.join(PROJECT_ROOT, 'src', 'server.js')], {
      cwd: PROJECT_ROOT,
      env: {
        ...process.env,
        PORT: String(PORT),
        HOST: '127.0.0.1',
        DATA_DIR: SCRATCH_DATA,
        UPLOAD_DIR: SCRATCH_UPLOADS,
        INIT_ADMIN_USERNAME: 'Rinka1019',
        INIT_ADMIN_PASSWORD: 'TestPassword@400',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let logs = '';
    const timer = setTimeout(() => reject(new Error('Server startup timeout:\n' + logs)), 15000);
    child.stdout.on('data', (d) => {
      logs += d.toString();
      if (logs.includes(`:${PORT}`)) {
        clearTimeout(timer);
        resolve(child);
      }
    });
    child.stderr.on('data', (d) => {
      logs += d.toString();
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited early with code ${code}:\n${logs}`));
    });
  });
}

async function stopServer(child) {
  if (!child || child.killed) return;
  await new Promise((resolve) => {
    child.once('exit', resolve);
    child.kill();
    setTimeout(resolve, 1500);
  });
}

async function seedLegacyPreV400Database() {
  // 构造一个模拟线上升级前的 SQLite 数据库：包含 Rinka1019（无 account_uid 列）以及 200 条历史日志（归属不同旧用户名）
  const initSqlJs = require(path.join(PROJECT_ROOT, 'node_modules', 'sql.js'));
  const { hashPassword } = require(path.join(PROJECT_ROOT, 'src', 'utils', 'password'));
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.run(`
    CREATE TABLE site_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      department TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL CHECK(role IN ('superadmin', 'admin', 'match_admin')),
      password_hash TEXT NOT NULL,
      must_change_password INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      last_login_at TEXT
    );
    CREATE TABLE audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      username TEXT NOT NULL,
      display_name TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
  `);
  const now = new Date().toISOString();
  db.run(
    `INSERT INTO users (username, display_name, department, role, password_hash, must_change_password, is_active, created_at)
     VALUES ('Rinka1019', '旧显示名Rinka', '主席团', 'superadmin', ?, 0, 1, ?)`,
    [hashPassword('TestPassword@400'), now]
  );
  db.run(
    `INSERT INTO users (username, display_name, department, role, password_hash, must_change_password, is_active, created_at)
     VALUES ('mid_staff', '旧中级干事', '宣传部', 'admin', ?, 0, 1, ?)`,
    [hashPassword('MidPass@400'), now]
  );
  // 写入 200 条历史旧日志（部分 user_id=2，部分 user_id=NULL，username 混杂）
  for (let i = 1; i <= 200; i++) {
    const oldUid = i % 3 === 0 ? null : i % 2 === 0 ? 2 : 1;
    const oldUname = i % 3 === 0 ? 'legacy_admin' : i % 2 === 0 ? 'mid_staff' : 'Rinka1019';
    db.run(
      `INSERT INTO audit_logs (user_id, username, display_name, action, target, created_at)
       VALUES (?, ?, '旧名字', 'LEGACY_ACTION', ?, ?)`,
      [oldUid, oldUname, `历史记录 #${i}`, now]
    );
  }
  fs.writeFileSync(path.join(SCRATCH_DATA, 'xjtu-fa.sqlite'), Buffer.from(db.export()));
  db.close();
}

async function run() {
  console.log('1. 构建模拟线上升级前 DB（Rinka1019 + 200 条既有日志）...');
  await seedLegacyPreV400Database();

  let server = await startServer();
  try {
    console.log('2. 验证 Rinka1019 使用不同大小写（rInKa1019）也能登录且返回 needs_account_uid=true、无 display_name...');
    const loginR = await reqJson('POST', '/api/auth/login', {
      username: 'rInKa1019',
      password: 'TestPassword@400',
    });
    assert.strictEqual(loginR.status, 200);
    assert.strictEqual(loginR.body.user.username, 'Rinka1019');
    assert.strictEqual(loginR.body.user.account_uid, '');
    assert.strictEqual(loginR.body.user.owner_name, '');
    assert.strictEqual(loginR.body.user.needs_account_uid, true);
    assert.strictEqual('display_name' in loginR.body.user, false, 'user 对象不应再返回 display_name');
    const rinkaCookie = loginR.cookie;
    const rinkaId = loginR.body.user.id;

    console.log('3. 验证既有 200 条日志已全部一次性迁移给 Rinka1019...');
    const logsBeforeBind = await reqJson('GET', `/api/admin/system/logs?account=uid:${rinkaId}&pageSize=10`, null, rinkaCookie);
    assert.strictEqual(logsBeforeBind.status, 200);
    assert.strictEqual(logsBeforeBind.body.total, 201, `预期 200 历史日志 + 1 登录日志 = 201，实际 ${logsBeforeBind.body.total}`);
    const totalAllLogs = await reqJson('GET', '/api/admin/system/logs?pageSize=10', null, rinkaCookie);
    assert.strictEqual(totalAllLogs.body.total, 201, '全部既有日志都应归属 Rinka1019');

    console.log('4. 验证 Rinka1019 首次绑定永久唯一 ID 及二次修改被永久拒绝...');
    const bindBad = await reqJson('POST', '/api/auth/account-uid', { account_uid: 'a' }, rinkaCookie);
    assert.strictEqual(bindBad.status, 400);
    const bindOk = await reqJson('POST', '/api/auth/account-uid', { account_uid: 'XJTUFA_001' }, rinkaCookie);
    assert.strictEqual(bindOk.status, 200);
    assert.strictEqual(bindOk.body.account_uid, 'XJTUFA_001');
    assert.strictEqual(bindOk.body.user.needs_account_uid, false);

    // 二次修改必须返回 403
    const bindAgain = await reqJson('POST', '/api/auth/account-uid', { account_uid: 'XJTUFA_999' }, rinkaCookie);
    assert.strictEqual(bindAgain.status, 403, '唯一 ID 一经填写应永久不可更改');

    // 验证既有 200 条历史日志也同步补全了唯一 ID XJTUFA_001
    const logsAfterBind = await reqJson('GET', `/api/admin/system/logs?account=uid:${rinkaId}&pageSize=50`, null, rinkaCookie);
    assert.strictEqual(logsAfterBind.body.total, 202);
    assert.ok(logsAfterBind.body.items.every((l) => l.account_uid === 'XJTUFA_001'), '所有归属日志均应带永久唯一 ID');

    console.log('5. 验证新增赛务管理员账号（支持中文所有人、不设唯一 ID、用户名不区分大小写防重）...');
    const dupCaseUser = await reqJson(
      'POST',
      '/api/admin/system/users',
      {
        username: 'rinka1019',
        owner_name: '测试重复',
        department: '竞赛部',
        role: 'match_admin',
        password: 'MatchPass@400',
      },
      rinkaCookie
    );
    assert.strictEqual(dupCaseUser.status, 409, '仅大小写不同的重复用户名应返回 409');

    const createMatchAdmin = await reqJson(
      'POST',
      '/api/admin/system/users',
      {
        username: 'match_op_01',
        owner_name: '张伟同学',
        department: '竞赛部',
        role: 'match_admin',
        password: 'MatchPass@400',
      },
      rinkaCookie
    );
    assert.strictEqual(createMatchAdmin.status, 201);

    const usersList = await reqJson('GET', '/api/admin/system/users', null, rinkaCookie);
    assert.strictEqual(usersList.status, 200);
    const createdRow = usersList.body.items.find((u) => u.username === 'match_op_01');
    assert.ok(createdRow);
    assert.strictEqual(createdRow.account_uid, '', '新增账号时唯一 ID 必须为空');
    assert.strictEqual(createdRow.owner_name, '张伟同学', '所有人中文字段应正确保存与返回');
    assert.strictEqual('display_name' in createdRow, false, '用户列表不应再返回 display_name');

    // 新账号首次登录
    const loginM = await reqJson('POST', '/api/auth/login', {
      username: 'match_op_01',
      password: 'MatchPass@400',
    });
    assert.strictEqual(loginM.status, 200);
    assert.strictEqual(loginM.body.user.needs_account_uid, true);
    const matchCookie = loginM.cookie;

    // 尝试绑定已被占用的唯一 ID（大小写不敏感）应返回 409
    const bindDup = await reqJson('POST', '/api/auth/account-uid', { account_uid: 'xjtufa_001' }, matchCookie);
    assert.strictEqual(bindDup.status, 409, '重复唯一 ID 应返回 409');

    // 绑定合法唯一 ID 成功
    const bindM = await reqJson('POST', '/api/auth/account-uid', { account_uid: 'MATCH_007' }, matchCookie);
    assert.strictEqual(bindM.status, 200);
    assert.strictEqual(bindM.body.account_uid, 'MATCH_007');

    console.log('6. 验证更改用户名不影响唯一 ID，也不影响日志归属...');
    const renameRes = await reqJson(
      'PUT',
      `/api/admin/system/users/${rinkaId}`,
      {
        username: 'RinkaRenamed',
        department: '主席团',
        role: 'superadmin',
        is_active: true,
      },
      rinkaCookie
    );
    assert.strictEqual(renameRes.status, 200);
    assert.strictEqual(renameRes.body.user.username, 'RinkaRenamed');
    assert.strictEqual(renameRes.body.user.account_uid, 'XJTUFA_001', '改用户名后唯一 ID 必须保持不变');

    // 检查日志筛选：按 uid:<rinkaId> 应仍包含全部 200+ 条日志，且实时显示新用户名与永久 ID
    const logsAfterRename = await reqJson('GET', `/api/admin/system/logs?account=uid:${rinkaId}&pageSize=50`, null, rinkaCookie);
    assert.ok(logsAfterRename.body.total >= 204, `改名后该账号全部历史与新增日志都应完整归属（当前 ${logsAfterRename.body.total} 条）`);
    assert.ok(
      logsAfterRename.body.items.every((l) => l.username === 'RinkaRenamed' && l.account_uid === 'XJTUFA_001'),
      '日志应动态呈现最新用户名与永久唯一 ID'
    );

    console.log('7. 验证三级权限范围保持不变（高级管理员 / 中级管理员 / 赛务管理员）...');
    // 赛务管理员：禁止访问新闻与系统设置，允许访问赛事与球队
    const mNews = await reqJson('GET', '/api/admin/news', null, matchCookie);
    assert.strictEqual(mNews.status, 403, '赛务管理员不可访问新闻管理');
    const mSys = await reqJson('GET', '/api/admin/system/users', null, matchCookie);
    assert.strictEqual(mSys.status, 403, '赛务管理员不可访问账号管理');
    const mTeams = await reqJson('GET', '/api/admin/teams', null, matchCookie);
    assert.strictEqual(mTeams.status, 200, '赛务管理员可访问球队管理');

    // 中级管理员：允许访问新闻，禁止访问系统设置与删除日志
    const loginMid = await reqJson('POST', '/api/auth/login', {
      username: 'mid_staff',
      password: 'MidPass@400',
    });
    assert.strictEqual(loginMid.status, 200);
    assert.strictEqual(loginMid.body.user.needs_account_uid, true, '既有中级管理员也拥有一次填写唯一 ID 的机会');
    const midCookie = loginMid.cookie;
    const midNews = await reqJson('GET', '/api/admin/news', null, midCookie);
    assert.strictEqual(midNews.status, 200, '中级管理员可访问新闻管理');
    const midUsers = await reqJson('GET', '/api/admin/system/users', null, midCookie);
    assert.strictEqual(midUsers.status, 403, '中级管理员不可访问账号管理');
    const midDelLog = await reqJson('DELETE', '/api/admin/system/logs/1', null, midCookie);
    assert.strictEqual(midDelLog.status, 403, '中级管理员不可删除操作日志');

    console.log('8. 验证比赛赛程预设场地与自定义场地读写正常...');
    const t1 = await reqJson('POST', '/api/admin/teams', { name: '彭康书院足球队', category: '书院足球队' }, rinkaCookie);
    const t2 = await reqJson('POST', '/api/admin/teams', { name: '仲英书院足球队', category: '书院足球队' }, rinkaCookie);
    const ar = await reqJson(
      'POST',
      '/api/admin/archives',
      {
        academic_year: '2025-2026学年',
        event_type: '春季联赛',
        event_status: '进行中',
        title: '2026春季测试杯',
        event_date: '2026-04-01',
      },
      rinkaCookie
    );
    await reqJson(
      'POST',
      `/api/admin/archives/${ar.body.id}/teams/batch`,
      { team_ids: [t1.body.id, t2.body.id], group_name: 'A组' },
      rinkaCookie
    );
    const mPreset = await reqJson(
      'POST',
      `/api/admin/archives/${ar.body.id}/matches`,
      {
        match_no: '1',
        stage: '小组赛',
        round_name: '第1轮',
        match_time: '2026-04-02 12:30',
        venue: '创新港校区-1号巨构东侧足球场',
        home_team_id: t1.body.id,
        away_team_id: t2.body.id,
        status: 'scheduled',
      },
      rinkaCookie
    );
    assert.strictEqual(mPreset.status, 201);
    const mCustom = await reqJson(
      'POST',
      `/api/admin/archives/${ar.body.id}/matches`,
      {
        match_no: '2',
        stage: '小组赛',
        round_name: '第2轮',
        match_time: '2026-04-05 12:30',
        venue: '雁塔校区足球场',
        home_team_id: t2.body.id,
        away_team_id: t1.body.id,
        status: 'scheduled',
      },
      rinkaCookie
    );
    assert.strictEqual(mCustom.status, 201);

    const archDetail = await reqJson('GET', `/api/admin/archives/${ar.body.id}/competition`, null, rinkaCookie);
    const venues = archDetail.body.matches.map((m) => m.venue).sort();
    assert.deepStrictEqual(venues, ['创新港校区-1号巨构东侧足球场', '雁塔校区足球场']);

    console.log('8.5. 验证资料下载发布部门新增与修改保存正常...');
    const resCreate = await reqJson(
      'POST',
      '/api/admin/resources',
      {
        title: '2026春季赛竞赛规程',
        category: '竞赛规程',
        author_name: '竞赛部',
        storage_type: 'external',
        file_url: 'https://example.com/rules.pdf',
      },
      rinkaCookie
    );
    assert.strictEqual(resCreate.status, 201);
    const resUpd = await reqJson(
      'PUT',
      `/api/admin/resources/${resCreate.body.id}`,
      {
        title: '2026春季赛竞赛规程（修订）',
        category: '竞赛规程',
        author_name: '秘书处',
        storage_type: 'external',
        file_url: 'https://example.com/rules-v2.pdf',
      },
      rinkaCookie
    );
    assert.strictEqual(resUpd.status, 200);
    const resList = await reqJson('GET', '/api/admin/resources', null, rinkaCookie);
    const savedRes = resList.body.items.find((r) => r.id === resCreate.body.id);
    assert.ok(savedRes);
    assert.strictEqual(savedRes.author_name, '秘书处', '资料下载发布部门应正确保存与更新');

    console.log('9. 重启服务器验证日志迁移幂等性（不再篡改新账号的日志归属）...');
    await stopServer(server);
    server = await startServer();

    const logsMatchOp = await reqJson(
      'GET',
      `/api/admin/system/logs?account=uid:${createdRow.id}&pageSize=20`,
      null,
      rinkaCookie
    );
    assert.strictEqual(logsMatchOp.status, 200);
    assert.ok(logsMatchOp.body.total >= 2, '重启后新账号的日志归属不应被覆盖');
    assert.ok(logsMatchOp.body.items.every((l) => l.account_uid === 'MATCH_007'));

    console.log('=== ALL v4.0.0 E2E ASSERTIONS PASSED! ===');
  } finally {
    await stopServer(server);
    fs.rmSync(SCRATCH_DATA, { recursive: true, force: true });
    fs.rmSync(SCRATCH_UPLOADS, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('E2E TEST FAILED:', err);
  process.exit(1);
});
