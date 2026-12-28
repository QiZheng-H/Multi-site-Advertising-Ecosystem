export type Context = 'taobaobao' | 'bilili' | 'weibobo' | 'admin';
export type ContentSite = 'taobaobao' | 'bilili' | 'weibobo';
export type MediaSite = 'bilili' | 'weibobo';
export type Role = 'reader' | 'merchant' | 'advertiser' | 'publisher' | 'admin';

export interface User {
  id: number;
  username: string;
  email: string;
  displayName: string;
  role: Role;
  roleLabel: string;
  status?: 'active' | 'disabled';
  organizationId?: string | null;
  organizationName?: string | null;
  siteId?: string | null;
  siteName?: string | null;
  memberId?: string | null;
  memberName?: string | null;
  memberKind?: string | null;
  memberStatus?: string | null;
  personalizationEnabled: boolean;
  consentVersion: number;
  preferencesUpdatedAt?: string | null;
  globalUid?: number | null;
}

export interface SessionInfo {
  context: Context;
  kind: 'guest' | 'user';
  user: User | null;
}

export interface Topic {
  id: string;
  label: string;
  description?: string;
}

export interface SiteInfo {
  id: ContentSite;
  name: string;
  fullName: string;
  tagline: string;
  description: string;
  accentColor: string;
}

export interface SlotInfo {
  id: string;
  siteId: ContentSite;
  memberId?: string;
  memberName?: string;
  name: string;
  pageType: string;
  placement: string;
  spec: string;
  width: number;
  height: number;
  enabled: boolean;
}

export interface ProductInfo {
  productId: string;
  memberId?: string;
  name: string;
  category: string;
  topicId: string;
  topicLabel?: string;
  description: string;
  priceCents: number;
  imageUrl: string;
  landingUrl?: string;
  status: 'active' | 'inactive';
  syncedAt?: string;
  updatedAt?: string;
  ownerUserId?: number | null;
  [key: string]: unknown;
}

export interface ContentMeta {
  author?: string;
  pages?: number;
  publisher?: string;
  year?: number;
  trialSeconds?: number;
  role?: string;
  readingMinutes?: number;
  publishedAt?: string;
  showName?: string;
  host?: string;
  audioUrl?: string;
  durationSeconds?: number;
  [key: string]: unknown;
}

export interface ContentSummary {
  id: string;
  siteId: ContentSite;
  siteName?: string;
  type: 'video' | 'post';
  title: string;
  subtitle: string;
  category: string;
  topicId: string;
  topicLabel?: string;
  topicSort?: number;
  summary: string;
  coverUrl: string;
  meta: ContentMeta;
}

export interface ContentDetail extends ContentSummary {
  body: string;
  favorite: boolean;
  createdAt?: string;
}

export interface ContentDetailResponse {
  content: ContentDetail;
  site: { id: ContentSite; name: string };
  topics: Topic[];
  related: ContentSummary[];
  behavior: {
    personalizationEnabled: boolean;
    consentVersion: number | null;
  };
}

export interface SiteContentResponse {
  site: SiteInfo;
  topics: Topic[];
  content: ContentSummary[];
}

export interface MetaResponse {
  productName: string;
  sites: SiteInfo[];
  slots: SlotInfo[];
  topics: Topic[];
  pricing: {
    impressionPriceCents: number;
    clickPriceCents: number;
    reservationSeconds: number;
    clickAttributionSeconds?: number;
    mediaSharePercent: number;
  };
  ruleVersion: string;
  interest: {
    windowDays: number;
    halfLifeDays: number;
    threshold: number;
    base: number;
    recentHours?: number;
    productViewWeight?: number;
  };
  weights: {
    interest: number;
    categoryInterest?: number;
    recentCategory?: number;
    priority: number;
    recent?: number;
    sameProduct?: number;
  };
  generatedAt: string;
  products?: ProductInfo[];
  categories?: string[];
}

