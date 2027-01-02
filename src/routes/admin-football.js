const express = require('express');
const { requireAuth } = require('../middleware/auth');
const publishersTeamsRouter = require('./admin-football/publishers-teams');
const playersRefereesRouter = require('./admin-football/players-referees');
const archivesMatchesRouter = require('./admin-football/archives-matches');

const router = express.Router();
router.use(requireAuth);
router.use(publishersTeamsRouter);
router.use(playersRefereesRouter);
router.use(archivesMatchesRouter);

module.exports = router;
