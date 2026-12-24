# Core decisions and trade-offs

**The model should work even if the bots are imperfect, but bots must be correct strictly more than 50% of the time** in the role and task class where we rely on them as independent, equally weighted binary voters. This is the starting assumption for the majority argument. It is a design target to test, not a guarantee about real models or a mathematical requirement for every possible team.

This record explains the default software workflow. [Operating instructions](operator-guide.md), [workflow details](workflow.md) and [recovery rules](decisions-and-recovery.md) describe how to run it. A change to the voting rule needs a new policy version, a replay test and an entry here.

## Reliability

1. **Measure the assignment, agent and team together.** A model can be excellent at reviewing a bounded function and weak at integration. Test the model, effort, role instructions, tools and workload together. Use 75% as a planning assumption until measured. One global score would hide that distinction. A smoke test is a first estimate. Confirm it on unseen tasks and record sample size, failures and missing answers.
2. **Understand what majority buys.** For an odd number n of independent voters of equal accuracy p, simple majority succeeds with probability `sum(C(n,k) p^k (1-p)^(n-k))` for k greater than n/2. With three independent 75% voters that is 84.375%. At 50% the group is still at chance. At 40% the group falls to 35.2%. A weaker specialist can still help by supplying independently checked evidence. The formula does not describe the default consensus policy.
3. **Model common errors and deliberate deception.** Vary providers, roles, prompts, effort and evidence sources. Let a single-model user give each agent a distinct scope. If all voters copy one mistaken premise, 21 agents can perform exactly like one. A malicious minority can also coordinate. Private ballots reduce imitation. Neither private voting nor role diversity establishes independence or Byzantine fault tolerance.
4. **Separate admission from delivery.** Reliability estimates are advisory in live work and simulation. The optimizer respects the target you choose. Live work requires at least three initialized members so a single author has two or more independent reviewers. Assumed accuracy cannot certify a real team or rule out a smaller one. Our goal is 95% measured accuracy on previously unseen, independently labeled cases. Count incomplete decisions as misses and report unresolved projects separately. That goal is separate from the approval quorum. Include the risk of accepting defective work after repeated corrections. If each independent attempt falsely accepts a bad build with probability 5%, three attempts to pass the same bad work give 14.26% chance of at least one false acceptance. Real retries can be correlated. Require fresh evidence of progress.
5. **Choose the smallest adequate team under the assumptions.** Evaluate cost, latency, common failures and model availability. Odd voter counts prevent ties only for complete binary majorities. Abstentions and stronger thresholds can still prevent agreement. The 21-agent design is a reference size. More copies of an expensive model can add latency without improving decisions.

## Authority and organization

- **The user owns the objective.** The orchestrator clarifies intent, asks for approval where required and translates the request into work. User instructions and binding answers never need a popularity vote. A team can reject a proposed implementation. It cannot vote away the user's goal or declare a failing executable check passed.
- **Use one reserved, nonvoting orchestrator.** It coordinates routing, dependencies, status and escalation. Independent agents review technical decisions. Giving the coordinator an extra vote would let the author of a resolution help ratify it. Removing coordination entirely leaves nobody responsible for resolving waits.
- **Separate reusable teams from projects.** A team holds roles, connections, model assignments and skills. A project holds its brief, tickets, files and history. Reuse a team for ongoing work. Create an isolated team and project for controlled experiments so prior solutions cannot leak into results.
- **Give every agent an individual scope.** Keep responsibilities in `init.md`, reusable instructions in the library and shared project knowledge in readable project files. Reference skills instead of duplicating them. Record authorship and edits separately from filenames. Two agents with identical roles still need distinct review questions.
- **Separate file visibility from permission to edit.** Let agents inspect shared work and request context. Assign an owner to a change. Use configured links and leads for conversation, with a path to the orchestrator. Broadcasting every file and message to everyone consumes context and spreads the same initial mistake. Shared knowledge never includes live private ballots.

## Planning and execution

