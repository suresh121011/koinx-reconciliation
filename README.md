# KOINX Transaction Reconciliation Engine

A production-grade backend service that reconciles crypto-account transactions between a **user-side** CSV (what the user thinks happened) and an **exchange-side** CSV (what the exchange thinks happened). The service ingests both files, persists every row (including malformed ones with reasons), normalizes assets and types, matches transactions using a two-phase + conflict-detection strategy, and exposes REST APIs to trigger runs and fetch structured reports.

---

## Table of contents

1. [Problem](#1-problem)
2. [Tech stack](#2-tech-stack)
3. [Folder structure](#3-folder-structure)
4. [Setup](#4-setup)
5. [Environment variables](#5-environment-variables)
6. [API documentation](#6-api-documentation)
7. [Matching algorithm](#7-matching-algorithm)
8. [Data quality handling](#8-data-quality-handling)
9. [Report format](#9-report-format)
10. [Example curl commands](#10-example-curl-commands)
11. [Tests](#11-tests)
12. [Assumptions](#12-assumptions)
13. [Future improvements](#13-future-improvements)

---

## 1. Problem

We have two CSVs covering the same crypto account:

- `user_transactions.csv` — what the user recorded
- `exchange_transactions.csv` — what the exchange recorded

They are supposed to describe the same activity but rarely match perfectly. Rows can have timestamp drift, small quantity rounding, missing fields, malformed timestamps, duplicate transaction IDs, asset spelled in multiple ways (`bitcoin` / `BTC` / `XBT`), and one side's `TRANSFER_OUT` matched by the other side's `TRANSFER_IN`.

The engine must (a) **never silently drop a bad row**, (b) **flag** invalid rows with structured reasons, (c) **match** good rows across the two sources using configurable tolerances, and (d) **report** every record in one of four buckets: `MATCHED`, `CONFLICTING`, `UNMATCHED_USER_ONLY`, `UNMATCHED_EXCHANGE_ONLY`.

## 2. Tech stack

- **Node.js 18+**, **Express 4**
- **MongoDB** via **Mongoose 8**
- **Multer** (file upload), **`@fast-csv/parse`** (streaming CSV)
- **zod** (validation), **pino** + **pino-http** (logging)
- **json2csv** (CSV report export)
- **Jest**, **supertest**, **mongodb-memory-server** (tests)

## 3. Folder structure

```
koinx-reconciliation/
├── src/
│   ├── app.js                       # Express wiring
│   ├── server.js                    # Bootstrap (connect Mongo, listen)
│   ├── config/
│   │   ├── db.js                    # Mongoose connect / disconnect
│   │   └── reconciliation.config.js # Env tolerances + per-request overrides (zod)
│   ├── models/
│   │   ├── reconciliationRun.model.js
│   │   ├── transaction.model.js
│   │   └── reconciliationResult.model.js
│   ├── routes/reconciliation.routes.js
│   ├── controllers/reconciliation.controller.js
│   ├── services/
│   │   ├── ingestion.service.js     # Streaming parse + bulk insert + dup-id sweep
│   │   ├── normalization.service.js
│   │   ├── validation.service.js
│   │   ├── matching.service.js      # Phases A → B → C
│   │   └── report.service.js
│   ├── constants/
│   │   ├── assetAliases.js
│   │   ├── columnAliases.js
│   │   └── typeMappings.js
│   ├── middlewares/
│   │   ├── error.middleware.js
│   │   └── upload.middleware.js
│   └── utils/{logger,asyncHandler,ApiError,ApiResponse,csv.util}.js
├── tests/
│   ├── normalization.test.js
│   ├── validation.test.js
│   ├── matching.test.js
│   └── reconciliation.e2e.test.js
├── samples/                         # Provided sample CSVs (committed)
├── uploads/                         # Multer temp dest (gitignored, auto-cleaned)
├── reports/                         # CSV exports (gitignored)
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

## 4. Setup

```bash
# from repo root
cd koinx-reconciliation
npm install
cp .env.example .env

# start a local MongoDB (any of these):
#   - install MongoDB Community and run `mongod`
#   - or: docker run -d -p 27017:27017 --name koinx-mongo mongo:7

npm run dev       # auto-reload via nodemon
# or
npm start         # production-style start
```

Service binds to `http://localhost:8000` by default. Quick sanity check:

```bash
curl http://localhost:8000/health
# { "success": true, "status": "ok", "db": "connected" }
```

## 5. Environment variables

| Var | Default | Description |
|---|---|---|
| `PORT` | `8000` | HTTP listen port |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/koinx_reconciliation` | Mongo connection string |
| `TIMESTAMP_TOLERANCE_SECONDS` | `300` | Max timestamp drift for a MATCH |
| `QUANTITY_TOLERANCE_PCT` | `0.01` | Max quantity drift (percent) for a MATCH |
| `LOG_LEVEL` | `info` | pino log level |
| `NODE_ENV` | `development` | Switches pino to pretty-print in dev |

Both tolerances are also overridable **per request** via `POST /reconcile` form fields — see API docs below.

## 6. API documentation

### `GET /health`
Liveness check. Returns `{ status: 'ok', db: 'connected'|'disconnected'|... }`.

### `POST /reconcile`
Triggers a reconciliation run. **Content-Type:** `multipart/form-data`.

Fields:

| Field | Type | Required | Description |
|---|---|---|---|
| `userFile` | file | yes | The user-side CSV |
| `exchangeFile` | file | yes | The exchange-side CSV |
| `timestampToleranceSeconds` | number | no | Override env default for this run |
| `quantityTolerancePct` | number | no | Override env default for this run |

Response (200):

```json
{
  "success": true,
  "runId": "rec_4f0e1c8a9b2d3e7a",
  "status": "COMPLETED",
  "summary": {
    "matched": 19,
    "conflicting": 1,
    "unmatchedUserOnly": 5,
    "unmatchedExchangeOnly": 2,
    "dataQualityIssues": 4
  }
}
```

### `GET /report/:runId`
Returns the full report. Add `?format=csv` for a CSV download (a snapshot is also written into `reports/report_<runId>.csv`).

### `GET /report/:runId/summary`
Returns only the summary counts.

### `GET /report/:runId/unmatched`
Returns `unmatchedUserOnly` and `unmatchedExchangeOnly` arrays. Invalid rows (malformed/missing fields/duplicate IDs) surface here too with reasons like `"Invalid user row: invalid timestamp"`.

## 7. Matching algorithm

The matching engine runs in three phases, all driven by `timestampToleranceSeconds` and `quantityTolerancePct` from the request or env. Rows flagged invalid during ingestion **skip phases A–B** and fall straight through to `UNMATCHED_*` with a reason describing the issues.

### Type compatibility

- Exact match (`BUY ↔ BUY`, `SELL ↔ SELL`, …) is always compatible.
- Special rule: `TRANSFER_OUT` (user) ↔ `TRANSFER_IN` (exchange) and vice versa.

### Phase A — Transaction ID

If both rows have a non-empty `transactionId`:

- IDs match **and** asset matches **and** type compatible **and** `|tsDiff| ≤ tsTol` **and** `qtyDiffPct ≤ qtyTol` → **MATCHED** with reason "Matched by transaction ID within tolerance".
- IDs match but a check fails → **CONFLICTING** with a specific reason ("…asset differs", "…transaction type differs", "…quantity differs beyond tolerance", "…timestamp differs beyond tolerance", or both).

### Phase B — Proximity match (global one-to-one)

For everything left unmatched (and valid):

1. Build all candidate pairs `(user, exchange)` where `asset matches`, `type compatible`, `|tsDiff| ≤ tsTol`, `qtyDiffPct ≤ qtyTol`.
2. `score = 0.7 * tsDiffSeconds + 0.3 * qtyDiffPct`.
3. Sort pairs ascending by score and greedily assign — skip a pair if either side is already consumed. This avoids an early row "stealing" a candidate that's a near-perfect match for a later row.

### Phase C — Proximity-conflict detection

For rows still unmatched after Phase B, look for "almost-matches":

- Require same asset and compatible type.
- If **only one** of `tsDiff` or `qtyDiffPct` is beyond tolerance, the other side is already a strong proximity signal — always flag as `CONFLICTING`.
- If **both** are beyond tolerance, require *both* to be within a wider conflict window (`2 ×` the configured tolerance) so we don't pair up genuinely unrelated rows.
- Best score wins (one-to-one); both sides marked `CONFLICTING`.
- Reasons:
  - "Likely same transaction by proximity but quantity differs beyond tolerance"
  - "Likely same transaction by proximity but timestamp differs beyond tolerance"
  - "Likely same transaction by proximity but quantity and timestamp exceed tolerance"

### Phase D — Unmatched survivors

Anything still unconsumed becomes `UNMATCHED_USER_ONLY` or `UNMATCHED_EXCHANGE_ONLY`. Invalid rows always land here with reason `Invalid <side> row: <issues>`.

## 8. Data quality handling

Every row from both CSVs is persisted, including invalid ones. Invalid rows get `quality.isValid=false`, a populated `quality.issues[]`, and `matchStatus='INVALID'`. The full set of issue codes:

| Code | Meaning |
|---|---|
| `MISSING_TIMESTAMP` | Field absent or empty |
| `INVALID_TIMESTAMP` | Field present but unparseable (e.g. `"2024-03-09T"`) |
| `MISSING_ASSET` | Asset field absent or empty |
| `MISSING_TYPE` | Type field absent or empty |
| `MISSING_QUANTITY` | Quantity field absent or empty |
| `INVALID_QUANTITY` | Negative or non-numeric quantity |
| `UNKNOWN_TYPE` | Type value doesn't normalize to a canonical type |
| `MALFORMED_ROW` | (reserved) row structurally broken |
| `DUPLICATE_TRANSACTION_ID` | Same `transactionId` appears twice in the same source within the same run |
| `EMPTY_ROW` | Every field blank |

### Duplicate ID handling

After ingestion, a sweep aggregates `transactions` by `(runId, source, normalized.transactionId)`. Any ID with `count > 1` causes **every doc in the group** to be updated:

- `$addToSet` `DUPLICATE_TRANSACTION_ID` into `quality.issues`
- `quality.isValid` → `false`
- `matchStatus` → `INVALID`

These rows then surface in the report as `UNMATCHED_USER_ONLY` / `UNMATCHED_EXCHANGE_ONLY` with reason `"Invalid <side> row: duplicate transaction id …"`.

### Flexible column-name mapping

Ingestion accepts common header variants per canonical field, via `src/constants/columnAliases.js`. Headers are matched case-insensitively with whitespace collapsed to `_`. The **raw row stored in MongoDB keeps the original headers untouched** so reviewers can verify nothing was lost.

| Canonical | Accepted variants |
|---|---|
| `transactionId` | `transaction_id`, `transactionId`, `tx_id`, `txid`, `id` |
| `timestamp` | `timestamp`, `date`, `datetime`, `created_at`, `time` |
| `asset` | `asset`, `currency`, `coin`, `token`, `symbol` |
| `quantity` | `quantity`, `qty`, `amount`, `volume` |
| `type` | `type`, `transaction_type`, `side`, `operation` |

### Temp file cleanup

Uploaded files in `uploads/` are deleted (`fs.promises.unlink`) in a `finally` block after every `/reconcile` run, regardless of success or failure. Unlink failures are logged at `warn` level but do not affect the API response.

## 9. Report format

Each row of `GET /report/:runId` and the CSV export contains:

- `category`, `reason`
- `userRowNumber`, `exchangeRowNumber`
- `userTransactionId`, `exchangeTransactionId`
- `userTimestamp`, `exchangeTimestamp`
- `userAsset`, `exchangeAsset`
- `userType`, `exchangeType`
- `userQuantity`, `exchangeQuantity`
- `comparison.timestampDiffSeconds`, `comparison.quantityDiffPct`, `comparison.assetMatch`, `comparison.typeMatch`
- `userRaw`, `exchangeRaw` (the original CSV row objects)

For unmatched user-only rows the exchange-side fields are `null`; for unmatched exchange-only rows the user-side fields are `null`. CSV exports JSON-stringify `userRaw` / `exchangeRaw` into single cells so the original data is preserved.

## 10. Example curl commands

```bash
# Trigger reconciliation
curl -F "userFile=@samples/user_transactions.csv" \
     -F "exchangeFile=@samples/exchange_transactions.csv" \
     -F "timestampToleranceSeconds=300" \
     -F "quantityTolerancePct=0.01" \
     http://localhost:8000/reconcile

# Loosen tolerance — flips proximity conflicts back to matches
curl -F "userFile=@samples/user_transactions.csv" \
     -F "exchangeFile=@samples/exchange_transactions.csv" \
     -F "quantityTolerancePct=0.05" \
     http://localhost:8000/reconcile

# Full report
curl http://localhost:8000/report/rec_xxxx

# Summary
curl http://localhost:8000/report/rec_xxxx/summary

# Unmatched (with reasons)
curl http://localhost:8000/report/rec_xxxx/unmatched

# CSV export (also written to reports/report_<runId>.csv)
curl "http://localhost:8000/report/rec_xxxx?format=csv" -o report.csv
```

## 11. Tests

```bash
npm test
```

- `normalization.test.js` — asset aliases, type aliases, column aliases, timestamp parsing, negative-quantity rejection.
- `validation.test.js` — issue codes for missing/invalid/unknown fields.
- `matching.test.js` — Phase A (ID-based match + conflict), Phase B (proximity, transfer compatibility, one-to-one greedy), Phase C (proximity conflicts + tolerance-override flip), and unmatched/invalid pass-through.
- `reconciliation.e2e.test.js` — boots an in-memory MongoDB, posts the sample CSVs, asserts response **structure** (keys, types, lower-bound `dataQualityIssues > 0`) — never hardcodes magnitude counts.

## 12. Assumptions

- **Quantity is an absolute, non-negative number.** Direction (in/out, buy/sell) is encoded in `type` — so a negative quantity is treated as a **data error** (`INVALID_QUANTITY`) rather than a sign-bearing amount.
- All timestamps are ISO 8601. Anything `new Date(value)` can't parse is `INVALID_TIMESTAMP`.
- Asset symbols are case-insensitive. Unknown symbols (not in `assetAliases`) pass through as their uppercased form — they're still usable for matching as long as both sides agree.
- "Same transaction ID" means the **exact same** normalized string after trimming. We do **not** attempt to match across the `USR-*` ↔ `EXC-*` prefix gap; Phase A only fires when both sides record the same client/exchange order id (e.g., venues that echo back the client ID).
- `score = 0.7 * tsDiff + 0.3 * qtyDiffPct` — timestamp drift is weighted higher because two trades at the same price-tick with seconds of drift are far more likely to be the same trade than two trades at the same second with materially different sizes.
- The conflict-window multiplier is fixed at `2×` the configured tolerance. Wider gaps than that we treat as genuinely unrelated.
- Reconciliation is run **synchronously** inside the `/reconcile` request. The dataset is small for this assignment.

## 13. Future improvements

- **Background-job worker** (BullMQ / Redis) so `/reconcile` can return `runId` immediately and the long work happens off the request thread.
- **Persisting raw uploads** under an `archive/` directory keyed by `runId` for audit replay, instead of unlinking them.
- **Stream-based matching** for very large files (chunk by asset / time window) to bound memory.
- **Fuzzy asset matching** (Levenshtein) for unknown tickers, behind a flag.
- **AuthN/Z and rate limiting** before exposing publicly.
- **Webhooks / SSE** to notify clients when a long run finishes.
- **Idempotency keys** on `/reconcile` so duplicate uploads of the same file pair return the prior `runId`.
