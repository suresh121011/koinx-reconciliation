const Transaction = require('../models/transaction.model');
const ReconciliationResult = require('../models/reconciliationResult.model');
const logger = require('../utils/logger');

const TRANSFER_TYPES = new Set(['TRANSFER_IN', 'TRANSFER_OUT']);
const CONFLICT_WINDOW_MULTIPLIER = 2;

function isCompatibleType(userType, exchangeType) {
  if (!userType || !exchangeType) return false;
  if (userType === exchangeType) return true;
  if (userType === 'TRANSFER_OUT' && exchangeType === 'TRANSFER_IN') return true;
  if (userType === 'TRANSFER_IN' && exchangeType === 'TRANSFER_OUT') return true;
  return false;
}

function timestampDiffSeconds(a, b) {
  if (!a || !b) return null;
  return Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 1000;
}

function quantityDiffPct(a, b) {
  if (a === null || a === undefined || b === null || b === undefined) return null;
  if (a === 0 && b === 0) return 0;
  const denom = Math.max(Math.abs(Number(a)), Math.abs(Number(b)));
  if (denom === 0) return 0;
  return (Math.abs(Number(a) - Number(b)) / denom) * 100;
}

function score(tsDiff, qtyDiff) {
  return (tsDiff ?? Infinity) * 0.7 + (qtyDiff ?? Infinity) * 0.3;
}

function buildComparison(userTx, exchangeTx) {
  return {
    timestampDiffSeconds: timestampDiffSeconds(
      userTx.normalized.timestamp,
      exchangeTx.normalized.timestamp
    ),
    quantityDiffPct: quantityDiffPct(userTx.normalized.quantity, exchangeTx.normalized.quantity),
    assetMatch: userTx.normalized.asset === exchangeTx.normalized.asset,
    typeMatch: isCompatibleType(userTx.normalized.type, exchangeTx.normalized.type),
  };
}

function withinTolerance(comparison, cfg) {
  const tsOk = comparison.timestampDiffSeconds !== null && comparison.timestampDiffSeconds <= cfg.timestampToleranceSeconds;
  const qtyOk = comparison.quantityDiffPct !== null && comparison.quantityDiffPct <= cfg.quantityTolerancePct;
  return { tsOk, qtyOk, allOk: tsOk && qtyOk && comparison.assetMatch && comparison.typeMatch };
}

function makeResult(category, userTx, exchangeTx, reason, comparison) {
  return {
    category,
    userTransactionId: userTx ? userTx._id : null,
    exchangeTransactionId: exchangeTx ? exchangeTx._id : null,
    userRaw: userTx ? userTx.raw : null,
    exchangeRaw: exchangeTx ? exchangeTx.raw : null,
    userRowNumber: userTx ? userTx.rowNumber : null,
    exchangeRowNumber: exchangeTx ? exchangeTx.rowNumber : null,
    userNormalized: userTx ? userTx.normalized : null,
    exchangeNormalized: exchangeTx ? exchangeTx.normalized : null,
    reason,
    comparison: comparison || {
      timestampDiffSeconds: null,
      quantityDiffPct: null,
      assetMatch: null,
      typeMatch: null,
    },
  };
}

function phaseA_byTransactionId(users, exchanges, cfg) {
  const results = [];
  const consumedUser = new Set();
  const consumedExchange = new Set();

  const exchangeById = new Map();
  for (const ex of exchanges) {
    const id = ex.normalized.transactionId;
    if (!id) continue;
    if (!exchangeById.has(id)) exchangeById.set(id, []);
    exchangeById.get(id).push(ex);
  }

  for (const u of users) {
    const id = u.normalized.transactionId;
    if (!id) continue;
    const candidates = exchangeById.get(id);
    if (!candidates || candidates.length === 0) continue;
    const ex = candidates.find((c) => !consumedExchange.has(String(c._id)));
    if (!ex) continue;

    const comparison = buildComparison(u, ex);
    const { tsOk, qtyOk, allOk } = withinTolerance(comparison, cfg);

    if (allOk) {
      results.push(makeResult('MATCHED', u, ex, 'Matched by transaction ID within tolerance', comparison));
      u.matchStatus = 'MATCHED';
      ex.matchStatus = 'MATCHED';
    } else {
      let reason;
      if (!comparison.assetMatch) {
        reason = 'Matched by transaction ID but asset differs';
      } else if (!comparison.typeMatch) {
        reason = 'Matched by transaction ID but transaction type differs';
      } else if (!tsOk && !qtyOk) {
        reason = 'Matched by transaction ID but quantity and timestamp differ beyond tolerance';
      } else if (!qtyOk) {
        reason = 'Matched by transaction ID but quantity differs beyond tolerance';
      } else {
        reason = 'Matched by transaction ID but timestamp differs beyond tolerance';
      }
      results.push(makeResult('CONFLICTING', u, ex, reason, comparison));
      u.matchStatus = 'CONFLICTING';
      ex.matchStatus = 'CONFLICTING';
    }
    consumedUser.add(String(u._id));
    consumedExchange.add(String(ex._id));
  }
  return { results, consumedUser, consumedExchange };
}

