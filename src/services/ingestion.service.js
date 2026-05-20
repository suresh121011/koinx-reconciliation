const Transaction = require('../models/transaction.model');
const { validateRow } = require('./validation.service');
const { streamCsv } = require('../utils/csv.util');
const logger = require('../utils/logger');

const BATCH_SIZE = 500;

async function ingestCsv({ filePath, source, runId }) {
  return new Promise((resolve, reject) => {
    const buffer = [];
    let inserted = 0;
    let invalidCount = 0;
    let finished = false;
    let inFlight = 0;

    const flush = async () => {
      if (buffer.length === 0) return;
      const docs = buffer.splice(0, buffer.length);
      inFlight += 1;
      try {
        await Transaction.insertMany(docs, { ordered: false });
        inserted += docs.length;
      } catch (err) {
        inFlight -= 1;
        reject(err);
        return;
      }
      inFlight -= 1;
      if (finished && inFlight === 0 && buffer.length === 0) {
        resolve({ inserted, invalidCount });
      }
    };

    streamCsv(
      filePath,
      (row, rowNumber) => {
        const { normalized, issues, isValid } = validateRow(row);
        if (!isValid) invalidCount += 1;
        buffer.push({
          runId,
          source,
          rowNumber,
          raw: row,
          normalized,
          quality: { isValid, issues },
          matchStatus: isValid ? 'UNPROCESSED' : 'INVALID',
        });
        if (buffer.length >= BATCH_SIZE) {
          flush().catch((err) => reject(err));
        }
      },
      async () => {
        finished = true;
        try {
          await flush();
        } catch (err) {
          reject(err);
          return;
        }
        if (inFlight === 0) {
          logger.info(
            { event: 'ingest.completed', source, runId, inserted, invalidCount },
            'CSV ingestion completed'
          );
          resolve({ inserted, invalidCount });
        }
      },
      (err) => reject(err)
    );
  });
}

async function sweepDuplicateTransactionIds({ runId, source }) {
  const groups = await Transaction.aggregate([
    {
      $match: {
        runId,
        source,
        'normalized.transactionId': { $ne: null, $ne: '' },
      },
    },
    {
      $group: {
        _id: '$normalized.transactionId',
        ids: { $push: '$_id' },
        count: { $sum: 1 },
      },
    },
    { $match: { count: { $gt: 1 } } },
  ]);

  if (groups.length === 0) return { duplicateGroupCount: 0, affectedDocs: 0 };

  const allDocIds = groups.flatMap((g) => g.ids);
  const result = await Transaction.updateMany(
    { _id: { $in: allDocIds } },
    {
      $addToSet: { 'quality.issues': 'DUPLICATE_TRANSACTION_ID' },
      $set: { 'quality.isValid': false, matchStatus: 'INVALID' },
    }
  );
  logger.info(
    { event: 'ingest.duplicates', runId, source, duplicateGroups: groups.length, affected: result.modifiedCount },
    'Flagged duplicate transaction IDs'
  );
  return { duplicateGroupCount: groups.length, affectedDocs: result.modifiedCount };
}

module.exports = { ingestCsv, sweepDuplicateTransactionIds };
