# How Agora decides whether a correction helped

## The rule

Reproduce a defect against the retained source, isolate the change, then run the same approved checks. Keep a partial correction as the next starting point only if at least one more case passes and no previously passing case fails. Keep unsuccessful submissions in the journal. A retained partial correction is still unapproved.

A majority and all mandatory checks must agree before a project becomes ready for inspection. The coordinator cannot override a failing check. A proposal vote authorizes work. A handoff vote judges that work. A vote to attempt another correction does not approve the current product.

## What happens in one session

1. For an explicit repair with an approved suite, Agora verifies the stored hashes, reruns that suite and gives the observed failures to QA. The planner proposes a focused repair. The team votes on it. The workflow does not require a new set of helper functions for an existing defect. A new build without approved tests follows normal planning and pilot inspection.
2. Every submitted version goes through document validation and browser startup. Exact duplicates are recorded and consume one of the three submission attempts. They cannot reach handoff. A startup failure is sent back with the browser error. A browser that fails to report a case gets one retry for only the missing cases. If it still fails to report, the run cannot establish a verdict.
3. A tester proposes checks on a runnable pilot. The team approves each batch of tests before it is frozen. New checks can use `visible` with a string expected value of `"true"` or `"false"` in a structured proposal. A compiled step looks like `["visible","#notice",false]`. Visibility uses computed CSS display, visibility and opacity, including opacity on ancestors. It does not establish that a control is reachable, unobscured or keyboard accessible.
4. A fixed ID count cannot demonstrate that a value changed. Use text, an attribute, visibility or a state-specific selector. On a failed action sequence the browser includes a short observation trace for the final assertion. It samples synchronous DOM updates and microtasks. Delayed animations and network-dependent flows need separate tests.
5. The primary run executes every approved case. In distributed mode, isolated reviewer executions add evidence. Any failed execution of a case keeps that case failed, even if more reviewers report success. Repeating one weak check does not improve coverage. Partial QA text cut off at the output limit is discarded.
6. For a failed handoff, a further correction requires a vote and remaining budget. Independent repair ranges can be assigned in parallel. Otherwise the author works from the retained source. All proposals must be judged against the retained base. An explicit follow-up repair reuses the retained revision when the journal records a choice. Legacy sessions without one use their last submission.

## If the same file comes back

In the distributed single-document workflow with an implementation model, an exact duplicate of a previous submission can trigger one recovery step per session. It requires a retained source with failing checks, authorization to retry and a remaining submission. The author proposes three local edits against the same numbered source in one request. The runner validates line ranges, ignores duplicates and tests each distinct candidate against the frozen suite. It selects the candidate with the most newly passing checks among those with zero regressions. Ties keep the first. A candidate without any new pass is ineligible.

The alternatives are scratch work, not three more release attempts. The selected version uses one of the original submission slots and still receives the complete browser and voting workflow. If no edit qualifies, ordinary correction planning continues. The specialized grid experiment uses a separate assembly path.

## What to measure

For a frozen suite, let P be the set of passing cases on the repair base and Q the passing cases on a proposed revision. The gain is Q minus P. The regressions are P minus Q. Advance when Q is a strict superset of P. A candidate that fixes two checks and breaks one does not advance. The number of retained improvements is bounded by the number of initially failing checks, even before applying the three-build limit. A tie can hide a real improvement outside the suite, so retain evidence for operator review. A fully passing candidate still needs the handoff vote.

For a simplified fixed workload, let p be the probability of an actually correct solution before another revision. Let f be the probability that the revision repairs a faulty solution and r the probability that it damages a correct one, conditional on the starting state. The next probability is p × (1 − r) + (1 − p) × f. Trying again helps only when the expected fixes exceed expected regressions. The release gate can eliminate measured regressions while hidden regressions remain. Do not estimate f or r from agreement between reviewers.

Report correct releases, defective releases and unresolved projects separately. Use hidden checks from outside the team to measure each category. Stratify results by role, model, task and shared evidence. A 75% individual success estimate is insufficient to claim 95% team reliability when errors can coincide.

## Reading the journal

`Baseline checks` records the reproduced issue. `Test results` includes the suite digest and, when comparable, the prior version, newly fixed cases and regressions. `Repair comparison` records the source chosen for further work. `Blocked` means the gate prevented handoff. Check the reason before attempting another session. Use `node agora.cjs status ID` and `node Agora-audit.cjs ID` to inspect the run. Read individual events in the project journal when an exact diagnosis is needed.

## Staged development

Start a new distributed browser project with `node agora.cjs run ID --distributed`. Watch `node agora.cjs watch ID` or the Workspace and Tasks views. The first milestone is the smallest usable pilot. The second adds the remaining requirements to that exact approved source. The planner supplies both scopes and a concrete example. Without a planner the orchestrator drafts the scopes and consults the team on the initial work. Independent component work and design can overlap. The integrator owns the assembled document.

Each milestone has up to three submitted builds, numbered consecutively across the session. Startup and static failures count against that budget. Staged builds must load in three isolated frames. A duplicate keeps the original browser error, including the source line when available. If an implementation model is configured and no tested repair base exists, it can propose three local corrections against the failing startup. The runner checks each distinct candidate for clean startup and resubmits a successful candidate through the normal gates. This search is limited to once per stage, shared with duplicate-repair recovery. The update ticket opens only after the pilot passes browser checks, independent reruns and the team's vote. Pilot approval never triggers a delivery message. A failure leaves all submissions and evidence available for inspection.