function phaseB_proximity(users, exchanges, cfg, consumedUser, consumedExchange) {
  const candidatePairs = [];

  for (const u of users) {
    if (consumedUser.has(String(u._id))) continue;
    for (const ex of exchanges) {
      if (consumedExchange.has(String(ex._id))) continue;
      if (u.normalized.asset !== ex.normalized.asset) continue;
      if (!isCompatibleType(u.normalized.type, ex.normalized.type)) continue;

      const comparison = buildComparison(u, ex);
      const { allOk } = withinTolerance(comparison, cfg);
      if (!allOk) continue;
      candidatePairs.push({ u, ex, comparison, s: score(comparison.timestampDiffSeconds, comparison.quantityDiffPct) });
    }
  }

  candidatePairs.sort((a, b) => a.s - b.s);

  const results = [];
  for (const pair of candidatePairs) {
    if (consumedUser.has(String(pair.u._id))) continue;
    if (consumedExchange.has(String(pair.ex._id))) continue;
    consumedUser.add(String(pair.u._id));
    consumedExchange.add(String(pair.ex._id));
    pair.u.matchStatus = 'MATCHED';
    pair.ex.matchStatus = 'MATCHED';
    results.push(makeResult('MATCHED', pair.u, pair.ex, 'Matched within timestamp and quantity tolerance by proximity', pair.comparison));
  }
  return { results };
}

function phaseC_proximityConflicts(users, exchanges, cfg, consumedUser, consumedExchange) {
  const conflictPairs = [];
  const wideTsTol = cfg.timestampToleranceSeconds * CONFLICT_WINDOW_MULTIPLIER;
  const wideQtyTol = cfg.quantityTolerancePct * CONFLICT_WINDOW_MULTIPLIER;

  for (const u of users) {
    if (consumedUser.has(String(u._id))) continue;
    for (const ex of exchanges) {
      if (consumedExchange.has(String(ex._id))) continue;
      if (u.normalized.asset !== ex.normalized.asset) continue;
      if (!isCompatibleType(u.normalized.type, ex.normalized.type)) continue;

      const comparison = buildComparison(u, ex);
      if (comparison.timestampDiffSeconds === null || comparison.quantityDiffPct === null) continue;
      const tsBeyond = comparison.timestampDiffSeconds > cfg.timestampToleranceSeconds;
      const qtyBeyond = comparison.quantityDiffPct > cfg.quantityTolerancePct;
      if (!tsBeyond && !qtyBeyond) continue;

      // If both axes are beyond tolerance, gate by the wider conflict window on
      // *both* axes to avoid pulling in genuinely unrelated rows. If only one
      // axis is beyond tolerance, the other is already a strong proximity
      // signal — always flag as conflict.
      if (tsBeyond && qtyBeyond) {
        if (comparison.timestampDiffSeconds > wideTsTol || comparison.quantityDiffPct > wideQtyTol) continue;
      }

      let reason;
      if (tsBeyond && qtyBeyond) {
        reason = 'Likely same transaction by proximity but quantity and timestamp exceed tolerance';
      } else if (qtyBeyond) {
        reason = 'Likely same transaction by proximity but quantity differs beyond tolerance';
      } else {
        reason = 'Likely same transaction by proximity but timestamp differs beyond tolerance';
      }

      conflictPairs.push({
        u,
        ex,
        comparison,
        reason,
        s: score(comparison.timestampDiffSeconds, comparison.quantityDiffPct),
      });
    }
  }

  conflictPairs.sort((a, b) => a.s - b.s);

  const results = [];
  for (const pair of conflictPairs) {
    if (consumedUser.has(String(pair.u._id))) continue;
    if (consumedExchange.has(String(pair.ex._id))) continue;
    consumedUser.add(String(pair.u._id));
    consumedExchange.add(String(pair.ex._id));
    pair.u.matchStatus = 'CONFLICTING';
    pair.ex.matchStatus = 'CONFLICTING';
    results.push(makeResult('CONFLICTING', pair.u, pair.ex, pair.reason, pair.comparison));
  }
  return { results };
}

