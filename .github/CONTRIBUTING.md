# Contributing to Agora

A small reproducible example is especially useful here. If the team accepts a broken change, show the brief, the expected behavior and the smallest check that exposes the mistake. Remove identifying information and use synthetic inputs.

[Open an issue](https://github.com/senqx/Agora/issues/new/choose) for a bug or idea. Discuss changes to voting rules, file formats or project recovery before investing in a large implementation. Use [private reporting](SECURITY.md) for security problems and follow the [code of conduct](CODE_OF_CONDUCT.md).

## Run a clean checkout

Use Node.js 24 or newer. Install Git and Firefox, Chrome, Chromium or Edge for full test coverage. If browser detection fails, set `AGORA_BROWSER` to the executable path. Use a separate checkout from your personal workspace.

```sh
node agora.cjs doctor
node --run test
```

The suite uses temporary workspaces and fixture providers. It needs no model downloads or paid credentials. Check the skipped count, since missing Git or a browser can skip relevant tests. `npm test` runs the same suites. To run one file, use `node --test test/recovery.test.cjs`.

To exercise the UI, follow the [model-free walkthrough](../README.md#explore-without-a-model). Stop the idle server with Ctrl+C when you finish.

## Check style and common defects

Running Agora and its tests needs no install step. Formatting and linting use two development tools, so install them once.

```sh
npm install
npm run lint
npm run format
```

Prettier owns formatting. ESLint reports unused or undefined names and similar defects. Continuous integration runs both, then the suite on Linux, Windows and macOS. Fixtures that are matched as text are excluded in `.prettierignore`. Leave their formatting alone.

Code in [src/browser/injected](../src/browser/injected) is sent to the page as text. Keep each function there self-contained. In the test harness, read test data by index only. The [harness header](../src/browser/injected/harness.cjs) explains why.

## Find the right code

`agora.cjs` is the only file you run. Code is in `src/`, pages in `web/` and suites in `test/`. Workspace data such as teams, projects and the model cache is written to `data/` and ignored by Git.

| Folder | Contents |
| --- | --- |
| [src/cli](../src/cli) | Terminal commands, their validation and the optional model bridge |
| [src/server](../src/server) | HTTP service, routes, page composition, workspace lock and the hub that owns teams and projects |
| [src/team](../src/team) | Draft team setup, roster proposals, the voting simulator, team search and the per-team engine |
| [src/workflow](../src/workflow) | The session in [tasks.cjs](../src/workflow/tasks.cjs), acceptance tests in [scenarios.cjs](../src/workflow/scenarios.cjs) and project files |
| [src/voting](../src/voting) | Private ballots, the decision rule in [voting.cjs](../src/voting/voting.cjs), ballot prompts, disputes and investigation |
| [src/browser](../src/browser) | Browser checks, smoke test evidence and the code injected into test pages |
| [src/models](../src/models) | Model registry, the request client, catalog models, the smoke test and token usage |
| [src/chat](../src/chat) | Orchestrator chat and the Telegram, Slack and Teams plugins |
| [src/storage](../src/storage) | Files, journals, checkpoints, activity, audit, portable activity files and the data folder migration |
| [web](../web) | Team Hub, Workspace and two smaller pages. [web/fragments](../web/fragments) holds markup inserted into them. |
| [benchmarks](../benchmarks) and [examples](../examples) | Reproducible experiments, sample teams and adapters |

Each folder groups one area. Keep module file names unique, because the test helper loads modules by name.

## Show that the change works

- **Bug fix.** Add the smallest test that fails before the fix and passes afterward. Prefer a deterministic fixture with no provider credentials.
- **Review policy.** Include both a valid proposal and a counterexample. Keep individual ballots private from peers. A majority must never bypass a mandatory failure. A change to the decision rule needs a new rule version in [src/voting/voting.cjs](../src/voting/voting.cjs), so saved sessions replay unchanged, and an update to [Voting](../docs/voting.md).
- **UI.** Check both themes, keyboard navigation and a narrow window. Use the sample team for screenshots.
- **Benchmark.** Record the revision, public model IDs, role distribution, completion time, incomplete decisions and independent checks. Include unsuccessful runs. Agreement with the final vote measures consensus.
- **Runtime files.** If you add a module needed in portable installations, add it to the runtime file list in [src/models/registry.cjs](../src/models/registry.cjs) and run [test/portable.test.cjs](../test/portable.test.cjs).

## Submit a focused pull request

Explain the user-visible change, how you tested it and any remaining uncertainty. Update the relevant guide and [CHANGELOG.md](../CHANGELOG.md) when a command or behavior changes. Review `git diff --cached` before committing. Keep workspaces, journals, generated projects, credentials, local paths and model files out of the diff.
