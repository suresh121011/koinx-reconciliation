const mongoose = require('mongoose');

const SOURCES = ['USER', 'EXCHANGE'];
const MATCH_STATUSES = ['UNPROCESSED', 'MATCHED', 'CONFLICTING', 'UNMATCHED', 'INVALID'];
const ISSUE_CODES = [
  'MISSING_TIMESTAMP',
  'INVALID_TIMESTAMP',
  'MISSING_ASSET',
  'MISSING_TYPE',
  'MISSING_QUANTITY',
  'INVALID_QUANTITY',
  'UNKNOWN_TYPE',
  'MALFORMED_ROW',
  'DUPLICATE_TRANSACTION_ID',
  'EMPTY_ROW',
];

const transactionSchema = new mongoose.Schema(
  {
    runId: { type: String, required: true, index: true },
    source: { type: String, enum: SOURCES, required: true },
    rowNumber: { type: Number, required: true },
    raw: { type: mongoose.Schema.Types.Mixed, required: true },
    normalized: {
      transactionId: { type: String, default: null },
      timestamp: { type: Date, default: null },
      asset: { type: String, default: null },
      quantity: { type: Number, default: null },
      type: { type: String, default: null },
    },
    quality: {
      isValid: { type: Boolean, default: true },
      issues: [{ type: String, enum: ISSUE_CODES }],
    },
    matchStatus: { type: String, enum: MATCH_STATUSES, default: 'UNPROCESSED', index: true },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

transactionSchema.index({ runId: 1, source: 1 });
transactionSchema.index({ runId: 1, source: 1, 'normalized.transactionId': 1 });
transactionSchema.index({
  runId: 1,
  source: 1,
  'normalized.asset': 1,
  'normalized.type': 1,
  'normalized.timestamp': 1,
});

module.exports = mongoose.model('Transaction', transactionSchema, 'transactions');
module.exports.SOURCES = SOURCES;
module.exports.MATCH_STATUSES = MATCH_STATUSES;
module.exports.ISSUE_CODES = ISSUE_CODES;
