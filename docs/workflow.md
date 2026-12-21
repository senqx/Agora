# How a team works

[Operator guide](operator-guide.md) · [Formats](formats.md) · [Correction rules](corrections.md) · [Orbit benchmark](../benchmarks/orbit/README.md)

New sessions use the [task workflow](#task-workflow). The [legacy workflow](#legacy-workflow) still runs `run --distributed`, component interfaces, legacy resume, the grid benchmark and `repair`, and every session whose server sets `AGORA_WORKFLOW=legacy`. Recovery always continues a session under the workflow it started with. Use [run controls and utilization](#run-controls-and-utilization) to interpret the time a team spends working.

## Task workflow

The task workflow is built for imperfect models. Every requirement becomes a test that the browser runs, and agents from different model families write, check and judge the work. [Formats](formats.md) defines every message and file it uses.

1. **Acceptance tests.** The orchestrator turns the brief into a test contract and 6 to 16 Given, When, Then scenarios. Before you see them, an agent from another model family predicts every expected value without seeing it, and the orchestrator rechecks the scenarios they disagree on. You approve the tests once, or describe changes and receive a revised draft. The project keeps them for every later session. A session whose request adds to the brief asks the orchestrator to update them, and you approve the update.
2. **Build and hidden tests.** A developer writes the page from the brief, the contract and the scenarios. At the same time a tester from another model family writes up to four hidden scenarios from the brief and the contract alone. Developers never see a hidden scenario unless it fails and triage confirms it.
3. **Browser checks.** Each version runs every binding scenario three times in an isolated browser, together with contract checks of the state shape. A failure becomes a repair task that lists the steps, the expected result and what the build did. A hidden scenario that passes every run, and fails when its last action is removed or its expectation is changed, becomes binding.
4. **Triage.** When a version passes every binding scenario but a hidden one keeps failing, a third agent from another model family predicts the value without seeing either answer. A prediction that matches the test keeps it, and the build must change. One that matches the build drops the test. Otherwise the orchestrator decides, and asks you only when the brief does not settle it.
5. **Exploration and review.** Once everything passes, one reviewer adds an exploratory scenario, which goes through the same checks. Then every agent except the version's author votes on release under the [voting rule](voting.md). Objections become the next repair task.
6. **Release.** Approval saves every binding scenario as the regression suite. The next session keeps the team-written scenarios that still fit the contract, and takes acceptance scenarios from the current acceptance tests.

Developers rotate on every build, so a repair gets a fresh view and often another model. Agora prefers a different model family than the developers for the tester, the triage agent and the exploratory reviewer. It reads the family from the model ID, so `gpt-6.3-astra` and `gpt-6.2-sol` share one. The team's Implementation binding is not used here.

You are asked only for the acceptance tests, a hidden test the brief does not settle, a review vote the orchestrator cannot settle, and after every six builds without an approved version. A repeated, unchanged version is returned without new checks. The [token report](formats.md#token-report) shows where the session spent its tokens.

## Legacy workflow

The sections from [Pilot first](#pilot-first) through [Agree on acceptance criteria](#agree-on-acceptance-criteria) describe the legacy workflow. Follow it from [planning](#planning-feedback-and-skills) through [assignments](#confirming-assignments), [voting](#private-ballots), [testing](#when-each-role-starts) and [repairs](#concurrent-repairs). [Private ballots](#private-ballots), [monitoring](#monitoring-a-team) and [run controls](#run-controls-and-utilization) apply to both workflows.

## Pilot first

For a new distributed browser project using consensus and no explicit component interfaces, bind the team's strongest coding model to **Implementation**. Agora uses that binding for the first engineer's standalone pilot. The operator chooses the strongest model. Agora does not infer ability from model size.

The direct-v1 workflow skips preliminary component proposals. Static checks and three sandbox loads precede the first private vote. Reviewers receive the brief and the full candidate source. While the team votes, a tester drafts one interaction check for the sandbox. Its unapproved expectation is advisory. The final ballot on a split can inspect the observation, and formal QA can reuse it. A malformed probe supplies no evidence. A positive decision opens formal QA only. Startup failures go to engineering. A declined runnable pilot first needs [approved repair checks](corrections.md#before-the-first-approved-pilot). Corrections must pass them before another pilot vote. The three-attempt budget still applies. QA proposes executable smoke tests and a second agent explores an additional path. The existing test verification, regression checks and handoff vote still apply. A saved candidate can be inspected even when delivery is blocked.

Without this binding, the staged planning workflow below still applies. Explicit interfaces retain component review. Recovery follows the saved session policy.

## Single author, collective verification

New distributed consensus sessions use `single-v1`. Each artifact has one owner. The first engineer owns the pilot and targeted corrections. For a direct pilot, the planner or orchestrator proposes the completion plan once the pilot passes review. A tester writes smoke tests and a second specialist checks a different path. A documentation specialist, planner or designer writes the usage instructions. Agora adds exact launch and verification details before the README vote. Handoff requires both technical and documentation approval. Rejected work returns to its owner.

Bind **Implementation** to the strongest available author model. Agora uses the configured model for drafting and the individual model on each reviewing seat. It does not infer which model is strongest. Owners cannot vote on their own artifacts. When the orchestrator proposes a resolution, all agent seats vote. Older sessions keep their recorded rules.

## Monitoring a team

Team Hub → Hub settings sets the maximum number of current teams, including drafts. The default is five. Lowering it preserves existing teams. Team IDs use the smallest free nonnegative integer. An unassigned project uses null. Project IDs remain separate. A team URL can refer to a different team after deletion. Save the project history before deleting or reusing a team.

The Hub refreshes indicators every 2.5 seconds while visible. Voting takes priority during an open round. Working includes productive work while another agent needs input. Waiting indicates a clarification or input dependency. A paused simulation, a blocked project and an idle team have separate labels. Off indicates lost service connectivity or a missing engine. It does not test each LLM provider. Reduced motion disables the pulse. See [team states, disputed decisions and recovery](decisions-and-recovery.md) for the available actions in each state.

In Workspace drag the background to pan. Ctrl-drag or Command-drag selects visible agents. Shift adds to that selection. Expand a group first to select its members. Name and agent number identify each collaborator. Editing the roster remains restricted during active work.

An agent can request a missing preference via the orchestrator. The preferred format is `WAIT_FOR_INPUT Question? | first suggestion | second suggestion | third suggestion`. The number of choices varies. Other accepts free text. Plain questions allow a free-form answer. The question travels through the existing input queue. Answer from the notification or use `node agora.cjs answer PROJECT REQUEST "Your answer"`. Unblocked work can proceed. The response becomes part of the project context.

## Reviewing work and retaining history

Open a live voting checkpoint to review the question, purpose, scope and submitted revisions. A task authorization can change no files. A draft file is a published workspace revision. Added and modified content is compared to the previous submission of the same kind and ticket within that session. The comparison groups changed lines between a common prefix and suffix. It is not a Git commit. Model review context includes the submitted work and a bounded comparison. The code check detects obvious prose. Execution and testing remain necessary.

Open Project files to navigate published files, see the last recorded contributor, search by path and inspect text without executing it. Journal data, hidden files and private ballots are outside that view.

Use `node agora.cjs chain PROJECT` for the milestone JSON. Instructions are block zero. Proposals, decisions, assignments, completed tickets, test outcomes, handoffs and stops are recorded without line diffs, individual ballots or model calls. Each block links to its predecessor via SHA-256 over the UTF-8 JSON serialization of index, previous and details in that order. The head is the latest hash. Keep an independent copy of the head if you need to detect a complete rewrite. This is a local history without distributed consensus or signatures.

Use `node agora.cjs history PROJECT` to list checkpoints and `node agora.cjs history PROJECT KEY` to inspect a compressed snapshot. This operator-only export also contains the technical journal, including individual ballots. Do not pass it to agents. The chain is reconstructed for legacy snapshots. New snapshots verify their chain against the milestone records on load. Finishing or archiving creates a separate snapshot. Project deletion removes its in-project history.

## Reproducible input checks

An interface can declare `gates.layout` for elements that the integrator needs before adding behavior. Each case may inspect count, text, attributes or visibility. Agora loads the proposed static page in the browser sandbox. A failed check returns it to the layout owner before voting. Reviewers see the passing cases for the revised page. The separate pilot and update suites still run after integration. Leave dynamically created elements out of the static checks.

The optional `fixtureBefore` list in an interface contract specifies which browser actions require a fixed initial state. The Orbit fixture lists `key` and `swipe` because a fresh board has random positions. If a submitted test omits setup, Agora returns it to QA before voting. The same check applies to public cases. Fresh-load, theme and restart checks can still run without a fixture. This precondition does not guarantee deterministic outcomes if a later action also introduces randomness.

For these contracts the test author chooses a starting state before writing actions. The structured response schema permits `fixture: null` for a fresh page and restricts that branch to actions that need no setup. A fixture object must match the contract's numeric fields and fixed array lengths. Agora converts it into a single setup step and rechecks the result even when a provider ignores the schema. Existing action-based fixtures and saved suites remain readable.

The structured authoring format asks for two focused smoke or update cases, each with at most one action. A separate exploratory assignment can exercise longer sequences. Every proposed case still goes through the same verification, review and regression checks.

For the first two exploratory attempts, Agora offers visible buttons with a unique ID that the approved cases have yet to click. The tester chooses a control and supplies an independent expected result. If there are no suitable buttons or both attempts fail, the tester can choose a different interaction or a longer sequence within the same attempt budget.

For example, a form with a three-number input and a running total might declare `{"fixture":{"values":3,"total":"number"},"fixtureBefore":["key"]}`. One case in its suite could look like this.

```json
{
  "name": "Submit all three values",
  "fixture": { "values": { "entries": [{ "index": 0, "value": 3 }, { "index": 2, "value": 6 }] }, "total": 2 },
  "actions": [{ "kind": "key", "selector": "body", "value": "Enter" }],
  "assertion": { "kind": "text", "selector": "#total", "expected": "11" }
}
```

The entries expand to `[3, 0, 6]` before execution. Indices start at zero and must be distinct and in bounds. Unlisted positions are zero. The compiled cases and votes use the full arrays so the browser and reviewers see the same state.

## Confirming assignments

Before starting a delegated planning, component, layout, integration, patch or test assignment, the assignee describes its plan and answers a small question. For a component with multiple distinct example outputs, the question shows arguments and asks which output to expect. Other assignments check the type of deliverable. The answer is checked against the contract. The orchestrator returns the mismatch and the expected answer on each miss. The next attempt uses the next example when available.

The assignment keeps the three-attempt budget. A matching answer ends the exchange. After three misses the same agent proceeds with an unconfirmed flag, and the reviewers see the missed probes. A missed probe cannot block a change by itself or create another ticket. Normal votes and mandatory tests still apply. A provider outage remains a runtime error. The cap bounds the number of attempts, without guaranteeing understanding or a fixed wall time.

Look for `Read-back` and `Read-back result` in the operator journal. The discussion summary in `node agora.cjs status PROJECT` and `node agora.cjs audit PROJECT` includes the number confirmed on attempts 1, 2 and 3, and assignment details for unresolved cases. A successful answer can come from guessing. Use subsequent work and tests to evaluate real understanding.

## Private ballots

Every voter returns a private JSON ballot that cites an evidence card and gives a short reason. YES approves. NO reports a problem and may suggest a fix. UNCERTAIN abstains. At least 80% YES approves and at least 80% NO returns the proposal for revision. Only a split triggers one anonymous exchange and a final private ballot. A NO that cites an executed failure blocks approval. Decisions the team cannot settle go to the orchestrator and then to the user. [Voting](voting.md) gives the full rule with examples.

During the discussion each voter checks one anonymous reason, from either side, against the evidence. Reasons remain opinions until verified. A confirmed browser challenge blocks handoff and adds a regression test. Required executable checks apply even with unanimous support.

### Executable challenges

In consensus sessions a reasoned NO opens discussion but cannot block approval on its own. A reviewer can cite an existing, executed failing case. When a runnable pilot or handoff has passed its existing checks, any voter can instead submit one new test in their first private ballot. There is no additional author call. For example, if a counter stops incrementing on the second click, the voter could send this ballot.

```json
{
  "vote": "NO",
  "kind": "challenge",
  "evidence": "E2",
  "reason": "The second click leaves the counter at one.",
  "correction": "Update from the current count.",
  "challenge": {
    "actions": [
      { "kind": "click", "selector": "#add", "value": "" },
      { "kind": "click", "selector": "#add", "value": "" }
    ],
    "assertion": { "kind": "text", "selector": "#out", "expected": "2" },
    "actual": "1"
  }
}
```

- Only data is accepted. Use up to five actions (click, key, input, swipe or a declared initial fixture) and one text, count or visibility assertion. Values are strings. The runner never executes reviewer-supplied test scripts.
- Agora filters duplicates and conflicts, then runs the claimed expectation beside a control that checks the predicted actual value. A setup error, wrong prediction, passing test or inconsistent failure ends that challenge without asking another agent. Failed reproduction is inconclusive.
- The first candidate that reproduces three times gets one panel per handoff vote. Two other voters independently predict the expected value from the scope, actions and measurement. They do not receive the proposed result, observed result, author or votes. The build owner and reporters are excluded. Different models are preferred. The first mismatch or uncertainty stops the review. Further candidates do not receive a panel in that vote.
- Only two matching predictions confirm the test. A confirmed failure blocks this build, appends the exact case to the approved suite, and enters the normal bounded repair process. The unchanged case runs again after corrections and subsequent updates. The combined suite is limited to 16 cases. A challenge cannot itself trigger another challenge.
- The two reviewers can share a misconception. The journal preserves the evidence for audit. These rules apply to the built-in browser workflow. Historical sessions and legacy comparison policies retain their original behavior.

### Legacy review policies

New projects record `deliberation-v2`. Both votes use the same question, submission and evidence. A vote to attempt repair authorizes another attempt only. The legacy full policy runs all four steps below. [Adaptive review](decisions-and-recovery.md#review-policy) can finish a routine approval after step 2. A clarification request triggers discussion even when the approval threshold is met.

1. E1 describes the current scope. E2 contains the submitted item. E3 summarizes available results. These cards may use excerpts. E4 lists executable actions and assertions for the selected checkpoint, component examples, QA proposal or integrated build when applicable. Each T identifier is local to that question. PLANNED cases have no observed result. PASS and FAIL describe actual executions. A reviewer also receives its own isolated observation when available.
2. Each voter privately returns JSON. YES has kind `approve`, `clarify` or `suggest`. Questions and suggestions remain advisory. NO requires a reason, a proposed correction and supporting evidence. A failure must name an actually failed T identifier. A requirement conflict needs two complete, verbatim clauses from the current scope and proposed change. The validator recognizes opposite predicates and unequal values for the same numeric or boolean setting. It cannot resolve arbitrary natural-language contradictions.
3. Agora removes ballot metadata, masks common identifiers, deduplicates and shuffles arguments. Each voter investigates one claim and returns evidence and a reason. A bounded digest can shorten individual arguments. Free text may imply a view. No model receives the operator journal or a vote count.
4. Every voter submits a final private response. A verified rejection reaches the owner on the original work item. Questions and suggestions are recorded separately. Unsupported objections remain visible as unverified, retain their original NO and count on the nonblocking side of the policy tally. They receive no individual agreement credit. New sessions open disputes at 40% through 60% effective support. Only verified objections reduce this tally. Raw ballots remain visible for analysis. Mandatory test failures always veto release. Malformed replies get one format retry. A second failure leaves the decision incomplete.

For example, a voter who sees T1 fail could submit

```json
{"vote":"NO","kind":"failure","evidence":"E4","required":"T1","observed":"FAIL","reason":"Two rows are visible and three are required.","correction":"Render all three rows."}
```

In Workspace, open a proposal for executable checks and the decision for the tally. In the audit, `comparison.raw` counts original model choices and unverified objections. In `consensus-v4`, `comparison.effectiveApprovals` adds unsupported rejections to explicit approvals. A validated challenge blocks the build and its reporter receives no default approval. Audit reports `explicitApprovals`, `originalRejections`, `unverified` and `effectiveApprovals` separately. Agent agreement uses the original vote. See [core decisions](core-decisions.md). `switched` counts individual changes, `changed` identifies changes in the ballot outcome, and `improved` or `worsened` describe agreement with linked tests before a veto. Decisions without an executable target are unscored. A passing suite may miss defects. Keep raw journals private. Earlier versions and the standalone smoke calibration use different scoring rules.

## Blocker ownership

A blocker records who reported it, who is responsible for the next action, and why. Open the blocked task to see both people. The reporter keeps the original assignment.

During a task an agent can send `BLOCKED A4 | Need the input type for the parser before writing the adapter` (or set `workspaceAction` to that string). Use A0 for unknown ownership. Agora checks the suggestion against the task's dependencies and submitted build. Other requests go to the orchestrator for triage. One advisory handoff is allowed per open blocker. Advice grants no write access and does not bypass review.

If a required browser fixture is missing on every verification run, the build owner receives a repair request through the normal revision vote. QA retries the exact proposed suite on the next build before approval. A wrong expected result alone does not trigger this route. Existing repair limits and operator escalation still apply. Activity preserves the report and resolution after the task closes.

## When each role starts

1. The orchestrator scopes the brief and assigns owners and prerequisites. Voters review the work before execution.
2. Design and engineering work can overlap after scope approval. A component with declared prerequisites waits for each required ticket to finish. A single agent takes only one assignment at a time.
3. The integrator uses approved work to publish a standalone pilot. On a new project the orchestrator opens the actual HTML in an isolated browser frame. Startup errors and empty pages block QA. The team can vote to repair the pilot within the build budget.
4. Only after startup succeeds does the tester receive an executable-test ticket. The ticket records the pilot event, version and content digest. QA receives the brief and a compact inventory of rendered elements. An initial load check cannot establish correct gameplay.
5. The tester proposes cases with a name, ordered actions and a separate mandatory assertion. Supported actions include click, input and key. Assertions can check text, element count or an attribute. For example, a tester who found a reset button and a score element might submit this case.

```json
{"cases":[{"name":"Reset score","actions":[{"kind":"click","selector":"#reset","value":""}],"assertion":{"kind":"text","selector":"#score","expected":"0"}}]}
```

6. Agora compiles validated cases into the same sandbox steps used for saved suites. Legacy steps must also end in an assertion. The proposed cases must meet the [executable verification rules](corrections.md#when-a-proposed-test-becomes-binding) before the team can adopt them. The approved cases stay in the regression suite for later builds. Tests run against the exact submitted version before the tester writes a review.
7. A failed required check prevents handoff even after a majority vote for release. The team votes on corrections, then reruns the same suite against the new version.

## Planning, feedback and skills

The orchestrator records the brief in `workspace/brief.md` and proposes project skills before work starts. Assignments name the agents who will use each skill. Published library skills can be referenced. New skill guides are scoped to the project and shown in the assigned agents' profiles. They do not silently change other projects or permanently install tools.

New sessions record a Dependency graph event with one-based task IDs, owners and prerequisite IDs. Only earlier tasks can be prerequisites. A fresh team without a Planner proceeds directly from the orchestrator’s plan to component votes. Teams with a Planner review the orchestrator’s ordinary proposal once, including its assignments. Staged builds and fixed interfaces retain their component checks. Older saved sessions retain their original review sequence.

Individual work authorizations, revisions and handoffs remain subject to votes. Editing a Markdown note does not authorize a task change. The project records the action plan, feedback, decisions and final roadmap as Markdown. A member can publish shared knowledge with `WRITE_NOTE topic.md` followed by Markdown. Changes to another member's note go to its owner. Private ballots stay outside this channel.

Project files use stable names. The explorer shows one entry per path. Open the file to see the original creator, latest editor and older revisions. Project output is isolated from other teams. Earlier agent-prefixed workspace files remain readable under descriptive names without rewriting existing archives.

### Concurrent repairs

A single output file can have multiple independent engineering tickets. After a repair is authorized, the orchestrator can propose up to six disjoint line ranges on the submitted version, one per engineer. The team votes on this change in assignments. If no valid split is approved, the original repair owner continues. Otherwise Agora dispatches the jobs together, waits for all drafts before voting, and requires approval of each replacement. It merges against the same base from the bottom up, then repeats the build checks and handoff review. Browser pilot failures follow this process before QA begins. The specialized grid workflow retains its component assembler. A server with a single inference slot queues simultaneous requests.

### Run controls and utilization

Pause and Resume in Workspace and Tasks operate on the same live session. The gate prevents dispatching more requests or consuming pending responses until resume. A running model request or browser check can finish and still consume resources. Its reply waits in memory. A paused run still reserves the team. Keep the Agora service running. After restarting, select Resume activity for a session with a recovery checkpoint. A remote endpoint can still time out. An operator can answer a pending question while paused. The team processes the answer after resume.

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

New staged sessions record `componentPolicy: contract-v1`. Existing checkpoints keep their original prompts and replay rules. The automatic planner assigns up to three independent pure JavaScript helpers. The integrator owns the page, rendering, event handlers and persistent state.

Each helper has one active specification. For a held task, the owner submits a complete replacement for review. Approval replaces the text used by the engineer, reviewers and integrator. The signature, owner, dependencies, return type and mandatory examples stay fixed. The journal retains the previous proposal and records the approved text on the **Scope cleared** event. Component-specific directions stay with their ticket.

### Revise a pilot example

In new staged projects, the pilot example stays provisional until plan approval. After rejection the planner rechecks the initial state, action and expected result against the original request and review feedback. A changed example replaces the old one in the next review. The activity log retains both versions. Without a planner the orchestrator can submit one revised plan. Operator-supplied interfaces and mandatory checks stay fixed. Saved sessions keep their original review sequence.

The development workspace can contain JavaScript helper files. Agora embeds their code in the offline HTML during integration. When the user requests one file, reviewers check that the packaged result works independently. A separate development file alone does not establish a violation. A delivered HTML file that depends on a separate script still fails.

### Agree on acceptance criteria

New automatic staged plans with consensus voting use [`criteria-v2`](voting.md#review-channels). The planner describes each pure helper and provides two distinct JSON argument arrays in `exampleArgs` and `boundaryArgs`. For an increment helper, these might be `"[2]"` and `"[0]"`. The team reviews the plan together. A held scope must clear before its acceptance review.

Before engineering starts, each agent independently predicts the two results in order, and gives a short reason. Reviewers see the component rule and inputs without implementation output or peer answers. Invalid replies get one retry. Agora compares complete typed vectors, ignoring object key order. The unique most frequent vector becomes a proposal. The team votes on it separately for each helper. A tie or a declined proposal requires clarification before a single new derivation attempt. If that fails, work stops. Reviewers can suggest additional cases in their ballot. Suggestions remain advisory.

The approved pair of examples stays fixed through repairs. An increment that returns zero for zero fails before its implementation ballot if the team agreed on one. An incorrect shared prediction can also reject correct code. Keep independent integration and regression tests. Explicit operator interfaces retain their supplied examples. Older sessions replay their original sequence.

Agora checks syntax and executes the examples in the isolated browser before opening a component ballot. A wrong result, exception or input mutation returns the draft to its owner. The failed draft consumes no team vote. A **Component verified** event records the passing source digest and example count. Reviewers receive the tested cases and results. Passing an example only establishes that case. Integration, smoke tests and regression checks still apply.
