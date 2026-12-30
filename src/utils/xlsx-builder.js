const AdmZip = require('adm-zip');

function escapeXml(str) {
  return String(str === null || str === undefined ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colIndexToLetter(idx0) {
  let n = idx0 + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function sanitizeSheetName(name, fallbackIdx, usedSet) {
  let base = String(name || `Sheet${fallbackIdx}`)
    .replace(/[\\/?*[\]:]/g, ' ')
    .trim()
    .slice(0, 28);
  if (!base) base = `Sheet${fallbackIdx}`;
  let candidate = base;
  let seq = 2;
  while (usedSet.has(candidate)) {
    const suffix = `_${seq}`;
    candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
    seq += 1;
  }
  usedSet.add(candidate);
  return candidate;
}

function buildCellXml(ref, val, styleIdx, type) {
  if (val === null || val === undefined || val === '') {
    return `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t></t></is></c>`;
  }
  if (type === 'number' && typeof val === 'number' && Number.isFinite(val)) {
    return `<c r="${ref}" s="${styleIdx}"><v>${val}</v></c>`;
  }
  return `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t xml:space="preserve">${escapeXml(val)}</t></is></c>`;
}

function buildSheetXml(sheet) {
  const columns = Array.isArray(sheet.columns) && sheet.columns.length ? sheet.columns : [{ header: '内容', width: 24, type: 'text' }];
  const colCount = columns.length;
  const colsXml = columns
    .map((c, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${c.width || 16}" customWidth="1"/>`)
    .join('');

  const rowsXml = [];
  const merges = [];
  let rowNum = 1;

  // 顶部可选标题横幅
  if (sheet.titleBanner) {
    const lastCol = colIndexToLetter(colCount - 1);
    const cells = [buildCellXml(`A${rowNum}`, sheet.titleBanner, 4, 'text')];
    for (let c = 1; c < colCount; c++) {
      cells.push(`<c r="${colIndexToLetter(c)}${rowNum}" s="4"/>`);
    }
    rowsXml.push(`<row r="${rowNum}" ht="28" customHeight="1">${cells.join('')}</row>`);
    if (colCount > 1) merges.push(`A${rowNum}:${lastCol}${rowNum}`);
    rowNum += 1;
  }

  // 主表头行
  if (!sheet.hideHeader) {
    rowsXml.push(
      `<row r="${rowNum}" ht="25" customHeight="1">${columns
        .map((c, i) => buildCellXml(`${colIndexToLetter(i)}${rowNum}`, c.header || '', 1, 'text'))
        .join('')}</row>`
    );
    rowNum += 1;
  }

  for (const row of sheet.rows || []) {
    if (row && typeof row === 'object' && !Array.isArray(row)) {
      if (row.__section) {
        const lastCol = colIndexToLetter(colCount - 1);
        const cells = [buildCellXml(`A${rowNum}`, row.__section, 4, 'text')];
        for (let c = 1; c < colCount; c++) {
          cells.push(`<c r="${colIndexToLetter(c)}${rowNum}" s="4"/>`);
        }
        rowsXml.push(`<row r="${rowNum}" ht="24" customHeight="1">${cells.join('')}</row>`);
        if (colCount > 1) merges.push(`A${rowNum}:${lastCol}${rowNum}`);
        rowNum += 1;
        continue;
      }
      if (row.__header && Array.isArray(row.__header)) {
        rowsXml.push(
          `<row r="${rowNum}" ht="24" customHeight="1">${row.__header
            .map((h, i) => buildCellXml(`${colIndexToLetter(i)}${rowNum}`, h, 1, 'text'))
            .join('')}</row>`
        );
        rowNum += 1;
        continue;
      }
      if (row.__blank) {
        rowsXml.push(`<row r="${rowNum}" ht="12" customHeight="1"/>`);
        rowNum += 1;
        continue;
      }
    }

    const arr = Array.isArray(row) ? row : [];
    const cellsXml = columns.map((col, i) => {
      const ref = `${colIndexToLetter(i)}${rowNum}`;
      const val = arr[i];
      const isTextStyle = col.type === 'text' || typeof val === 'string';
      const styleIdx = isTextStyle ? 2 : 3;
      const cellType = col.type === 'number' && typeof val === 'number' ? 'number' : 'text';
      return buildCellXml(ref, val, styleIdx, cellType);
    });
    rowsXml.push(`<row r="${rowNum}" ht="21" customHeight="1">${cellsXml.join('')}</row>`);
    rowNum += 1;
  }

  const mergeXml = merges.length
    ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
    : '';

  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    `<cols>${colsXml}</cols>`,
    `<sheetData>${rowsXml.join('')}</sheetData>`,
    mergeXml,
    '</worksheet>',
  ].join('');
}

function buildWorkbookXlsxBuffer(rawSheets) {
  const usedNames = new Set();
  const sheets = (rawSheets || []).map((s, idx) => ({
    ...s,
    safeName: sanitizeSheetName(s.name, idx + 1, usedNames),
  }));
  const zip = new AdmZip();

  const sheetOverrides = sheets
    .map(
      (_s, idx) =>
        `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheetOverrides}
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const sheetTags = sheets
    .map((s, idx) => `<sheet name="${escapeXml(s.safeName)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`)
    .join('');

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetTags}</sheets>
</workbook>`;

  const wbRelTags = sheets
    .map(
      (_s, idx) =>
        `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
    )
    .join('');

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${wbRelTags}
  <Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  // 样式表：0 默认 / 1 交大蓝表头白字粗体 / 2 文本格式(@)带边框 / 3 常规带边框 / 4 浅蓝分节横幅
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="4">
    <font><sz val="11"/><name val="微软雅黑"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="微软雅黑"/></font>
    <font><sz val="10"/><name val="微软雅黑"/></font>
    <font><b/><sz val="11"/><color rgb="FF003B73"/><name val="微软雅黑"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF004E97"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEAF3FC"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="5">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="49" fontId="2" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
  </cellXfs>
</styleSheet>`;

  zip.addFile('[Content_Types].xml', Buffer.from(contentTypesXml, 'utf8'));
  zip.addFile('_rels/.rels', Buffer.from(rootRelsXml, 'utf8'));
  zip.addFile('xl/workbook.xml', Buffer.from(workbookXml, 'utf8'));
  zip.addFile('xl/_rels/workbook.xml.rels', Buffer.from(workbookRelsXml, 'utf8'));
  zip.addFile('xl/styles.xml', Buffer.from(stylesXml, 'utf8'));
  sheets.forEach((s, idx) => {
    zip.addFile(`xl/worksheets/sheet${idx + 1}.xml`, Buffer.from(buildSheetXml(s), 'utf8'));
  });

  return zip.toBuffer();
}

/* ==================== 业务报表 1：单届赛事数据汇总（5 张工作表） ==================== */
function buildArchiveReportXlsxBuffer(archiveRow, compData) {
  const comp = compData || {};
  const matches = Array.isArray(comp.matches) ? comp.matches : [];
  const groupStandings = Array.isArray(comp.group_standings) ? comp.group_standings : [];
  const finalStandings = Array.isArray(comp.final_standings) ? comp.final_standings : [];
  const topScorers = Array.isArray(comp.top_scorers) ? comp.top_scorers : [];
  const topAssisters = Array.isArray(comp.top_assisters) ? comp.top_assisters : [];
  const playerCards = Array.isArray(comp.player_cards) ? comp.player_cards : [];
  const teamCards = Array.isArray(comp.team_cards) ? comp.team_cards : [];

  const title = archiveRow.title || '赛事数据报表';
  const qualLabel = (s) => (s === 'qualified' ? '确认晋级' : s === 'eliminated' ? '确认淘汰' : '—');

  // Sheet 1: 赛事概览与名次
  const sheet1Rows = [
    ['赛事名称', title, '学年', archiveRow.academic_year || ''],
    ['赛事类别', archiveRow.event_type || '', '状态', archiveRow.event_status || ''],
    ['起止日期', [archiveRow.event_date, archiveRow.end_date].filter(Boolean).join(' 至 '), '校区', archiveRow.campus || ''],
    ['冠军', archiveRow.champion || '—', '亚军', archiveRow.runner_up || '—'],
    ['季军', archiveRow.third_place || '—', '参赛队数 / 场次', `${(comp.teams || []).length} 队 / ${matches.length} 场`],
    { __blank: true },
    { __section: '球队最终名次' },
    {
      __header: ['名次', '球队', '成绩阶段', '场次', '胜', '平', '负', '进/失', '净胜球', '场均积分', '公平竞赛分'],
    },
    ...finalStandings.map((r) => [
      r.rank_label || (r.rank ? `第${r.rank}名` : '—'),
      r.team_name || '',
      r.stage_label || '',
      Number(r.played || 0),
      Number(r.wins || 0),
      Number(r.draws || 0),
      Number(r.losses || 0),
      `${r.goals_for || 0}/${r.goals_against || 0}`,
      Number(r.goal_diff || 0),
      r.ppg !== undefined ? Number(r.ppg).toFixed(2) : '0.00',
      Number(r.fair_play_points || 0),
    ]),
  ];

  // Sheet 2: 小组赛积分榜
  const sheet2Rows = [];
  for (const grp of groupStandings) {
    sheet2Rows.push({ __section: grp.group_name || '小组赛' });
    sheet2Rows.push({
      __header: ['排名', '球队', '轮次', '胜', '平', '负', '进/失', '净胜球', '积分', '晋级状态'],
    });
    (grp.rows || []).forEach((r, idx) => {
      sheet2Rows.push([
        idx + 1,
        r.team_name || '',
        Number(r.played || 0),
        Number(r.wins || 0),
        Number(r.draws || 0),
        Number(r.losses || 0),
        `${r.goals_for || 0}/${r.goals_against || 0}`,
        Number(r.goal_diff || 0),
        Number(r.points || 0),
        qualLabel(r.qual_status),
      ]);
    });
    sheet2Rows.push({ __blank: true });
  }
  if (!sheet2Rows.length) {
    sheet2Rows.push(['暂无小组赛积分榜数据']);
  }

  // Sheet 3: 全部赛程赛果
  const sheet3Rows = matches.map((m) => {
    const isComp = m.status === 'completed';
    const score = isComp ? `${m.home_score ?? 0}:${m.away_score ?? 0}` : 'VS';
    const pen =
      isComp && m.home_penalty_score !== null && m.away_penalty_score !== null
        ? `${m.home_penalty_score}:${m.away_penalty_score}`
        : '';
    const otherRefs = [
      m.assistant_referee_1_name ? `一助:${m.assistant_referee_1_name}` : '',
      m.assistant_referee_2_name ? `二助:${m.assistant_referee_2_name}` : '',
      m.fourth_official_name ? `四官:${m.fourth_official_name}` : '',
    ]
      .filter(Boolean)
      .join(' / ');
    return [
      m.match_no || '',
      m.stage || '',
      m.round_name || '',
      m.match_time || '',
      m.venue || '',
      m.home_team_name || '',
      score,
      pen,
      m.away_team_name || '',
      m.referee_name || '',
      otherRefs,
      isComp ? '已完赛' : '未开始',
      m.replay_url || '',
    ];
  });

  // Sheet 4: 射手榜与助攻榜
  const sheet4Rows = [
    { __section: '射手榜（进球/点球）' },
    { __header: ['排名', '号码', '球员', '所属球队', '进球/点球'] },
    ...topScorers.map((s, idx) => [
      idx + 1,
      s.jersey_number || '',
      s.player_name || '',
      s.team_name || '',
      `${s.goals || 0}/${s.penalties || 0}`,
    ]),
    { __blank: true },
    { __section: '助攻榜' },
    { __header: ['排名', '号码', '球员', '所属球队', '助攻'] },
    ...topAssisters.map((a, idx) => [
      idx + 1,
      a.jersey_number || '',
      a.player_name || '',
      a.team_name || '',
      Number(a.assists || 0),
    ]),
  ];

  // Sheet 5: 红黄牌统计（黄牌在前、红牌在后）
  const sheet5Rows = [
    { __section: '球员红黄牌榜' },
    { __header: ['排名', '号码', '球员', '所属球队', '黄牌', '红牌'] },
    ...playerCards.map((c, idx) => [
      idx + 1,
      c.jersey_number || '',
      c.player_name || '',
      c.team_name || '',
      Number(c.yellow_cards || 0),
      Number(c.red_cards || 0),
    ]),
    { __blank: true },
    { __section: '球队红黄牌榜' },
    { __header: ['排名', '球队', '黄牌', '红牌', '公平竞赛分', ''] },
    ...teamCards.map((c, idx) => [
      idx + 1,
      c.team_name || '',
      Number(c.yellow_cards || 0),
      Number(c.red_cards || 0),
      Number(c.fair_play_points || 0),
      '',
    ]),
  ];

  return buildWorkbookXlsxBuffer([
    {
      name: '赛事概览与名次',
      titleBanner: `${title} · 赛事数据汇总`,
      hideHeader: true,
      columns: [
        { header: '名次', width: 12, type: 'text' },
        { header: '球队', width: 22, type: 'text' },
        { header: '成绩阶段', width: 14, type: 'text' },
        { header: '场次', width: 10, type: 'number' },
        { header: '胜', width: 8, type: 'number' },
        { header: '平', width: 8, type: 'number' },
        { header: '负', width: 8, type: 'number' },
        { header: '进/失', width: 10, type: 'text' },
        { header: '净胜球', width: 10, type: 'number' },
        { header: '场均积分', width: 12, type: 'text' },
        { header: '公平竞赛分', width: 12, type: 'number' },
      ],
      rows: sheet1Rows,
    },
    {
      name: '小组赛积分榜',
      hideHeader: true,
      columns: [
        { header: '排名', width: 8, type: 'number' },
        { header: '球队', width: 22, type: 'text' },
        { header: '轮次', width: 8, type: 'number' },
        { header: '胜', width: 8, type: 'number' },
        { header: '平', width: 8, type: 'number' },
        { header: '负', width: 8, type: 'number' },
        { header: '进/失', width: 10, type: 'text' },
        { header: '净胜球', width: 10, type: 'number' },
        { header: '积分', width: 8, type: 'number' },
        { header: '晋级状态', width: 12, type: 'text' },
      ],
      rows: sheet2Rows,
    },
    {
      name: '全部赛程赛果',
      columns: [
        { header: '场序', width: 8, type: 'text' },
        { header: '阶段', width: 10, type: 'text' },
        { header: '轮次', width: 14, type: 'text' },
        { header: '比赛时间', width: 18, type: 'text' },
        { header: '场地', width: 24, type: 'text' },
        { header: '主队', width: 20, type: 'text' },
        { header: '比分', width: 10, type: 'text' },
        { header: '点球', width: 10, type: 'text' },
        { header: '客队', width: 20, type: 'text' },
        { header: '主裁判', width: 12, type: 'text' },
        { header: '边裁与四官', width: 28, type: 'text' },
        { header: '状态', width: 10, type: 'text' },
        { header: '回放链接', width: 32, type: 'text' },
      ],
      rows: sheet3Rows,
    },
    {
      name: '射手榜与助攻榜',
      hideHeader: true,
      columns: [
        { header: '排名', width: 8, type: 'number' },
        { header: '号码', width: 8, type: 'text' },
        { header: '球员', width: 18, type: 'text' },
        { header: '所属球队', width: 22, type: 'text' },
        { header: '进球/点球', width: 14, type: 'text' },
      ],
      rows: sheet4Rows,
    },
    {
      name: '红黄牌统计',
      hideHeader: true,
      columns: [
        { header: '排名', width: 8, type: 'number' },
        { header: '号码/球队', width: 22, type: 'text' },
        { header: '球员/黄牌', width: 18, type: 'text' },
        { header: '所属球队/红牌', width: 22, type: 'text' },
        { header: '黄牌', width: 12, type: 'number' },
        { header: '红牌', width: 10, type: 'number' },
      ],
      rows: sheet5Rows,
    },
  ]);
}

/* ==================== 业务报表 2：裁判员执裁统计（2 张工作表） ==================== */
function buildRefereesReportXlsxBuffer({ academicYear = '全部', referees = [], matches = [] }) {
  const yearTitle = academicYear && academicYear !== '全部' ? academicYear : '全部学年';

  const summaryRows = referees.map((r, idx) => [
    idx + 1,
    r.name || '',
    r.level || '校级裁判',
    r.status || '在任',
    r.student_id || '',
    r.contact || '',
    Number(r.total_count || 0),
    Number(r.main_count || 0),
    Number(r.ar1_count || 0),
    Number(r.ar2_count || 0),
    Number(r.fourth_count || 0),
    Number(r.yellow_issued || 0),
    Number(r.syr_issued || 0),
    Number(r.red_issued || 0),
  ]);

  const detailRows = matches.map((m) => [
    m.academic_year || '',
    m.archive_title || '',
    m.match_no || '',
    [m.stage, m.round_name].filter(Boolean).join(' · '),
    m.match_time || '',
    m.venue || '',
    m.home_team_name || '',
    m.status === 'completed' ? `${m.home_score ?? 0}:${m.away_score ?? 0}` : 'VS',
    m.away_team_name || '',
    m.referee_name || '',
    m.ar1_name || '',
    m.ar2_name || '',
    m.fourth_name || '',
    m.status === 'completed' ? '已完赛' : '未开始',
  ]);

  return buildWorkbookXlsxBuffer([
    {
      name: '裁判执裁汇总',
      titleBanner: `西安交通大学学生足球协会 · 裁判员执裁统计（${yearTitle}）`,
      columns: [
        { header: '排名', width: 8, type: 'number' },
        { header: '姓名', width: 14, type: 'text' },
        { header: '裁判级别', width: 15, type: 'text' },
        { header: '状态', width: 8, type: 'text' },
        { header: '学号', width: 18, type: 'text' },
        { header: '联系方式', width: 20, type: 'text' },
        { header: '总执裁', width: 10, type: 'number' },
        { header: '主裁判', width: 10, type: 'number' },
        { header: '第一助理', width: 10, type: 'number' },
        { header: '第二助理', width: 10, type: 'number' },
        { header: '第四官员', width: 10, type: 'number' },
        { header: '主裁黄牌', width: 10, type: 'number' },
        { header: '双黄变一红', width: 12, type: 'number' },
        { header: '直接红牌', width: 10, type: 'number' },
      ],
      rows: summaryRows,
    },
    {
      name: '逐场执裁明细',
      columns: [
        { header: '学年', width: 14, type: 'text' },
        { header: '赛事名称', width: 24, type: 'text' },
        { header: '场序', width: 8, type: 'text' },
        { header: '阶段轮次', width: 18, type: 'text' },
        { header: '比赛时间', width: 18, type: 'text' },
        { header: '场地', width: 22, type: 'text' },
        { header: '主队', width: 18, type: 'text' },
        { header: '比分', width: 9, type: 'text' },
        { header: '客队', width: 18, type: 'text' },
        { header: '主裁判', width: 12, type: 'text' },
        { header: '第一助理裁判', width: 14, type: 'text' },
        { header: '第二助理裁判', width: 14, type: 'text' },
        { header: '第四官员', width: 12, type: 'text' },
        { header: '状态', width: 10, type: 'text' },
      ],
      rows: detailRows,
    },
  ]);
}

module.exports = {
  buildWorkbookXlsxBuffer,
  buildArchiveReportXlsxBuffer,
  buildRefereesReportXlsxBuffer,
};
