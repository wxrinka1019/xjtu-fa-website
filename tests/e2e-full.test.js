const fs = require('fs');
const path = require('path');
const http = require('http');
const assert = require('assert');
const { spawn } = require('child_process');
const AdmZip = require('adm-zip');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const NODE_BIN = process.execPath;
const SCRATCH_DATA = path.join(__dirname, 'e2e_v500_data');
const SCRATCH_UPLOADS = path.join(__dirname, 'e2e_v500_uploads');
const PORT = 39500;

fs.rmSync(SCRATCH_DATA, { recursive: true, force: true });
fs.rmSync(SCRATCH_UPLOADS, { recursive: true, force: true });
fs.mkdirSync(SCRATCH_DATA, { recursive: true });
fs.mkdirSync(SCRATCH_UPLOADS, { recursive: true });

function reqRaw(method, urlPath, body = null, cookie = '', extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const payload = body !== null ? JSON.stringify(body) : null;
    const headers = { ...extraHeaders };
    if (payload !== null) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    if (cookie) headers.Cookie = cookie;
    const req = http.request(
      { hostname: '127.0.0.1', port: PORT, path: urlPath, method, headers },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const raw = buf.toString('utf8');
          let json = null;
          try {
            json = JSON.parse(raw);
          } catch (_) {
            json = null;
          }
          const setCookies = res.headers['set-cookie'] || [];
          const nextCookie = setCookies.map((s) => s.split(';')[0]).join('; ');
          resolve({ status: res.statusCode, headers: res.headers, raw, buf, body: json, cookie: nextCookie || cookie });
        });
      }
    );
    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

