import globals from 'globals';

export default [
  { ignores: ['dist/**', 'node_modules/**', 'test-results/**', '.playwright-mcp/**'] },
  {
    files: ['src/**/*.{js,jsx}', 'tests/**/*.{js,mjs}', '*.config.js'],
    languageOptions: {
      ecmaVersion: 'latest', sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      'no-undef': 'error', 'no-unreachable': 'error', 'no-dupe-keys': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
];
