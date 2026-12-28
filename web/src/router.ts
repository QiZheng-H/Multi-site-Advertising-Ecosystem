import { createRouter, createWebHistory } from 'vue-router';
import type { RouteRecordRaw } from 'vue-router';
import type { ContentSite, Context } from './types';
import { currentSession, ensureContext, isBackofficeRole } from './lib/auth';
import { SITE_CONFIG } from './lib/siteConfig';

function contentRoutes(site: ContentSite): RouteRecordRaw[] {
  if (site === 'taobaobao') {
    return [
      { path: '', component: () => import('./sites/taobaobao/TaobaoHome.vue'), meta: { title: '淘宝宝 · 逛商品' } },
      { path: 'topic/:topicId', component: () => import('./sites/taobaobao/TaobaoHome.vue'), meta: { title: '商品主题 · 淘宝宝' } },
      { path: 'products/:productId', component: () => import('./sites/taobaobao/TaobaoProduct.vue'), meta: { title: '商品详情 · 淘宝宝' } },
      { path: 'merchant', component: () => import('./sites/taobaobao/TaobaoMerchant.vue'), meta: { title: '商家后台 · 淘宝宝' } },
    ];
  }
  if (site === 'bilili') {
    return [
      { path: '', component: () => import('./sites/media/BililiHome.vue'), meta: { title: 'bilili · 视频首页' } },
      { path: 'topic/:topicId', component: () => import('./sites/media/BililiHome.vue'), meta: { title: '视频频道 · bilili' } },
      { path: 'video/:contentId', component: () => import('./sites/media/BililiVideo.vue'), meta: { title: '视频播放 · bilili' } },
    ];
  }
  return [
    { path: '', component: () => import('./sites/media/WeiboHome.vue'), meta: { title: '微博博 · 图文首页' } },
    { path: 'topic/:topicId', component: () => import('./sites/media/WeiboHome.vue'), meta: { title: `微博频道 · ${SITE_CONFIG[site].name}` } },
    { path: 'post/:contentId', component: () => import('./sites/media/WeiboPost.vue'), meta: { title: '微博正文 · 微博博' } },
  ];
}

function installContentGuard(router: ReturnType<typeof createRouter>, site: ContentSite): void {
  router.beforeEach(async () => {
    try {
      await ensureContext(site, { createGuest: true });
    } catch {
      // The page can still render an actionable error and the login entry remains available.
    }
    return true;
  });
}

function afterEachTitle(router: ReturnType<typeof createRouter>): void {
  router.afterEach((to) => {
    const title = to.meta.title as string | undefined;
    document.title = title ? `${title} | 知投 · 四站广告生态` : '知投 · 四站广告生态';
  });
}

export function createContentRouter(site: ContentSite) {
  const routes: RouteRecordRaw[] = [
    {
      path: '/login',
      component: () => import('./components/LoginPage.vue'),
      meta: { context: site, title: `登录 · ${SITE_CONFIG[site].name}` },
    },
    {
      path: '/',
      component: () => import('./components/ContentSiteLayout.vue'),
      meta: { context: site },
      children: contentRoutes(site).map((route) => ({ ...route, meta: { ...route.meta, context: site } })),
    },
    ...(site === 'taobaobao'
      ? [
          {
            path: '/admin',
            component: () => import('./sites/taobaobao/TaobaoAdmin.vue'),
            meta: { context: site, title: '电商管理后台 · 淘宝宝' },
            redirect: '/admin/overview',
            children: [
              {
                path: 'overview',
                component: () => import('./sites/taobaobao/admin/AdminOverview.vue'),
                meta: { context: site, title: '管理概览 · 淘宝宝', adminTitle: '管理概览' },
              },
              {
                path: 'users',
                component: () => import('./sites/taobaobao/admin/AdminUsers.vue'),
                meta: { context: site, title: '账号管理 · 淘宝宝', adminTitle: '账号管理' },
              },
              {
                path: 'products',
                component: () => import('./sites/taobaobao/admin/AdminProducts.vue'),
                meta: { context: site, title: '商品管理 · 淘宝宝', adminTitle: '商品管理' },
              },
              {
                path: 'logs',
                component: () => import('./sites/taobaobao/admin/AdminLogs.vue'),
                meta: { context: site, title: '管理日志 · 淘宝宝', adminTitle: '管理日志' },
              },
            ],
          },
        ]
      : []),
    {
      path: '/:pathMatch(.*)*',
      component: () => import('./components/NotFound.vue'),
      meta: { context: site, title: '页面未找到 · 知投' },
    },
  ];
  const router = createRouter({
    history: createWebHistory(),
    routes,
    scrollBehavior(to, _from, savedPosition) {
      if (savedPosition) return savedPosition;
      if (to.hash) return { el: to.hash, top: 90, behavior: 'smooth' };
      return { top: 0 };
    },
  });
  installContentGuard(router, site);
  if (site === 'taobaobao') {
    router.beforeEach((to) => {
      if (!to.path.startsWith('/admin')) return true;
      const session = currentSession('taobaobao');
      if (!session?.user) {
        return { path: '/login', query: { redirect: to.fullPath } };
      }
      return true;
    });
  }
  afterEachTitle(router);
  return router;
}