export interface AdCreative {
  deliveryToken?: string;
  clickUrl?: string;
  expiresAt?: string;
  label?: string;
  advertiserName?: string;
  campaignName?: string;
  topicId?: string;
  topicLabel?: string;
  productCategory?: string;
  title: string;
  body: string;
  ctaText: string;
  imageUrl: string;
  reasons?: string[];
  decisionNo?: string;
  creativeId?: number | string;
  slotId?: string;
  landingUrl?: string;
}

export interface FallbackContent {
  label: string;
  kind: 'inhouse' | string;
  note?: string;
  content: ContentSummary;
}

export interface AdDecision {
  filled: boolean;
  ad: AdCreative | null;
  fallback: FallbackContent | null;
  noFill?: boolean;
  reasons?: string[];
  decisionId?: string;
  decisionNo?: string;
  deliveryToken?: string | null;
  creative?: Record<string, any> | null;
  clickPath?: string | null;
  expiresAt?: string | null;
  personalized?: boolean;
  reason?: string;
  requestId?: string;
  fallbackKind?: string;
  degraded?: boolean;
}

export interface InterestTopicView {
  id: string;
  label: string;
  description?: string;
  raw: number;
  interest: number;
  sourceSites: { siteId: string; siteName: string }[];
  bySite: {
    siteId: string;
    siteName: string;
    raw: number;
    contributors: number;
    actions: { action: string; label: string; amount: number }[];
  }[];
}

export interface BehaviorEventView {
  id: number;
  eventId: string;
  siteId: string;
  siteName: string;
  contentId: string;
  contentTitle: string;
  topicId: string;
  topicLabel: string;
  action: string;
  actionLabel: string;
  amount: number;
  counted: boolean;
  reason: string | null;
  businessDate: string;
  createdAt: string;
  meta: Record<string, any>;
}

export interface InterestProfileResponse {
  enabled: boolean;
  consentVersion?: number;
  todayDate: string;
  windowDays: number;
  windowStart: string;
  halfLifeDays: number;
  threshold: number;
  totalRaw: number;
  denominator: number;
  topics: InterestTopicView[];
  categories?: {
    id: string;
    label: string;
    raw: number;
    automaticRaw: number;
    interest: number;
    contributionCount: number;
    productCount: number;
  }[];
  baseline?: {
    totalRaw: number;
    denominator: number;
    topics: InterestTopicView[];
  };
  recentEvents?: BehaviorEventView[];
  actionCatalog?: { action: string; label: string; points: number }[];
  frequencyScope?: string;
}

export interface CampaignCreative {
  id?: number;
  slotId: string;
  slotName?: string;
  siteId?: string;
  siteName?: string;
  title: string;
  body: string;
  ctaText: string;
  landingUrl: string;
  imageUrl: string;
}

export interface CampaignPermissions {
  canEdit: boolean;
  canSubmit: boolean;
  canPause: boolean;
  canResume: boolean;
  canReview: boolean;
}

export interface Campaign {
  id: number;
  name: string;
  advertiserOrgId: string;
  advertiserName: string;
  memberId?: string;
  productId?: string;
  productName?: string;
  productStatus?: string;
  landingUrl?: string;
  impressionReservedCents?: number;
  clickReservedCents?: number;
  topicId: string;
  topicLabel: string;
  category?: string;
  reviewStatus: 'DRAFT' | 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';
  paused: boolean;
  effectiveStatus: string;
  effectiveStatusLabel: string;
  startAt: string;
  endAt: string;
  totalBudgetCents: number;
  spentCents: number;
  reservedCents: number;
  remainingCents: number;
  frequencyPerDay: number;
  priority: number;
  creativeVersion: number;
  rejectionNote?: string | null;
  submittedAt?: string | null;
  approvedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  creatives: CampaignCreative[];
  slotCount: number;
  permissions?: CampaignPermissions;
  reviews?: CampaignReview[];
}

export interface CampaignReview {
  id: number;
  actorName: string;
  actorRole: string;
  action: string;
  note: string;
  creativeVersion: number;
  createdAt: string;
}

export interface CampaignInput {
  name: string;
  productId: string;
  startAt: string;
  endAt: string;
  totalBudgetCents: number;
  frequencyPerDay: number;
  priority: number;
  creatives: {
    slotId: string;
    title: string;
    body: string;
    ctaText: string;
    imageUrl: string;
  }[];
}

