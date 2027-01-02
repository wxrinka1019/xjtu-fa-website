/* =========================================================
   交大足协管理后台 - 足球管理统一导出门面（聚合各业务域子模块）
   ========================================================= */
(function (global) {
  const shared = global._AdminFootballShared || {};
  const entities = global._AdminFootballEntities || {};
  const competition = global._AdminFootballCompetition || {};

  function init(context) {
    if (typeof shared.setCtx === 'function') shared.setCtx(context);
  }

  global.AdminFootball = {
    init,
    fetchPublishers: entities.fetchPublishers,
    buildPublisherOptionsHtml: entities.buildPublisherOptionsHtml,
    bindInlineAddPublisher: entities.bindInlineAddPublisher,
    openPublishersModal: entities.openPublishersModal,
    renderTeamsPanel: entities.renderTeamsPanel,
    renderPlayersPanel: entities.renderPlayersPanel,
    renderRefereesPanel: entities.renderRefereesPanel,
    renderArchiveCompetitionPanel: competition.renderArchiveCompetitionPanel,
  };
})(window);
