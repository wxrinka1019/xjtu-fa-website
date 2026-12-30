const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const AdmZip = require('adm-zip');
const config = require('../config');
const db = require('../db/database');

function formatStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
}

function addDirectoryToZip(zip, absDir, zipPrefix) {
  if (!fs.existsSync(absDir)) return 0;
  let fileCount = 0;
  const entries = fs.readdirSync(absDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(absDir, entry.name);
    const entryZipPath = `${zipPrefix}/${entry.name}`;
    if (entry.isDirectory()) {
      fileCount += addDirectoryToZip(zip, fullPath, entryZipPath);
    } else if (entry.isFile()) {
      zip.addLocalFile(fullPath, zipPrefix, entry.name);
      fileCount += 1;
    }
  }
  return fileCount;
}

function createBackupBuffer(exportedBy = 'superadmin') {
  config.ensureDirectories();
  db.saveToDisk();

  const zip = new AdmZip();
  zip.addLocalFile(config.DB_PATH, 'data', 'xjtu-fa.sqlite');

  const imagesCount = addDirectoryToZip(zip, config.UPLOAD_IMAGES_DIR, 'uploads/images');
  const filesCount = addDirectoryToZip(zip, config.UPLOAD_FILES_DIR, 'uploads/files');

  const stats = {
    users: Number((db.get('SELECT COUNT(*) AS cnt FROM users') || {}).cnt || 0),
    news: Number((db.get('SELECT COUNT(*) AS cnt FROM news') || {}).cnt || 0),
    notices: Number((db.get('SELECT COUNT(*) AS cnt FROM notices') || {}).cnt || 0),
    resources: Number((db.get('SELECT COUNT(*) AS cnt FROM resources') || {}).cnt || 0),
    archives: Number((db.get('SELECT COUNT(*) AS cnt FROM archives') || {}).cnt || 0),
    teams: Number((db.get('SELECT COUNT(*) AS cnt FROM teams') || {}).cnt || 0),
    players: Number((db.get('SELECT COUNT(*) AS cnt FROM players') || {}).cnt || 0),
    matches: Number((db.get('SELECT COUNT(*) AS cnt FROM matches') || {}).cnt || 0),
    uploadImages: imagesCount,
    uploadFiles: filesCount,
  };

  const manifest = {
    app: 'xjtu-fa-website',
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    exportedBy,
    stats,
  };

  zip.addFile('manifest.json', Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'));

  return {
    buffer: zip.toBuffer(),
    filename: `xjtu-fa-backup-${formatStamp()}.zip`,
    manifest,
  };
}

function cleanDirectoryContents(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
    return;
  }
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const target = path.join(dirPath, entry.name);
    fs.rmSync(target, { recursive: true, force: true });
  }
}

function isSafeRelativeZipPath(entryName) {
  const normalized = entryName.replace(/\\/g, '/');
  if (!normalized || normalized.startsWith('/') || normalized.includes('..') || normalized.includes('\0')) {
    return null;
  }
  return normalized;
}

