import { createRouter, createWebHistory } from 'vue-router';
import type { Context } from './types';
import { currentSession, ensureContext, isBackofficeRole } from './lib/auth';

const routes = [
  { path: '/', redirect: '/shiyue' },
  {
    path: '/shiyue/login',
    component: () => import('./components/LoginPage.vue'),
    meta: { context: 'shiyue', title: '登录 · 拾页' },
  },
  {
    path: '/zhoubao/login',
    component: () => import('./components/LoginPage.vue'),
    meta: { context: 'zhoubao', title: '登录 · 昼报' },
  },
  {
    path: '/shengyu/login',
    component: () => import('./components/LoginPage.vue'),
    meta: { context: 'shengyu', title: '登录 · 声屿' },
  },
  {
    path: '/shiyue',
    component: () => import('./components/ContentSiteLayout.vue'),
    meta: { context: 'shiyue', title: '拾页 · 图书' },
    children: [
      { path: '', component: () => import('./sites/shiyue/ShiyueHome.vue'), meta: { title: '拾页 · 把一本好书，翻到下一章' } },
      { path: 'topic/:topicId', component: () => import('./sites/shiyue/ShiyueTopic.vue'), meta: { title: '主题书架 · 拾页' } },
      { path: 'book/:contentId', component: () => import('./sites/shiyue/ShiyueBook.vue'), meta: { title: '图书详情 · 拾页' } },
    ],
  },
  {
    path: '/zhoubao',
    component: () => import('./components/ContentSiteLayout.vue'),
    meta: { context: 'zhoubao', title: '昼报 · 新闻' },
    children: [
      { path: '', component: () => import('./sites/zhoubao/ZhoubaoHome.vue'), meta: { title: '昼报 · 白天发生的，值得被认真读完' } },
      { path: 'channel/:topicId', component: () => import('./sites/zhoubao/ZhoubaoChannel.vue'), meta: { title: '频道 · 昼报' } },
      { path: 'article/:contentId', component: () => import('./sites/zhoubao/ZhoubaoArticle.vue'), meta: { title: '文章 · 昼报' } },
    ],
  },
  {
    path: '/shengyu',
    component: () => import('./components/ContentSiteLayout.vue'),
    meta: { context: 'shengyu', title: '声屿 · 播客' },
    children: [
      { path: '', component: () => import('./sites/shengyu/ShengyuHome.vue'), meta: { title: '声屿 · 让声音，带你抵达另一座岛' } },
      { path: 'topic/:topicId', component: () => import('./sites/shengyu/ShengyuTopic.vue'), meta: { title: '节目分类 · 声屿' } },
      { path: 'episode/:contentId', component: () => import('./sites/shengyu/ShengyuEpisode.vue'), meta: { title: '单集 · 声屿' } },
    ],
  },
  {
    path: '/admin/login',
    component: () => import('./admin/AdminLogin.vue'),
    meta: { context: 'admin', adminPublic: true, title: '登录 · 知投联盟管理后台' },
  },
  {
    path: '/admin',
    component: () => import('./admin/AdminLayout.vue'),
    meta: { context: 'admin' },
    children: [
      { path: '', component: () => import('./admin/AdminDashboard.vue'), meta: { title: '工作台' } },
      {
        path: 'lab',
        component: () => import('./admin/AdminLab.vue'),
        meta: { title: '投放实验室', roles: ['admin'] },
      },
      {
        path: 'campaigns',
        component: () => import('./admin/CampaignList.vue'),
        meta: { title: '计划与素材', roles: ['admin', 'advertiser'] },
      },
      {
        path: 'campaigns/new',
        component: () => import('./admin/CampaignForm.vue'),
        meta: { title: '新建投放计划', roles: ['advertiser'] },
      },
      {
        path: 'campaigns/:campaignId',
        component: () => import('./admin/CampaignDetail.vue'),
        meta: { title: '计划详情', roles: ['admin', 'advertiser'] },
      },
      {
        path: 'campaigns/:campaignId/edit',
        component: () => import('./admin/CampaignForm.vue'),
        meta: { title: '编辑投放计划', roles: ['advertiser'] },
      },
      {
        path: 'reviews',
        component: () => import('./admin/ReviewQueue.vue'),
        meta: { title: '审核队列', roles: ['admin'] },
      },
      {
        path: 'sites',
        component: () => import('./admin/SiteManagement.vue'),
        meta: { title: '站点与广告位', roles: ['admin', 'publisher'] },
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
    path: '/landing/:slug',
    component: () => import('./landing/LandingPage.vue'),
    meta: { title: '推广详情 · 知投联盟' },
  },
  {
    path: '/:pathMatch(.*)*',
    component: () => import('./components/NotFound.vue'),
    meta: { title: '页面未找到 · 知投联盟' },
  },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition;
    if (to.hash) return { el: to.hash, top: 90, behavior: 'smooth' };
    return { top: 0 };
  },
});

router.beforeEach(async (to) => {
  const context = to.meta.context as Context | undefined;
  if (context === 'admin') {
    try {
      await ensureContext('admin', { createGuest: false });
    } catch {
      // The login page will still be shown so the user can retry.
    }
    const session = currentSession('admin');
    const loggedIn = Boolean(session?.user && isBackofficeRole(session.user.role));
    if (to.meta.adminPublic) return true;
    if (!loggedIn) {
      return { path: '/admin/login', query: { redirect: to.fullPath } };
    }
    const roles = to.meta.roles as string[] | undefined;
    if (roles && !roles.includes(session!.user!.role)) {
      return { path: '/admin', query: { denied: '1' } };
    }
    return true;
  }
  if (context) {
    try {
      await ensureContext(context, { createGuest: true });
    } catch {
      // Rendering the page will surface an actionable error and login remains available.
    }
  }
  return true;
});

router.afterEach((to) => {
  const title = to.meta.title as string | undefined;
  document.title = title ? `${title} | 知投 · 三站广告联盟` : '知投 · 三站广告联盟';
});

export default router;
