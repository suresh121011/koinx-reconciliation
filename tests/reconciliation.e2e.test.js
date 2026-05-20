const path = require('path');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { createApp } = require('../src/app');
const { connectDB, disconnectDB } = require('../src/config/db');

let mongo;
let app;

const SAMPLES = path.resolve(__dirname, '..', 'samples');

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await connectDB(mongo.getUri());
  app = createApp();
});

afterAll(async () => {
  await disconnectDB();
  if (mongo) await mongo.stop();
});

afterEach(async () => {
  for (const coll of Object.values(mongoose.connection.collections)) {
    await coll.deleteMany({});
  }
});

const REQUIRED_SUMMARY_KEYS = [
  'matched',
  'conflicting',
  'unmatchedUserOnly',
  'unmatchedExchangeOnly',
  'dataQualityIssues',
];

describe('GET /health', () => {
  test('returns ok with db state', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.db).toBe('connected');
  });
});

describe('POST /reconcile (e2e with sample CSVs)', () => {
  test('runs reconciliation and exposes report endpoints', async () => {
    const res = await request(app)
      .post('/reconcile')
      .attach('userFile', path.join(SAMPLES, 'user_transactions.csv'))
      .attach('exchangeFile', path.join(SAMPLES, 'exchange_transactions.csv'));

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(typeof res.body.runId).toBe('string');
    expect(res.body.runId.startsWith('rec_')).toBe(true);
    expect(res.body.status).toBe('COMPLETED');

    for (const k of REQUIRED_SUMMARY_KEYS) {
      expect(typeof res.body.summary[k]).toBe('number');
      expect(res.body.summary[k]).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(res.body.summary[k])).toBe(true);
    }
    expect(res.body.summary.dataQualityIssues).toBeGreaterThan(0);

    const runId = res.body.runId;

    const summary = await request(app).get(`/report/${runId}/summary`);
    expect(summary.status).toBe(200);
    for (const k of REQUIRED_SUMMARY_KEYS) {
      expect(typeof summary.body.summary[k]).toBe('number');
    }

    const full = await request(app).get(`/report/${runId}`);
    expect(full.status).toBe(200);
    expect(Array.isArray(full.body.rows)).toBe(true);
    expect(full.body.rows.length).toBeGreaterThan(0);
    for (const row of full.body.rows) {
      expect(row).toHaveProperty('category');
      expect(row).toHaveProperty('reason');
      expect(row).toHaveProperty('comparison');
    }

    const unmatched = await request(app).get(`/report/${runId}/unmatched`);
    expect(unmatched.status).toBe(200);
    expect(Array.isArray(unmatched.body.unmatchedUserOnly)).toBe(true);
    expect(Array.isArray(unmatched.body.unmatchedExchangeOnly)).toBe(true);
    const reasons = [...unmatched.body.unmatchedUserOnly, ...unmatched.body.unmatchedExchangeOnly]
      .map((r) => r.reason)
      .join(' | ');
    expect(reasons.toLowerCase()).toMatch(/invalid (user|exchange) row/);

    const csv = await request(app).get(`/report/${runId}?format=csv`);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text.length).toBeGreaterThan(0);
    expect(csv.text.split('\n')[0]).toContain('category');
  });

  test('400 when files are missing', async () => {
    const res = await request(app).post('/reconcile');
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });
});
