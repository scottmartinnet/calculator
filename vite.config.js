import { defineConfig } from 'vite';

// The licenses of the libraries in the build go out with it.
export default defineConfig({ build: { license: { fileName: 'licenses.md' }, chunkSizeWarningLimit: 700 } });
