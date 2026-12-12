// Kent's agent selects the live domain by setting PUBLIC_DEPLOYMENT=production at build time.
export const domains = {
  demo: 'https://presence-church-demo.withersco.workers.dev',
  production: 'https://presence.org.au',
};

export const siteOrigin = process.env.PUBLIC_DEPLOYMENT === 'production' ? domains.production : domains.demo;
