#!/usr/bin/env node
/* =========================================================
   交大足协官网 - 全量测试编排器 (v3.0.0)
   依次执行: audit.js -> static-and-ui.test.js -> e2e-full.test.js -> e2e-upgrade.test.js
   ========================================================= */
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const suites = [
  { name: 'Static Audit', file: path.join(ROOT, 'scripts', 'audit.js') },
  { name: 'Static & UI Regression', file: path.join(ROOT, 'tests', 'static-and-ui.test.js') },
  { name: 'E2E Full Integration', file: path.join(ROOT, 'tests', 'e2e-full.test.js') },
  { name: 'E2E Upgrade Migration', file: path.join(ROOT, 'tests', 'e2e-upgrade.test.js') },
];

const t0 = Date.now();
for (const s of suites) {
  const st = Date.now();
  console.log(`\n========== RUN: ${s.name} ==========`);
  execFileSync(process.execPath, [s.file], { cwd: ROOT, stdio: 'inherit' });
  console.log(`---------- PASS: ${s.name} (${((Date.now() - st) / 1000).toFixed(1)}s) ----------`);
}
console.log(`\n=== ALL ${suites.length} SUITES PASSED IN ${((Date.now() - t0) / 1000).toFixed(1)}s ===`);