function emitUnmatched(users, exchanges, consumedUser, consumedExchange) {
  const results = [];
  for (const u of users) {
    if (consumedUser.has(String(u._id))) continue;
    const reason = u.quality.isValid
      ? 'No matching exchange transaction found'
      : `Invalid user row: ${u.quality.issues.join(', ').toLowerCase().replace(/_/g, ' ')}`;
    results.push(makeResult('UNMATCHED_USER_ONLY', u, null, reason, null));
    if (u.matchStatus !== 'INVALID') u.matchStatus = 'UNMATCHED';
  }
  for (const ex of exchanges) {
    if (consumedExchange.has(String(ex._id))) continue;
    const reason = ex.quality.isValid
      ? 'No matching user transaction found'
      : `Invalid exchange row: ${ex.quality.issues.join(', ').toLowerCase().replace(/_/g, ' ')}`;
    results.push(makeResult('UNMATCHED_EXCHANGE_ONLY', null, ex, reason, null));
    if (ex.matchStatus !== 'INVALID') ex.matchStatus = 'UNMATCHED';
  }
  return results;
}

async function persist(runId, transactions, results) {
  if (transactions.length > 0) {
    const ops = transactions.map((t) => ({
      updateOne: {
        filter: { _id: t._id },
        update: { $set: { matchStatus: t.matchStatus } },
      },
    }));
    await Transaction.bulkWrite(ops, { ordered: false });
  }
  if (results.length > 0) {
    const docs = results.map((r) => ({ runId, ...r }));
    await ReconciliationResult.insertMany(docs, { ordered: false });
  }
}

function reconcileInMemory({ users, exchanges, cfg }) {
  const validUsers = users.filter((u) => u.quality && u.quality.isValid);
  const validExchanges = exchanges.filter((e) => e.quality && e.quality.isValid);

  const a = phaseA_byTransactionId(validUsers, validExchanges, cfg);
  const consumedUser = a.consumedUser;
  const consumedExchange = a.consumedExchange;

  const b = phaseB_proximity(validUsers, validExchanges, cfg, consumedUser, consumedExchange);
  const c = phaseC_proximityConflicts(validUsers, validExchanges, cfg, consumedUser, consumedExchange);

  const unmatched = emitUnmatched(users, exchanges, consumedUser, consumedExchange);

  return [...a.results, ...b.results, ...c.results, ...unmatched];
}

async function runMatching({ runId, cfg }) {
  const users = await Transaction.find({ runId, source: 'USER' }).lean(false);
  const exchanges = await Transaction.find({ runId, source: 'EXCHANGE' }).lean(false);

  const results = reconcileInMemory({ users, exchanges, cfg });

  await persist(runId, [...users, ...exchanges], results);

  const summary = {
    matched: results.filter((r) => r.category === 'MATCHED').length,
    conflicting: results.filter((r) => r.category === 'CONFLICTING').length,
    unmatchedUserOnly: results.filter((r) => r.category === 'UNMATCHED_USER_ONLY').length,
    unmatchedExchangeOnly: results.filter((r) => r.category === 'UNMATCHED_EXCHANGE_ONLY').length,
    dataQualityIssues:
      users.filter((u) => !u.quality.isValid).length +
      exchanges.filter((e) => !e.quality.isValid).length,
  };

  logger.info({ event: 'matching.completed', runId, summary }, 'Matching completed');
  return summary;
}

module.exports = {
  runMatching,
  reconcileInMemory,
  isCompatibleType,
  timestampDiffSeconds,
  quantityDiffPct,
  score,
};
