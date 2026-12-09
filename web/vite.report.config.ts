import {defineConfig} from 'vite';
export default defineConfig({build:{outDir:'../dashboard/assets/report',emptyOutDir:true,lib:{entry:'src/exportTools.ts',formats:['es'],cssFileName:'report',fileName:()=> 'report.js'},rollupOptions:{output:{assetFileNames:'[name][extname]',chunkFileNames:'[name]-[hash].js'}}}});
