<picture>
  <source media="(prefers-color-scheme: dark)" srcset="Agora-Iris-17-dark.svg">
  <img src="Agora-Iris-17-light.svg" width="72" height="72" alt="">
</picture>

# Agora

A local workspace for teams of imperfect AI agents. Describe a project to the orchestrator, follow the work, and step in when the team needs a decision.

Agora runs in a terminal. The browser shows the team graph, tasks, files, chat and activity history. The current delivery workflow builds standalone browser applications. An approval means the result is ready for inspection.

## Start in a clean directory

Use Node.js 24 or later. Clone this repository or extract its ZIP into a writable directory. Open a terminal in the folder containing `agora.cjs`. There are no package dependencies to install.

```sh
node agora.cjs doctor
node agora.cjs serve
```

Open [Team Hub](http://127.0.0.1:4317/) and keep the terminal running. On Windows you can also double-click `Start-Agora.cmd`. An optional shortcut for a full checkout is `node --run start`.

1. **Connect a model.** Open Models to start a catalog model or add an existing local provider. Starting a catalog model can download a runtime and several gigabytes of weights. For a provider you already run, use the commands below.
2. **Create a team.** Describe the goal, review the suggested structure and initialize the agents. Select models and review the optional smoke test. The orchestrator coordinates without voting.
3. **Start a project.** Send your request in workspace chat. Review the proposed action before applying it. Watch the agents in Workspace or open Tasks to see open work sorted by priority.
4. **Resolve blockers.** When the orchestrator asks for direction, reply in chat or choose an option. The team follows your decision directly and reviews the resulting work. [How recovery works](#when-the-team-needs-you).
5. **Inspect the result.** Open Project Files or follow the launch instructions in the project README. Check important behavior independently, including unexpected input and failure cases.

### Use your own model

In another terminal, enter the **same installation directory**. Replace the port and model ID with your provider’s actual values.

```sh
node agora.cjs add lab http://127.0.0.1:1234/v1
node agora.cjs models
node agora.cjs bind lab "MODEL_ID"
```

This sets the default for unassigned agents. Use the workspace to change an individual agent. For other protocols or providers see the [adapter contract](Agora-Operator-Guide.md#provider-and-adapter-contract). Keep credentials in environment variables. Chrome, Chromium or Edge is required for browser verification. Set `AGORA_BROWSER` to the executable path if detection fails.

## When the team needs you

A proposal may run out of revisions, a repair may be declined, or the build may repeatedly fail checks. The orchestrator explains the issue and waits. Your reply becomes a requirement for the current session. It does not need a ballot. Approved work stays in place. New proposals still go through review and mandatory tests.

You can also respond from the terminal. Substitute the project and request IDs printed by `status`.

```sh
node agora.cjs projects
node agora.cjs status PROJECT_ID
node agora.cjs answer PROJECT_ID REQUEST_ID "Keep the existing interface and fix the failing calculation first."
node agora.cjs watch PROJECT_ID
```

Each reply applies once. Further attempts are bounded. If the issue persists, Agora asks again. A stopped process cannot resume a pending question. Use `pause` and `resume` for temporary breaks while the service stays running.

## How to interpret a result

Each decision has a private initial ballot, one anonymous exchange and a private final ballot. An unsupported objection stays in the audit as advice. Required executable failures block delivery regardless of the tally. A new test suite must demonstrate reproducibility and sensitivity before it can become authoritative. The [correction rules](Agora-Corrections.md) explain the exceptions for reference-backed failures.

The 95% admission threshold depends on model assumptions. Agreement with the team measures consensus. Use independently labeled cases and representative projects to measure correctness.

## Operations and verification

- Run `node agora.cjs help` for CLI commands. Use `node agora.cjs run PROJECT_ID --distributed` for staged development with a pilot and update.
- Set `AGORA_PORT` in both terminals to use a different port. Use the printed URL. Stop the idle server with Ctrl+C before backing up or upgrading.
- Keep this single-user service on loopback. Only install trusted adapters. Review provider policies before sharing code. Inspect generated files as untrusted input.
- Back up your private workspace separately. Git excludes run data, project and library directories, local models and credentials. A fresh clone has no team history or model bindings.

Run the full suite from a checkout with `node --run test` or use the explicit command below. The tests use fixture providers and temporary workspaces. No model download is required.

```sh
node --test Agora-tests.cjs portable.test.cjs smoke.test.cjs workflow.test.cjs
```

| Guide | Purpose |
|---|---|
| [Operator guide](Agora-Operator-Guide.md) | Providers, team setup, CLI, plugins and recovery |
| [Correction rules](Agora-Corrections.md) | Stages, reviews, test verification and repairs |
| [Orbit benchmark](Orbit-benchmark/README.md) | Reproduce the 15-voter staged experiment in a dedicated copy |
| [Estuary comparison](Estuary-benchmark.md) | Compare isolated 21-voter runs |
| [Review notes](Agora-Review.md) | Checks, limitations and rollout advice |

**Use a separate installation for Orbit.** Its setup and reset commands remove matching idle benchmark data.
