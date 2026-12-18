# Contributing to Agora

A small reproducible example is especially useful here. If the team accepts a broken change, show the brief, the expected behavior and the smallest check that exposes the mistake. Remove identifying information and use synthetic inputs.

[Open an issue](https://github.com/senqx/Agora/issues/new/choose) for a bug or idea. Discuss changes to voting rules, file formats or project recovery before investing in a large implementation. Use [private reporting](SECURITY.md) for security problems and follow the [code of conduct](CODE_OF_CONDUCT.md).

## Run a clean checkout

Use Node.js 24 or newer. Install Git and Chrome, Chromium or Edge for full test coverage. If browser detection fails, set `AGORA_BROWSER` to the executable path. Use a separate checkout from your personal workspace.

```sh
node agora.cjs doctor
node --run test
```

The suite uses temporary workspaces and fixture providers. It needs no model downloads or paid credentials. Check the skipped count, since missing Git or a browser can skip relevant tests. The equivalent explicit command is below.

```sh
node --test test/core.test.cjs test/portable.test.cjs test/smoke.test.cjs test/workflow.test.cjs
```

To exercise the UI, follow the [model-free walkthrough](README.md#explore-without-a-model). Stop the idle server with Ctrl+C when you finish.

## Check style and common defects

Running Agora and its tests needs no install step. Formatting and linting use two development tools, so install them once.

```sh
npm install
npm run lint
npm run format
```

Prettier owns formatting. ESLint reports unused or undefined names and similar defects. Continuous integration runs both, then the suite on Linux, Windows and macOS. Benchmark fixtures that are matched as text are excluded in `.prettierignore`. Leave their formatting alone.

Code in [src/browser](src/browser) is sent to the page as text. Keep each function there self-contained. In the test harness, read test data by index only. The [harness header](src/browser/harness.cjs) explains why.

## Find the right code

`agora.cjs` is the only file you run. Code is in `src/`, pages in `web/` and suites in `test/`. Workspace data such as teams, projects and the model cache is written to the repository root and ignored by Git.

| Area | Start here |
| --- | --- |
| Terminal commands and model registry | [src/cli.cjs](src/cli.cjs) and [src/registry.cjs](src/registry.cjs) |
| Local HTTP service | [src/server.cjs](src/server.cjs), [src/routes.cjs](src/routes.cjs) and [src/web.cjs](src/web.cjs) |
| Teams, projects and sessions | [src/hub.cjs](src/hub.cjs), [src/engine.cjs](src/engine.cjs) and [src/team/setup.cjs](src/team/setup.cjs) |
| Voting model and team search | [src/team/simulator.cjs](src/team/simulator.cjs) and [src/team/optimizer.cjs](src/team/optimizer.cjs) |
| Team setup and monitoring pages | [web/team-hub.html](web/team-hub.html) and [web/workspace.html](web/workspace.html) |
| Delegation and review | [src/develop.cjs](src/develop.cjs), [src/plan.cjs](src/plan.cjs), [src/investigation.cjs](src/investigation.cjs) and [src/voting.cjs](src/voting.cjs) |
| Browser evidence and corrections | [src/checks.cjs](src/checks.cjs), [src/evidence.cjs](src/evidence.cjs) and the [correction rules](docs/corrections.md) |
| Files and history | [src/workspace.cjs](src/workspace.cjs), [src/storage.cjs](src/storage.cjs) and [src/audit.cjs](src/audit.cjs) |
| Benchmarks and examples | [benchmarks/](benchmarks) and [examples/](examples) |

## Show that the change works

- **Bug fix.** Add the smallest test that fails before the fix and passes afterward. Prefer a deterministic fixture with no provider credentials.
- **Review policy.** Include both a valid proposal and a counterexample. Keep individual ballots private from peers. A majority must never bypass a mandatory failure.
- **UI.** Check both themes, keyboard navigation and a narrow window. Use the sample team for screenshots.
- **Benchmark.** Record the revision, public model IDs, role distribution, completion time, incomplete decisions and independent checks. Include unsuccessful runs. Agreement with the final vote measures consensus.
- **Runtime files.** If you add a module needed in portable installations, add it to the runtime file list in [src/registry.cjs](src/registry.cjs) and run [test/portable.test.cjs](test/portable.test.cjs).

## Submit a focused pull request

Explain the user-visible change, how you tested it and any remaining uncertainty. Update the relevant guide when a command or behavior changes. Review `git diff --cached` before committing. Keep workspaces, journals, generated projects, credentials, local paths and model files out of the diff.
