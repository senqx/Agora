# Voting

[Acceptance review](workflow.md#agree-on-acceptance-criteria) uses the same private votes and dispute policy as implementation review. A prediction nominates a result. Only an approved decision makes it a required check.

[Workflow](workflow.md) · [Formats](formats.md#ballots) · [Decisions and recovery](decisions-and-recovery.md) · [Core decisions](core-decisions.md#voting)

Eligible agents review each decision privately. Task sessions and new distributed consensus teams exclude the author. With seven agents, five of six peers can approve or return a submission. A 3–3 or 4–2 split triggers anonymous review. No author approval is inferred. The orchestrator does not vote. This page is the reference for the default `consensus` policy, recorded in new sessions as `consensus-v8`.

## Execution evidence

When the browser has checked the submitted version, reviewers receive measured facts in E3 and test cases in E4. For example, a verified call can report “tick(719) returned 0”. A planned test has no measured result. Agora supplies this information to every private voter and preserves it for discussion and resolution. The original result constrains the work. The resolution ballot evaluates the proposed next action.

Use the observation for the input it covers. Check the test against the requirement and look for missing cases. A voter who suspects an additional defect can submit an executable challenge on a supported build. Passing a sample does not certify other inputs or approve delivery. A failed mandatory check still requires a repair, even after unanimous approval. The explicit 80% support rule and private ballots remain unchanged.

## Review channels

The orchestrator sends the smallest request needed for each decision. Each agent answers privately with one JSON object. The transport supplies actor, ticket and decision IDs. Do not repeat IDs, add greetings, use Markdown fences or include another agent’s answer. The user can still speak naturally to the orchestrator.

| Channel | Expected reply | Authority |
| --- | --- | --- |
| Prediction | Two native JSON results and one reason | Nominates a candidate |
| Ballot | Vote, evidence card and reason, with optional correction or enabled challenge | Counts toward consensus |
| Discussion | One private ballot with an assessment of anonymous reasons | Settles the split or escalates |
| Execution | Observed result from the runner | Enforces approved checks |

For example, given `increment(2)` and `increment(0)`, a prediction in `criteria-v2` is

```json
{"first":3,"second":1,"reason":"Add one to each input."}
```

Use exactly these three keys. Preserve the JSON type of each result. A number and its text representation are different answers. A list is a JSON array. Keep both results together within 1,000 serialized characters and the reason within 240. No extra fields. Agora requests constrained generation where available and always validates the response locally. A format error or truncation permits one private retry. A repeated failure is recorded as invalid and excluded from nomination. No missing result becomes an approval. If there is no unique leading pair, the orchestrator requests clarification. A valid format does not certify correct reasoning.

Saved `criteria-v1` sessions keep the original encoded output list and edge suggestion for replay.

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

1. **First ballot.** With no verified blocker, at least 80% YES approves and at least 80% NO returns the proposal for revision. A lone unproven NO does not open discussion. A proven NO always does.
2. **Discussion.** A split, or a proven NO, opens one anonymous exchange. Agora removes duplicate arguments and hides names, votes and totals. Each voter checks the arguments and gives a final private ballot with a reason in one model call. A proof that still stands on the final ballot returns the proposal for revision.
3. **Orchestrator.** If neither side reaches 80% on the final ballot, an independent reviewer investigates. The orchestrator proposes a resolution and the team votes on it once.
4. **User.** If the team rejects the proposal, or the vote is incomplete, the orchestrator asks you. Your answer is binding.

Mandatory checks apply throughout. A failed required check, a proven NO or a validated challenge blocks the submission whatever the vote.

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
| `margin-v1`, `verified-v2` | Majority rules of the older `full` and `adaptive` policies. |

To compare policies, start the service with `AGORA_VOTING_POLICY=full` or `AGORA_VOTING_POLICY=adaptive`. The setting applies to new sessions only.
