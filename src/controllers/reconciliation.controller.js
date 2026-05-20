const fs = require('fs').promises;
const crypto = require('crypto');
const mongoose = require('mongoose');

const ReconciliationRun = require('../models/reconciliationRun.model');
const { ingestCsv, sweepDuplicateTransactionIds } = require('../services/ingestion.service');
const { runMatching } = require('../services/matching.service');
const { resolveConfig } = require('../config/reconciliation.config');
const {
  getRun,
  getFullReport,
  getUnmatched,
  toCsv,
  writeCsvSnapshot,
} = require('../services/report.service');
const ApiError = require('../utils/ApiError');
const logger = require('../utils/logger');

function newRunId() {
  return `rec_${crypto.randomBytes(8).toString('hex')}`;
}

async function safeUnlink(p) {
  if (!p) return;
  try {
    await fs.unlink(p);
  } catch (err) {
    logger.warn({ event: 'cleanup.unlink_failed', path: p, message: err.message }, 'Failed to delete temp file');
  }
}

async function postReconcile(req, res) {
  const files = req.files || {};
  const userFile = files.userFile && files.userFile[0];
  const exchangeFile = files.exchangeFile && files.exchangeFile[0];

  if (!userFile || !exchangeFile) {
    if (userFile) await safeUnlink(userFile.path);
    if (exchangeFile) await safeUnlink(exchangeFile.path);
    throw new ApiError(400, 'Both userFile and exchangeFile multipart fields are required');
  }

  const cfg = resolveConfig(req.body || {});
  const runId = newRunId();

  const run = await ReconciliationRun.create({
    runId,
    status: 'PROCESSING',
    config: cfg,
    startedAt: new Date(),
  });

  try {
    await Promise.all([
      ingestCsv({ filePath: userFile.path, source: 'USER', runId }),
      ingestCsv({ filePath: exchangeFile.path, source: 'EXCHANGE', runId }),
    ]);

    await Promise.all([
      sweepDuplicateTransactionIds({ runId, source: 'USER' }),
      sweepDuplicateTransactionIds({ runId, source: 'EXCHANGE' }),
    ]);

    const summary = await runMatching({ runId, cfg });

    run.summary = summary;
    run.status = 'COMPLETED';
    run.completedAt = new Date();
    await run.save();

    res.status(200).json({ success: true, runId, status: run.status, summary });
  } catch (err) {
    run.status = 'FAILED';
    run.errorMessage = err.message;
    run.completedAt = new Date();
    try {
      await run.save();
    } catch (saveErr) {
      logger.error({ event: 'run.save_failed', message: saveErr.message }, 'Failed to persist FAILED status');
    }
    throw err;
  } finally {
    await Promise.all([safeUnlink(userFile.path), safeUnlink(exchangeFile.path)]);
  }
}

async function getReport(req, res) {
  const { runId } = req.params;
  const run = await getRun(runId);
  if (!run) throw new ApiError(404, `Run not found: ${runId}`);

  const rows = await getFullReport(runId);

  if ((req.query.format || '').toLowerCase() === 'csv') {
    const csv = toCsv(rows);
    const filePath = writeCsvSnapshot(runId, csv);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=report_${runId}.csv`);
    res.setHeader('X-Report-Snapshot-Path', filePath);
    return res.status(200).send(csv);
  }

  return res.status(200).json({
    success: true,
    runId,
    status: run.status,
    config: run.config,
    summary: run.summary,
    rows,
  });
}

async function getSummary(req, res) {
  const { runId } = req.params;
  const run = await getRun(runId);
  if (!run) throw new ApiError(404, `Run not found: ${runId}`);
  return res.status(200).json({ success: true, runId, status: run.status, summary: run.summary });
}

async function getUnmatchedReport(req, res) {
  const { runId } = req.params;
  const run = await getRun(runId);
  if (!run) throw new ApiError(404, `Run not found: ${runId}`);
  const rows = await getUnmatched(runId);
  const userOnly = rows.filter((r) => r.category === 'UNMATCHED_USER_ONLY');
  const exchangeOnly = rows.filter((r) => r.category === 'UNMATCHED_EXCHANGE_ONLY');
  return res.status(200).json({
    success: true,
    runId,
    counts: { userOnly: userOnly.length, exchangeOnly: exchangeOnly.length },
    unmatchedUserOnly: userOnly,
    unmatchedExchangeOnly: exchangeOnly,
  });
}

function getHealth(_req, res) {
  const states = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  const db = states[mongoose.connection.readyState] || 'unknown';
  return res.status(200).json({ success: true, status: 'ok', db });
}

module.exports = {
  postReconcile,
  getReport,
  getSummary,
  getUnmatchedReport,
  getHealth,
};