export function createAdsRouter() {
  const routes: RouteRecordRaw[] = [
    { path: '/', redirect: '/admin' },
    {
      path: '/admin/login',
      component: () => import('./admin/AdminLogin.vue'),
      meta: { context: 'admin', adminPublic: true, title: '登录 · 知投广告平台' },
    },
    {
      path: '/admin',
      component: () => import('./admin/AdminLayout.vue'),
      meta: { context: 'admin' },
      children: [
        { path: '', component: () => import('./admin/AdminDashboard.vue'), meta: { title: '工作台' } },
        { path: 'lab', component: () => import('./admin/AdminLab.vue'), meta: { title: '投放实验室', roles: ['admin'] } },
        {
          path: 'campaigns',
          component: () => import('./admin/CampaignList.vue'),
          meta: { title: '计划与素材', roles: ['admin', 'advertiser'] },
        },
        {
          path: 'campaigns/:campaignId',
          component: () => import('./admin/CampaignDetail.vue'),
          meta: { title: '计划详情', roles: ['admin', 'advertiser'] },
        },
        {
          path: 'reviews',
          component: () => import('./admin/ReviewQueue.vue'),
          meta: { title: '审核队列', roles: ['admin'] },
        },
        {
          path: 'sites',
          component: () => import('./admin/SiteManagement.vue'),
          meta: { title: '会员与广告位', roles: ['admin', 'publisher'] },
        },
        {
          path: 'interest',
          component: () => import('./admin/InterestProfiles.vue'),
          meta: { title: '用户兴趣档案', roles: ['admin'] },
        },
        {
          path: 'reports',
          component: () => import('./admin/ReportsPage.vue'),
          meta: { title: '数据报表', roles: ['admin', 'advertiser', 'publisher'] },
        },
        {
          path: 'decisions',
          component: () => import('./admin/DecisionLog.vue'),
          meta: { title: '决策记录', roles: ['admin'] },
        },
      ],
    },
    {
      path: '/:pathMatch(.*)*',
      component: () => import('./components/NotFound.vue'),
      meta: { title: '页面未找到 · 知投广告平台' },
    },
  ];
  const router = createRouter({
    history: createWebHistory(),
    routes,
    scrollBehavior(_to, _from, savedPosition) {
      if (savedPosition) return savedPosition;
      return { top: 0 };
    },
  });
  router.beforeEach(async (to) => {
    const context = to.meta.context as Context | undefined;
    if (context !== 'admin') return true;
    try {
      await ensureContext('admin', { createGuest: false });
    } catch {
      // AdminLogin remains visible if the API is unavailable, with retry possible.
    }
    const session = currentSession('admin');
    const loggedIn = Boolean(session?.user && isBackofficeRole(session.user.role));
    if (to.meta.adminPublic) return true;
    if (!loggedIn) return { path: '/admin/login', query: { redirect: to.fullPath } };
    const roles = to.meta.roles as string[] | undefined;
    if (roles && !roles.includes(session!.user!.role)) {
      return { path: '/admin', query: { denied: '1' } };
    }
    return true;
  });
  router.afterEach((to) => {
    const title = to.meta.title as string | undefined;
    document.title = title ? `${title} | 知投广告平台` : '知投广告平台';
  });
  return router;
}
