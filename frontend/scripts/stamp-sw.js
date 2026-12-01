/**
 * stamp-sw.js — Vite plugin that replaces __BUILD_VERSION__ in the
 * copied sw.js output file with a UTC timestamp at build time.
 *
 * This keeps public/sw.js clean (with the placeholder) in git,
 * and produces a unique cache version in dist/sw.js on every deploy.
 *
 * Usage: imported in vite.config.js as a plugin.
 */
export function stampServiceWorker() {
  const version = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)

  return {
    name: 'stamp-service-worker',
    // Runs after Vite finishes writing all output files
    closeBundle() {
      const { readFileSync, writeFileSync, existsSync } = require('fs')
      const { join } = require('path')
      const outPath = join(process.cwd(), 'dist', 'sw.js')
      if (!existsSync(outPath)) return
      const content = readFileSync(outPath, 'utf8')
      const stamped = content.replace('__BUILD_VERSION__', version)
      writeFileSync(outPath, stamped, 'utf8')
      console.log(`[stamp-sw] dist/sw.js cache version → intelog-v${version}`)
    },
  }
}
