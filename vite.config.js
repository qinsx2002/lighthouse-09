import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

function manualChunks(id) {
  if (!id.includes('node_modules')) {
    return undefined;
  }
  if (id.includes('/three/build/three.webgpu') || id.includes('/three/build/three.tsl')) {
    return 'three-webgpu';
  }
  if (id.includes('/three/examples/jsm/') || id.includes('three-mesh-bvh')) {
    return 'three-addons';
  }
  if (id.includes('@pixiv/three-vrm')) {
    return 'vrm-loader';
  }
  if (id.includes('/three/')) {
    return 'three-core';
  }
  if (id.includes('/vue/') || id.includes('/@vue/') || id.includes('/vue-router/') || id.includes('/vuex/')) {
    return 'vue-ecosystem';
  }
  if (id.includes('/gsap/')) {
    return 'gsap';
  }
  if (id.includes('/partysocket/') || id.includes('/uuid/')) {
    return 'multiplayer-vendor';
  }
  return undefined;
}

export default defineConfig({
  plugins: [vue()],
  base: '/',
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    exclude: ['three'],
  },
  build: {
    target: 'esnext',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks,
      },
    },
  },
  server: {
    port: 5173,
    host: true,
  },
});
