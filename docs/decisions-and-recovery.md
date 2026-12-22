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
| Waiting | Reply in built-in chat or use `answer`. The team waits for your approval of the acceptance tests or for a decision only you can make. |
| Paused | Resume the current process. A pending reply can be recorded. |
| Interrupted | Resume the saved session or open its private activity file with a fresh team. Older journals may lack recovery data. |
| Blocked | Review the recorded failure before starting a new session. |
| Stopped | The session ended after cancellation or an error. Check the last event before restarting. |
| Ready for inspection | Review the approved output, request a repair or finish the project. The team becomes available again. |
| Off | Restore access to the service or team engine before issuing commands. |

An operator pause takes priority over an open vote. A binding request for direction takes priority over ordinary agent work. During a vote the workflow also identifies the decision and phase. Finishing and archiving are project actions. They leave the team reusable.

If a model request fails or a ballot is still malformed after its retry, check for **Interrupted**. Fix the provider issue, then choose **Resume activity** or run `node agora.cjs recover PROJECT_ID`. Agora replays completed votes and retries outstanding requests in the same session. A missing ballot never counts as approval.

## Review policy

Every session uses the `consensus` policy, recorded as `consensus-v8`. Every agent except the author reviews the same version privately. At least 80% YES approves and at least 80% NO returns the version for revision. A split or a proven NO triggers one anonymous exchange and a final private ballot. A lone unproven NO does not. [Voting](voting.md) describes the rule and the earlier versions that saved sessions keep. Recovery and audit use the policy each session recorded.

The session report in **Team activity** and `audit PROJECT` shows development calls, reported input, output and total tokens by model and activity. Calls without reported totals are counted under missing usage. Cached input and reasoning already included in provider totals are counted once.

### Disputed decisions

When the final ballot still splits, the dispute goes up one level at a time.

1. An agent other than the author checks the contested arguments against the exact evidence.
2. The orchestrator receives one blocker with both arguments and that check. It can propose proceeding with the exact version or returning it to the developers with a correction.
3. Everyone votes once on that proposal. It needs more than 60% explicit approval and cannot start a nested dispute.
4. If the proposal fails or none is produced, the orchestrator asks you. Choose to proceed with the exact submission, or describe a revision. A revision goes to the next developer with your text. The team never votes on your direction, and the resulting work must still pass every check.

The record links the original question, investigation, blocker, proposal, your reply and the outcome. The team sees anonymized reasons. The private operator log keeps individual responses. `audit PROJECT` checks the linked sequence and both tallies. In an audit, each session's `discussion.disputes` counts disputes opened, those still pending and outcomes by source. Use `decisions[].accepted` for the actual outcome and follow `resolution.vote` and `resolutionOf` to see both questions.

## Continue in the same installation

Use **Pause** for a short break. To release the process, use `suspend`. An unexpected service exit also leaves a checkpoint. Start Agora and its local providers again. Open the project in Workspace or Tasks and choose **Resume activity**.

```sh
node agora.cjs suspend 1
node agora.cjs status 1
node agora.cjs recover 1
node agora.cjs watch 1
```

Use your own project ID. `stop` cancels the job. On an interrupted project, `stop` or **Discard** in Workspace discards the saved interruption so a new session can start. Saved checkpoints stay on disk.

## Restore a completed step

Agora writes a private, compressed checkpoint for each new activity milestone under `data/projects/PROJECT/checkpoints/EVENT.json.gz`. Each copy contains the complete history through the step, the inputs needed to replay it, model responses and files. A proposed vote preserves its question. Only a completed decision establishes the outcome. The active journal can also contain later, partial work. Terminal outcomes are recorded separately in session history.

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

Calls still in flight at the last durable checkpoint may run again. A provider may already have processed them. A newly generated response can differ. Restoring an activity does not copy provider processes, unrelated team history, private chat threads, external plugin settings or the original Git object database. Keep a full workspace backup when those records matter. A summary, an old session before recovery support, a session of a retired workflow or a completed history archive can still be inspected but cannot recreate an active process.
