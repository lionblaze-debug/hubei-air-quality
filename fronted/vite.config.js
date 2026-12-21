import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 开发环境：/api 代理到 FastAPI（8000），避免跨域，也避免前端硬编码后端地址
export default defineConfig({
  plugins: [vue()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    watch: {
      // 编辑器/工具写入时的临时目录会让 Windows 上的文件监视器报 EBUSY
      ignored: ['**/*.tmpdir/**', '**/.*.tmpdir/**', '**/*.tmp'],
    },
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ''),
      },
    },
  },
})