The tester sees the running version before proposing two or three cases per milestone. At least one case per batch must interact with the UI. The update also includes one distinct, agent-selected exploratory path. Every batch goes through team review. Agora appends new assertions to the approved cases and reruns the cumulative suite in isolated browser frames on every runnable submission. The system validates structure and execution. Reviewers must still check that the examples cover the actual requirement. Passing these checks does not establish correctness outside their coverage.

For stateful interfaces, a page can expose `window.loadFixture(value)` to restore a repeatable state and render it. Test writers may use `["fixture","body","{\"value\":7}"]` as the first step. Supply a JSON object or array up to 400 characters. The runner passes data to the page inside the sandbox. A swipe such as `["swipe","#surface","left"]` sends synthetic touch events. Physical device testing remains a separate check.

Run `node agora.cjs check ID SESSION VERSION` to repeat the suite matching a submitted version. Pilot tests live in `stage-1.json`. The complete suite lives in `acceptance.json`. Each suite and submitted document has a SHA-256 digest. Use pause and resume for an active session. After an interrupted staged session start a fresh staged run. The legacy integration resume command cannot reconstruct these checkpoints. Explicit repairs require the final suite and keep it unchanged. Legacy sessions, individual mode and the specialized audit harness retain their original workflows.

| Stage | Owner | Condition for moving on |
|---|---|---|
| Clarify the request | Orchestrator | The user goal, observable success conditions and open questions are recorded. The team votes on how to deliver the goal. |
| Plan small increments | Planner and implementers | Each change has one owner, a boundary, prerequisites and an example of correct behavior. Independent work can proceed in parallel. |
| Produce the smallest usable pilot | Engineers | A real user can complete one core action from beginning to end. Leave optional features for later. |
| Verify the foundation | Testers and team | The pilot starts, the smoke tests pass, the tested core examples give the expected results. The team approves this specific version and its checks. |
| Add one increment | Owner and tester | Build from the approved baseline. Add tests that would catch the new feature being absent or broken. Run the smoke checks, all previous cases and new cases on the integrated candidate. |
| Explore the user flow | Independent tester | Try unusual sequences, boundary cases and interactions across features. Report steps, expected outcome and actual outcome. Turn reproducible defects into regression tests. |
| Promote or return | Team | Every required check must pass on the same artifact and all confirmed blockers must be resolved. A separate handoff vote promotes the candidate. Keep the last approved version on failure. |

Testers can draft acceptance examples from the brief during planning. They execute product tests once a pilot exists. A smoke suite is a small, fast subset of the full suite. It should fail quickly if the application will not start or its most important path is broken. Passing smoke alone does not establish core correctness.

For an original sliding puzzle, a minimal path is a board initialized as requested, a legal input, a predictable merge, the exact score delta and one spawn. Test a blocked move separately. Then add gestures, terminal conditions and restart in small increments, with tests for each. Use reproducible starting states for rules involving randomness. Verify the actual user interface as well as the underlying calculations.

If a failure points to a bad test, keep the failing evidence. The current run must stop if the approved checks cannot be satisfied. The following is a recommended review procedure for a future test correction. A different reviewer checks the expected result against the user requirement and a counterexample. A proposed test change must have its own vote, a versioned suite, an explanation and evidence that it still catches a known fault. A product change cannot silently remove a check. A missing browser result is a verification problem and requires a rerun.

An AI-driven exploratory session should be labeled **agent exploratory testing**. Reserve **manual testing** for a person. Both can discover mistakes that the automated examples miss. Neither substitutes for rerunning the full approved suite.

## Ownership and project history

Distributed pilot work assigns each helper to a separate engineer when engineers are available. A helper has a single name, signature, return contract, output file and owner. The integrator owns the document and wiring. Agora inserts the approved function bodies into the standalone document. Other agents can read the files and use `PROPOSE_CHANGE filename reason` to contact the owner. QA cases still require a running page. Scope validation can catch identical duties, duplicate names, classes and wrapper code. It cannot prove that two different algorithms never overlap semantically.

For an existing document an agent submits exact before and after snippets against the selected source digest. Each before string must match once. At most eight disjoint edits can cover up to half the original source and 6,000 characters in total. The orchestrator can also reserve disjoint line ranges for multiple engineers. Each range is bound to the file, owner and base digest. A mismatched owner, stale source, ambiguous edit or overlap fails before merging. Workers produce proposals, and Agora applies all approved ranges against one unchanged source, from the end toward the start. A failed patch request gets a bounded retry. The normal document workflow has no full-file fallback for corrections. The specialized audit harness uses its own assembler.

When Git is installed, staged projects and explicit repairs get a local bare repository at `projects/ID/history/changes.git`. Use `git --git-dir=projects/ID/history/changes.git log --oneline --all --graph` from the Agora installation. Use `git --git-dir=projects/ID/history/changes.git show COMMIT` for a change. The work branch for a session records reviewed helpers and candidate submissions. Only approved builds advance `main`, including the approved pilot. The orchestrator records Git objects locally with agent identifiers and no remote. An unexpected branch advance blocks the write. The journal and SHA-256 revision checks remain available without Git. Bare repositories do not expose an editable checkout. Models have no command access.

## Background

[SWE-bench](https://www.swebench.com/SWE-bench/api/harness/) separates repairs from regression checks. [Agentless](https://arxiv.org/abs/2407.01489) separates localization, repair and validation. [Smith and colleagues](https://www.cs.cmu.edu/~clegoues/docs/smith15fse.pdf) evaluate patches with independent tests to detect overfitting. These motivate the design. They do not establish Agora's accuracy.