export interface ReportMetricRow {
  key: string;
  label: string;
  impressions: number;
  clicks: number;
  spendCents: number;
  impressionSpendCents?: number;
  clickSpendCents?: number;
  ctr: number | null;
  avgCpcCents: number | null;
  siteId?: string;
  siteName?: string;
  slotId?: string;
  slotName?: string;
  campaignId?: number;
  campaignName?: string;
  advertiserName?: string;
  creativeId?: number;
  creativeVersion?: number;
  date?: string;
  mediaShareCents?: number;
  platformShareCents?: number;
}

export interface ReportResponse {
  generatedAt: string;
  filters: {
    from: string;
    to: string;
    groupBy: string;
    siteId: string | null;
    slotId: string | null;
    campaignId: number | null;
  };
  role: Role;
  totals: {
    impressions: number;
    clicks: number;
    spendCents: number;
    impressionSpendCents?: number;
    clickSpendCents?: number;
    ctr: number | null;
    avgCpcCents: number | null;
    mediaSharePercent: number;
    mediaShareCents: number;
    platformShareCents: number;
    ledgerCents: number;
  };
  rows: ReportMetricRow[];
  revenueShare: {
    siteId: string;
    siteName: string;
    date: string;
    spendCents: number;
    mediaShareCents: number;
    platformShareCents: number;
  }[];
  interestSources: {
    siteId: string;
    siteName: string;
    sourceKey: string;
    sourceSites: { id: string; name: string }[];
    sourceLabel: string;
    impressions: number;
    clicks: number;
    spendCents: number;
    ctr: number | null;
    avgCpcCents: number | null;
  }[];
  ledgerCheck: { consistent: boolean; note: string };
}

export interface DashboardResponse {
  generatedAt: string;
  today: string;
  range: { from: string; to: string };
  role: Role;
  metrics: Record<string, number | boolean | null>;
  trend: { date: string; impressions: number; clicks: number; spendCents: number }[];
  breakdown: { groupBy: string; rows: ReportMetricRow[]; totals: ReportResponse['totals'] };
  pendingCampaigns: Campaign[];
  reconciliation: {
    checkedAt: string;
    consistent: boolean;
    issues: { type: string; campaignId: number; message: string }[];
    totals: {
      campaignSpentCents: number;
      campaignReservedCents: number;
      ledgerCents: number;
      pendingDeliveries: number;
      ledgerEntries: number;
      impressionReservedCents?: number;
      clickReservedCents?: number;
      clickPendingDeliveries?: number;
    };
  } | null;
  site: { id: string; name: string } | null;
  organization: { id: string; name: string } | null;
}

export interface LabUserOption {
  id: number;
  username: string;
  email: string;
  displayName: string;
  personalizationEnabled: boolean;
  consentVersion: number;
  preferencesUpdatedAt?: string | null;
}

export interface LabSiteOption {
  id: ContentSite;
  name: string;
  fullName: string;
  slots: {
    id: string;
    name: string;
    pageType: string;
    placement: string;
    spec: string;
    enabled: boolean;
  }[];
  content: ContentSummary[];
}

export interface LabOptionsResponse {
  users: LabUserOption[];
  sites: LabSiteOption[];
  topics: Topic[];
  weights: { interest: number; pageMatch: number; priority: number };
  threshold: number;
  ruleVersion: string;
  interest: { windowDays: number; halfLifeDays: number; threshold: number };
}

