#!/usr/bin/env node
/* =========================================================
   交大足协官网 - 跨平台静态审计与依赖校验脚本 (v2.7.5)
   用法: node scripts/audit.js
   ========================================================= */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const errors = [];

function walkJs(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === 'node_modules' || ent.name === '.git' || ent.name === 'uploads' || ent.name === 'data') continue;
      walkJs(full, out);
    } else if (ent.isFile() && ent.name.endsWith('.js')) {
      out.push(full);
    }
  }
  return out;
}

function walkFilesByExt(dir, ext, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFilesByExt(full, ext, out);
    else if (ent.isFile() && ent.name.toLowerCase().endsWith(ext)) out.push(full);
  }
  return out;
}

function checkBalancedCss(filePath) {
  const rel = path.relative(ROOT, filePath).replace(/\\/g, '/');
  const txt = fs.readFileSync(filePath, 'utf8');
  let open = 0;
  let close = 0;
  let inComment = false;
  let quote = '';
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    const next = txt[i + 1];
    if (inComment) {
      if (ch === '*' && next === '/') {
        inComment = false;
        i++;
      }
      continue;
    }
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '/' && next === '*') {
      inComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '{') open++;
    else if (ch === '}') close++;
  }
  if (open !== close) {
    errors.push(`Unbalanced CSS braces in ${rel}: open=${open} close=${close}`);
  } else {
    console.log(`CSS OK: ${rel} (${open} blocks)`);
  }
}

console.log('=== 1. package.json & SemVer ===');
try {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  if (!/^\d+\.\d+\.\d+$/.test(String(pkg.version || ''))) {
    errors.push(`Invalid SemVer in package.json: ${pkg.version}`);
  } else if (pkg.version !== '2.7.5') {
    errors.push(`Expected package.json version 2.7.5, got ${pkg.version}`);
  } else {
    console.log(`package.json OK: ${pkg.name} v${pkg.version}`);
  }
} catch (err) {
  errors.push(`Failed to parse package.json: ${err.message}`);
}

console.log('=== 2. SVG XML Sanity Check ===');
const svgFiles = walkFilesByExt(path.join(ROOT, 'public', 'assets'), '.svg');
for (const sf of svgFiles) {
  const rel = path.relative(ROOT, sf).replace(/\\/g, '/');
  const txt = fs.readFileSync(sf, 'utf8');
  if (!/<svg\b[\s\S]*<\/svg>\s*$/i.test(txt.trim())) {
    errors.push(`Malformed SVG root in ${rel}`);
    continue;
  }
  if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(txt)) {
    errors.push(`Unescaped ampersand (&) in ${rel}`);
    continue;
  }
  console.log(`SVG OK: ${rel}`);
}

console.log('=== 3. HTML Strict CSP & Asset Verification ===');
const htmlVersions = [];
for (const htmlName of ['index.html', 'admin.html']) {
  const htmlPath = path.join(ROOT, 'public', htmlName);
  const html = fs.readFileSync(htmlPath, 'utf8');
  if (/\son[a-z]+\s*=/i.test(html)) {
    errors.push(`Inline event handler attribute found in public/${htmlName}`);
  }
  if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(html)) {
    errors.push(`Inline <script> tag found in public/${htmlName}`);
  }
  const assetRe = /(?:src|href)="(\/[^"?#]+)(\?v=([^"#]+))?"/g;
  let m;
  while ((m = assetRe.exec(html)) !== null) {
    const assetPath = m[1];
    const ver = m[3] || '';
    if (
      assetPath === '/' ||
      assetPath === '/admin' ||
      assetPath === '/favicon.ico' ||
      assetPath === '/manifest.webmanifest' ||
      assetPath.startsWith('/api/')
    ) {
      continue;
    }
    const diskPath = path.join(ROOT, 'public', assetPath.replace(/^\/+/, ''));
    if (!fs.existsSync(diskPath)) {
      errors.push(`Missing asset referenced by public/${htmlName}: ${assetPath}`);
    }
    if ((assetPath.endsWith('.js') || assetPath.endsWith('.css')) && ver) {
      htmlVersions.push({ htmlName, assetPath, ver });
    }
  }
  console.log(`HTML OK: public/${htmlName}`);
}
const uniqueVers = Array.from(new Set(htmlVersions.map((x) => x.ver)));
if (uniqueVers.length !== 1) {
  errors.push(`Inconsistent ?v= cache-buster versions across HTML assets: ${uniqueVers.join(', ')}`);
} else {
  console.log(`Cache-buster OK: ?v=${uniqueVers[0]} (${htmlVersions.length} assets)`);
}

