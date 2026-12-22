# Voting

[Workflow](workflow.md) · [Formats](formats.md#ballots) · [Decisions and recovery](decisions-and-recovery.md) · [Core decisions](core-decisions.md#voting)

Eligible agents review each decision privately. The author of a version does not vote on it. With seven agents, five of six peers can approve or return a submission. A 3–3 or 4–2 split triggers anonymous review. No author approval is inferred. The orchestrator does not vote. This page is the reference for the default `consensus` policy, recorded in new sessions as `consensus-v8`.

## Evidence

Reviewers receive the requirements as E1, the complete source of the version as E2, and the measured browser results as E3. Every binding scenario has passed three runs before the vote, so E3 states what was measured. Use it for the behavior it covers and look for what it misses, such as behavior over time or a requirement that no scenario checks. Passing scenarios do not certify other inputs. Agora preserves the evidence for discussion and resolution.

## Ballots

Each voter returns one JSON ballot that cites an evidence card, such as `E2` for the submission, and gives a short reason.

| Ballot | Meaning | Example |
| --- | --- | --- |
| YES | The proposal fits the request. | `{"vote":"YES","evidence":"E2","reason":"Each player has a working +1 button."}` |
| NO | The voter found a problem. A suggested fix is optional. | `{"vote":"NO","evidence":"E2","reason":"Reset leaves the old score visible.","correction":"Clear both scores."}` |
| UNCERTAIN | The voter cannot judge the proposal and abstains. | `{"vote":"UNCERTAIN","evidence":"E1","reason":"The starting score is unspecified."}` |

A malformed or truncated ballot gets one format retry. A second invalid response leaves the round incomplete. Agora never infers a vote from silence or an error.

A NO is **proven** when it cites an executed test that failed. A release vote only starts after every test passes, so its objections are reasons for the next repair.

## The rule

A decision passes when at least 80% of all voters say YES and no voter has a proven NO. Abstentions count in the denominator.

1. **First ballot.** With no verified blocker, at least 80% YES approves and at least 80% NO returns the proposal for revision. A lone unproven NO does not open discussion. A proven NO always does.
2. **Discussion.** A split, or a proven NO, opens one anonymous exchange. Agora removes duplicate arguments and hides names, votes and totals. Each voter checks the arguments and gives a final private ballot with a reason in one model call. A proof that still stands on the final ballot returns the proposal for revision.
3. **Orchestrator.** If neither side reaches 80% on the final ballot, an independent reviewer investigates. The orchestrator proposes a resolution and the team votes on it once.
4. **User.** If the team rejects the proposal, or the vote is incomplete, the orchestrator asks you. Your answer is binding.

Mandatory checks apply throughout. A failed required check or a proven NO blocks the submission whatever the vote.

| 15 voters | First ballot | Outcome |
| --- | --- | --- |
| 15 YES | Passes | Approved |
| 14 YES, 1 UNCERTAIN | Passes | Approved |
| 14 YES, 1 unproven NO | Passes | Approved |
| 11 YES, 4 UNCERTAIN | Discussion | Orchestrator proposal if fewer than 12 say YES again |
| 15 NO | Declined | Return to owner |
| 14 YES, 1 proven NO | Discussion | Returned for revision if the proof still stands |

## Why this rule

Agora is built for imperfect models. One weak voter can still notice a defect that every other voter missed, so verified failures take priority over vote counts. An unproven objection cannot veto alone, because a mistaken voter would then block correct work forever. A proven failure always blocks. Disagreement that the team cannot settle reaches a person instead of being decided by default. The trade-offs are recorded in [core decisions](core-decisions.md#voting).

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
| `consensus-v5` | Same thresholds as v6, with the previous prompts and summary cards. |
| `consensus-v6` | Any NO opens discussion. A failure to approve escalates. |
| `consensus-v7` | Like v8, but a proven NO returns the proposal at once, without discussion. |
| `margin-v1`, `verified-v2` | Majority rules of the retired `full` and `adaptive` policies. |
