'use strict';

const express = require('express');
const { analyzeTicket } = require('../controllers/analyze.controller');
const { health } = require('../controllers/analyze.controller');

const router = express.Router();

router.get('/health', health);
router.post('/analyze-ticket', analyzeTicket);

module.exports = router;