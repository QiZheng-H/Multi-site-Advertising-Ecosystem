import type { ContentSite, Context } from './format';
import type { ContentSummary, SiteInfo, Topic } from '../types';

export const CONTENT_SITES: ContentSite[] = ['taobaobao', 'bilili', 'weibobo'];
export const ALL_CONTEXTS: Context[] = ['taobaobao', 'bilili', 'weibobo', 'admin'];

function trimOrigin(value: string): string {
  return value.replace(/\/+$/, '');
}

/** Production builds inject the four public origins; local defaults match ports 3000–3003. */
export const SITE_ORIGINS: Record<ContentSite, string> = {
  taobaobao: trimOrigin(import.meta.env.VITE_TAOBAOBAO_ORIGIN || 'http://127.0.0.1:3001'),
  bilili: trimOrigin(import.meta.env.VITE_BILILI_ORIGIN || 'http://127.0.0.1:3002'),
  weibobo: trimOrigin(import.meta.env.VITE_WEIBOBO_ORIGIN || 'http://127.0.0.1:3003'),
};

export const ADS_ORIGIN = trimOrigin(import.meta.env.VITE_ADS_ORIGIN || 'http://127.0.0.1:3000');

export function siteHomeUrl(site: ContentSite): string {
  return `${SITE_ORIGINS[site]}/`;
}

export function adsUrl(path = '/'): string {
  return `${ADS_ORIGIN}${path.startsWith('/') ? path : `/${path}`}`;
}

export interface SiteThemeConfig {
  id: ContentSite;
  name: string;
  fullName: string;
  tagline: string;
  navLabel: string;
  themeClass: string;
  loginPath: string;
  homePath: string;
  contentLabel: string;
  libraryLabel: string;
  readerNoun: string;
  contentRoute: (content: Pick<ContentSummary, 'id'>) => string;
  topicRoute: (topicId: string) => string;
  memberRoute: string;
}

export const SITE_CONFIG: Record<ContentSite, SiteThemeConfig> = {
  taobaobao: {
    id: 'taobaobao',
    name: '淘宝宝',
    fullName: '淘宝宝 · 电商',
    tagline: '把喜欢的商品，带进生活',
    navLabel: '商品主题',
    themeClass: 'theme-taobaobao',
    loginPath: '/login',
    homePath: '/',
    contentLabel: '商品',
    libraryLabel: '商家后台',
    readerNoun: '会员',
    contentRoute: (content) => `/products/${content.id}`,
    topicRoute: (topicId) => `/topic/${topicId}`,
    memberRoute: '/merchant',
  },
  bilili: {
    id: 'bilili',
    name: 'bilili',
    fullName: 'bilili · 视频',
    tagline: '刷到有趣，也看见所需',
    navLabel: '视频分类',
    themeClass: 'theme-bilili',
    loginPath: '/login',
    homePath: '/',
    contentLabel: '视频',
    libraryLabel: '我的观看',
    readerNoun: '观众',
    contentRoute: (content) => `/video/${content.id}`,
    topicRoute: (topicId) => `/topic/${topicId}`,
    memberRoute: '/',
  },
  weibobo: {
    id: 'weibobo',
    name: '微博博',
    fullName: '微博博 · 图文',
    tagline: '此刻发生，值得一刷',
    navLabel: '图文频道',
    themeClass: 'theme-weibobo',
    loginPath: '/login',
    homePath: '/',
    contentLabel: '图文',
    libraryLabel: '我的收藏',
    readerNoun: '读者',
    contentRoute: (content) => `/post/${content.id}`,
    topicRoute: (topicId) => `/topic/${topicId}`,
    memberRoute: '/',
  },
};

export const TOPIC_LABELS: Record<string, string> = {
  finance: '财经商业',
  tech: '科技数码',
  travel: '旅行摄影',
  culture: '人文艺术',
  sports: '运动户外',
  food: '生活美食',
};

export const TOPIC_DESCRIPTIONS: Record<string, string> = {
  finance: '看懂钱、公司与市场如何运转',
  tech: '理解正在改变生活的技术与产品',
  travel: '用脚步和镜头重新认识世界',
  culture: '在文字、艺术与历史里安顿自己',
  sports: '训练身体，也走向更远的山野',
  food: '从一日三餐里发现生活的分寸',
};

