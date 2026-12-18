# Voting

[Workflow](workflow.md) · [Decisions and recovery](decisions-and-recovery.md) · [Core decisions](core-decisions.md#voting)

Every voting agent reviews each decision privately. The orchestrator does not vote. This page is the reference for the default `consensus` policy, recorded in new sessions as `consensus-v5`.

## Ballots

Each voter returns one JSON ballot that cites an evidence card, such as `E2` for the submission, and gives a short reason.

| Ballot | Meaning | Example |
| --- | --- | --- |
| YES | The proposal fits the request. | `{"vote":"YES","evidence":"E2","reason":"Each player has a working +1 button."}` |
| NO | The voter found a problem. A suggested fix is optional. | `{"vote":"NO","evidence":"E2","reason":"Reset leaves the old score visible.","correction":"Clear both scores."}` |
| UNCERTAIN | The voter cannot judge the proposal and abstains. | `{"vote":"UNCERTAIN","evidence":"E1","reason":"The starting score is unspecified."}` |

A malformed or truncated ballot gets one format retry. A second invalid response leaves the round incomplete. Agora never infers a vote from silence or an error.

A NO is **proven** when it cites an executed test that failed, or when its browser challenge reproduces the defect and two independent voters confirm the expected behavior. See [executable challenges](workflow.md#executable-challenges).

## The rule

A decision passes when at least 80% of all voters say YES and no voter has a proven NO. Abstentions count in the denominator.

1. **First ballot.** Every voter answers privately. With no NO and at least 80% YES, the decision passes at once.
2. **Discussion.** Any NO, or less than 80% YES, opens one anonymous exchange. Each voter checks one of the reasons from either side against the evidence. Names, votes and totals stay hidden.
3. **Second ballot.** Every voter answers privately again. The same rule decides.
4. **Orchestrator.** If the decision still fails, an independent agent checks the dispute. The orchestrator sees every reason and proposes to proceed or to revise. Every voter votes once on that proposal, under the same rule and without another discussion.
5. **User.** If the team rejects the proposal, or the vote is incomplete, the orchestrator asks you. Your answer is binding.

Mandatory checks apply throughout. A failed required check, a proven NO or a validated challenge blocks the submission whatever the vote.

| 15 voters | First ballot | Outcome |
| --- | --- | --- |
| 15 YES | Passes | Approved |
| 14 YES, 1 UNCERTAIN | Passes | Approved |
| 14 YES, 1 NO | Discussion | Approved if 12 or more still say YES and the NO is unproven |
| 11 YES, 4 UNCERTAIN | Discussion | Orchestrator proposal if fewer than 12 say YES again |
| 15 NO | Discussion | Orchestrator proposal, then your decision |
| 14 YES, 1 proven NO | Discussion | Blocked until the defect is repaired |

## Why this rule

Agora is built for imperfect models. One weak voter can still notice a defect that every other voter missed, so any NO earns a discussion. An unproven objection cannot veto alone, because a mistaken voter would then block correct work forever. A proven failure always blocks. Disagreement that the team cannot settle reaches a person instead of being decided by default. The trade-offs are recorded in [core decisions](core-decisions.md#voting).

## Records and reports

Each decision records every private ballot, the review reason and the outcome, for example `Approved · 12 yes · 3 no · 0 abstained`. Run `node agora.cjs audit PROJECT_ID` to replay the ballots and confirm that every outcome follows from them. Team activity shows the tokens each model used per activity.

## Earlier rules

Each session stores the rule it started with. Recovery and audit replay a session under that rule, so an old session keeps its original outcome.

| Rule | Behavior |
| --- | --- |
| `consensus-v1` | Every voter must say YES. |
| `consensus-v2` | At least 80% YES and no NO. |
| `consensus-v3` | At least 80% YES and no proven NO. Low support declines without reaching the orchestrator. |
| `consensus-v4` | An unproven NO counts as an approval. Fifteen unproven NOs could pass. Replaced by `consensus-v5`. |
| `margin-v1`, `verified-v2` | Majority rules of the older `full` and `adaptive` policies. |

To compare policies, start the service with `AGORA_VOTING_POLICY=full` or `AGORA_VOTING_POLICY=adaptive`. The setting applies to new sessions only.
