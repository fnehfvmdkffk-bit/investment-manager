import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const save = html.slice(html.indexOf('function saveServerState(){'), html.indexOf('\nfunction showLogin(){'));

test('a failed save retains a deletion and retries without restoring the wrong account', async () => {
  const storage = new Map();
  const old = { id: 1, account: '퇴직연금', date: '2026-12-03', type: '매수', product: 'ETF', qty: 5, price: 8505 };
  const corrected = { ...old, id: 2, account: 'irp' };
  let requests = 0;
  const status = { textContent: '', classList: { add() {}, remove() {} }, addEventListener() {} };
  const context = vm.createContext({
    TRADES: [], USER_DIVS: [], PRICES: {}, CAPITAL: {}, MANUAL_CODES: {},
    PENDING_SYNC_KEY: 'pending', STORE_KEY: 'trades', DIV_STORE_KEY: 'dividends',
    PRICE_STORE_KEY: 'prices', CAPITAL_STORE_KEY: 'capital',
    pendingTradeDeletions: new Set([1]), pendingDividendDeletions: new Set(),
    syncQueue: Promise.resolve(), syncRevision: 0,
    localStorage: {
      setItem: (key, value) => storage.set(key, value),
      getItem: key => storage.get(key) ?? null,
      removeItem: key => storage.delete(key),
    },
    document: { getElementById: () => status },
    fetch: async (_url, options) => {
      requests++;
      assert.deepEqual(JSON.parse(options.body).deletedTradeIds, [1]);
      if (requests === 1) return { ok: false, status: 409 };
      return { ok: true, json: async () => ({ trades: [corrected], dividends: [] }) };
    },
    setTimeout() {}, render() {}, showLogin() {},
  });
  vm.runInContext(save, context);
  await context.saveServerState();
  assert.match(status.textContent, /동기화 실패/);
  assert.ok(storage.has('pending'));
  assert.deepEqual(JSON.parse(storage.get('trades')), []);
  await context.saveServerState();
  assert.equal(status.textContent, '동기화됨');
  assert.equal(storage.has('pending'), false);
  assert.deepEqual(JSON.parse(storage.get('trades')), [corrected]);
});
