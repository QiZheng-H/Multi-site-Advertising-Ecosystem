import { createAuthService } from './auth.js';
import { createInterestService } from './interest.js';
import { createCampaignService } from './campaigns.js';
import { createAdsService } from './ads.js';
import { createReportService } from './reports.js';
import { createCatalogService } from './catalog.js';
import { createAdminService } from './admin.js';

export function createServices({ db, config, now = () => new Date() }) {
  const auth = createAuthService({ db, config, now });
  const interest = createInterestService({ db, config, now });
  const campaigns = createCampaignService({ db, config, now });
  const ads = createAdsService({ db, config, now, interest });
  const reports = createReportService({ db, config, now });
  const catalog = createCatalogService({ db, config, now, interest });
  const admin = createAdminService({ db, config, now, campaigns, reports, interest });
  return { auth, interest, campaigns, ads, reports, catalog, admin };
}
