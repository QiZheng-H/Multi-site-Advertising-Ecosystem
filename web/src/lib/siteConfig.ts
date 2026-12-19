import type { ContentSite, Context, ContentType } from './format';
import type { ContentSummary, SiteInfo, Topic } from '../types';

export const CONTENT_SITES: ContentSite[] = ['shiyue', 'zhoubao', 'shengyu'];
export const ALL_CONTEXTS: Context[] = ['shiyue', 'zhoubao', 'shengyu', 'admin'];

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
  contentRoute: (content: Pick<ContentSummary, 'id' | 'type'>) => string;
  topicRoute: (topicId: string) => string;
  memberRoute: string;
}

export const SITE_CONFIG: Record<ContentSite, SiteThemeConfig> = {
  shiyue: {
    id: 'shiyue',
    name: '拾页',
    fullName: '拾页 · 图书',
    tagline: '把一本好书，翻到下一章',
    navLabel: '主题书架',
    themeClass: 'theme-shiyue',
    loginPath: '/shiyue/login',
    homePath: '/shiyue',
    contentLabel: '图书',
    libraryLabel: '我的书架',
    readerNoun: '读者',
    contentRoute: (content) => `/shiyue/book/${content.id}`,
    topicRoute: (topicId) => `/shiyue/topic/${topicId}`,
    memberRoute: '/shiyue',
  },
  zhoubao: {
    id: 'zhoubao',
    name: '昼报',
    fullName: '昼报 · 新闻',
    tagline: '白天发生的，值得被认真读完',
    navLabel: '新闻频道',
    themeClass: 'theme-zhoubao',
    loginPath: '/zhoubao/login',
    homePath: '/zhoubao',
    contentLabel: '文章',
    libraryLabel: '我的收藏',
    readerNoun: '读者',
    contentRoute: (content) => `/zhoubao/article/${content.id}`,
    topicRoute: (topicId) => `/zhoubao/channel/${topicId}`,
    memberRoute: '/shiyue',
  },
  shengyu: {
    id: 'shengyu',
    name: '声屿',
    fullName: '声屿 · 播客',
    tagline: '让声音，带你抵达另一座岛',
    navLabel: '节目分类',
    themeClass: 'theme-shengyu',
    loginPath: '/shengyu/login',
    homePath: '/shengyu',
    contentLabel: '单集',
    libraryLabel: '我的收听',
    readerNoun: '听众',
    contentRoute: (content) => `/shengyu/episode/${content.id}`,
    topicRoute: (topicId) => `/shengyu/topic/${topicId}`,
    memberRoute: '/shiyue',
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
  reader: '读者',
  advertiser: '广告主',
  publisher: '媒体站长',
  admin: '平台管理员',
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

/** Reader accounts shown in the content-site login hint panel. */
export const DEMO_READERS = [
  { username: 'xiaolin', email: 'xiaolin@zhitou.test', displayName: '小林', description: '读过两本财经书并收藏一本' },
  { username: 'xiaozhou', email: 'xiaozhou@zhitou.test', displayName: '小周', description: '听完了一期科技播客' },
  { username: 'xiaobai', email: 'xiaobai@zhitou.test', displayName: '空白账号', description: '已授权，但还没有行为' },
];

export const DEMO_BACKOFFICE = [
  { username: 'admin', email: 'admin@zhitou.test', password: 'admin123', role: 'admin', label: '平台管理员', note: '审核、实验室、决策日志与全局报表' },
  { username: 'advertiser_finance', email: 'advertiser_finance@zhitou.test', password: 'demo123', role: 'advertiser', label: '广告主 · 财经周刊', note: '每天十分钟读懂财经' },
  { username: 'advertiser_tech', email: 'advertiser_tech@zhitou.test', password: 'demo123', role: 'advertiser', label: '广告主 · 码上学院', note: '零基础编程试听课' },
  { username: 'publisher_shiyue', email: 'publisher_shiyue@zhitou.test', password: 'demo123', role: 'publisher', label: '站长 · 拾页', note: '本站广告位与报表' },
  { username: 'publisher_zhoubao', email: 'publisher_zhoubao@zhitou.test', password: 'demo123', role: 'publisher', label: '站长 · 昼报', note: '本站广告位与报表' },
  { username: 'publisher_shengyu', email: 'publisher_shengyu@zhitou.test', password: 'demo123', role: 'publisher', label: '站长 · 声屿', note: '本站广告位与报表' },
];

export function contentKindLabel(type: string): string {
  return type === 'book' ? '图书' : type === 'article' ? '文章' : type === 'podcast' ? '播客' : '内容';
}

/** Convert a content id into a readable fallback where needed. */
export function prettyContentType(type: string): string {
  return type === 'book' ? '试读' : type === 'article' ? '阅读' : '收听';
}

export type { ContentType };
