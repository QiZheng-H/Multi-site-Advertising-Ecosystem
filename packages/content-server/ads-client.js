import { ApiError } from '../core/errors.js';

function withQuery(path, query) {
  if (!query) return path;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `${path}?${text}` : path;
}

/**
 * Server-to-server client for the ads authority. The site key is read from
 * server configuration and is never included in a browser response or log.
 */
export function createAdsClient({ config }) {
  async function request(method, path, { body, query, timeoutMs = config.adsRequestTimeoutMs || 3000 } = {}) {
    const url = `${config.adsBaseUrl}${withQuery(path, query)}`;
    let response;
    try {
      response = await fetch(url, {
        method,
        headers: {
          Accept: 'application/json',
          'X-Site-Id': config.siteId,
          'X-Site-Key': config.siteKey,
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new ApiError(503, 'ADS_UNAVAILABLE', '广告服务暂时不可用，内容浏览不受影响');
    }
    const text = await response.text();
    let payload = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }
    }
    if (!response.ok) {
      const error = payload?.error || {};
      throw new ApiError(
        response.status,
        error.code || 'ADS_REQUEST_FAILED',
        error.message || `广告服务请求失败（${response.status}）`,
        error.details,
      );
    }
    return payload;
  }

  return {
    request,
    link: (localUserId, email) => request('POST', '/api/identity/link', { body: { localUserId, email } }),
    syncContentRef: (items) => request('POST', '/api/content-ref/sync', { body: { items } }),
    getInterest: (localUserId) => request('GET', '/api/me/interest', { query: { localUserId } }),
    recordProductView: (body) => request('POST', '/api/product-events', { body }),
    syncProduct: (productId, body) =>
      request('PUT', `/api/member/products/${encodeURIComponent(productId)}`, { body }),
    getFavoriteStatus: (localUserId, contentId) =>
      request('GET', '/api/me/favorite-status', { query: { localUserId, contentId } }),
    getFavorites: (localUserId) => request('GET', '/api/me/favorites', { query: { localUserId } }),
    updatePersonalization: (body) => request('PUT', '/api/me/personalization', { body }),
    recordEvent: (body) => request('POST', '/api/events', { body }),
    toggleFavorite: (body) => request('POST', '/api/favorites/toggle', { body }),
    decide: (body) => request('POST', '/api/ads/decide', { body }),
    confirmImpression: (body) => request('POST', '/api/ads/impressions', { body }),
    click: (body) => request('POST', '/api/ads/clicks', { body }),
    feedback: (body) => request('POST', '/api/ads/feedback', { body }),
  };
}