1. **Agree on tests before code.** The orchestrator turns the brief into a test contract and Given, When, Then scenarios. An agent from another model family predicts every expected value blind, and the orchestrator rechecks any disagreement before the user approves the tests once. Building against an agreed, executable definition avoids the loop where reviewers ask for more tests while developers repair correct code. A wrong expectation that everyone accepted still produces a wrong product, so the user remains the final check.
2. **Fix the interface, not the implementation.** The contract states how a test loads a state and reads the result. A tester can then write a correct scenario without seeing the code, and a scorer can check any version. Random and time-based behavior must be controllable through the load fields. Otherwise a correct test can fail by chance.
3. **Write tests blind and in parallel.** While a developer builds, a tester from another model family writes hidden scenarios from the brief and the contract. A hidden test becomes binding only after it passes three runs and fails its negative control. A test that passes without its action proves nothing about that action.
4. **Settle a disputed test with an independent prediction.** When the build passes everything else but a hidden test keeps failing, a third agent predicts the value without seeing either answer. Agreement with the test means the build changes. Agreement with the build drops the test. Otherwise the orchestrator decides, and asks the user only when the brief does not settle it. Two agents can share a misconception, so the journal keeps every prediction for review.
5. **Rotate developers.** Each repair goes to the next developer, often on another model, with the steps, the expected result and what the build did. A repeated, unchanged version returns at once. One model repairing its own work tends to repeat its own mistake.
6. **Ask the user only for real decisions.** The team asks once for test approval, then only for a hidden test the brief leaves open, a vote the orchestrator cannot settle, and a checkpoint after every six builds without approval. Every other step runs without interruption.

## Voting

The current default is `consensus-v8`. Each required voter submits a private ballot. The orchestrator does not vote. Agents see relevant evidence and anonymous arguments during review, without interim tallies or other agents' choices. [Voting](voting.md) is the operating reference.

| Input | Effect | Reason |
| --- | --- | --- |
| Explicit YES | One approval | Cite a card and explain a concrete benefit or fit in one short sentence. A new feature has no executable result yet. |
| NO without proof | Counts toward the revision threshold. | One weak voter can notice a defect that every other voter missed. |
| Proven NO | Opens one discussion. Requires revision if the proof still stands. | A single reproducible failure outweighs fourteen mistaken approvals. The team should see the evidence before the work returns. |
| UNCERTAIN | Abstention. Keep the seat in the denominator. | Missing information is different from a claim the reviewer tried and failed to prove. |
| Missing or invalid response | Incomplete ballot. Retry or recover under the session rules. | An outage provides no vote. |
| Failed mandatory check | Block the affected submission. | A vote cannot fix a failed test. |

**Threshold.** Require at least `ceil(0.8 × voters)` explicit YES votes, no proven NO and passing mandatory gates. The 80% threshold limits abstentions and unproven objections together. It does not establish 80% confidence. With 15 voters, 12 YES and three NO or UNCERTAIN can pass immediately. Eleven YES cannot.

**Why the rule changed.** Version 3 declined eight YES and seven unproven NO votes without asking anyone, so the component returned for revision with no verified objection. Version 4 counted each unproven NO as an approval to avoid that. Then fifteen unproven NO votes passed after one discussion, and an abstention had more effect than an objection. Version 5 counts only explicit YES as approval and sends any shortfall to the orchestrator and then to the user. Existing sessions retain their recorded rule. Version 6 added measured browser results to the ballot. Version 7 settled a clear majority on either side at once, so a lone unproven NO no longer costs a discussion. It also returned a proven NO without discussion. Version 8 discusses a proven NO once, so every voter examines the evidence and the author receives the team's assessment with the revision.

**The cost of this choice.** A clear majority on either side decides at once. A proven NO costs one discussion, and a persistent split costs an orchestrator vote and possibly a question to the user. In exchange no decision passes against a majority that disagrees, and no unproven objection can veto alone. A lone unproven NO reaches the author as feedback without a team discussion, so a real defect that nobody can demonstrate may still escape when 80% approve. Preserve every reason for the owner, improve coverage and inspect outcomes independently.

**Bound discussion.** For an ordinary decision, hold one anonymous review and a final private ballot when neither side reaches 80% or a voter proves a NO. Count abstentions in the denominator. Apply the same threshold to the final ballot and to the resolution ballot.

