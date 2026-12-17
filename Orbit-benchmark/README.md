# Orbit Lab clean runs

Use a dedicated local Agora instance on port 4317. The setup command deletes the previous idle Orbit Lab benchmark project, Alpha team, its published library and bindings. It refuses other active teams and projects. Save any desired results outside Agora's projects and library first.

1. Start Agora with `node agora.cjs serve`. Run all commands from the application directory. Load the four built-in models (qwen08, qwen2, gemma1, coder15). Register an OpenAI-compatible provider named `orbit9b` serving `Qwen3.5-9B`. Confirm each model ID with `node agora.cjs models`. The exact bindings are in team.json. Keep model versions, quantization and server parallelism consistent.
2. Run `node Orbit-benchmark/fresh.cjs setup`. This creates a new team from the 16 profile files, four groups and five group links. It verifies profile uniqueness. Only the orchestrator is outside the 15-person electorate. A01–06 cover engineering, A07–10 testing, A11–13 review, A14 planning and A15 design. The planner chooses ticket owners. Participation in a ballot does not imply the voter implemented a feature.
3. Record the printed IDs. Open `http://127.0.0.1:4317/team/TEAM/?project=PROJECT#workspace` and share the link with the observer before starting. Switch to Tasks for ticket status.
4. Run `node agora.cjs run PROJECT --distributed` once, substituting the new numeric project ID. Do not resume, seed a prototype, copy old artifacts, change votes or patch the game. File requests use the current project's published workspace. The 9B binding handles engineering, executable test authorship and integration. Individual assignments handle planning, design, reviews and private voting.
5. Inspect the outcome, including invalid drafts, response times, vote completeness, correction attempts, approved tests, browser results and launch documentation. Check gameplay independently before accepting a release. Agreement alone cannot establish accuracy. Record framework changes between trials. A new ID isolates project context but does not guarantee identical model outputs or clear provider-side logs.
6. Save a summary outside team-visible directories. For a retry repeat from step 1, including setup. Use `node Orbit-benchmark/fresh.cjs reset` only to remove an idle fixture without creating its successor. Stop any temporary inference processes after the experiment.

## Repeating the staged interface benchmark

Use the setup above. Replace step 4 with `node agora.cjs run PROJECT --distributed --interfaces Orbit-benchmark/interfaces.json`. Replace PROJECT with the printed numeric ID. The interface file assigns separate owners and provides public examples for this benchmark. This evaluates an operator-specified decomposition. It does not measure how well an unassisted planner would design the team. The implementation model writes the helpers, static layout, integration, tests and additive feature on behalf of assigned agents. The smaller assigned models handle the planner, individual reviews and private votes.

For the bounded reasoning configuration, start the implementation server with `--reasoning auto --reasoning-budget 768` and two slots. Set `AGORA_IMPLEMENTATION_THINKING=1` in the environment of the Agora server before launching it. A different provider may lack these options. Keep public model identities, server settings and the interface revision in your experiment notes. See [correction rules](../Agora-Corrections.md).

### Independent inspection

1. For a current project run `node Orbit-benchmark/verify.cjs PROJECT VERSION`. The 46 browser cases comprise 20 gameplay scenarios, two checks of printed numbers and 24 tests that isolate a single remaining pair. The original digest is verified before execution. Failures do not change the project.
2. If these checks expose a last-pair defect in the terminal-state helper, the optional command `node Orbit-benchmark/inspect.cjs PROJECT INSPECTION --repair` creates a separate review. INSPECTION is a new positive sequence number. This command is specific to this defect. Use only a trusted local benchmark with its original loopback model servers available. It uses the original role profiles, implementation model and voters. Supply the same reasoning environment as the original run. It neither calls hosted services nor changes the original journal.
3. The helper owner gets up to four targeted attempts. The owner cannot rewrite the page. Each edit is applied to the exact approved module and evaluated in isolated browser frames. A revision must pass all applicable cases and receive a private majority vote before the runner publishes it under `Orbit-benchmark-results/Inspection-PROJECT-INSPECTION/`. The directory also records local JSON events and inference metadata. Do not share that directory as a public download.
4. To replay the recorded patch and run additional single-vacancy checks, use `node Orbit-benchmark/inspect.cjs PROJECT INSPECTION --verify`. This step needs a supported local browser and the preserved project files. No model server is needed. An archived `Orbit-benchmark-results/Alpha-PROJECT-backup/` snapshot takes precedence over the live project path. Verification checks internal consistency, voter membership and hashes. A local journal can be edited by its owner and provides no external proof of authenticity.

