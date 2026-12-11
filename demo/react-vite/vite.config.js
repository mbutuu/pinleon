import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'pinleon',
      apply: 'serve',
      transformIndexHtml: () => [
        { tag: 'script', attrs: { src: 'http://127.0.0.1:4796/widget.js', 'data-pinleon-project': 'p_CDHjFyP_GPY0', defer: true }, injectTo: 'body' },
      ],
    },
  ],
  server: { port: 5175, strictPort: true },
});
