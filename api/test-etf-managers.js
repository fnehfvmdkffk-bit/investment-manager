// Read-only connectivity check for the RISE official notice listings.
import { discoverNotices } from '../lib/dividend-sources.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' });
  const urls = [
    'https://kbam.co.kr/support/notice/category/1',
    'https://kbam.co.kr/support/notice',
    'https://www.kbam.co.kr/support/notice',
    'https://www.riseetf.co.kr/cust/notice?page=1&searchText=%EB%B6%84%EB%B0%B0%EA%B8%88',
  ];
  const results = await Promise.all(urls.map(async url => {
    const started = Date.now();
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': 'text/html', 'Accept-Language': 'ko-KR,ko;q=0.9' },
        signal: AbortSignal.timeout(7000),
      });
      const html = await response.text();
      return { url, status: response.status, ms: Date.now() - started, bytes: html.length,
        noticeIds: discoverNotices(html, 'RISE'), title: html.match(/<title[^>]*>([^<]*)/i)?.[1] || '' };
    } catch (error) {
      return { url, ms: Date.now() - started, error: String(error.message || error) };
    }
  }));
  return res.status(200).json({ mode: 'read-only', results });
}
