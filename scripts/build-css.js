const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'public', 'css', 'src');
const OUT_FILE = path.join(ROOT, 'public', 'css', 'site.css');

function minifyCss(css) {
  let out = css.replace(/\/\*[\s\S]*?\*\//g, '');
  out = out.replace(/\r?\n/g, ' ');
  out = out.replace(/\s{2,}/g, ' ');
  out = out.replace(/\s*([{}:;,>~])\s*/g, (m, ch) => (ch === ':' ? m.replace(/^(\s*):(\s*)$/, '$1:') : ch));
  out = out.replace(/\band\(/g, 'and (');
  out = out.replace(/;}/g, '}');
  return out.trim() + '\n';
}

function buildCss() {
  if (!fs.existsSync(SRC_DIR)) {
    throw new Error(`CSS source directory missing: ${SRC_DIR}`);
  }
  const files = fs
    .readdirSync(SRC_DIR)
    .filter((f) => f.endsWith('.css'))
    .sort();
  if (!files.length) {
    throw new Error(`No .css files found in ${SRC_DIR}`);
  }
  const rawCombined = files
    .map((f) => fs.readFileSync(path.join(SRC_DIR, f), 'utf8'))
    .join('\n');
  const min = minifyCss(rawCombined);
  fs.writeFileSync(OUT_FILE, min, 'utf8');
  const rawKB = (Buffer.byteLength(rawCombined, 'utf8') / 1024).toFixed(1);
  const minKB = (Buffer.byteLength(min, 'utf8') / 1024).toFixed(1);
  console.log(`CSS BUILT: ${files.length} source files (${rawKB} KB -> ${minKB} KB) -> public/css/site.css`);
}

if (require.main === module) {
  buildCss();
}

module.exports = { buildCss, minifyCss };
