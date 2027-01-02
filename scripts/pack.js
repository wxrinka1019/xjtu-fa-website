#!/usr/bin/env node
/* =========================================================
   交大足协官网 - 跨平台生产部署打包脚本 (v2.7.2)
   用法: node scripts/pack.js [--out <path>]
   ========================================================= */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const AdmZip = require('adm-zip');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
let outPath = path.resolve(ROOT, '..', 'xjtu-fa-deploy.zip');
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out' && args[i + 1]) {
    outPath = path.resolve(process.cwd(), args[i + 1]);
    i++;
  }
}

// Always rebuild minified site.css before packing
execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-css.js')], { stdio: 'inherit' });

const EXCLUDE_DIRS = new Set([
  '.git',
  'node_modules',
  'data',
  'uploads',
  'tests',
  '.github',
  'docs',
  'coverage',
  '.vscode',
  '.idea',
]);
const EXCLUDE_EXTS = new Set(['.zip', '.pdf', '.log']);
const EXCLUDE_FILES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);

function shouldExclude(absPath, isDir) {
  const rel = path.relative(ROOT, absPath).replace(/\\/g, '/');
  const base = path.basename(absPath);
  if (EXCLUDE_FILES.has(base)) return true;
  if (isDir) {
    if (EXCLUDE_DIRS.has(base)) return true;
    if (rel === 'public/css/src') return true;
    if (rel === 'public/uploads') return true;
    return false;
  }
  const ext = path.extname(base).toLowerCase();
  if (EXCLUDE_EXTS.has(ext)) return true;
  return false;
}

const zip = new AdmZip();
let fileCount = 0;

function addDir(absDir) {
  for (const ent of fs.readdirSync(absDir, { withFileTypes: true })) {
    const full = path.join(absDir, ent.name);
    if (ent.isDirectory()) {
      if (shouldExclude(full, true)) continue;
      addDir(full);
    } else if (ent.isFile()) {
      if (shouldExclude(full, false)) continue;
      const relDir = path.relative(ROOT, absDir).replace(/\\/g, '/');
      zip.addLocalFile(full, relDir === '' ? '' : relDir);
      fileCount++;
    }
  }
}

addDir(ROOT);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
zip.writeZip(outPath);

// Verify archive integrity
const verifyZip = new AdmZip(outPath);
const entryNames = verifyZip.getEntries().map((e) => e.entryName.replace(/\\/g, '/'));
const pdfs = entryNames.filter((n) => n.toLowerCase().endsWith('.pdf'));
if (pdfs.length) {
  throw new Error(`Deployment ZIP must not contain PDFs: ${pdfs.join(', ')}`);
}
const required = [
  'package.json',
  'src/server.js',
  'src/utils/leadership.js',
  'src/utils/stats/records.js',
  'src/routes/admin-football/archives-matches.js',
  'public/css/site.css',
  'public/sw.js',
  'public/js/site/football-p2.js',
  'public/js/admin/football-competition.js',
];
for (const r of required) {
  if (!entryNames.includes(r)) {
    throw new Error(`Deployment ZIP missing required file: ${r}`);
  }
}

const stat = fs.statSync(outPath);
console.log(`PACK OK: ${fileCount} files -> ${outPath} (${(stat.size / 1024).toFixed(1)} KB, 0 PDFs)`);
