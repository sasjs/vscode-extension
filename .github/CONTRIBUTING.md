# Contributing

Contributions to the SASjs VS Code extension are warmly welcomed. This guide covers getting it running, the layout of the code, what CI enforces, and how a release is cut.

For using the extension, see the [README](../README.md). For the linting engine itself, see [sasjs/lint](https://github.com/sasjs/lint).

## Bootstrap

Lifecycle scripts are disabled on install (`.npmrc` sets `ignore-scripts=true`, so no dependency `postinstall` runs automatically). Node 24 or later is required, declared as `engines.node` in `package.json` and pinned by `.nvmrc` as `lts/krypton` for `nvm use` - the same major the extension host runs, so the toolchain and the host do not drift apart. After cloning, bootstrap once with:

```bash
npm ci
npm run setup
```

`npm run setup` stages SAS procedure and function snippets from the pinned `@sasjs/sas-language` package, generates SASjs macro snippets with `npx sasjs snippets`, and wires the local git hooks. Snippets are gitignored, so a fresh clone has none until this runs - CI runs the same step after `npm ci`.

The extension itself needs VS Code 1.125 or later (`engines.vscode`), which is the oldest line whose extension host runs Node 24.

That floor is a runtime fact rather than a support policy. The extension loads `@sasjs/cli` **in-process** (`src/commands/compileBuildDeploy/compileBuildDeployCommand.ts`), so the Node the host provides is part of the contract, and two different limits live in that sentence:

- `require()` of an ES module was enabled by default in Node 20.19.0, so a host on 20.18 - which is every VS Code from 1.96 to 1.100.2 - cannot require one at all (`ERR_REQUIRE_ESM`). 1.100.3 ships Node 20.19 and can.
- A module carrying **top-level await** cannot be `require()`d on any version (`ERR_REQUIRE_ASYNC_MODULE`), so raising the floor never fixes that one; it needs a dynamic `import()`. Measured for the pair that prompted this: chalk 6.0.1 and ora 10.0.0 contain no top-level await, so for them the blocker is the 20.19 line.

The floor is 1.125 because of runway, not because of either limit: Node 22 reaches end of life on 2027-04-30, so a floor that stops there needs raising again within a release cycle, while Node 24 runs to 2028-04-30.

`@types/vscode` moves with the floor and never ahead of it - types newer than `engines.vscode` let the code compile against APIs a supported user does not have. Keep `.nvmrc` and every workflow on the host's LTS codename (`lts/krypton`) rather than `lts/*`, which now resolves to a major no VS Code host ships. Raising the floor drops every older editor, so it carries `!` and a major release.

## Run and debug the extension

```bash
npm run esbuild-watch    # bundle src/ into out/, rebuild on change
```

Press `F5` to launch an Extension Development Host with the extension loaded, then run any command from the palette (`Ctrl+Shift+P`, type `SASjs`). Reload the host window with `Ctrl+R` to pick up a rebuild; set breakpoints in `src/` and read the debug console for output.

`npm run vscode:prepublish` is the production build: `build.ts` bundles with esbuild and stages what the packaged extension needs next to `out/extension.js` - the Doxygen layout and the SAS language server's node tree, which is spawned over IPC on activation. A change that only works after a full build (rather than `esbuild-watch`) usually means something was added to that staging step.

`npm run compile` runs `tsc` for type checking and for the integration test harness, which loads compiled output.

## Where things live

- `src/extension.ts` - activation; registers the commands.
- `src/commands/` - one folder per command group: `execute-code`, `format`, `docs`, `compileBuildDeploy`, `sync-directories`, the target commands, and `addRemoveComment`.
- `src/lint/` - the linter integration (`lint.ts`), which drives the Problems panel.
- `src/commands/format/FormatCommand.ts` - registers the SAS document formatting provider that format-on-save calls.
- `src/languageServer/` - staging and spawning the language server.
- `src/doxy/` - Doxygen doc generation.
- `syntaxes/sas.tmLanguage.json` - the TextMate grammar, and `languages/sas.json` - the language configuration. Both are wired from `package.json` `contributes`; `src/syntaxes/spec/sasGrammar.spec.ts` is the grammar's spec.
- `src/utils/` - shared helpers, including `getLintConfig.ts` for configuration precedence.
- `src/test/` - the integration harness; `src/__mocks__/` - jest mocks.
- `build.ts` - the esbuild bundle and the `out/` staging step.
- `package.json` - the manifest: commands, keybindings, menus, configuration, grammars, snippets.

## Tests

Two different harnesses, and only one of them is the CI gate:

```bash
npm run test:unit    # jest over src/**/*.spec.ts, with coverage - this is what CI runs
npm test             # the VS Code integration harness (node ./out/test/runTest.js)
```

`npm run test:unit` is fast and needs no editor. `npm test` compiles first (`pretest` runs `compile` and `lint`) and then drives a real VS Code instance, so it is slower and is the right tool when behaviour depends on the editor API rather than on a pure function.

There is **no fixed coverage threshold**: `jest.config.js` keeps `coverageThreshold` commented out, and adding one would only move a number nobody maintains. Coverage is **ratcheted** instead, in both directions:

- `.github/workflows/coverage-baseline.yml` publishes `coverage/coverage-summary.json` for every push to `main`, as a 90-day artifact.
- The pull request workflow finds the baseline published for the base commit - `sasjs-release --coverage-locate`, or failing that the nearest ancestor of the base commit that has one, which the comment names - and runs `sasjs-release --coverage-ratchet`; both are pinned in `devDependencies` like the release itself.
- Any metric more than 0.05pt below the baseline fails the job, and an improvement passes, so the bar tracks the repository without a commit. The comparison is posted as a single comment on the pull request, edited in place on each push.
- A missing baseline fails rather than passing quietly. The one exception is a base commit that predates the workflow, which is detected from the workflow file being absent there and retires itself.

`npm run test:unit` writes `coverage/coverage-summary.json`, so the same comparison runs locally:

```bash
npm run test:unit
npm run release -- --coverage-ratchet \
  --coverage-head coverage/coverage-summary.json \
  --coverage-base <a downloaded coverage-summary.json from main>
```

A deliberate drop - deleting code that was tested, or a toolchain upgrade that counts differently - has to be argued in the pull request description, because there is no floor to lower. Write the tests a change needs rather than relying on a gate to catch their absence.

The **format** command has no specs: `src/commands/format/FormatCommand.ts` is the only file in that folder and no spec imports it, so a change to formatting behaviour is verified by running the extension against a real document.

The unit specs cover the comment toggle (`src/commands/addRemoveComment/addRemoveComment.spec.ts`), the language server wiring and the staged server tree (`src/languageServer/`), the TextMate grammar (`src/syntaxes/spec/sasGrammar.spec.ts`), `createTarget` / `input` / the config file and auth resolution (`src/utils/spec/`), the linter wiring (`src/lint/lint.spec.ts`, with `@sasjs/lint` stubbed), and the doc generator internals - folder resolution, doc config precedence and dot-file generation (`src/commands/docs/internal/*.spec.ts`, with the filesystem helpers from `@sasjs/utils` mocked).

## Lint and style

```bash
npm run lint    # eslint src
```

ESLint configuration lives in `eslint.config.mjs` and `.eslintrc.json`; `.prettierrc` holds formatting settings for your editor, but Prettier is not a project dependency and there is no `npm run prettier` - format with your editor if it is configured, and keep the diff to the change you are making.

## Dependencies

`.npmrc` sets `save-exact=true` as well as `ignore-scripts=true`, so dependencies are pinned exactly rather than by range. Keep it that way: a lockfile churn PR that also widens ranges is hard to review.

The `@sasjs/*` packages (`adapter`, `cli`, `lint`, `sas-language`, `utils`) are pinned to RELEASED versions on npm. Never point one at a git branch, a local path or an unreleased version - `npm ci` in CI installs from the registry and will fail, and the extension would ship against something nobody else can reproduce. When you bump one, bump them together, then run `npm run test:unit` and `npm run vscode:prepublish` before pushing.

Note that a feature added to `@sasjs/lint` only appears in this extension once this repo bumps that dependency: the published lint version is what users get.

Releasing is one tool with no dependencies of its own: `@sasjs/release` is an exactly-pinned devDependency, and both workflows assert that its tree is empty, because it runs with `contents: write`. It cuts the tag and the release from the commits; it does not package or publish anything itself.

`package.json` carries `0.0.0` in git, and that is a placeholder, not a version: the release tag is the version's source of truth, and the publish workflow stamps it in before packaging. So `npm run vsix:package` refuses to run while the version is `0.0.0`, since a local build would otherwise produce a `.vsix` claiming a version no release has. To build one locally, set the version first with `npm version <x.y.z> --no-git-tag-version`.

## Git hooks

The repo ships hooks in `.git-hooks/`:

- `pre-commit` - scans staged changes for secrets with gitleaks
- `commit-msg` - checks the commit message is a [Conventional Commit](https://www.conventionalcommits.org/en/v1.0.0/#summary)

`npm run setup` points git at them. If you skipped `setup`, or your commits are not being checked, run:

```bash
git config core.hooksPath ./.git-hooks
```

The pre-commit hook needs the `@nogoo9/gitleaks` devDependency installed, so make sure `npm ci` has run before your first commit.

## CI and releasing

`run-tests.yml` runs, in order: a production-scoped `npm audit --omit=dev --audit-level=low` (the dev tree carries advisories, which is why the scoped form is the one that gates), `npm ci`, an assertion that `@sasjs/release` ships no dependencies of its own, a full-history gitleaks scan, `npm run setup`, `npm run lint`, `npm run test:unit`, `npm run vscode:prepublish` and `npm run vsix:list` to check the packaging rules. The gitleaks step is the reason its checkout sets `fetch-depth: 0` - a depth-1 tree would scan only the head commit. `run-tests-windows.yml` is a portability check rather than a second gate: it runs `npm ci`, `npm run setup`, `npm run test:unit` and `npm run vscode:prepublish` only, so audit, lint and the secret scan are the Linux job's work. Green CI is the merge bar; the local hooks are convenience.

Merging to `main` runs `publish.yml`, in five steps:

1. `npm run release -- --host github --release --draft` - tag and draft release, created over the API. Nothing is pushed to `main`. `--host` is not optional: it defaults to `none`, and `--release` with that default stops with `--release needs --host`.
2. a gate that asks the forge whether the release for that tag is still a draft, so a re-run finishes a job that failed half way and a docs-only merge rebuilds nothing;
3. `npm run release -- --prepare-publish --branch main --no-registry-lookup --tag <tag>` - refuses a tag that is not on `main`, and stamps that tag's version into `package.json`. Each flag changes what it does: without `--branch` the ancestry check compares against `HEAD` and passes trivially, without `--tag` it resolves one from `HEAD`, and without `--no-registry-lookup` it asks npm about a package that does not ship there;
4. `npm run vsix:package` then `npm run vsix:publish` - the `.vsix`, and Open VSX, which is how users receive the extension. An empty `OPEN_VSX_TOKEN` fails the job rather than skipping;
5. `gh release upload`, then `gh release edit --draft=false` - attach the artifact, then publish, so the release page never advertises a version whose `.vsix` is missing.

Only `feat:`, `fix:` and `perf:` commits cut a release - a `docs:` or `chore:` PR publishes nothing, which is correct rather than a failure. Because the repo squash-merges, the PR TITLE decides the version, so keep it conventional and judge the type by what users see.

## The lint integration

Diagnostics come from `@sasjs/lint` reading the open document as text; the language server reports none of its own. Both this extension's formatter and the language server's formatting are registered for SAS, and VS Code's default-formatter setting picks between them.

Lint configuration is resolved in this order (`src/utils/getLintConfig.ts`):

1. `.sasjslint` in the project root
2. `~/.sasjslint`
3. the `sasjs-for-vscode.lintConfig` setting - used only when neither file can be read
4. the built-in defaults from `@sasjs/lint`

The extension setting is a fallback rather than a layer: if either `.sasjslint` file exists, the setting is not consulted.
