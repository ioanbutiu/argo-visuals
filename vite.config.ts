import { resolve } from 'path';
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        profile: resolve(__dirname, 'profile.html'),
        sonify: resolve(__dirname, 'sonify.html'),
        float: resolve(__dirname, 'float.html'),
      },
    },
  },
});
