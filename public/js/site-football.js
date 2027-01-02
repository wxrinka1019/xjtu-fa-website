/* =========================================================
   交大足协官网 - 足球模块统一导出门面（聚合各业务域子模块）
   ========================================================= */
(function (global) {
  const shared = global._SiteFootballShared || {};
  const archives = global._SiteFootballArchives || {};
  const xcr = global._SiteFootballXcr || {};
  const roster = global._SiteFootballRoster || {};
  const p2 = global.SiteFootballP2 || {};

  global.SiteFootball = {
    formatDateRange: shared.formatDateRange,
    renderJerseyBadge: shared.renderJerseyBadge,
    renderPlayerRoleBadges: shared.renderPlayerRoleBadges,
    renderEventSvgIcon: shared.renderEventSvgIcon,
    renderArchiveStatusBadge: shared.renderArchiveStatusBadge,
    renderMedalIcon: shared.renderMedalIcon,
    renderGoldenBootIcon: shared.renderGoldenBootIcon,
    renderGoldenBallIcon: shared.renderGoldenBallIcon,
    renderHomeMatchTicker: shared.renderHomeMatchTicker,
    bindHomeMatchTicker: shared.bindHomeMatchTicker,
    renderMatchTimelineHtml: shared.renderMatchTimelineHtml,
    renderArchiveRowCard: shared.renderArchiveRowCard,
    renderMatchCard: shared.renderMatchCard,
    renderMatchDetailPage: archives.renderMatchDetailPage,
    renderArchiveTeamRankingsCard: archives.renderArchiveTeamRankingsCard,
    renderArchiveCompetitionSection: archives.renderArchiveCompetitionSection,
    bindArchiveCompetitionEvents: archives.bindArchiveCompetitionEvents,
    renderArchiveMatchesPage: archives.renderArchiveMatchesPage,
    renderArchiveLeaderboardPage: archives.renderArchiveLeaderboardPage,
    renderArchiveTeamRosterPage: archives.renderArchiveTeamRosterPage,
    renderTeamsPage: roster.renderTeamsPage,
    renderCollegeRankingsPage: xcr.renderCollegeRankingsPage,
    renderTeamDetailPage: roster.renderTeamDetailPage,
    renderTeamRankingDetailPage: xcr.renderTeamRankingDetailPage,
    renderTeamHonorsPage: roster.renderTeamHonorsPage,
    renderPlayerCard: roster.renderPlayerCard,
    renderPlayersPage: roster.renderPlayersPage,
    renderPlayerDetailPage: roster.renderPlayerDetailPage,
    renderRefereeSimpleCard: roster.renderRefereeSimpleCard,
    renderRefereesPage: roster.renderRefereesPage,
    renderRefereeDetailPage: roster.renderRefereeDetailPage,
    renderCalendarPage: roster.renderCalendarPage,
    mountXcrSimulator: p2.mountXcrSimulator,
    renderRecordsPage: p2.renderRecordsPage,
    renderTeamComparePage: p2.renderTeamComparePage,
    renderPlayerComparePage: p2.renderPlayerComparePage,
  };
})(window);
