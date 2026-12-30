// One best-effort visit per document. No cookie, persistent ID or geolocation lookup.
(function () {
  const siteOrigin = 'https://interactive-earth-3d.netlify.app';
  if (window.location.origin !== siteOrigin || window.location.pathname !== '/' ||
      navigator.globalPrivacyControl === true ||
      [navigator.doNotTrack, window.doNotTrack].some(value => value === '1' || value === 'yes')) return;

  function deviceType(ua) {
    if (/(tablet|ipad|playbook|silk)|(android(?!.*mobi))/i.test(ua)) return 'tablet';
    return /mobile|android|iphone|ipod|blackberry|iemobile|opera mini|windows phone|webos/i.test(ua) ? 'mobile' : 'desktop';
  }

  function referralOrigin(value) {
    try {
      const url = new URL(value);
      return ['https:', 'http:'].includes(url.protocol) &&
        url.origin !== siteOrigin && url.origin.length <= 255 ? url.origin : null;
    } catch {
      return null;
    }
  }

  try {
    fetch('/api/metrics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        page: '/',
        sessionId: crypto.randomUUID(),
        deviceType: deviceType(navigator.userAgent || ''),
        referrer: referralOrigin(document.referrer)
      }),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      keepalive: true
    }).catch(() => {});
  } catch {
    // An analytics failure must not affect the globe.
  }
})();
