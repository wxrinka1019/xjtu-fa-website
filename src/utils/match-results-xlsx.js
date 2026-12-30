const AdmZip = require('adm-zip');

/* ==================== 赛事赛果原生 Excel (.xlsx) 导出生成器 ==================== */
// - 零新增外部依赖，基于项目已有的 adm-zip 直接构建标准 OOXML 工作簿
// - 场序、比赛日期、开球时间、比分、点球比分均使用 t="inlineStr" + numFmtId="49"（文本格式 "@"）
//   杜绝 Excel / WPS 将 "3 - 1" 或 "2-1" 自动识别为日期

function escapeXml(str) {
  return String(str === null || str === undefined ? '' : str)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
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

function buildInlineStrCell(ref, value, styleIdx) {
  const sAttr = styleIdx !== undefined && styleIdx !== null ? ` s="${styleIdx}"` : '';
  return `<c r="${ref}" t="inlineStr"${sAttr}><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

function parseDateAndClock(rawTime) {
  const s = String(rawTime || '').trim();
  if (!s) return { dateStr: '', clock: '' };
  const dm = s.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  const tm = s.match(/(\d{1,2}:\d{2})/);
  const pad2 = (v) => String(parseInt(v, 10)).padStart(2, '0');
  const dateStr = dm ? `${dm[1]}-${pad2(dm[2])}-${pad2(dm[3])}` : '';
  const clock = tm ? `${pad2(tm[1].split(':')[0])}:${tm[1].split(':')[1]}` : '';
  return { dateStr, clock };
}

function formatGoalSummary(match) {
  const events = Array.isArray(match && match.events) ? match.events : [];
  const goalTypes = new Set(['goal', 'penalty_goal', 'own_goal']);
  const homeParts = [];
  const awayParts = [];
  for (const ev of events) {
    if (!ev || !goalTypes.has(ev.event_type)) continue;
    const isHomeCredit =
      (ev.event_type === 'own_goal' && Number(ev.team_id) === Number(match.away_team_id)) ||
      (ev.event_type !== 'own_goal' && Number(ev.team_id) === Number(match.home_team_id));
    const minLbl = ev.minute_label || `${ev.minute ?? 0}'`;
    const numStr = ev.player_jersey ? `${ev.player_jersey}号 ` : '';
    const suffix = ev.event_type === 'penalty_goal' ? '(点)' : ev.event_type === 'own_goal' ? '(乌龙)' : '';
    const txt = `${minLbl} ${numStr}${ev.player_name || '球员'}${suffix}`;
    if (isHomeCredit) homeParts.push(txt);
    else awayParts.push(txt);
  }
  const segments = [];
  if (homeParts.length) segments.push(`主: ${homeParts.join('、')}`);
  if (awayParts.length) segments.push(`客: ${awayParts.join('、')}`);
  return segments.join('；');
}

function formatRefereeTeam(match) {
  if (!match) return '';
  if (Array.isArray(match.referee_crew) && match.referee_crew.length > 0) {
    return match.referee_crew
      .filter((r) => r && r.name)
      .map((r) => `${r.short_role || r.role || '裁判'}:${r.name}`)
      .join(' / ');
  }
  const parts = [];
  if (match.referee_name) parts.push(`主裁:${match.referee_name}`);
  if (match.assistant_referee_1_name) parts.push(`一助:${match.assistant_referee_1_name}`);
  if (match.assistant_referee_2_name) parts.push(`二助:${match.assistant_referee_2_name}`);
  if (match.fourth_official_name) parts.push(`四官:${match.fourth_official_name}`);
  return parts.join(' / ');
}

function computeWinnerLabel(match) {
  const hs = Number(match.home_score ?? 0);
  const as = Number(match.away_score ?? 0);
  if (hs > as) return match.home_team_name || '主队';
  if (as > hs) return match.away_team_name || '客队';
  const hp = match.home_penalty_score;
  const ap = match.away_penalty_score;
  if (hp !== null && hp !== undefined && ap !== null && ap !== undefined && Number(hp) !== Number(ap)) {
    return Number(hp) > Number(ap)
      ? `${match.home_team_name || '主队'}（点球胜）`
      : `${match.away_team_name || '客队'}（点球胜）`;
  }
  return '平局';
}

