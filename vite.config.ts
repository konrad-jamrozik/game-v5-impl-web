import { execFileSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite-plus';
import { FOLDER_VARIABLE, folderHere } from './scripts/folder-here.ts';
import { folderServer } from './scripts/serve-folder.ts';
import { buildInfo, type BuildInfo } from './src/engine/build-info.ts';

/** The service worker's own entry, emitted as `sw.js` beside the page so that its scope is the whole game. */
const SERVICE_WORKER = 'sw';

/**
 * Writes into the service worker the paths of every other file of the build, which it keeps in the browser's cache;
 * see src/web/service-worker.ts.
 */
function serviceWorkerFiles(): Plugin {
  return {
    name: 'service-worker-files',
    apply: 'build',
    generateBundle(_options, bundle) {
      const worker = bundle['sw.js'];
      if (worker?.type !== 'chunk') {
        throw new Error('The build has no service worker sw.js');
      }
      const files = Object.keys(bundle)
        .filter((name) => name !== 'sw.js' && name !== 'index.html')
        .sort();
      if (!worker.code.includes('__GAME_BUILD_FILES__')) {
        throw new Error('The service worker sw.js does not name __GAME_BUILD_FILES__');
      }
      worker.code = worker.code.replaceAll('__GAME_BUILD_FILES__', JSON.stringify(files));
    },
  };
}

/** The ports of the development server and of the preview server, at which the Game designer opens the game. */
const DEV_PORT = 5175;
const PREVIEW_PORT = 5176;

/**
 * TREC, Folder: the local servers give the game the folder of the Game designer. A server at another port, e.g. that of a
 * script, does so only where the environment variable names a folder, so that nothing else ever writes into theirs.
 */
function servedFolder(): Plugin {
  const at = (port: number) => {
    const isAsked = port === DEV_PORT || port === PREVIEW_PORT || process.env[FOLDER_VARIABLE] !== undefined;
    return folderServer(isAsked ? folderHere() : null);
  };
  return {
    name: 'served-folder',
    configureServer: ({ middlewares, config }) => {
      middlewares.use(at(config.server.port));
    },
    configurePreviewServer: ({ middlewares, config }) => {
      middlewares.use(at(config.preview.port));
    },
  };
}

/**
 * The commit the build is made from, for the build label on the Main menu: its SHA and the committer dates of its
 * history, newest first. Null when git is unavailable, e.g. outside a clone.
 */
function readBuildInfo(): BuildInfo | null {
  try {
    const git = (args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();
    return buildInfo(git(['rev-parse', 'HEAD']), git(['log', '--format=%cI', 'HEAD']).split('\n'));
  } catch {
    return null;
  }
}

/** Rules of ESLint's recommended set, as Oxlint names them. */
const recommended = [
  'constructor-super',
  'for-direction',
  'getter-return',
  'no-async-promise-executor',
  'no-case-declarations',
  'no-class-assign',
  'no-compare-neg-zero',
  'no-cond-assign',
  'no-const-assign',
  'no-constant-binary-expression',
  'no-constant-condition',
  'no-control-regex',
  'no-debugger',
  'no-delete-var',
  'no-dupe-class-members',
  'no-dupe-else-if',
  'no-dupe-keys',
  'no-duplicate-case',
  'no-empty',
  'no-empty-character-class',
  'no-empty-pattern',
  'no-empty-static-block',
  'no-ex-assign',
  'no-extra-boolean-cast',
  'no-fallthrough',
  'no-func-assign',
  'no-global-assign',
  'no-import-assign',
  'no-invalid-regexp',
  'no-irregular-whitespace',
  'no-loss-of-precision',
  'no-misleading-character-class',
  'no-new-native-nonconstructor',
  'no-nonoctal-decimal-escape',
  'no-obj-calls',
  'no-prototype-builtins',
  'no-redeclare',
  'no-regex-spaces',
  'no-self-assign',
  'no-setter-return',
  'no-shadow-restricted-names',
  'no-sparse-arrays',
  'no-this-before-super',
  'no-unassigned-vars',
  'no-unexpected-multiline',
  'no-unreachable',
  'no-unsafe-finally',
  'no-unsafe-negation',
  'no-unsafe-optional-chaining',
  'no-unused-labels',
  'no-unused-private-class-members',
  'no-useless-assignment',
  'no-useless-backreference',
  'no-useless-catch',
  'no-useless-escape',
  'no-with',
  'preserve-caught-error',
  'require-yield',
  'use-isnan',
  'valid-typeof',
  'no-array-constructor',
  'no-unused-expressions',
  'no-useless-constructor',
  'no-var',
  'prefer-const',
  'prefer-rest-params',
  'prefer-spread',
];

/** Rules of typescript-eslint's strict type-checked set that take no options, as Oxlint names them. */
const strictTypeChecked = [
  'await-thenable',
  'no-array-delete',
  'no-base-to-string',
  'no-deprecated',
  'no-duplicate-enum-values',
  'no-duplicate-type-constituents',
  'no-dynamic-delete',
  'no-empty-object-type',
  'no-explicit-any',
  'no-extra-non-null-assertion',
  'no-extraneous-class',
  'no-floating-promises',
  'no-for-in-array',
  'no-generated-empty-object-type',
  'no-implied-eval',
  'no-invalid-void-type',
  'no-meaningless-void-operator',
  'no-misused-new',
  'no-misused-promises',
  'no-misused-spread',
  'no-mixed-enums',
  'no-namespace',
  'no-non-null-asserted-nullish-coalescing',
  'no-non-null-asserted-optional-chain',
  'no-non-null-assertion',
  'no-redundant-type-constituents',
  'no-require-imports',
  'no-this-alias',
  'no-unnecessary-boolean-literal-compare',
  'no-unnecessary-template-expression',
  'no-unnecessary-type-arguments',
  'no-unnecessary-type-assertion',
  'no-unnecessary-type-constraint',
  'no-unnecessary-type-conversion',
  'no-unnecessary-type-parameters',
  'no-unsafe-argument',
  'no-unsafe-assignment',
  'no-unsafe-call',
  'no-unsafe-declaration-merging',
  'no-unsafe-enum-assignment',
  'no-unsafe-enum-comparison',
  'no-unsafe-function-type',
  'no-unsafe-member-access',
  'no-unsafe-return',
  'no-unsafe-unary-minus',
  'no-useless-default-assignment',
  'no-wrapper-object-types',
  'only-throw-error',
  'prefer-as-const',
  'prefer-literal-enum-member',
  'prefer-namespace-keyword',
  'prefer-promise-reject-errors',
  'prefer-reduce-type-parameter',
  'prefer-return-this-type',
  'related-getter-setter-pairs',
  'require-await',
  'triple-slash-reference',
  'unbound-method',
  'unified-signatures',
  'use-unknown-in-catch-callback-variable',
  'consistent-type-imports',
];

const errors = (names: string[], prefix = ''): Record<string, 'error'> =>
  Object.fromEntries(names.map((name) => [`${prefix}${name}`, 'error']));

const off = (names: string[]): Record<string, 'off'> =>
  Object.fromEntries(names.map((name) => [`typescript/${name}`, 'off']));

/**
 * Layer boundaries. Each layer may import only the layers listed for it; tests/architecture.test.ts checks the
 * same matrix against resolved paths.
 */
const restrict = (layers: string[], message: string, node: 'noNode' | 'node' = 'noNode') => ({
  'no-restricted-imports': [
    'error',
    {
      patterns: [
        ...layers.map((layer) => ({ group: [`**/${layer}/**`, `**/${layer}`], message })),
        ...(node === 'noNode'
          ? [{ group: ['node:*', 'fs', 'path'], message: 'This layer must not use Node APIs.' }]
          : []),
      ],
    },
  ] satisfies [string, object] as ['error', { patterns: { group: string[]; message: string }[] }],
});

const generated = [
  'node_modules/',
  'dist/',
  '.data/',
  'src/gdr/generated/',
  'src/engine/mechanics/tactical-combat/generated/',
  'src/web/globe/',
  'test-results/',
  'playwright-report/',
];

// Vite+ is the toolchain because it keeps the quick check fast: formatting, linting, and type checking take under 3
// seconds with it, against about 15 with ESLint, typescript-eslint, and Prettier.
export default defineConfig(() => ({
  // Relative asset URLs, so the build works under the GitHub Pages project path /game-v5-impl-web/.
  base: './',
  plugins: [react(), serviceWorkerFiles(), servedFolder()],
  define: { __BUILD_INFO__: JSON.stringify(readBuildInfo()) },
  server: { port: DEV_PORT, strictPort: true },
  preview: { port: PREVIEW_PORT, strictPort: true },
  build: {
    outDir: 'dist',
    target: 'es2023',
    rollupOptions: {
      input: { index: 'index.html', [SERVICE_WORKER]: 'src/web/service-worker.ts' },
      output: {
        entryFileNames: (chunk: { readonly name: string }) =>
          chunk.name === SERVICE_WORKER ? 'sw.js' : 'assets/[name]-[hash].js',
      },
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 120_000,
    // As many test files at once as pay. On the laptop of the Game designer, with 32 processors, 30 at once took 47 s,
    // left no memory for the last of them, and left the Game designer no processor; 14 at once take 37 s.
    maxWorkers: Math.max(1, Math.min(14, availableParallelism() - 1)),
  },
  fmt: {
    printWidth: 110,
    singleQuote: true,
    trailingComma: 'all',
    sortPackageJson: false,
    ignorePatterns: [...generated, 'content/', 'package-lock.json'],
  },
  lint: {
    plugins: ['oxc', 'typescript', 'unicorn'],
    // Only the rules listed below run, the same set as before the move from ESLint.
    categories: { correctness: 'off' },
    // Type-aware rules run here; `npm run typecheck` checks the types of each layer under its own tsconfig.
    options: { typeAware: true, typeCheck: false },
    env: { builtin: true },
    ignorePatterns: generated,
    jsPlugins: [{ name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' }],
    rules: {
      ...errors(recommended),
      ...errors(strictTypeChecked, 'typescript/'),
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'typescript/ban-ts-comment': ['error', { minimumDescriptionLength: 10 }],
      'typescript/restrict-plus-operands': [
        'error',
        {
          allowAny: false,
          allowBoolean: false,
          allowNullish: false,
          allowNumberAndString: false,
          allowRegExp: false,
        },
      ],
      'typescript/restrict-template-expressions': [
        'error',
        { allowNumber: true, allowBoolean: true, allowNullish: false },
      ],
      'typescript/return-await': ['error', 'error-handling-correctness-only'],
      'vite-plus/prefer-vite-plus-imports': 'error',
    },
    overrides: [
      {
        files: ['src/kernel/**'],
        rules: restrict(
          ['gdr', 'engine', 'ai', 'simulators', 'cli', 'web'],
          'kernel imports nothing outside kernel.',
        ),
      },
      {
        files: ['src/gdr/**'],
        rules: restrict(['engine', 'ai', 'simulators', 'cli', 'web'], 'gdr imports only kernel.'),
      },
      {
        files: ['src/engine/**'],
        rules: restrict(['ai', 'simulators', 'cli', 'web'], 'engine imports only kernel and gdr.'),
      },
      {
        files: ['src/ai/**'],
        rules: restrict(
          ['simulators', 'cli', 'web', 'gdr'],
          'ai imports only the Player API types of the engine.',
        ),
      },
      {
        files: ['src/simulators/**'],
        rules: restrict(['cli', 'web', 'gdr', 'kernel'], 'simulators imports only the engine and ai.'),
      },
      { files: ['src/cli/**'], rules: restrict(['web'], 'cli must not import web.', 'node') },
      {
        files: ['src/web/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                { group: ['**/cli/**', 'node:*'], message: 'web must not import cli or Node APIs.' },
              ],
            },
          ],
        },
      },
      {
        files: ['tests/**', 'e2e/**', 'scripts/**', '*.config.ts'],
        rules: off([
          'no-non-null-assertion',
          'no-unsafe-assignment',
          'no-unsafe-member-access',
          'no-unsafe-argument',
          'no-unsafe-call',
          'no-unsafe-return',
          'no-explicit-any',
          'require-await',
          'no-meaningless-void-operator',
          'no-dynamic-delete',
          'restrict-template-expressions',
          'no-unnecessary-type-assertion',
        ]),
      },
    ],
  },
}));