function reqMultipart(urlPath, fieldName, fileName, fileBuffer, contentType, cookie = '') {
  return new Promise((resolve, reject) => {
    const boundary = '----XJTUFAFormBoundary7MA4YWxkTrZu0gW';
    const headerPart = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${fileName}"\r\nContent-Type: ${contentType}\r\n\r\n`,
      'utf8'
    );
    const footerPart = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
    const fullBody = Buffer.concat([headerPart, fileBuffer, footerPart]);
    const headers = {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'Content-Length': fullBody.length,
    };
    if (cookie) headers.Cookie = cookie;
    const req = http.request(
      { hostname: '127.0.0.1', port: PORT, path: urlPath, method: 'POST', headers },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const raw = buf.toString('utf8');
          let json = null;
          try { json = JSON.parse(raw); } catch (_) { json = null; }
          resolve({ status: res.statusCode, headers: res.headers, raw, buf, body: json });
        });
      }
    );
    req.on('error', reject);
    req.write(fullBody);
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
        INIT_ADMIN_PASSWORD: 'TestPassword@500',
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
    child.stderr.on('data', (d) => (logs += d.toString()));
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited early (${code}):\n${logs}`));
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

async function run() {
  const server = await startServer();
  try {
    console.log('1. 登录高级管理员并绑定永久唯一 ID...');
    const login = await reqRaw('POST', '/api/auth/login', { username: 'rinka1019', password: 'TestPassword@500' });
    assert.strictEqual(login.status, 200);
    const cookie = login.cookie;
    const bind = await reqRaw('POST', '/api/auth/account-uid', { account_uid: 'XJTU500' }, cookie);
    assert.strictEqual(bind.status, 200);

    console.log('2. 验证原生 Excel (.xlsx) 模板（学号文本格式、照片列、下拉验证、无个人简介）与内嵌照片解析导入...');
    const tpl = await reqRaw('GET', '/api/admin/players/import-template', null, cookie);
    assert.strictEqual(tpl.status, 200);
    assert.ok(
      String(tpl.headers['content-type'] || '').includes('spreadsheetml.sheet'),
      '模板应为原生 .xlsx MIME 类型'
    );
    assert.strictEqual(tpl.buf[0], 0x50);
    assert.strictEqual(tpl.buf[1], 0x4b);
    const tplZip = new AdmZip(tpl.buf);
    const stylesXml = tplZip.readAsText('xl/styles.xml');
    const sheetXml = tplZip.readAsText('xl/worksheets/sheet1.xml');
    assert.ok(stylesXml.includes('numFmtId="49"'), 'styles.xml 必须包含文本格式 numFmtId="49" (@)');
    assert.ok(sheetXml.includes('min="3" max="3"') && sheetXml.includes('style="2"'), '学号列必须绑定文本样式 s="2"');
    assert.ok(sheetXml.includes('sqref="F2:F500"') && sheetXml.includes('"现役,退役"'), '生涯状态列必须有原生下拉验证');
    assert.ok(sheetXml.includes('sqref="G2:G500"') && sheetXml.includes('"否,是"'), '足球特长生列必须有原生下拉验证');
    assert.ok(sheetXml.includes('>照片<'), '模板必须包含「照片」列');
    assert.ok(!sheetXml.includes('个人简介'), '模板不得包含「个人简介」列');

    // 测试上传含标准 Excel 锚定照片 + WPS DISPIMG 照片的 .xlsx 解析
    const samplePng = fs.readFileSync(path.join(PROJECT_ROOT, 'public', 'assets', 'share-default.png'));
    const customXlsx = new AdmZip(tpl.buf);
    customXlsx.addFile('xl/media/image1.png', samplePng);
    customXlsx.addFile('xl/media/image2.png', samplePng);
    customXlsx.addFile(
      'xl/worksheets/_rels/sheet1.xml.rels',
      Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>',
        'utf8'
      )
    );
    customXlsx.addFile(
      'xl/drawings/drawing1.xml',
      Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:twoCellAnchor><xdr:from><xdr:col>4</xdr:col><xdr:row>1</xdr:row></xdr:from><xdr:pic><xdr:blipFill><a:blip r:embed="rId1"/></xdr:blipFill></xdr:pic></xdr:twoCellAnchor></xdr:wsDr>',
        'utf8'
      )
    );
    customXlsx.addFile(
      'xl/drawings/_rels/drawing1.xml.rels',
      Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/></Relationships>',
        'utf8'
      )
    );
    // 同时给第 3 行（李四）注入 WPS DISPIMG 引用
    const patchedSheet = sheetXml.replace(
      '<c r="E3" t="inlineStr" s="3"><is><t xml:space="preserve"></t></is></c>',
      '<c r="E3" t="str" s="3"><f>DISPIMG("ID_WPS_001",1)</f><v>=DISPIMG("ID_WPS_001",1)</v></c>'
    );
    customXlsx.updateFile('xl/worksheets/sheet1.xml', Buffer.from(patchedSheet, 'utf8'));
    customXlsx.addFile(
      'xl/cellimages.xml',
      Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><etc:cellImages xmlns:etc="http://www.wps.cn/officeDocument/2017/etCustomData" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><etc:cellImage><xdr:pic xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"><xdr:nvPicPr><xdr:cNvPr id="1" name="ID_WPS_001"/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId9"/></xdr:blipFill></xdr:pic></etc:cellImage></etc:cellImages>',
        'utf8'
      )
    );
    customXlsx.addFile(
      'xl/_rels/cellimages.xml.rels',
      Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image2.png"/></Relationships>',
        'utf8'
      )
    );

    const parseRes = await reqMultipart(
      '/api/admin/players/parse-xlsx',
      'file',
      'players-with-photos.xlsx',
      customXlsx.toBuffer(),
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      cookie
    );
    assert.strictEqual(parseRes.status, 200);
    assert.strictEqual(parseRes.body.rows.length, 2);
    assert.strictEqual(parseRes.body.extracted_photos_count, 2, '应自动提取 Excel 锚定照片与 WPS DISPIMG 照片共 2 张');
    assert.ok(parseRes.body.rows[0].photo_url.startsWith('/uploads/images/imp-'), '第 1 行 Excel 锚定照片应入盘');
    assert.ok(parseRes.body.rows[1].photo_url.startsWith('/uploads/images/imp-'), '第 2 行 WPS DISPIMG 照片应入盘');
    assert.strictEqual(parseRes.body.rows[0].student_id, '2231234567');

    const tHome = await reqRaw('POST', '/api/admin/teams', { name: '彭康书院足球队', name_en: 'Pengkang College FC', category: '书院足球队' }, cookie);
    const tAway = await reqRaw('POST', '/api/admin/teams', { name: '仲英书院足球队', name_en: 'Zhongying College FC', category: '书院足球队' }, cookie);
    const tHt1 = await reqRaw('POST', '/api/admin/teams', { name: '陕西队', category: '老乡杯足球队' }, cookie);
    const tHt2 = await reqRaw('POST', '/api/admin/teams', { name: '江苏队', category: '老乡杯足球队' }, cookie);
    assert.strictEqual(tHome.status, 201);
    assert.strictEqual(tAway.status, 201);

    // 验证带 extracted photo_url 的批量导入
    const impXlsx = await reqRaw(
      'POST',
      '/api/admin/players/batch-import',
      { duplicate_mode: 'skip', rows: parseRes.body.rows },
      cookie
    );
    assert.strictEqual(impXlsx.status, 200);
    assert.strictEqual(impXlsx.body.created, 2);
    const afterXlsxList = await reqRaw('GET', '/api/admin/players', null, cookie);
    const zhangSan = afterXlsxList.body.items.find((p) => p.student_id === '2231234567');
    assert.ok(zhangSan && zhangSan.photo_url === parseRes.body.rows[0].photo_url, '内嵌照片 URL 应成功保存到球员表');

    const imp1 = await reqRaw(
      'POST',
      '/api/admin/players/batch-import',
      {
        duplicate_mode: 'skip',
        rows: [
          { name: '王一', jersey_number: '10', student_id: '2230001', class_name: '电类2301', career_status: '现役', is_special_athlete: '是', college_team: '彭康书院足球队', hometown_teams: '陕西队/江苏队' },
          { name: '李二', jersey_number: '7', student_id: '2230002', class_name: '机类2302', career_status: '现役', is_special_athlete: '否', college_team: '彭康书院足球队', hometown_teams: '陕西队' },
          { name: '陈三', jersey_number: '9', student_id: '2230003', class_name: '计试2301', career_status: '现役', is_special_athlete: '否', college_team: '仲英书院足球队', hometown_teams: '江苏队' },
        ],
      },
      cookie
    );
    assert.strictEqual(imp1.status, 200);
    assert.strictEqual(imp1.body.created, 3);

    // 重复导入 skip 测试
    const impSkip = await reqRaw(
      'POST',
      '/api/admin/players/batch-import',
      {
        duplicate_mode: 'skip',
        rows: [{ name: '王一', jersey_number: '99', student_id: '2230001', college_team: '彭康书院足球队' }],
      },
      cookie
    );
    assert.strictEqual(impSkip.body.skipped, 1);
    assert.strictEqual(impSkip.body.created, 0);

    // 重复导入 update 测试
    const impUpd = await reqRaw(
      'POST',
      '/api/admin/players/batch-import',
      {
        duplicate_mode: 'update',
        rows: [{ name: '王一', jersey_number: '11', student_id: '2230001', class_name: '电类2301', is_special_athlete: '是', college_team: '彭康书院足球队', hometown_teams: '陕西队/江苏队' }],
      },
      cookie
    );
    assert.strictEqual(impUpd.body.updated, 1);

    const pList = await reqRaw('GET', '/api/admin/players', null, cookie);
    const pA = pList.body.items.find((p) => p.student_id === '2230001');
    const pB = pList.body.items.find((p) => p.student_id === '2230002');
    const pC = pList.body.items.find((p) => p.student_id === '2230003');
    assert.strictEqual(pA.jersey_number, '11');
    assert.strictEqual(pA.hometown_teams.length, 2, '多支老乡杯球队应自动匹配');

    console.log('3. 验证裁判员 CRUD、赛程裁判组指派（含照片/等级/四官简称）与执裁场次自动统计...');
    const ref1 = await reqRaw('POST', '/api/admin/referees', { name: '赵裁判', level: '国家二级裁判', student_id: '2220101', status: '在任', photo_url: '/uploads/images/ref1.png' }, cookie);
    const ref2 = await reqRaw('POST', '/api/admin/referees', { name: '钱边裁', level: '校级裁判', status: '在任' }, cookie);
    const ref3 = await reqRaw('POST', '/api/admin/referees', { name: '孙边裁', level: '校级裁判', status: '在任' }, cookie);
    const ref4 = await reqRaw('POST', '/api/admin/referees', { name: '周四官', level: '校级裁判', status: '在任' }, cookie);
    assert.strictEqual(ref1.status, 201);

    console.log('4. 验证纪律停赛与黄牌预警（红牌停赛 1 场 + 累计 2 黄停赛 1 场）及 H2H 历史交锋...');
    const arch = await reqRaw(
      'POST',
      '/api/admin/archives',
      {
        academic_year: '2025-2026学年',
        event_type: '春季联赛',
        event_status: '进行中',
        yellow_suspend_threshold: 2,
        title: '2026春季交大杯',
        title_en: '2026 XJTU Spring Cup',
        event_date: '2026-04-01',
      },
      cookie
    );
    assert.strictEqual(arch.status, 201);
    const archId = arch.body.id;

    await reqRaw('POST', `/api/admin/archives/${archId}/teams/batch`, { team_ids: [tHome.body.id, tAway.body.id], group_name: 'A组' }, cookie);

    // 第 1 场已完赛：彭康 2:1 仲英（王一 1 黄 -> 预警；李二 1 红 -> 停赛）
    const m1 = await reqRaw(
      'POST',
      `/api/admin/archives/${archId}/matches`,
      {
        match_no: '1',
        stage: '小组赛',
        round_name: 'A组第1轮',
        match_time: '2026-04-05 14:00',
        venue: '兴庆校区-东南足球场',
        home_team_id: tHome.body.id,
        away_team_id: tAway.body.id,
        status: 'completed',
        home_score: 2,
        away_score: 1,
        referee_id: ref1.body.id,
        assistant_referee_1_id: ref2.body.id,
        assistant_referee_2_id: ref3.body.id,
        fourth_official_id: ref4.body.id,
      },
      cookie
    );
    assert.strictEqual(m1.status, 201);

    await reqRaw('POST', `/api/admin/matches/${m1.body.id}/events`, { team_id: tHome.body.id, event_type: 'goal', minute: 15, player_id: pA.id }, cookie);
    await reqRaw('POST', `/api/admin/matches/${m1.body.id}/events`, { team_id: tHome.body.id, event_type: 'yellow_card', minute: 30, player_id: pA.id }, cookie);
    await reqRaw('POST', `/api/admin/matches/${m1.body.id}/events`, { team_id: tHome.body.id, event_type: 'red_card', minute: 65, player_id: pB.id }, cookie);

    const compAfterM1 = await reqRaw('GET', `/api/public/archives/${archId}`);
    assert.strictEqual(compAfterM1.status, 200);
    assert.strictEqual(compAfterM1.body.item.competition.event_status, '进行中', '竞赛数据应携带 event_status 供停赛条件展示');
    const disc1 = compAfterM1.body.item.competition.discipline;
    assert.strictEqual(disc1.yellow_suspend_threshold, 2);
    assert.strictEqual(disc1.suspended.length, 1, '第1场后应有 1 人红牌停赛');
    assert.strictEqual(disc1.suspended[0].player_id, pB.id);
    assert.strictEqual(disc1.suspended[0].trigger_type, 'red', '红牌停赛应标记 trigger_type=red');
    assert.strictEqual(disc1.warned.length, 1, '第1场后应有 1 人黄牌预警');
    assert.strictEqual(disc1.warned[0].player_id, pA.id);

    // 第 2 场已完赛：仲英 1:1 彭康（李二停赛执行完毕解除；王一再拿第 2 张黄牌 -> 触发累计 2 黄停赛！）
    const m2 = await reqRaw(
      'POST',
      `/api/admin/archives/${archId}/matches`,
      {
        match_no: '2',
        stage: '小组赛',
        round_name: '第2轮',
        match_time: '2026-04-12 15:30',
        venue: '创新港校区-1号巨构东侧足球场',
        home_team_id: tAway.body.id,
        away_team_id: tHome.body.id,
        status: 'completed',
        home_score: 1,
        away_score: 1,
        referee_id: ref1.body.id,
      },
      cookie
    );
    await reqRaw('POST', `/api/admin/matches/${m2.body.id}/events`, { team_id: tHome.body.id, event_type: 'yellow_card', minute: 50, player_id: pA.id }, cookie);

    // 第 3 场未开始（用于测试日历 & .ics & H2H）
    const m3 = await reqRaw(
      'POST',
      `/api/admin/archives/${archId}/matches`,
      {
        match_no: '3',
        stage: '淘汰赛',
        round_name: '总决赛',
        match_time: '2026-04-20 12:30',
        venue: '兴庆校区-西南足球场',
        home_team_id: tHome.body.id,
        away_team_id: tAway.body.id,
        status: 'scheduled',
      },
      cookie
    );

    const compAfterM2 = await reqRaw('GET', `/api/public/archives/${archId}`);
    const disc2 = compAfterM2.body.item.competition.discipline;
    assert.strictEqual(disc2.suspended.length, 1, '第2场后李二停赛期满，王一累计2黄停赛');
    assert.strictEqual(disc2.suspended[0].player_id, pA.id);
    assert.ok(disc2.suspended[0].reason.includes('2'), '停赛原因应说明累计 2 张黄牌');
    assert.strictEqual(disc2.warned.length, 0);

    // 检查裁判统计
    const refsRes = await reqRaw('GET', '/api/admin/referees', null, cookie);
    const ref1Row = refsRes.body.items.find((r) => r.id === ref1.body.id);
    assert.strictEqual(ref1Row.main_count, 2, '赵裁判应主裁 2 场');
    assert.strictEqual(ref1Row.total_count, 2);

    // 检查比赛详情（裁判组 + H2H + Recent Form）
    const mDetail = await reqRaw('GET', `/api/public/matches/${m3.body.id}`);
    assert.strictEqual(mDetail.status, 200);
    assert.strictEqual(mDetail.body.item.h2h.total, 2, '两队历史交锋应为 2 场');
    assert.strictEqual(mDetail.body.item.h2h.home_wins, 1);
    assert.strictEqual(mDetail.body.item.h2h.draws, 1);
    assert.strictEqual(mDetail.body.item.h2h.away_wins, 0);
    assert.strictEqual(mDetail.body.item.h2h.home_goals, 3);
    assert.strictEqual(mDetail.body.item.h2h.away_goals, 2);
    assert.strictEqual(mDetail.body.item.recent_form.home.length, 2);
    assert.strictEqual(mDetail.body.item.recent_form.away.length, 2);

    const m1Detail = await reqRaw('GET', `/api/public/matches/${m1.body.id}`);
    assert.strictEqual(m1Detail.body.item.referee_name, '赵裁判');
    assert.strictEqual(m1Detail.body.item.assistant_referee_1_name, '钱边裁');
    assert.strictEqual(m1Detail.body.item.fourth_official_name, '周四官');
    assert.ok(Array.isArray(m1Detail.body.item.referee_crew) && m1Detail.body.item.referee_crew.length === 4, '应返回完整 4 人裁判组结构');
    assert.deepStrictEqual(
      m1Detail.body.item.referee_crew.map((x) => x.role),
      ['主裁判', '第一助理裁判', '第二助理裁判', '第四官员'],
      '裁判组必须严格按主裁判、第一助理裁判、第二助理裁判、第四官员排序且输出全称'
    );
    assert.strictEqual(m1Detail.body.item.referee_crew[0].photo_url, '/uploads/images/ref1.png');
    assert.strictEqual(m1Detail.body.item.referee_crew[0].level, '国家二级裁判');

    console.log('4.5. 验证公开裁判员列表（含照片、级别从高到低+拼音排序、默认隐藏离任）、精细化详情页与全站隐私隔离...');
    const refInactive = await reqRaw('POST', '/api/admin/referees', { name: '陈离任', level: '国家一级裁判', status: '离任' }, cookie);
    const refLv2An = await reqRaw('POST', '/api/admin/referees', { name: '安二裁', level: '国家二级裁判', status: '在任' }, cookie);
    assert.strictEqual(refInactive.status, 201);
    assert.strictEqual(refLv2An.status, 201);

    const pubRefs = await reqRaw('GET', '/api/public/referees');
    assert.strictEqual(pubRefs.status, 200);
    assert.strictEqual(pubRefs.body.items.length, 5, '默认应隐藏离任裁判员');
    assert.deepStrictEqual(
      pubRefs.body.items.map((r) => r.name),
      ['安二裁', '赵裁判', '钱边裁', '孙边裁', '周四官'],
      '公开裁判列表必须按级别从高到低，同级别内部按姓名汉语拼音首字母排列'
    );
    const pubRefsAll = await reqRaw('GET', '/api/public/referees?include_inactive=1');
    assert.strictEqual(pubRefsAll.status, 200);
    assert.strictEqual(pubRefsAll.body.items.length, 6, '勾选显示离任裁判员后应返回全部 6 人');
    assert.deepStrictEqual(
      pubRefsAll.body.items.map((r) => r.name),
      ['陈离任', '安二裁', '赵裁判', '钱边裁', '孙边裁', '周四官'],
      '显示离任裁判员后仍应严格按级别从高到低、同级别按拼音排列'
    );

    const adminRefsActiveOnly = await reqRaw('GET', '/api/admin/referees?include_inactive=0', null, cookie);
    assert.strictEqual(adminRefsActiveOnly.status, 200);
    assert.deepStrictEqual(
      adminRefsActiveOnly.body.items.map((r) => r.name),
      ['安二裁', '赵裁判', '钱边裁', '孙边裁', '周四官'],
      '后台默认隐藏离任裁判员且按级别+拼音排序'
    );
    const adminCompRefs = await reqRaw('GET', `/api/admin/archives/${archId}/competition`, null, cookie);
    assert.deepStrictEqual(
      adminCompRefs.body.referees.map((r) => r.name),
      ['陈离任', '安二裁', '赵裁判', '钱边裁', '孙边裁', '周四官'],
      '后台添加裁判组接口选项必须按级别从高到低、同级别按拼音首字母排列'
    );

    const zhaoRow = pubRefs.body.items.find((r) => r.name === '赵裁判');
    assert.strictEqual(zhaoRow.photo_url, '/uploads/images/ref1.png', '裁判员一级列表应返回照片 URL');
    assert.strictEqual(zhaoRow.student_id, undefined, '公开裁判列表严禁泄露学号');
    assert.strictEqual(zhaoRow.contact, undefined, '公开裁判列表严禁泄露联系方式');

    const pubRefDetail = await reqRaw('GET', `/api/public/referees/${ref1.body.id}`);
    assert.strictEqual(pubRefDetail.status, 200);
    assert.strictEqual(pubRefDetail.body.item.name, '赵裁判');
    assert.strictEqual(pubRefDetail.body.item.stats.main_count, 2);
    assert.strictEqual(pubRefDetail.body.item.stats.completed_count, 2);
    assert.strictEqual(pubRefDetail.body.item.stats.tournaments_count, 1);
    assert.strictEqual(pubRefDetail.body.item.stats.yellow_cards_issued, 2);
    assert.strictEqual(pubRefDetail.body.item.stats.red_cards_issued, 1);
    assert.strictEqual(pubRefDetail.body.item.tournaments.length, 1);
    assert.strictEqual(pubRefDetail.body.item.matches.length, 2);
    assert.strictEqual(pubRefDetail.body.item.matches[0].id, m2.body.id, '执裁记录必须按时间由近及远排列（4月12日在4月5日之前）');
    assert.strictEqual(pubRefDetail.body.item.matches[1].id, m1.body.id);
    assert.strictEqual(pubRefDetail.body.item.matches[0].referee_role, '主裁判');
    assert.strictEqual(pubRefDetail.body.item.student_id, undefined);

    // 全面隐私核验 + 拼音排序 & 退役球员默认隐藏但保留生涯进球榜验证
    const retiredPl = await reqRaw(
      'POST',
      '/api/admin/players',
      { name: '安退役', jersey_number: '88', career_status: '退役', college_team_id: tHome.body.id },
      cookie
    );
    assert.strictEqual(retiredPl.status, 201);
    await reqRaw('POST', `/api/admin/matches/${m1.body.id}/events`, { team_id: tHome.body.id, event_type: 'goal', minute: 77, player_id: retiredPl.body.id }, cookie);

    const pubPlayersDefault = await reqRaw('GET', '/api/public/players');
    assert.strictEqual(pubPlayersDefault.status, 200);
    assert.ok(pubPlayersDefault.body.items.every((p) => p.student_id === undefined && p.class_name === undefined), '公开球员列表不得暴露学号和班级');
    assert.ok(pubPlayersDefault.body.items.every((p) => p.career_status !== '退役'), '默认不显示退役球员');
    assert.ok(
      pubPlayersDefault.body.career_top_scorers.some((s) => s.id === retiredPl.body.id && s.goals === 1),
      '退役球员的进球数据必须依然保留在生涯进球榜上'
    );
    assert.ok(
      pubPlayersDefault.body.career_top_scorers.length > 0 &&
        typeof pubPlayersDefault.body.career_top_scorers[0].penalty_goals === 'number' &&
        typeof pubPlayersDefault.body.career_top_scorers[0].team_logo === 'string',
      '生涯进球榜应返回 penalty_goals 数值与 team_logo 字符串'
    );
    const defaultNames = pubPlayersDefault.body.items.map((p) => p.name);
    assert.ok(defaultNames.indexOf('陈三') < defaultNames.indexOf('李二') && defaultNames.indexOf('李二') < defaultNames.indexOf('王一'), '球员应按汉语拼音首字母排列（陈 < 李 < 王）');

    const pubPlayersWithRetired = await reqRaw('GET', '/api/public/players?include_retired=1');
    assert.strictEqual(pubPlayersWithRetired.status, 200);
    assert.strictEqual(pubPlayersWithRetired.body.items[0].name, '安退役', '勾选显示退役球员后，安退役（A）应按拼音排在最前');

    const pubPlayerBySid = await reqRaw('GET', '/api/public/players?q=2230001');
    assert.strictEqual(pubPlayerBySid.body.items.length, 0, '公开球员搜索不得通过学号探测球员');

    const pubPlayerDetail = await reqRaw('GET', `/api/public/players/${pA.id}`);
    assert.strictEqual(pubPlayerDetail.status, 200);
    assert.strictEqual(pubPlayerDetail.body.item.student_id, undefined, '公开球员详情不得暴露学号');
    assert.strictEqual(pubPlayerDetail.body.item.class_name, undefined, '公开球员详情不得暴露班级');
    assert.ok(
      Array.isArray(pubPlayerDetail.body.item.goal_records_by_archive) &&
        pubPlayerDetail.body.item.goal_records_by_archive.length > 0 &&
        typeof pubPlayerDetail.body.item.goal_records_by_archive[0].team_logo === 'string' &&
        typeof pubPlayerDetail.body.item.goal_records_by_archive[0].matches[0].penalty_count === 'number',
      '球员详情进球记录应返回 team_logo 与单场 penalty_count'
    );

    const pubTeamDetail = await reqRaw('GET', `/api/public/teams/${tHome.body.id}`);
    assert.strictEqual(pubTeamDetail.status, 200);
    assert.ok(pubTeamDetail.body.item.players.every((p) => p.student_id === undefined && p.class_name === undefined), '公开球队详情不得暴露球员学号和班级');

    const pubArchComp = await reqRaw('GET', `/api/public/archives/${archId}`);
    for (const tm of pubArchComp.body.item.competition.teams || []) {
      assert.ok((tm.players || []).every((p) => p.student_id === undefined && p.class_name === undefined), '公开参赛名单不得暴露学号和班级');
      assert.ok((tm.officials || []).every((o) => o.student_id === undefined && o.class_name === undefined && o.contact === undefined), '公开球队官员不得暴露学号、班级和联系方式');
    }

    const searchBySid = await reqRaw('GET', '/api/public/search?q=2230001');
    assert.strictEqual(searchBySid.body.players.length, 0, '全站公开搜索不得按学号反查球员');
    const searchByName = await reqRaw('GET', `/api/public/search?q=${encodeURIComponent('王一')}`);
    assert.ok(searchByName.body.players.length >= 1 && searchByName.body.players[0].student_id === undefined && searchByName.body.players[0].class_name === undefined);

    const searchRef = await reqRaw('GET', `/api/public/search?q=${encodeURIComponent('赵裁判')}`);
    assert.strictEqual(searchRef.status, 200);
    assert.ok(Array.isArray(searchRef.body.referees) && searchRef.body.referees.length === 1);
    assert.strictEqual(searchRef.body.referees[0].photo_url, '/uploads/images/ref1.png');

    const pubSite = await reqRaw('GET', '/api/public/site');
    assert.strictEqual(pubSite.status, 200);
    assert.strictEqual(pubSite.body.settings.auto_backup_config, undefined, '公开站点接口不得暴露后台自动备份配置');
    assert.strictEqual(pubSite.body.settings.admin_nav_labels, undefined, '公开站点接口不得暴露后台导航配置');
    assert.strictEqual(pubSite.body.i18n_names.teams['彭康书院足球队'], 'Pengkang College FC', '站点接口应返回球队英文名映射');
    assert.strictEqual(pubSite.body.i18n_names.archives['2026春季交大杯'], '2026 XJTU Spring Cup', '站点接口应返回赛事英文名映射');

    const pubHome = await reqRaw('GET', '/api/public/home');
    assert.strictEqual(pubHome.status, 200);
    assert.strictEqual(pubHome.body.i18n_names.teams['仲英书院足球队'], 'Zhongying College FC', '首页接口应返回球队英文名映射');
    assert.strictEqual(pubHome.body.i18n_names.archives['2026春季交大杯'], '2026 XJTU Spring Cup', '首页接口应返回赛事英文名映射');

    const pubTeamsEn = await reqRaw('GET', '/api/public/teams?q=Pengkang');
    assert.strictEqual(pubTeamsEn.status, 200);
    assert.ok(pubTeamsEn.body.items.some((t) => t.id === tHome.body.id && t.name_en === 'Pengkang College FC'), '球队列表应支持按英文名搜索并返回 name_en');
    assert.strictEqual(pubTeamDetail.body.item.name_en, 'Pengkang College FC', '球队详情应返回 name_en');

    const pubArchEn = await reqRaw('GET', '/api/public/archives?q=Spring%20Cup');
    assert.strictEqual(pubArchEn.status, 200);
    assert.ok(pubArchEn.body.items.some((a) => a.id === archId && a.title_en === '2026 XJTU Spring Cup'), '赛事列表应支持按英文名搜索并返回 title_en');
    assert.strictEqual(pubArchComp.body.item.title_en, '2026 XJTU Spring Cup', '赛事详情应返回 title_en');
    assert.ok(pubArchComp.body.item.competition.matches.some((m) => m.round_name === 'A组第1轮'), '小组赛双下拉组合轮次 A组第1轮 应正确保存并返回');

    const searchByEn = await reqRaw('GET', '/api/public/search?q=Pengkang');
    assert.strictEqual(searchByEn.status, 200);
    assert.ok(searchByEn.body.teams.some((t) => t.id === tHome.body.id && t.name_en === 'Pengkang College FC'), '全站搜索应支持球队英文名检索');

    console.log('4.8. 验证交大足协书院排名（XCR）与 XJTUFA-SUM 精确数学规则（基准1200、4球封顶G、PSO、淘汰赛保护、新生杯50%、每月1日更新与每年8月1日自动衰减）...');
    // 验证当前 2 场春季联赛小组赛后的精确积分（M1: 2026-04-10, M2: 2026-04-12）：
    // M1: 彭康 2:1 仲英 (I=30, G=1.0, We=0.5) => 彭康 1215.00, 仲英 1185.00
    // M2: 仲英 1:1 彭康 (I=30, G=1.0, dr=-30 => We_away=0.4569335) => 仲英 +1.292 => 1186.29, 彭康 1213.71
    // 由于当前时钟（2027-01-02）已过 2026-08-01，即使尚未录入 2026-2027 学年比赛，也应自动结算 25% 回归衰减：
    // 1200 + 0.75 * (1213.708 - 1200) = 1210.28
    assert.strictEqual(pubTeamDetail.body.item.ranking_algorithm, 'XJTUFA-SUM');
    assert.strictEqual(pubTeamDetail.body.item.ranking_system, 'XCR');
    const preRevM2 = pubTeamDetail.body.item.ranking_ledger.find((e) => e.type === 'match' && e.seq === 2);
    assert.ok(preRevM2, '应存在第 2 场小组赛流水');
    assert.strictEqual(preRevM2.rating_after, 1213.71, '2 场小组赛赛后彭康 XCR 积分应为 1213.71');
    const autoRevInit = pubTeamDetail.body.item.ranking_ledger.find((e) => e.type === 'reversion');
    const nowBjInit = new Date(Date.now() + 8 * 60 * 60 * 1000);
    const passed2026Aug1 = nowBjInit.getUTCFullYear() > 2026 || (nowBjInit.getUTCFullYear() === 2026 && nowBjInit.getUTCMonth() + 1 >= 8);
    if (passed2026Aug1) {
      assert.ok(autoRevInit, '超过 2026-08-01 后即使无新学年比赛也应自动触发衰减记录');
      assert.strictEqual(autoRevInit.reversion_date, '2026-08-01');
      assert.strictEqual(autoRevInit.from_season, '2025-2026学年');
      assert.strictEqual(autoRevInit.to_season, '2026-2027学年');
      assert.strictEqual(pubTeamDetail.body.item.stats.ranking_points, 1210.28, '2026-08-01 自动衰减后实时积分应为 1210.28');
    } else {
      assert.strictEqual(pubTeamDetail.body.item.stats.ranking_points, 1213.71);
    }
    assert.strictEqual(pubTeamDetail.body.item.stats.category_rank, 1);
    assert.strictEqual(pubTeamDetail.body.item.stats.rated_matches_count, 2);

    // 验证老乡杯球队不参与 XCR
    const htDetail = await reqRaw('GET', `/api/public/teams/${tHt1.body.id}`);
    assert.strictEqual(htDetail.status, 200);
    assert.strictEqual(htDetail.body.item.stats.ranking_points, 0, '老乡杯球队不计入 XCR 积分');
    assert.strictEqual(htDetail.body.item.stats.category_rank, 0);

    // M4: 春季联赛半决赛（I=45），1:1 点球 4:3 彭康胜（PSO: 胜 0.75 / 负 0.50）
    const mKoPso = await reqRaw(
      'POST',
      `/api/admin/archives/${archId}/matches`,
      {
        match_no: '4',
        stage: '淘汰赛',
        round_name: '半决赛',
        match_time: '2026-04-25 14:00',
        venue: '兴庆校区-东南足球场',
        home_team_id: tHome.body.id,
        away_team_id: tAway.body.id,
        status: 'completed',
        home_score: 1,
        away_score: 1,
        home_penalty_score: 4,
        away_penalty_score: 3,
      },
      cookie
    );
    assert.strictEqual(mKoPso.status, 201);

    // M5: 春季联赛总决赛（I=50），彭康 6:0 仲英（验证 4 球封顶 G=1.45 + 仲英淘汰赛失利不扣分保护）
    const mKoFinal = await reqRaw(
      'POST',
      `/api/admin/archives/${archId}/matches`,
      {
        match_no: '5',
        stage: '淘汰赛',
        round_name: '总决赛',
        match_time: '2026-05-01 16:00',
        venue: '兴庆校区-东南足球场',
        home_team_id: tHome.body.id,
        away_team_id: tAway.body.id,
        status: 'completed',
        home_score: 6,
        away_score: 0,
      },
      cookie
    );
    assert.strictEqual(mKoFinal.status, 201);

    const awayAfterFinal = await reqRaw('GET', `/api/public/teams/${tAway.body.id}`);
    const finalEntryAway = awayAfterFinal.body.item.ranking_ledger.find((e) => e.type === 'match' && e.match_id === mKoFinal.body.id);
    assert.ok(finalEntryAway, '仲英流水应包含总决赛记录');
    assert.strictEqual(finalEntryAway.importance_weight, 50, '春季联赛总决赛权重应为 50');
    assert.strictEqual(finalEntryAway.gd_multiplier, 1.45, '6:0 大胜应封顶于 4 球系数 1.45');
    assert.strictEqual(finalEntryAway.ko_protected, true, '淘汰赛失利应触发 FIFA 保护不扣分');
    assert.strictEqual(finalEntryAway.delta, 0, '淘汰赛失利保护后变动应精确为 0');

    const psoEntryHome = (await reqRaw('GET', `/api/public/teams/${tHome.body.id}`)).body.item.ranking_ledger.find((e) => e.type === 'match' && e.match_id === mKoPso.body.id);
    assert.strictEqual(psoEntryHome.importance_weight, 45, '春季联赛半决赛权重应为 45');
    assert.strictEqual(psoEntryHome.is_pso, true);
    assert.strictEqual(psoEntryHome.actual_score, 0.75, '点球大战胜方 W 应为 0.75');
    assert.strictEqual(psoEntryHome.gd_multiplier, 1.0, '点球大战净胜球系数应恒为 1.0');

    // 新增跨学年 2026-2027 新生杯（验证跨学年 25% 回归 + 新生杯小组赛权重 I=15）
    const archNext = await reqRaw(
      'POST',
      '/api/admin/archives',
      {
        academic_year: '2026-2027学年',
        event_type: '新生杯',
        event_status: '进行中',
        title: '2026新生杯',
        event_date: '2026-10-10',
      },
      cookie
    );
    assert.strictEqual(archNext.status, 201);
    await reqRaw('POST', `/api/admin/archives/${archNext.body.id}/teams/batch`, { team_ids: [tHome.body.id, tAway.body.id], group_name: 'A组' }, cookie);
    const mFresh = await reqRaw(
      'POST',
      `/api/admin/archives/${archNext.body.id}/matches`,
      {
        match_no: '1',
        stage: '小组赛',
        round_name: 'A组第1轮',
        match_time: '2026-10-12 12:30',
        venue: '兴庆校区-东南足球场',
        home_team_id: tHome.body.id,
        away_team_id: tAway.body.id,
        status: 'completed',
        home_score: 2,
        away_score: 0,
      },
      cookie
    );
    assert.strictEqual(mFresh.status, 201);

    // 新增老乡杯赛事验证不计入 XCR
    const archHometown = await reqRaw(
      'POST',
      '/api/admin/archives',
      {
        academic_year: '2026-2027学年',
        event_type: '老乡杯',
        event_status: '已结束',
        title: '2026老乡杯',
        event_date: '2026-10-20',
      },
      cookie
    );
    assert.strictEqual(archHometown.status, 201);
    await reqRaw('POST', `/api/admin/archives/${archHometown.body.id}/teams/batch`, { team_ids: [tHome.body.id, tAway.body.id] }, cookie);
    await reqRaw(
      'POST',
      `/api/admin/archives/${archHometown.body.id}/matches`,
      {
        stage: '小组赛',
        match_time: '2026-10-22 12:30',
        home_team_id: tHome.body.id,
        away_team_id: tAway.body.id,
        status: 'completed',
        home_score: 5,
        away_score: 0,
      },
      cookie
    );

    const homeAfterNext = await reqRaw('GET', `/api/public/teams/${tHome.body.id}`);
    const ledgerHome = homeAfterNext.body.item.ranking_ledger;
    const revEntry = ledgerHome.find((e) => e.type === 'reversion' && e.reversion_date === '2026-08-01');
    assert.ok(revEntry, '跨入 2026-2027 学年必须触发 2026-08-01 跨学年 25% 换血回归记录');
    assert.strictEqual(revEntry.from_season, '2025-2026学年');
    assert.strictEqual(revEntry.to_season, '2026-2027学年');
    assert.strictEqual(revEntry.retention, 0.75);
    assert.ok(
      Math.abs(revEntry.rating_after - (1200 + 0.75 * (revEntry.rating_before - 1200))) <= 0.1,
      '跨学年回归公式应精确匹配 1200 + 0.75*(P - 1200)（允许 0.1 展示舍入误差）'
    );
    assert.ok(
      Math.abs(revEntry.rating_before + revEntry.delta - revEntry.rating_after) <= 0.1,
      '跨学年回归前后差值应与 delta 一致'
    );
    const freshEntry = ledgerHome.find((e) => e.type === 'match' && e.match_id === mFresh.body.id);
    assert.strictEqual(freshEntry.importance_weight, 15, '新生杯小组赛权重应为 15');
    assert.strictEqual(freshEntry.gd_multiplier, 1.2, '2:0 胜应使用 2 球净胜系数 1.20');
    assert.strictEqual(homeAfterNext.body.item.stats.rated_matches_count, 5, '老乡杯比赛不得计入 XCR 计分场次（仍应为 5 场）');

    const teamsRankRes = await reqRaw('GET', '/api/public/teams?category=' + encodeURIComponent('书院足球队'));
    assert.strictEqual(teamsRankRes.body.ranking_system, 'XCR');
    assert.strictEqual(teamsRankRes.body.ranking_algorithm, 'XJTUFA-SUM');
    assert.strictEqual(teamsRankRes.body.rankings[0].id, tHome.body.id);
    assert.strictEqual(teamsRankRes.body.rankings[0].category_rank, 1);

    // 验证书院排名二级页面专用接口：含展开最近赛果明细与按月统一更新折线图数据
    const fullRankings = await reqRaw('GET', '/api/public/teams/rankings');
    assert.strictEqual(fullRankings.status, 200);
    assert.strictEqual(fullRankings.body.ranking_system, 'XCR');
    assert.strictEqual(fullRankings.body.ranking_algorithm, 'XJTUFA-SUM');
    assert.strictEqual(fullRankings.body.teams.length, 2, '应仅包含 2 支书院足球队，不含老乡杯球队');
    assert.strictEqual(fullRankings.body.teams[0].id, tHome.body.id);
    assert.ok(fullRankings.body.teams[0].recent_form.length === 5, '最近赛果简标应包含最近 5 场');
    assert.ok(fullRankings.body.teams[0].recent_rated_matches.length === 5, '展开最近赛果卡片应包含全部 5 场已完赛计分比赛');
    // 最近赛果卡片按时间从左到右排列，最右侧（末尾）应为最新比赛
    const oldestCard = fullRankings.body.teams[0].recent_rated_matches[0];
    const latestCard = fullRankings.body.teams[0].recent_rated_matches[fullRankings.body.teams[0].recent_rated_matches.length - 1];
    assert.strictEqual(oldestCard.archive_title, '2026春季交大杯', '最左侧卡片应为最早的计分比赛');
    assert.strictEqual(latestCard.archive_title, '2026新生杯', '最右侧卡片应为最新的已完赛比赛');
    assert.strictEqual(latestCard.home_team_name, '彭康书院足球队');
    assert.strictEqual(latestCard.away_team_name, '仲英书院足球队');
    assert.strictEqual(latestCard.home_score, 2);
    assert.strictEqual(latestCard.away_score, 0);
    assert.strictEqual(latestCard.rating_after, fullRankings.body.teams[0].ranking_points);
    assert.strictEqual(fullRankings.body.teams[0].highest_rank, 1, '彭康最高排名应为第 1 名');
    assert.strictEqual(fullRankings.body.teams[0].lowest_rank, 1, '彭康最低排名应为第 1 名');
    assert.strictEqual(fullRankings.body.teams[0].average_rank, 1, '彭康平均排名应为 1.0');
    const nowBj = new Date(Date.now() + 8 * 60 * 60 * 1000);
    const capY = nowBj.getUTCFullYear();
    const capMo = nowBj.getUTCMonth() + 1;
    const latestAllowedYm = `${capY}-${String(capMo).padStart(2, '0')}`;
    let futureY = capY;
    let futureMo = capMo + 1;
    if (futureMo > 12) {
      futureMo = 1;
      futureY += 1;
    }
    const forbiddenFutureYm = `${futureY}-${String(futureMo).padStart(2, '0')}`;

    const mh = fullRankings.body.monthly_history;
    assert.ok(fullRankings.body.teams[0].monthly_ranks.length === mh.months.length, '每个球队应自带完整单队月度排名历史数组');
    assert.strictEqual(homeAfterNext.body.item.stats.highest_rank, 1, '球队详情接口应返回 highest_rank');
    assert.strictEqual(homeAfterNext.body.item.stats.lowest_rank, 1, '球队详情接口应返回 lowest_rank');
    assert.strictEqual(homeAfterNext.body.item.stats.average_rank, 1, '球队详情接口应返回 average_rank');

    assert.strictEqual(mh.months[0], '2026-05', '2026-04-10 比赛应在 2026-05-01 首次上榜');
    assert.strictEqual(mh.months[mh.months.length - 1], latestAllowedYm, `月度折线图应连续延伸至当前已到达的 ${latestAllowedYm}`);
    assert.ok(
      mh.dates.every((d) => /^\d{4}-\d{2}-01$/.test(d)),
      '月度折线图每月 1 日统一更新日期数组必须全部精确为 YYYY-MM-01'
    );
    assert.strictEqual(mh.series.length, 2);
    const homeSeries = mh.series.find((s) => s.team_id === tHome.body.id);
    const awaySeries = mh.series.find((s) => s.team_id === tAway.body.id);
    const idxMay = mh.dates.indexOf('2026-05-01');
    const idxJun = mh.dates.indexOf('2026-06-01');
    const idxJul = mh.dates.indexOf('2026-07-01');
    const idxAug = mh.dates.indexOf('2026-08-01');
    const idxOct = mh.dates.indexOf('2026-10-01');
    const idxNov = mh.dates.indexOf('2026-11-01');
    assert.ok(idxMay >= 0 && idxJun > idxMay && idxJul > idxJun && idxAug > idxJul && idxOct > idxAug && idxNov > idxOct, '时间轴应包含 2026-05-01 / 06-01 / 07-01 / 08-01 / 10-01 / 11-01');
    assert.ok(
      homeSeries.points[idxMay] > 1213.71,
      '2026-05-01 快照应包含 2026-04-10/12/25 全部 4 月比赛'
    );
    assert.ok(
      homeSeries.points[idxJun] > homeSeries.points[idxMay],
      '2026-05-01 当天的总决赛 M5 应归入 2026-06-01 快照（不计入 2026-05-01）'
    );
    assert.strictEqual(
      homeSeries.points[idxJul],
      homeSeries.points[idxJun],
      '2026-07-01 快照应仍属 2025-2026 学年（尚未衰减）'
    );
    assert.ok(
      Math.abs(homeSeries.points[idxAug] - (1200 + 0.75 * (homeSeries.points[idxJun] - 1200))) <= 0.1,
      '2026-08-01 快照应基于 2026-06-01 积分自动完成 25% 学年回归衰减'
    );
    assert.strictEqual(
      homeSeries.points[idxOct],
      homeSeries.points[idxAug],
      '2026-10-01 快照不应提前纳入 2026-10-12 的新生杯比赛'
    );
    assert.ok(
      homeSeries.points[idxNov] > homeSeries.points[idxOct],
      '2026-11-01 快照应纳入 2026-10-12 的新生杯比赛'
    );
    assert.strictEqual(homeSeries.ranks[homeSeries.ranks.length - 1], 1);
    assert.strictEqual(awaySeries.ranks[awaySeries.ranks.length - 1], 2);
    assert.strictEqual(
      homeSeries.points[homeSeries.points.length - 1],
      fullRankings.body.teams[0].ranking_points,
      '最新月份统一快照积分必须与实时榜单精确一致'
    );

    // 验证当月 1 日及之后完赛的比赛不会在折线图中提前生成未到达的未来月份，也不计入当月快照
    const post1Match = await reqRaw(
      'POST',
      `/api/admin/archives/${archNext.body.id}/matches`,
      {
        match_no: '99',
        stage: '小组赛',
        round_name: 'A组第2轮',
        match_time: `${latestAllowedYm}-01 14:00`,
        venue: '兴庆校区-东南足球场',
        home_team_id: tHome.body.id,
        away_team_id: tAway.body.id,
        status: 'completed',
        home_score: 1,
        away_score: 0,
      },
      cookie
    );
    assert.strictEqual(post1Match.status, 201);
    const rankingsWithPost1 = await reqRaw('GET', '/api/public/teams/rankings');
    assert.strictEqual(rankingsWithPost1.status, 200);
    const monthsAfterPost1 = rankingsWithPost1.body.monthly_history.months;
    assert.ok(
      !monthsAfterPost1.includes(forbiddenFutureYm),
      `未到 ${forbiddenFutureYm}-01 时折线图严禁提前出现未来月份 ${forbiddenFutureYm}（实际：${monthsAfterPost1.join(',')}）`
    );
    assert.strictEqual(
      monthsAfterPost1[monthsAfterPost1.length - 1],
      latestAllowedYm,
      `折线图最晚月份应封顶于当前已到达的 ${latestAllowedYm}`
    );
    const homeSeriesAfterPost1 = rankingsWithPost1.body.monthly_history.series.find((s) => s.team_id === tHome.body.id);
    assert.strictEqual(
      homeSeriesAfterPost1.points[homeSeriesAfterPost1.points.length - 1],
      homeSeries.points[homeSeries.points.length - 1],
      '当月 1 日完赛的场次不得计入当月 1 日快照（须留到下月 1 日结算）'
    );
    assert.ok(
      rankingsWithPost1.body.teams[0].ranking_points > fullRankings.body.teams[0].ranking_points,
      '当月 1 日已完赛的场次仍应实时计入当前积分'
    );
    // 清理临时测试比赛以免影响后续日历/计数断言
    const delPost1 = await reqRaw('DELETE', `/api/admin/matches/${post1Match.body.id}`, null, cookie);
    assert.strictEqual(delPost1.status, 200);

    console.log('5. 验证跨赛事比赛日历 API 与 .ics 日历文件导出...');
    const calAll = await reqRaw('GET', '/api/public/calendar?month=2026-04');
    assert.strictEqual(calAll.status, 200);
    assert.strictEqual(calAll.body.items.length, 4);
    const calVenue = await reqRaw('GET', `/api/public/calendar?month=2026-04&venue=${encodeURIComponent('兴庆校区-西南足球场')}`);
    assert.strictEqual(calVenue.body.items.length, 1);
    assert.strictEqual(calVenue.body.items[0].id, m3.body.id);

    const ics = await reqRaw('GET', `/api/public/matches/${m3.body.id}/calendar.ics`);
    assert.strictEqual(ics.status, 200);
    assert.ok(ics.headers['content-type'].includes('text/calendar'));
    assert.ok(ics.raw.includes('BEGIN:VCALENDAR'));
    assert.ok(ics.raw.includes('DTSTART:20260420T043000Z'), '12:30 UTC+8 应精准转为 04:30 UTC');
    assert.ok(ics.raw.includes('兴庆校区-西南足球场'));

    console.log('6. 验证微信 / QQ 分享卡片 (/share/* 与首页) 输出 itemprop/OG、位图缩略图、零 meta-refresh 与零内联脚本...');
    const proxyHeaders = { 'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': 'xjtufa.org' };
    const shareMatch = await reqRaw('GET', `/share/matches/${m1.body.id}`, null, '', proxyHeaders);
    assert.strictEqual(shareMatch.status, 200);
    assert.ok(shareMatch.raw.includes('itemprop="name"'), '应输出 QQ 所需 itemprop="name"');
    assert.ok(shareMatch.raw.includes('itemprop="description"'), '应输出 QQ 所需 itemprop="description"');
    assert.ok(shareMatch.raw.includes('itemprop="image"'), '应输出 QQ 所需 itemprop="image"');
    assert.ok(shareMatch.raw.includes('property="og:title"'));
    assert.ok(shareMatch.raw.includes('彭康书院足球队 2:1 仲英书院足球队'));
    assert.ok(shareMatch.raw.includes('https://xjtufa.org/assets/share-default.png'), '无位图封面时应自动兜底 HTTPS PNG 位图，绝不输出 SVG');
    assert.ok(!shareMatch.raw.includes('http-equiv="refresh"'), '严禁输出 meta refresh 干扰微信/QQ 爬虫');
    assert.ok(shareMatch.raw.includes('width="400" height="400"'), '应输出 400x400 离屏首图供微信抓取');
    assert.ok(shareMatch.raw.includes('/js/share-redirect.js'));
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(shareMatch.raw), '分享页严禁内联 script 以兼容严格 CSP');

    const sharePlayer = await reqRaw('GET', `/share/players/${pA.id}`, null, '', proxyHeaders);
    assert.strictEqual(sharePlayer.status, 200);
    assert.ok(sharePlayer.raw.includes('王一'));

    const shareReferee = await reqRaw('GET', `/share/referees/${ref1.body.id}`, null, '', proxyHeaders);
    assert.strictEqual(shareReferee.status, 200);
    assert.ok(shareReferee.raw.includes('itemprop="name"'));
    assert.ok(shareReferee.raw.includes('赵裁判'));
    assert.ok(!shareReferee.raw.includes('http-equiv="refresh"'));

    const homeHtml = await reqRaw('GET', '/', null, '', proxyHeaders);
    assert.strictEqual(homeHtml.status, 200);
    assert.ok(homeHtml.raw.includes('itemprop="image" content="https://xjtufa.org/assets/share-default.png"'), '首页直链分享也应包含 HTTPS 位图 itemprop');
    assert.ok(homeHtml.raw.includes('property="og:image" content="https://xjtufa.org/assets/share-default.png"'));

    console.log('7. 验证媒体空间孤立文件扫描与安全清理...');
    const imgDir = path.join(SCRATCH_UPLOADS, 'images');
    fs.mkdirSync(imgDir, { recursive: true });
    fs.writeFileSync(path.join(imgDir, 'orphan_test.png'), Buffer.from('FAKE_ORPHAN_PNG_123456'));
    fs.writeFileSync(path.join(imgDir, 'used_test.png'), Buffer.from('FAKE_USED_PNG_123456'));
    // 让球队引用 used_test.png（加上上面导入的 2 张内嵌球员照片，共 3 个已引用文件 + 1 个孤立文件）
    await reqRaw('PUT', `/api/admin/teams/${tHome.body.id}`, { name: '彭康书院足球队', name_en: 'Pengkang College FC', category: '书院足球队', logo_url: '/uploads/images/used_test.png' }, cookie);

    const scan1 = await reqRaw('GET', '/api/admin/system/media/scan', null, cookie);
    assert.strictEqual(scan1.status, 200);
    assert.strictEqual(scan1.body.usedFiles, 3);
    assert.strictEqual(scan1.body.orphanCount, 1);
    assert.strictEqual(scan1.body.orphanFiles[0].url, '/uploads/images/orphan_test.png');

    const cleanRes = await reqRaw('POST', '/api/admin/system/media/cleanup', { clean_all: true }, cookie);
    assert.strictEqual(cleanRes.status, 200);
    assert.strictEqual(cleanRes.body.deleted, 1);
    assert.strictEqual(fs.existsSync(path.join(imgDir, 'orphan_test.png')), false, '孤立文件应被删除');
    assert.strictEqual(fs.existsSync(path.join(imgDir, 'used_test.png')), true, '已引用文件必须保留');

    console.log('8. 验证定时自动备份配置、手动触发快照、下载与删除...');
    const bkCfg = await reqRaw('PUT', '/api/admin/system/auto-backup', { enabled: true, interval_days: 7, keep_count: 3 }, cookie);
    assert.strictEqual(bkCfg.status, 200);
    assert.strictEqual(bkCfg.body.config.enabled, true);

    const bkRun = await reqRaw('POST', '/api/admin/system/auto-backup/run', null, cookie);
    assert.strictEqual(bkRun.status, 200);
    const snapName = bkRun.body.snapshot.filename;
    assert.ok(/^xjtufa-auto-\d{8}-\d{6}\.zip$/.test(snapName));

    const bkDl = await reqRaw('GET', `/api/admin/system/auto-backup/download/${snapName}`, null, cookie);
    assert.strictEqual(bkDl.status, 200);
    assert.ok(bkDl.buf.length > 200 && bkDl.buf[0] === 0x50 && bkDl.buf[1] === 0x4b, '下载内容应为有效 ZIP 文件');

    const bkDel = await reqRaw('DELETE', `/api/admin/system/auto-backup/${snapName}`, null, cookie);
    assert.strictEqual(bkDel.status, 200);
    assert.strictEqual(bkDel.body.snapshots.length, 0);

    console.log('9. 验证足球中国赛程与赛况批量快捷导入（含真实截图数据、模糊队名、时间/场地/轮次规范化、自动建档、比分校验与主教练红黄牌）...');
    const tLizhi = await reqRaw('POST', '/api/admin/teams', { name: '励志书院足球队', category: '书院足球队' }, cookie);
    const tSie = await reqRaw('POST', '/api/admin/teams', { name: '国际教育学院足球队', category: '书院足球队' }, cookie);
    assert.strictEqual(tLizhi.status, 201);
    assert.strictEqual(tSie.status, 201);
    // 预先注册 1 名励志书院球员（验证已有球员复用，其余未注册自动建档）
    const pYangZe = await reqRaw('POST', '/api/admin/players', { name: '杨泽', jersey_number: '19', college_team_id: tLizhi.body.id }, cookie);
    assert.strictEqual(pYangZe.status, 201);

    const archAutumn = await reqRaw(
      'POST',
      '/api/admin/archives',
      {
        academic_year: '2026-2027学年',
        event_type: '秋季联赛',
        event_status: '已结束',
        half_time_minutes: 35,
        title: '2026年西安交通大学男子足球秋季联赛',
        event_date: '2026-10-15',
        end_date: '2026-12-02',
      },
      cookie
    );
    assert.strictEqual(archAutumn.status, 201);

    const zqText = [
      '赛事: 2026年西安交通大学男子足球秋季联赛',
      '赛制: 11人制',
      '城市: 西安',
      '比赛: 励志书院 3-2 国际教育学院',
      '轮次: 淘汰赛 决赛',
      '时间: 2026.12.02 星期三 12:30',
      '场地: 东南足球场',
      '场序: 32',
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
      '主 69 黄 官员:教练 齐子昂',
      '客 69 双黄 17 # RAKHIMBERDIEV AKBAR',
      '客 69 双黄 36 # ILYASS AMINY',
    ].join('\n');

    // 9a. Dry-Run 预览校验
    const dryRes = await reqRaw(
      'POST',
      `/api/admin/archives/${archAutumn.body.id}/matches/batch-import`,
      { text: zqText, dry_run: true, duplicate_mode: 'update', events_mode: 'replace', auto_create_players: true },
      cookie
    );
    assert.strictEqual(dryRes.status, 200);
    assert.strictEqual(dryRes.body.matches_total, 1);
    assert.strictEqual(dryRes.body.error_matches, 0);
    assert.strictEqual(dryRes.body.events_total, 20);
    assert.strictEqual(dryRes.body.planned_new_officials.length, 2, '预览应识别出 2 名待自动加入的球队官员（去重后）');
    assert.ok(
      dryRes.body.planned_new_officials.every((o) => o.role === '主教练'),
      '输入的「教练」与「主教练」必须统一规范为「主教练」'
    );
    const previewItem = dryRes.body.items[0];
    assert.strictEqual(previewItem.home_team_name, '励志书院足球队', '励志书院应自动模糊匹配励志书院足球队');
    assert.strictEqual(previewItem.away_team_name, '国际教育学院足球队', '国际教育学院应自动模糊匹配国际教育学院足球队');
    assert.strictEqual(previewItem.stage, '淘汰赛');
    assert.strictEqual(previewItem.round_name, '总决赛', '淘汰赛 决赛 应自动规范为 总决赛');
    assert.strictEqual(previewItem.match_time, '2026-12-02 12:30', '2026.12.02 星期三 12:30 应规范为 2026-12-02 12:30');
    assert.strictEqual(previewItem.venue, '兴庆校区-东南足球场', '东南足球场应自动映射为校内预设场地');
    assert.strictEqual(previewItem.score_check, 'ok', '进球事件统计 3:2 必须与比分完全一致');
    const yangZeEv = previewItem.events_preview.find((e) => e.actor_name === '杨泽');
    assert.strictEqual(yangZeEv.actor_status, 'matched_team_auto_enroll', '已有球员杨泽应复用并自动补加入本届名单');
    const coachEv = previewItem.events_preview.find((e) => e.actor_name.includes('DMITRII ADAMOV'));
    assert.strictEqual(coachEv.actor_status, 'official', '主教练吃牌应识别为球队官员事件');

    // 9b. 正式事务写入
    const commitRes = await reqRaw(
      'POST',
      `/api/admin/archives/${archAutumn.body.id}/matches/batch-import`,
      { text: zqText, dry_run: false, duplicate_mode: 'update', events_mode: 'replace', auto_create_players: true },
      cookie
    );
    assert.strictEqual(commitRes.status, 200);
    assert.strictEqual(commitRes.body.created_matches, 1);
    assert.strictEqual(commitRes.body.inserted_events, 20);
    assert.strictEqual(commitRes.body.created_officials, 2, '导入应自动将 2 名球队官员写入当届参赛球队官员名单');
    assert.ok(commitRes.body.created_players >= 10, '未注册球员应自动建档并去重');

    // 9c. 验证公开赛事详情、官员自动加入参赛球队、时间轴官员名称展示与球队/球员红黄牌归一化统计
    const autumnPub = await reqRaw('GET', `/api/public/archives/${archAutumn.body.id}`);
    assert.strictEqual(autumnPub.status, 200);
    const compAutumn = autumnPub.body.item.competition;
    assert.strictEqual(compAutumn.matches.length, 1);
    const lizhiCompTeam = compAutumn.teams.find((t) => t.team_id === tLizhi.body.id);
    const sieCompTeam = compAutumn.teams.find((t) => t.team_id === tSie.body.id);
    assert.ok(
      lizhiCompTeam && lizhiCompTeam.officials.some((o) => o.role === '主教练' && o.name === '齐子昂'),
      '励志书院主教练齐子昂应自动加入当届参赛球队官员名单且职务统一为主教练'
    );
    assert.ok(
      sieCompTeam && sieCompTeam.officials.some((o) => o.role === '主教练' && o.name === 'DMITRII ADAMOV'),
      '国际教育学院主教练 DMITRII ADAMOV 应自动加入当届参赛球队官员名单'
    );
    const importedMatch = compAutumn.matches[0];
    assert.strictEqual(importedMatch.events.length, 20);
    const coachEvStored = importedMatch.events.find((e) => e.is_official_event && e.player_name === '主教练 齐子昂');
    assert.ok(coachEvStored && coachEvStored.player_id === null && coachEvStored.note === '', '官员吃牌应统一显示「主教练 齐子昂」且不重复输出 note');
    // 球员红黄牌榜严禁包含主教练，球队红黄牌榜应将主教练两黄变一红归一化计为 1 红 0 黄
    assert.ok(compAutumn.player_cards.every((p) => !String(p.player_name).includes('主教练')), '球员红黄牌榜不得混入球队官员');
    const sieTeamCards = compAutumn.team_cards.find((tc) => tc.team_id === tSie.body.id);
    assert.ok(sieTeamCards, '国际教育学院应出现在球队红黄牌榜');
    // 客队红黄牌校验：10号1黄 + 8号1直红 + 17号双黄(1红0黄) + 36号双黄(1红0黄) + 主教练双黄(1红0黄) => 4红 1黄！
    assert.strictEqual(sieTeamCards.red_cards, 4, '国际教育学院本场归一化红牌应为 4 张（含主教练双黄变一红）');
    assert.strictEqual(sieTeamCards.yellow_cards, 1, '国际教育学院本场归一化黄牌应为 1 张（仅 10 号 1 张黄牌）');

    // 9d. 验证重复导入更新模式（幂等不新增重复场次、重复球员或重复官员）与单场赛况快捷批量接口
    const reImport = await reqRaw(
      'POST',
      `/api/admin/archives/${archAutumn.body.id}/matches/batch-import`,
      { text: zqText, dry_run: false, duplicate_mode: 'update', events_mode: 'replace', auto_create_players: true },
      cookie
    );
    assert.strictEqual(reImport.status, 200);
    assert.strictEqual(reImport.body.created_matches, 0);
    assert.strictEqual(reImport.body.updated_matches, 1);
    assert.strictEqual(reImport.body.created_players, 0, '二次导入已建档球员不得重复新建');
    assert.strictEqual(reImport.body.created_officials, 0, '二次导入已加入官员不得重复新建');

    const singleEvBatch = await reqRaw(
      'POST',
      `/api/admin/matches/${importedMatch.id}/events/batch-import`,
      { text: '主 半场 黄 19 # 杨泽\n客 赛后 红 10 # MOHAMED TERENAH SHEK', dry_run: false, events_mode: 'append', auto_create_players: true },
      cookie
    );
    assert.strictEqual(singleEvBatch.status, 200);
    assert.strictEqual(singleEvBatch.body.inserted_events, 2);
    const afterAppend = await reqRaw('GET', `/api/public/matches/${importedMatch.id}`);
    assert.strictEqual(afterAppend.body.item.events.length, 22);
    const lastEv = afterAppend.body.item.events[afterAppend.body.item.events.length - 1];
    assert.strictEqual(lastEv.is_postmatch, true, '赛后事件 is_postmatch 必须为 true');
    assert.strictEqual(lastEv.period, 4, '赛后事件 period 必须为 4（排在所有时间点之后）');
    assert.strictEqual(lastEv.minute_label, '赛后', '赛后事件 minute_label 必须为「赛后」');

    // 验证手动接口录入赛后事件同样严格排在末尾（即使此前存在 90+5 补时事件）
    const manualPostEv = await reqRaw(
      'POST',
      `/api/admin/matches/${importedMatch.id}/events`,
      { team_id: importedMatch.home_team_id, event_type: 'yellow_card', is_postmatch: true, official_name: '主教练 齐子昂' },
      cookie
    );
    assert.strictEqual(manualPostEv.status, 201);
    const afterManualPost = await reqRaw('GET', `/api/public/matches/${importedMatch.id}`);
    const lastTwo = afterManualPost.body.item.events.slice(-2);
    assert.ok(lastTwo.every((e) => e.is_postmatch && e.period === 4 && e.minute_label === '赛后'), '全部赛后事件均应位于时间轴末尾');

    console.log('10. 验证后台防误删回收站机制（13类实体快照归档、媒体文件保护、整届赛事/比赛/球员/裁判无损恢复、权限隔离与彻底清理）...');
    // 10.1 新闻 & 带本地附件的资料删除进回收站 -> 附件受保护不被孤立清理误删 -> 完整恢复
    const tmpNews = await reqRaw(
      'POST',
      '/api/admin/news',
      { title: '回收站测试新闻', category: '协会要闻', summary: '测试摘要', content_html: '<p>正文</p>', is_published: true },
      cookie
    );
    assert.strictEqual(tmpNews.status, 201);
    const trashFilePath = path.join(SCRATCH_UPLOADS, 'files', 'trash_keep_test.pdf');
    fs.mkdirSync(path.dirname(trashFilePath), { recursive: true });
    fs.writeFileSync(trashFilePath, Buffer.from('%PDF-1.4\nrecycle-bin-protected\n'));
    const tmpRes = await reqRaw(
      'POST',
      '/api/admin/resources',
      {
        title: '回收站测试资料',
        category: '章程制度',
        storage_type: 'local',
        file_url: '/uploads/files/trash_keep_test.pdf',
        file_name: 'trash_keep_test.pdf',
        file_ext: 'PDF',
        file_size: 32,
      },
      cookie
    );
    assert.strictEqual(tmpRes.status, 201);

    const delNews = await reqRaw('DELETE', `/api/admin/news/${tmpNews.body.id}`, null, cookie);
    assert.strictEqual(delNews.status, 200);
    assert.ok(delNews.body.trash_id > 0, '删除新闻应返回 trash_id');

    const delRes = await reqRaw('DELETE', `/api/admin/resources/${tmpRes.body.id}`, null, cookie);
    assert.strictEqual(delRes.status, 200);
    assert.ok(delRes.body.trash_id > 0, '删除资料应返回 trash_id');
    assert.ok(fs.existsSync(trashFilePath), '资料移入回收站时不得提前删除服务器磁盘附件');

    // 验证媒体清理扫描器保护回收站引用的附件
    const mediaScanWhileTrashed = await reqRaw('GET', '/api/admin/system/media/scan', null, cookie);
    assert.strictEqual(mediaScanWhileTrashed.status, 200);
    assert.ok(
      !mediaScanWhileTrashed.body.orphanFiles.some((f) => f.url === '/uploads/files/trash_keep_test.pdf'),
      '回收站内资料引用的附件不得被媒体扫描器判定为未引用文件'
    );

    // 恢复新闻并验证原 ID 恢复成功
    const restoreNews = await reqRaw('POST', `/api/admin/trash/${delNews.body.trash_id}/restore`, null, cookie);
    assert.strictEqual(restoreNews.status, 200);
    assert.strictEqual(restoreNews.body.restored_id, tmpNews.body.id);
    const pubNewsAfterRestore = await reqRaw('GET', `/api/public/news/${tmpNews.body.id}`);
    assert.strictEqual(pubNewsAfterRestore.status, 200);
    assert.strictEqual(pubNewsAfterRestore.body.item.title, '回收站测试新闻');

    // 10.2 验证赛务管理员（match_admin）权限隔离：看不到 general 域记录、不能彻底清除回收站
    const maUser = await reqRaw(
      'POST',
      '/api/admin/system/users',
      { username: 'trash_match_mgr', password: 'Password123!', role: 'match_admin', owner_name: '赛务测试', department: '竞赛部' },
      cookie
    );
    assert.strictEqual(maUser.status, 201);
    const maLogin = await reqRaw('POST', '/api/auth/login', { username: 'trash_match_mgr', password: 'Password123!' });
    assert.strictEqual(maLogin.status, 200);
    const maCookie = maLogin.headers['set-cookie'][0].split(';')[0];

    const maTrashList = await reqRaw('GET', '/api/admin/trash', null, maCookie);
    assert.strictEqual(maTrashList.status, 200);
    assert.strictEqual(maTrashList.body.can_purge, false, '赛务管理员不得具备彻底删除回收站权限');
    assert.ok(!maTrashList.body.items.some((it) => it.entity_type === 'resource'), '赛务管理员不应看到资料下载类回收站记录');
    const maRestoreForbidden = await reqRaw('POST', `/api/admin/trash/${delRes.body.trash_id}/restore`, null, maCookie);
    assert.strictEqual(maRestoreForbidden.status, 403, '赛务管理员越权恢复资料记录应被拒绝');
    const maPurgeForbidden = await reqRaw('DELETE', `/api/admin/trash/${delRes.body.trash_id}`, null, maCookie);
    assert.strictEqual(maPurgeForbidden.status, 403, '赛务管理员彻底删除回收站记录应被拒绝');

    // 10.3 验证高危整届赛事级联删除进回收站 -> 前台消失 -> 一键无损还原赛事及全部赛程赛况
    const beforeArchComp = await reqRaw('GET', `/api/admin/archives/${archAutumn.body.id}/competition`, null, cookie);
    const origMatchCount = beforeArchComp.body.matches.length;
    const origEventCount = beforeArchComp.body.matches.reduce((s, m) => s + (m.events || []).length, 0);
    assert.ok(origMatchCount >= 1 && origEventCount >= 20);

    const delArch = await reqRaw('DELETE', `/api/admin/archives/${archAutumn.body.id}`, null, cookie);
    assert.strictEqual(delArch.status, 200);
    assert.ok(delArch.body.trash_id > 0);
    const pubArchGone = await reqRaw('GET', `/api/public/archives/${archAutumn.body.id}`);
    assert.strictEqual(pubArchGone.status, 404, '移入回收站的赛事不得再在前台显示');

    // 赛务管理员可以查看并一键恢复该赛事
    const maRestoreArch = await reqRaw('POST', `/api/admin/trash/${delArch.body.trash_id}/restore`, null, maCookie);
    assert.strictEqual(maRestoreArch.status, 200);
    assert.strictEqual(maRestoreArch.body.restored_id, archAutumn.body.id);
    const afterArchComp = await reqRaw('GET', `/api/admin/archives/${archAutumn.body.id}/competition`, null, cookie);
    assert.strictEqual(afterArchComp.status, 200);
    assert.strictEqual(afterArchComp.body.matches.length, origMatchCount, '恢复赛事后所有比赛场次必须完整还原');
    const restoredEventCount = afterArchComp.body.matches.reduce((s, m) => s + (m.events || []).length, 0);
    assert.strictEqual(restoredEventCount, origEventCount, '恢复赛事后所有赛况事件必须 100% 完整还原');

    // 10.4 验证单条赛况、裁判员与球员删除后可恢复原关联关系
    const firstEvId = afterArchComp.body.matches[0].events[0].id;
    const delOneEv = await reqRaw('DELETE', `/api/admin/match-events/${firstEvId}`, null, cookie);
    assert.strictEqual(delOneEv.status, 200);
    const resOneEv = await reqRaw('POST', `/api/admin/trash/${delOneEv.body.trash_id}/restore`, null, cookie);
    assert.strictEqual(resOneEv.status, 200);
    assert.strictEqual(resOneEv.body.restored_id, firstEvId);

    const delRef = await reqRaw('DELETE', `/api/admin/referees/${ref1.body.id}`, null, cookie);
    assert.strictEqual(delRef.status, 200);
    const resRef = await reqRaw('POST', `/api/admin/trash/${delRef.body.trash_id}/restore`, null, cookie);
    assert.strictEqual(resRef.status, 200);
    const refAfterRestore = await reqRaw('GET', `/api/public/referees/${ref1.body.id}`);
    assert.strictEqual(refAfterRestore.status, 200);
    assert.ok(refAfterRestore.body.item.stats.total_count >= 1, '恢复裁判员后其历史执裁关联必须自动还原');

    const delPlayer = await reqRaw('DELETE', `/api/admin/players/${pA.id}`, null, cookie);
    assert.strictEqual(delPlayer.status, 200);
    const resPlayer = await reqRaw('POST', `/api/admin/trash/${delPlayer.body.trash_id}/restore`, null, cookie);
    assert.strictEqual(resPlayer.status, 200);
    assert.strictEqual(resPlayer.body.restored_id, pA.id);
    const playerAfterRestore = await reqRaw('GET', `/api/public/players/${pA.id}`);
    assert.strictEqual(playerAfterRestore.status, 200);
    assert.ok(playerAfterRestore.body.item.stats.goals >= 1, '恢复球员后其历史赛况与进球统计必须自动还原');

    // 10.5 高级管理员彻底清除回收站资料 -> 本地未引用附件立即自动释放
    const purgeRes = await reqRaw('DELETE', `/api/admin/trash/${delRes.body.trash_id}`, null, cookie);
    assert.strictEqual(purgeRes.status, 200);
    assert.strictEqual(fs.existsSync(trashFilePath), false, '从回收站彻底删除资料后未引用磁盘附件应自动清理释放');

    // ========== 11. v2.4.2 后台添加球员/球队/裁判员查重机制全链路验证 ==========
    // 11.1 现役球员查重（重名 / 同书院队同号 / 同老乡杯队同号 / 不同队同号放行 / force 放行）
    const pDupBase = await reqRaw(
      'POST',
      '/api/admin/players',
      {
        name: '查重测试员甲',
        jersey_number: '18',
        career_status: '现役',
        is_special_athlete: true,
        student_id: '220260001',
        class_name: '钱学森2601',
        college_team_id: tHome.body.id,
        hometown_team_ids: [tHt1.body.id],
      },
      cookie
    );
    assert.strictEqual(pDupBase.status, 201, '首次添加现役球员应成功');

    // 11.1a 现役重名（不同队不同号） -> 409 DUPLICATE_DETECTED
    const pDupName = await reqRaw(
      'POST',
      '/api/admin/players',
      {
        name: '查重测试员甲',
        jersey_number: '99',
        career_status: '现役',
        student_id: '220260002',
        class_name: '计算机2602',
        college_team_id: tAway.body.id,
      },
      cookie
    );
    assert.strictEqual(pDupName.status, 409, '现役球员重名必须拦截返回 409');
    assert.strictEqual(pDupName.body.code, 'DUPLICATE_DETECTED');
    assert.strictEqual(pDupName.body.entity_type, 'player');
    assert.strictEqual(pDupName.body.candidate.student_id, '220260002');
    assert.strictEqual(pDupName.body.duplicates.length, 1);
    assert.strictEqual(pDupName.body.duplicates[0].student_id, '220260001');
    assert.strictEqual(pDupName.body.duplicates[0].college_team_name, '彭康书院足球队');
    assert.ok(pDupName.body.duplicates[0].reasons.includes('现役球员重名'));

    // 11.1b 同书院队同号码（不同姓名） -> 409 DUPLICATE_DETECTED
    const pDupCollegeJersey = await reqRaw(
      'POST',
      '/api/admin/players',
      {
        name: '查重测试员乙',
        jersey_number: '18',
        career_status: '现役',
        college_team_id: tHome.body.id,
      },
      cookie
    );
    assert.strictEqual(pDupCollegeJersey.status, 409, '同书院队现役球员同号码必须拦截返回 409');
    assert.strictEqual(pDupCollegeJersey.body.code, 'DUPLICATE_DETECTED');
    assert.ok(
      pDupCollegeJersey.body.duplicates[0].reasons.some((r) => r.includes('同球队号码相同') && r.includes('彭康书院足球队')),
      '冲突原因应标明同书院队同号'
    );

    // 11.1c 同老乡杯队同号码（不同姓名、不同书院队） -> 409 DUPLICATE_DETECTED
    const pDupHtJersey = await reqRaw(
      'POST',
      '/api/admin/players',
      {
        name: '查重测试员丙',
        jersey_number: '18',
        career_status: '现役',
        college_team_id: tAway.body.id,
        hometown_team_ids: [tHt1.body.id],
      },
      cookie
    );
    assert.strictEqual(pDupHtJersey.status, 409, '同老乡杯队现役球员同号码必须拦截返回 409');
    assert.ok(
      pDupHtJersey.body.duplicates[0].reasons.some((r) => r.includes('同球队号码相同') && r.includes('陕西队')),
      '冲突原因应标明同老乡杯队同号'
    );

    // 11.1d 不同队同号码（不同姓名） -> 正常 201 放行
    const pDiffTeamSameJersey = await reqRaw(
      'POST',
      '/api/admin/players',
      {
        name: '查重测试员丁',
        jersey_number: '18',
        career_status: '现役',
        college_team_id: tAway.body.id,
        hometown_team_ids: [tHt2.body.id],
      },
      cookie
    );
    assert.strictEqual(pDiffTeamSameJersey.status, 201, '不同球队且不重名的同号码球员不应触发查重');

    // 11.1e 二级确认后 force: true -> 放行 201
    const pDupForce = await reqRaw(
      'POST',
      '/api/admin/players',
      {
        name: '查重测试员甲',
        jersey_number: '18',
        career_status: '现役',
        college_team_id: tHome.body.id,
        force: true,
      },
      cookie
    );
    assert.strictEqual(pDupForce.status, 201, '携带 force:true 确认后应允许添加');

    // 11.2 退役球员严禁参与查重（双向不查重）
    const pRetired = await reqRaw(
      'POST',
      '/api/admin/players',
      {
        name: '退役名宿测试',
        jersey_number: '66',
        career_status: '退役',
        college_team_id: tHome.body.id,
      },
      cookie
    );
    assert.strictEqual(pRetired.status, 201);

    const pActiveSameAsRetired = await reqRaw(
      'POST',
      '/api/admin/players',
      {
        name: '退役名宿测试',
        jersey_number: '66',
        career_status: '现役',
        college_team_id: tHome.body.id,
      },
      cookie
    );
    assert.strictEqual(pActiveSameAsRetired.status, 201, '新增现役球员不得与库中退役球员查重（同名同队同号均应直接放行）');

    const pRetiredSameAsActive = await reqRaw(
      'POST',
      '/api/admin/players',
      {
        name: '查重测试员甲',
        jersey_number: '18',
        career_status: '退役',
        college_team_id: tHome.body.id,
      },
      cookie
    );
    assert.strictEqual(pRetiredSameAsActive.status, 201, '新增退役球员不得触发现役查重拦截');

    // 11.3 球队名称查重 -> 409 返回双方信息 -> force:true 放行
    const tDup = await reqRaw(
      'POST',
      '/api/admin/teams',
      {
        name: '彭康书院足球队',
        category: '书院足球队',
        founded_year: '2026',
        captain_name: '测试队长',
      },
      cookie
    );
    assert.strictEqual(tDup.status, 409, '同名球队必须拦截返回 409');
    assert.strictEqual(tDup.body.code, 'DUPLICATE_DETECTED');
    assert.strictEqual(tDup.body.entity_type, 'team');
    assert.strictEqual(tDup.body.candidate.captain_name, '测试队长');
    assert.strictEqual(tDup.body.duplicates.length, 1);
    assert.strictEqual(tDup.body.duplicates[0].name, '彭康书院足球队');
    assert.ok(tDup.body.duplicates[0].players_count >= 1, '已有球队比对信息应包含关联球员数');
    assert.ok(tDup.body.duplicates[0].reasons.includes('球队名称相同'));

    const tDupForce = await reqRaw(
      'POST',
      '/api/admin/teams',
      {
        name: '彭康书院足球队',
        category: '老乡杯足球队',
        force: true,
      },
      cookie
    );
    assert.strictEqual(tDupForce.status, 201, '球队查重确认 force:true 后应放行');

    // 11.4 裁判员姓名查重 -> 409 返回双方信息 -> force:true 放行
    const rDupBase = await reqRaw(
      'POST',
      '/api/admin/referees',
      {
        name: '查重裁判张',
        level: '国家一级裁判',
        status: '在任',
        student_id: '220269901',
        contact: '13800009901',
      },
      cookie
    );
    assert.strictEqual(rDupBase.status, 201);

    const rDup = await reqRaw(
      'POST',
      '/api/admin/referees',
      {
        name: '查重裁判张',
        level: '校级裁判',
        status: '在任',
        student_id: '220269902',
        contact: '13800009902',
      },
      cookie
    );
    assert.strictEqual(rDup.status, 409, '同名裁判员必须拦截返回 409');
    assert.strictEqual(rDup.body.code, 'DUPLICATE_DETECTED');
    assert.strictEqual(rDup.body.entity_type, 'referee');
    assert.strictEqual(rDup.body.candidate.contact, '13800009902');
    assert.strictEqual(rDup.body.duplicates.length, 1);
    assert.strictEqual(rDup.body.duplicates[0].level, '国家一级裁判');
    assert.strictEqual(rDup.body.duplicates[0].contact, '13800009901');
    assert.ok(rDup.body.duplicates[0].reasons.includes('裁判员姓名相同'));

    const rDupForce = await reqRaw(
      'POST',
      '/api/admin/referees',
      {
        name: '查重裁判张',
        level: '校级裁判',
        status: '在任',
        force: true,
      },
      cookie
    );
    assert.strictEqual(rDupForce.status, 201, '裁判员查重确认 force:true 后应放行');

    // ========== 12. v2.4.3 全站小组（A组在上 / B组在下）顺序与同时间日历排序验证 ==========
    const archGrpOrder = await reqRaw(
      'POST',
      '/api/admin/archives',
      {
        academic_year: '2026-2027学年',
        event_type: '秋季联赛',
        event_status: '进行中',
        title: '2026小组排序专测联赛',
        event_date: '2026-12-01',
      },
      cookie
    );
    assert.strictEqual(archGrpOrder.status, 201);
    const gid = archGrpOrder.body.id;
    // 故意先插入 B组、再插入未分组、最后插入小写 a组，验证后端仍严格把 A组/a组 排在 B组 之前、未分组在最后
    await reqRaw(
      'POST',
      `/api/admin/archives/${gid}/teams/batch`,
      {
        items: [
          { team_id: tAway.body.id, group_name: 'B组' },
          { team_id: tHt2.body.id, group_name: '' },
          { team_id: tHome.body.id, group_name: 'A组' },
          { team_id: tHt1.body.id, group_name: 'B组' },
        ],
      },
      cookie
    );
    // 故意先创建 B组 12:30 比赛，再创建 A组 12:30 比赛（同日同开球时间）
    const mB1230 = await reqRaw(
      'POST',
      `/api/admin/archives/${gid}/matches`,
      {
        stage: '小组赛',
        round_name: 'B组第1轮',
        match_time: '2026-12-05 12:30',
        venue: '兴庆校区-西南足球场',
        home_team_id: tAway.body.id,
        away_team_id: tHt1.body.id,
        status: 'scheduled',
      },
      cookie
    );
    const mA1230 = await reqRaw(
      'POST',
      `/api/admin/archives/${gid}/matches`,
      {
        stage: '小组赛',
        round_name: 'A组第1轮',
        match_time: '2026-12-05 12:30',
        venue: '兴庆校区-东南足球场',
        home_team_id: tHome.body.id,
        away_team_id: tHt2.body.id,
        status: 'scheduled',
      },
      cookie
    );
    assert.strictEqual(mB1230.status, 201);
    assert.strictEqual(mA1230.status, 201);

    const archGrpPub = await reqRaw('GET', `/api/public/archives/${gid}`);
    assert.strictEqual(archGrpPub.status, 200);
    const gsNames = archGrpPub.body.item.competition.group_standings.map((g) => g.group_name);
    assert.deepStrictEqual(gsNames, ['A组', 'B组'], '积分榜必须严格按 A组 → B组 排列');
    const teamGroupsSeq = archGrpPub.body.item.competition.teams.map((t) => t.group_name || '未分组');
    assert.deepStrictEqual(teamGroupsSeq, ['A组', 'B组', 'B组', '未分组'], '参赛球队必须严格按 A组 → B组 → 未分组 排列');

    const calSameSlot = await reqRaw('GET', '/api/public/calendar?month=2026-12');
    assert.strictEqual(calSameSlot.status, 200);
    const dec5Matches = calSameSlot.body.items.filter((m) => m.date_str === '2026-12-05');
    assert.strictEqual(dec5Matches.length, 2);
    assert.strictEqual(dec5Matches[0].id, mA1230.body.id, '同日同时间日历比赛中 A组比赛必须排在 B组比赛上方');
    assert.strictEqual(dec5Matches[1].id, mB1230.body.id);

    console.log('11. 验证 v2.5.0 第一期：GitHub 私有仓库加密配置防泄露、token_version 改密踢下线、定时发布与草稿预览、动态 robots.txt & sitemap.xml...');
    // 11.1 异地备份配置加密存储、掩码返回、留空保留与清除
    const saveRemote = await reqRaw(
      'PUT',
      '/api/admin/system/remote-backup',
      {
        enabled: true,
        repo: 'wxrinka1019/xjtu-fa-backups',
        token: 'github_pat_FAKE_TEST_SECRET_1234567890',
        keep_count: 8,
        tag_prefix: 'bk-',
      },
      cookie
    );
    assert.strictEqual(saveRemote.status, 200);
    assert.strictEqual(saveRemote.body.config.has_token, true);
    assert.ok(!JSON.stringify(saveRemote.body).includes('FAKE_TEST_SECRET'), '接口不得回传明文 GitHub Token');
    assert.ok(saveRemote.body.config.token_masked.includes('****'), '应返回掩码 Token');

    // 重新保存时不传 token 应保留原 token
    const saveRemoteKeep = await reqRaw(
      'PUT',
      '/api/admin/system/remote-backup',
      { enabled: false, repo: 'wxrinka1019/xjtu-fa-backups', keep_count: 6, tag_prefix: 'bk-' },
      cookie
    );
    assert.strictEqual(saveRemoteKeep.status, 200);
    assert.strictEqual(saveRemoteKeep.body.config.has_token, true, '留空保存应保留已加密的 Token');

    // 公开站点与首页接口严禁泄露 auto_backup_* 或 internal_remote_backup_*
    const pubSiteSafe = await reqRaw('GET', '/api/public/site');
    const pubSiteKeys = Object.keys(pubSiteSafe.body.settings || {});
    assert.ok(
      pubSiteKeys.every((k) => !k.startsWith('auto_backup_') && !k.startsWith('remote_backup_') && !k.startsWith('internal_')),
      `公开配置接口不得泄露内部备份键，发现：${pubSiteKeys.join(', ')}`
    );
    assert.ok(!JSON.stringify(pubSiteSafe.body).includes('FAKE_TEST_SECRET'), '公开接口不得包含 Token');

    // 清除 Token
    const clearRemote = await reqRaw(
      'PUT',
      '/api/admin/system/remote-backup',
      { enabled: false, repo: 'wxrinka1019/xjtu-fa-backups', clear_token: true },
      cookie
    );
    assert.strictEqual(clearRemote.status, 200);
    assert.strictEqual(clearRemote.body.config.has_token, false);

    // 11.2 定时发布与草稿前台预览权限控制
    const futureIso = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const pastIso = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    const schedNews = await reqRaw(
      'POST',
      '/api/admin/news',
      {
        title: '未来定时新闻测试',
        category: '协会要闻',
        content_html: '<p>定时发布测试正文</p>',
        publish_mode: 'scheduled',
        scheduled_publish_at: futureIso,
      },
      cookie
    );
    assert.strictEqual(schedNews.status, 201);
    assert.strictEqual(schedNews.body.is_published, false, '未来时间的定时新闻应暂未公开');

    const schedNewsAnon = await reqRaw('GET', `/api/public/news/${schedNews.body.id}`);
    assert.strictEqual(schedNewsAnon.status, 404, '未到时间的定时新闻不得被普通访客访问');
    const schedNewsAnonPreview = await reqRaw('GET', `/api/public/news/${schedNews.body.id}?preview=1`);
    assert.strictEqual(schedNewsAnonPreview.status, 404, '未登录访问草稿/定时稿 ?preview=1 必须返回 404');
    const schedNewsAdminPreview = await reqRaw('GET', `/api/public/news/${schedNews.body.id}?preview=1`, null, cookie);
    assert.strictEqual(schedNewsAdminPreview.status, 200, '管理员携带 Cookie 访问 ?preview=1 应可预览');
    assert.strictEqual(schedNewsAdminPreview.body.is_preview, true);
    assert.strictEqual(schedNewsAdminPreview.body.item.views, 0, '预览未发布内容不得增加浏览量');

    const dueNews = await reqRaw(
      'POST',
      '/api/admin/news',
      {
        title: '已到期定时新闻测试',
        category: '协会要闻',
        content_html: '<p>已到期立即上线</p>',
        publish_mode: 'scheduled',
        scheduled_publish_at: pastIso,
      },
      cookie
    );
    assert.strictEqual(dueNews.status, 201);
    assert.strictEqual(dueNews.body.is_published, true, '已到期的定时新闻应立即自动发布');
    const dueNewsPub = await reqRaw('GET', `/api/public/news/${dueNews.body.id}`);
    assert.strictEqual(dueNewsPub.status, 200);

    const draftNotice = await reqRaw(
      'POST',
      '/api/admin/notices',
      {
        title: '草稿公告测试',
        category: '常规通知',
        content_html: '<p>仅管理员可预览</p>',
        publish_mode: 'draft',
      },
      cookie
    );
    assert.strictEqual(draftNotice.status, 201);
    assert.strictEqual((await reqRaw('GET', `/api/public/notices/${draftNotice.body.id}?preview=1`)).status, 404);
    assert.strictEqual((await reqRaw('GET', `/api/public/notices/${draftNotice.body.id}?preview=1`, null, cookie)).status, 200);

    // 11.3 token_version：修改密码后当前设备自动续签，其他旧设备会话立即失效
    const createTmpAdmin = await reqRaw(
      'POST',
      '/api/admin/system/users',
      { username: 'secTestAdmin', owner_name: '测试员', department: '宣传部', role: 'admin', password: 'oldPassword123' },
      cookie
    );
    assert.strictEqual(createTmpAdmin.status, 201);
    const loginRes1 = await reqRaw('POST', '/api/auth/login', { username: 'secTestAdmin', password: 'oldPassword123' });
    const loginRes2 = await reqRaw('POST', '/api/auth/login', { username: 'secTestAdmin', password: 'oldPassword123' });
    const c1 = loginRes1.cookie;
    const c2 = loginRes2.cookie;
    assert.ok(c1 && c2);
    const chPwd = await reqRaw(
      'POST',
      '/api/auth/change-password',
      { currentPassword: 'oldPassword123', newPassword: 'newPassword456' },
      c1
    );
    assert.strictEqual(chPwd.status, 200);
    const c1New = chPwd.cookie || c1;
    const me1 = await reqRaw('GET', '/api/auth/me', null, c1New);
    const me2 = await reqRaw('GET', '/api/auth/me', null, c2);
    assert.strictEqual(me1.body.authenticated, true, '改密当前设备应自动续签保持登录');
    assert.strictEqual(me2.body.authenticated, false, '改密后其他旧设备会话必须立即失效');

    // 11.4 动态 robots.txt 与 sitemap.xml
    const robotsRes = await reqRaw('GET', '/robots.txt');
    assert.strictEqual(robotsRes.status, 200);
    const robotsText = typeof robotsRes.body === 'string' ? robotsRes.body : String(robotsRes.raw || '');
    assert.ok(robotsText.includes('Disallow: /admin') && robotsText.includes('Sitemap:'), 'robots.txt 应屏蔽后台并声明 Sitemap');

    const sitemapRes = await reqRaw('GET', '/sitemap.xml');
    assert.strictEqual(sitemapRes.status, 200);
    const sitemapText = typeof sitemapRes.body === 'string' ? sitemapRes.body : String(sitemapRes.raw || '');
    assert.ok(
      sitemapText.includes('<urlset') &&
        sitemapText.includes('/share/archives/') &&
        sitemapText.includes('/share/teams/') &&
        sitemapText.includes(`/share/news/${dueNews.body.id}`) &&
        !sitemapText.includes(`/share/news/${schedNews.body.id}`),
      'sitemap.xml 应仅包含已发布内容并涵盖赛事与球队'
    );

    // 11.5 v2.5.1：本地与异地备份独立周期 + 比赛回放外链（校验与返回）
    const saveRemoteIndep = await reqRaw(
      'PUT',
      '/api/admin/system/remote-backup',
      { enabled: false, interval_days: 3, repo: 'wxrinka1019/xjtu-fa-backups', keep_count: 6, tag_prefix: 'bk-' },
      cookie
    );
    assert.strictEqual(saveRemoteIndep.status, 200);
    assert.strictEqual(saveRemoteIndep.body.config.interval_days, 3, '异地备份应独立保存自己的周期');
    const localCfgCheck = await reqRaw('GET', '/api/admin/system/auto-backup', null, cookie);
    assert.strictEqual(localCfgCheck.body.config.interval_days, 7, '修改异地周期不得影响本地周期');
    assert.strictEqual(localCfgCheck.body.remote_config.interval_days, 3);

    const badReplay = await reqRaw(
      'PUT',
      `/api/admin/matches/${m1.body.id}`,
      { replay_url: 'javascript:alert(1)' },
      cookie
    );
    assert.strictEqual(badReplay.status, 400, '非法回放协议必须被拒绝');

    const okReplay = await reqRaw(
      'PUT',
      `/api/admin/matches/${m1.body.id}`,
      { replay_url: 'https://www.bilibili.com/video/BV1xx411c7mD' },
      cookie
    );
    assert.strictEqual(okReplay.status, 200);
    const m1ReplayDetail = await reqRaw('GET', `/api/public/matches/${m1.body.id}`);
    assert.strictEqual(m1ReplayDetail.body.item.replay_url, 'https://www.bilibili.com/video/BV1xx411c7mD', '比赛详情接口应返回 replay_url');

    console.log('12. 验证 v2.6.0：小组赛自动编排（仅起始日期自动推算结束日期 + 多场地均衡 + 星期筛选 + 写入回读）、排班冲突检测及报表导出路由已移除...');
    const schedArch = await reqRaw(
      'POST',
      '/api/admin/archives',
      { academic_year: '2025-2026学年', event_type: '秋季联赛', event_status: '进行中', title: '2026自动编排测试杯', event_date: '2026-06-01', end_date: '2026-06-30' },
      cookie
    );
    assert.strictEqual(schedArch.status, 201);
    const sArchId = schedArch.body.id;
    await reqRaw(
      'POST',
      `/api/admin/archives/${sArchId}/teams/batch`,
      { team_ids: [tHome.body.id, tAway.body.id, tHt1.body.id, tHt2.body.id], group_name: 'A组' },
      cookie
    );

    const assertScheduleInvariants = (body, expectedCount, minDate, allowedWd, label) => {
      assert.strictEqual(body.matches.length, expectedCount, `${label} 应生成 ${expectedCount} 场比赛`);
      const maxDate = body.matches.reduce((mx, pm) => (pm.date_str > mx ? pm.date_str : mx), '');
      assert.strictEqual(body.end_date, maxDate, `${label} 自动生成的 end_date 应等于最晚比赛日期`);
      assert.strictEqual(body.stats.end_date, maxDate, `${label} stats.end_date 应与 end_date 一致`);
      assert.ok(body.stats.used_days > 0, `${label} stats.used_days 应大于 0`);
      const seenDayVenue = new Set();
      const seenDayTeam = new Set();
      for (const pm of body.matches) {
        assert.ok(pm.date_str >= minDate, `${label} 日期早于起始日期: ${pm.date_str} < ${minDate}`);
        const wd = new Date(`${pm.date_str}T00:00:00Z`).getUTCDay();
        assert.ok(allowedWd.includes(wd), `${label} 星期不符筛选条件: ${pm.date_str} (wd=${wd})`);
        const dvKey = `${pm.date_str}|${pm.venue}`;
        assert.ok(!seenDayVenue.has(dvKey), `${label} 同日同场地出现多场比赛: ${dvKey}`);
        seenDayVenue.add(dvKey);
        for (const tid of [pm.home_team_id, pm.away_team_id]) {
          const dtKey = `${pm.date_str}|${tid}`;
          assert.ok(!seenDayTeam.has(dtKey), `${label} 同一支球队在同日安排了多场比赛: ${dtKey}`);
          seenDayTeam.add(dtKey);
        }
      }
      for (const vb of body.venue_balance || []) {
        assert.ok(vb.spread <= 1, `${label} 球队 ${vb.team_name} 场地分配差值过大: ${vb.spread}`);
      }
    };

    // Case 1: 单组 4 队、2 场地、仅起始日期 '2026-06-01'、周一/周三/周五
    const previewSched = await reqRaw(
      'POST',
      `/api/admin/archives/${sArchId}/matches/auto-schedule`,
      {
        dry_run: true,
        groups: ['A组'],
        format: 'single',
        start_match_no: 1,
        default_clock: '12:30',
        venues: ['兴庆校区-东南足球场', '兴庆校区-西南足球场'],
        start_date: '2026-06-01',
        allowed_weekdays: [1, 3, 5],
      },
      cookie
    );
    assert.strictEqual(previewSched.status, 200);
    assertScheduleInvariants(previewSched.body, 6, '2026-06-01', [1, 3, 5], 'Case1');

    const commitSched = await reqRaw(
      'POST',
      `/api/admin/archives/${sArchId}/matches/auto-schedule`,
      { dry_run: false, matches: previewSched.body.matches },
      cookie
    );
    assert.strictEqual(commitSched.status, 201);
    assert.strictEqual(commitSched.body.created, 6);

    const compAfterCommit = await reqRaw('GET', `/api/admin/archives/${sArchId}/competition`, null, cookie);
    assert.strictEqual(compAfterCommit.status, 200);
    assert.strictEqual(compAfterCommit.body.matches.length, 6, '写入后数据库应能读回全部 6 场自动编排比赛');
    for (const pm of previewSched.body.matches) {
      const hit = compAfterCommit.body.matches.find((cm) => String(cm.match_no) === String(pm.match_no));
      assert.ok(hit, `未在数据库中找到场序 ${pm.match_no}`);
      assert.strictEqual(hit.match_time, pm.match_time);
      assert.strictEqual(hit.venue, pm.venue);
      assert.strictEqual(hit.round_name, pm.round_name);
    }

    // Case 2: skip_existing 幂等性校验
    const previewSkip = await reqRaw(
      'POST',
      `/api/admin/archives/${sArchId}/matches/auto-schedule`,
      {
        dry_run: true,
        groups: ['A组'],
        format: 'single',
        skip_existing: true,
        venues: ['兴庆校区-东南足球场', '兴庆校区-西南足球场'],
        start_date: '2026-06-01',
        allowed_weekdays: [1, 3, 5],
      },
      cookie
    );
    assert.strictEqual(previewSkip.status, 200);
    assert.strictEqual(previewSkip.body.matches.length, 0, 'skip_existing=true 时已编排对阵应全部跳过');
    assert.strictEqual(previewSkip.body.stats.skipped_existing, 6);

    // Case 3: 多组 A组(4队) + B组(4队)、3 场地、仅周末 [6,0]、周二起始 '2026-09-01'
    const multiTeams = [];
    for (let i = 1; i <= 8; i++) {
      const tm = await reqRaw('POST', '/api/admin/teams', { name: `编排测试队${i}`, category: '书院足球队' }, cookie);
      assert.strictEqual(tm.status, 201);
      multiTeams.push(tm.body.id);
    }
    const multiArch = await reqRaw(
      'POST',
      '/api/admin/archives',
      { academic_year: '2026-2027学年', event_type: '秋季联赛', event_status: '进行中', title: '2026多组自动编排杯', event_date: '2026-09-01' },
      cookie
    );
    assert.strictEqual(multiArch.status, 201);
    const mArchId = multiArch.body.id;
    await reqRaw('POST', `/api/admin/archives/${mArchId}/teams/batch`, { team_ids: multiTeams.slice(0, 4), group_name: 'A组' }, cookie);
    await reqRaw('POST', `/api/admin/archives/${mArchId}/teams/batch`, { team_ids: multiTeams.slice(4, 8), group_name: 'B组' }, cookie);

    const previewMulti = await reqRaw(
      'POST',
      `/api/admin/archives/${mArchId}/matches/auto-schedule`,
      {
        dry_run: true,
        groups: ['A组', 'B组'],
        format: 'single',
        start_match_no: 1,
        default_clock: '14:00',
        venues: ['东南足球场', '西南足球场', '创新港足球场'],
        start_date: '2026-09-01',
        allowed_weekdays: [6, 0],
      },
      cookie
    );
    assert.strictEqual(previewMulti.status, 200);
    assertScheduleInvariants(previewMulti.body, 12, '2026-09-01', [6, 0], 'Case3');
    assert.strictEqual(previewMulti.body.matches[0].date_str, '2026-09-05', '周二 2026-09-01 起选周末应从周六 2026-09-05 开赛');

    // Case 4: 双循环、0 场地、工作日 [1,2,3,4,5]、起始 '2026-10-01'
    const previewDouble = await reqRaw(
      'POST',
      `/api/admin/archives/${mArchId}/matches/auto-schedule`,
      {
        dry_run: true,
        groups: ['A组'],
        format: 'double',
        venues: [],
        start_date: '2026-10-01',
        allowed_weekdays: [1, 2, 3, 4, 5],
      },
      cookie
    );
    assert.strictEqual(previewDouble.status, 200);
    assertScheduleInvariants(previewDouble.body, 12, '2026-10-01', [1, 2, 3, 4, 5], 'Case4');

    // Case 5: 空星期筛选与非法起始日期校验
    const badWd = await reqRaw(
      'POST',
      `/api/admin/archives/${mArchId}/matches/auto-schedule`,
      { dry_run: true, groups: ['A组'], start_date: '2026-10-01', allowed_weekdays: [] },
      cookie
    );
    assert.strictEqual(badWd.status, 400, 'allowed_weekdays 为空时应返回 400');
    const badDate = await reqRaw(
      'POST',
      `/api/admin/archives/${mArchId}/matches/auto-schedule`,
      { dry_run: true, groups: ['A组'], start_date: 'bad-date', allowed_weekdays: [1, 3, 5] },
      cookie
    );
    assert.strictEqual(badDate.status, 400, '非法起始日期应返回 400');

    // Case 6: 排班冲突检测（场地冲突 + 球队同日冲突 + 裁判冲突）
    const sampleM = previewSched.body.matches[0];
    await reqRaw(
      'PUT',
      `/api/admin/matches/${commitSched.body.ids[0]}`,
      { referee_id: ref1.body.id },
      cookie
    );
    const conflictRes = await reqRaw(
      'POST',
      '/api/admin/matches/check-conflicts',
      {
        match_time: sampleM.match_time,
        venue: sampleM.venue,
        home_team_id: sampleM.home_team_id,
        away_team_id: tHt1.body.id,
        referee_id: ref1.body.id,
      },
      cookie
    );
    assert.strictEqual(conflictRes.status, 200);
    const cTypes = new Set(conflictRes.body.conflicts.map((c) => c.type));
    assert.ok(cTypes.has('venue') && cTypes.has('referee') && cTypes.has('team'), `应同时检出场/裁/队三类冲突，实际: ${Array.from(cTypes).join(',')}`);

    // 验证两个新增报表导出路由已彻底移除（返回 404）
    const rmArchXlsx = await reqRaw('GET', `/api/admin/archives/${archId}/export-xlsx`, null, cookie);
    assert.strictEqual(rmArchXlsx.status, 404, '赛事报表导出接口应已移除');
    const rmRefXlsx = await reqRaw('GET', '/api/admin/referees/export-xlsx?academic_year=2025-2026%E5%AD%A6%E5%B9%B4', null, cookie);
    assert.strictEqual(rmRefXlsx.status, 404, '裁判报表导出接口应已移除');

    console.log('13. 验证 v2.6.1：一键导出赛果原生 Excel (.xlsx)（含单日筛选、文本格式防日期化、进球明细、裁判组及空结果校验）...');
    const fetchBin = (urlPath) =>
      new Promise((resolve, reject) => {
        const req = http.request(
          { hostname: '127.0.0.1', port: PORT, path: urlPath, method: 'GET', headers: { Cookie: cookie } },
          (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, buf: Buffer.concat(chunks) }));
          }
        );
        req.on('error', reject);
        req.end();
      });

    // 无已完赛场次的赛事应返回 400
    const emptyResXlsx = await reqRaw('GET', `/api/admin/archives/${sArchId}/results.xlsx`, null, cookie);
    assert.strictEqual(emptyResXlsx.status, 400, '无完赛赛果的赛事导出应返回 400');

    // 有已完赛场次的赛事导出全部赛果
    const resXlsx = await fetchBin(`/api/admin/archives/${archId}/results.xlsx`);
    assert.strictEqual(resXlsx.status, 200, '有完赛赛果的赛事应返回 200');
    assert.ok(String(resXlsx.headers['content-type'] || '').includes('spreadsheetml.sheet'), 'Content-Type 应为 xlsx');
    const resZip = new AdmZip(resXlsx.buf);
    const resNames = resZip.getEntries().map((e) => e.entryName);
    assert.ok(resNames.includes('xl/worksheets/sheet1.xml') && resNames.includes('xl/styles.xml') && resNames.includes('xl/workbook.xml'), 'xlsx 应包含核心工作表与样式文件');
    const sheet1Text = resZip.readAsText('xl/worksheets/sheet1.xml', 'utf8');
    const stylesText = resZip.readAsText('xl/styles.xml', 'utf8');
    assert.ok(stylesText.includes('numFmtId="49"'), 'styles.xml 应包含 Excel 文本格式 numFmtId=49 防止比分被误转为日期');
    assert.ok(sheet1Text.includes('<mergeCell ref="A1:M1"/>') && sheet1Text.includes('<mergeCell ref="A2:M2"/>'), 'sheet1.xml 应包含合并标题行');
    assert.ok(sheet1Text.includes('t="inlineStr"'), '单元格应使用 inlineStr 文本存储');
    assert.ok(sheet1Text.includes(' - '), 'sheet1.xml 应包含格式化比分文本');

    // 获取该赛事中一条已完赛比赛的日期做单日筛选验证
    const mainComp = await reqRaw('GET', `/api/admin/archives/${archId}/competition`, null, cookie);
    const firstCompleted = (mainComp.body.matches || []).find((m) => m.status === 'completed' && /^\d{4}-\d{2}-\d{2}/.test(m.match_time || ''));
    if (firstCompleted) {
      const dm = firstCompleted.match_time.match(/^(\d{4}-\d{2}-\d{2})/);
      const dayRes = await fetchBin(`/api/admin/archives/${archId}/results.xlsx?date=${dm[1]}`);
      assert.strictEqual(dayRes.status, 200, '单日筛选赛果导出应返回 200');
      const daySheet = new AdmZip(dayRes.buf).readAsText('xl/worksheets/sheet1.xml', 'utf8');
      assert.ok(daySheet.includes(dm[1]), '单日导出应包含所选日期');
    }
    const noDayRes = await reqRaw('GET', `/api/admin/archives/${archId}/results.xlsx?date=2099-01-01`, null, cookie);
    assert.strictEqual(noDayRes.status, 400, '无完赛场次的日期筛选应返回 400');

    console.log('14. 验证 v2.7.0：协会领导主席团/部长团拆分、照片字段、旧数据无损兼容与媒体清理保护...');
    {
      const putRes = await reqRaw(
        'PUT',
        '/api/admin/system/leadership',
        {
          terms: [
            {
              term: '2026-2027学年（第XX届）',
              presidium: [{ role: '主席', name: '测试主席', photo_url: '/uploads/images/test-leader-pres.jpg' }],
              ministers: [{ role: '竞赛部部长', name: '测试部长', photo_url: '/uploads/images/test-leader-min.jpg' }],
            },
          ],
        },
        cookie
      );
      assert.strictEqual(putRes.status, 200, '保存协会领导拆分结构应返回 200');
      const sitePub = await reqRaw('GET', '/api/public/site');
      assert.strictEqual(sitePub.status, 200);
      const termsPub = sitePub.body.settings.leadership_terms_list;
      assert.ok(Array.isArray(termsPub) && termsPub.length === 1, '公开站点配置应返回 leadership_terms_list');
      assert.strictEqual(termsPub[0].presidium[0].name, '测试主席');
      assert.strictEqual(termsPub[0].presidium[0].photo_url, '/uploads/images/test-leader-pres.jpg');
      assert.strictEqual(termsPub[0].ministers[0].name, '测试部长');
      assert.strictEqual(termsPub[0].ministers[0].photo_url, '/uploads/images/test-leader-min.jpg');

      // 旧格式 members 自动无损归类到 presidium / ministers
      const legacyPut = await reqRaw(
        'PUT',
        '/api/admin/system/leadership',
        {
          terms: [
            {
              term: '2022-2023学年（历史）',
              members: [
                { role: '社长', name: '旧社长' },
                { role: '副主席', name: '旧副主席' },
                { role: '宣传部部长', name: '旧宣传部长' },
              ],
            },
          ],
        },
        cookie
      );
      assert.strictEqual(legacyPut.status, 200);
      const legacyTerms = legacyPut.body.terms;
      assert.strictEqual(legacyTerms[0].presidium.length, 2, '旧格式社长/副主席应归入主席团');
      assert.strictEqual(legacyTerms[0].ministers.length, 1, '旧格式部长应归入部长团');

      // 验证 media-cleanup.js 保护协会领导照片（不列入孤儿文件）
      fs.mkdirSync(path.join(SCRATCH_UPLOADS, 'images'), { recursive: true });
      const dummyLeaderImg = path.join(SCRATCH_UPLOADS, 'images', 'test-leader-pres.jpg');
      fs.writeFileSync(dummyLeaderImg, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
      // 重新写入含 photo_url 的记录
      await reqRaw(
        'PUT',
        '/api/admin/system/leadership',
        {
          terms: [
            {
              term: '2026-2027学年',
              presidium: [{ role: '主席', name: '测试主席', photo_url: '/uploads/images/test-leader-pres.jpg' }],
              ministers: [],
            },
          ],
        },
        cookie
      );
      const mediaStats = await reqRaw('GET', '/api/admin/system/media/scan', null, cookie);
      assert.strictEqual(mediaStats.status, 200, '获取媒体扫描结果应返回 200');
      assert.ok(mediaStats.body.usedFiles >= 1, '协会领导照片应被计入已引用媒体');
      const orphanNames = (mediaStats.body.orphanFiles || []).map((o) => o.url || o.filename || o);
      assert.ok(!orphanNames.some((n) => String(n).includes('test-leader-pres.jpg')), '协会领导照片必须受保护，不得被识别为孤儿文件');
    }

    console.log('15. 验证 v2.7.1：历史纪录 API（含单场进球最多、移除奖杯榜/助攻榜、严格隐私隔离）与已删除对比/试算器接口返回 404...');
    {
      const assertNoPrivateFields = (obj, label) => {
        const s = JSON.stringify(obj);
        assert.ok(!s.includes('"student_id"'), label + ' 严禁泄露 student_id');
        assert.ok(!s.includes('"class_name"'), label + ' 严禁泄露 class_name');
        assert.ok(!s.includes('"contact"'), label + ' 严禁泄露 contact');
      };

      const recAll = await reqRaw('GET', '/api/public/records');
      assert.strictEqual(recAll.status, 200, '/api/public/records 应返回 200');
      assert.ok(Array.isArray(recAll.body.champions_wall), 'records 应返回 champions_wall 数组');
      assert.strictEqual(recAll.body.trophy_leaderboard, undefined, '奖杯榜应已移除');
      assert.strictEqual(recAll.body.all_time_assisters, undefined, '历史总助攻榜应已移除');
      assert.ok(Array.isArray(recAll.body.all_time_scorers), 'records 应返回 all_time_scorers 数组');
      assert.ok(Array.isArray(recAll.body.all_time_appearances), 'records 应返回 all_time_appearances 数组');
      assert.ok(Array.isArray(recAll.body.single_tournament_goals), 'records 应返回 single_tournament_goals 数组');
      assert.ok(Array.isArray(recAll.body.single_match_goals), 'records 应返回 single_match_goals 数组');
      const tr = recAll.body.team_records;
      assert.ok(tr && typeof tr === 'object', 'records 应返回 team_records');
      assert.ok(
        Array.isArray(tr.peak_xcr) &&
          Array.isArray(tr.club_top_scorers) &&
          Array.isArray(tr.longest_win_streak) &&
          Array.isArray(tr.longest_unbeaten_streak) &&
          Array.isArray(tr.biggest_margins) &&
          Array.isArray(tr.highest_scoring_matches),
        'team_records 应包含全部书院纪录榜单与 highest_scoring_matches'
      );
      if (tr.highest_scoring_matches.length) {
        const hs = tr.highest_scoring_matches;
        for (let i = 0; i < hs.length; i++) {
          assert.strictEqual(hs[i].total_goals, hs[i].home_score + hs[i].away_score, 'total_goals 应等于两队进球之和');
          if (i > 0) assert.ok(hs[i - 1].total_goals >= hs[i].total_goals, '单场进球最多榜应按总进球降序排列');
        }
      }
      assertNoPrivateFields(recAll.body, '/api/public/records');

      const recType = await reqRaw('GET', '/api/public/records?event_type=' + encodeURIComponent('秋季联赛'));
      assert.strictEqual(recType.status, 200);
      assertNoPrivateFields(recType.body, '/api/public/records?event_type=');

      // 确认已删除的对比与试算器 API 均不可用（compare 会落入 :id 校验返回「无效的... ID」，simulate 返回 404）
      const rmTeamCmp = await reqRaw('GET', '/api/public/teams/compare?a=1&b=2');
      assert.strictEqual(rmTeamCmp.status, 400, '/api/public/teams/compare 应已移除');
      assert.strictEqual(rmTeamCmp.body && rmTeamCmp.body.error, '无效的球队 ID');
      const rmPlayerCmp = await reqRaw('GET', '/api/public/players/compare?a=1&b=2');
      assert.strictEqual(rmPlayerCmp.status, 400, '/api/public/players/compare 应已移除');
      assert.strictEqual(rmPlayerCmp.body && rmPlayerCmp.body.error, '无效的球员 ID');
      const rmSim = await reqRaw('GET', '/api/public/teams/rankings/simulate?home_id=1&away_id=2');
      assert.strictEqual(rmSim.status, 404, '/api/public/teams/rankings/simulate 应已移除');
    }

    console.log('16. 验证 v2.7.0：PWA 动态 Manifest 与只读静态壳 Service Worker...');
    {
      const mf = await reqRaw('GET', '/manifest.webmanifest');
      assert.strictEqual(mf.status, 200, '/manifest.webmanifest 应返回 200');
      assert.ok(String(mf.headers['content-type'] || '').includes('manifest+json'), 'manifest Content-Type 应包含 manifest+json');
      const mfJson = JSON.parse(mf.raw);
      assert.ok(mfJson.name && mfJson.short_name && Array.isArray(mfJson.icons) && mfJson.icons.length >= 1, 'manifest 应含 name, short_name 与 icons');

      const sw = await reqRaw('GET', '/sw.js');
      assert.strictEqual(sw.status, 200, '/sw.js 应返回 200');
      assert.ok(String(sw.headers['content-type'] || '').includes('javascript'), '/sw.js Content-Type 应为 javascript');
      assert.ok(String(sw.headers['cache-control'] || '').includes('no-cache'), '/sw.js 必须设置 no-cache 响应头');
      assert.ok(sw.raw.includes('/api/') && sw.raw.includes('/admin'), '/sw.js 应绕过 /api/ 与 /admin');
    }

    console.log('17. 验证 v2.7.5：全站统一学年校验（B = A + 1）与 8 月 1 日自动推导...');
    {
      const badAy = await reqRaw(
        'POST',
        '/api/admin/archives',
        { academic_year: '2025-2027学年', event_type: '其他赛事', event_status: '进行中', title: '非法学年测试', event_date: '2026-06-01' },
        cookie
      );
      assert.strictEqual(badAy.status, 400, '不满足 B=A+1 的学年应返回 400');

      const autoJul = await reqRaw(
        'POST',
        '/api/admin/archives',
        { academic_year: '', event_type: '其他赛事', event_status: '进行中', title: '7月31日自动学年测试', event_date: '2026-07-31' },
        cookie
      );
      assert.strictEqual(autoJul.status, 201);
      const julDetail = await reqRaw('GET', `/api/public/archives/${autoJul.body.id}`);
      assert.strictEqual(julDetail.body.item.academic_year, '2025-2026学年', '2026-07-31 应自动归入 2025-2026学年');
      await reqRaw('DELETE', `/api/admin/archives/${autoJul.body.id}`, null, cookie);

      const autoAug = await reqRaw(
        'POST',
        '/api/admin/archives',
        { academic_year: '', event_type: '其他赛事', event_status: '进行中', title: '8月1日自动学年测试', event_date: '2026-08-01' },
        cookie
      );
      assert.strictEqual(autoAug.status, 201);
      const augDetail = await reqRaw('GET', `/api/public/archives/${autoAug.body.id}`);
      assert.strictEqual(augDetail.body.item.academic_year, '2026-2027学年', '2026-08-01 应自动归入 2026-2027学年');
      await reqRaw('DELETE', `/api/admin/archives/${autoAug.body.id}`, null, cookie);
    }

    console.log('=== ALL v2.7.5 E2E ASSERTIONS PASSED! ===');
  } finally {
    await stopServer(server);
    fs.rmSync(SCRATCH_DATA, { recursive: true, force: true });
    fs.rmSync(SCRATCH_UPLOADS, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('E2E v5.0.0 FAILED:', err);
  process.exit(1);
});
