# Changelog

Notable changes for people who run Agora. Saved sessions keep the voting rule they started with, so an upgrade never changes a recorded outcome.

## Unreleased

### Changed

- **Voting.** New sessions use `consensus-v5`. Any NO, or less than 80% YES, opens one anonymous discussion and a second ballot. Only explicit YES votes count toward the 80%. A decision that still fails goes to the orchestrator’s resolution vote and then to the user. `consensus-v4` counted an unproven NO as an approval, so fifteen NO votes could pass. See [Voting](docs/voting.md).
- **Workspace data** moves from the installation root into `data/`. The first command after the upgrade moves existing teams, projects, the library, chat history, model settings and plugin settings. It stops if a service from the old layout is still running or if both copies exist.
- **Code layout.** Modules are grouped by area under `src/cli`, `src/server`, `src/team`, `src/workflow`, `src/voting`, `src/browser`, `src/models`, `src/chat` and `src/storage`. Run `node src/storage/audit.cjs PROJECT_ID` instead of `node src/audit.cjs PROJECT_ID`.
- **Documentation.** The operator guide is split into [operator guide](docs/operator-guide.md), [models](docs/models.md), [operations](docs/operations.md) and [plugins](docs/plugins.md). [Voting](docs/voting.md) is the single reference for the decision rule.

### Added

- **Roster proposals.** In Create team, **Ask the orchestrator** asks the orchestrator’s model for roles and counts that fit the team’s purpose. Nothing changes until you choose **Use suggested team**.
- **Token report.** Team activity and `node agora.cjs audit PROJECT_ID` show reported tokens by model and activity, including retries and calls without usage data.
- **Executable challenges.** A voter can submit one browser reproduction. Three matching runs and two independent predictions turn it into a regression test that blocks handoff.
- **Recovery** of a failed review in the same session, without repeating completed ballots.
- Optional Microsoft Teams self-chat through a Power Automate workflow.
- A documentation link check in the test suite.

## 0.1.0

First public release. The implementation review for this release is [archived](docs/archive/implementation-review.md).
