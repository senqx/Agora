# Orbit Lab clean runs

Use a dedicated local Agora instance on port 4317. The setup command deletes the previous idle Orbit Lab benchmark project, Alpha team, its published library and bindings. It refuses other active teams and projects. Save any desired results outside Agora's projects and library first.

1. Start Agora with `node agora.cjs serve`. Run all commands from the application directory. Load the four built-in models (qwen08, qwen2, gemma1, coder15). Register an OpenAI-compatible provider named `orbit9b` serving `Qwen3.5-9B`. Confirm each model ID with `node agora.cjs models`. The exact bindings are in team.json. Keep model versions, quantization and server parallelism consistent.
2. Run `node Orbit-benchmark/fresh.cjs setup`. This creates a new team from the 16 profile files, four groups and five group links. It verifies profile uniqueness. Only the orchestrator is outside the 15-person electorate. A01–06 cover engineering, A07–10 testing, A11–13 review, A14 planning and A15 design. The planner chooses ticket owners. Participation in a ballot does not imply the voter implemented a feature.
3. Record the printed IDs. Open `http://127.0.0.1:4317/team/TEAM/?project=PROJECT#workspace` and share the link with the observer before starting. Switch to Tasks for ticket status.
4. Run `node agora.cjs run PROJECT --distributed` once, substituting the new numeric project ID. Do not resume, seed a prototype, copy old artifacts, change votes or patch the game. File requests use the current project's published workspace. The 9B binding handles engineering, executable test authorship and integration. Individual assignments handle planning, design, reviews and private voting.
5. Inspect the outcome, including invalid drafts, response times, vote completeness, correction attempts, approved tests, browser results and launch documentation. Check gameplay independently before accepting a release. Agreement alone cannot establish accuracy. Record framework changes between trials. A new ID isolates project context but does not guarantee identical model outputs or clear provider-side logs.
6. Save a summary outside team-visible directories. For a retry repeat from step 1, including setup. Use `node Orbit-benchmark/fresh.cjs reset` only to remove an idle fixture without creating its successor. Stop any temporary inference processes after the experiment.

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

## Rejection evidence

Every live development vote is checked before tallying. A rejection requires a reason and an excerpt taken from the brief, submitted material or the voter's isolated check. JSON ballots supply the excerpt field. Text ballots append `| excerpt: exact passage`. Matching ignores letter case and requires at least three characters and a letter or digit. A match verifies the quotation only. It cannot prove the stated defect.

An unsupported objection records an effective YES with defaulted, originalVote and defaultReason in the operator journal. Only effective NO votes reach the author as change requests. Uncertainty also defaults to YES. Missing replies, transport failures and unparseable responses do not grant approval. The release still requires mandatory executable checks to pass. Compare defaulted vote counts alongside outcomes and test results. Do not infer correctness from the approval rate.