console.log('=== 4. DOM ID & Inline Handler Audit (split JS bundles) ===');
function auditBundle(htmlName, jsRelList) {
  const htmlTxt = fs.readFileSync(path.join(ROOT, 'public', htmlName), 'utf8');
  const texts = jsRelList.map((rel) => ({
    rel,
    text: fs.readFileSync(path.join(ROOT, 'public', 'js', rel), 'utf8'),
  }));
  const combined = htmlTxt + '\n' + texts.map((t) => t.text).join('\n');
  const definedIds = new Set();
  for (const m of combined.matchAll(/\bid="([A-Za-z0-9_\-]+)"/g)) {
    definedIds.add(m[1]);
  }
  for (const { rel, text } of texts) {
    if (/\son(?:click|change|input|submit|keydown|keyup|mouseover|load|error)\s*=\s*["']/.test(text)) {
      errors.push(`Possible inline event handler in public/js/${rel}`);
    }
    const missing = new Set();
    let count = 0;
    for (const m of text.matchAll(/getElementById\(\s*['"]([A-Za-z0-9_\-]+)['"]\s*\)/g)) {
      count++;
      if (!definedIds.has(m[1])) missing.add(m[1]);
    }
    if (missing.size > 0) {
      errors.push(`Missing DOM IDs referenced in public/js/${rel}: ${Array.from(missing).join(', ')}`);
    } else {
      console.log(`DOM IDs OK: public/js/${rel} (${count} refs)`);
    }
  }
}

auditBundle('admin.html', [
  'api.js',
  'cropper.js',
  'editor.js',
  'poster.js',
  'admin/football-shared.js',
  'admin/football-entities.js',
  'admin/football-tools.js',
  'admin/football-competition.js',
  'admin-football.js',
  'admin.js',
]);
auditBundle('index.html', [
  'early-boot.js',
  'api.js',
  'poster.js',
  'site-i18n.js',
  'site/football-shared.js',
  'site/football-p2.js',
  'site/football-archives.js',
  'site/football-xcr.js',
  'site/football-roster.js',
  'site-football.js',
  'site.js',
]);

console.log('=== 5. CSS Braces & data-* Selectors ===');
checkBalancedCss(path.join(ROOT, 'public', 'css', 'common.css'));
checkBalancedCss(path.join(ROOT, 'public', 'css', 'admin.css'));
checkBalancedCss(path.join(ROOT, 'public', 'css', 'site.css'));
for (const srcCss of walkFilesByExt(path.join(ROOT, 'public', 'css', 'src'), '.css').sort()) {
  checkBalancedCss(srcCss);
}

for (const pair of [
  {
    html: 'admin.html',
    js: [
      'cropper.js',
      'admin.js',
      'admin/football-shared.js',
      'admin/football-entities.js',
      'admin/football-tools.js',
      'admin/football-competition.js',
      'admin-football.js',
    ],
  },
  {
    html: 'index.html',
    js: [
      'site-i18n.js',
      'site.js',
      'site/football-shared.js',
      'site/football-p2.js',
      'site/football-archives.js',
      'site/football-xcr.js',
      'site/football-roster.js',
      'site-football.js',
    ],
  },
]) {
  let bundle = fs.readFileSync(path.join(ROOT, 'public', pair.html), 'utf8');
  for (const rel of pair.js) {
    bundle += '\n' + fs.readFileSync(path.join(ROOT, 'public', 'js', rel), 'utf8');
  }
  const attrs = new Set();
  for (const m of bundle.matchAll(/\[data-([a-z0-9\-]+)/g)) attrs.add(m[1]);
  const bundleWithoutBrackets = bundle.replace(/\[data-[a-z0-9\-]+[^\]]*\]/g, '');
  const unmatched = [];
  for (const a of attrs) {
    const escaped = a.replace(/-/g, '\\-');
    if (!new RegExp(`data-${escaped}(?:=|[\\s>"])`).test(bundleWithoutBrackets)) unmatched.push(`data-${a}`);
  }
  if (unmatched.length) {
    errors.push(`Unmatched data-* selectors in ${pair.html} bundle: ${unmatched.join(', ')}`);
  } else {
    console.log(`data-* OK (${pair.html} bundle): ${attrs.size} selectors matched`);
  }
}

console.log('=== 6. AdminFootball ctx.* Contract Check ===');
{
  const adminJs = fs.readFileSync(path.join(ROOT, 'public', 'js', 'admin.js'), 'utf8');
  const initMatch = adminJs.match(/AdminFootball\.init\(\{([\s\S]*?)\}\);/);
  if (!initMatch) {
    errors.push('Cannot locate AdminFootball.init({...}) in public/js/admin.js');
  } else {
    const providedKeys = new Set();
    for (const line of initMatch[1].split('\n')) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*(?::|,|$)/);
      if (m) providedKeys.add(m[1]);
    }
    const adminModFiles = [
      'admin-football.js',
      'admin/football-shared.js',
      'admin/football-entities.js',
      'admin/football-tools.js',
      'admin/football-competition.js',
    ];
    const usedProps = new Set();
    for (const rel of adminModFiles) {
      const txt = fs.readFileSync(path.join(ROOT, 'public', 'js', rel), 'utf8');
      for (const m of txt.matchAll(/\b(?:ctx|getCtx\(\))\.([A-Za-z_][A-Za-z0-9_]*)/g)) {
        usedProps.add(m[1]);
      }
      if (rel.startsWith('admin/') && /(?<![\w$."'])\bctx\b(?!\s*:)/.test(txt)) {
        errors.push(`Bare undeclared 'ctx' reference found in public/js/${rel} (use getCtx())`);
      }
    }
    const missingProps = Array.from(usedProps).filter((k) => !providedKeys.has(k));
    if (missingProps.length) {
      errors.push(`AdminFootball ctx.* contract missing keys: ${missingProps.join(', ')}`);
    } else {
      console.log(`ctx.* contract OK: ${usedProps.size} props verified against ${providedKeys.size} provided`);
    }
  }
}

console.log('=== 7. JS Syntax Check (node --check) ===');
const jsFiles = [
  ...walkJs(path.join(ROOT, 'src')),
  ...walkJs(path.join(ROOT, 'public', 'js')),
  ...walkJs(path.join(ROOT, 'public'), []).filter((f) => path.basename(f) === 'sw.js'),
  ...walkJs(path.join(ROOT, 'scripts')),
  ...walkJs(path.join(ROOT, 'tests')),
];
const seenJs = new Set();
for (const jf of jsFiles) {
  if (seenJs.has(jf)) continue;
  seenJs.add(jf);
  try {
    execFileSync(process.execPath, ['--check', jf], { stdio: 'pipe' });
  } catch (err) {
    errors.push(`Syntax error in ${path.relative(ROOT, jf).replace(/\\/g, '/')}: ${(err.stderr || err.message).toString().trim()}`);
  }
}
console.log(`Syntax check OK: ${seenJs.size} JS files`);

console.log('=== 8. Backend require() Smoke Check ===');
for (const modRel of [
  'src/utils/academic-year.js',
  'src/utils/leadership.js',
  'src/utils/football-stats.js',
  'src/routes/admin-football.js',
  'src/routes/public.js',
  'src/routes/admin-system.js',
]) {
  try {
    require(path.join(ROOT, modRel));
    console.log(`require() OK: ${modRel}`);
  } catch (err) {
    errors.push(`require() failed for ${modRel}: ${err.stack || err.message}`);
  }
}

if (errors.length > 0) {
  console.error('\n=== AUDIT FAILED ===');
  for (const e of errors) console.error('  ✗ ' + e);
  process.exit(1);
}
console.log('\n=== AUDIT PASSED (0 errors) ===');
