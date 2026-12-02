import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['logo-navy.png', 'logo-camel.png'],
      manifest: {
        name: 'Tesa',
        short_name: 'Tesa',
        description: 'Vetted technicians in Kampala, paid safely through Tesa',
        theme_color: '#1B2A4A',
        background_color: '#1B2A4A',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/icon-navy.png', sizes: '1024x1024', type: 'image/png', purpose: 'any maskable' },
        ],
      },
    }),
  ],
});
