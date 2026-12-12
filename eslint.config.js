import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      '**/.claude/**',
      '**/dist/**',
      '**/coverage/**',
      '**/cdk.out/**',
      '**/node_modules/**',
      // Capacitor native projects (Xcode/Gradle-managed; their public/ is a copy of dist)
      'apps/web/android/**',
      'apps/web/ios/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { languageOptions: { globals: { ...globals.node } } },
  {
    // Domain is pure: time must be injected (CLAUDE.md).
    files: ['packages/domain/src/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
          message: 'Inject `now: Date`; never call Date.now() in domain.',
        },
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'Inject `now: Date`; never call new Date() in domain.',
        },
      ],
    },
  },
  {
    // FreeRoom Global BR-10: campus time in the API is always the tenant's (src/tenantTime.ts).
    files: ['services/api/src/**/*.ts'],
    ignores: ['services/api/src/tenantTime.ts', 'services/api/src/tenantContext.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@freeroom/domain',
              importNames: [
                'CAMPUS_TZ',
                'campusDay',
                'formatCampus',
                'campusDayStart',
                'campusDaysOf',
                'campusLocalToUtc',
              ],
              message: "Use the tenant-bound helpers from 'src/tenantTime' (BR-10).",
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/web/public/sw.js'],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
);
