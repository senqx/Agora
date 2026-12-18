# Agora operator guide

[Quickstart](../README.md#quickstart) · [Models](#local-models-and-the-team-smoke-test) · [CLI](#terminal-reference) · [Team workflow](workflow.md) · [Review](#parallel-work-and-private-voting) · [Recovery](#operator-direction) · [Troubleshooting](#troubleshooting)

## Start here

Agora is a local Node.js service with a browser control panel. The service owns the project journal, model calls, votes and output files. Closing a browser tab does not stop a running team. Stopping the service interrupts live work.

This version has two kinds of work. A **project opened through Projects** can ask real models to develop a standalone HTML application. **Team-level task simulation** remains available for experimenting with policy and reliability. It generates simulated decisions and never calls a model. The older Tideglass regression harness is retained for historical comparisons. It assembles fixed sources. Estuary uses the project runner and starts from the written brief.

### Setup checklist

1. Clone [Agora](https://github.com/senqx/Agora) or extract the repository ZIP to a new writable directory. Keep the included filenames and capitalization. Keep existing workspaces separate. No package installation is needed.
2. Use Node 24 or later. The runtime uses built-in modules and should run on Linux or macOS. Test your host before a presentation. The bundled code does not include a model, OS-specific AI server, credentials or personal project history.
3. Start a local inference server that speaks the model contract below. Keep it on loopback. Its address must be reachable **from the Node process**. A terminal inside a container, virtual machine, remote SSH session, WSL or managed desktop environment may have a different loopback interface.
4. In a terminal in this directory, run the following commands. Replace the address and model ID with your own.

```sh
node --version
node agora.cjs add studio http://127.0.0.1:1234/v1
node agora.cjs models
node agora.cjs bind studio YOUR_EXACT_MODEL_ID
node agora.cjs serve
```

5. Leave the last command running. Open [Team Hub](http://127.0.0.1:4317/). Use another terminal in the same directory for status and control. The optional Windows launcher is Start-Agora.cmd. Run one instance per data directory.
6. Create a team. Describe the goal, choose a focus, answer the model question, select in-app chat and inspect the orchestrator's suggested roster. Edit or build the team manually. Give every agent an assignment, choose colors for ordinary roles, complete the simulated admission check and launch the workspace.
7. Open [Models](http://127.0.0.1:4317/#models) to check available models or add a provider. Team Hub shows how many agents use each model. Open the team and select an agent in Workspace to set or change its model. Check the orchestrator separately.
8. Open [Projects](http://127.0.0.1:4317/#projects), create a project and supply a brief and acceptance criteria. You can save it unassigned, then assign a launched team. Answer any clarification through its project card. Select Workspace or Tasks. Use Local model or Start development to review the resolved assignments. Confirm the start once.
9. Watch the question, responses and assignments in either view. Select a checkpoint in Team activity or open the ticket to inspect the sequence. An approved file still needs a functional review. Download a version, examine the source and test in an isolated browser before using it.
10. Finish the project after reviewing the result. Review history becomes available on the project. Archive it to clear active work, or continue it to retain its history. The team remains available. A new model session starts a new implementation from the brief. It does not automatically edit the last artifact.

## What connects to what

| Object | Meaning | Example |
|---|---|---|
| Provider | Named server that handles inference | lab |
| Endpoint | Base address used by the server process | http://127.0.0.1:1234/v1 |
| Model | Exact identifier reported by that provider | example-model |
| Agent | Team identity with a role, assignment and history | A07, tester |
| Binding | Rule that resolves an identity to a provider and model | team 1, A07, lab, example-model |
| Project | Reusable brief and acceptance criteria assigned to a team | Estuary |
| Session | One live attempt with a frozen mapping and its own version numbers | session 1 |
| Decision | One binary question and the full set of agent answers | Should we adopt this design? |
| Ticket | Work authorized by a creation ballot | L1 |
| Artifact | A versioned candidate with a SHA-256 digest | session 1, v2.html |

The roster is supplied by the team. A provider advertises **model IDs**, never team membership. A single model server can queue concurrent requests behind one inference slot. Distinct agent identities send different prompts. They may share weights, weaknesses and context from the same task. A model count is not a measure of independence.

### Terminal reference

[First project walkthrough](user-guide.md) · [Complete CLI reference](cli.md) · [AI assistant guide](ai-guide.md)

Run commands from the directory containing agora.cjs. A terminal from Codex, Claude or another host can run these commands when it has Node, the same directory and permission to access localhost. This is not a way to reuse a host's desktop sign-in, subscription, memory, tools or credentials. A terminal host without the required inference endpoint can still manage a running Agora installation.

Use `node agora.cjs help` to browse commands, `node agora.cjs help run` or `node agora.cjs run --help` to check one command, and `node agora.cjs --version` to identify the installed release. Help works with the service offline.

Append `--json` to `teams`, `agents`, `models`, `projects`, `status`, `watch` or `disputes` for scripts. Status also returns JSON when piped. Watch prints one JSON object per changed snapshot in this mode. Ctrl+C stops the watcher and leaves development running. Usage errors exit with code 2. Operational failures exit with code 1. Diagnostics go to standard error.

| Command after node agora.cjs | Behavior |
|---|---|
| serve | Starts the hub, API, workspace and task service in the foreground. Ctrl+C stops this instance. |
| add NAME URL | Registers a named endpoint. This does not download weights, launch inference or confirm connectivity. |
| models | Checks each registered provider and prints the IDs it advertises. With no registrations, probes the conventional 11434 and 1234 ports without saving them. |
| bind NAME MODEL | Sets the global default for future sessions. |
| bind NAME MODEL TEAM | Overrides the default for one numeric team ID. |
| bind NAME MODEL TEAM ROLE | Overrides that team default for the exact role name. Quote names containing spaces. |
| bind NAME MODEL TEAM A07 | Overrides the agent. Use A00 for the orchestrator and zero-pad single digits. |
| unbind TEAM A07 | Removes an individual override. The next applicable rule takes effect. |
| unbind TEAM ROLE | Removes a role override. |
| unbind TEAM | Clears that team default. Other overrides remain. |
| unbind | Clears the global default. |
| remove NAME | Removes an unreferenced provider. Unbind it first. |
| teams | Lists team IDs, names, statuses and voting agent counts. |
| agents TEAM | Shows the roster and resolved provider, endpoint and model. Unassigned means no binding. Use models to check reachability. |
| projects | Lists project IDs, states and assigned teams. |
| run PROJECT | Starts one real session. The acknowledgement means the request was accepted. Follow status for the actual result. |
| status PROJECT | Show current progress, dispute counts and pending questions. Use --json for the full snapshot. |
| watch PROJECT | Follow the current checkpoint, work, questions and voting progress. |
| disputes PROJECT | Show the project’s disputes. Independent counts mandatory check outcomes and investigator-confirmed evidence. Orchestrator counts proposals approved by the team. User counts binding replies to disputes. Pending counts unresolved cases. |
| stop PROJECT | Cancel the current session. An inference server may still finish an outstanding request. |
| suspend PROJECT | Interrupt the current session and keep its recovery checkpoint. |
| recover PROJECT | Verify and continue the interrupted activity. |
| export PROJECT FILE.agora.json [EVENT\|latest] | Save a private copy of the current session or a [specific recovery point](decisions-and-recovery.md#restore-a-completed-step). Also available as save-activity. |
| import FILE.agora.json [--team NAME] | Preview a saved team or restore it to a new team and project. Also available as open-activity. |
| bridge MODULE PORT | Runs a trusted CommonJS adapter on a separate loopback port. Keep this process running while using it. |

The default port is 4317. Set AGORA_PORT in all relevant terminals before starting the service or querying it. Use `$env:AGORA_PORT='4320'` in PowerShell or `export AGORA_PORT=4320` on Linux. Adjust browser URLs accordingly. Run each workspace command from the installation that owns the server. The CLI checks `.agora-runtime.lock` and sends the expected instance ID with each request to guard against using the wrong copy. The ID is a routing check. It provides no account authentication.

### Changing an agent’s model

In Team Hub, each agent counts once under the effective model, including inherited defaults. Unassigned agents have no binding. A00 is shown separately and does not vote. The overview shows configuration. Check Models for current availability.

1. Add the destination server in Models and confirm it advertises the desired ID.
2. Open the live team Workspace while the team is idle. Select the agent or orchestrator and choose **Change model** or **Set model**.
3. Review the prior note and assigned skill filenames. You can ask the outgoing model for a draft based on its responsibilities and up to six recent recorded work entries across this team’s projects. Review the draft for accuracy and sensitive details. You can write the note yourself if the outgoing server is offline.
4. Select a different connected model and save. If team history or configuration changed, reopen the agent first. The change applies only to that agent on this team. Past sessions keep their recorded assignments.

The note is stored locally in agora.models.json. Work prompts can include that note, current skill references and recent work from the same project. Skill bodies and private ballots are excluded from the handoff. This transfers written context only. It does not train the new model. Terminal bind and unbind commands are direct configuration edits and bypass the guided handoff. Use them for initial setup while idle.

### Binding example

```sh
node agora.cjs add studio http://127.0.0.1:1234/v1
node agora.cjs add lab http://127.0.0.1:11434/v1
node agora.cjs models
node agora.cjs bind studio MODEL_A
node agora.cjs bind lab MODEL_B 6
node agora.cjs bind studio MODEL_C 6 "Code reviewer"
node agora.cjs bind lab MODEL_D 6 A08
node agora.cjs bind studio MODEL_E 6 A00
node agora.cjs agents 6
```

For team 6, a specific identity wins, then an exact role, then the team's default, then the global default. In this example A08 uses MODEL_D even if that agent has the Code reviewer role. The orchestrator uses MODEL_E. An unavailable override blocks preflight rather than silently changing the intended model. Refresh Models after loading or unloading weights. Model IDs are case-sensitive. A model appearing in a list does not guarantee support for a particular request size or prompt format.

Server names use a lowercase letter followed by up to 31 lowercase letters, numbers or underscores. Registration accepts HTTP on localhost or 127.0.0.1 with an explicit port at least 1024 and path /v1. No URL credentials, fragments or query strings. localhost is normalized to 127.0.0.1. Registration and assignment are separate so a disconnected server can be configured before it starts. The web catalog lists reachable IDs and preserves unavailable bindings. There is no persistent cache of every unloaded model.

### Authentication

If a local service requires a bearer token, set AGORA_TOKEN_ followed by the uppercased provider name in the environment of Agora and any terminal that performs discovery. For studio the key is AGORA_TOKEN_STUDIO. Set it through your own secret manager or terminal environment. Do not paste secrets into project text, model IDs, URLs, logs or the config file. Restart the service after changing its environment. Register a token-bearing provider from the CLI. The web form cannot create a provider whose matching token variable is already set.

## Local models and the team smoke test

Start the service with `node agora.cjs serve`. Open Models in Team Hub or run the following commands in another terminal in the same directory.

```sh
node agora.cjs public
node agora.cjs public start qwen08
node agora.cjs public
```

Choose qwen08 (Qwen3.5 0.8B), gemma1 (Gemma 3 1B IT), coder15 (Qwen2.5 Coder 1.5B Instruct) or qwen2 (Qwen3.5 2B). Review the linked model terms before installing. The first start downloads the selected Q4_K_M weights and a compatible llama.cpp runtime using curl and tar. The catalog pins revisions and verifies SHA-256 before use. Allow room for the download, the archive, the unpacked runtime and inference memory. Retrying resumes a partial download. If verification fails, check the file in .agora-models before replacing it. Preserve this private cache between restarts. You can set AGORA_LLAMA_SERVER to an absolute path to your own trusted executable.

Wait for Ready before assigning work. The first local model supplies the global default only when no bindings exist. Other providers remain available through Add model and the adapter contract below. Use Workspace to change an individual member after launch. Local servers listen on loopback starting at port 11920. Set AGORA_PUBLIC_PORT before first use to choose another base. AGORA_PUBLIC_SLOTS controls parallel contexts per model (1–8, default 2, 16384 tokens each). Start with one slot on memory-constrained systems. Each loaded model uses additional memory. AGORA_MODEL_SLOTS separately controls simultaneous smoke requests (default 2). More simultaneous requests can increase latency.

Stop an idle model with `node agora.cjs public stop qwen08`. Stop preserves bindings and weights, so callers need to wait for another start. Exiting the service closes its managed inference children. Active installations with cached weights resume on startup. Independently hosted providers stay under their owner's control. Avoid stopping the service during work.

### Reading the smoke score

**Agora accuracy** is the percentage of labeled cases where the final team decision is correct. Every case has equal weight. A complete decision requires all ballots and a strict majority. An incomplete decision stays in the denominator and earns zero credit. Report incomplete cases separately from wrong answers. When pooling runs, divide the sum of correct decisions by the sum of case counts. Repeated questions do not become independent observations.

In individual mode the first ballot stays private. Each NO triggers a private follow-up. For proposals without a registered executable check the voter must name the requirement and the specific failure. Agora retries an unusable explanation once. An explicit statement of uncertainty counts as approval. A missing response or unreadable ballot leaves the decision incomplete. Open Reviewed examples and expand Rejection feedback to inspect objections, including those from minority voters. This is a format and content screen. A model can still make a false claim. Check it against the proposal. Earlier test records may have no reasons.

The smoke CLI returns agoraAccuracy and results. Each voter has parallel arrays indexed by case. The initial array stores the first private choice, answers stores counted ballots, defaulted marks approvals due to uncertainty or unsupported objections, and reasons contains requirement, failure and attempt for each recorded rejection. Missing values are null. No other voter receives these data. Live projects ask for a supported objection and default explicit uncertainty to YES. They use their own ballot with an inline reason and send objections to the decision maker after voting closes.

### Individual initialization

Run `node agora.cjs team-new examples/team.distributed.json --draft` with the service running. This example uses a nonvoting A00 and 21 voting seats. Each seat has its own scope under `examples/profiles/A00/init.md` through `examples/profiles/A21/init.md`. To customize the team, copy the definition and its profiles directory together and edit the files in that copy. A00's brief guides orchestration. Voter briefs describe different responsibilities such as input handling, threshold behavior and test coverage.

The orchestratorInit field and each agent's initFile are relative to the team definition directory. Use UTF-8 files named init.md with 1–2500 characters. Agora imports a snapshot before creating the team. An initFile takes precedence over an inline brief. The original files are not watched. An existing team's responsibilities are still editable in Agora. Team creation uses the current provider bindings. Assign models through the normal team workflow or bind individual seats with the CLI.

When the team library is published, Agora writes derived profiles alongside skills in `library/team-ID/agents/Axx/init.md`. These are inspection copies. Changing a library copy does not change model instructions. Agora checks the previous snapshot hash before updating its copy and preserves locally modified files. Use distinct, relevant tasks to differentiate agents. Different profiles cannot guarantee independent mistakes.

### Distributed investigation and private voting

Smoke suites where every proposal matches a registered executable check use distributed investigation by default. An unregistered or mixed suite uses the individual workflow below. To select a mode explicitly, run one of these commands with the ID of an initialized team. The distributed option fails if even one check is missing.

```sh
node agora.cjs smoke 1 run cases.json --distributed
node agora.cjs smoke 1 run cases.json --individual
node agora.cjs smoke 1
```

1. Agora uses a deterministic permutation of each case's typed domain. Every seat gets one scheduled input. Assignments repeat only once the domain is exhausted. The allocator sees the proposal and permitted inputs, with no expected label.
2. Each model receives its own brief, team goal and proposal. It proposes a test input and gives a preliminary judgment. Invalid or duplicate inputs contribute no new coverage. The runner executes only the registered reference and candidate. A preliminary judgment never counts toward the final vote.
3. For each proposal the service waits for all investigators. It deduplicates failing inputs, removes authorship and discards peer opinions. A voter cannot see another voter's choice, reason, identity as a discoverer or running total.
4. The runner re-executes every shared failing input for every seat. A fresh, private model call receives one reproduced failure, or its own scheduled execution when no failure was found. It receives no chat history, peer prompt or prior ballot. Shared evidence does not force a vote. An unsupported NO or explicit uncertainty counts as approval. A missing final response or failed verification leaves the decision incomplete. A00 does not vote.
5. Agora closes the vote with the normal strict majority after all required responses. The local operator can inspect reports. The shared evidence section shows typed inputs and observed outputs. Agents have no access to this report through their prompts. Protect local reports and provider logs if separate people administer the models.

The smoke report includes per-case coverage, anonymous shared failures, preliminary and raw final choices, counted answers and default approvals. The progress total is two steps per voter per proposal. Inspect the error count and missing values before interpreting a result. The registered reference is a trusted dependency. A passing smoke suite measures the selected cases under that dependency. It cannot establish general reliability. Live project ticket votes continue using the project runner and its separate browser checks.


### Individual executable rejection evidence

The smoke runner matches the exact proposal text after trimming outer whitespace to a registered check. The bundled JavaScript review cases are in src/evidence.cjs. Under Reviewed examples, look for Executable check. Other proposals use the written reason workflow. Live project reviews retain their project-specific tests and inline objections.

A rejecting agent supplies a JSON input, expected reference result and predicted candidate result. The service checks membership in the permitted input set, executes both local functions and compares the predictions with their outputs, including types. Both predictions must match and the two outputs must differ. Only the submitted input is evaluated. No expected label is provided to the voter. A failed attempt returns the status and submitted claim privately for one retry. If the model supplied a well-formed objection but could not substantiate it, the vote defaults to YES. An out-of-domain input, two equal outputs or a wrong prediction cannot justify a rejection. When neither attempt is usable because of malformed data or provider errors the ballot remains incomplete. A default approval says nothing about whether the proposal works. YES votes remain unchanged. An objection verified by execution counts as one ballot. It does not override the majority.

The smoke report records executable flags by case and evidence attempts by voter and case. The UI shows predictions and measurements in reference / candidate order. A verified mismatch only establishes a defect if the reference and input domain accurately represent the requirement.

To add your own cases, set AGORA_EVIDENCE_MODULE to the absolute path of a trusted CommonJS file before starting Agora. It runs with service privileges. Only load code you have reviewed. Use deterministic, bounded, synchronous functions with no side effects. Inputs may be safe integers or strings of up to 24 characters. Both functions must return a safe integer or boolean. For example, register a boundary defect with this module.

```js
module.exports = [{
  text: 'Allow at most three items. Proposed check is count < 3.',
  domain: [0, 1, 2, 3, 4],
  reference: count => count <= 3,
  candidate: count => count < 3
}]
```

Use the same text in a balanced smoke suite. Input 3 should yield true for the reference and false for the candidate. Changing the text requires updating the registration. Rerun after changing the verifier or its domain. Model replies and submitted proposals are always data.

### Before launch

Initialize every member, then open Team smoke test on the final setup screen. Existing teams can use Settings. Check the team goal and models. Draft teams can set a team default, which takes precedence over global assignments. Individual and role assignments for this team still win.

1. Enter 4–20 distinct decisions in pairs with equal numbers of expected approvals and rejections. Use concrete examples with enough context for a cold reviewer. Include realistic edge cases such as a test that would pass even if a reset button were broken.
2. Optionally ask the orchestrator for draft examples. Check every label and edit ambiguous proposals. Keep a separate set of new cases for retesting. Reusing tuned cases inflates confidence.
3. Run the test. Each voter receives its role, brief, goal and proposal independently. The expected answer stays with Agora. A00 coordinates and never votes. A missing or malformed response leaves that decision incomplete. Stop lets in-flight calls finish.
4. Inspect agent matches and missed examples. A voter needs at least 75% on approvals and 75% on rejections separately. The team needs all ballots and at least 95% correct strict majorities. With fewer than 20 examples even one team error triggers review. These thresholds flag a small sample for human review. They do not certify future reliability.
5. Edit a brief or model and rerun, or explicitly keep the configuration. You can also skip the test. The existing modeled launch floor still applies. Smoke scores compare against human labels. Workspace agreement compares against team outcomes. Shared mistakes can produce high agreement and poor results.

For the terminal, save a UTF-8 JSON array as cases.json. Each item has a text string and a boolean yes. The following example is for a team implementing an offline counter that starts at zero and increments by one.

```json
[
  {"text":"Display 0 before the first click.","yes":true},
  {"text":"Load the required script from a remote server.","yes":false},
  {"text":"After two clicks assert the displayed count is 2.","yes":true},
  {"text":"Add two on every click.","yes":false}
]
```

Use a matching team specification. Replace 1 with the returned identifier.

```sh
node agora.cjs team-new examples/team.example.json --draft
node agora.cjs smoke 1
node agora.cjs smoke 1 suggest
node agora.cjs smoke 1 run cases.json
node agora.cjs smoke 1
node agora.cjs launch 1
```

Use `smoke 1 assign PROVIDER MODEL` for a draft default, `smoke 1 stop` to cancel and `launch 1 --reviewed` only after reviewing a warning. Poll until complete. The latest result replaces the previous local Agora-smoke-ID.json. Save the CLI output separately for comparisons. A change to team context or assignments can mark it stale. Replacing weights behind an unchanged model ID requires a manual retest. Examples go to the providers you assigned and stay in local results. Keep sensitive content out of prompts and Git.


## Low-effort Codex and Claude bridge

Use the installed, authenticated CLIs. Set the model IDs supported by your account. Omit either variable to serve just one provider. For example, start a Codex bridge in one terminal with

```sh
AGORA_CODEX_MODEL=gpt-6.3-astra,gpt-6.2-sol,gpt-6.1-terra,onprem/Qwen3.8-Flash-Next,claude-sonnet-5,claude-opus-4-8 node agora.cjs bridge examples/cli-adapter.cjs 11888
```

Each variable accepts comma-separated model IDs. The example uses a managed Codex provider with access to all six IDs. For a separate Claude CLI, move its model IDs to `AGORA_CLAUDE_MODEL`. In another terminal, register the bridge once and start Agora with consensus voting.

```sh
node agora.cjs add cli http://127.0.0.1:11888/v1
node agora.cjs bind cli gpt-6.2-sol
node agora.cjs models
AGORA_MODEL_SLOTS=2 node agora.cjs serve
```

Use Models to override individual roles. Each request launches a fresh CLI process and sends the transcript to that provider. The model list reflects configuration. Test actual access before starting a team. Output budgets and schemas are prompt instructions. A full project can make hundreds of calls even at low reasoning effort.

## Provider and adapter contract

Direct registration supports two standard JSON operations. For endpoints identified as llama.cpp, the project runner requests streaming chat completions and accepts a standard JSON response as well. A streamed implementation should send text deltas, a finish reason and the final `[DONE]` event. Use a generic adapter for a provider that cannot support llama.cpp requests.

1. GET /v1/models returns an object containing a data array. Each item has a string id.
2. POST /v1/chat/completions accepts the chosen model, system and user messages, temperature and max_tokens. It returns choices[0].message.content as nonempty text and should supply finish_reason. Long implementation responses ending in length are rejected. A reasoning-only, tool-only, multipart or empty response does not satisfy the contract.

```json
{"data":[{"id":"my-coder"}]}
```

```json
{"model":"my-coder","messages":[{"role":"system","content":"Review this implementation."},{"role":"user","content":"Does the button have a label?"}],"temperature":0.25,"max_tokens":80}
```

```json
{"choices":[{"message":{"role":"assistant","content":"YES. The button has a visible label."},"finish_reason":"stop"}]}
```

For a different API, use a local gateway. The included examples/ollama-adapter.cjs illustrates a native adapter. For a server with a compatible /v1 API, registration alone is simpler.

```sh
node agora.cjs bridge examples/ollama-adapter.cjs 11888
```

In another terminal, run `node agora.cjs add native http://127.0.0.1:11888/v1`, then `node agora.cjs models`. Bind the desired model. The example connects to the native Ollama service already running on 127.0.0.1:11434. It does not install Ollama.

A trusted CommonJS adapter exports two async functions. models() returns a list of strings. chat(request, signal) converts the request to its provider's format and returns a string or an object with content, finish_reason and optional usage. For token reporting, pass through prompt_tokens, completion_tokens and total_tokens when available. Pass the abort signal through when possible. Translate provider timeouts, context length and truncation explicitly. The bridge rejects browser-origin requests and unknown models, limits request size and returns an error on adapter failure. It executes code with the operator's account permissions. Only start code you have reviewed. Do not take a module path from a prompt or URL.

This design also permits a gateway to reach a hosted service. In that case the gateway's token, vendor terms, data transfer, billing, retention and retry behavior are the operator's responsibility. A loopback URL does not prove that a gateway keeps data local. No hosted inference account is built in. Do not assume support for a vendor merely because a desktop app is installed.

## Lifecycle and review protocol

### Team setup and project intake

The sole orchestrator has an amber conductor and a protected role. The other identities have animal portraits. Team setup uses a rule-based assistant. The live model orchestrator begins after project start. Team selection and configuration are operator decisions. They do not generate artificial review votes.

A project has a name, brief, acceptance criteria, an optional assigned team and a revision number. Unassigned projects are saved independently. An assigned brief shorter than 15 trimmed characters, or criteria shorter than eight, triggers a clarification. This is a length-based intake check. It cannot determine whether a long specification is actually clear. A clarification response is saved along with the resulting status. A concurrent edit with a stale revision is rejected. Refresh and reapply the change.

Choose an active, launched team. An odd roster of at least three and a passing simulated admission gate are required. The admission gate models assumptions about performance. It cannot certify the accuracy of a new endpoint. The runner freezes the model selection for the session. Use the same roster when continuing a live project. Start a separate project after altering the team's roster or instructions. One active local session is allowed per team.

### Execution sequence

| Stage | Actor | Evidence or effect |
|---|---|---|
| Connection | Service | Resolve every binding, including the orchestrator. Check each provider's model list. Stop if any assigned ID is missing. |
| Objective | A00 | Record the approved goal and delegate planning without a ballot. |
| Planning | A00 | Build a dependency graph from the brief, roster and available skills. |
| Creation vote | Voting agents | Review the proposed scope before work starts. The user’s goal and directions never go on the ballot. |
| Assignment | Service | Select the first engineering or developer role as author, the first distinct tester or QA role as reviewer, and a third design role. Use distinct roster entries as fallbacks. |
| Interface guidance | Designer | Produce layout, theme and interaction guidance for the author. |
| Implementation | Engineers and integrator | Prepare independently owned contributions and integrate a runnable document. |
| Static inspection | Service | Save the candidate, calculate its SHA-256, validate document boundaries and check startup in the browser. |
| Test proposal | Tester | Inspect the runnable version and supply executable actions and assertions. |
| Test verification | Service | Repeat the cases in isolated frames and challenge the assertions. Return inconsistent or ineffective suites for revision. |
| Acceptance vote | Voting agents | Review the verified tests for this candidate. Adopt the approved suite with its recorded digest. |
| Browser checks | Service | Execute the approved suite against the candidate. Record results alongside the file. |
| Review | Reviewer | Inspect the source and recorded results. Explain any remaining defects. |
| Handoff vote | All voting agents | Answer whether the candidate meets acceptance criteria. Reviewers receive the source, design, tests, QA report and static findings. |
| Repair vote | All voting agents | If a candidate needs changes and attempts remain, decide whether to authorize revision. The next prompt includes the previous source and findings. |
| Inspection | Operator | A majority-approved candidate with passing static and browser checks is available for functional inspection. Decide whether to finish the project. |

Each stage allows three candidate submissions before the orchestrator needs direction. A standard session has one stage. A fresh distributed session builds a working pilot before an update. Each decision opens a distinct question.

### Parallel work and private voting

The orchestrator assigns owners and prerequisites. Inspect Dependency graph in the journal. The optional Orbit preset supplies fixed interfaces.

Ready independent assignments can run in parallel. Each owner works on one task per batch. Testing waits for a runnable submission. In-flight model requests settle before review. Work resumes after the pending decisions. Already accepted contributions survive retries. The runner supports one live project per team.

The default [consensus policy](decisions-and-recovery.md#review-policy) collects one private ballot from every voter. Approval requires at least 80% effective approvals (12 of 15) and zero proven objections. Each valid unsupported NO counts as one approval and stays a NO in the private record. UNCERTAIN is an abstention. Missing or invalid responses leave the round incomplete. Every YES needs a brief reason. A proven objection or fewer than 80% explicit YES votes on the initial ballot triggers an exchange and revote. A confirmed browser challenge blocks handoff and adds a regression test. On the third attempt the Orchestrator proposes a resolution to all voters. Any unresolved disagreement goes to the user. See [challenge limits and evidence](workflow.md#executable-challenges).

Under the legacy full policy, a development decision has three phases. Each voter first submits a private ballot. Next each seat investigates an anonymous argument. Finally every voter receives a digest of the claims and assessments and casts a private final ballot. No intermediate tally is sent to the team. A normal decision uses three model calls per voter before retries. The service dispatches each phase concurrently. The provider may queue them.

For [adaptive review](decisions-and-recovery.md#review-policy), start the server with `AGORA_VOTING_POLICY=adaptive`. Set it on the server process even when another terminal sends the run command. In PowerShell, use `$env:AGORA_VOTING_POLICY='adaptive'` before `node agora.cjs serve`. In a POSIX shell, run `AGORA_VOTING_POLICY=adaptive node agora.cjs serve`. Use `full` to restore the baseline for new sessions. Audit output reports single-round decisions under `sessions[].discussion.singleRound`.

The journal and the compressed step copies under `projects/PROJECT/checkpoints/` contain raw individual responses, reasons and tallies. Keep them private. Voters share anonymous arguments and evidence. The proposer receives consolidated feedback. Shared model families, prompts and evidence still allow correlated mistakes. Confidentiality depends on the operator and the model provider.

A rejected draft receives feedback and up to four total attempts. The runner can transfer a planning draft to another agent. Repeated drafts consume attempts without repeating the same vote. See [operator direction](#operator-direction) for what happens next.

This separation limits imitation. Prompts are not isolated minds. A shared source, common QA report, common model and shared misconceptions can still correlate errors. No deliberate scoring bug or scripted answer is inserted into a live run.

Current development votes use structured JSON. A valid approval can be `{"vote":"YES","kind":"approve","evidence":"E2","reason":"The proposal names an owner for each component.","correction":""}`. A blocking objection must identify either a recorded failed test or a verifiable conflict. Unsupported objections remain visible in raw results and are nonblocking under the current policy. Clarifications and suggestions are advisory. A malformed or truncated response gets one format retry. A second invalid response stops the decision without inferring a vote. Older journal protocols retain their original semantics.

Each project session runs one queue per endpoint. The runner detects llama.cpp from the model catalog and reads total_slots from /props, falling back to four if unavailable. Other providers default to the team size. Set AGORA_MODEL_SLOTS to a positive integer before starting the control server to override auto-detection. For example, use 2 for a server supporting two concurrent generations. External clients and other teams can still occupy provider slots.

The deadline starts when Agora dispatches the HTTP request. It covers the response headers and body and is the largest of 300 seconds, half a second per allowed output token and 30 milliseconds per character of serialized input messages. This gives a 6,500-token implementation up to 3,250 seconds. A one-second heartbeat charges at most two seconds per tick, so host suspension or long event loop stalls do not exhaust a request on resume. Queue and request metrics still measure wall time. Stop cancels outstanding calls. The session.inference list records actor, slot limit, local queue time (queueMs), request duration (requestMs) and whether schema enforcement was requested for each successful completion. Request duration includes any delay inside the provider. These measurements are kept out of model prompts.

Each new component adds a creation and delivery vote. A correction adds a repair authorization and another handoff. The work determines the decision count.

### Monitoring a project

The team phase and model activity are separate. During Voting all voting members participate in the round. Only some may have a provider slot. In Workspace and `watch`, **Queued** means waiting in Agora, **In flight** means dispatched without output observed yet, and **Generating** means the provider started returning tokens. An in-flight request may still be waiting inside the provider. Non-streaming providers remain in flight until completion. Polling can miss short calls. None of these states measures CPU cores. A pause can leave existing requests in flight while further work waits.

Use `status PROJECT --json` or `watch PROJECT --json` for the live `requests` array. Each entry identifies the actor, model, mode and state. Actor 0 is the orchestrator. The logical agent assignment is separate. These live snapshots contain no partial responses and are excluded from the activity ledger. Historical replays use recorded events.

The Projects page is the entry point for project-specific work. The project URL carries the project ID. Switching between Workspace and Tasks retains that ID. The regular team workspace remains available for team structure changes outside a monitored session. The project view is read-only for the graph so an operator cannot accidentally drag a running team into a different topology.

* Workspace shows the project status, teams, participating agents, current event or question, messages and vote markers. Select an agent to inspect its assigned role, model binding, actions and recorded votes. Green edges visualize the exchange represented by the current event. A green check is a yes, a red cross a no. Pending requests are distinct from no. Select a checkpoint in Team activity to inspect its details.
* Tasks lists open, accepted tickets, with creator, current owner, status and priority. The most urgent tickets appear first. Missing priorities display as P2 Normal. Priority sorting changes presentation only.
* Browser refreshes read state from the service. The monitor polls the journal approximately every 900 ms. If several events arrive within one interval, the current graph may skip intermediate frames. They remain in the journal. The graph is an event visualization, not a network packet trace.
* The live runner routes requests through the service. Author, QA and designer exchange explicit artifacts through the orchestrator. Existing workspace group links describe the configured team network. The local runner does not implement independent peer processes, direct provider-to-provider conversations or automatic lead routing. It does not send messages to third parties.
* A completed run and a finished project are different states. Ready for inspection means the model and static gates passed. The operator can finish after functional verification. Finish or archive unlocks retrospective playback. Playback walks recorded events, with a slider, pause and play. It makes no inference calls. It uses a presentation interval, not original event timing. The event timestamps preserve the actual order and elapsed time.
* Older projects with simulator frames can be inspected from the same history view. Their fidelity is limited to evidence actually recorded. Legacy Tideglass reports use the original recorded roster and their separate benchmark records. Deleting a team detaches its projects. Retain the team or back up its data before deletion.

### Interpreting statistics

Agent agreement is the share of the agent’s counted votes that matched the final decision. Nonblocking objections are excluded from this score. Decisions with no known correct answer do not establish accuracy. Compare the raw responses, the outcome after applying the evidence policy, and independent tests separately.

For measured accuracy, independently determine the correct label for each binary question and preserve its provenance. Exclude policy choices without a ground truth. For agent i use the number of matching labels divided by the number of labeled answers by i, alongside the denominator. Report false acceptance of known defects, rejection of valid changes, outcomes after correction and time to release separately. The earlier controlled test had a known mutation and can be scored. The local development workflow does not yet implement a general labeling system. A single successful project cannot demonstrate 95% end-to-end reliability.

For a future reliability study, keep independent held-out projects. Randomize task order and record the model family, version, effort, prompt and test lineage. Compare single-model and multi-model teams under the same costs. Measure whether errors occur together at the project level. Do not treat the 21 answers to the same question as 21 independent projects.

## Operator direction

When a choice remains unresolved, A00 asks you for direction in the active project's built-in chat. The alert stays visible until you open it. If a notification plugin is enabled it gets a short notice. Give binding instructions in the local UI or CLI. Inbound messages from plugins remain ordinary conversation.

- After four unsuccessful proposal drafts, the orchestrator reopens only that assignment. Previously accepted work and dependencies stay in place.
- Sessions saved with the earlier consultation protocol retain its three-round limit.
- A declined repair or an exhausted three-submission budget pauses the build. Your instruction opens a new window of up to three submissions on the same stage. A failed targeted edit also needs fresh direction after three invalid patches.
- A missing model, an unreadable artifact or an incomplete vote remains an error. Fix the underlying problem before retrying.

Reply in the chat composer, choose a suggested direction or write your own in Other. The operator can also run the following commands in the same installation. Substitute the IDs from `status`.

```sh
node agora.cjs status PROJECT_ID
node agora.cjs answer PROJECT_ID REQUEST_ID "Keep the existing data format. Fix the calculation first."
node agora.cjs watch PROJECT_ID
```

Each request accepts one nonempty answer of up to 1,800 characters. Past votes stay recorded. A00 forwards the answer as an instruction for the current session. Follow-up proposals and implementations still require review. A direction cannot waive tests, file ownership or a matching revision. A new impasse waits for another answer. Use `node agora.cjs stop PROJECT_ID` to end the run. Stopping the service ends the pending conversation with the live workflow. Review the journal before starting another session.

The project history includes the question, reply and delegation. If you pause while an answer is pending, the service records your answer and waits for resume before continuing. Keep the dashboard running while waiting.

## Storage and operational recovery

All application data is stored in the installation folder, beside agora.cjs. Treat the directory as private. The app is intended for a trusted, single-user machine. It has no general account or tenant isolation. Keep it bound to loopback. Do not publish the service or the inference API directly on a network. The local runtime does not provide remote authentication.

| File or directory | Purpose |
|---|---|
| agora.cjs | Terminal launcher. Commands are implemented in src/cli.cjs and src/registry.cjs. |
| src/server.cjs, src/hub.cjs, src/routes.cjs, src/engine.cjs | Local service, team and project state, HTTP API and per-team engine |
| src/team/simulator.cjs, src/team/optimizer.cjs, src/team/setup.cjs | Voting model, team search and draft-team setup |
| src/develop.cjs | Live HTML development and decision protocol |
| web/ | Dashboard pages and brand images |
| src/bridge.cjs, examples/ollama-adapter.cjs | Optional local model protocol bridge and native example |
| agora.models.json | Provider names and URLs plus assignment rules. No secret values are needed in this file. |
| Agora-teams.json, Agora-state.json, Agora-team-N.json | Team index, legacy state and per-team state. Includes saved team settings, library, messages and simulator tickets. |
| projects/index.json | Project briefs, criteria, status, team assignment and history |
| projects/N/journal.json | Live roster, session assignments, ticket records, question/answer history and digests |
| projects/N/artifacts/S/vV.html | Source for project N, session S, version V |
| projects/N/history/*.json.gz | Compressed session and project history |
| library/team-N/ | Generated Markdown, manifest and per-agent skill references |
| src/activity.cjs, src/storage.cjs | Agent states, pending inputs, migration and snapshots |
| benchmarks/tideglass | Legacy controlled-test fixtures and monitor |
| Agora-run-N.json, Tideglass-N.html | Original controlled experiment reports and releases |
| Browser local storage | Theme, selected controls and workspace arrangement. Keep the same host and port for the same browser preferences. |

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

## Correct a submitted version

A new development run and a versioned correction serve different purposes. A new session starts from the project brief. A correction starts from the latest submitted source for this project. Open the active project's Tasks view after submission and select **Request correction**, or use the CLI.

```sh
node agora.cjs repair 4 "After two merges on the same move the score increases by only one merge. Reproduce with two separate matching pairs. The score must increase by both."
```

This text is an example report. Replace it with an actual finding. In a shared shell, command-line reports can remain in shell history. Avoid confidential content. Give steps, expected result, observed behavior, device or browser and an isolated example. The report limit is 1,800 characters. Finish or archive prevents new work until the project is continued.

1. The service identifies the latest submitted version, reads its source from the project-specific artifact folder and verifies SHA-256 against the journal. It does not accept arbitrary filesystem paths.
2. The new session records its parent session, version and digest. The orchestrator drafts the repair task from the issue. The voters assess the draft against the report. A new ticket requires a majority after all answers arrive.
3. The QA role identifies a possible cause and proposes a regression scenario from the source. The author gets the previous artifact, report and diagnosis. Corrections can start a new version series in a new session. Version 1 in that series is distinct from version 1 of the earlier session.
4. Unchanged revisions fail a static check. QA and the full handoff vote repeat. Prior versions remain readable. A successful handoff still requires an independent functional check.
5. If an earlier session ended during planning without a candidate, there is nothing to repair. Correct the planning issue and use Start development. A fresh attempt starts without importing past ballots.

A new session after a correction uses the selected model bindings at that time. If comparing model performance, record changes before starting. Corrections are scoped to the latest submission. To branch from a particular older candidate, preserve that version separately. An arbitrary-version branch selector is not implemented.

## Timing a real project

Use the audit described below. For each session the phaseMilliseconds object gives elapsed wall time attributed to voting, writing, sourceReview and other. Voting begins when a question opens and includes all waits and retries until the decision. Writing covers Working or Repair to Submitted. Source review covers Submitted to Review. Other includes preflight, planning, design, acceptance scenarios, repair diagnosis and transitions. A stopped phase ends at the session end. A live phase is counted through the latest journal event only. Divide by 1000 for seconds. Compare phases across runs using the same model, roster, prompts and hardware. No estimate includes model download or setup before the session.

If a ballot is invalid twice the session stops. The round stays incomplete, even if some votes would already constitute a majority. Starting again creates a fresh session. A repair request targets the latest submitted artifact and checks its digest, so an intervening stopped vote without a submission does not destroy the candidate. No previous ballot is reused. Check outputLimitWarnings for partial short completions. This field counts recorded warnings only. Earlier versions did not emit them. The first and retry prompts request a short reason up to 18 words. A reason may exceed that length or reach a token cap. Inspect the raw recorded excerpts before treating them as evidence.

## Verify and audit

Run `node --run test` from the repository root or use the full test command in [Contributing](../CONTRIBUTING.md#run-a-clean-checkout). The suite uses temporary workspaces and local fixture providers. Install a supported browser for executable testing. No downloaded model weights are required.

Run `node agora.cjs audit 4` to inspect project 4. Replace 4 with the project ID. A journal must already exist in the same directory. For a private machine-readable report, redirect stdout to a file in a location you control. The audit checks sequential event IDs, parseable times, odd voter count, unique identities, full participation on closed decisions, consistent question and vote association, majority arithmetic and candidate digests. Pending rounds appear under incomplete. A running session can therefore have an incomplete round without a failure. For each completed round, dispatchMilliseconds measures the interval between the first and last Considering records. allDispatchedBeforeFirstBallot checks event order. Neither value measures the number of simultaneous inference slots. The audit checks structural consistency. It does not prove the truth of an answer, the origin of a response, the absence of tampering, or functional correctness of source code.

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


## Workspace conversation

Open the chat bubble in the lower right of Workspace. This built-in chat is available to each launched team, even when the older intake preference is Task inbox. Select the orchestrator in Workspace to assign its model or let it inherit a default. Without an assignment, opening the panel shows a local summary and a link to Models. The panel only appears in Workspace. Enter sends, Shift+Enter adds a line and Escape closes.

Each team has an Agora-chat-N.json file. A general team thread and each selected project have separate histories of up to 100 messages. The service stores them in plain text. Deleting the team removes its chat file. The model gets the team purpose, a status summary, current project brief and criteria when applicable, excerpts from the five latest project events, and up to twelve earlier messages. The chat reads current project state even when viewing earlier activity. Responses may take longer during a run on a shared server.

Attach one UTF-8 text, Markdown, data or source file up to 8 KB. Only attach material approved for the selected model provider. The current request includes the full file contents. The chat history keeps its name and the conversation, including any excerpts the model repeats. Attaching does not add a file to the team library.

### From chat to a project

Open the team workspace without a project selected. A direct request such as “Build a clock website” opens a Create and start card. “Use the team to develop it” refers to a recent build request in the same thread. Inspect the proposed scope and acceptance criteria. Apply checks current assignments, creates and assigns a new project, then starts the ordinary voting workflow. Reject cancels. The Workspace and Tasks links point to the assigned project. If startup fails after project creation, look in Projects before trying again.

In a selected project, “Start the project” uses its existing brief. A specific build instruction is appended to that session only. A repair request needs an existing submission. The available runtime produces a single browser HTML file. Include requirements directly in the message. A00 may incorporate information from an attachment in the proposal. Only the approved project text reaches the team. Inspect it before applying.

“Are the agents available?” checks A00 and each roster member against registered model IDs. It also sends one short chat probe per distinct available provider and model pair. This can incur inference charges. Expand the reply to see individual assignment results. A successful shared probe does not prove independent workers, capacity, model quality or availability for long jobs. Proposal creation and application only check catalog discovery. Ask for status to see current activity.

When a team is idle, you can also request a library draft. Ask the orchestrator to have an agent draft a Markdown skill or note. Check the recipient, filename and instructions before choosing **Apply**. The assigned agent’s model writes the proposed text. Review it separately in **Team library** before publishing. The chat attachment stays in the conversation. Only the approved instructions go to the author.

The model assigned to A00 interprets each message in context. There is no user command grammar. A00 can answer, ask a follow-up, check availability, report progress or draft an action compatible with the selected workspace. The server validates the structured response and retries a formatting failure once. A proposed new project receives a second model check for a concrete feature grounded in the request. These calls may incur usage charges. A model can misunderstand context or miss a requirement. Review the proposed name, brief and acceptance criteria, or respond with a correction.

Only the latest pending proposal can be applied. The server checks the current roster, model assignments and project state again before sending work to the voting workflow. Chat cannot apply its own proposal, delete a project or change model bindings.

### Managing projects

Open Projects and choose New project to add another independent project. Multiple projects may share a team. Only one project per team can run at a time. Archive retains history for a later return.

Delete is available on assigned, unassigned, finished and archived cards. The confirmation names the project and defaults to Cancel. Deletion rejects stale revisions, mismatched names, live work and concurrent chats. It removes the project thread, journal, voting records, model tickets and generated project directory. Team chat, simulation records, shared resources, exported copies and other projects remain. A numeric placeholder prevents ID reuse and reimport of removed legacy entries. Close any programs using the files before deleting. An interrupted cleanup can leave .deleting paths that need inspection.

### Optional external conversations

Keep chat in Agora available without provider registration. Connect each external identity explicitly per team and, where relevant, per project. Prefer a dedicated private bot conversation with verified sender and thread IDs. A label is useful for routing after identity verification. Use message IDs for deduplication and suppress echoes. Keep external channels read-only initially and open the corresponding Workspace for approvals.

The older /bridge/message endpoint handles authenticated legacy commands. It is separate from this model conversation and can change simulation state. It does not provision external accounts, synchronize threads or deliver notifications. Do not expose it directly to the internet.

### Monitoring the team

Workspace and Tasks follow a live project automatically from the general team view. A project-specific URL stays on the selected project and shows a link if another project is running. Live activity comes from the recorded project journal. The general view follows the most recent project with recorded events when no project is running. Use Projects to inspect earlier runs.

Team activity is a chronological, horizontally scrollable chain. One checkpoint represents an entire voting round. Select it to inspect the question, tally and individual reasons. Select a submission to access the source. Scroll back to review earlier events. Return to the right edge to follow new events. Tasks shows the proposal and approval progress above the board.

During a live vote, highlighted voters have outstanding requests. Colored badges show responses already received. The main conductor moves while work is in progress, except with reduced motion enabled. Both chat icons stay still. An animated icon alone is never evidence of a completed task.

## Headless operation and waiting states

Start the loopback service in the application directory with `node agora.cjs serve`. Use a second terminal in that directory. The browser and CLI share the service and its admission, approval and voting rules. The server must remain running. Create a team from the supplied editable example. Change the name for subsequent teams. Agent order defines agent IDs, starting at 1. Group member numbers refer to those IDs. The orchestrator is reserved automatically. A validation failure during creation can leave a draft in Team Hub.

```sh
node agora.cjs team-new examples/team.example.json
node agora.cjs teams
```

The first team in an empty workspace has ID 0. Use the ID printed by `teams` below. These commands assume a [registered provider](#setup-checklist) named `lab`. Use the exact model ID returned by `models`.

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

## Communication plugins

The built-in chat uses short, plain technical language by default. It preserves identifiers and code, supports **emphasis**, lists and fenced code snippets, and offers a copy button. This style borrows from [ASD-STE100](https://www.asd-ste100.org/) without enforcing its dictionary or claiming conformance. See the [communication decision and example](core-decisions.md#communication).

Open a launched team’s settings from Team Hub and expand **Communication plugins**. Configure the host first, choose a mode, and select **Save plugins**. All channels start off. **Off** discards pending messages. The server needs outbound internet access and must stay running. There is no need to expose the web panel to the internet.

- **Notifications only** sends short project updates.
- **Notifications and chat** also accepts messages and sends orchestrator replies. While a project is running, these messages go to its chat.
- **Chat and answer team questions** also sends pending questions, including potentially sensitive project details. Anyone controlling the configured account can give binding instructions for those questions. Use only a private conversation. Keep ordinary chat mode if you do not want to delegate this control.

- **Project control and team answers** adds project previews and approvals. A person with access to the configured account can start work and incur model costs.

The following examples use team 7. Replace 7 with the numeric team ID shown by `node agora.cjs teams`. Provide the listed environment variables only to the local server, then start or restart it with `node agora.cjs serve`. Keep tokens in an OS secret store. Never put them in team descriptions, project files, source control or chat.

| Plugin | Variables for team 7 | How to address the orchestrator |
|---|---|---|
| Microsoft Teams | AGORA_TEAMS_7_TOKEN, AGORA_TEAMS_7_CHAT, AGORA_TEAMS_7_USER | Use the chat ID and the operator’s Microsoft user ID. Use a dedicated one-on-one chat. In answer or control mode write `What is the status?` In chat-only mode include the `Agora 7:` prefix. |
| Telegram | AGORA_TELEGRAM_7_TOKEN, AGORA_TELEGRAM_7_CHAT | Use a dedicated bot. Start a private chat with it and configure the operator’s numeric private chat ID. Send `What is the status?` |
| Slack | AGORA_SLACK_7_TOKEN, AGORA_SLACK_7_CHAT, AGORA_SLACK_7_USER | Use a bot token, the direct message conversation ID starting with D, and the operator's Slack member ID. Send `What is the status?` in the bot DM. |
| Outlook | AGORA_OUTLOOK_7_TOKEN, AGORA_OUTLOOK_7_EMAIL | Use a dedicated mailbox and configure one operator email address. Send a fresh plain text email to that mailbox with subject `Agora 7` and the request in the body. |

For Teams and Outlook, supply valid delegated Microsoft Graph access tokens. Use a work or school account for Teams. Teams needs ChatMessage.Send and, for chat, Chat.Read. Outlook needs Mail.Send and, for chat, Mail.Read. Use the least permissions required. The server does not perform OAuth sign-in or token refresh. Replace an expired token and restart the service. Use a dedicated Telegram bot per team and disable webhooks for polling. See the [Teams send](https://learn.microsoft.com/en-us/graph/api/chatmessage-post?view=graph-rest-1.0), [Teams read](https://learn.microsoft.com/en-us/graph/api/chat-list-messages?view=graph-rest-1.0), [Outlook send](https://learn.microsoft.com/en-us/graph/api/user-sendmail?view=graph-rest-1.0), [Outlook read](https://learn.microsoft.com/en-us/graph/api/user-list-messages?view=graph-rest-1.0) and [Telegram polling](https://core.telegram.org/bots/api#getupdates) references.

For Slack, install an approved workspace app with a bot. Use [chat:write](https://docs.slack.dev/reference/methods/chat.postMessage/) to send messages and [im:history](https://docs.slack.dev/reference/methods/conversations.history/) to read the bot DM. Send a new top-level DM. Slack chat reads at most 15 recent messages per poll, at least 61 seconds apart. Other providers poll every 15 seconds. Teams reads up to 50 recent messages and Outlook reads 25. Use dedicated channels to prevent missed messages during bursts.

**Optional Teams self-chat**

With workplace authorization, set `AGORA_TEAMS_7_SELF=1` alongside the Teams settings above. Supply a delegated token with User.Read, Chat.Read and ChatMessage.Send. Use the signed-in operator's own ID and an existing self-chat ID. Agora checks that Graph exposes the chat as one-on-one with that operator as its only member. If the tenant cannot verify this, use a dedicated conversation.

Address the assistant with “Agora, what is the status?” or the numbered team prefix. In self-chat, also address custom answers this way. Only addressed text enters the conversation. Replies use colored symbols for questions, approvals, confirmations and updates. Use one team per self-chat. Reading the chat still requires Graph access to recent messages. This mode is off by default.

**Answering from a phone**

1. Use a dedicated private conversation per team. Enable answer or control mode for Telegram, Teams or Slack. For Teams and Slack configure the interactive connection below. Send a normal message such as “What is the status?”
2. Tap a suggested answer. Long choices can have numbered buttons that refer to the full text above. For a custom answer tap **Other**, wait for the prompt, then write your answer in the original private chat within ten minutes. In Teams the Workflow card can appear in a separate chat. Return to the configured one-on-one conversation for your written response. Say “Cancel” to leave the question open.
3. Check the receipt. For a live team question only an explicit choice or the message after **Other** gives direction. Ordinary chat can answer conversational follow-ups. Stale buttons cannot resolve a new question. After recovery use the newly issued buttons.

Text-only adapters still support prefixed replies. If a prompt shows a prefix, copy it and append an option number or your own words. Read incomplete questions in Agora before answering. The question code routes the reply. Sender and conversation checks restrict who can use it. Ordinary chat alone cannot resolve a live team decision. Outlook supports ordinary chat and notifications only. Incoming attachments are ignored. Changing settings and publishing library documents require local access. Agents still run mandatory checks.

**Starting work from a phone**

1. Select **Project control and team answers** in team settings. Existing answer channels retain their previous permissions.
2. With the team idle, send `Build a simple countdown timer for the browser.` Answer any clarifying questions. To target an existing project, use `Agora 7: Project 3: Fix the reset button.`
3. Read the action, name, brief and acceptance criteria. Tap **Approve** or **Reject** when shown. For text-only connections copy the complete approval or rejection line, for example `Agora 7: approve 93a02c513bcd`. Use your actual code. Approving a new project also starts development. Reject to discard the proposal, then send revised instructions.
4. Check the receipt before retrying. Only the latest preview in that channel is actionable. After a restart or channel change, ask for the pending proposal again. While a proposal is pending, a normal message in that conversation redisplays it. A busy team cannot start another project.

```sh
node agora.cjs plugins 7
node agora.cjs plugins 7 teams control
node agora.cjs plugins 7 telegram control
node agora.cjs plugins 7 slack answer
node agora.cjs plugins 7 outlook off
```

#### One-tap project approvals

Use a private conversation. Project approvals require **Project control and team answers**. Clarification buttons also work in answer mode. Wait for the Agora receipt before assuming work started. Only the most recent preview on the same connection can authorize work. Ask for another preview after restarting Agora. Never share bot credentials, app tokens or workflow URLs.

- **Telegram** uses the existing private bot connection. No extra configuration is needed. While a proposal is pending, Agora checks for [inline keyboard callbacks](https://core.telegram.org/bots/api#callbackquery) every two seconds. Old buttons can remain visible, but cannot authorize another proposal.
- **Slack** needs a dedicated app per team. Enable Interactivity and [Socket Mode](https://docs.slack.dev/apis/events-api/using-socket-mode/), create an app-level token with `connections:write`, and set `AGORA_SLACK_7_APP_TOKEN` alongside the existing bot credentials. Allow outbound secure WebSockets. Agora opens the socket for a pending approval and checks both the user and DM. Omit the app token to keep text approvals.
- **Teams** needs a separate [Power Automate workflow](https://learn.microsoft.com/en-us/power-automate/create-adaptive-cards) for interactive cards. The existing Graph connection still handles chat and receipts. Without the workflow URL, Teams uses text approvals.

**Teams workflow for team 7**

1. Create a **When an HTTP request is received** flow with a secret signed HTTPS trigger URL. Accept JSON with one required object field named `card`. Configure an immediate HTTP 202 response before waiting for the operator. Set `AGORA_TEAMS_7_FLOW_URL` to the full signed URL on the Agora host. Use only where your organization permits this trigger. Protect the URL as a credential.
2. Use **Post adaptive card and wait for a response** with the Flow bot in a private chat. Fix the recipient to the operator in the flow. Pass `triggerBody()?['card']` as the card. Set the replacement message to “Choice sent. Wait for Agora to confirm.”
3. Check the responder’s Entra object ID against the fixed `AGORA_TEAMS_7_USER`. Read the submitted `data.reply`. Allow only `^Agora 7: ((approve|reject) [a-f0-9]{12}|pick [a-f0-9]{8} (other|[1-4]))$`. Update existing flows to accept the new question format. Never relay arbitrary input, destinations or messages. Terminate on mismatch.
4. Using the operator’s delegated identity, [post a Graph message](https://learn.microsoft.com/en-us/graph/api/chatmessage-post?view=graph-rest-1.0) to the original fixed one-on-one chat via `POST /v1.0/chats/{chat-id}/messages`. Set `body.contentType` to `text` and `body.content` to the validated reply. The automatic reply can appear in chat. Agora checks the sender, conversation and live proposal. A Flow bot identity will fail the sender check.
5. Restart Agora after setting host variables. Test with a disposable proposal and **Reject** before using approval. If the workflow or socket is unavailable, remove the optional variable, restart and request a fresh preview.

Local agora.plugins.json stores enabled channels, recent message IDs, polling offsets and pending delivery text. Protect this file like the chat history. Credentials stay in the environment. Delivery is best effort. An ambiguous network failure can lead to a repeated notification. If delivery fails, check the status in team settings, permissions and token expiry. The built-in workspace remains usable without external accounts.

To add another adapter, set AGORA_CHANNEL_MODULES to absolute CommonJS filenames separated by the platform path delimiter. Only use reviewed code. These modules run with server permissions. Export an object with unique lowercase id, name, uppercase fields array, async send(config,text,signal) and optional async read(config,{team,offset},signal). Fields are read from AGORA_PLUGIN_TEAM_FIELD using the uppercase plugin ID. Filter authorized senders inside read and return an array of objects with stable id, time in Unix milliseconds, text prefixed with the team label and optional next numeric offset. Honor cancellation, enforce timeouts and keep credentials out of errors. Web users can enable installed adapters only.

## Parallel work and verified delivery

1. Describe the goal in built-in chat. Inspect the project summary and apply it. The orchestrator plans the work and records the dependencies.
2. The proposed plan contains an ordered tasks array. Each entry has a numeric owner, title, work and an after array referencing earlier tasks by one-based position. Only eligible team members can own tasks. Unknown owners, duplicates in after and cycles require another draft. The plan vote includes the integration, design and testing responsibilities. Each additional component requires a creation vote.
3. Agora dispatches ready work to distinct owners in parallel. A physical server slot limit can queue requests. If an agent needs input it yields, and independent workers can continue. Pending model responses finish before the team enters private voting. Work resumes after the batch of decisions. Dependencies unlock only after approval. An agent can have multiple assigned tasks but works on one at a time.
4. A group is fully connected internally. Direct links and the full mesh allow direct exchanges. Linked groups relay through leads. Coordination between unlinked groups goes through their leads and the orchestrator. Independent agents contact the orchestrator directly. The journal records the route in via. Relays pass envelopes and do not receive another voter’s answer in their model context.
5. QA proposes structured cases on a runnable version. Agora verifies the cases before voting. Approved cases become the regression suite. See [test authority and correction rules](corrections.md). The browser runner uses isolated frames with a restrictive content policy for synchronous standalone HTML. Review untrusted source separately.
6. The final handoff requires a majority plus all mandatory checks. Repairs of a previously tested submission reuse the approved suite after a hash check. Unresolved decisions can require your direction. A successful handoff appears in built-in chat. Check the actual result before deployment.

Example case for a counter project

```json
[{"name":"Count after one click","steps":[["text","#count","0"],["click","#add"],["text","#count","1"]]}]
```

Run `node agora.cjs watch 7` for the live chain or `node agora.cjs status 7` for one snapshot. HEAD marks the most recent completed checkpoint. NOW shows work in progress. The workspace uses a pulsing marker and a jump-to-latest control. Select an agent for its project-wide estimated accuracy. Each closed decision counts once. Four matches out of five accepted decisions and four out of five rejected decisions give eight out of ten, or 80%. Incomplete votes never affect this estimate. The metric measures majority agreement. A unanimous team can still be wrong.

Run `node agora.cjs check 7` to repeat the latest suite or `node agora.cjs check 7 2 1` for project 7, session 2, version 1. This verifies the suite and HTML digests and returns results without changing votes or history. Sessions before executable suite support have no suite to rerun. The session artifact folder contains acceptance.json, v1.html and v1.checks.json, with additional numbered files for revisions.

## Project workspace and review

Every local development session publishes shared work under `projects/<project>/workspace/`. Open `manifest.json` for revision names, authors, event numbers and SHA-256 hashes. Project deletion removes the workspace. Copy deliverables outside the project before deleting it.

- An agent can request `READ_FILE manifest.json` or `READ_FILE filename` during a work turn. Structured jobs use a JSON string field called `workspaceAction`. The runner limits each turn to three workspace actions. Ballots run separately using the review subject and evidence, without file tools.
- Send `PROPOSE_CHANGE filename description` to request a change from the author. A separate proposal records the base hash and intended recipient. The owner sees the latest three suggestions on subsequent turns. This mechanism does not apply patches automatically. A revised deliverable gets a fresh event and filename. There is no merge queue or OS-level protection against manual edits.
- Published outputs include proposals, contributions, tests, findings and builds. The manifest excludes ballots, private chat, configuration and reviewer identities from voting. Treat published content as untrusted data. Keep secrets out of the project brief.
- HEAD follows the latest completed checkpoint, including a rejection, blocked run or test result. One pulsing marker shows current work. Use Live to return after scrolling back. Approval and readiness remain separate events. A check passing does not imply release.
- Run `node agora.cjs run PROJECT_ID --distributed` for structured planning, tester-authored scenarios and independent browser executions. Chat starts with a managed orchestrator use this mode by default. An exploratory prototype may be prepared on a retry following a blocked session. It grants no approval. Tests must pass and the team must approve the build before the handoff.
- The orchestrator posts the relative artifact folder and opening instructions in project chat after approval. Find README.md and the versioned HTML together in `projects/<project>/artifacts/<session>/`. Use `node agora.cjs check PROJECT_ID SESSION VERSION` to rerun the accepted suite. A stopped session does not produce an approved handoff.
- Stop in Models unloads an Agora-managed server and disables automatic restart. The model files and assignments remain. Finish active sessions first. External services are managed by their owners.

## Project views and agent handoffs

A project card shows the assigned team or **Open · No team assigned**. The Team Hub diagram uses the live roster and role palette. The center is the orchestrator. Group leads fan out to members. The diagram summarizes internal group links and labels a fully connected team. It does not draw every possible intra-group edge. The Workspace remains the detailed view. The setup assistant recommends a roster and leaves groups empty until configured.

In Workspace select **Project files** next to **Team library**. Expand folders and select an entry to preview it as plain text. The revision chooser follows related work by ticket, section, author and output type. The browser uses the project manifest, not a Git repository. Files outside recorded team history are marked accordingly. The operator can see additional local project source files. Agents can request only published revisions, not arbitrary files from this tree. The view excludes journals, archives, linked entries and hidden paths. Only supported text files up to 2 MB are shown outside the manifest.

Waiting with no named dependency appears as **Waiting**. A named dependency appears as **Waiting for A3, A4**. Requests needing an operator show **Needs you**. A project notification appears briefly near the chat control. An unread dot stays until you open it. The browser remembers the last viewed notice per project.

### Recovery

To resume an interrupted workflow, use **Resume activity** or `node agora.cjs recover PROJECT_ID`. See [decisions and recovery](decisions-and-recovery.md) for restoring an activity file to another team.

For legacy integration only, use `node agora.cjs run PROJECT_ID --distributed --resume` to request reuse of a compatible, previously approved scope in a new session. A model hitting its generation cap still needs smaller assignments.

The current recovery implementation verifies the preceding eligible session, objective, provider roster, routing, owner assignments, prior ballot majorities and approved drafts. Integration recovery currently requires the six-selector interface contract. It applies to interrupted component-based work. If the checkpoint is incompatible, planning starts again. Reused decisions are referenced by ID and new decisions receive fresh votes.

### Experimental grid benchmark

Use `node agora.cjs run PROJECT_ID --distributed --resume --audit-grid` only for the Orbit Merge benchmark. This mode is explicitly selected and is unsuitable for general software projects. It assumes a 4 by 4 collection, two initial entries, numeric scoring, four-direction input and a 2048 target. The acceptance probes use fixed examples and cannot prove correctness for every board.

The model supplies labels, visual tokens, initial values, key mappings, direction choices and JavaScript functions. Agora supplies interface schemas, CSS layout, the input adapter, line traversal, module composition and independent probes. It can reopen an earlier approved delivery for audit. A rejected candidate cannot override the approved test suite. Invariant checks compare measurements before and after an action. An independent browser run probes mapping, line operations, spawning, terminal behavior, initialization and input response. Replacements receive failing examples instead of the prior author's draft. The retry budget is bounded. Incomplete sections are diagnostic evidence, not releases.

The template and additional checks make this a guided benchmark. Never infer model accuracy from vote agreement. A passing team-authored suite and a majority can both be wrong. Inspect the latest session before opening an older approved download.