Report clean-run results separately from later repairs. Compare initial and final majorities, individual changes, invalid messages, incomplete decisions and mandatory check failures. For legacy runs include how many approvals came from unsupported objections. Independent browser checks are not independent samples of general task reliability.

## Monitoring a team

Team Hub → Hub settings sets the maximum number of current teams, including drafts. The default is five. Lowering it preserves existing teams. Team IDs use the smallest free nonnegative integer. An unassigned project uses null. Project IDs remain separate. A team URL can refer to a different team after deletion. Save the project history before deleting or reusing a team.

The Hub refreshes indicators every 2.5 seconds while visible. Voting takes priority during an open round. Working includes productive work while another agent needs input. Waiting indicates a clarification or input dependency. A paused simulation, a blocked project and an idle team have separate labels. Off indicates lost service connectivity or a missing engine. It does not test each LLM provider. Reduced motion disables the pulse.

In Workspace drag the background to pan. Ctrl-drag or Command-drag selects visible agents. Shift adds to that selection. Expand a group first to select its members. Name and agent number identify each collaborator. Editing the roster remains restricted during active work.

An agent can request a missing preference via the orchestrator. The preferred format is `WAIT_FOR_INPUT Question? | first suggestion | second suggestion | third suggestion`. The number of choices varies. Other accepts free text. Plain questions allow a free-form answer. The question travels through the existing input queue. Answer from the notification or use `node agora.cjs answer PROJECT REQUEST "Your answer"`. Unblocked work can proceed. The response becomes part of the project context.

## Reviewing work and retaining history

Open a live voting checkpoint to review the question, purpose, scope and submitted revisions. A task authorization can change no files. A draft file is a published workspace revision. Added and modified content is compared to the previous submission of the same kind and ticket within that session. The comparison groups changed lines between a common prefix and suffix. It is not a Git commit. Model review context includes the submitted work and a bounded comparison. The code check detects obvious prose. Execution and testing remain necessary.

Open Project files to navigate published files, see the last recorded contributor, search by path and inspect text without executing it. Journal data, hidden files and private ballots are outside that view.

Use `node agora.cjs chain PROJECT` for the milestone JSON. Instructions are block zero. Proposals, decisions, assignments, completed tickets, test outcomes, handoffs and stops are recorded without line diffs, individual ballots or model calls. Each block links to its predecessor via SHA-256 over the UTF-8 JSON serialization of index, previous and details in that order. The head is the latest hash. Keep an independent copy of the head if you need to detect a complete rewrite. This is a local history without distributed consensus or signatures.

Use `node agora.cjs history PROJECT` to list checkpoints and `node agora.cjs history PROJECT KEY` to inspect a compressed snapshot. This operator-only export also contains the technical journal, including individual ballots. Do not pass it to agents. The chain is reconstructed for legacy snapshots. New snapshots verify their chain against the milestone records on load. Finishing or archiving creates a separate snapshot. Project deletion removes its in-project history.

## Two private votes and one discussion

New project runs record `deliberation-v1` in the session. Keep the same question, artifact and evidence for both votes. A vote to attempt repair means that another attempt is warranted. It never authorizes shipment.

