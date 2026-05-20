const { REVERSE_ASSET_LOOKUP } = require('../constants/assetAliases');
const { REVERSE_TYPE_LOOKUP, CANONICAL_TYPES } = require('../constants/typeMappings');
const { pickField } = require('../constants/columnAliases');

function normalizeAsset(raw) {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim();
  if (!cleaned) return null;
  const upper = cleaned.toUpperCase();
  return REVERSE_ASSET_LOOKUP.get(upper) || upper;
}

function normalizeType(raw) {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim();
  if (!cleaned) return null;
  const key = cleaned.toUpperCase().replace(/\s+/g, '_');
  const mapped = REVERSE_TYPE_LOOKUP.get(key) || REVERSE_TYPE_LOOKUP.get(key.replace(/_/g, ''));
  if (mapped) return mapped;
  return CANONICAL_TYPES.includes(key) ? key : key;
}

function isKnownType(value) {
  if (!value) return false;
  return CANONICAL_TYPES.includes(value);
}

function normalizeTimestamp(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

function normalizeQuantity(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  if (n < 0) return null;
  return n;
}

function normalizeTransactionId(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  return s || null;
}

function normalizeRow(rawRow) {
  return {
    transactionId: normalizeTransactionId(pickField(rawRow, 'transactionId')),
    timestamp: normalizeTimestamp(pickField(rawRow, 'timestamp')),
    asset: normalizeAsset(pickField(rawRow, 'asset')),
    quantity: normalizeQuantity(pickField(rawRow, 'quantity')),
    type: normalizeType(pickField(rawRow, 'type')),
  };
}

function isRowEmpty(rawRow) {
  if (!rawRow || typeof rawRow !== 'object') return true;
  return Object.values(rawRow).every((v) => v === null || v === undefined || String(v).trim() === '');
}

module.exports = {
  normalizeAsset,
  normalizeType,
  normalizeTimestamp,
  normalizeQuantity,
  normalizeTransactionId,
  normalizeRow,
  isRowEmpty,
  isKnownType,
};
