# Changelog

Notable changes for people who run Agora. Saved sessions keep the voting rule they started with, so an upgrade never changes a recorded outcome.

## Unreleased

### Changed

- **Task workflow.** New sessions start from acceptance tests that the orchestrator drafts from the brief and you approve once per project. Developers take turns on builds and repairs, a tester from another model family writes hidden tests, and a blind prediction settles a test that disagrees with the build. You are asked only for decisions the brief does not settle. `run --distributed`, component interfaces, legacy resume, `repair` and `AGORA_WORKFLOW=legacy` keep the earlier workflow. See [Workflow](docs/workflow.md#task-workflow) and [Formats](docs/formats.md).
- **Acceptance tests.** `node agora.cjs tests PROJECT` shows the approved tests. Add `FILE.json` to replace them or `--clear` to have the orchestrator draft new ones. [examples/tests.2048.json](examples/tests.2048.json) is a complete example.
- **Browser suites** can hold up to 64 cases and use contract steps that read `window.agora.state()`.
- **Live teams.** The 95% accuracy goal is advisory across simulation, smoke tests and live projects. The optimizer accepts your own target. A team can launch with three or more members. With seven members, one author can submit to six independent reviewers.
- **Corrections.** A rejected runnable pilot gets approved reproduction and preservation checks before another submission can reach review. [Ember Tiles](benchmarks/ember/README.md) includes the seven-agent roster and independent scorer.
- **Delivery.** Staged consensus teams with an implementation binding build a pilot before planning enhancements. QA can investigate during review. One author owns each submission.
- **Voting.** New consensus sessions use `consensus-v8`. A clear 80% decision in either direction can finish in one ballot, so a lone unproven NO no longer opens discussion. A split or a proven NO gets one anonymous discussion and revote. A proof that still stands returns the work for revision. Verified blockers and mandatory checks still apply. See [Voting](docs/voting.md).
- **Local models.** Optional downloads now focus on Qwen3.6 27B and Gemma 4 31B. GPU mode checks for layer offload at startup. See [Models](docs/models.md) before upgrading.
- **Workspace data** moves from the installation root into `data/`. The first command after the upgrade moves existing teams, projects, the library, chat history, model settings and plugin settings. It stops if a service from the old layout is still running or if both copies exist.
- **Code layout.** Modules are grouped by area under `src/cli`, `src/server`, `src/team`, `src/workflow`, `src/voting`, `src/browser`, `src/models`, `src/chat` and `src/storage`. Run `node src/storage/audit.cjs PROJECT_ID` instead of `node src/audit.cjs PROJECT_ID`.
- **Documentation.** The operator guide is split into [operator guide](docs/operator-guide.md), [models](docs/models.md), [operations](docs/operations.md) and [plugins](docs/plugins.md). [Voting](docs/voting.md) is the single reference for the decision rule.

- **Team edits** are refused while a project of that team is interrupted and can be resumed. Resume or discard it first. Editing the team by hand withdraws the plan Undo.
- **Model responses** larger than 32 MB are refused.
- **Test verification.** Contract cases and cases already frozen in the suite are not put through a negative control again. See [Corrections](docs/corrections.md).

### Fixed

- The Codex and Claude bridge passes the ballot schema to the CLI, so compact ballots are valid again.
- A test that the user confirmed must stay unchanged in later test proposals.
- Recovery after one failed model request retries the requests it cancelled instead of replaying them as failures.
- A session saved by an earlier version may not replay after these fixes. Discard it with `stop` and start again.
- Activity export and import include regression suites.
- A project that never ran can be finished or archived.
- A question that a chat provider rejects no longer stops the inbox.
- The dashboard shows abstentions as abstentions and keeps the project status on every tab.

### Added

- **Roster proposals.** In Create team, **Ask the orchestrator** asks the orchestrator’s model for roles and counts that fit the team’s purpose. Nothing changes until you choose **Use suggested team**.
- **Token report.** Team activity and `node agora.cjs audit PROJECT_ID` show reported tokens by model and activity, including retries and calls without usage data.
- **Executable challenges.** A voter can submit one browser reproduction. Three matching runs and two independent predictions turn it into a regression test that blocks handoff.
- **Recovery** of a failed review in the same session, without repeating completed ballots.
- Optional Microsoft Teams self-chat through a Power Automate workflow.
- A documentation link check in the test suite.

## 0.1.0

First public release. The implementation review for this release is [archived](docs/archive/implementation-review.md).
