const { validateRow, ISSUE } = require('../src/services/validation.service');

describe('validateRow', () => {
  test('a clean row is valid', () => {
    const res = validateRow({
      transaction_id: 'USR-1',
      timestamp: '2024-03-01T09:00:00Z',
      type: 'BUY',
      asset: 'BTC',
      quantity: '0.5',
    });
    expect(res.isValid).toBe(true);
    expect(res.issues).toEqual([]);
  });

  test('missing timestamp', () => {
    const res = validateRow({ transaction_id: 'x', timestamp: '', type: 'BUY', asset: 'BTC', quantity: '1' });
    expect(res.isValid).toBe(false);
    expect(res.issues).toContain(ISSUE.MISSING_TIMESTAMP);
  });

  test('invalid timestamp', () => {
    const res = validateRow({ transaction_id: 'x', timestamp: '2024-03-09T', type: 'BUY', asset: 'BTC', quantity: '1' });
    expect(res.isValid).toBe(false);
    expect(res.issues).toContain(ISSUE.INVALID_TIMESTAMP);
  });

  test('invalid quantity (negative)', () => {
    const res = validateRow({ transaction_id: 'x', timestamp: '2024-03-01T09:00:00Z', type: 'BUY', asset: 'BTC', quantity: '-1' });
    expect(res.isValid).toBe(false);
    expect(res.issues).toContain(ISSUE.INVALID_QUANTITY);
  });

  test('missing type', () => {
    const res = validateRow({ transaction_id: 'x', timestamp: '2024-03-01T09:00:00Z', type: '', asset: 'BTC', quantity: '1' });
    expect(res.isValid).toBe(false);
    expect(res.issues).toContain(ISSUE.MISSING_TYPE);
  });

  test('unknown type', () => {
    const res = validateRow({ transaction_id: 'x', timestamp: '2024-03-01T09:00:00Z', type: 'TELEPORT', asset: 'BTC', quantity: '1' });
    expect(res.isValid).toBe(false);
    expect(res.issues).toContain(ISSUE.UNKNOWN_TYPE);
  });

  test('empty row', () => {
    const res = validateRow({ transaction_id: '', timestamp: '', type: '', asset: '', quantity: '' });
    expect(res.isValid).toBe(false);
    expect(res.issues).toEqual(expect.arrayContaining([ISSUE.EMPTY_ROW]));
  });
});
