import crypto from 'node:crypto';
import '../dividend-estimates-v1.js';
const {normalize:normalizeEstimate,merge:mergeEstimates}=globalThis.DividendEstimates;
import { authenticated } from '../lib/state-auth.js';
import { mergeById, readState, tradeFingerprint, updateState } from '../lib/server-state.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!authenticated(req)) return res.status(401).json({ error: 'unauthorized' });
  const password = process.env.APP_PASSWORD || process.env.app_password;
  const session = crypto.createHmac('sha256', password).update('im-session').digest('hex');
  res.setHeader('Set-Cookie', `im_session=${session}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=7776000`);
  try {
    if (req.method === 'GET') return res.status(200).json((await readState()).data);
    if (req.method === 'PATCH') {
      const incoming = req.body?.dividendEstimates;
      if (!Array.isArray(incoming) || incoming.length > 500) return res.status(400).json({error:'invalid_estimates'});
      const rows = incoming.map(normalizeEstimate);
      if (rows.some(row=>!row||Date.parse(row.checkedAt)>Date.now()+300000)) return res.status(400).json({error:'invalid_estimates'});
      const result = await updateState(data => {
        const prior = Array.isArray(data.dividendEstimates)?data.dividendEstimates:[];
        const merged = mergeEstimates(prior,rows);
        return {changed:JSON.stringify(prior)!==JSON.stringify(merged),data:{...data,dividendEstimates:merged}};
      });
      return res.status(200).json({ok:true,dividendEstimates:result.data.dividendEstimates||[]});
    }
    if (req.method !== 'PUT') return res.status(405).json({ error: 'method_not_allowed' });
    const body = req.body || {};
    if (!Array.isArray(body.trades) || !Array.isArray(body.dividends) ||
        body.trades.length > 10000 || body.dividends.length > 10000 ||
        (body.deletedTradeIds && !Array.isArray(body.deletedTradeIds)) ||
        (body.deletedDividendIds && !Array.isArray(body.deletedDividendIds))) {
      return res.status(400).json({ error: 'invalid_state' });
    }
    const result = await updateState(data => {
      const deletedTradeIds = [...new Set([...(data.deletedTradeIds || []), ...(body.deletedTradeIds || [])].map(String))];
      const deletedDividendIds = [...new Set([...(data.deletedDividendIds || []), ...(body.deletedDividendIds || [])].map(String))];
      const newDeletions = new Set((body.deletedTradeIds || []).map(String));
      const deletedTradeFingerprints = [...new Set([
        ...(data.deletedTradeFingerprints || []),
        ...[...data.trades, ...body.trades].filter(row => newDeletions.has(String(row.id))).map(tradeFingerprint),
      ])];
      return { changed: true, data: {
        ...data, deletedTradeIds, deletedDividendIds, deletedTradeFingerprints,
        trades: mergeById(data.trades, body.trades, deletedTradeIds),
        dividends: mergeById(data.dividends, body.dividends, deletedDividendIds),
        prices: { ...data.prices, ...body.prices },
        capital: { ...data.capital, ...body.capital },
        codes: { ...data.codes, ...body.codes },
      } };
    });
    return res.status(200).json({ ok: true, trades: result.data.trades, dividends: result.data.dividends });
  } catch (error) {
    console.error('state_request_failed', error);
    return res.status(error.message === 'state_conflict' ? 409 : 503).json({
      error: error.message === 'state_conflict' ? 'state_conflict' : 'state_unavailable',
    });
  }
}
