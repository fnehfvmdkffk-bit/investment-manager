import { createClient } from '@vercel/global-config';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' });
  if (!process.env.TRADE_GLOBAL_CONFIG) return res.status(503).json({ connected: false });
  try {
    const value = await createClient(process.env.TRADE_GLOBAL_CONFIG).get('connection_check');
    return res.status(value === 'ready' ? 200 : 503).json({ connected: value === 'ready' });
  } catch (error) {
    console.error('trade_connection_failed', error);
    return res.status(503).json({ connected: false });
  }
}
