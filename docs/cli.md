# Agora command reference

[Walkthrough](user-guide.md) · [AI assistants](ai-guide.md) · [Operator guide](operator-guide.md)

Run `node agora.cjs COMMAND` from the installation directory. The command tables match this version’s CLI. Uppercase words are values to replace. Square brackets mark optional arguments. A vertical bar separates alternatives. Quote arguments containing spaces and JSON as a single argument.

## Discover the installed version

```sh
node agora.cjs --version
node agora.cjs --help
node agora.cjs help import
node agora.cjs watch --help
node agora.cjs --help --json
node agora.cjs help run --json
```

`-V` prints the version and `-h` is short help. Help does not need a running service. JSON help contains the release version and command entries with name, group, usage, description, aliases and a boolean `json` indicating whether `--json` is accepted. Other commands can already emit JSON by default.

**Exit codes.** Zero indicates success, 1 indicates a runtime or operational failure and 2 indicates invalid command syntax. A successful start or reply acknowledges the request. Check status to establish the outcome. Read diagnostics on standard error.

**Output.** Use `--json` wherever shown for scripts. `watch --json` emits one JSON object per changed snapshot. Most single-result operations such as `project-new`, `audit`, `import` and `check` already print JSON. Protect logs, particularly full status and audit output. Use `disputes` for counts without ballot contents.

**Service.** Use one terminal for `serve` and a second for commands. Discovery, local provider registration and binding, `bridge`, `doctor`, `audit` and `check` can run without the dashboard process. A separate model server is required for inference. Keep both terminals on the same workspace and port.

## Getting started

| Command after `node agora.cjs` | Effect |
| --- | --- |
| `doctor` | Check files, permissions, providers and browser support. |
| `serve` | Start the local service and Team Hub. |
| `models [--json]` | List model IDs from each provider. |
| `add NAME URL` | Register a local /v1 provider. |
| `bind NAME MODEL [TEAM [TARGET]]` | Set the global or team default. TARGET can be an exact role, an agent like A01, A00 for the orchestrator or Implementation for eligible distributed work. |
| `unbind [TEAM [TARGET]]` | Remove one binding. With no arguments this clears the global default. A team ID alone clears its default. |
| `remove NAME` | Remove an unused provider. |
| `bridge ADAPTER [PORT]` | Run a trusted local adapter. |
| `public [start\|start-gpu\|stop ID]` | List built-in models or manage a local model process. |

## Teams and projects

| Command after `node agora.cjs` | Effect |
| --- | --- |
| `teams [--json]` | List teams, states and voting seats. |
| `agents TEAM [--json]` | Show agent roles and assigned models. |
| `team-new FILE.json [--draft]` | Create a team from roles and agent instructions. Use --draft to review it or run a smoke test before launch. |
| `smoke TEAM [ACTION [ARG [OPTION]]]` | Inspect team readiness. Use suggest, stop, assign PROVIDER MODEL or run CASES.json [--distributed|--individual]. Distributed mode shares evidence. Individual mode evaluates each agent separately. |
| `launch TEAM [--reviewed]` | Launch a configured team. Use --reviewed only to acknowledge a smoke result you have examined. |
| `projects [--json]` | List projects, states and team IDs. |
| `project-new TEAM NAME BRIEF CRITERIA` | Create a project. Quote arguments containing spaces. |
| `tests PROJECT [FILE.json\|--clear] [--json]` | Show the approved acceptance tests. FILE.json replaces them. --clear lets the orchestrator draft new ones for your approval in the next session. See docs/formats.md. |
| `chat TEAM TEXT [PROJECT]` | Message the orchestrator. |
| `apply TEAM TOKEN [PROJECT]` | Approve an orchestrator action. |
| `reject TEAM TOKEN [PROJECT]` | Decline an orchestrator action. |
| `answer PROJECT REQUEST TEXT` | Reply to a pending question. Use its request ID from status or watch. |
| `finish PROJECT` | Mark the project finished. |
| `archive PROJECT` | Archive the project. |
| `continue PROJECT` | Reopen the project. |
| `delete-project PROJECT NAME` | Delete a project by confirming its exact name. |

## Work and review

| Command after `node agora.cjs` | Effect |
| --- | --- |
| `run PROJECT [--distributed [OPTIONS]]` | Start work. Without options the task workflow runs. --distributed selects the legacy workflow with shared investigation. Add --interfaces FILE.json for component contracts, or --resume for legacy integration reuse and --audit-grid for the experimental grid task. Use recover to resume an interruption. |
| `status PROJECT [--json]` | Show progress, model requests, disputes and questions. Pipes receive the full JSON snapshot. |
| `watch PROJECT [--json]` | Follow progress until the session ends. Ctrl+C only stops watching. --json prints one object per update. |
| `disputes PROJECT [--json]` | Show decisions resolved independently, by a team-approved orchestrator proposal, by you, or still pending. |
| `pause PROJECT` | Pause in memory. Use resume in the same process. |
| `resume PROJECT` | Continue a paused session. |
| `stop PROJECT` | Cancel the session. Use suspend to keep a recoverable checkpoint. On an interrupted project this discards the saved interruption. |
| `repair PROJECT REPORT` | Submit a quoted bug report. |
| `chain PROJECT` | Inspect the activity chain. |
| `history PROJECT [KEY]` | List or open archived activity. |
| `check PROJECT [SESSION [VERSION]]` | Rerun the approved tests locally. |
| `audit PROJECT` | Verify ballots, decisions and file hashes. |