1. Each voter gets the operator's scope (E1), current submission (E2) and, where available, executed checks (E3). Cards can be excerpts. A reviewer with an isolated test also gets that observation. Each voter independently submits a JSON ballot. A rejection includes an actionable correction. An approval uses an empty correction string.
2. Agora removes voting metadata, masks common identifiers, deduplicates identical arguments and shuffles them. Each voter investigates one anonymous argument and returns only `evidence` and `reason`. Short packets keep every distinct argument represented, so some text can be truncated. Agents never receive the operator journal or a peer tally. Free text can still reveal the likely view of its author.
3. Everybody votes privately once more with the arguments and assessments. The final majority decides, subject to mandatory checks. An executable failure still blocks approval. Only final ballots count for agent agreement. Corrections go back to the owner on the original work item. No automatic follow-up tickets are created.

For example, when E3 reports a failed row count, a voter could submit

```json
{"vote":"NO","evidence":"E3","reason":"Two rows are visible and the spec requires three.","correction":"Render the third row too."}
```

A valid evidence ID proves only that the referenced card exists. It cannot establish the truth of the reason. A malformed message is retained with its validation error and retried once. A second failure leaves the decision incomplete. No invalid response becomes a yes vote. Treat raw project journals as operator-private. The standalone smoke calibration and historic journals use their own scoring rules.

Use `node agora.cjs status PROJECT` for live totals and `node Agora-audit.cjs PROJECT` in the installation folder for the recorded comparison. In Workspace open a decision to see how the tally changed. `switched` counts individual changes across all paired votes. `changed` counts majority reversals. `improved` and `worsened` compare reversals with the result of the linked checks, before applying any veto. Report an unscored reversal separately when a question has no executable target. Passing examples do not prove full correctness. A reversal alone does not establish a causal benefit from discussion.

## When each role starts

1. The planner scopes the brief. The team votes on the plan and component responsibilities. Any agent can participate in a private vote even while waiting for a task.
2. Design and engineering work can overlap after scope approval. A component with declared prerequisites waits for each required ticket to finish. A single agent takes only one assignment at a time.
3. The integrator uses approved work to publish a standalone pilot. On a new project the orchestrator opens the actual HTML in an isolated browser frame. Startup errors and empty pages block QA. The team can vote to repair the pilot within the build budget.
4. Only after startup succeeds does the tester receive an executable-test ticket. The ticket records the pilot event, version and content digest. QA receives the brief and a compact inventory of rendered elements. An initial load check cannot establish correct gameplay.
5. The tester proposes cases with a name, ordered actions and a separate mandatory assertion. Supported actions include click, input and key. Assertions can check text, element count or an attribute. For example, a tester who found a reset button and a score element might submit this case.

```json
{"cases":[{"name":"Reset score","actions":[{"kind":"click","selector":"#reset","value":""}],"assertion":{"kind":"text","selector":"#score","expected":"0"}}]}
```

6. Agora compiles validated cases into the same sandbox steps used for saved suites. Legacy steps must also end in an assertion. The team votes on the proposal. Approval freezes the suite for this session. Tests run against the exact submitted version before the tester writes a review. An approved suite from an earlier version can be reused on a correction.
7. A failed required check prevents handoff even after a majority vote for release. The team votes on corrections, then reruns the same suite against the new version.

## Planning, feedback and skills

The orchestrator records the brief in `workspace/brief.md` and proposes project skills before work starts. Assignments name the agents who will use each skill. Published library skills can be referenced. New skill guides are scoped to the project and shown in the assigned agents' profiles. They do not silently change other projects or permanently install tools.

A dedicated Planner owns the normal plan vote. On a fresh project without a Planner, the orchestrator instead authors the action plan and shares the full brief and plan with each agent. Members independently accept it or make a concrete suggestion. The orchestrator responds to every distinct suggestion, including a reason for each decline. The team reviews the revised proposal and explanations. Round two can end the consultation by unanimous acceptance. Otherwise a third review ends the consultation and the orchestrator records its final responses. This cap limits review loops. The final plan can still contain disagreements. Consultations never affect ballot scores.

