const mongoose = require('mongoose');

const RUN_STATUSES = ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'];

const reconciliationRunSchema = new mongoose.Schema(
  {
    runId: { type: String, required: true, unique: true, index: true },
    status: { type: String, enum: RUN_STATUSES, default: 'PENDING', index: true },
    config: {
      timestampToleranceSeconds: { type: Number, required: true },
      quantityTolerancePct: { type: Number, required: true },
    },
    summary: {
      matched: { type: Number, default: 0 },
      conflicting: { type: Number, default: 0 },
      unmatchedUserOnly: { type: Number, default: 0 },
      unmatchedExchangeOnly: { type: Number, default: 0 },
      dataQualityIssues: { type: Number, default: 0 },
    },
    startedAt: { type: Date, default: Date.now },
    completedAt: { type: Date },
    errorMessage: { type: String },
  },
  { versionKey: false }
);

module.exports = mongoose.model('ReconciliationRun', reconciliationRunSchema, 'reconciliation_runs');
module.exports.RUN_STATUSES = RUN_STATUSES;
