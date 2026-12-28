import js from '@eslint/js';

const browserGlobals = {
  window: 'readonly',
  document: 'readonly',
  navigator: 'readonly',
  location: 'readonly',
  localStorage: 'readonly',
  console: 'readonly',
  setTimeout: 'readonly',
  clearTimeout: 'readonly',
  setInterval: 'readonly',
  clearInterval: 'readonly',
  requestAnimationFrame: 'readonly',
  cancelAnimationFrame: 'readonly',
  devicePixelRatio: 'readonly',
  innerWidth: 'readonly',
  innerHeight: 'readonly',
  addEventListener: 'readonly',
  removeEventListener: 'readonly',
  matchMedia: 'readonly',
  performance: 'readonly',
  AudioContext: 'readonly',
  webkitAudioContext: 'readonly',
  PointerEvent: 'readonly',
  ResizeObserver: 'readonly',
  Image: 'readonly',
  URL: 'readonly',
  Blob: 'readonly',
  fetch: 'readonly',
  structuredClone: 'readonly',
  OffscreenCanvas: 'readonly',
  createImageBitmap: 'readonly',
};

const sharedRules = {
  // update(dt, input, active, paused) style signatures leave some args unused.
  'no-unused-vars': ['warn', { args: 'none', varsIgnorePattern: '^_' }],
  'no-empty': ['warn', { allowEmptyCatch: true }],
};

export default [
  { ignores: ['dist/**', 'node_modules/**'] },
  js.configs.recommended,
  {
    files: ['src/**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: browserGlobals },
    rules: sharedRules,
  },
  {
    files: ['server/**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: {
        console: 'readonly', process: 'readonly', URL: 'readonly',
        setInterval: 'readonly', clearInterval: 'readonly',
        setTimeout: 'readonly', clearTimeout: 'readonly', Buffer: 'readonly',
      },
    },
    rules: sharedRules,
  },
  {
    files: ['tools/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: {
        console: 'readonly',
        process: 'readonly',
        fetch: 'readonly',
        WebSocket: 'readonly',
        Buffer: 'readonly',
        setTimeout: 'readonly',
        URL: 'readonly',
      },
    },
    rules: sharedRules,
  },
];
