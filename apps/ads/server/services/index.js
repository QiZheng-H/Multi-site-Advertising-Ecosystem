import { createAuthService } from './auth.js';
import { createSiteAuthService } from './site-auth.js';
import { createIdentityService } from './identity.js';
import { createInterestService } from './interest.js';
import { createCampaignService } from './campaigns.js';
import { createAdsService } from './ads.js';
import { createReportService } from './reports.js';
import { createCatalogService } from './catalog.js';
import { createAdminService } from './admin.js';
import { createContentRefService } from './content-ref.js';
import { createProductService } from './products.js';
import { createReviewNotificationService } from './review-notifications.js';

export function createServices({ db, config, now = () => new Date() }) {
  const siteAuth = createSiteAuthService({ db });
  const auth = createAuthService({ db, config, now });
  const identity = createIdentityService({ db, config, now });
  const interest = createInterestService({ db, config, now, identity });
  const campaigns = createCampaignService({ db, config, now });
  const reviewNotifications = createReviewNotificationService({ db, config, now });
  const ads = createAdsService({ db, config, now, interest, identity });
  const reports = createReportService({ db, config, now });
  const catalog = createCatalogService({ db, config, now, interest });
  const admin = createAdminService({ db, config, now, campaigns, reports, interest });
  const contentRef = createContentRefService({ db, now });
  const products = createProductService({ db, config, now });
  return {
    siteAuth, auth, identity, interest, campaigns, ads, reports, catalog, admin,
    contentRef, products, reviewNotifications,
  };
}
