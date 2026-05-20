const COLUMN_ALIASES = {
  transactionId: ['transaction_id', 'transactionid', 'tx_id', 'txid', 'id'],
  timestamp: ['timestamp', 'date', 'datetime', 'created_at', 'createdat', 'time'],
  asset: ['asset', 'currency', 'coin', 'token', 'symbol'],
  quantity: ['quantity', 'qty', 'amount', 'volume'],
  type: ['type', 'transaction_type', 'transactiontype', 'side', 'operation'],
};

function pickField(row, canonical) {
  if (!row || typeof row !== 'object') return undefined;
  const aliases = COLUMN_ALIASES[canonical] || [];
  for (const key of Object.keys(row)) {
    const norm = String(key).trim().toLowerCase().replace(/\s+/g, '_');
    if (aliases.includes(norm)) return row[key];
  }
  return undefined;
}

module.exports = { COLUMN_ALIASES, pickField };
