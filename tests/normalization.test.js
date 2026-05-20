const {
  normalizeAsset,
  normalizeType,
  normalizeTimestamp,
  normalizeQuantity,
  normalizeRow,
} = require('../src/services/normalization.service');

describe('normalizeAsset', () => {
  test.each([
    ['BTC', 'BTC'],
    ['btc', 'BTC'],
    ['Bitcoin', 'BTC'],
    ['BITCOIN', 'BTC'],
    ['XBT', 'BTC'],
    ['Ethereum', 'ETH'],
    ['eth', 'ETH'],
    ['Tether', 'USDT'],
    ['USD Coin', 'USDC'],
  ])('normalizes %s -> %s', (input, expected) => {
    expect(normalizeAsset(input)).toBe(expected);
  });

  test('returns null for empty input', () => {
    expect(normalizeAsset('')).toBeNull();
    expect(normalizeAsset(null)).toBeNull();
    expect(normalizeAsset(undefined)).toBeNull();
  });

  test('unknown asset passes through uppercased', () => {
    expect(normalizeAsset('matic')).toBe('MATIC');
  });
});

describe('normalizeType', () => {
  test.each([
    ['BUY', 'BUY'],
    ['buy', 'BUY'],
    ['SELL', 'SELL'],
    ['transfer_in', 'TRANSFER_IN'],
    ['TRANSFER IN', 'TRANSFER_IN'],
    ['transfer out', 'TRANSFER_OUT'],
    ['TRANSFER_OUT', 'TRANSFER_OUT'],
    ['Deposit', 'DEPOSIT'],
    ['withdrawal', 'WITHDRAWAL'],
  ])('normalizes %s -> %s', (input, expected) => {
    expect(normalizeType(input)).toBe(expected);
  });
});

describe('normalizeTimestamp', () => {
  test('parses ISO timestamp', () => {
    expect(normalizeTimestamp('2024-03-01T09:00:00Z')).toBeInstanceOf(Date);
  });
  test('returns null for malformed values', () => {
    expect(normalizeTimestamp('2024-03-09T')).toBeNull();
    expect(normalizeTimestamp('')).toBeNull();
    expect(normalizeTimestamp('not-a-date')).toBeNull();
  });
});

describe('normalizeQuantity', () => {
  test('accepts positive numbers', () => {
    expect(normalizeQuantity('0.5')).toBe(0.5);
    expect(normalizeQuantity(2)).toBe(2);
  });
  test('rejects negative numbers (returns null)', () => {
    expect(normalizeQuantity('-0.1')).toBeNull();
  });
  test('rejects non-numeric values', () => {
    expect(normalizeQuantity('not-a-number')).toBeNull();
    expect(normalizeQuantity('')).toBeNull();
  });
});

describe('normalizeRow with column aliases', () => {
  test('canonical headers', () => {
    const out = normalizeRow({
      transaction_id: 'USR-1',
      timestamp: '2024-03-01T09:00:00Z',
      type: 'BUY',
      asset: 'BTC',
      quantity: '0.5',
    });
    expect(out.transactionId).toBe('USR-1');
    expect(out.timestamp).toBeInstanceOf(Date);
    expect(out.type).toBe('BUY');
    expect(out.asset).toBe('BTC');
    expect(out.quantity).toBe(0.5);
  });

  test('aliased headers (tx_id, date, side, coin, qty)', () => {
    const out = normalizeRow({
      tx_id: 'USR-2',
      date: '2024-03-01T09:00:00Z',
      side: 'sell',
      coin: 'bitcoin',
      qty: '0.25',
    });
    expect(out.transactionId).toBe('USR-2');
    expect(out.timestamp).toBeInstanceOf(Date);
    expect(out.type).toBe('SELL');
    expect(out.asset).toBe('BTC');
    expect(out.quantity).toBe(0.25);
  });
});
