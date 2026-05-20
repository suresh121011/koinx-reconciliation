const CANONICAL_TYPES = [
  'BUY',
  'SELL',
  'DEPOSIT',
  'WITHDRAWAL',
  'TRANSFER_IN',
  'TRANSFER_OUT',
];

const TYPE_ALIASES = {
  BUY: ['BUY', 'PURCHASE'],
  SELL: ['SELL', 'SALE'],
  DEPOSIT: ['DEPOSIT', 'DEPOSITS', 'FUNDING'],
  WITHDRAWAL: ['WITHDRAWAL', 'WITHDRAW', 'WITHDRAWALS', 'PAYOUT'],
  TRANSFER_IN: ['TRANSFER_IN', 'TRANSFERIN', 'TRANSFER IN', 'IN', 'RECEIVE'],
  TRANSFER_OUT: ['TRANSFER_OUT', 'TRANSFEROUT', 'TRANSFER OUT', 'OUT', 'SEND'],
};

const REVERSE_TYPE_LOOKUP = (() => {
  const map = new Map();
  for (const [canonical, aliases] of Object.entries(TYPE_ALIASES)) {
    for (const a of aliases) {
      map.set(a.toUpperCase().replace(/\s+/g, '_'), canonical);
      map.set(a.toUpperCase().replace(/\s+/g, ''), canonical);
    }
  }
  return map;
})();

module.exports = { CANONICAL_TYPES, TYPE_ALIASES, REVERSE_TYPE_LOOKUP };