function restoreFromBackupZip(zipFilePath, restoredBy = 'superadmin') {
  config.ensureDirectories();
  const zip = new AdmZip(zipFilePath);
  const entries = zip.getEntries();

  let sqliteBuffer = null;
  let manifestData = null;
  const uploadEntries = [];

  for (const entry of entries) {
    if (entry.isDirectory) continue;
    const norm = isSafeRelativeZipPath(entry.entryName);
    if (!norm) {
      throw new Error(`备份包内包含非法路径条目：${entry.entryName}`);
    }

    if (norm === 'data/xjtu-fa.sqlite') {
      sqliteBuffer = entry.getData();
    } else if (norm === 'manifest.json') {
      try {
        manifestData = JSON.parse(entry.getData().toString('utf8'));
      } catch (_) {
        throw new Error('备份包中的 manifest.json 格式损坏');
      }
    } else if (norm.startsWith('uploads/images/') || norm.startsWith('uploads/files/')) {
      // 仅允许单层或安全的子路径，不允许隐藏文件或脚本文件
      const baseName = path.basename(norm);
      if (baseName.startsWith('.')) continue;
      const ext = path.extname(baseName).toLowerCase();
      if (['.html', '.htm', '.js', '.mjs', '.cjs', '.php', '.sh', '.exe', '.bat', '.cmd'].includes(ext)) {
        continue;
      }
      uploadEntries.push({ norm, entry });
    }
  }

  if (!sqliteBuffer || sqliteBuffer.length < 100) {
    throw new Error('备份包中未找到有效的数据库文件（data/xjtu-fa.sqlite）');
  }

  // 1. 预校验数据库完整性与核心表（若损坏会直接抛错，不改动现网数据）
  const validatedStats = db.validateDatabaseBuffer(sqliteBuffer);

  // 2. 自动为恢复前的当前状态保留一份快照，防误操作
  const preRestoreName = `pre-restore-${formatStamp()}.zip`;
  const preRestorePath = path.join(config.DATA_DIR, preRestoreName);
  try {
    const snapshot = createBackupBuffer(`auto-pre-restore-by-${restoredBy}`);
    fs.writeFileSync(preRestorePath, snapshot.buffer);
  } catch (err) {
    console.warn('[Backup] 恢复前自动快照失败:', err.message);
  }

  // 3. 恢复 uploads/images 与 uploads/files
  cleanDirectoryContents(config.UPLOAD_IMAGES_DIR);
  cleanDirectoryContents(config.UPLOAD_FILES_DIR);

  let restoredFilesCount = 0;
  const resolvedUploadRoot = path.resolve(config.UPLOAD_DIR);

  for (const { norm, entry } of uploadEntries) {
    const subPath = norm.slice('uploads/'.length);
    const destPath = path.resolve(resolvedUploadRoot, subPath);
    if (!destPath.startsWith(resolvedUploadRoot + path.sep)) {
      throw new Error(`检测到越界文件路径：${norm}`);
    }
    const parentDir = path.dirname(destPath);
    if (!fs.existsSync(parentDir)) {
      fs.mkdirSync(parentDir, { recursive: true });
    }
    fs.writeFileSync(destPath, entry.getData());
    restoredFilesCount += 1;
  }

  // 4. 热切换数据库实例并落盘
  db.reloadFromBuffer(sqliteBuffer);

  return {
    preRestoreFile: preRestoreName,
    restoredFilesCount,
    dbStats: validatedStats,
    manifest: manifestData,
  };
}

// ================= 定时自动本地快照备份 =================
const AUTO_BACKUP_DIR = path.join(config.DATA_DIR, 'auto-backups');
const AUTO_BACKUP_NAME_RE = /^xjtufa-auto-\d{8}-\d{6}\.zip$/;
let autoBackupTimer = null;

function ensureAutoBackupDir() {
  config.ensureDirectories();
  if (!fs.existsSync(AUTO_BACKUP_DIR)) {
    fs.mkdirSync(AUTO_BACKUP_DIR, { recursive: true });
  }
}

function getAutoBackupConfig() {
  const rows = db.all(
    "SELECT key, value FROM site_settings WHERE key IN ('auto_backup_enabled', 'auto_backup_interval_days', 'auto_backup_keep_count', 'auto_backup_last_run')"
  );
  const map = {};
  for (const r of rows) map[r.key] = r.value;
  return {
    enabled: map.auto_backup_enabled === 'true',
    interval_days: Math.min(90, Math.max(1, parseInt(map.auto_backup_interval_days || '7', 10) || 7)),
    keep_count: Math.min(20, Math.max(1, parseInt(map.auto_backup_keep_count || '5', 10) || 5)),
    last_run: map.auto_backup_last_run || '',
  };
}

