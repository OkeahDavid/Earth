const SITE_ORIGINS = new Set(['https://interactive-earth-3d.netlify.app']);
const TRACK_URL = 'https://metrics-hub.netlify.app/api/track';
const MAX_PAYLOAD_LENGTH = 1024;
const DEVICES = new Set(['mobile', 'tablet', 'desktop']);
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function referralOrigin(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) &&
      !SITE_ORIGINS.has(url.origin) && url.origin.length <= 255 ? url.origin : null;
  } catch {
    return null;
  }
}

const reply = status => new Response(null, {status, headers: {'Cache-Control': 'no-store'}});

export function createMetricsHandler({
  getKey = () => globalThis.Netlify?.env.get('METRICS_HUB_TRACKING_KEY'),
  send = (...args) => fetch(...args)
} = {}) {
  return async (request, context) => {
    if (request.method !== 'POST') return reply(405);
    if (!SITE_ORIGINS.has(request.headers.get('origin')) ||
      (request.headers.has('sec-fetch-site') && request.headers.get('sec-fetch-site') !== 'same-origin')) return reply(403);
    if (request.headers.get('sec-gpc') === '1' || request.headers.get('dnt') === '1') return reply(204);
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return reply(415);
    if (Number(request.headers.get('content-length')) > MAX_PAYLOAD_LENGTH) return reply(413);

    let data;
    try {
      const body = await request.text();
      if (body.length > MAX_PAYLOAD_LENGTH) return reply(413);
      data = JSON.parse(body);
    } catch {
      return reply(400);
    }
    if (!data || data.page !== '/' || typeof data.sessionId !== 'string' ||
      !SESSION_ID.test(data.sessionId) || !DEVICES.has(data.deviceType)) return reply(400);

    const key = getKey();
    if (!key) return reply(503);

    // Keep country-level reporting, without sending IP, city, region, full UA, or query strings.
    const countryName = context?.geo?.country?.name;
    const country = typeof countryName === 'string' && countryName.length <= 80 ? countryName : null;

    try {
      const upstream = await send(TRACK_URL, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          projectApiKey: key,
          page: '/',
          sessionId: data.sessionId,
          deviceType: data.deviceType,
          referrer: typeof data.referrer === 'string' ? referralOrigin(data.referrer) : null,
          country
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(6000)
      });
      return reply(upstream.ok ? 204 : 502);
    } catch {
      return reply(502);
    }
  };
}

export default createMetricsHandler();
export const config = {path: '/api/metrics'};
