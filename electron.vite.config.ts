import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import type { Plugin } from 'vite'

/** The dev server needs `ws://localhost:*` for hot reload; production pages must not allow it. */
function stripDevCsp(): Plugin {
  return {
    name: 'realmforge:strip-dev-csp',
    apply: 'build',
    transformIndexHtml: (html) => html.replace(/ ws:\/\/localhost:\*/g, '')
  }
}

const alias = {
  '@shared': resolve(__dirname, 'src/shared'),
  '@renderer': resolve(__dirname, 'src/renderer'),
  '@preload': resolve(__dirname, 'src/preload')
}

export default defineConfig({
  main: {
    resolve: { alias },
    build: {
      externalizeDeps: true,
      rollupOptions: { input: { index: resolve(__dirname, 'src/main/index.ts') } }
    }
  },
  preload: {
    resolve: { alias },
    build: {
      externalizeDeps: true,
      rollupOptions: { input: { index: resolve(__dirname, 'src/preload/index.ts') } }
    }
  },
  renderer: {
    // Two windows (DM main window + Player View) share one renderer build.
    root: resolve(__dirname, 'src'),
    resolve: { alias },
    plugins: [react(), tailwindcss(), stripDevCsp()],
    build: {
      rollupOptions: {
        input: {
          main: resolve(__dirname, 'src/renderer/index.html'),
          playerView: resolve(__dirname, 'src/player-view/index.html')
        }
      }
    }
  }
})
