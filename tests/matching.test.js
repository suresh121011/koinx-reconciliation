const {
  reconcileInMemory,
  isCompatibleType,
  timestampDiffSeconds,
  quantityDiffPct,
} = require('../src/services/matching.service');

let nextOid = 1;
function makeTx({ source, id, ts, asset, qty, type, txId = null, valid = true, issues = [] }) {
  return {
    _id: `oid-${source}-${nextOid++}-${id}`,
    rowNumber: id,
    source,
    raw: { id },
    normalized: {
      transactionId: txId,
      timestamp: ts ? new Date(ts) : null,
      asset,
      quantity: qty,
      type,
    },
    quality: { isValid: valid, issues },
    matchStatus: valid ? 'UNPROCESSED' : 'INVALID',
  };
}

const DEFAULT_CFG = { timestampToleranceSeconds: 300, quantityTolerancePct: 0.01 };

describe('helpers', () => {
  test('isCompatibleType — exact and transfer cross-side', () => {
    expect(isCompatibleType('BUY', 'BUY')).toBe(true);
    expect(isCompatibleType('SELL', 'SELL')).toBe(true);
    expect(isCompatibleType('TRANSFER_OUT', 'TRANSFER_IN')).toBe(true);
    expect(isCompatibleType('TRANSFER_IN', 'TRANSFER_OUT')).toBe(true);
    expect(isCompatibleType('BUY', 'SELL')).toBe(false);
    expect(isCompatibleType(null, 'BUY')).toBe(false);
  });

  test('timestampDiffSeconds is symmetric and absolute', () => {
    const a = '2024-03-01T09:00:00Z';
    const b = '2024-03-01T09:05:00Z';
    expect(timestampDiffSeconds(a, b)).toBe(300);
    expect(timestampDiffSeconds(b, a)).toBe(300);
  });

  test('quantityDiffPct uses larger magnitude as denominator', () => {
    expect(quantityDiffPct(0.3, 0.3)).toBe(0);
    const pct = quantityDiffPct(0.3, 0.3001);
    expect(pct).toBeGreaterThan(0.03);
    expect(pct).toBeLessThan(0.04);
  });
});

describe('reconcileInMemory — phase A (transaction ID)', () => {
  test('shared id, within tolerance → MATCHED', () => {
    const users = [makeTx({ source: 'USER', id: 1, ts: '2024-03-01T09:00:00Z', asset: 'BTC', qty: 0.5, type: 'BUY', txId: 'TX-1' })];
    const exchanges = [makeTx({ source: 'EXCHANGE', id: 1, ts: '2024-03-01T09:00:32Z', asset: 'BTC', qty: 0.5, type: 'BUY', txId: 'TX-1' })];
    const out = reconcileInMemory({ users, exchanges, cfg: DEFAULT_CFG });
    const matched = out.filter((r) => r.category === 'MATCHED');
    expect(matched).toHaveLength(1);
    expect(matched[0].reason).toMatch(/transaction ID/);
  });

  test('shared id, quantity beyond tolerance → CONFLICTING', () => {
    const users = [makeTx({ source: 'USER', id: 1, ts: '2024-03-01T09:00:00Z', asset: 'BTC', qty: 0.5, type: 'BUY', txId: 'TX-1' })];
    const exchanges = [makeTx({ source: 'EXCHANGE', id: 1, ts: '2024-03-01T09:00:00Z', asset: 'BTC', qty: 0.6, type: 'BUY', txId: 'TX-1' })];
    const out = reconcileInMemory({ users, exchanges, cfg: DEFAULT_CFG });
    const conflict = out.filter((r) => r.category === 'CONFLICTING');
    expect(conflict).toHaveLength(1);
    expect(conflict[0].reason).toMatch(/quantity differs beyond tolerance/);
  });
});

