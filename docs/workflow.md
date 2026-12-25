# How a team works

[Operator guide](operator-guide.md) · [Formats](formats.md) · [Voting](voting.md) · [Recovery](decisions-and-recovery.md)

Every session runs the task workflow below. Recovery continues an interrupted session from its last recorded step. Use [run controls and utilization](#run-controls-and-utilization) to interpret the time a team spends working.

## Task workflow

The task workflow is built for imperfect models. Every requirement becomes a test that the browser runs, and agents from different model families write, check and judge the work. [Formats](formats.md) defines every message and file it uses.

1. **Acceptance tests.** The orchestrator turns the brief into a test contract and 6 to 16 Given, When, Then scenarios. Before you see them, an agent from another model family predicts every expected value without seeing it, and the orchestrator rechecks the scenarios they disagree on. You approve the tests once, or describe changes and receive a revised draft. Each draft retry shows the orchestrator its previous draft with every problem found. If three attempts fail, the orchestrator shows you the last problem and asks you to try again or describe a smaller first version. The project keeps them for every later session. A session whose request adds to the brief asks the orchestrator to update them, and you approve the update.
2. **Build and hidden tests.** A developer writes the page from the brief, the contract and the scenarios. At the same time a tester from another model family writes up to four hidden scenarios from the brief and the contract alone. Developers never see a hidden scenario unless it fails and triage confirms it.
3. **Browser checks.** Each version runs every binding scenario three times in an isolated browser, together with contract checks of the state shape. A failure becomes a repair task that lists the steps, the expected result and what the build did. A hidden scenario that passes every run, and fails when its last action is removed or its expectation is changed, becomes binding.
4. **Triage.** When a version passes every binding scenario but a hidden one keeps failing, a third agent from another model family predicts the value without seeing either answer. A prediction that matches the test keeps it, and the build must change. One that matches the build drops the test. Otherwise the orchestrator decides, and asks you only when the brief does not settle it.
5. **Exploration and review.** Once everything passes, one reviewer adds an exploratory scenario, which goes through the same checks. Then every agent except the version's author votes on release under the [voting rule](voting.md). Objections become the next repair task. When two repairs that follow the review both break the same approved test, the review and the test contradict each other. You decide which one is right. Dropping the test removes it from the session and from the project's acceptance tests.
6. **Release.** Approval saves every binding scenario as the regression suite. The next session keeps the team-written scenarios that still fit the contract, and takes acceptance scenarios from the current acceptance tests.

For new sessions, Agora asks a separate agent to investigate a failed build before the next developer edits it. The investigator receives the failing observations and the submitted page. It has one attempt to identify the expected and observed values, a possible cause, an exact source excerpt and a way to test that explanation. Missing or ungrounded diagnoses leave the original failures in place. The diagnosis is advisory. The same failed baseline gets at most one investigation. Sessions created before this change keep their original repair sequence on resume.

A correction must fix every failing binding scenario assigned to it and preserve every previously passing binding scenario. Each must pass all three runs. If the correction fails, Agora records the candidate and its results, then gives the next developer the retained version and outstanding failures. A rejected candidate cannot replace the starting point. New exploratory failures can create a follow-up task after the original repair passes.

Developers rotate on every build, so a repair gets a fresh view and often another model. Agents with an engineer, developer or programmer role build. Without such roles every agent takes a turn. Agora prefers a different model family than the developers for the tester, the triage agent and the exploratory reviewer. It reads the family from the model ID, so `gpt-6.3-astra` and `gpt-6.2-sol` share one. An agent's work prompts include its assigned team library skills and the handoff note from its last model change. Ballots receive only the evidence.

You are asked only for the acceptance tests, a retry or smaller scope when the orchestrator cannot draft valid acceptance tests in three attempts, a hidden test the brief does not settle, an approved test that contradicts a rejected review, a review vote the orchestrator cannot settle, and after every six builds without an approved version. A repeated, unchanged version is returned without new checks. The [token report](formats.md#token-report) shows where the session spent its tokens.

### Repairs and later sessions

A new session on a project reuses its approved acceptance tests and builds from scratch. `node agora.cjs repair PROJECT "REPORT"`, or a repair request in chat, starts a session that continues from the latest approved version instead. The report becomes a request for that session. The orchestrator first updates the acceptance tests to cover it, and after you approve them the first developer fixes the approved version. Each session keeps the team-written scenarios of the last approved session that still fit the contract.

## Private ballots

Every voter returns a private JSON ballot that cites an evidence card and gives a short reason. YES approves. NO reports a problem and may suggest a fix. UNCERTAIN abstains. At least 80% YES approves and at least 80% NO returns the version for revision. Only a split triggers one anonymous exchange and a final private ballot. Decisions the team cannot settle go to the orchestrator and then to you. [Voting](voting.md) gives the full rule with examples, and [formats](formats.md#ballots) shows each ballot.

Reviewers see the complete source and the measured browser results. Every scenario has already passed before the vote, so a vote judges what the tests do not cover, such as behavior over time. The reasons of a returned version become the next repair task.

## Monitoring a team

Team Hub → Hub settings sets the maximum number of current teams, including drafts. The default is five. Lowering it preserves existing teams. Team IDs use the smallest free nonnegative integer. An unassigned project uses null. Project IDs remain separate. A team URL can refer to a different team after deletion. Save the project history before deleting or reusing a team.

The Hub refreshes indicators every 2.5 seconds while visible. Voting takes priority during an open round. Working includes productive work while another agent needs input. Waiting indicates a question for you or another agent's result. A paused simulation, a blocked project and an idle team have separate labels. Off indicates lost service connectivity or a missing engine. It does not test each LLM provider. Reduced motion disables the pulse. See [team states, disputed decisions and recovery](decisions-and-recovery.md) for the available actions in each state.

In Workspace drag the background to pan. Ctrl-drag or Command-drag selects visible agents. Shift adds to that selection. Expand a group first to select its members. Name and agent number identify each collaborator. Editing the roster remains restricted during active work.

Questions for you appear in the orchestrator chat and in `node agora.cjs status PROJECT`. Each offers choices and accepts free text. Answer in chat or with `node agora.cjs answer PROJECT REQUEST "Your answer"`. [Formats](formats.md#questions-to-you) lists every question the team can ask.

## Reviewing work and retaining history

Open a voting checkpoint in Team activity to review the question, the version and the decision. Tasks shows open work. Each repair task lists the failing scenarios with the expected and observed results, or the reviewers' reasons.

Open Project files to navigate published files, see the last recorded contributor, search by path and inspect text without executing it. Journal data, hidden files and private ballots are outside that view.

Use `node agora.cjs chain PROJECT` for the milestone JSON. Instructions are block zero. Proposals, decisions, assignments, completed tickets, test outcomes, handoffs and stops are recorded without line diffs, individual ballots or model calls. Each block links to its predecessor via SHA-256 over the UTF-8 JSON serialization of index, previous and details in that order. The head is the latest hash. Keep an independent copy of the head if you need to detect a complete rewrite. This is a local history without distributed consensus or signatures.

Use `node agora.cjs history PROJECT` to list checkpoints and `node agora.cjs history PROJECT KEY` to inspect a compressed snapshot. This operator-only export also contains the technical journal, including individual ballots. Do not pass it to agents. New snapshots verify their chain against the milestone records on load. Finishing or archiving creates a separate snapshot. Project deletion removes its in-project history.

## Run controls and utilization

Pause and Resume in Workspace and Tasks operate on the same live session. The gate prevents dispatching more requests or consuming pending responses until resume. A running model request or browser check can finish and still consume resources. Its reply waits in memory. A paused run still reserves the team. Keep the Agora service running. After restarting, select Resume activity for a session with a recovery checkpoint. A remote endpoint can still time out. You can answer a pending question while paused. The team processes the answer after resume.

After the session ends, Team activity and the CLI status JSON expose utilization. Times use a monotonic clock. Percentages use total elapsed session time including pauses. The recorded intervals exclude paused time.

* Run utilization equals the union of dispatched model and browser check intervals divided by elapsed time. Two concurrent requests for ten seconds contribute ten active seconds. Waiting is elapsed time less active and paused time.
* Team utilization equals the sum of distinct busy times for each seat divided by elapsed time times seats. Seats include the orchestrator. Only dispatched model calls are credited to seats. Browser checks contribute to run utilization. The agent breakdown is in the session utilization object.
* Combined slot wait is cumulative agent time waiting for local model slots. It may exceed elapsed time. It excludes server-internal queues, which are indistinguishable from network and inference latency at this boundary.

This is service utilization, including voting, rework, failed calls and network time. It does not estimate processor load, inference quality or time spent exclusively on accepted work. Checkpoints in the visual chain use one-based positions. The underlying archive keeps its existing zero-based block indices.

## Team navigation

The workspace header links to Team Hub, Projects and Models. Hub settings are below the main navigation. The iris animates during an active project and delayed loads, respecting reduced motion. Team library, Groups, Settings and Project files have a Workspace return link. Links from a selected project preserve its ID. Project files uses a full page with folder and revision navigation.

Tasks lists open work. Journal tickets appear after assignment in the current session, and disappear on completion. Select a card for its description, creator and assignee. Review closed work in Team activity. The journal remains the authoritative task directory.

Team library displays the latest revision of each shared Markdown file by project. Use Agent profiles to inspect the read-only init.md snapshots. Published team skills keep their assignment controls, and assigned skills reach the agent's work prompts.
