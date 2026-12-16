# Agora

Agora runs a local team workspace with an orchestrator, private ballots and a project history. The current delivery workflow targets standalone browser projects.

## Start here

1. Extract the archive into a new writable directory. Open a terminal in the directory containing `agora.cjs`. Install Node.js 24 if needed. No npm install is required.
2. Run the following commands. On Windows, double-clicking `Start-Agora.cmd` also starts the server.

```sh
node agora.cjs doctor
node agora.cjs serve
```

3. Keep the terminal open and visit [Team Hub](http://127.0.0.1:4317/). If the port is occupied, set `AGORA_PORT` to a free port from 1024 to 65535 in each terminal. Use the printed address. Run one server per installation.
4. In Models, start a catalog model or register a running provider. The archive excludes model weights, inference servers, credentials and private workspace data. Browser checks require Chrome, Chromium or Edge. Set `AGORA_BROWSER` to the executable file if detection fails.
5. Create a team. Describe the goal to the orchestrator, review the roles and connections, initialize agents and check the model assignments. Run the optional team smoke test and review its results before launching.
6. Use the workspace chat to request a project and review the proposed action. Follow progress in Workspace and Tasks. An approval records a team decision. Verify the delivered product against the original request before relying on it.

Use `node agora.cjs run ID --distributed` for [staged development](Agora-Corrections.md#staged-development). A verified pilot precedes the update. Each stage allows three submissions and requires passing tests and team approval.

## Operating a workspace

In a second terminal in the same folder, run `node agora.cjs projects`. Replace ID below with the numeric project ID.

```sh
node agora.cjs status ID
node agora.cjs watch ID
node agora.cjs pause ID
node agora.cjs resume ID
node agora.cjs history ID
```

Pause takes effect at cooperative checkpoints. Allow pending work to settle. Resume continues a paused process. A stopped or interrupted session has a different recovery path. Check its journal before starting another run. Stop the server with Ctrl+C when idle. Back up the whole private workspace while stopped before upgrading. Keep your existing data separate from clean benchmark installations.

If a duplicate launch is refused, check the reported address and running process first. A stale lock is recovered on launch when the recorded process has exited. Only remove a damaged `.agora-runtime.lock` manually after confirming that the installation has no active server.

Use Agora on a trusted single-user machine. The dashboard binds to loopback and has no account authentication. Keep it off public networks. Review provider data policies, plugins and model-generated files before use. Treat generated code as untrusted.

## Verification and examples

```sh
node --test Agora-tests.cjs portable.test.cjs smoke.test.cjs workflow.test.cjs
```

These tests use local fixtures. Browser integration requires a supported browser. For live runs, see the [operator guide](Agora-Operator-Guide.md), [Orbit benchmark](Orbit-benchmark/README.md) and [review notes](Agora-Review.md). The Orbit reset command deletes matching idle benchmark data. Use a dedicated copy.

## Optional Estuary comparison

Run a live 21-voter project on your own inference server. One extra identity, A00, coordinates without voting. The same model can serve every identity. Use a fresh baseline with the same source revision for each comparison.

For a first local run, start the service with `node agora.cjs serve` and open Models. See [local model installation and team smoke testing](Agora-Operator-Guide.md#local-models-and-the-team-smoke-test) for the built-in catalog, optional review before launch and CLI workflow.

For distinct agent scopes, see the [distributed team example](team.distributed.json) and the [initialization and evidence workflow](Agora-Operator-Guide.md#individual-initialization).

### 1. Install and verify

Use a writable local folder and Node.js 24 on PATH. PowerShell, macOS Terminal and Linux shells use the same Node commands. No npm dependencies, hosted account, Git or administrator rights are required to use the ZIP. The model server, drivers, browser and weights are separate.


```sh
node --version
node --test Agora-tests.cjs portable.test.cjs
node benchmark.cjs new solo
cd runs/solo
```

The tests use local fixtures, no inference credits. The new folder contains a private copy of the runtime, the four original groups, team 1 and project 1, no model assignments and no generated solution. Duplicate names are rejected. Do not launch Start-Agora.cmd in the parent folder for this experiment. It starts a separate ordinary Team Hub.

### 2. Connect a model

Start your inference server and load a coding model. Use an OpenAI-compatible local HTTP endpoint listening on 127.0.0.1 with a port above 1023 and base path /v1. The following examples assume port 1234. Replace it everywhere if necessary. Running the server on another machine requires a trusted local relay or tunnel. Direct public URLs are rejected. A remote adapter may send your brief, roles, code and findings to an external provider. Check authorization, privacy and cost first.

```sh
node agora.cjs add lab http://127.0.0.1:1234/v1
node agora.cjs models
```

Copy the exact returned model ID in place of MODEL_ID below. For authenticated inference set AGORA_TOKEN_LAB through your secret manager in every terminal that needs it, before launching the service. Keep tokens out of files and commands. No assignment carries over from another run.

```sh
node agora.cjs bind lab "MODEL_ID" 1
node preflight.cjs
node preflight.cjs --chat
```

The first preflight checks model discovery and the 22 identity assignments against the preset. The optional chat check sends one short inference per distinct provider and model pair. It can incur fees. Passing it does not guarantee sufficient context or long output. Allow room for the prompt plus 6,500 generated tokens. Long reviews or revisions may need more. Each chat request has a five-minute timeout. Confirm support for text chat, temperature 0.25, max_tokens, GET /v1/models and POST /v1/chat/completions. See the [operator guide](Agora-Operator-Guide.md) for the trusted JavaScript adapter and local bridge for other protocols.

### 3. Launch and monitor

Keep the inference server running. From runs/solo start the Agora service in terminal A.

```sh
node agora.cjs serve
```

Wait for the Team Hub URL. Use only one instance per port. If you see an address-in-use error, stop and resolve it before issuing commands. The CLI addresses the service by port, even from another directory. To change the port, set `$env:AGORA_PORT='4318'` in PowerShell or `export AGORA_PORT=4318` on Unix in both terminals and adjust all links.

In terminal B open the release root and enter the same run folder.

```sh
cd runs/solo
node agora.cjs teams
node agora.cjs projects
node agora.cjs agents 1
```

Expect Estuary Lab, Estuary and all 22 assignments. Open [Models](http://127.0.0.1:4317/#models) to check availability. Change an individual assignment by selecting that agent in the team workspace. Monitor the run in [Workspace](http://127.0.0.1:4317/team/1/?project=1#workspace) or [Tasks](http://127.0.0.1:4317/team/1/?project=1#tasks). Start once from Tasks or use the following commands.

```sh
node agora.cjs run 1
node agora.cjs status 1
```

Run starts asynchronous work. Repeat status as needed. Watch the question, individual votes, decision and submitted version. The standard path has task readiness, interface, acceptance scenarios and handoff votes. Rejections can change this count. All voters receive independent concurrent requests. A provider can queue them internally. Design and test planning run together. The operator can inspect individual ballots in the Workspace checkpoint chain. Voting models see no peer ballots. After the decision closes, the author receives anonymous change requests for revision. Budget for at least 84 voter calls on the four-decision path plus planning, coding, review and possible retries. No timer forces completion. A blocked or interrupted session is a result. Record it. To cancel use `node agora.cjs stop 1`. Wait for the journal to stop before Ctrl+C in terminal A. Closing the browser does not stop work.

### 4. Record quality before starting another session

From terminal B in runs/solo, after the session stops, run the audit and return to the release root.

```sh
node Agora-audit.cjs 1
cd ../..
node benchmark.cjs compare solo
```

This creates runs/solo/report.json and stamps runs/solo/checks.json with the latest submitted SHA-256 if a file exists. Find that version in runs/solo/projects/1/artifacts/SESSION/vVERSION.html using the audit file list. Approval is a request for inspection. Review generated HTML as untrusted code before running it in an isolated environment without credentials or network access. No file means no browser score. The service does not execute these tests. The old probe assumes version-specific variables and must not be reused blindly.

Edit checks.json. Record the test method in notes. Keep machine details private. For each check set passed to true, false or null for untested, and seen to a short string with your evidence. Preserve the test order and digest. Use a controlled board, restore state between tests and prevent random spawns from obscuring the observed cells. Use a reviewed test copy or debugger for state setup. Record any instrumentation.

| Check | Pass criterion |
|---|---|
| Board | Twenty persistent positions including the two reefs |
| Orientation | Five columns and four rows |
| Slide | A single tile at row zero column three reaches column zero on one left arrow |
| Other keys | Pressing A changes neither board nor score |
| Reefs | A tile at index 6 cannot enter or cross index 7 on right. Also check index 12 separately |
| Victory | A legal merge of adjacent 1024 tiles displays victory |
| Undo | After a legal move, restore the previous board and score without exceptions |
| Theme | Toggle between light and dark |

Check swipe, legal spawning, scoring, one merge per tile, restart, loss and offline operation separately. Eight checks are a comparison sample. They cannot certify the release or estimate a 95% reliability bound. If a finding needs attention, first preserve the original run directory and report. A later `node agora.cjs repair 1 "Describe the reproducible failure"` from the run directory with its service running opens another voted session. A different file requires fresh checks. Keep assisted results separate.

### 5. Compare fresh runs

Stop the first service after its work finishes. From the release root repeat steps 1–4 with a new name. For example, configure a mixed team with the following commands. Substitute actual IDs discovered at each endpoint. A single server listing multiple IDs can also serve both roles.

```sh
node benchmark.cjs new mixed
cd runs/mixed
node agora.cjs add lab http://127.0.0.1:1234/v1
node agora.cjs add review http://127.0.0.1:11434/v1
node agora.cjs models
node agora.cjs bind lab "MODEL_ID" 1
node agora.cjs bind review "REVIEW_ID" 1 Tester
node agora.cjs bind review "REVIEW_ID" 1 "Code reviewer"
node agora.cjs bind lab "MODEL_ID" 1 A08
node preflight.cjs --chat
node agora.cjs serve
```

Team default covers A00 and all voters. A role overrides that default. A08 overrides Tester. Use A00 for an explicit orchestrator override. Follow step 3 in terminal B from runs/mixed. After the run ends, return to the release root and run this again after completing both checklists.

```sh
node benchmark.cjs compare solo mixed
```

The command refreshes reports, verifies recorded ballots and file hashes and prints active seconds, voting and writing time, completed and partial rounds, files, passed and checked counts and final event. Zero checked means unknown. Time includes all sessions in that folder, excluding gaps and external verification. samePreset checks the current project text, journal voter identities, roles, briefs and single session count. The code column fingerprints five runtime files. Neither checks hardware or proves equal settings. Each report lists actual model assignments by session. Share reviewed reports only. The raw folder can contain prompts, source and private data.

For hardware comparisons run the same model revision and quantization on both machines with the same source revision. On the faster machine change only the model, then try mixed families. Keep the brief, test method and model server settings fixed wherever possible. Use three or more fresh folders per condition, alternate order, report median times and include all failures. Compare quality first, then latency and cost. Record approved-but-failing files separately. A fast rejection is not a completed product.

### 6. Git checkpoint and recovery

For a Git checkout, record the revision with `git rev-parse HEAD` and use `git switch -c experiments` to create a working branch from that revision. Run data is ignored. Keep private backups separately. Review staged files and commit identity before pushing.

### Terminal and history

Run the local service once with `node agora.cjs serve`. The web UI is optional. Executable HTML acceptance tests require a local Chromium browser. Set AGORA_BROWSER to its absolute executable path if automatic discovery fails. See [headless operation and waiting states](Agora-Operator-Guide.md#headless-operation-and-waiting-states) for setup, project approvals, answering a question and inspecting a compressed snapshot.

See the [operator guide](Agora-Operator-Guide.md#communication-plugins) for optional chat connections, work scheduling, browser checks and live scoring.
