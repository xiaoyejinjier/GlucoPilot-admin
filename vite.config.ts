import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const apiTarget = env.DEV_API_TARGET || 'http://127.0.0.1:8080'
  return {
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  server: {
    host: '127.0.0.1',
    port: 5180,
    open: false,
    // 编辑器/工具写文件时会先在同目录建 .xxx.tmpdir 临时目录再原子替换，chokidar 去 watch 这些
    // 短命目录会遇到 EBUSY 直接把 dev server 打挂（本机已发生多次）。忽略它们即可。
    watch: {
      ignored: ['**/.*.tmpdir/**', '**/*.tmp']
    },
    proxy: {
      '/admin/v1': {
        target: apiTarget,
        changeOrigin: true
      },
      '/api/v1': {
        target: apiTarget,
        changeOrigin: true
      }
    }
  },
  build: {
    chunkSizeWarningLimit: 1024,
    rollupOptions: {
      output: {
        manualChunks: {
          vue: ['vue', 'vue-router', 'pinia'],
          'element-plus': ['element-plus', '@element-plus/icons-vue'],
          echarts: ['echarts']
        }
      }
    }
  }
}
})
