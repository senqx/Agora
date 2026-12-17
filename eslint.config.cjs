'use strict'
const js = require('@eslint/js')
const globals = require('globals')
const html = require('eslint-plugin-html')

// Rules that find defects. Formatting belongs to Prettier.
const rules = {
  ...js.configs.recommended.rules,
  'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }],
  'no-empty': ['error', { allowEmptyCatch: true }],
  // Input validation matches control characters on purpose.
  'no-control-regex': 'off'
}

module.exports = [
  {
    ignores: [
      'node_modules/',
      'runs/',
      'projects/',
      'library/',
      'agora-test-*/',
      'Orbit-benchmark-results/',
      '.agora-models/',
      // Fixtures that are compared and patched as text.
      'benchmarks/tideglass/bench-engine.js',
      'benchmarks/tideglass/bench-qa.cjs',
      'benchmarks/tideglass/browser-check.js',
      'benchmarks/tideglass/bench-game.html',
      'Tideglass-*.html'
    ]
  },
  {
    files: ['**/*.cjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'commonjs', globals: globals.node },
    rules
  },
  {
    // Serialized into pages and never run in Node. See the header of each file.
    files: ['src/browser/*.cjs'],
    languageOptions: {
      globals: {
        ...globals.browser,
        SIZE: 'readonly',
        indices: 'readonly',
        transform: 'readonly',
        afterChange: 'readonly',
        outcome: 'readonly',
        createState: 'readonly',
        update: 'readonly',
        render: 'readonly',
        state: 'writable'
      }
    }
  },
  {
    // Pages are classic scripts that share globals with the fragments appended to them and call
    // functions from inline handlers. Check syntax and real defects, not cross-file names.
    files: ['web/*.html', 'benchmarks/tideglass/index.html'],
    plugins: { html },
    languageOptions: { ecmaVersion: 'latest', sourceType: 'script', globals: globals.browser },
    rules: { ...rules, 'no-undef': 'off', 'no-unused-vars': 'off', 'no-redeclare': 'off' }
  }
]
