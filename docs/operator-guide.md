# Agora operator guide

[Quickstart](../README.md#quickstart) · [Models](models.md#local-models-and-the-team-smoke-test) · [CLI](#terminal-reference) · [Team workflow](workflow.md) · [Review](#private-voting-and-model-slots) · [Recovery](#operator-direction) · [Troubleshooting](operations.md#troubleshooting)

## Start here

Agora is a local Node.js service with a browser control panel. The service owns the project journal, model calls, votes and output files. Closing a browser tab does not stop a running team. Stopping the service interrupts live work.

This version has two kinds of work. A **project opened through Projects** asks real models to build a standalone HTML application through the [task workflow](workflow.md). **Team-level task simulation** remains available for experimenting with policy and reliability. It generates simulated decisions and never calls a model. The [Tideglass](../benchmarks/tideglass/README.md) demonstration runs a scripted 21-member team offline. [Ember Tiles](../benchmarks/ember/README.md) is the model benchmark and starts from a written brief.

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
6. Create a team. Describe the goal, choose a focus and choose **Ask the orchestrator** for a roster that fits the goal. Use it, edit it or build the team manually. Give every agent an assignment, choose colors for ordinary roles, complete the simulated admission check and launch the workspace.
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
| Project | Reusable brief and acceptance criteria assigned to a team | Ember Tiles |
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

The note is stored locally in agora.models.json. From the next session on, it reaches that agent's work prompts together with its assigned team skills. Ballots receive neither. Skill bodies and private ballots are excluded from the draft. This transfers written context only. It does not train the new model. Terminal bind and unbind commands are direct configuration edits and bypass the guided handoff. Use them for initial setup while idle.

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

## Lifecycle and review protocol

### Team setup and project intake

The sole orchestrator has an amber conductor and a protected role. The other identities have animal portraits. Team setup uses a rule-based assistant. The live model orchestrator begins after project start. Team selection and configuration are operator decisions. They do not generate artificial review votes.

A project has a name, brief, acceptance criteria, an optional assigned team and a revision number. Unassigned projects are saved independently. An assigned brief shorter than 15 trimmed characters, or criteria shorter than eight, triggers a clarification. This is a length-based intake check. It cannot determine whether a long specification is actually clear. A clarification response is saved along with the resulting status. A concurrent edit with a stale revision is rejected. Refresh and reapply the change.

Choose an active, launched team with at least three agents. Even and odd rosters both work. The simulated admission gate still applies. The admission gate models assumptions about performance. It cannot certify the accuracy of a new endpoint. The runner freezes the model selection for the session. Use the same roster when continuing a live project. Start a separate project after altering the team's roster or instructions. One active local session is allowed per team.

### Execution sequence

Every session runs the [task workflow](workflow.md#task-workflow).

| Stage | Actor | Evidence or effect |
|---|---|---|
| Connection | Service | Resolve every binding, including the orchestrator. Check each provider's model list. Stop if any assigned ID is missing. |
| Acceptance tests | A00, then you | A00 drafts a test contract and scenarios. Your approval is saved with the project and reused by later sessions. |
| Build | Developers in turn | Each build is one complete HTML document. Agora saves it with its SHA-256. |
| Hidden tests | Tester | Up to four scenarios from the brief and the contract, written while the first version is built. |
| Browser checks | Service | Three runs of every binding scenario and the state-shape checks. A new team-written scenario must also fail its negative control. |
| Triage | Third agent, A00, you | A blind prediction decides a disputed hidden scenario. A00 settles a split. You decide only what the brief leaves open. |
| Exploration | Reviewer | One more scenario through the same checks. |
| Release vote | Every agent except the author | The [voting rule](voting.md) decides. Objections become the next repair task. |
| Release | Service | Save the regression suite and README, then report Ready for inspection. |

### Private voting and model slots

The [consensus policy](voting.md) collects one private ballot from every agent except the author. At least 80% YES approves and at least 80% NO returns the version for revision. Only a split triggers one anonymous exchange and a final private ballot. Decisions the team cannot settle go to the orchestrator and then to you.

The journal and the compressed step copies under `data/projects/PROJECT/checkpoints/` contain raw individual responses, reasons and tallies. Keep them private. Voters share anonymous arguments and evidence. The proposer receives consolidated feedback. Shared model families, prompts and evidence still allow correlated mistakes. Confidentiality depends on the operator and the model provider.

This separation limits imitation. Prompts are not isolated minds. A shared source, common QA report, common model and shared misconceptions can still correlate errors. No deliberate scoring bug or scripted answer is inserted into a live run.

Ballots are short JSON objects, described in [Formats](formats.md#ballots). A malformed or truncated response gets one format retry. A second invalid response stops the decision without inferring a vote. Older journals keep the protocol they recorded.

Each project session runs one queue per endpoint. The runner detects llama.cpp from the model catalog and reads total_slots from /props, falling back to four if unavailable. Other providers default to the team size. Set AGORA_MODEL_SLOTS to a positive integer before starting the control server to override auto-detection. For example, use 2 for a server supporting two concurrent generations. External clients and other teams can still occupy provider slots.

The deadline starts when Agora dispatches the HTTP request. It covers the response headers and body and is the largest of 300 seconds, half a second per allowed output token and 30 milliseconds per character of serialized input messages. This gives a 16,000-token build up to 8,000 seconds. A one-second heartbeat charges at most two seconds per tick, so host suspension or long event loop stalls do not exhaust a request on resume. Queue and request metrics still measure wall time. Stop cancels outstanding calls. The session.inference list records actor, slot limit, local queue time (queueMs), request duration (requestMs) and whether schema enforcement was requested for each successful completion. Request duration includes any delay inside the provider. These measurements are kept out of model prompts.

### Monitoring a project

The team phase and model activity are separate. During Voting all voting members participate in the round. Only some may have a provider slot. In Workspace and `watch`, **Queued** means waiting in Agora, **In flight** means dispatched without output observed yet, and **Generating** means the provider started returning tokens. An in-flight request may still be waiting inside the provider. Non-streaming providers remain in flight until completion. Polling can miss short calls. None of these states measures CPU cores. A pause can leave existing requests in flight while further work waits.

Use `status PROJECT --json` or `watch PROJECT --json` for the live `requests` array. Each entry identifies the actor, model, mode and state. Actor 0 is the orchestrator. The logical agent assignment is separate. These live snapshots contain no partial responses and are excluded from the activity ledger. Historical replays use recorded events.

The Projects page is the entry point for project-specific work. The project URL carries the project ID. Switching between Workspace and Tasks retains that ID. The regular team workspace remains available for team structure changes outside a monitored session. The project view is read-only for the graph so an operator cannot accidentally drag a running team into a different topology.

* Workspace shows the project status, teams, participating agents, current event or question, messages and vote markers. Select an agent to inspect its assigned role, model binding, actions and recorded votes. Green edges visualize the exchange represented by the current event. A green check is a yes, a red cross a no. Pending requests are distinct from no. Select a checkpoint in Team activity to inspect its details.
* Tasks lists open, accepted tickets, with creator, current owner, status and priority. The most urgent tickets appear first. Missing priorities display as P2 Normal. Priority sorting changes presentation only.
* Browser refreshes read state from the service. The monitor polls the journal approximately every 900 ms. If several events arrive within one interval, the current graph may skip intermediate frames. They remain in the journal. The graph is an event visualization, not a network packet trace.
* The live runner routes every model request through the service. Agents exchange work through tasks and published files. Existing workspace group links describe the configured team network. The local runner does not implement independent peer processes or direct provider-to-provider conversations. It does not send messages to third parties.
* A completed run and a finished project are different states. Ready for inspection means every binding scenario passed and the team approved the version. The operator can finish after functional verification. Finish or archive unlocks retrospective playback. Playback walks recorded events, with a slider, pause and play. It makes no inference calls. It uses a presentation interval, not original event timing. The event timestamps preserve the actual order and elapsed time.
* Older projects with simulator frames can be inspected from the same history view. Their fidelity is limited to evidence actually recorded. Legacy Tideglass reports use the original recorded roster and their separate benchmark records. Deleting a team detaches its projects. Retain the team or back up its data before deletion.

### Interpreting statistics

Agent agreement is the share of the agent’s counted votes that matched the final decision. Nonblocking objections are excluded from this score. Decisions with no known correct answer do not establish accuracy. Compare the raw responses, the outcome after applying the evidence policy, and independent tests separately.

For measured accuracy, independently determine the correct label for each binary question and preserve its provenance. Exclude policy choices without a ground truth. For agent i use the number of matching labels divided by the number of labeled answers by i, alongside the denominator. Report false acceptance of known defects, rejection of valid changes, outcomes after correction and time to release separately. The earlier controlled test had a known mutation and can be scored. The local development workflow does not yet implement a general labeling system. A single successful project cannot demonstrate 95% end-to-end reliability.

For a future reliability study, keep independent held-out projects. Randomize task order and record the model family, version, effort, prompt and test lineage. Compare single-model and multi-model teams under the same costs. Measure whether errors occur together at the project level. Do not treat the 21 answers to the same question as 21 independent projects.

## Operator direction

When a choice remains unresolved, A00 asks you for direction in the active project's built-in chat. The alert stays visible until you open it. Answer in the local UI, the CLI or a [primary chat channel](plugins.md#choose-a-primary-channel) that answers team questions. Channels with notifications get a short notice.

- Approve the acceptance tests once per project, or describe what to change.
- Decide a hidden test that the build and the test disagree on, when the brief does not settle it.
- Decide whether an approved test or a rejected review is right, when two repairs that follow the review both break the test.
- Decide a review vote that the team and the orchestrator could not settle.
- After every six builds without an approved version, continue or stop the session.
- A missing model, an unreadable artifact or an incomplete vote remains an error. Fix the underlying problem before retrying.

[Formats](formats.md#questions-to-you) lists the choices for each question. Reply in the chat composer, choose a suggested direction or write your own in Other. The operator can also run the following commands in the same installation. Substitute the IDs from `status`.

```sh
node agora.cjs status PROJECT_ID
node agora.cjs answer PROJECT_ID REQUEST_ID "Keep the existing data format. Fix the calculation first."
node agora.cjs watch PROJECT_ID
```

Each request accepts one nonempty answer of up to 1,800 characters. Past votes stay recorded. A00 forwards the answer to the team. Later versions still have to pass every scenario and the release vote. A direction cannot waive a test. A new impasse waits for another answer. Use `node agora.cjs stop PROJECT_ID` to end the run. Stopping the service ends the pending conversation with the live workflow. Review the journal before starting another session.

The project history includes the question, reply and delegation. If you pause while an answer is pending, the service records your answer and waits for resume before continuing. Keep the dashboard running while waiting.

## Repair an approved version

A new session builds from the brief. A repair continues from the latest approved version of the project. Ask for it in the project's chat, or use the CLI.

```sh
node agora.cjs repair 4 "After two merges on the same move the score increases by only one merge. Reproduce with two separate matching pairs. The score must increase by both."
```

This text is an example report. Replace it with an actual finding. In a shared shell, command-line reports can remain in shell history. Avoid confidential content. Give steps, expected result, observed behavior, device or browser and an isolated example. The report limit is 1,800 characters. Finish or archive prevents new work until the project is continued.

1. The service finds the latest approved version, reads it from the project's artifact folder and verifies its SHA-256 against the journal. It does not accept arbitrary filesystem paths.
2. The new session records that version as its base. The report becomes a request for the session, so the orchestrator first updates the acceptance tests to cover it and asks you to approve them.
3. The first developer receives the approved source and the report. Every scenario, the hidden tests and the release vote apply as in any session. The new session numbers its versions from 1 again.

A repair uses the model bindings at that time. Record changes before comparing results. To branch from an older version, preserve that version separately. An arbitrary-version branch selector is not implemented.

## Workspace conversation

Open the chat bubble in the lower right of Workspace. This built-in chat is available to each launched team and shows messages from chat plugins as they arrive. Select the orchestrator in Workspace to assign its model or let it inherit a default. Without an assignment, opening the panel shows a local summary and a link to Models. The panel only appears in Workspace. Enter sends, Shift+Enter adds a line and Escape closes.

Each team has an Agora-chat-N.json file. A general team thread and each selected project have separate histories of up to 100 messages. The service stores them in plain text. Deleting the team removes its chat file. The model gets the team purpose, a status summary, current project brief and criteria when applicable, excerpts from the five latest project events, and up to twelve earlier messages. The chat reads current project state even when viewing earlier activity. Responses may take longer during a run on a shared server.

Attach one UTF-8 text, Markdown, data or source file up to 8 KB. Only attach material approved for the selected model provider. The current request includes the full file contents. The chat history keeps its name and the conversation, including any excerpts the model repeats. Attaching does not add a file to the team library.

### From chat to a project

Open the team workspace without a project selected. A direct request such as “Build a clock website” opens a Create and start card. “Use the team to develop it” refers to a recent build request in the same thread. Inspect the proposed scope and acceptance criteria. Apply checks current assignments, creates and assigns a new project, then starts a session. Reject cancels. The Workspace and Tasks links point to the assigned project. If startup fails after project creation, look in Projects before trying again.

In a selected project, “Start the project” uses its existing brief. A specific build instruction is appended to that session only, and the orchestrator updates the acceptance tests for it. A repair request needs an approved version. The available runtime produces a single browser HTML file. Include requirements directly in the message. A00 may incorporate information from an attachment in the proposal. Only the approved project text reaches the team. Inspect it before applying.

“Are the agents available?” checks A00 and each roster member against registered model IDs. It also sends one short chat probe per distinct available provider and model pair. This can incur inference charges. Expand the reply to see individual assignment results. A successful shared probe does not prove independent workers, capacity, model quality or availability for long jobs. Proposal creation and application only check catalog discovery. Ask for status to see current activity.

When a team is idle, you can also request a library draft. Ask the orchestrator to have an agent draft a Markdown skill or note. Check the recipient, filename and instructions before choosing **Apply**. The assigned agent’s model writes the proposed text. Review it separately in **Team library** before publishing. The chat attachment stays in the conversation. Only the approved instructions go to the author.

The model assigned to A00 interprets each message in context. There is no user command grammar. A00 can answer, ask a follow-up, check availability, report progress or draft an action compatible with the selected workspace. The server validates the structured response and retries a formatting failure once. A proposed new project receives a second model check for a concrete feature grounded in the request. These calls may incur usage charges. A model can misunderstand context or miss a requirement. Review the proposed name, brief and acceptance criteria, or respond with a correction.

Only the latest pending proposal can be applied. The server checks the current roster, model assignments and project state again before starting the session. Chat cannot apply its own proposal, delete a project or change model bindings.

### Managing projects

Open Projects and choose New project to add another independent project. Multiple projects may share a team. Only one project per team can run at a time. Archive retains history for a later return.

Delete is available on assigned, unassigned, finished and archived cards. The confirmation names the project and defaults to Cancel. Deletion rejects stale revisions, mismatched names, live work and concurrent chats. It removes the project thread, journal, voting records, model tickets and generated project directory. Team chat, simulation records, shared resources, exported copies and other projects remain. A numeric placeholder prevents ID reuse and reimport of removed legacy entries. Close any programs using the files before deleting. An interrupted cleanup can leave .deleting paths that need inspection.

### Optional external conversations

Keep chat in Agora available without provider registration. Connect each external identity explicitly per team and, where relevant, per project. Prefer a dedicated private bot conversation with verified sender and thread IDs. A label is useful for routing after identity verification. Use message IDs for deduplication and suppress echoes. Keep external channels read-only until you choose a [primary channel](plugins.md#choose-a-primary-channel). Answers and approvals then work there as they do in Workspace.

The older /bridge/message endpoint handles authenticated legacy commands. It is separate from this model conversation and can change simulation state. It does not provision external accounts, synchronize threads or deliver notifications. Do not expose it directly to the internet.

### Monitoring the team

Workspace and Tasks follow a live project automatically from the general team view. A project-specific URL stays on the selected project and shows a link if another project is running. Live activity comes from the recorded project journal. The general view follows the most recent project with recorded events when no project is running. Use Projects to inspect earlier runs.

Team activity is a chronological, horizontally scrollable chain. One checkpoint represents an entire voting round. Select it to inspect the question, tally and individual reasons. Select a submission to access the source. Scroll back to review earlier events. Return to the right edge to follow new events. Tasks shows the proposal and approval progress above the board.

During a live vote, highlighted voters have outstanding requests. Colored badges show responses already received. The main conductor moves while work is in progress, except with reduced motion enabled. Both chat icons stay still. An animated icon alone is never evidence of a completed task.

## Delivery

1. Describe the goal in built-in chat. Inspect the project summary and apply it.
2. Approve the acceptance tests the orchestrator drafts, or describe changes. [examples/tests.2048.json](../examples/tests.2048.json) shows the format, and `node agora.cjs tests PROJECT FILE.json` supplies your own before the first run.
3. Developers build in turn while a tester writes hidden tests. Every scenario runs in isolated browser frames with a restrictive content policy. Review untrusted source separately.
4. The release requires every binding scenario and the team's vote. A successful release appears in built-in chat. Check the actual result before deployment.

Example scenario for a counter project with `window.agora.load({count})` and `window.agora.state() → {count}`

```json
{"id":"C1","title":"A click adds one","given":{"count":0},"when":[{"click":"#add"}],"then":[{"state":"count","equals":1}]}
```

Run `node agora.cjs watch 7` for the live chain or `node agora.cjs status 7` for one snapshot. HEAD marks the most recent completed checkpoint. NOW shows work in progress. The workspace uses a pulsing marker and a jump-to-latest control. Select an agent for its project-wide estimated accuracy. Each closed decision counts once. Four matches out of five accepted decisions and four out of five rejected decisions give eight out of ten, or 80%. Incomplete votes never affect this estimate. The metric measures majority agreement. A unanimous team can still be wrong.

Run `node agora.cjs check 7` to repeat the approved suite on the latest version or `node agora.cjs check 7 2 1` for project 7, session 2, version 1. This verifies the suite and HTML digests and returns results without changing votes or history. [Session files](formats.md#session-files) lists what each artifact folder contains.

## Project workspace and review

Every local development session publishes shared work under `projects/<project>/workspace/`. Open `manifest.json` for revision names, authors, event numbers and SHA-256 hashes. Project deletion removes the workspace. Copy deliverables outside the project before deleting it.

- Published outputs include the brief, acceptance tests, hidden tests, test results and builds. The manifest excludes ballots, private chat, configuration and reviewer identities from voting. Treat published content as untrusted data. Keep secrets out of the project brief.
- HEAD follows the latest completed checkpoint, including a rejection, blocked run or test result. One pulsing marker shows current work. Use Live to return after scrolling back. Approval and readiness remain separate events. A check passing does not imply release.
- The orchestrator posts the relative artifact folder and opening instructions in project chat after approval. Find README.md and the versioned HTML together in `projects/<project>/artifacts/<session>/`. Use `node agora.cjs check PROJECT_ID SESSION VERSION` to rerun the approved suite. A stopped session does not produce an approved handoff.
- Stop in Models unloads an Agora-managed server and disables automatic restart. The model files and assignments remain. Finish active sessions first. External services are managed by their owners.

## Project views and agent handoffs

A project card shows the assigned team or **Open · No team assigned**. The Team Hub diagram uses the live roster and role palette. The center is the orchestrator. Group leads fan out to members. The diagram summarizes internal group links and labels a fully connected team. It does not draw every possible intra-group edge. The Workspace remains the detailed view. The setup assistant recommends a roster and leaves groups empty until configured.

In Workspace select **Project files** next to **Team library**. Expand folders and select an entry to preview it as plain text. The revision chooser follows related work by ticket, section, author and output type. The browser uses the project manifest, not a Git repository. Files outside recorded team history are marked accordingly. The operator can see additional local project source files. Agents can request only published revisions, not arbitrary files from this tree. The view excludes journals, archives, linked entries and hidden paths. Only supported text files up to 2 MB are shown outside the manifest.

Waiting with no named dependency appears as **Waiting**. A named dependency appears as **Waiting for A3, A4**. Requests needing an operator show **Needs you**. A project notification appears briefly near the chat control. An unread dot stays until you open it. The browser remembers the last viewed notice per project.

### Recovery

To resume an interrupted workflow, use **Resume activity** or `node agora.cjs recover PROJECT_ID`. See [decisions and recovery](decisions-and-recovery.md) for restoring an activity file to another team.
