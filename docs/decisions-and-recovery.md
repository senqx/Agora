# Decisions and recovery

The journal stores the events, ticket state and inputs needed to continue a session. The activity chain is its shorter, hash-linked history. A checkpoint includes both. An activity summary alone cannot reconstruct missing ballots, user replies or source files.

## Team and project states

A team can have only one live project session. Use **Workspace**, `node agora.cjs teams` or `node agora.cjs status PROJECT` to inspect it. The status response includes `workflow.state`, the latest event number in `head`, and the available `actions`. A project can remain Active while the team waits, pauses or recovers.

| State | What happens next |
| --- | --- |
| Setup | Configure the orchestrator, roles, profiles and channels. Launch after admission. |
| Idle | The launched team can take work. Assign a project and start a session. |
| Connecting | Verify the model roster through locally configured providers. |
| Working | Run eligible assignments, browser checks or corrections. Independent work can continue while another agent needs input. |
| Voting | Pause ordinary work for private ballots. The review policy determines whether an anonymous exchange and a second private ballot are required. |
| Disputed | Check the contested arguments against the exact evidence. The assigned investigator is a reviewer other than the author. |
| Resolving | The orchestrator receives one blocker and can propose one resolution. Its proposal enters Voting with the original decision linked. |
| Waiting | Reply in built-in chat or use `answer`. A dispute waits for binding operator direction. |
| Paused | Resume the current process. A pending reply can be recorded. |
| Interrupted | Resume the saved session or open its private activity file with a fresh team. Older journals may lack recovery data. |
| Blocked | Review the recorded failure before starting a new session. |
| Stopped | The session ended after cancellation or an error. Check the last event before restarting. |
| Ready for inspection | Review the approved output, request a repair or finish the project. The team becomes available again. |
| Off | Restore access to the service or team engine before issuing commands. |

An operator pause takes priority over an open vote. A binding request for direction takes priority over ordinary agent work. During a vote the workflow also identifies the decision and phase. Finishing and archiving are project actions. They leave the team reusable.

If a development request fails or a ballot is still malformed after its retry, check for **Interrupted**. Fix the provider issue, then choose **Resume activity** or run `node agora.cjs recover PROJECT_ID`. Agora replays completed votes and retries outstanding requests in the same session. A missing ballot never counts as approval.

## Review policy

