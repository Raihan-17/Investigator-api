'use strict';

require('dotenv').config();

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const analyzeRoutes = require('./src/routes/analyze.routes');

const PORT = parseInt(process.env.PORT, 10) || 3000;
const NODE_ENV = process.env.NODE_ENV || 'development';

const app = express();

// ============ SECURITY MIDDLEWARE ============
app.set('trust proxy', 1);

app.use(helmet({
  crossOriginResourcePolicy: false,
  contentSecurityPolicy: false,
}));

// Custom security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.removeHeader('X-Powered-By');
  res.setHeader('X-Request-ID', req.headers['x-request-id'] || 
    Math.random().toString(36).substring(2, 15));
  next();
});

app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  maxAge: 86400,
}));

app.use(express.json({ limit: '64kb' }));
app.set('etag', false);

// ============ LOGGING ============
app.use((req, res, next) => {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    console.log(
      `[${new Date().toISOString()}] ${req.method} ${req.originalUrl} -> ${res.statusCode} ${ms.toFixed(1)}ms`
    );
  });
  next();
});

// ============ ROUTES ============
app.use('/', analyzeRoutes);

// Root path
app.get('/', (_req, res) => {
  res.status(200).json({
    service: 'investigator-api',
    endpoints: ['GET /health', 'POST /analyze-ticket'],
  });
});

// ============ ERROR HANDLING ============
app.use((req, res) => {
  res.status(404).json({
    error: 'NotFound',
    message: `No route for ${req.method} ${req.originalUrl}`,
  });
});

app.use((err, _req, res, _next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: 'BadRequest',
      message: 'Malformed JSON in request body.',
    });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({
      error: 'PayloadTooLarge',
      message: 'Request body exceeds the size limit.',
    });
  }

  console.error('[unhandled-error]', err);
  return res.status(500).json({
    error: 'InternalServerError',
    message: NODE_ENV === 'production' ? 'An unexpected error occurred.' : err.message,
  });
});

// ============ SERVER START ============
const server = app.listen(PORT, () => {
  console.log(`investigator-api listening on port ${PORT} (${NODE_ENV})`);
});

function shutdown(signal) {
  console.log(`Received ${signal}, closing server...`);
  server.close((err) => {
    if (err) {
      console.error('Error during shutdown:', err);
      process.exit(1);
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

module.exports = app;