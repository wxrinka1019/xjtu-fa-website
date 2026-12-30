const db = require('../db/database');

let scheduledTimer = null;

/**
 * 解析预约发布时间：
 * - 支持 datetime-local 字符串（YYYY-MM-DDTHH:mm 或 YYYY-MM-DD HH:mm），无时区后缀时按北京时间 UTC+8 解析
 * - 支持完整 ISO 字符串（含 Z 或 +08:00 等偏移）
 */
function parseScheduledPublishAt(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;

  let normalized = s;
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}$/.test(s)) {
    normalized = `${s.replace(' ', 'T')}:00+08:00`;
  } else if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}$/.test(s)) {
    normalized = `${s.replace(' ', 'T')}+08:00`;
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    normalized = `${s}T09:00:00+08:00`;
  }

  const ms = Date.parse(normalized);
  if (!Number.isFinite(ms) || Number.isNaN(ms)) return null;
  return {
    ms,
    iso: new Date(ms).toISOString(),
  };
}

function publishDueScheduledContent() {
  const pendingNews = db.all(
    "SELECT id, title, scheduled_publish_at FROM news WHERE is_published = 0 AND scheduled_publish_at != ''"
  );
  const pendingNotices = db.all(
    "SELECT id, title, scheduled_publish_at FROM notices WHERE is_published = 0 AND scheduled_publish_at != ''"
  );
  if (!pendingNews.length && !pendingNotices.length) {
    return { news: 0, notices: 0 };
  }

  const nowMs = Date.now();
  const nowIso = db.nowIso();
  const dueNews = pendingNews.filter((r) => {
    const ms = Date.parse(r.scheduled_publish_at);
    return Number.isFinite(ms) && ms <= nowMs;
  });
  const dueNotices = pendingNotices.filter((r) => {
    const ms = Date.parse(r.scheduled_publish_at);
    return Number.isFinite(ms) && ms <= nowMs;
  });

  if (!dueNews.length && !dueNotices.length) {
    return { news: 0, notices: 0 };
  }

  db.transaction(() => {
    for (const item of dueNews) {
      db.run(
        "UPDATE news SET is_published = 1, published_at = ?, scheduled_publish_at = '', updated_at = ? WHERE id = ?",
        [item.scheduled_publish_at || nowIso, nowIso, item.id],
        { persist: false }
      );
    }
    for (const item of dueNotices) {
      db.run(
        "UPDATE notices SET is_published = 1, published_at = ?, scheduled_publish_at = '', updated_at = ? WHERE id = ?",
        [item.scheduled_publish_at || nowIso, nowIso, item.id],
        { persist: false }
      );
    }
  });

  const systemActor = { id: null, username: 'system', account_uid: '' };
  for (const item of dueNews) {
    db.recordAudit(systemActor, 'AUTO_PUBLISH_NEWS', `定时发布新闻《${String(item.title || '').slice(0, 60)}》`);
  }
  for (const item of dueNotices) {
    db.recordAudit(systemActor, 'AUTO_PUBLISH_NOTICE', `定时发布公告《${String(item.title || '').slice(0, 60)}》`);
  }

  return { news: dueNews.length, notices: dueNotices.length };
}

function startScheduledPublishWorker() {
  if (scheduledTimer) return;
  try {
    const res = publishDueScheduledContent();
    if (res.news || res.notices) {
      console.log(`[ScheduledPublish] 启动检查已自动发布：新闻 ${res.news} 条，公告 ${res.notices} 条`);
    }
  } catch (err) {
    console.error('[ScheduledPublish] 启动检查失败:', err.message);
  }

  scheduledTimer = setInterval(() => {
    try {
      const res = publishDueScheduledContent();
      if (res.news || res.notices) {
        console.log(`[ScheduledPublish] 已自动发布到期内容：新闻 ${res.news} 条，公告 ${res.notices} 条`);
      }
    } catch (err) {
      console.error('[ScheduledPublish] 轮询执行失败:', err.message);
    }
  }, 60 * 1000);
  if (typeof scheduledTimer.unref === 'function') {
    scheduledTimer.unref();
  }
}

module.exports = {
  parseScheduledPublishAt,
  publishDueScheduledContent,
  startScheduledPublishWorker,
};