New sessions default to `consensus` with `consensus-v4`. Every agent reviews the same proposal privately. Approval requires at least 80% effective approvals (12 of 15) and zero proven objections. Each valid unsupported NO counts as one approval and stays a NO in the private record. UNCERTAIN is an abstention. Missing or invalid responses leave the round incomplete. Every YES needs a brief reason. A proven objection or fewer than 80% explicit YES votes on the initial ballot triggers an anonymous exchange and a second private ballot. A confirmed browser challenge blocks handoff and adds a regression test. An independent agent checks any remaining dispute. The Orchestrator then proposes a resolution and asks every voter for a third ballot. The resolution ballot uses the effective threshold once and cannot start another discussion. Saved consensus-v1 through consensus-v3 sessions keep their original rules. If the proposal is unavailable, incomplete or disputed, the Orchestrator asks the user. Mandatory checks remain binding. In version 3, unsupported NOs withheld approval even though they could not trigger a dispute. See [the decision record](core-decisions.md#voting). New consensus sessions store `evidencePolicy: executable-v1`. Recovery reuses the saved policy. Audit checks the original report, build and parent suite hashes, three matching executions, two independent answers and the appended suite hash.

The session report in **Team activity** and `audit PROJECT` shows development calls, reported input, output and total tokens by model and activity. Calls without reported totals are counted under missing usage. Cached input and reasoning already included in provider totals are counted once.

### Legacy policies

Set `AGORA_VOTING_POLICY=adaptive` in the server environment before starting a new session. The legacy `full` policy keeps the original two ballots with an anonymous exchange. Recovery uses the recorded policy. Older sessions use full review.

1. Every voter must submit a valid private ballot. Under adaptive review, a routine approval can finish with at least 80% explicit YES votes (12 of 15). Unsupported objections remain advisory and never count toward this threshold.
2. Even one verified conflict or demonstrated failure forces discussion and a sealed revote. So do failed checks, test approval, pilot and release gates, resolution proposals and support below the threshold. The orchestrator also requests review on any clarification flag. This rule is deterministic and requires no extra model call.
3. Apply the dispute process below if needed. The user's direction is binding and never goes to a vote. A direction cannot turn a failed test into a passing result.

The journal records `singleRound` or the reason for extra review on adaptive decisions. The audit reports `discussion.singleRound`. In Workspace, **Saved** marks the latest visible step with a stored checkpoint. The dashed live card is provisional. Calls in progress may repeat after recovery.

### Close decisions under legacy policies

For a complete final ballot of `n` voters and `y` nonblocking or approving ballots, the decision is disputed when `2n ≤ 5y ≤ 3n`. This includes 6–9 approvals out of 15 and 9–12 out of 21. The margin is a policy choice. It does not estimate the probability of a correct answer.

1. New sessions use the evidence-checked tally. A raw NO without a demonstrated blocker stays in the journal but cannot open a dispute. Older `margin-v1` checkpoints retain raw margins for replay. Outside the band, use the existing evidence policy and majority rule. A failed mandatory check blocks acceptance at any margin.
2. During review, circulate only verified facts and literal card excerpts. Unsupported allegations stay private. In the dispute band, investigators and the orchestrator must cite an existing verified objection. An invalid citation is inconclusive. A passing example never overrides a verified contradiction.
3. Otherwise, the team sends the orchestrator a blocker with both arguments and the investigation. The orchestrator can propose proceeding with the exact item or returning it to the owner with a correction. A verified contradiction forbids proceeding. A correction still needs ordinary review after implementation.
4. Hold one private vote on that proposal, including the normal discussion. It needs **more than 60% explicit approval**. Unsupported objections do not count as support here. The proposal cannot start a nested dispute.
5. If agreement fails or no usable proposal is produced, the orchestrator asks you. Choose the explicit proceed option for the unchanged submission, or describe a revision. Custom instructions go to the owner as a revision. The team never votes on your direction. The resulting work must pass the applicable checks.

The record links the original question, investigation, blocker, proposal, optional operator reply and outcome. The team sees anonymized reasons. The private operator log retains individual responses. `audit PROJECT` checks the linked decision sequence and both kinds of tally.

For example, with 15 voters, an 8–7 split opens a dispute. If no check settles it, the orchestrator gets one proposal. A 9–6 vote on that proposal sends the question to you. A 10–5 vote adopts the proposal. If the proposal was to revise, the original submission returns to its owner.

In an audit, each session’s `discussion.disputes` counts all disputes opened, those still pending and outcomes by source. Use `decisions[].accepted` for the actual outcome. The `comparison` field measures the change during discussion, before dispute resolution. Follow `resolution.vote` and `resolutionOf` to see both questions.

## Continue in the same installation

Use **Pause** for a short break. To release the process, use `suspend`. An unexpected service exit also leaves a checkpoint. Start Agora and its local providers again. Open the project in Workspace or Tasks and choose **Resume activity**.

```sh
node agora.cjs suspend 1
node agora.cjs status 1
node agora.cjs recover 1
node agora.cjs watch 1
```

Use your own project ID. `stop` cancels the job. On an interrupted project, `stop` or **Discard** in Workspace discards the saved interruption so a new session can start. Saved checkpoints stay on disk. The older `run --distributed --resume` command reuses compatible work in a new integration session. It does not continue a pending ballot.

## Restore a completed step

Agora writes a private, compressed checkpoint for each new activity milestone under `projects/PROJECT/checkpoints/EVENT.json.gz`. Each copy contains the complete history through the step, the inputs needed to replay it, model responses and files. A proposed vote preserves its question. Only a completed decision establishes the outcome. The active journal can also contain later, partial work. Terminal outcomes are recorded separately in session history.

On startup Agora checks the journal first. If it is missing or damaged, Agora looks for a verified saved state, preserves any damaged journal beside the replacement and reports the recovered event. It does not automatically start providers or spend tokens. If your latest run stopped or was blocked, the original record stays intact. Open a finished step in **Team activity** and choose **Save through this step**, or choose **Save last completed step** on the stopped run. Restore the file through **Projects → Open activity**. This creates a separate project. You can inspect the original failure and retry the unfinished work independently.

```sh
node agora.cjs export 1 latest.agora.json latest
node agora.cjs export 1 selected.agora.json 42
node agora.cjs import selected.agora.json
```

Use a saved **event ID** from `status PROJECT --json` or a checkpoint download filename. The numbers on the cards count visible steps and can differ from event IDs. An exact export fails if that copy is damaged. `latest` checks copies newest first. Earlier versions cannot retroactively generate missing steps. Independent copies use more disk as the history grows. Keep a separate backup before moving or deleting the project.

## Move activity to a new team

1. In **Projects** choose **Save activity** on a live or interrupted project. A live export leaves the original team running. Suspend it first if you want a single continuation.
2. On the destination use a compatible Agora version, configure locally trusted providers and make the same models available. Choose **Projects → Open activity**. Review the suggested roles, groups and models. Choose a new team name and restore. Previewing makes no changes.
3. Verify the restored model assignments. Recovery checks seat identities, role briefs, communication graph and model IDs. Use providers with the same response capabilities, including structured JSON support. Changing those capabilities can change a recorded request and stop replay. It uses the destination provider registry. Rebind missing models before continuing.
4. Open the new project and choose **Resume activity**. The original project remains independent. The restored project records the source chain head. A new project ID can produce a different local chain head.

```sh
node agora.cjs export 1 work.agora.json
node agora.cjs import work.agora.json
node agora.cjs import work.agora.json --team Beta
node agora.cjs recover 2
```

Use the new project ID returned by the restore command. The transfer file is private JSON. It includes project files, model responses, private ballots, pending questions, user directions, profiles and the skills used by the session. It excludes provider tokens, plugin credentials and model weights. Keep it out of source control. Open only trusted files. Checksums detect damage and are not signatures. The local import API accepts up to 64 MiB of JSON.

## Guarantees and limits

On recovery the service rebuilds the running workflow from the recorded inputs and completion order. Completed model calls and browser results are reused. A saved reply is applied once, and a pending question keeps its request ID. No workflow action should infer a missing ballot. A different event sequence, incompatible model assignment or altered artifact stops recovery.

Calls still in flight at the last durable checkpoint may run again. A provider may already have processed them. A newly generated response can differ. Restoring an activity does not copy provider processes, unrelated team history, private chat threads, external plugin settings or the original Git object database. Keep a full workspace backup when those records matter. A summary, an old session before recovery support or a completed history archive can still be inspected but cannot recreate an active process.