export interface LabCandidate {
  campaignId: number;
  campaignName: string;
  advertiserOrgId: string;
  advertiserName: string;
  memberId?: string;
  productId?: string;
  productName?: string;
  productStatus?: string;
  landingUrl?: string;
  impressionReservedCents?: number;
  clickReservedCents?: number;
  topicId: string;
  topicLabel: string;
  category?: string;
  priority: number;
  reviewStatus: string;
  paused: boolean;
  usageToday: number;
  frequencyLimit: number;
  budgetRemainingCents: number;
  eligible: boolean;
  blockingReasons: string[];
  previewReasons: string[];
  score: {
    total: number;
    interest: number;
    interestPoints: number;
    categoryInterest?: number;
    categoryInterestPoints?: number;
    recentCategory?: boolean;
    recentCategoryPoints?: number;
    pageMatch: boolean;
    pageMatchPoints: number;
    priority: number;
    priorityPoints: number;
    baselineInterest: number;
  };
  creative: CampaignCreative;
  creativeVersion: number;
  rank: number | null;
  wouldAttempt?: boolean;
  selected: boolean;
  attempt?: { attempted: boolean; result: string; message?: string } | null;
}

export interface LabPreviewResponse {
  generatedAt: string;
  ruleVersion: string;
  weights: { interest: number; pageMatch: number; priority: number };
  threshold: number;
  user: {
    id: number;
    displayName: string;
    username: string;
    email: string;
    personalizationEnabled: boolean;
    consentVersion: number;
  };
  site: { id: ContentSite; name: string };
  slot: { id: string; name: string; placement: string; spec: string; enabled: boolean };
  content: { id: string; title: string; type: string };
  pageTopic: { id: string; label: string };
  personalization: {
    enabled: boolean;
    frequencyKeyMode: string;
    threshold: number;
    excludedSites: { id: string; name: string }[];
  };
  profile: InterestProfileResponse & { baseline: InterestProfileResponse };
  recentEvents: BehaviorEventView[];
  candidates: LabCandidate[];
  winner: {
    campaignId: number;
    campaignName: string;
    advertiserName: string;
    topicId: string;
    topicLabel: string;
    category?: string;
    score: LabCandidate['score'];
    creative: CampaignCreative;
    previewReasons: string[];
    creativeVersion: number;
    adLabel: string;
  } | null;
  fallback: FallbackContent | null;
  resultType: 'PAID' | 'INHOUSE' | 'NONE';
  noFill: boolean;
}

export interface DecisionLogItem {
  decisionNo: string;
  createdAt: string;
  businessDate: string;
  siteId: string;
  siteName: string;
  slotId: string;
  slotName: string;
  contentId: string;
  contentTitle: string;
  status: 'FILLED' | 'NO_FILL';
  subject: { kind: string; ref: string; label: string };
  ruleVersion: string;
  candidateCount: number;
  eligibleCount: number;
  winner: { campaignId: number; campaignName: string; totalScore: number | null } | null;
  adTitle: string | null;
  deliveryStatus: string | null;
  impressionAt: string | null;
  firstClickAt: string | null;
  expiresAt: string | null;
  reasons: string[];
}

export interface DecisionLogDetail {
  decisionNo: string;
  createdAt: string;
  businessDate: string;
  siteId: string;
  siteName: string;
  slotId: string;
  slotName: string;
  contentId: string;
  contentTitle: string;
  pageTopic: string;
  status: 'FILLED' | 'NO_FILL';
  subject: { kind: string; ref: string; label: string };
  ruleVersion: string;
  requestId: string;
  candidates: any[];
  winner: any;
  decided: {
    ad: AdCreative | null;
    filled: boolean;
    reasons: string[];
    fallback: FallbackContent | null;
  };
  delivery: {
    status: string;
    impressionAt: string | null;
    firstClickAt: string | null;
    expiresAt: string;
    priceCents: number;
    creativeVersion: number;
  } | null;
}

export interface AdminSite {
  id: ContentSite;
  name: string;
  fullName: string;
  kind?: 'ecommerce' | 'media';
  status?: 'active' | 'disabled';
  tagline: string;
  description: string;
  accentColor: string;
  baseUrl?: string;
  slots: SlotInfo[];
  mappings: {
    id: number;
    siteId: string;
    memberId?: string;
    category: string;
    topicId: string;
    topicLabel: string;
    updatedAt: string;
  }[];
  contentCount: number;
  adminUsers?: { id: number; username: string; displayName: string; role: string; roleLabel: string }[];
  linkedAccountCount?: number;
}

export interface ApiErrorPayload {
  error?: { code?: string; message?: string; details?: unknown };
}