describe('reconcileInMemory — phase B (proximity)', () => {
  test('no shared id, within tolerance → MATCHED', () => {
    const users = [makeTx({ source: 'USER', id: 1, ts: '2024-03-01T09:00:00Z', asset: 'BTC', qty: 0.5, type: 'BUY' })];
    const exchanges = [makeTx({ source: 'EXCHANGE', id: 1, ts: '2024-03-01T09:00:32Z', asset: 'BTC', qty: 0.5, type: 'BUY' })];
    const out = reconcileInMemory({ users, exchanges, cfg: DEFAULT_CFG });
    expect(out.filter((r) => r.category === 'MATCHED')).toHaveLength(1);
  });

  test('TRANSFER_OUT user ↔ TRANSFER_IN exchange compatible', () => {
    const users = [makeTx({ source: 'USER', id: 1, ts: '2024-03-02T14:45:00Z', asset: 'ETH', qty: 1.0, type: 'TRANSFER_OUT' })];
    const exchanges = [makeTx({ source: 'EXCHANGE', id: 1, ts: '2024-03-02T14:45:00Z', asset: 'ETH', qty: 1.0, type: 'TRANSFER_IN' })];
    const out = reconcileInMemory({ users, exchanges, cfg: DEFAULT_CFG });
    expect(out.filter((r) => r.category === 'MATCHED')).toHaveLength(1);
  });

  test('one-to-one greedy: best-score pair wins, the other becomes unmatched', () => {
    // Two user txs both compete for the same exchange tx. The closer one should win.
    const u1 = makeTx({ source: 'USER', id: 1, ts: '2024-03-01T09:00:00Z', asset: 'BTC', qty: 0.5, type: 'BUY' });
    const u2 = makeTx({ source: 'USER', id: 2, ts: '2024-03-01T09:04:00Z', asset: 'BTC', qty: 0.5, type: 'BUY' });
    const ex = makeTx({ source: 'EXCHANGE', id: 1, ts: '2024-03-01T09:00:10Z', asset: 'BTC', qty: 0.5, type: 'BUY' });
    const out = reconcileInMemory({ users: [u1, u2], exchanges: [ex], cfg: DEFAULT_CFG });
    const matched = out.filter((r) => r.category === 'MATCHED');
    expect(matched).toHaveLength(1);
    expect(matched[0].userRowNumber).toBe(1);
    expect(out.filter((r) => r.category === 'UNMATCHED_USER_ONLY')).toHaveLength(1);
  });
});

describe('reconcileInMemory — phase C (proximity conflicts)', () => {
  test('asset+type match but quantity beyond tolerance → CONFLICTING by proximity', () => {
    const users = [makeTx({ source: 'USER', id: 1, ts: '2024-03-06T13:30:00Z', asset: 'BTC', qty: 0.3, type: 'BUY' })];
    const exchanges = [makeTx({ source: 'EXCHANGE', id: 1, ts: '2024-03-06T13:30:00Z', asset: 'BTC', qty: 0.3001, type: 'BUY' })];
    // 0.3 vs 0.3001 → 0.033% > 0.01% default
    const out = reconcileInMemory({ users, exchanges, cfg: DEFAULT_CFG });
    const conflict = out.filter((r) => r.category === 'CONFLICTING');
    expect(conflict).toHaveLength(1);
    expect(conflict[0].reason).toMatch(/proximity.*quantity differs/);
  });

  test('tolerance override flips conflict to match', () => {
    const users = [makeTx({ source: 'USER', id: 1, ts: '2024-03-06T13:30:00Z', asset: 'BTC', qty: 0.3, type: 'BUY' })];
    const exchanges = [makeTx({ source: 'EXCHANGE', id: 1, ts: '2024-03-06T13:30:00Z', asset: 'BTC', qty: 0.3001, type: 'BUY' })];
    const out = reconcileInMemory({ users, exchanges, cfg: { timestampToleranceSeconds: 300, quantityTolerancePct: 0.05 } });
    expect(out.filter((r) => r.category === 'MATCHED')).toHaveLength(1);
    expect(out.filter((r) => r.category === 'CONFLICTING')).toHaveLength(0);
  });
});

describe('reconcileInMemory — unmatched + invalid', () => {
  test('user-only and exchange-only survivors get UNMATCHED_* with reasons', () => {
    const users = [makeTx({ source: 'USER', id: 1, ts: '2024-03-10T08:00:00Z', asset: 'BTC', qty: 0.1, type: 'BUY' })];
    const exchanges = [makeTx({ source: 'EXCHANGE', id: 1, ts: '2024-03-14T10:00:00Z', asset: 'BTC', qty: 0.2, type: 'SELL' })];
    const out = reconcileInMemory({ users, exchanges, cfg: DEFAULT_CFG });
    expect(out.filter((r) => r.category === 'UNMATCHED_USER_ONLY')).toHaveLength(1);
    expect(out.filter((r) => r.category === 'UNMATCHED_EXCHANGE_ONLY')).toHaveLength(1);
  });

  test('invalid rows surface as unmatched with reason describing the issues', () => {
    const users = [
      makeTx({ source: 'USER', id: 18, ts: null, asset: 'ETH', qty: 0.3, type: 'SELL', valid: false, issues: ['INVALID_TIMESTAMP'] }),
    ];
    const exchanges = [];
    const out = reconcileInMemory({ users, exchanges, cfg: DEFAULT_CFG });
    const unmatched = out.filter((r) => r.category === 'UNMATCHED_USER_ONLY');
    expect(unmatched).toHaveLength(1);
    expect(unmatched[0].reason.toLowerCase()).toMatch(/invalid user row/);
    expect(unmatched[0].reason.toLowerCase()).toMatch(/invalid timestamp/);
  });
});