function saveAutoBackupConfig({ enabled, interval_days, keep_count }) {
  const cfg = {
    enabled: Boolean(enabled),
    interval_days: Math.min(90, Math.max(1, parseInt(interval_days || '7', 10) || 7)),
    keep_count: Math.min(20, Math.max(1, parseInt(keep_count || '5', 10) || 5)),
  };
  const now = db.nowIso();
  db.transaction(() => {
    const pairs = [
      ['auto_backup_enabled', cfg.enabled ? 'true' : 'false'],
      ['auto_backup_interval_days', String(cfg.interval_days)],
      ['auto_backup_keep_count', String(cfg.keep_count)],
    ];
    for (const [k, v] of pairs) {
      db.run(
        `INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        [k, v, now],
        { persist: false }
      );
    }
  });
  return getAutoBackupConfig();
}

function listAutoBackups() {
  ensureAutoBackupDir();
  const entries = fs.readdirSync(AUTO_BACKUP_DIR, { withFileTypes: true });
  const list = [];
  for (const entry of entries) {
    if (!entry.isFile() || !AUTO_BACKUP_NAME_RE.test(entry.name)) continue;
    const fullPath = path.join(AUTO_BACKUP_DIR, entry.name);
    let stat;
    try {
      stat = fs.statSync(fullPath);
    } catch (_) {
      continue;
    }
    list.push({
      filename: entry.name,
      size: Number(stat.size || 0),
      created_at: stat.mtime.toISOString(),
    });
  }
  list.sort((a, b) => b.filename.localeCompare(a.filename));
  return list;
}

function pruneAutoBackups(keepCount) {
  const limit = Math.min(20, Math.max(1, Number(keepCount || 5)));
  const list = listAutoBackups();
  if (list.length <= limit) return 0;
  let removed = 0;
  for (const item of list.slice(limit)) {
    try {
      fs.unlinkSync(path.join(AUTO_BACKUP_DIR, item.filename));
      removed += 1;
    } catch (_) {
      // 忽略清理失败
    }
  }
  return removed;
}

function runAutoBackup(triggeredBy = 'scheduler') {
  ensureAutoBackupDir();
  const cfg = getAutoBackupConfig();
  const filename = `xjtufa-auto-${formatStamp()}.zip`;
  const targetPath = path.join(AUTO_BACKUP_DIR, filename);
  const { buffer, manifest } = createBackupBuffer(triggeredBy);
  fs.writeFileSync(targetPath, buffer);
  const now = db.nowIso();
  db.run(
    `INSERT INTO site_settings (key, value, updated_at) VALUES ('auto_backup_last_run', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [now, now]
  );
  pruneAutoBackups(cfg.keep_count);
  return {
    filename,
    size: buffer.length,
    created_at: now,
    manifest,
  };
}

function getAutoBackupFilePath(filename) {
  const clean = String(filename || '').trim();
  if (!AUTO_BACKUP_NAME_RE.test(clean)) return null;
  ensureAutoBackupDir();
  const resolvedRoot = path.resolve(AUTO_BACKUP_DIR);
  const fullPath = path.resolve(resolvedRoot, clean);
  if (!fullPath.startsWith(resolvedRoot + path.sep) || !fs.existsSync(fullPath)) return null;
  return fullPath;
}

function deleteAutoBackup(filename) {
  const fullPath = getAutoBackupFilePath(filename);
  if (!fullPath) return false;
  fs.unlinkSync(fullPath);
  return true;
}

// ================= 异地容灾备份（GitHub 私有仓库 Releases） =================
const REMOTE_KEY_PREFIX = 'internal_remote_backup_';
const GITHUB_REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function getRemoteBackupCryptoKey() {
  return crypto
    .createHash('sha256')
    .update(`${config.getSessionSecret()}|xjtufa-remote-backup-v1`)
    .digest();
}

function encryptBackupSecret(plain) {
  const s = String(plain || '').trim();
  if (!s) return '';
  const key = getRemoteBackupCryptoKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(s, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptBackupSecret(stored) {
  const raw = String(stored || '').trim();
  if (!raw) return '';
  if (!raw.startsWith('enc:v1:')) return '';
  const parts = raw.split(':');
  if (parts.length !== 5) return '';
  try {
    const iv = Buffer.from(parts[2], 'hex');
    const tag = Buffer.from(parts[3], 'hex');
    const encrypted = Buffer.from(parts[4], 'hex');
    const key = getRemoteBackupCryptoKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch (_) {
    return '';
  }
}

function maskSecret(token) {
  const s = String(token || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '****';
  return `${s.slice(0, 4)}****${s.slice(-4)}`;
}

function sanitizeTagPrefix(prefix) {
  const cleaned = String(prefix || 'backup-')
    .trim()
    .replace(/[^A-Za-z0-9._-]/g, '')
    .slice(0, 24);
  return cleaned || 'backup-';
}

function upsertSetting(key, value, nowIso = db.nowIso(), persist = true) {
  db.run(
    `INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [key, String(value ?? ''), nowIso],
    { persist, bumpVersion: false }
  );
}

function getRemoteBackupConfig({ includeSecret = false } = {}) {
  const keys = [
    `${REMOTE_KEY_PREFIX}enabled`,
    `${REMOTE_KEY_PREFIX}interval_days`,
    `${REMOTE_KEY_PREFIX}repo`,
    `${REMOTE_KEY_PREFIX}token`,
    `${REMOTE_KEY_PREFIX}keep_count`,
    `${REMOTE_KEY_PREFIX}tag_prefix`,
    `${REMOTE_KEY_PREFIX}last_status`,
    `${REMOTE_KEY_PREFIX}last_run`,
    `${REMOTE_KEY_PREFIX}last_error`,
    `${REMOTE_KEY_PREFIX}last_file`,
  ];
  const placeholders = keys.map(() => '?').join(',');
  const rows = db.all(`SELECT key, value FROM site_settings WHERE key IN (${placeholders})`, keys);
  const map = {};
  for (const r of rows) map[r.key] = r.value;

  const rawToken = decryptBackupSecret(map[`${REMOTE_KEY_PREFIX}token`] || '');
  const cfg = {
    provider: 'github_private',
    enabled: map[`${REMOTE_KEY_PREFIX}enabled`] === 'true',
    interval_days: Math.min(90, Math.max(1, parseInt(map[`${REMOTE_KEY_PREFIX}interval_days`] || '7', 10) || 7)),
    repo: String(map[`${REMOTE_KEY_PREFIX}repo`] || '').trim(),
    has_token: Boolean(rawToken),
    token_masked: maskSecret(rawToken),
    keep_count: Math.min(30, Math.max(1, parseInt(map[`${REMOTE_KEY_PREFIX}keep_count`] || '10', 10) || 10)),
    tag_prefix: sanitizeTagPrefix(map[`${REMOTE_KEY_PREFIX}tag_prefix`] || 'backup-'),
    last_status: String(map[`${REMOTE_KEY_PREFIX}last_status`] || ''),
    last_run: String(map[`${REMOTE_KEY_PREFIX}last_run`] || ''),
    last_error: String(map[`${REMOTE_KEY_PREFIX}last_error`] || ''),
    last_file: String(map[`${REMOTE_KEY_PREFIX}last_file`] || ''),
  };
  if (includeSecret) cfg.token = rawToken;
  return cfg;
}

function saveRemoteBackupConfig({ enabled, interval_days, repo, token, clear_token, keep_count, tag_prefix } = {}) {
  const cleanRepo = String(repo !== undefined ? repo : '').trim();
  if (cleanRepo && !GITHUB_REPO_RE.test(cleanRepo)) {
    throw new Error('仓库格式不正确，请填写 owner/repo（例如：wxrinka1019/xjtu-fa-backups）');
  }
  const intervalDays = Math.min(90, Math.max(1, parseInt(interval_days || '7', 10) || 7));
  const keepCount = Math.min(30, Math.max(1, parseInt(keep_count || '10', 10) || 10));
  const tagPrefix = sanitizeTagPrefix(tag_prefix || 'backup-');
  const now = db.nowIso();

  db.transaction(() => {
    upsertSetting(`${REMOTE_KEY_PREFIX}enabled`, enabled ? 'true' : 'false', now, false);
    if (interval_days !== undefined) {
      upsertSetting(`${REMOTE_KEY_PREFIX}interval_days`, String(intervalDays), now, false);
    }
    if (repo !== undefined) {
      upsertSetting(`${REMOTE_KEY_PREFIX}repo`, cleanRepo, now, false);
    }
    upsertSetting(`${REMOTE_KEY_PREFIX}keep_count`, String(keepCount), now, false);
    upsertSetting(`${REMOTE_KEY_PREFIX}tag_prefix`, tagPrefix, now, false);

    if (clear_token === true) {
      upsertSetting(`${REMOTE_KEY_PREFIX}token`, '', now, false);
    } else if (typeof token === 'string' && token.trim()) {
      upsertSetting(`${REMOTE_KEY_PREFIX}token`, encryptBackupSecret(token.trim()), now, false);
    }
  });

  return getRemoteBackupConfig();
}

function saveRemoteBackupStatus({ status, error = '', file = '' }) {
  const now = db.nowIso();
  db.transaction(() => {
    upsertSetting(`${REMOTE_KEY_PREFIX}last_status`, status || '', now, false);
    upsertSetting(`${REMOTE_KEY_PREFIX}last_run`, now, now, false);
    upsertSetting(`${REMOTE_KEY_PREFIX}last_error`, String(error || '').slice(0, 400), now, false);
    if (file) {
      upsertSetting(`${REMOTE_KEY_PREFIX}last_file`, String(file).slice(0, 140), now, false);
    }
  });
}

function githubApiHeaders(token) {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'xjtu-fa-website-backup',
  };
}

async function readGitHubErrorMessage(resp) {
  try {
    const data = await resp.json();
    if (data && data.message) return String(data.message);
  } catch (_) {
    // ignore
  }
  return `HTTP ${resp.status}`;
}

async function verifyPrivateGitHubRepo(repo, token) {
  const cleanRepo = String(repo || '').trim();
  const cleanToken = String(token || '').trim();
  if (!cleanRepo || !GITHUB_REPO_RE.test(cleanRepo)) {
    throw new Error('请先填写有效的 GitHub 私有仓库（格式：owner/repo）');
  }
  if (!cleanToken) {
    throw new Error('请先填写 GitHub Personal Access Token（PAT）');
  }
  if (typeof fetch !== 'function') {
    throw new Error('当前 Node.js 环境不支持 fetch，请升级至 Node.js 18+');
  }

  const [owner, repoName] = cleanRepo.split('/');
  const repoResp = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}`, {
    method: 'GET',
    headers: githubApiHeaders(cleanToken),
  });

  if (repoResp.status === 401) {
    throw new Error('GitHub Token 无效或已过期，请重新生成 Fine-grained PAT');
  }
  if (repoResp.status === 403) {
    throw new Error('GitHub Token 权限不足或触发频率限制，请确保授予目标仓库 Contents: Read and write 权限');
  }
  if (repoResp.status === 404) {
    throw new Error(`未找到仓库 ${cleanRepo}，或当前 Token 无权访问该私有仓库`);
  }
  if (!repoResp.ok) {
    throw new Error(`连接 GitHub 失败：${await readGitHubErrorMessage(repoResp)}`);
  }

  const repoInfo = await repoResp.json();
  if (!repoInfo || repoInfo.private !== true) {
    throw new Error(`安全拦截：目标仓库 ${cleanRepo} 为公开仓库！为防止学生学号与整站数据库泄露，仅允许推送至私有（Private）仓库。`);
  }

  return { owner, repoName, repoInfo, cleanRepo: repoInfo.full_name || cleanRepo };
}

async function testGitHubBackupConnection({ repo, token } = {}) {
  const stored = getRemoteBackupConfig({ includeSecret: true });
  const targetRepo = String(repo !== undefined && String(repo).trim() ? repo : stored.repo).trim();
  const targetToken = String(token !== undefined && String(token).trim() ? token : stored.token).trim();

  const { owner, repoName, repoInfo, cleanRepo } = await verifyPrivateGitHubRepo(targetRepo, targetToken);

  const commitsResp = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/commits?per_page=1`,
    {
      method: 'GET',
      headers: githubApiHeaders(targetToken),
    }
  );
  if (commitsResp.status === 409) {
    throw new Error('目标私有仓库尚为空仓库（无提交记录），请在 GitHub 上先创建一个 README.md 初始化仓库后再测试连接。');
  }
  if (!commitsResp.ok && commitsResp.status !== 200) {
    throw new Error(`校验仓库提交状态失败：${await readGitHubErrorMessage(commitsResp)}`);
  }

  return {
    ok: true,
    repo: cleanRepo,
    private: true,
    default_branch: repoInfo.default_branch || 'main',
  };
}

async function pruneOldGitHubReleases(owner, repoName, token, tagPrefix, keepCount) {
  const listResp = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/releases?per_page=50`,
    {
      method: 'GET',
      headers: githubApiHeaders(token),
    }
  );
  if (!listResp.ok) return 0;
  const releases = await listResp.json();
  if (!Array.isArray(releases)) return 0;

  const matched = releases
    .filter((r) => r && typeof r.tag_name === 'string' && r.tag_name.startsWith(tagPrefix))
    .sort((a, b) => String(b.created_at || b.tag_name).localeCompare(String(a.created_at || a.tag_name)));

  const toDelete = matched.slice(keepCount);
  let pruned = 0;
  for (const rel of toDelete) {
    try {
      const delResp = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/releases/${rel.id}`,
        {
          method: 'DELETE',
          headers: githubApiHeaders(token),
        }
      );
      if (delResp.ok || delResp.status === 204) {
        pruned += 1;
        await fetch(
          `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/git/refs/tags/${encodeURIComponent(rel.tag_name)}`,
          {
            method: 'DELETE',
            headers: githubApiHeaders(token),
          }
        ).catch(() => {});
      }
    } catch (_) {
      // 忽略单条清理异常
    }
  }
  return pruned;
}

async function pushBackupToGitHub(buffer, filename, manifest = null) {
  const cfg = getRemoteBackupConfig({ includeSecret: true });
  try {
    const { owner, repoName, cleanRepo } = await verifyPrivateGitHubRepo(cfg.repo, cfg.token);
    const stamp = formatStamp();
    const tagName = `${cfg.tag_prefix}${stamp}`;
    const stats = (manifest && manifest.stats) || {};
    const bodyLines = [
      `自动推送自 **西安交通大学学生足球协会官方网站（XJTUFA）**`,
      '',
      `- 文件名：\`${filename}\``,
      `- 体积：\`${(buffer.length / 1024).toFixed(1)} KB\``,
      `- 时间：\`${new Date().toISOString()}\``,
      stats.news !== undefined
        ? `- 数据概览：新闻 ${stats.news} / 公告 ${stats.notices} / 赛事 ${stats.archives} / 球队 ${stats.teams} / 球员 ${stats.players} / 比赛 ${stats.matches} / 图片 ${stats.uploadImages} / 附件 ${stats.uploadFiles}`
        : '',
    ].filter((l) => l !== '');

    const createResp = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/releases`,
      {
        method: 'POST',
        headers: {
          ...githubApiHeaders(cfg.token),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tag_name: tagName,
          name: `XJTUFA 整站备份 ${stamp}`,
          body: bodyLines.join('\n'),
          draft: false,
          prerelease: false,
        }),
      }
    );

    if (!createResp.ok) {
      const msg = await readGitHubErrorMessage(createResp);
      throw new Error(`创建 GitHub Release 失败：${msg}`);
    }

    const releaseData = await createResp.json();
    const uploadBase = String(releaseData.upload_url || '').replace(/\{[^}]*\}/g, '');
    if (!uploadBase) {
      throw new Error('GitHub API 未返回 Release 附件上传地址');
    }

    const uploadResp = await fetch(`${uploadBase}?name=${encodeURIComponent(filename)}`, {
      method: 'POST',
      headers: {
        ...githubApiHeaders(cfg.token),
        'Content-Type': 'application/zip',
        'Content-Length': String(buffer.length),
      },
      body: buffer,
    });

    if (!uploadResp.ok) {
      const msg = await readGitHubErrorMessage(uploadResp);
      throw new Error(`上传备份包至 GitHub Release 失败：${msg}`);
    }

    const pruned = await pruneOldGitHubReleases(owner, repoName, cfg.token, cfg.tag_prefix, cfg.keep_count);
    saveRemoteBackupStatus({ status: 'success', error: '', file: filename });

    return {
      ok: true,
      repo: cleanRepo,
      tag_name: tagName,
      filename,
      size: buffer.length,
      html_url: releaseData.html_url || '',
      pruned,
    };
  } catch (err) {
    saveRemoteBackupStatus({ status: 'error', error: err.message, file: '' });
    throw err;
  }
}

async function runRemoteBackupOnly(triggeredBy = 'manual-github') {
  const { buffer, manifest } = createBackupBuffer(triggeredBy);
  const filename = `xjtufa-remote-${formatStamp()}.zip`;
  return pushBackupToGitHub(buffer, filename, manifest);
}

async function runAutoBackupWithRemote(triggeredBy = 'scheduler', { forceRemote = false } = {}) {
  const localInfo = runAutoBackup(triggeredBy);
  const remoteCfg = getRemoteBackupConfig({ includeSecret: true });
  const shouldPush = forceRemote || (remoteCfg.enabled && remoteCfg.repo && remoteCfg.token);

  if (!shouldPush) {
    return { local: localInfo, remote: null };
  }

  try {
    const filePath = path.join(AUTO_BACKUP_DIR, localInfo.filename);
    const buffer = fs.readFileSync(filePath);
    const remoteResult = await pushBackupToGitHub(buffer, localInfo.filename, localInfo.manifest);
    return { local: localInfo, remote: remoteResult };
  } catch (err) {
    return { local: localInfo, remote: { ok: false, error: err.message } };
  }
}

function checkAndRunScheduledBackup() {
  // 1. 独立执行本地定时备份
  try {
    const localCfg = getAutoBackupConfig();
    if (localCfg.enabled) {
      const intervalMs = localCfg.interval_days * 24 * 60 * 60 * 1000;
      const lastMs = localCfg.last_run ? Date.parse(localCfg.last_run) : 0;
      if (!lastMs || Number.isNaN(lastMs) || Date.now() - lastMs >= intervalMs) {
        const localInfo = runAutoBackup('auto-scheduler');
        console.log(`[AutoBackup] 已生成本地定时备份快照: ${localInfo.filename} (${localInfo.size} bytes)`);
      }
    }
  } catch (err) {
    console.error('[AutoBackup] 本地定时备份执行失败:', err.message);
  }

  // 2. 独立执行异地定时备份（互不依赖，可单独开启）
  try {
    const remoteCfg = getRemoteBackupConfig({ includeSecret: true });
    if (remoteCfg.enabled && remoteCfg.repo && remoteCfg.token) {
      const rIntervalMs = remoteCfg.interval_days * 24 * 60 * 60 * 1000;
      const rLastMs = remoteCfg.last_run ? Date.parse(remoteCfg.last_run) : 0;
      if (!rLastMs || Number.isNaN(rLastMs) || Date.now() - rLastMs >= rIntervalMs) {
        runRemoteBackupOnly('auto-github-scheduler')
          .then((remote) => {
            console.log(`[RemoteBackup] 已完成异地定时备份推送: ${remote.repo} (${remote.tag_name})`);
          })
          .catch((err) => {
            console.error(`[RemoteBackup] 异地定时备份推送失败: ${err.message}`);
          });
      }
    }
  } catch (err) {
    console.error('[RemoteBackup] 异地定时备份调度失败:', err.message);
  }
}

function startAutoBackupScheduler() {
  if (autoBackupTimer) return;
  const bootTimer = setTimeout(() => {
    checkAndRunScheduledBackup();
  }, 60 * 1000);
  if (typeof bootTimer.unref === 'function') bootTimer.unref();

  autoBackupTimer = setInterval(() => {
    checkAndRunScheduledBackup();
  }, 60 * 60 * 1000);
  if (typeof autoBackupTimer.unref === 'function') autoBackupTimer.unref();
}

module.exports = {
  createBackupBuffer,
  restoreFromBackupZip,
  getAutoBackupConfig,
  saveAutoBackupConfig,
  listAutoBackups,
  runAutoBackup,
  runRemoteBackupOnly,
  runAutoBackupWithRemote,
  getAutoBackupFilePath,
  deleteAutoBackup,
  getRemoteBackupConfig,
  saveRemoteBackupConfig,
  testGitHubBackupConnection,
  pushBackupToGitHub,
  startAutoBackupScheduler,
};
