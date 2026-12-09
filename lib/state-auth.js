import crypto from 'node:crypto';

export function authenticated(req) {
  const password = process.env.APP_PASSWORD || process.env.app_password || '';
  const match = String(req.headers.cookie || '').match(/(?:^|;\s*)im_session=([^;]+)/);
  if (!password || !match) return false;
  const expected = crypto.createHmac('sha256', password).update('im-session').digest('hex');
  const actual = Buffer.from(match[1]);
  const valid = Buffer.from(expected);
  return actual.length === valid.length && crypto.timingSafeEqual(actual, valid);
}
