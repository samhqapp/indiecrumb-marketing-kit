import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The app is built once into dist/; server/server.js serves it with the file API.
export default defineConfig({ root: 'app', base: '/', plugins: [react()], build: { outDir: '../dist', emptyOutDir: true } });
