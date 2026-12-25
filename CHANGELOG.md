# Changelog

Notable changes for people who run Agora. Saved sessions keep the voting rule they started with, so an upgrade never changes a recorded outcome.

## Unreleased

### Changed

- **One workflow.** Every session starts from acceptance tests that the orchestrator drafts from the brief, an agent from another model family cross-checks blind, and you approve once per project. Developers take turns on builds and repairs, a tester from another model family writes hidden tests, and a blind prediction settles a test that disagrees with the build. You are asked only for decisions the brief does not settle. See [Workflow](docs/workflow.md#task-workflow) and [Formats](docs/formats.md).
- **Repair** starts a session from the latest approved version. The report first updates the acceptance tests.
- **Acceptance tests.** `node agora.cjs tests PROJECT` shows the approved tests. Add `FILE.json` to replace them or `--clear` to have the orchestrator draft new ones. [examples/tests.2048.json](examples/tests.2048.json) is a complete example.
- **Browser suites** can hold up to 64 cases and use contract steps that read `window.agora.state()`.
- **Live teams.** The 95% accuracy goal is advisory across simulation, smoke tests and live projects. The optimizer accepts your own target. A team can launch with three or more members. With seven members, one author can submit to six independent reviewers.
- **Ember Tiles** gives every condition the same [acceptance tests](benchmarks/ember/tests.json) and scores each version on ten private checks through that interface.
- **Voting.** New sessions use `consensus-v8`. The author of a version does not vote on it. A ballot reason longer than 220 characters is shortened instead of refused. A clear 80% decision in either direction can finish in one ballot, so a lone unproven NO no longer opens discussion. A split or a proven NO gets one anonymous discussion and revote. A proof that still stands returns the work for revision. Verified blockers and mandatory checks still apply. See [Voting](docs/voting.md).
- **Local models.** Optional downloads now focus on Qwen3.6 27B and Gemma 4 31B. GPU mode checks for layer offload at startup. See [Models](docs/models.md) before upgrading.
- **Workspace data** moves from the installation root into `data/`. The first command after the upgrade moves existing teams, projects, the library, chat history, model settings and plugin settings. It stops if a service from the old layout is still running or if both copies exist.
- **Code layout.** Modules are grouped by area under `src/cli`, `src/server`, `src/team`, `src/workflow`, `src/voting`, `src/browser`, `src/models`, `src/chat` and `src/storage`. Run `node src/storage/audit.cjs PROJECT_ID` instead of `node src/audit.cjs PROJECT_ID`.
- **Repository layout.** Contributing, security, code of conduct and governance live in `.github/`. The name and logo guidelines are part of [governance](.github/GOVERNANCE.md#name-and-logo). Prettier settings are in `package.json`. `examples/seven.json` is now `examples/team.seven.json`. The 22-profile team example is removed. [Individual initialization](docs/models.md#individual-initialization) shows how to load briefs from files.
- **Documentation.** The operator guide is split into [operator guide](docs/operator-guide.md), [models](docs/models.md), [operations](docs/operations.md) and [plugins](docs/plugins.md). [Voting](docs/voting.md) is the single reference for the decision rule.
- **Team edits** are refused while a project of that team is interrupted and can be resumed. Resume or discard it first. Editing the team by hand withdraws the plan Undo.
- **Model responses** larger than 32 MB are refused.
- **Team setup** asks only about the goal, the first result and the focus. Every team is reached through built-in chat and chat plugins. The chat-or-inbox choice, the model question and the unlinked team contact page are removed. Assign models in Models or Workspace.
- **Acceptance tests.** Each retry shows the orchestrator its previous draft with every problem found at once. When three attempts fail, the orchestrator asks you to try again or describe a smaller first version, and the session waits instead of stopping.
- **Answers without codes.** A chat channel no longer asks for a question code or the team prefix. While a team question is open, your next message answers it, as the Workspace chat composer does. A number or the opening words of a choice, such as `2`, `approve` or `stop`, pick that choice in every channel, Workspace chat and the CLI. Any other reply is your own answer. `approve` or `reject` decides an open proposal. Buttons keep their codes, so a stale button never acts. See [Formats](docs/formats.md#questions-to-you).
- **Teams private channel.** The [example module](examples/teams-channel.cjs) posts each Agora message as a full-width card with a border and a colored header for its purpose, so Agora's posts stand apart from yours although both appear under your name.
- **Test conflicts.** When the team rejects a version and two repairs that follow the review both break the same approved test, the team asks you which one is right instead of building against both. Dropping the test removes it from the project's acceptance tests. See [Workflow](docs/workflow.md#task-workflow).
- **Chat plugins.** Each operator picks one primary channel in Team Hub. Only the primary channel can chat, answer team questions or approve projects. Other channels send notifications and answer `/status`, `/teams` and `/projects`. Every channel uses the same commands, labels and replies, each Agora message starts with 🤖 Agora, and chat with the orchestrator starts with `/chat`. Telegram also shows the commands as buttons. Agora reads a channel every 2 seconds while you chat or a question or approval is open, and every 15 seconds otherwise. Choosing chat, answers or approvals on a channel makes it primary after one confirmation. A channel that is not set up lists the server settings it needs. Connections saved by an earlier version are suspended until you confirm the recipient and enable them again. See [Chat plugins](docs/plugins.md#choose-a-primary-channel).

### Fixed

- The Codex and Claude bridge passes the ballot schema to the CLI, so compact ballots are valid again.
- Recovery after one failed model request retries the requests it cancelled instead of replaying them as failures.
- A session saved by an earlier version may not replay after these fixes. Discard it with `stop` and start again.
- Activity export and import include regression suites.
- A project that never ran can be finished or archived.
- A question that a chat provider rejects no longer stops the inbox.
- The dashboard shows abstentions as abstentions and keeps the project status on every tab.
- Workspace chat shows messages that arrive through chat plugins without a page reload.
- A chat plugin shows why the orchestrator refused a message, as built-in chat does, instead of asking you to open Agora. The orchestrator now sends only the change for a new session, so a correction to an existing project is no longer refused for repeating the whole brief.
- Chat plugins send a long team question in numbered parts instead of cutting it off, so acceptance tests can be reviewed and approved remotely.
- Browser checks run a page's submit handler when a test clicks a submit button, so pages built on forms no longer fail. Navigation and network access stay blocked.
- The comparison runner no longer marks every row as over budget because the pilot request has no cap.

### Removed

- The earlier development workflow and its options: `run --distributed`, `--interfaces`, `--resume`, `--audit-grid`, the Implementation binding, `AGORA_VOTING_POLICY`, `AGORA_IMPLEMENTATION_THINKING`, executable challenges and the Estuary and Orbit benchmarks. Recorded sessions remain readable and `audit` still verifies their ballots, decisions and files. An interrupted session of the earlier workflow cannot be resumed. Stop it and start a new session.

### Added

- [Four-way comparison kit](benchmarks/comparison/README.md) with two development tasks, aggregate Gemma baselines and a [Codex handoff](benchmarks/comparison/PROMPT.md) for GPT and Claude.
- [Independent repair investigation](docs/workflow.md#task-workflow) for new sessions. A failed repair stays in the history while the next developer works from the retained version. Older checkpoints keep their original repair sequence.
- An optional [live direct-review monitor](benchmarks/review/README.md#monitor-in-workspace) shows active requests, returned ballots and completed comparisons. It stays disabled unless you select a run label.
- **Roster proposals.** In Create team, **Ask the orchestrator** asks the orchestrator’s model for roles and counts that fit the team’s purpose. Nothing changes until you choose **Use suggested team**.
- **Token report.** Team activity and `node agora.cjs audit PROJECT_ID` show reported tokens by model and activity, including retries and calls without usage data.
- **Recovery** of a failed review in the same session, without repeating completed ballots.
- Optional Microsoft Teams self-chat with `AGORA_TEAMS_<TEAM>_SELF=1`, and interactive Teams cards through a Power Automate workflow.
- An example [private Teams channel module](examples/teams-channel.cjs) for two-way chat, answers and approvals through Microsoft Graph, including tenants that block reading Teams chats. Load it with `AGORA_CHANNEL_MODULES`.
- A documentation link check in the test suite.

## 0.1.0

First public release. The implementation review for this release is [archived](https://github.com/senqx/Agora/blob/5f4dbfc9058f380cb44bb38725fe576440816367/docs/archive/implementation-review.md).
