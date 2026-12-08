import { defineConfig } from 'vite';

// クライアント（src/client）専用の設定。
// dev 時の Socket.IO は同じ origin に見せたいので /socket.io を Express + Socket.IO（既定 3000番）へ proxy する
// （GOTOJAIL! と同じ）。CPU対戦だけならサーバーなしで動く。
// 静的アセットはリポジトリ直下の public/ に置く運用（gotojail / rrrr と同じ）。
export default defineConfig({
  root: 'src/client',
  publicDir: '../../public',
  build: {
    outDir: '../../dist/client',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      '/socket.io': {
        target: 'http://localhost:3000',
        ws: true,
      },
    },
  },
  preview: {
    port: 4173,
  },
});
