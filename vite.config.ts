import { defineConfig } from 'vite';

// クライアント（src/client）専用の設定。いまはサーバーなしのローカルCPU対戦のみ。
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
  },
  preview: {
    port: 4173,
  },
});
