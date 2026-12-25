<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="web/assets/Agora-Iris-17-dark.svg">
    <img src="web/assets/Agora-Iris-17-light.svg" width="82" height="82" alt="">
  </picture>
</p>

<h1 align="center">Agora</h1>

<p align="center"><strong>A local workspace for teams of imperfect AI agents.</strong></p>

<p align="center">
  <a href="#quickstart">Quickstart</a> ·
  <a href="docs/user-guide.md">User guide</a> ·
  <a href="docs/cli.md">CLI reference</a> ·
  <a href="#how-review-works">How review works</a> ·
  <a href="#benchmarks">Benchmarks</a> ·
  <a href=".github/CONTRIBUTING.md">Contributing</a>
</p>

Give the orchestrator a brief and approve the acceptance tests it drafts. Follow the team as it builds, tests and fixes failures. When the brief does not settle a question, the orchestrator brings the decision back to you.

Agora runs in your terminal with a browser dashboard. The current development workflow builds **standalone HTML applications**. You can use one model across the team or give different models to individual agents.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/workspace-dark.png">
  <img src="docs/images/workspace-light.png" width="100%" alt="Mosaic Lab workspace with the orchestrator at the center, seven engineers in the expanded Build group, and separate Test, Design and Review groups.">
</picture>

<p align="center"><em>Mosaic Lab, the included sample team. Open a group to see its members or select an agent to inspect its role.</em></p>

## Quickstart