**Explain both sides.** A bare YES cannot tell a reviewer what the voter understood. A proposal to add filtering can cite faster triage without proving the unbuilt feature works. A NO needs a brief reason. Suggest a correction if known. Deliver every concern to the owner even when the proposal passes. Require independent evidence before a single NO can block work. Distribute distinct reasons from both sides for inspection without names, vote labels or interim totals. Treat peer explanations as opinions. Recheck them against the proposal and tests. A valid sentence cannot guarantee comprehension.

**Limit escalation.** A persistent dispute can go through independent investigation and one orchestrator resolution proposal with a single vote and no recursive discussion. If unresolved, ask the user. Unlimited discussion encourages imitation and consumes tokens without adding evidence.

**Pay for verification in stages.** Browser checks cost no tokens, so every scenario runs three times before anyone votes. A failed binding scenario returns the version without a vote. Triage costs one or two model calls, and only for a disagreement on a build that passes everything else. The whole team votes once, on a version that has passed every check. Reproducing a wrong expectation three times still gives a wrong test, which is why acceptance tests get a blind cross-check and your approval. See [the task workflow](workflow.md#task-workflow).

**Keep the last usable version.** A candidate can improve an aggregate score while breaking a different requirement. Compare results by scenario identity. Every assigned failure must be fixed and every prior pass preserved. A separate investigator gets one attempt per failed baseline to trace the mismatch and suggest a way to check the explanation. Browser results decide whether the repair worked. See [the workflow](workflow.md#task-workflow).

**Preserve verified regressions.** A scenario that passed three runs and failed its negative control stays in the suite, and later sessions keep the team-written ones that still fit the contract. Do not change expectations to make a build pass. A plausible but unverified suggestion remains advice for the next repair.

## Communication

**Use ASD-STE100-inspired plain technical English by default.** Keep sentences short. Use consistent terms and active verbs. Name the owner, state the observed result, give the expected result and request one clear decision. Preserve exact names, error messages, commands and code. Use bold for important outcomes and fenced code for snippets. Agora does not enforce the full controlled dictionary or claim formal ASD-STE100 compliance.

> **Engineering needs your decision.** The board is full. No tiles can merge. The function `outcome(cells)` returned an empty string. The test expects `Game over`. Should engineering fix the function and rerun the same test?

“Validation encountered an issue” leaves the user guessing which artifact failed or who can fix it. Rewriting `outcome(cells)` in everyday words would also make the function harder to find.

- **Ask when the answer changes the work.** Prefer a few meaningful choices, usually three, and an Other field for free text. Avoid artificial alternatives. Bind each answer to the pending request. A stale button must never authorize a later change.
- **Make chat the control surface.** Keep built-in chat available. Offer opt-in external channels with separate notification, reply and project-control permissions. Support native choices where available. A shared notification channel must not silently gain authority to approve projects. See [plugin setup](plugins.md).
- **Make activity legible.** Use stable navigation, accessible names, light and dark themes, and text alongside role colors or status icons. Distinguish waiting, queued, working, voting and waiting for a named dependency. Show the actual in-flight calls. A pending vote for fifteen people does not mean fifteen models are computing.

## Recovery and measurement

- **Save finished steps.** Show numbered, high-level events and distinguish the last complete checkpoint from live work. Keep detailed evidence in the private journal. A summary can describe a decision but cannot reconstruct a missing file. Resume from a verified checkpoint, retain policy versions and allow unfinished calls to repeat. An equivalent replacement team can continue with compatible bindings. Model outputs can differ after a restart.
- **Keep the runtime independent of the dashboard.** A local Node.js service and CLI let the same workflow run from a terminal or browser without a separate native CLI build for every OS. Model providers are replaceable. Keep credentials outside project history. A closed browser should not terminate a long task.
- **Measure the right outcome.** Report raw ballot agreement, explicit approvals, disputes, user interventions, incomplete decisions, time, utilization, tokens and cost separately. Check correctness against independent expected outcomes. A wrong unanimous decision gives every voter perfect agreement. A faster run with fewer disputes can still deliver a worse product.
- **Compare like with like.** Keep the brief, team profiles, model bindings, settings and evaluation cases fixed. Start from fresh state. Record the revision, policy and resource contention. If several mechanisms changed, do not attribute the result to one change. One successful benchmark cannot establish 95% accuracy.

See [states and checkpoint recovery](decisions-and-recovery.md), [formats](formats.md) and [the operator guide](operator-guide.md).
