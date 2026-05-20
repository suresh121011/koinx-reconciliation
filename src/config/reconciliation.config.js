const { z } = require('zod');

const overrideSchema = z
  .object({
    timestampToleranceSeconds: z.coerce.number().int().nonnegative().optional(),
    quantityTolerancePct: z.coerce.number().nonnegative().optional(),
  })
  .strict();

function envDefaults() {
  const ts = Number(process.env.TIMESTAMP_TOLERANCE_SECONDS);
  const qty = Number(process.env.QUANTITY_TOLERANCE_PCT);
  return {
    timestampToleranceSeconds: Number.isFinite(ts) && ts >= 0 ? ts : 300,
    quantityTolerancePct: Number.isFinite(qty) && qty >= 0 ? qty : 0.01,
  };
}

function resolveConfig(rawOverrides = {}) {
  const cleaned = {};
  for (const k of ['timestampToleranceSeconds', 'quantityTolerancePct']) {
    if (rawOverrides[k] !== undefined && rawOverrides[k] !== null && rawOverrides[k] !== '') {
      cleaned[k] = rawOverrides[k];
    }
  }
  const parsed = overrideSchema.parse(cleaned);
  return { ...envDefaults(), ...parsed };
}

module.exports = { resolveConfig, envDefaults };
