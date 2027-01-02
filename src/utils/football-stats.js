const common = require('./stats/common');
const standings = require('./stats/standings');
const xcr = require('./stats/xcr');
const entities = require('./stats/entities');
const records = require('./stats/records');

module.exports = {
  EVENT_TYPE_LABELS: common.EVENT_TYPE_LABELS,
  XJTUFA_SUM_BASE_RATING: xcr.XJTUFA_SUM_BASE_RATING,
  XJTUFA_SUM_SCALE: xcr.XJTUFA_SUM_SCALE,
  XJTUFA_SUM_RETENTION: xcr.XJTUFA_SUM_RETENTION,
  getXjtufaSumMatchConfig: xcr.getXjtufaSumMatchConfig,
  getXjtufaSumGdMultiplier: xcr.getXjtufaSumGdMultiplier,
  parseHometownTeamIds: common.parseHometownTeamIds,
  computeFairPlayPoints: common.computeFairPlayPoints,
  formatMinuteLabel: common.formatMinuteLabel,
  compareGroupNames: common.compareGroupNames,
  sortGroupStandingsRows: standings.sortGroupStandingsRows,
  computeArchiveFinalStandings: standings.computeArchiveFinalStandings,
  getAllTeamStatsMap: xcr.getAllTeamStatsMap,
  getTeamRankingsList: xcr.getTeamRankingsList,
  getCollegeRankingsPageData: xcr.getCollegeRankingsPageData,
  simulateCollegeMatchXcr: xcr.simulateCollegeMatchXcr,
  getAllPlayerStatsMap: entities.getAllPlayerStatsMap,
  enrichMatchesList: common.enrichMatchesList,
  getHomeMatchTickerData: entities.getHomeMatchTickerData,
  getMatchDetail: entities.getMatchDetail,
  getTeamDetail: entities.getTeamDetail,
  getPlayerDetail: entities.getPlayerDetail,
  getPublicRefereeDetail: entities.getPublicRefereeDetail,
  getArchiveCompetitionData: entities.getArchiveCompetitionData,
  getPublicCalendarData: entities.getPublicCalendarData,
  getRecordsCenterData: records.getRecordsCenterData,
  getTeamsCompareData: records.getTeamsCompareData,
  getPlayersCompareData: records.getPlayersCompareData,
};
