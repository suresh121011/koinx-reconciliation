const { CANONICAL_TYPES } = require('../constants/typeMappings');
const {
  normalizeRow,
  isRowEmpty,
  normalizeTimestamp,
  normalizeQuantity,
} = require('./normalization.service');
const { pickField } = require('../constants/columnAliases');

const ISSUE = {
  MISSING_TIMESTAMP: 'MISSING_TIMESTAMP',
  INVALID_TIMESTAMP: 'INVALID_TIMESTAMP',
  MISSING_ASSET: 'MISSING_ASSET',
  MISSING_TYPE: 'MISSING_TYPE',
  MISSING_QUANTITY: 'MISSING_QUANTITY',
  INVALID_QUANTITY: 'INVALID_QUANTITY',
  UNKNOWN_TYPE: 'UNKNOWN_TYPE',
  MALFORMED_ROW: 'MALFORMED_ROW',
  DUPLICATE_TRANSACTION_ID: 'DUPLICATE_TRANSACTION_ID',
  EMPTY_ROW: 'EMPTY_ROW',
};

function validateRow(rawRow) {
  const issues = [];
  if (isRowEmpty(rawRow)) {
    return { normalized: normalizeRow(rawRow || {}), issues: [ISSUE.EMPTY_ROW], isValid: false };
  }

  const normalized = normalizeRow(rawRow);

  const rawTimestamp = pickField(rawRow, 'timestamp');
  if (rawTimestamp === undefined || rawTimestamp === null || String(rawTimestamp).trim() === '') {
    issues.push(ISSUE.MISSING_TIMESTAMP);
  } else if (normalized.timestamp === null) {
    issues.push(ISSUE.INVALID_TIMESTAMP);
  }

  if (!normalized.asset) issues.push(ISSUE.MISSING_ASSET);

  const rawType = pickField(rawRow, 'type');
  if (rawType === undefined || rawType === null || String(rawType).trim() === '') {
    issues.push(ISSUE.MISSING_TYPE);
  } else if (!CANONICAL_TYPES.includes(normalized.type)) {
    issues.push(ISSUE.UNKNOWN_TYPE);
  }

  const rawQuantity = pickField(rawRow, 'quantity');
  if (rawQuantity === undefined || rawQuantity === null || String(rawQuantity).trim() === '') {
    issues.push(ISSUE.MISSING_QUANTITY);
  } else if (normalized.quantity === null) {
    issues.push(ISSUE.INVALID_QUANTITY);
  }

  return { normalized, issues, isValid: issues.length === 0 };
}

module.exports = { validateRow, ISSUE };
