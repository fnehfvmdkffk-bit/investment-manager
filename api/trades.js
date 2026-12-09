import { authenticated } from '../lib/state-auth.js';
import { updateState } from '../lib/server-state.js';

const accounts = new Set(['연금저축', '연금저축2', 'irp', '퇴직연금']);
const sameTrade = (a, b) => a.account === b.account && a.date === b.date &&
  a.type === b.type && a.product === b.product && Number(a.qty) === b.qty && Number(a.price) === b.price;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!authenticated(req)) return res.status(401).json({ error: 'unauthorized' });
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  const input = req.body || {};
  const trade = { account: input.account, date: input.date, type: '매수',
    product: input.product, qty: Number(input.qty), price: Number(input.price) };
  const date = /^\d{4}-\d{2}-\d{2}$/.test(trade.date || '') &&
    !Number.isNaN(Date.parse(`${trade.date}T00:00:00Z`)) &&
    new Date(`${trade.date}T00:00:00Z`).toISOString().slice(0, 10) === trade.date;
  if (!accounts.has(trade.account) || !date || typeof trade.product !== 'string' ||
      !trade.product.trim() || trade.product.length > 160 ||
      !Number.isFinite(trade.qty) || trade.qty <= 0 ||
      !Number.isFinite(trade.price) || trade.price < 0 ||
      input.type && input.type !== '매수') {
    return res.status(400).json({ error: 'invalid_trade' });
  }
  try {
    const result = await updateState(data => {
      const duplicate = data.trades.find(row => sameTrade(row, trade));
      if (duplicate) return { changed: false, duplicate };
      const next = { ...trade, id: Date.now() * 1000 + Math.floor(Math.random() * 1000) };
      return { changed: true, trade: next, data: { ...data, trades: [...data.trades, next] } };
    });
    return res.status(result.changed ? 201 : 200).json({
      status: result.changed ? 'created' : 'duplicate', trade: result.trade || result.duplicate,
    });
  } catch (error) {
    console.error('trade_registration_failed', error);
    return res.status(error.message === 'state_conflict' ? 409 : 503).json({
      error: error.message === 'state_conflict' ? 'state_conflict' : 'state_unavailable',
    });
  }
}
