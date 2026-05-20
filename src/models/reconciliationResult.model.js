const mongoose = require('mongoose');

const CATEGORIES = [
  'MATCHED',
  'CONFLICTING',
  'UNMATCHED_USER_ONLY',
  'UNMATCHED_EXCHANGE_ONLY',
];

const reconciliationResultSchema = new mongoose.Schema(
  {
    runId: { type: String, required: true, index: true },
    category: { type: String, enum: CATEGORIES, required: true },
    userTransactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', default: null },
    exchangeTransactionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Transaction',
      default: null,
    },
    userRaw: { type: mongoose.Schema.Types.Mixed, default: null },
    exchangeRaw: { type: mongoose.Schema.Types.Mixed, default: null },
    userRowNumber: { type: Number, default: null },
    exchangeRowNumber: { type: Number, default: null },
    userNormalized: { type: mongoose.Schema.Types.Mixed, default: null },
    exchangeNormalized: { type: mongoose.Schema.Types.Mixed, default: null },
    reason: { type: String, default: '' },
    comparison: {
      timestampDiffSeconds: { type: Number, default: null },
      quantityDiffPct: { type: Number, default: null },
      assetMatch: { type: Boolean, default: null },
      typeMatch: { type: Boolean, default: null },
    },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

reconciliationResultSchema.index({ runId: 1, category: 1 });

module.exports = mongoose.model(
  'ReconciliationResult',
  reconciliationResultSchema,
  'reconciliation_results'
);
module.exports.CATEGORIES = CATEGORIES;
