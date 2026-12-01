import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync, writeFileSync, existsSync } from 'fs'
import { join } from 'path'

// Vite plugin: stamp __BUILD_VERSION__ in dist/sw.js after every build
function stampServiceWorker() {
  const version = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  return {
    name: 'stamp-service-worker',
    closeBundle() {
      const outPath = join(process.cwd(), 'dist', 'sw.js')
      if (!existsSync(outPath)) return
      const content = readFileSync(outPath, 'utf8')
      const stamped = content.replace('__BUILD_VERSION__', version)
      writeFileSync(outPath, stamped, 'utf8')
      console.log(`[stamp-sw] dist/sw.js → intelog-v${version}`)
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const apiTarget = env.VITE_API_BASE_URL || 'http://localhost:8000'

  return {
    plugins: [react(), stampServiceWorker()],
    build: {
      outDir: 'dist',
      rollupOptions: {
        output: {
          manualChunks: {
            react: ['react', 'react-dom', 'react-router-dom'],
            lucide: ['lucide-react'],
            axios: ['axios'],
          },
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 5173,
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, '')
        }
      }
    },
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: ['./src/tests/setup.js']
    }
  }
})