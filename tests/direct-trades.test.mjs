import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { includeDirectTrades, mergeById, tradeFingerprint } from '../lib/server-state.js';

const source = readFileSync(new URL('../api/trades.js', import.meta.url), 'utf8')
  .replace(/^import .*;\n/gm, '').replace('export default async function handler', 'async function handler');

function route(initial, authorized = true) {
  let data = structuredClone(initial);
  let writes = 0;
  const context = vm.createContext({
    authenticated: () => authorized,
    updateState: async change => {
      const result = change(data);
      if (result.changed) { data = result.data; writes++; }
      return result;
    },
    console,
  });
  vm.runInContext(source, context);
  return {
    request: async body => {
      const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; } };
      await context.handler({ method: 'POST', body, headers: {} }, res);
      return res;
    },
    state: () => data,
    writes: () => writes,
  };
}

const existing = { id: 101, account: '연금저축', date: '2026-12-03', type: '매수', product: 'ETF', qty: 4, price: 10750 };

test('direct registration preserves the full state and refuses the same fill twice', async () => {
  const original = { trades: [existing], dividends: [{ id: 7, unit: 30 }], prices: { ETF: 100 }, capital: { '연금저축': 18000000 }, codes: { ETF: '123456' } };
  const r = route(original);
  const input = { account: '연금저축2', date: '2026-12-09', product: 'ETF2', qty: 2, price: 5000 };
  assert.equal((await r.request(input)).code, 201);
  assert.equal((await r.request(input)).body.status, 'duplicate');
  assert.equal(r.writes(), 1);
  assert.equal(r.state().trades.length, 2);
  assert.deepEqual(r.state().dividends, original.dividends);
  assert.deepEqual(r.state().capital, original.capital);
});

test('stale app state merges direct trades and cannot restore a deleted trade', () => {
  const direct = { ...existing, id: 102 };
  const result = mergeById([existing, direct], [existing], [existing.id]);
  assert.deepEqual(result, [direct]);
  assert.deepEqual(mergeById(result, [existing], [existing.id]), [direct]);
});

test('Global Config trade appears once and an explicit cancellation stays hidden', () => {
  const direct = { ...existing, id: 202, product: 'ETF2' };
  const state = { trades: [existing], dividends: [], deletedTradeIds: [] };
  assert.deepEqual(includeDirectTrades(state, [direct, direct]).trades, [existing, direct]);
  assert.deepEqual(includeDirectTrades({ ...state, trades: [existing, direct] }, [direct]).trades, [existing, direct]);
  assert.deepEqual(includeDirectTrades({ ...state, deletedTradeIds: [202] }, [direct]).trades, [existing]);
  assert.deepEqual(includeDirectTrades({ ...state, deletedTradeFingerprints: [tradeFingerprint(direct)] }, [{ ...direct, id: 303 }]).trades, [existing]);
});

test('a stale UI save keeps a direct trade and persists explicit deletion tombstones', async () => {
  const stateSource = readFileSync(new URL('../api/state.js', import.meta.url), 'utf8')
    .replace(/^import .*;\n/gm, '').replace('export default async function handler', 'async function handler');
  let state = { trades: [existing, { ...existing, id: 202, product: 'ETF2' }],
    dividends: [{ id: 1, product: 'DIV' }], prices: { ETF: 100 }, capital: {}, codes: {} };
  const context = vm.createContext({
    crypto, process: { env: { APP_PASSWORD: 'test' } }, console,
    authenticated: () => true, mergeById, tradeFingerprint,
    updateState: async change => { const result = change(state); state = result.data; return { data: state }; },
  });
  vm.runInContext(stateSource, context);
  const save = async body => {
    const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; } };
    await context.handler({ method: 'PUT', body, headers: {} }, res);
    return res;
  };
  const stale = { trades: [existing], dividends: [{ id: 1, product: 'DIV' }],
    prices: { ETF: 101 }, capital: {}, codes: {} };
  assert.equal((await save(stale)).code, 200);
  assert.equal(state.trades.length, 2);
  assert.equal((await save({ ...stale, trades: [], deletedTradeIds: [101] })).code, 200);
  assert.deepEqual(state.trades.map(t => t.id), [202]);
  await save(stale);
  assert.deepEqual(state.trades.map(t => t.id), [202]);
  assert.equal(state.prices.ETF, 101);
});

test('invalid or unauthenticated direct trade does not write', async () => {
  const r = route({ trades: [existing] });
  assert.equal((await r.request({ account: '연금저축', date: '2026-02-30', product: 'ETF', qty: 1, price: 10 })).code, 400);
  assert.equal(r.writes(), 0);
  assert.equal((await route({ trades: [] }, false).request(existing)).code, 401);
});
