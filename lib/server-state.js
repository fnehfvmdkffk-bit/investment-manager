import { BlobPreconditionFailedError, get, put } from '@vercel/blob';
import { createClient } from '@vercel/global-config';

const PATH = 'investment-data.json';
const empty = () => ({ trades: [], dividends: [], prices: {}, capital: {}, codes: {} });
export const tradeFingerprint = row => [row.account, row.date, row.type, row.product, row.qty, row.price].join('\u0000');

async function directTrades() {
  if (!process.env.TRADE_GLOBAL_CONFIG) return [];
  const items = await createClient(process.env.TRADE_GLOBAL_CONFIG).getAll();
  return Object.entries(items).filter(([key]) => key.startsWith('trade_'))
    .map(([, value]) => value)
    .filter(row => row && typeof row === 'object' && Number.isSafeInteger(row.id) &&
      typeof row.account === 'string' && typeof row.date === 'string' &&
      row.type === '매수' && typeof row.product === 'string' &&
      Number.isFinite(row.qty) && row.qty > 0 && Number.isFinite(row.price) && row.price >= 0);
}

export function includeDirectTrades(data, direct) {
  const removed = new Set((data.deletedTradeIds || []).map(String));
  const removedFingerprints = new Set(data.deletedTradeFingerprints || []);
  const trades = data.trades.filter(row => !removed.has(String(row.id)));
  const seen = new Set(trades.map(tradeFingerprint));
  for (const row of direct) {
    const fingerprint = tradeFingerprint(row);
    if (!removed.has(String(row.id)) && !removedFingerprints.has(fingerprint) && !seen.has(fingerprint)) {
      trades.push(row);
      seen.add(fingerprint);
    }
  }
  return { ...data, trades };
}

export async function readState() {
  const [response, direct] = await Promise.all([
    get(PATH, { access: 'private', useCache: false }), directTrades(),
  ]);
  if (!response) return { data: includeDirectTrades(empty(), direct), etag: null };
  if (response.statusCode !== 200) throw new Error('state_read_failed');
  const data = JSON.parse(await new Response(response.stream).text());
  if (!Array.isArray(data.trades) || !Array.isArray(data.dividends)) throw new Error('invalid_state');
  // Private Blob GET returns a weak HTTP ETag (W/"..."). Conditional writes
  // require the corresponding strong ETag, otherwise every write conflicts.
  return { data: includeDirectTrades(data, direct), etag: response.blob.etag?.replace(/^W\//, '') };
}

export async function updateState(change) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data, etag } = await readState();
    const result = change(data);
    if (!result.changed) return { ...result, data };
    const next = { ...result.data, updatedAt: new Date().toISOString() };
    try {
      await put(PATH, JSON.stringify(next), {
        access: 'private', addRandomSuffix: false, contentType: 'application/json',
        ...(etag ? { allowOverwrite: true, ifMatch: etag } : { allowOverwrite: false }),
      });
      return { ...result, data: next };
    } catch (error) {
      if (!(error instanceof BlobPreconditionFailedError) && error?.name !== 'BlobAlreadyExistsError') throw error;
    }
  }
  throw new Error('state_conflict');
}

export function mergeById(existing, incoming, deletedIds = []) {
  const deleted = new Set(deletedIds.map(String));
  const merged = new Map(existing.filter(row => !deleted.has(String(row.id))).map(row => [String(row.id), row]));
  for (const row of incoming) if (!deleted.has(String(row.id))) merged.set(String(row.id), row);
  return [...merged.values()];
}
