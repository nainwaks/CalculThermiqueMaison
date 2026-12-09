import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/**
 * Plugin PWA léger sans dépendance externe :
 * génère automatiquement dist/sw.js avec la liste exacte des fichiers buildés
 * et un identifiant de cache hashé pour mise à jour automatique sur macOS & iPadOS
 * (compatible GitHub Pages sous-dossier ./ et fonctionnement 100 % hors-ligne).
 */
function thermoPwaServiceWorkerPlugin(): Plugin {
  let outDir = 'dist';

  return {
    name: 'thermo-pwa-sw',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir || 'dist';
    },
    closeBundle() {
      const distRoot = path.resolve(process.cwd(), outDir);
      if (!fs.existsSync(distRoot)) return;

      const files: string[] = [];
      const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walk(full);
          } else {
            const rel = path.relative(distRoot, full).split(path.sep).join('/');
            if (rel !== 'sw.js' && !rel.endsWith('.map')) {
              files.push(`./${rel}`);
            }
          }
        }
      };
      walk(distRoot);
      files.sort();

      const hash = crypto
        .createHash('sha256')
        .update(
          files
            .map((f) => {
              const stat = fs.statSync(path.join(distRoot, f.slice(2)));
              return `${f}:${stat.size}`;
            })
            .join('|')
        )
        .digest('hex')
        .slice(0, 10);

      const cacheName = `thermomaison-3d-${hash}`;
      const precacheList = ['./', ...files];

      const swSource = `// ThermoMaison 3D — Service Worker PWA auto-généré (${cacheName})
const CACHE_NAME = ${JSON.stringify(cacheName)};
const PRECACHE_URLS = ${JSON.stringify(precacheList, null, 2)};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('thermomaison-3d-') && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Navigation HTML : réseau d'abord (récupère immédiatement les mises à jour), puis cache hors-ligne
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('./index.html').then((cached) => cached || caches.match('./')))
    );
    return;
  }

  // Ressources statiques (JS/CSS hashés, icônes, manifest) : cache d'abord, puis réseau
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return res;
      });
    })
  );
});
`;

      fs.writeFileSync(path.join(distRoot, 'sw.js'), swSource, 'utf8');
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), thermoPwaServiceWorkerPlugin()],
  server: {
    port: 5173,
    open: false,
  },
});
