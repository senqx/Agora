# Operations, storage and audit

[Operator guide](operator-guide.md) · [Models](models.md) · [Plugins](plugins.md) · [Decisions and recovery](decisions-and-recovery.md)

## Storage and operational recovery

All application data is stored in `data/` inside the installation folder. Treat the directory as private. The app is intended for a trusted, single-user machine. It has no general account or tenant isolation. Keep it bound to loopback. Do not publish the service or the inference API directly on a network. The local runtime does not provide remote authentication.

Version 0.1 kept these files beside `agora.cjs`. The first command after an upgrade moves them into `data/`. It stops without moving anything while a service from the old layout is running, or when a file exists in both places.

| Path in `data/` | Purpose |
|---|---|
| agora.models.json | Provider names and URLs plus assignment rules. No secret values are needed in this file. |
| agora.plugins.json | Enabled chat channels, message IDs, polling offsets and pending deliveries |
| Agora-teams.json, Agora-state.json, Agora-team-N.json | Team index, legacy state and per-team state. Includes saved team settings, library, messages and simulator tickets. |
| Agora-chat-N.json | Orchestrator conversations for team N |
| projects/index.json | Project briefs, criteria, status, team assignment and history |
| projects/N/journal.json | Live roster, session assignments, ticket records, question/answer history and digests |
| projects/N/tests.json | Approved acceptance tests for project N. See [formats](formats.md#session-files). |
| projects/N/artifacts/S/vV.html | Source for project N, session S, version V |
| projects/N/history/*.json.gz | Compressed session and project history |
| library/team-N/ | Generated Markdown, manifest and per-agent skill references |
| .agora-models/ | Downloaded catalog model weights and the inference runtime |
| .agora-runtime.lock | The running service for this workspace |
| Agora-run-N.json, Tideglass-N.html | Original controlled experiment reports and releases |

Browser local storage keeps the theme, selected controls and workspace arrangement. Keep the same host and port for the same browser preferences. [Contributing](../.github/CONTRIBUTING.md#find-the-right-code) maps the source folders.

Brief, criteria, selected agent initialization text, design, test material, generated source and peer findings can enter prompts. Only provide information the configured model may process. The shared library and files on disk are not automatically uploaded to providers. The runtime has no arbitrary filesystem tool, shell execution tool, git integration or repository editing capability. It produces one browser artifact. It does not yet edit a general multi-file application.

Model outputs are untrusted. Static checking is not a sandbox or a full security audit. The service returns candidate files as downloaded attachments and verifies their recorded hash. Inspect them before opening. Use an isolated browser profile without accounts or secrets, restrict network access and test against the acceptance criteria. Generated code can contain errors or unwanted behavior. Avoid running commands or installing dependencies suggested by generated HTML.

For a backup, stop work and shut down the server first. Copy the whole application data directory including models config, team files, journals and artifact subdirectories. Exclude weights and binaries if reproducible from separate verified downloads. Keep credentials outside the backup. Restore into an empty directory and start a single service. Do not share a writable data directory between concurrent server processes. Journal writes replace files using a temporary file. A crash between source creation and journal update may leave an unattached file. A session marked running without an active controller becomes Interrupted upon reading its journal. It is never treated as a successful vote.

### HTTP endpoints for local tooling

| Method and path | Effect |
|---|---|
| GET /teams, GET /projects | List current teams or projects |
| GET /models | Refresh provider IDs and report available teams, roles and bindings |
| POST /models | Register or remove a provider. |
| GET /teams/TEAM/models/ID | Read a member’s assignment, handoff context, busy flag and revision stamp. Use numeric IDs, including 0 for the orchestrator. |
| POST /teams/TEAM/models/ID | Send the stamp and action draft to request a note from the current model. Send the stamp, action switch, provider, model and notes to save the reviewed handoff. |
| POST /local | JSON op start or stop with numeric project and registry true. Resolve bindings on start. |
| GET /journal/N | Read the project journal or an empty object if there is no session |
| GET /artifact/N/S/V | Download a submitted version after digest verification |
| POST /projects | Create, assign, answer, finish, archive or continue. Updates include the latest project revision. |

Local writes use application/json and an Origin matching the printed HTTP host and port. Use the CLI for normal operation. The API is a local interface and can change. The earlier communication bridge for Teams, email, Slack or Telegram is independent of the model protocol bridge. It remains disabled by default and requires separately authenticated integration code. No external messages are sent by model registration.


## Timing a real project

Use the audit described below. For each session the phaseMilliseconds object gives elapsed wall time attributed to voting, writing, sourceReview and other. Voting begins when a question opens and includes all waits and retries until the decision. Writing covers Working or Repair to Submitted. Source review covers Submitted to Review. Other includes preflight, planning, design, acceptance scenarios, repair diagnosis and transitions. A stopped phase ends at the session end. A live phase is counted through the latest journal event only. Divide by 1000 for seconds. Compare phases across runs using the same model, roster, prompts and hardware. No estimate includes model download or setup before the session.

If a ballot is invalid twice the session stops. The round stays incomplete, even if some votes would already constitute a majority. Starting again creates a fresh session. A repair request targets the latest submitted artifact and checks its digest, so an intervening stopped vote without a submission does not destroy the candidate. No previous ballot is reused. Check outputLimitWarnings for partial short completions. This field counts recorded warnings only. Earlier versions did not emit them. The first and retry prompts request a short reason up to 18 words. A reason may exceed that length or reach a token cap. Inspect the raw recorded excerpts before treating them as evidence.

## Verify and audit

Run `node --run test` from the repository root or use the full test command in [Contributing](../.github/CONTRIBUTING.md#run-a-clean-checkout). The suite uses temporary workspaces and local fixture providers. Install a supported browser for executable testing. No downloaded model weights are required.

Run `node agora.cjs audit 4` to inspect project 4. Replace 4 with the project ID. A journal must already exist in the same directory. For a private machine-readable report, redirect stdout to a file in a location you control. The audit checks sequential event IDs, parseable times, eligible voter count under the saved policy, unique identities, full participation on closed decisions, consistent question and vote association, majority arithmetic and candidate digests. Pending rounds appear under incomplete. A running session can therefore have an incomplete round without a failure. For each completed round, dispatchMilliseconds measures the interval between the first and last Considering records. allDispatchedBeforeFirstBallot checks event order. Neither value measures the number of simultaneous inference slots. The audit checks structural consistency. It does not prove the truth of an answer, the origin of a response, the absence of tampering, or functional correctness of source code.

### Troubleshooting

| Symptom | Diagnosis and recovery |
|---|---|
| Browser cannot open the hub | Confirm the terminal is still running, the process printed a listening address and the port matches the URL. A second server can conflict with the first. |
| Model unavailable or connection refused | Start the inference process. Verify the configured port, /v1 path and model list from the controller's host. Use Refresh. An unloaded model may disappear from discovery. |
| Model appears online but chat fails | Verify chat-completions support, token permissions, requested output length and context window. Discovery is an inventory check only. |
| Model renamed or moved | Update the binding for each affected identity. Remove stale overrides before deleting the old provider. |
| 401 or 403 | Check authentication variables in the service process. Never put a token in a URL. The adapter rejects browser-origin requests. |
| A ballot is missing | Inspect the last event. A format retry is not a second vote. Confirm the answer begins with a single yes or no and includes a reason. Inspect any output-limit warning before interpreting an answer. |
| The model declines a reasonable proposal | Read the actual wording and reasons. Distinguish missing requirements from ambiguity about workflow. Change the question only for a justified correction. Preserve prior votes and label the changed run. Do not count retries as independent confirmations. |
| The output ends mid-file | Check context and token limits. Shorten the specification, use a server with a longer context or select a stronger model. Do not accept missing source silently. |
| Model too slow | Measure completion speed and prompt length. One inference slot serializes 21 requests. For a local server with parallel generation, choose a slot count that fits available memory while retaining enough context per slot. Check actual provider timings for overlapping generation. More slots do not guarantee a shorter round. Share a prompt prefix for caching. Do not hide elapsed time with a prerecorded replay. |
| Work stops after restarting | Open the project and choose Resume activity or run `node agora.cjs recover PROJECT`. Older journals without checkpoints require a new session. [Recovery details](decisions-and-recovery.md) |
| Approved candidate has defects | Preserve the exact hash and describe the defect. Use a correction request. Keep the project active until a human or independent test confirms it. |
| Votes appear to agree too often | Inspect shared evidence and model identities. Try a different provider for QA and an independently developed test suite. Consensus alone cannot estimate model accuracy. |
| No project movement on the map | Enter the project through Projects rather than a team-only URL. Check that the project is active and that the selected URL includes its numeric project ID. Use the Team activity chain to inspect events shorter than the poll interval. |



## Headless operation and waiting states

Start the loopback service in the application directory with `node agora.cjs serve`. Use a second terminal in that directory. The browser and CLI share the service and its admission, approval and voting rules. The server must remain running. Create a team from the supplied editable example. Change the name for subsequent teams. Agent order defines agent IDs, starting at 1. Group member numbers refer to those IDs. The orchestrator is reserved automatically. A validation failure during creation can leave a draft in Team Hub.

```sh
node agora.cjs team-new examples/team.example.json
node agora.cjs teams
```

The first team in an empty workspace has ID 0. Use the ID printed by `teams` below. These commands assume a [registered provider](operator-guide.md#setup-checklist) named `lab`. Use the exact model ID returned by `models`.

```sh
node agora.cjs models
node agora.cjs bind lab MODEL_ID TEAM_ID
node agora.cjs agents TEAM_ID
node agora.cjs chat TEAM_ID "Build a standalone interval timer with start, pause and reset."
```

Read the proposed action. If it matches the brief, use the returned approval token. Use the project ID from `projects` for `status`.

```sh
node agora.cjs apply TEAM_ID TOKEN
node agora.cjs projects
node agora.cjs status PROJECT_ID
```

Use `reject` in place of `apply` to decline it. For project-specific chat, append the project ID to both chat and apply commands. Alternatively create an explicit brief with `node agora.cjs project-new TEAM_ID Timer "Build a standalone interval timer" "Show seconds and reset"` and start the returned ID with `node agora.cjs run PROJECT_ID`.

**Waiting for input** means an agent has an outstanding dependency. In the live journal, states maps voter IDs to a status, reason and waitingFor list. Numeric entries identify agents. Zero indicates coordination or the decision barrier. Agents awaiting a Planner, design, tests, code or review update automatically. Each ballot temporarily supersedes normal work. A completed voter waits for the team outcome. When a session ends, the roster returns to idle. Blocked is a session outcome.

A non-voting model can explicitly request operator input by returning only `WAIT_FOR_INPUT Which time zone should the timer use?`. The request appears in the chain, task board and CLI status. Answer the shown request ID with `node agora.cjs answer 1 12 "Use UTC"` or the Answer button. A pending answer can be used once. The model resumes with the clarification. Later requests in that session receive the clarified objective. Two follow-ups are permitted per model assignment before blocking. Concurrent independent requests can finish. Voting waits for both outputs. No reply is inferred from silence. Use `node agora.cjs stop 1` to cancel. Restarting the service interrupts outstanding requests. The journal preserves their history. A new session does not resume the old model call.

### Library and storage

```sh
node agora.cjs publish 1 review.md skill
node agora.cjs library 1
node agora.cjs assign-skill 1 review.md '{"agents":[1],"groups":[],"roles":["Tester"]}'
```

Use a complete JSON target set. Agent targets refer to persistent member identifiers, which may differ from display numbers after roster edits. The setup API and library interface use the same target lists. The library in the team index is authoritative. The service generates a manifest, published Markdown in shared and per-agent references in agents/A01/skills.json under library/team-1. The manifest maps storage names to original document names and authors. Use publish or the library UI to make changes. Direct edits to generated files can be overwritten. Assignments organize the references. They do not grant models filesystem access.

On service startup, older project indexes, journals and source folders move into projects. The migrator stops if it encounters competing copies. Keep the project folder, library, team records, chat files and model settings private. The portable source tree ignores runtime data.

### History and deletion

```sh
node agora.cjs history 1
node agora.cjs history 1 session-1
node agora.cjs finish 1
node agora.cjs archive 1
node agora.cjs continue 1
```

Use the keys returned by history. Each ended live run, including a blocked or stopped attempt, creates a gzip JSON snapshot. Finish and archive create additional snapshots keyed by project revision. Each snapshot includes the project, full available journal, timestamps, votes, ticket state and per-agent counts of ballots, submissions, reviews and approved work. Counts do not measure correctness. Source files remain separately stored and referenced by digest. A project without a development run can have a null journal. Normal replay uses the retained journal. Continuing leaves prior compressed snapshots unchanged. This is a local record, not a signed or off-machine backup.

Explicit deletion with `node agora.cjs delete-project 1 "Exact project name"` removes the project folder including all its history and artifacts. Team-level chat remains. Tombstones preserve ID allocation. Local exports or previously copied files are outside that action.
