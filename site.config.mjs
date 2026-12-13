// Kent's agent selects the live domain by setting PUBLIC_DEPLOYMENT=production at build time.
export const domains = {
  demo: 'https://presence-church-demo.withersco.workers.dev',
  production: 'https://presence.org.au',
};

export const siteOrigin = process.env.PUBLIC_DEPLOYMENT === 'production' ? domains.production : domains.demo;
export const testingForms = process.env.PUBLIC_DEPLOYMENT === 'testing';

export const productionCrmOrigin = 'https://forms.presence.org.au';
const explicitOrigin = process.env.PUBLIC_FORM_CRM_ORIGIN;
const legacy = process.env.PUBLIC_FORM_MODE === 'legacy';
const defaultCrm = testingForms ? 'https://presence-forms-test.withersco.workers.dev'
  : siteOrigin === domains.production ? productionCrmOrigin : '';
export const crmOrigin = (legacy ? '' : explicitOrigin || defaultCrm).replace(/\/$/,'');
export const turnstileSiteKey = process.env.PUBLIC_TURNSTILE_SITE_KEY || '';
if (crmOrigin) {
  const url = new URL(crmOrigin);
  const localDev = process.env.NODE_ENV === 'development' && siteOrigin === domains.demo && url.href === 'http://localhost:8787/';
  if (url.origin !== crmOrigin || (url.protocol !== 'https:' && !localDev)) {
    throw new Error('PUBLIC_FORM_CRM_ORIGIN must be an HTTPS origin, or http://localhost:8787 for local development.');
  }
}
export const siteFormAction = id => (crmOrigin ? crmOrigin + '/f/' : '/forms/') + id;