## Recovery and transfer

| Command after `node agora.cjs` | Effect |
| --- | --- |
| `suspend PROJECT` | Save an interruption point and release the running session. |
| `recover PROJECT` | Verify and resume an interruption with the current team. |
| `export PROJECT FILE.agora.json [EVENT\|latest]` | Save private activity, including ballots. Choose a saved event or latest for the last verified step. Existing files are protected. Alias `save-activity`. |
| `import FILE.agora.json [--team NAME]` | Preview a trusted file. Add --team NAME to restore a separate team and project, then use recover. Alias `open-activity`. |

## Team resources

| Command after `node agora.cjs` | Effect |
| --- | --- |
| `library TEAM` | List library items and assignments. |
| `publish TEAM FILE [skill\|note]` | Publish a document or skill. |
| `assign-skill TEAM NAME TARGETS_JSON` | Assign a skill to agents, groups or roles. |
| `plugins TEAM [ID off\|notify\|chat\|answer\|control]` | Inspect or configure a communication plugin. |

## Choosing the right arguments

### IDs, files and prompts

- `TEAM` starts at zero and may be reused after deletion. `PROJECT`, `SESSION`, `VERSION` and `REQUEST` are positive IDs. Read live IDs before acting. `TOKEN` is the proposal ID from the orchestrator. It is unrelated to provider credentials.
- Use local UTF-8 JSON files for team definitions, cases and interfaces. The [team example](../examples/team.example.json) shows agent order and groups. Keep referenced `init.md` files under the team definition directory. Use [individual initialization](models.md#individual-initialization) to write scoped briefs.
- `NAME` in `add` is a lowercase provider name. `URL` is an HTTP loopback base ending in `/v1`. `MODEL` is a case-sensitive provider ID. See [binding precedence](operator-guide.md#binding-example), [authentication](operator-guide.md#authentication) and [adapters](models.md#provider-and-adapter-contract).
- For `assign-skill`, provide the saved filename and JSON such as `{"agents":[1],"groups":[],"roles":[]}`. Check the team’s current IDs before assigning. The [library guide](operations.md#library-and-storage) covers persistence and sharing.
- `plugins TEAM` lists configured connectors. `off` disables one, `notify` sends outbound updates and `chat` enables supported inbound messages too. Use `answer` to allow binding replies to pending questions on supported private channels. Use `control` to also preview, approve and reject project proposals, including starting development. Configure credentials and sender restrictions first. [Communication plugins](plugins.md)
- `history PROJECT` lists keys. Supply one returned `KEY` to open a past record. `chain` reads the linked activity. Neither command starts work.

### Smoke test variants

```sh
node agora.cjs smoke 0
node agora.cjs smoke 0 assign lab MODEL_ID
node agora.cjs smoke 0 suggest
node agora.cjs smoke 0 run cases.json --individual
node agora.cjs smoke 0 run cases.json --distributed
node agora.cjs smoke 0 stop
```

These are alternatives. Use `assign` on a draft. Inspect suggested labels before testing. Distributed smoke tests need a registered executable check for every case. With neither flag, Agora chooses distributed review when all checks exist. See [case format and admission](models.md#before-launch).

### Development variants

```sh
node agora.cjs run 1
node agora.cjs run 1 --distributed
node agora.cjs run 1 --distributed --interfaces benchmarks/orbit/interfaces.json
node agora.cjs run 1 --distributed --resume
node agora.cjs run 1 --distributed --audit-grid
node agora.cjs run 1 --distributed --resume --audit-grid
```

Choose one command. Use the Orbit interface file only with the matching [Orbit benchmark](../benchmarks/orbit/README.md). Component contracts require an Implementation binding. The experimental grid and legacy resume paths have separate prerequisites. See [recovery](operator-guide.md#recovery) and [the experimental grid benchmark](operator-guide.md#experimental-grid-benchmark). Use `recover` for an interrupted live workflow.

### Privacy and transfer

`export` saves a private copy and leaves live work running. To transfer responsibility, suspend first. `import FILE` only previews a trusted file. `import FILE --team NAME` creates a new team and project, subject to the team limit. Verify local model assignments and then use `recover NEW_PROJECT`. Keep the source copy until verification succeeds. See [transfer and limitations](decisions-and-recovery.md#move-activity-to-a-new-team).

For runtime variables, browser checks, storage and troubleshooting see the [operator guide](operator-guide.md).
