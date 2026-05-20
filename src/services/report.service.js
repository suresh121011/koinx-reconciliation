const fs = require('fs');
const path = require('path');
const { Parser } = require('json2csv');
const ReconciliationResult = require('../models/reconciliationResult.model');
const ReconciliationRun = require('../models/reconciliationRun.model');

const REPORT_FIELDS = [
  { label: 'category', value: 'category' },
  { label: 'reason', value: 'reason' },
  { label: 'user_row_number', value: 'userRowNumber' },
  { label: 'exchange_row_number', value: 'exchangeRowNumber' },
  { label: 'user_transaction_id', value: (row) => (row.userNormalized && row.userNormalized.transactionId) || '' },
  { label: 'exchange_transaction_id', value: (row) => (row.exchangeNormalized && row.exchangeNormalized.transactionId) || '' },
  { label: 'user_timestamp', value: (row) => (row.userNormalized && row.userNormalized.timestamp) || '' },
  { label: 'exchange_timestamp', value: (row) => (row.exchangeNormalized && row.exchangeNormalized.timestamp) || '' },
  { label: 'user_asset', value: (row) => (row.userNormalized && row.userNormalized.asset) || '' },
  { label: 'exchange_asset', value: (row) => (row.exchangeNormalized && row.exchangeNormalized.asset) || '' },
  { label: 'user_type', value: (row) => (row.userNormalized && row.userNormalized.type) || '' },
  { label: 'exchange_type', value: (row) => (row.exchangeNormalized && row.exchangeNormalized.type) || '' },
  { label: 'user_quantity', value: (row) => (row.userNormalized && row.userNormalized.quantity) ?? '' },
  { label: 'exchange_quantity', value: (row) => (row.exchangeNormalized && row.exchangeNormalized.quantity) ?? '' },
  { label: 'timestamp_diff_seconds', value: (row) => (row.comparison && row.comparison.timestampDiffSeconds) ?? '' },
  { label: 'quantity_diff_pct', value: (row) => (row.comparison && row.comparison.quantityDiffPct) ?? '' },
  { label: 'user_raw', value: (row) => (row.userRaw ? JSON.stringify(row.userRaw) : '') },
  { label: 'exchange_raw', value: (row) => (row.exchangeRaw ? JSON.stringify(row.exchangeRaw) : '') },
];

async function getRun(runId) {
  return ReconciliationRun.findOne({ runId }).lean();
}

async function getFullReport(runId) {
  return ReconciliationResult.find({ runId }).lean();
}

async function getUnmatched(runId) {
  return ReconciliationResult.find({
    runId,
    category: { $in: ['UNMATCHED_USER_ONLY', 'UNMATCHED_EXCHANGE_ONLY'] },
  }).lean();
}

function toCsv(rows) {
  const parser = new Parser({ fields: REPORT_FIELDS });
  return parser.parse(rows);
}

function writeCsvSnapshot(runId, csv) {
  const dir = path.resolve(process.cwd(), 'reports');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, `report_${runId}.csv`);
  fs.writeFileSync(filePath, csv, 'utf8');
  return filePath;
}

module.exports = { getRun, getFullReport, getUnmatched, toCsv, writeCsvSnapshot, REPORT_FIELDS };
