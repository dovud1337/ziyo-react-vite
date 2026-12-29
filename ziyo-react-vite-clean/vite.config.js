import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

function normalizeSiteUrl(raw) {
  if (!raw) return '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

function googleSeoPlugin(env) {
  const verification = (env.VITE_GOOGLE_SITE_VERIFICATION || '').trim();
  const siteUrl = normalizeSiteUrl(env.VITE_SITE_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL || '');
  let outDir = 'dist';

  return {
    name: 'noor-google-seo',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    transformIndexHtml() {
      if (!verification) return [];
      return [{
        tag: 'meta',
        attrs: { name: 'google-site-verification', content: verification },
        injectTo: 'head',
      }];
    },
    closeBundle() {
      if (!siteUrl) return;
      const distPath = path.resolve(process.cwd(), outDir);
      const robotsPath = path.join(distPath, 'robots.txt');
      if (fs.existsSync(robotsPath)) {
        const content = fs.readFileSync(robotsPath, 'utf8');
        fs.writeFileSync(robotsPath, content.replace(/^Sitemap:\s*\/sitemap\.xml$/m, `Sitemap: ${siteUrl}/sitemap.xml`));
      }
      const sitemapPath = path.join(distPath, 'sitemap.xml');
      if (fs.existsSync(sitemapPath)) {
        const content = fs.readFileSync(sitemapPath, 'utf8');
        fs.writeFileSync(sitemapPath, content.replace(/<loc>(\/[^<]*)<\/loc>/g, `<loc>${siteUrl}$1</loc>`));
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    plugins: [react(), googleSeoPlugin(env)],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return;
            if (id.includes('@supabase/')) return 'supabase';
            if (id.includes('react-dom') || id.includes('react-router') || id.includes('/react/')) return 'react-vendor';
          },
        },
      },
    },
  };
});
