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
node --test Agora-tests.cjs portable.test.cjs smoke.test.cjs workflow.test.cjs
```

To exercise the UI, follow the [model-free walkthrough](README.md#explore-without-a-model). Stop the idle server with Ctrl+C when you finish.

## Find the right code

| Area | Start here |
| --- | --- |
| Terminal and local HTTP service | [agora.cjs](agora.cjs) and [Agora-Control.cjs](Agora-Control.cjs) |
| Team setup and monitoring | [TeamHub.html](TeamHub.html) and [Workspace.html](Workspace.html) |
| Delegation and review | [Agora-Plan.cjs](Agora-Plan.cjs), [Agora-Investigation.cjs](Agora-Investigation.cjs) and [Agora-Voting.cjs](Agora-Voting.cjs) |
| Browser evidence and corrections | [Agora-Checks.cjs](Agora-Checks.cjs), [Agora-Evidence.cjs](Agora-Evidence.cjs) and the [correction rules](Agora-Corrections.md) |
| Files and history | [Agora-Workspace.cjs](Agora-Workspace.cjs), [Agora-Storage.cjs](Agora-Storage.cjs) and [Agora-audit.cjs](Agora-audit.cjs) |

## Show that the change works

- **Bug fix.** Add the smallest test that fails before the fix and passes afterward. Prefer a deterministic fixture with no provider credentials.
- **Review policy.** Include both a valid proposal and a counterexample. Keep individual ballots private from peers. A majority must never bypass a mandatory failure.
- **UI.** Check both themes, keyboard navigation and a narrow window. Use the sample team for screenshots.
- **Benchmark.** Record the revision, public model IDs, role distribution, completion time, incomplete decisions and independent checks. Include unsuccessful runs. Agreement with the final vote measures consensus.
- **Runtime files.** If you add a module needed in portable installations, check the runtime file list in [agora.cjs](agora.cjs) and run [portable.test.cjs](portable.test.cjs).

## Submit a focused pull request

Explain the user-visible change, how you tested it and any remaining uncertainty. Update the relevant guide when a command or behavior changes. Review `git diff --cached` before committing. Keep workspaces, journals, generated projects, credentials, local paths and model files out of the diff.
