# Agora implementation review

Archived record of the checks for version 0.1.0. Paths and rules may differ from the current release. See the [changelog](../../CHANGELOG.md).

## Current release checks

Run the [verification suite](../../CONTRIBUTING.md#run-a-clean-checkout) from a clean copy. The suite exercises model selection, structured output validation, task scheduling, corrections, browser assertions, voting, storage, CLI and HTTP workflows. Record the revision and environment separately with each live result.

| Area | Change | Remaining risk |
| --- | --- | --- |
| Startup | Bind loopback before loading data. Reserve a single writer per workspace. Match the CLI and benchmark commands to the active installation. | Ctrl+C and termination release the lock. A killed process can still leave one, and a reused process ID needs operator inspection. |
| Storage | Write through a temporary file and atomic replacement. Preserve revisions and reconcile interrupted sessions and ledgers. | Individual file replacement cannot make a multi-file operation transactional. Back up idle workspaces. |
| Engineering | A dedicated planner can assign small independent functions with explicit examples. Retry only unfinished contributions. | One example can miss edge cases. Integration can still discard correct work or introduce defects. |
| Review | Check examples in isolated browser frames. Keep votes private and measure completed decisions separately from product behavior. | Agreement can be correlated. Compare both private majorities against executable checks. Incomplete development ballots block the decision. |
| Scope | Resolve role, group and agent skills at launch. Limit guidance to the assigned actor and keep handoffs separate from private ballots. | Short prompts can omit relevant details. Verify critical requirements in executable tests. |
| UI | Separate the four page sources from the HTTP server. Load shared branding once and retain project navigation. | Additional keyboard, touch, accessibility and cross-browser review is warranted. |

The static review covered application scripts, inline page scripts and tests. It searched for suspicious branches and unresolved names. It cannot establish branch coverage or verify every runtime path. The supported deployment here is a trusted local workspace. Internet exposure, unattended multi-user service and execution of arbitrary native code are outside this verification. Repeat clean launches on each target platform and verify the actual provider before a rollout.

Run `node agora.cjs audit ID` from the installation holding a project to verify the ballot sequence and submitted file hashes. For each completed decision, compare explicit approvals, default approvals and unverified objections. The policy-adjusted majority can differ from the raw tally. Direction requests and responses are checked separately from ballots.

## Earlier checkpoint evidence
### Scope

This review covers the local terminal launcher, model registry, assignment resolution, project workflow, voting, corrective revisions, live graph and task board, retained events, downloadable source and portability. The previous benchmark remains a controlled regression exercise. Its hardcoded mutation and repair are not part of the new model runner.

### Evidence and findings

| Area | What was checked | Outcome |
|---|---|---|
| Runtime startup | Extract a clean ZIP and launch the service on a separate loopback port | HTTP 200. Empty team, provider and binding lists. |
| Configuration | Automated precedence tests for global, team, role and identity | All four resolved to the intended IDs. Missing registration throws. |
| Discovery | Request the catalog with a local test endpoint, exercise a missing ID | ID displayed in the browser. Missing ID stopped the new session before a vote. |
| Intake | Empty workspace to a launched 21-person team, four groups, active project | A first attempt hit a missing domain question. Setup now supplies Software explicitly. A suggestion of 15 was overridden with an explicit manual roster. |
| Workflow protocol | Isolated in-process HTTP fixture with 21 voters | The final test suite checks four clean decisions and six with a rejected first candidate. A separate earlier UI exercise used a combined design question before design and test acceptance were split. |
| Ballot validity | Invalid answer and format retry | One retry. No vote or artifact after continued invalid output. |
| Blocking and concurrency | Stop an in-flight local project, request duplicate start and attempt to finish while running | Duplicate start and early finish were rejected. Stop recorded the interruption. |
| Revision | Reject an initial candidate, approve correction, inspect a second candidate in the fixture | The second implementation prompt used QA findings and static checks. Attributed ballots stay in the operator journal. The author receives unlabelled revision suggestions after the vote closes. Both versions were retained. |
| Delivery | Verify the content-disposition of a submitted file | Source returned as an attachment. Delivery also checks the recorded SHA-256. |
| Browser | Chrome screenshots of the catalog, graph, task board and ticket status | Initial board showed a misleading simulation caption and a duplicate ticket above empty columns. Current project view places model tickets in the workflow columns. |
| Archive | Finish and archive a test project, read its journal, attempt to start again | History survived. A new run was refused while archived. |
| Separation | Inspect portable archive startup and model prompts | Portable startup had no instance data. The live author receives a written spec and review findings, without the old benchmark source or its mutation. |

The downloadable tests use a protocol fixture. Their purpose is to check the application even when no model is installed. They do not measure model performance or establish that a game is correct.

### Waiting, privacy and portability review

- The workspace inspector, map labels and CLI use the same persisted agent states. The headless integration test creates a team, pauses a Planner, answers once, rejects a stale answer, completes four rounds and verifies the archived journal.
- Vote requests run concurrently. Each actor has a local model binding for the whole request, including retries. Rejection requires a reason. Comments are delivered after the last valid vote. Duplicate suggestions are combined in the author view. The operator retains the original messages and the mapping to reviewers. An invalid round cannot authorize a ticket.
- Recovery detects repeated drafts, transfers the fourth attempt and stops on exhaustion. A truncated proposal gets one rewrite before blocking. Closing an unanswered request clears the pending question.
- The migration test checks a legacy journal, artifact, repeated startup and duplicate file conflict. The CLI test verifies role binding, library publication, agent assignment, retained snapshots across continuation, confirmed deletion and isolation of the other project.
- Camera checks cover extreme drags in both directions at multiple zoom levels. When the graph fits, the outer bounds allow 24 pixels of overscroll. At higher zoom the user can reach the rest of the graph.

### What remains limited

- The service hosts single-file HTML development. It has no general local coding shell, repository access, patch application or runtime dependency installation. A terminal adapter is an inference transport, not a desktop agent with all its tools.
- All agents vote. A subset drafts the task, creates the design, authors the code and reviews it. This is a coordinated workflow, not 21 autonomous processes writing overlapping copies.
- Detailed project questions cover task readiness, design, acceptance, handoff and any repair. Individual every-line coding choices are not separate ballots. Each project currently creates one implementation ticket per approved session.
- The live orchestrator uses structured prompts. The earlier team-planning interview and intake clarifications remain rules-based. Agent prompts use role instructions, the project brief and selected workflow evidence. They do not read every Markdown file or existing repo automatically.
- Browser behavior is not proved by the static parser. The parser checks simple document markers, selected external resources, syntax and unchanged revisions. It is possible to pass these checks with a broken game. QA is an independent model call but may share the author's blind spots.
- The registry can represent arbitrary models through a compatible endpoint or trusted adapter. Only servers that meet its chat contract can work directly. An adapter must translate model listing, errors, truncation and non-text responses. No paid provider account or third-party chat transport was configured.
- Runs record prompts' inputs and outputs at the workflow level. No private reasoning is requested. A journal is an operational log. It is not a signed audit trail, and a local administrator can modify files.
- The service remains designed for one trusted machine. Multiple processes writing to the same storage, internet exposure, remote administration and untrusted tenant separation are unsupported.
- The mathematical gate is simulated admission. No assertion of 95% live reliability follows from this benchmark. One shared model is particularly susceptible to correlated agreement. Accuracy is left unscored until independent labels exist.


### Additional acceptance tests before a client rollout

1. Repeat the same project with two unrelated model families. Record preflight response, time to first answer, duration by role, total ballots, retries, truncations, disputed votes, defects escaping review and cost.
2. Evaluate on held-out tasks with independent executable criteria supplied separately from the prompt. Include counterexamples that superficially look correct. Preserve team and prompt versions.
3. Evaluate a clean candidate, a deliberately faulty candidate and a naturally faulty candidate separately. Report the seeded benchmark as controlled testing.
4. Verify the bridge with the chosen real provider. Exercise token failure, context overflow, slow replies, provider disconnect, malformed text and cancellation.
5. Perform browser accessibility, mobile input, contrast, keyboard-only, deterministic restart and failure recovery checks for each playable release. Approval and deployment should be distinct actions.
6. Review logs for private content before sharing. Export the minimal artifact and reviewed summary rather than the whole live data directory.
