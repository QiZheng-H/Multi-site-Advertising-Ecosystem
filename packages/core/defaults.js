/**
 * Local-development defaults only. Every production deployment must inject
 * independent, high-entropy values through the environment (see .env.example).
 */
export const DEV_SITE_KEYS = Object.freeze({
  taobaobao: 'dev-taobaobao-site-key-change-me',
  bilili: 'dev-bilili-site-key-change-me',
  weibobo: 'dev-weibobo-site-key-change-me',
});

export const DEV_EMAIL_HASH_SECRET = 'dev-email-hash-secret-change-me';
export const DEV_REVIEW_CALLBACK_SECRET = 'dev-ads-review-callback-secret-change-me';

/** The three member sites of the ads platform (ads itself is not a member). */
export const SITE_IDS = Object.freeze(['taobaobao', 'bilili', 'weibobo']);
export const MEMBER_IDS = SITE_IDS;
export const MEDIA_SITE_IDS = Object.freeze(['bilili', 'weibobo']);
export const ECOMMERCE_SITE_ID = 'taobaobao';

export const SITE_PORTS = Object.freeze({
  taobaobao: 3001,
  bilili: 3002,
  weibobo: 3003,
});

/** Older modules import this name; the "content sites" are now the three members. */
export const CONTENT_SITE_IDS = SITE_IDS;
export const CONTENT_SITE_PORTS = SITE_PORTS;

export const DEFAULT_MEMBER_BASE_URLS = Object.freeze({
  taobaobao: 'http://127.0.0.1:3001',
  bilili: 'http://127.0.0.1:3002',
  weibobo: 'http://127.0.0.1:3003',
});

export const SITE_LABELS = Object.freeze({
  ads: '知投广告平台',
  taobaobao: '淘宝宝',
  bilili: 'bilili',
  weibobo: '微博博',
});