export const TOPIC_ORDER = ['finance', 'tech', 'travel', 'culture', 'sports', 'food'];

export const ROLE_LABELS: Record<string, string> = {
  reader: '用户',
  merchant: '电商商家',
  advertiser: '电商广告会员（只读）',
  publisher: '广告位提供者',
  admin: '系统管理员',
};

export const EFFECTIVE_STATUS_LABELS: Record<string, string> = {
  DRAFT: '草稿',
  PENDING_REVIEW: '待审核',
  APPROVED: '已通过',
  REJECTED: '已驳回',
  PAUSED: '已暂停',
  SCHEDULED: '待开始',
  ACTIVE: '投放中',
  ENDED: '已结束',
};

export const REVIEW_STATUS_LABELS: Record<string, string> = {
  DRAFT: '草稿',
  PENDING_REVIEW: '待审核',
  APPROVED: '已通过',
  REJECTED: '已驳回',
};

export function topicLabel(topicId: string, topics?: Topic[]): string {
  return topics?.find((topic) => topic.id === topicId)?.label || TOPIC_LABELS[topicId] || topicId;
}

export function siteInfoLabel(siteId: string, sites?: SiteInfo[]): string {
  return sites?.find((site) => site.id === siteId)?.name || SITE_CONFIG[siteId as ContentSite]?.name || siteId;
}

export function siteTypeLabel(siteId: string): string {
  return SITE_CONFIG[siteId as ContentSite]?.contentLabel || '内容';
}

/** Reader accounts shown in the member-site login hint panel. */
export const DEMO_READERS = [
  { username: 'xiaolin', email: 'xiaolin@zhitou.test', displayName: '小林', roleLabel: '用户', description: '演示跨站读者：同一邮箱映射同一 uid' },
  { username: 'xiaozhou', email: 'xiaozhou@zhitou.test', displayName: '小周', roleLabel: '用户', description: '可用来对比另一位会员' },
  { username: 'xiaobai', email: 'xiaobai@zhitou.test', displayName: '小白', roleLabel: '用户', description: '尚未浏览商品，广告走页面主题兜底' },
];

export const DEMO_MERCHANT = {
  username: 'merchant',
  email: 'merchant@taobaobao.test',
  displayName: '淘宝宝商家',
  password: 'demo123',
  roleLabel: '电商商家',
  description: '电商商家 · 管理商品并提交商品推广',
};

export const DEMO_SHOP_ADMIN = {
  username: 'shopadmin',
  email: 'admin@taobaobao.test',
  displayName: '淘宝宝管理员',
  password: 'admin123',
  roleLabel: '电商管理员',
  description: '电商管理员 · 账号管理与商品治理',
};

export const DEMO_BACKOFFICE = [
  { username: 'admin', email: 'admin@zhitou.test', password: 'admin123', role: 'admin', label: '系统管理员', note: '会员、审核、兴趣档案、全局报表' },
  { username: 'advertiser', email: 'advertiser@zhitou.test', password: 'demo123', role: 'advertiser', label: '淘宝宝电商会员 · 只读', note: '只读查看淘宝宝统一推送的计划与报表；广告创建、修改和送审在淘宝宝商家后台完成' },
  { username: 'publisher_bilili', email: 'publisher_bilili@zhitou.test', password: 'demo123', role: 'publisher', label: '广告位提供者 · bilili', note: 'bilili 广告位与报表' },
  { username: 'publisher_weibobo', email: 'publisher_weibobo@zhitou.test', password: 'demo123', role: 'publisher', label: '广告位提供者 · 微博博', note: '微博博 广告位与报表' },
];

export function contentKindLabel(type: string): string {
  return type === 'video' ? '视频' : type === 'post' ? '图文' : type === 'product' ? '商品' : '内容';
}

export function prettyContentType(type: string): string {
  return type === 'video' ? '观看' : type === 'post' ? '阅读' : '查看';
}

export type { ContentType } from './format';