Use [Node.js 24 or newer](https://nodejs.org/) and a writable directory. Agora uses built-in Node modules. There is no package install step.

```sh
git clone https://github.com/senqx/Agora.git
cd Agora
node agora.cjs doctor
node agora.cjs serve
```

Open [Team Hub](http://127.0.0.1:4317/) and leave the terminal running. On Windows, `Start-Agora.cmd` also starts the service. If you use a different `AGORA_PORT`, set it in both terminals and open the printed URL.

For an installed Codex or Claude CLI, see the [low-effort bridge setup](docs/models.md#low-effort-codex-and-claude-bridge).

### Explore without a model

In a second terminal in the same directory, run this once to create the [sample team](examples/team.example.json).

```sh
node agora.cjs team-new examples/team.example.json
node agora.cjs teams
```

Refresh Team Hub and open **Mosaic Lab → Build** to reproduce the view above. The sample has 21 voting agents and a nonvoting orchestrator. Importing the team creates a local workspace without downloading weights or starting a project.

## Your first project

1. **Connect a model.** Open **Models** to [start a catalog model](docs/models.md#local-models-and-the-team-smoke-test) or register a local provider. The first catalog download can be several gigabytes. Browser checks require Firefox, Chrome, Chromium or Edge. If `doctor` cannot find one, set `AGORA_BROWSER` to its executable path.
2. **Choose the team.** Use Mosaic Lab or select **Create team**, describe the goal and choose **Ask the orchestrator** for a roster that fits it. Assign a model to each agent in Workspace, including the orchestrator, or set a default using the CLI below. You can [initialize each agent separately](docs/models.md#individual-initialization).
3. **Send a brief.** Open chat in the lower right of Workspace. Try a small request with an observable result.

   > Build an offline scorekeeper for two players. Start both scores at zero. Give each player a +1 button. Reset must clear both scores, even after only one player has scored.

4. **Review the proposed action and apply it.** The orchestrator then shows the acceptance tests it drafted from your brief. Approve them or describe changes. Follow assignments in **Tasks** and decisions in **Team activity**. When the team finishes, inspect **Project files** and the launch instructions. Try the one-sided reset yourself.

**Working from your phone?** Connect a private [Telegram, Slack or Microsoft Teams chat](docs/plugins.md), or a private Teams channel through the [example module](examples/teams-channel.cjs), and make it your primary channel in Team Hub. With project control enabled, you can review a brief, start work and answer team questions. Reply with a choice's number, its opening words such as `approve`, or your own words. Telegram also shows buttons. Buttons need Socket Mode in Slack and a Power Automate workflow in a Teams chat. Other channels stay read-only. Keep the local server running. External channels are off by default.

<details>
<summary><strong>Connect an existing OpenAI-compatible server from the CLI</strong></summary>

Run these commands in the second terminal. Replace `1234` with the server’s port and `MODEL_ID` with an exact ID returned by `models`.

```sh
node agora.cjs add lab http://127.0.0.1:1234/v1
node agora.cjs models
node agora.cjs bind lab "MODEL_ID"
```

This sets the default for unassigned agents. Check overrides with `node agora.cjs agents TEAM_ID`. See [authentication](docs/operator-guide.md#authentication) and [adapters for other providers](docs/models.md#provider-and-adapter-contract).

</details>

## How review works

| Stage | What the team does |
| --- | --- |
| Agree | The orchestrator turns your brief into a small test contract and Given, When, Then scenarios. You approve them once per project. See [formats](docs/formats.md). |
| Build | One developer writes the page while a tester from another model family writes hidden tests from the brief alone. Developers take turns, so each repair gets a fresh view. |
| Test | The browser runs every scenario three times. A failure becomes a repair task with the steps, the expected result and what the build did. A hidden test must also fail when its action is removed. |
| Repair | A separate agent investigates the first point of failure. The next developer must fix the assigned failures and keep every passing check green. Agora retains the previous version if the edit fails. |
| Triage | When the build and a hidden test disagree, a third agent predicts the result without seeing either answer. The orchestrator settles a split. You decide only what the brief leaves open. |
| Review | Every agent except the author votes privately. At least 80% YES approves and at least 80% NO returns the version. A split triggers one anonymous exchange and a final ballot. What the team cannot settle goes to the orchestrator and then to you. When two repairs that follow a rejected review both break the same approved test, you decide whether the test or the review is right. See [voting](docs/voting.md). |
| Keep | Approval freezes the passing scenarios as a regression suite that later sessions must keep passing. |

For the scorekeeper, a reset test that starts at zero can pass even if the button does nothing. Agora runs a control that omits the last action. If the assertion still passes, the test has failed to show that the action matters. [How a team works](docs/workflow.md#task-workflow)

**Measure correctness separately from agreement.** Agents can share the same blind spot. Our research target is 95% measured accuracy on previously unseen cases. No reliability score blocks a run. Launch with three or more members and measure them on representative tasks. Treat an approved build as ready for inspection and verify important behavior independently.

<details>
<summary><strong>Monitor a run or answer a blocked team from the terminal</strong></summary>

Use the project ID from `projects` and the pending request ID from `status`.

```sh
node agora.cjs projects
node agora.cjs status PROJECT_ID
node agora.cjs answer PROJECT_ID REQUEST_ID "Keep the current layout. Fix the reset behavior first."
node agora.cjs watch PROJECT_ID
```

Closing the browser leaves the team running. Use `pause` and `resume` for a short break. **Resume activity** continues an interrupted session. Open a completed step in **Team activity** and choose **Save through this step** for a private recovery file. **Projects → Open activity** suggests a matching team for a saved checkpoint. [Disputed votes and recovery](docs/decisions-and-recovery.md)

</details>

## Benchmarks

To watch a direct-review run, [enable the review monitor](benchmarks/review/README.md#monitor-in-workspace) before starting the dashboard. Team Hub and Workspace then link to the active case and completed results.

Open **Team activity** after a run or use `node agora.cjs audit PROJECT_ID` to see reported tokens by model and activity. Each development session counts dispatched requests including retries. Missing provider usage is shown separately. Totals exclude setup and chat outside the development session.

For comparisons, record the commit, policy, model assignments, concurrency limits and any user intervention. Keep the activity export private. Share a redacted `node agora.cjs audit PROJECT_ID` report and independent check results alongside timing measurements.

| Experiment | Voters | What to compare |
| --- | ---: | --- |
| [Four-way development comparison](benchmarks/comparison/README.md) | Solo or three reviewers | Compare GPT and Claude with Gemma on Even Ledger and Minute Room. [Codex handoff](benchmarks/comparison/PROMPT.md) |
| [Direct review](benchmarks/review/README.md) | 1 solo vs 15 reviewers | Check 32 fixed cases with local models. See the [operator prompt](benchmarks/review/PROMPT.md). |
| [Ember Tiles](benchmarks/ember/README.md) | 6 reviewers + 1 author | Give every condition the same acceptance tests and compare each version on ten private checks using GPT, Claude or local models. |
| [Tideglass](benchmarks/tideglass/README.md) | 21 | Watch a scripted, offline demonstration of a large team in the browser. It uses no model. |

## Help and development

- [User guide](docs/user-guide.md) · [Every CLI command](docs/cli.md) · [Quick guide for AI assistants](docs/ai-guide.md)
- [Operator guide](docs/operator-guide.md) · [Models and providers](docs/models.md) · [Operations and audit](docs/operations.md) · [Chat plugins](docs/plugins.md) · [Troubleshooting](docs/operations.md#troubleshooting)
- [How a team works](docs/workflow.md) · [Formats](docs/formats.md) · [Voting rules](docs/voting.md) · [Decisions and recovery](docs/decisions-and-recovery.md)
- [Core decisions and trade-offs](docs/core-decisions.md) · Why Agora uses this workflow and where it can fail
- Run `node agora.cjs --help`, `node agora.cjs help run` or `node agora.cjs --help --json` in the installed version.
- [Contributing and running tests](.github/CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [Report a bug or request a feature](https://github.com/senqx/Agora/issues/new/choose)
- [Security and private reports](.github/SECURITY.md) · [Code of conduct](.github/CODE_OF_CONDUCT.md)

Keep the service on loopback. Workspace data lives in `data/`. Back it up before upgrading. The first command after an upgrade from 0.1 moves older data into it. Check what your providers and plugins can see before sharing code. A fresh clone contains no private workspace history or credentials.

## License and authorship

Agora was created by [senqx](https://github.com/senqx) and is licensed under the [Apache License 2.0](LICENSE). You can use, modify and distribute Agora, including commercially, under its terms.

[Attribution](NOTICE) · [Project governance](.github/GOVERNANCE.md) · [Name and logo guidelines](.github/GOVERNANCE.md#name-and-logo)
