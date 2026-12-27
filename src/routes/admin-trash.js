const express = require('express');
const { requireAuth, requireSuperAdmin } = require('../middleware/auth');
const {
  listTrashItems,
  countTrashForRole,
  restoreTrashItem,
  batchRestoreTrashItems,
  purgeTrashItems,
  purgeExpiredTrashItems,
  TRASH_RETENTION_DAYS,
} = require('../utils/trash-bin');

const router = express.Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  const type = String(req.query.type || '全部').trim();
  const q = String(req.query.q || '').trim();
  const data = listTrashItems(req.user, { type, q });
  return res.json(data);
});

router.get('/summary', (req, res) => {
  purgeExpiredTrashItems();
  return res.json({
    total: countTrashForRole(req.user && req.user.role),
    retention_days: TRASH_RETENTION_DAYS,
    can_purge: Boolean(req.user && req.user.role === 'superadmin'),
  });
});

router.post('/:id/restore', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: '无效的回收站记录 ID' });
  }
  try {
    const result = restoreTrashItem(id, req.user);
    return res.json({
      ok: true,
      restored_id: result.restored_id,
      message: `已成功恢复${result.detail}`,
    });
  } catch (err) {
    return res.status(err.status || 400).json({ error: err.message || '恢复失败' });
  }
});

router.post('/batch-restore', (req, res) => {
  const ids = req.body && Array.isArray(req.body.ids) ? req.body.ids : [];
  try {
    const result = batchRestoreTrashItems(ids, req.user);
    const msg =
      result.failed.length > 0
        ? `成功恢复 ${result.restored} 项，${result.failed.length} 项因依赖缺失未能恢复`
        : `已成功批量恢复 ${result.restored} 项内容`;
    return res.json({ ok: true, ...result, message: msg });
  } catch (err) {
    return res.status(err.status || 400).json({ error: err.message || '批量恢复失败' });
  }
});

router.delete('/:id', requireSuperAdmin, (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: '无效的回收站记录 ID' });
  }
  const result = purgeTrashItems({ ids: [id] }, req.user);
  if (result.purged === 0) {
    return res.status(404).json({ error: '回收站记录不存在' });
  }
  return res.json({ ok: true, purged: result.purged, message: '已从回收站彻底删除' });
});

router.delete('/', requireSuperAdmin, (req, res) => {
  const body = req.body || {};
  const ids = Array.isArray(body.ids) ? body.ids : null;
  const clearAll = Boolean(body.clear_all);
  const type = String(body.type || '全部').trim();

  if (!clearAll && (!ids || !ids.length)) {
    return res.status(400).json({ error: '请指定要彻底删除的记录或确认清空回收站' });
  }
  const result = purgeTrashItems({ ids, clearAll, type }, req.user);
  return res.json({
    ok: true,
    purged: result.purged,
    message: result.purged > 0 ? `已彻底清理 ${result.purged} 条回收站记录` : '回收站暂无可清理记录',
  });
});

module.exports = router;