Individual work authorizations, revisions and handoffs remain subject to votes. Editing a Markdown note does not authorize a task change. The project records the action plan, feedback, decisions and final roadmap as Markdown. A member can publish shared knowledge with `WRITE_NOTE topic.md` followed by Markdown. Changes to another member's note go to its owner. Private ballots stay outside this channel.

Project files use stable names. The explorer shows one entry per path. Open the file to see the original creator, latest editor and older revisions. Project output is isolated from other teams. Earlier agent-prefixed workspace files remain readable under descriptive names without rewriting existing archives.

### Concurrent repairs

A single output file can have multiple independent engineering tickets. After a repair is authorized, the orchestrator can propose up to six disjoint line ranges on the submitted version, one per engineer. The team votes on this change in assignments. If no valid split is approved, the original repair owner continues. Otherwise Agora dispatches the jobs together, waits for all drafts before voting, and requires approval of each replacement. It merges against the same base from the bottom up, then repeats the build checks and handoff review. Browser pilot failures follow this process before QA begins. The specialized grid workflow retains its component assembler. A server with a single inference slot queues simultaneous requests.

### Run controls and utilization

Pause and Resume in Workspace and Tasks operate on the same live session. The gate prevents dispatching more requests or consuming pending responses until resume. A running model request or browser check can finish and still consume resources. Its reply waits in memory. A paused run still reserves the team. Keep the Agora service running. Restarting the process interrupts the session. A remote endpoint can still time out. An operator can answer a pending question while paused. The team processes the answer after resume.

After the session ends, Team activity and the CLI status JSON expose utilization. Times use a monotonic clock. Percentages use total elapsed session time including pauses. The recorded intervals exclude paused time.

* Run utilization equals the union of dispatched model and browser check intervals divided by elapsed time. Two concurrent requests for ten seconds contribute ten active seconds. Waiting is elapsed time less active and paused time.
* Team utilization equals the sum of distinct busy times for each seat divided by elapsed time times seats. Seats include the orchestrator. Only dispatched model calls are credited to seats. Browser checks contribute to run utilization. The agent breakdown is in the session utilization object.
* Combined slot wait is cumulative agent time waiting for local model slots. It may exceed elapsed time. It excludes server-internal queues, which are indistinguishable from network and inference latency at this boundary.

This is service utilization, including voting, rework, failed calls and network time. It does not estimate processor load, inference quality or time spent exclusively on accepted work. Legacy sessions lack interval data. Checkpoints in the visual chain use one-based positions. The underlying archive keeps its existing zero-based block indices.

### Team navigation

The workspace header links to Team Hub, Projects and Models. Hub settings are below the main navigation. The iris animates during an active project and delayed loads, respecting reduced motion. Team library, Groups, Settings and Project files have a Workspace return link. Links from a selected project preserve its ID. Project files uses a full page with folder and revision navigation.

Tasks lists open work. Journal tickets appear after assignment in the current session, and disappear on completion. Select a card for its description, creator, assignee and outstanding dependencies. Review pending proposals and closed work in Team activity. The journal remains the authoritative task directory.

Team library displays the latest revision of each shared Markdown file by project. It reads from the project file index without copying content into unrelated runs. Project skills remain project-scoped. Use Agent profiles to inspect the read-only init.md snapshots. Published team skills retain their existing assignment controls.

### Bounded engineering contributions

For a distributed single-page project with a dedicated Planner and implementation model, the general plan now requests two to four independent helper functions where the team size permits. Each has one owner, name, arguments and result contract. Layout, input wiring and lifecycle belong to integration. The specialized grid path is unchanged. The interface is part of the reviewed scope.

Each helper gets 1,600 output tokens with one compact 2,400-token retry per attempt. Bodies are limited to 2,200 characters. The planner supplies one example input and expected JSON result per function. The runtime checks syntax, then executes that example inside the isolated browser before review. A failed example returns to its owner. A malformed or truncated body never enters a vote. Only unresolved work retries within the existing four-attempt limit. The integrator can retry a truncated document once at the same 6,500-token ceiling. A valid body does not establish correctness. Browser checks and voting still gate delivery.