function formatBeijingNow() {
  const dt = new Date(Date.now() + 8 * 3600 * 1000);
  const pad2 = (n) => String(n).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())} ${pad2(dt.getUTCHours())}:${pad2(dt.getUTCMinutes())}`;
}

function estimateWrappedLines(text, colWidthChars) {
  const raw = String(text || '');
  if (!raw) return 1;
  const maxUnits = Math.max(8, colWidthChars - 2);
  let totalLines = 0;
  for (const para of raw.split('\n')) {
    let units = 0;
    let lines = 1;
    for (let i = 0; i < para.length; i++) {
      const code = para.charCodeAt(i);
      const u = code > 127 ? 1.85 : 1;
      if (units + u > maxUnits && units > 0) {
        lines += 1;
        units = u;
      } else {
        units += u;
      }
    }
    totalLines += lines;
  }
  return Math.max(1, totalLines);
}

function buildMatchResultsXlsxBuffer(archiveRow, completedMatches, options = {}) {
  const dateFilter = String((options && options.dateFilter) || '').trim();
  const list = [...(Array.isArray(completedMatches) ? completedMatches : [])].sort((a, b) => {
    const ta = parseDateAndClock(a.match_time);
    const tb = parseDateAndClock(b.match_time);
    const da = ta.dateStr || '9999-99-99';
    const dbStr = tb.dateStr || '9999-99-99';
    if (da !== dbStr) return da.localeCompare(dbStr);
    if (ta.clock !== tb.clock) return (ta.clock || '99:99').localeCompare(tb.clock || '99:99');
    const na = parseInt(String(a.match_no || '').trim(), 10);
    const nb = parseInt(String(b.match_no || '').trim(), 10);
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
    return Number(a.id || 0) - Number(b.id || 0);
  });

  const headers = [
    '场序',
    '阶段',
    '轮次',
    '比赛日期',
    '开球时间',
    '比赛场地',
    '主队',
    '比分',
    '点球比分',
    '客队',
    '胜方',
    '进球明细',
    '裁判组',
  ];
  const colWidths = [8, 10, 14, 14, 10, 22, 18, 11, 11, 18, 20, 42, 30];
  const colsXml = colWidths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('');

  const totalGoals = list.reduce(
    (sum, m) => sum + Number(m.home_score ?? 0) + Number(m.away_score ?? 0),
    0
  );
  const archYear = String((archiveRow && archiveRow.academic_year) || '').trim();
  const archTitle = String((archiveRow && archiveRow.title) || '赛事').trim();
  const titleText = `${archYear ? `${archYear} ` : ''}${archTitle} — 赛果汇总表${dateFilter ? `（${dateFilter}）` : ''}`;
  const subText = `共 ${list.length} 场已完赛 · 总进球 ${totalGoals} 球 · 导出时间 ${formatBeijingNow()}（北京时间）`;

  const rowsXml = [];
  // Row 1: 合并大标题
  rowsXml.push(
    `<row r="1" ht="34" customHeight="1">${headers
      .map((_, i) => (i === 0 ? buildInlineStrCell('A1', titleText, 1) : `<c r="${colIndexToLetter(i)}1" s="1"/>`))
      .join('')}</row>`
  );
  // Row 2: 合并副标题
  rowsXml.push(
    `<row r="2" ht="24" customHeight="1">${headers
      .map((_, i) => (i === 0 ? buildInlineStrCell('A2', subText, 2) : `<c r="${colIndexToLetter(i)}2" s="2"/>`))
      .join('')}</row>`
  );
  // Row 3: 表头
  rowsXml.push(
    `<row r="3" ht="28" customHeight="1">${headers
      .map((h, i) => buildInlineStrCell(`${colIndexToLetter(i)}3`, h, 3))
      .join('')}</row>`
  );

  // 数据行（奇数/偶数斑马底纹；文本格式列强制 numFmtId="49"）
  list.forEach((m, idx) => {
    const rNum = idx + 4;
    const isAlt = idx % 2 === 1;
    const { dateStr, clock } = parseDateAndClock(m.match_time);
    const hasPen =
      m.home_penalty_score !== null &&
      m.home_penalty_score !== undefined &&
      m.away_penalty_score !== null &&
      m.away_penalty_score !== undefined;
    const scoreStr = `${m.home_score ?? 0} - ${m.away_score ?? 0}`;
    const penStr = hasPen ? `${m.home_penalty_score} - ${m.away_penalty_score}` : '';
    const goalSummary = formatGoalSummary(m);
    const refSummary = formatRefereeTeam(m);

    const vals = [
      String(m.match_no || ''),
      String(m.stage || ''),
      String(m.round_name || ''),
      dateStr,
      clock,
      String(m.venue || ''),
      String(m.home_team_name || ''),
      scoreStr,
      penStr,
      String(m.away_team_name || ''),
      computeWinnerLabel(m),
      goalSummary,
      refSummary,
    ];

    const maxLines = Math.max(
      estimateWrappedLines(vals[5], colWidths[5]),
      estimateWrappedLines(vals[11], colWidths[11]),
      estimateWrappedLines(vals[12], colWidths[12])
    );
    const rowHeight = Math.max(24, Math.min(180, maxLines * 17 + 10));

    // style map:
    // 4/5: centered text (@) regular/alt
    // 6/7: centered regular/alt
    // 8/9: left wrap regular/alt
    // 10/11: centered bold text (@) score regular/alt
    const cells = vals
      .map((val, colIdx) => {
        const ref = `${colIndexToLetter(colIdx)}${rNum}`;
        let styleIdx = isAlt ? 7 : 6;
        if (colIdx === 0 || colIdx === 3 || colIdx === 4 || colIdx === 8) {
          styleIdx = isAlt ? 5 : 4;
        } else if (colIdx === 7) {
          styleIdx = isAlt ? 11 : 10;
        } else if (colIdx === 5 || colIdx === 11 || colIdx === 12) {
          styleIdx = isAlt ? 9 : 8;
        }
        return buildInlineStrCell(ref, val, styleIdx);
      })
      .join('');

    rowsXml.push(`<row r="${rNum}" ht="${rowHeight}" customHeight="1">${cells}</row>`);
  });

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="赛事赛果" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="5">
    <font><sz val="10.5"/><color rgb="FF1E293B"/><name val="Microsoft YaHei"/></font>
    <font><b/><sz val="14"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font>
    <font><sz val="10"/><color rgb="FF00356B"/><name val="Microsoft YaHei"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font>
    <font><b/><sz val="11"/><color rgb="FF00356B"/><name val="Microsoft YaHei"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF004E97"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEEF5FC"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FBFF"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFD9E2EC"/></left>
      <right style="thin"><color rgb="FFD9E2EC"/></right>
      <top style="thin"><color rgb="FFD9E2EC"/></top>
      <bottom style="thin"><color rgb="FFD9E2EC"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="12">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="49" fontId="0" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="49" fontId="4" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="49" fontId="4" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
</styleSheet>`;

  const sheet1Xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheetViews>
    <sheetView tabSelected="1" workbookViewId="0">
      <pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="24"/>
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml.join('')}</sheetData>
  <mergeCells count="2">
    <mergeCell ref="A1:M1"/>
    <mergeCell ref="A2:M2"/>
  </mergeCells>
</worksheet>`;

  const zip = new AdmZip();
  zip.addFile('[Content_Types].xml', Buffer.from(contentTypesXml, 'utf8'));
  zip.addFile('_rels/.rels', Buffer.from(rootRelsXml, 'utf8'));
  zip.addFile('xl/workbook.xml', Buffer.from(workbookXml, 'utf8'));
  zip.addFile('xl/_rels/workbook.xml.rels', Buffer.from(workbookRelsXml, 'utf8'));
  zip.addFile('xl/styles.xml', Buffer.from(stylesXml, 'utf8'));
  zip.addFile('xl/worksheets/sheet1.xml', Buffer.from(sheet1Xml, 'utf8'));
  return zip.toBuffer();
}

module.exports = {
  buildMatchResultsXlsxBuffer,
};
