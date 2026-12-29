# SignalDesk

SignalDesk turns error logs and support tickets into incidents, classifies each one, then acts on it or asks a human.

## Language

### Intake and grouping

**Signal**:
One incoming item that needs triage: either an error log or a ticket.
_Avoid_: Event, message

**Error log**:
A log at level ERROR from the logging pipeline. Logs at other levels are not signals.
_Avoid_: Alert, exception

**Ticket**:
A support request made of a subject and a body.
_Avoid_: Issue (that means a GitHub Issue), case

**Source**:
Where a signal came from: the machine for an error log, or simply "ticket" for a ticket.
_Avoid_: Origin (see Seed entry and Review entry), service

**Fingerprint**:
The identity that decides which incident a signal belongs to. Error logs from the same machine share one when their text differs only in changeable details such as IDs, numbers, IPs and timestamps. Every ticket has its own.
_Avoid_: Signature, duplicate key

**Incident**:
One problem to triage, representing either one or more error logs with the same fingerprint, or exactly one ticket.
_Avoid_: Alert, job, issue

**Open incident**:
An incident that still absorbs new error logs with its fingerprint. A ticket's incident never absorbs another ticket. Being open says nothing about whether its triage is finished.
_Avoid_: Active, pending, unresolved

**Closed incident**:
An incident that had 5 quiet minutes and no longer absorbs error logs. It may still be waiting for review.
_Avoid_: Resolved, done

### Triage

**Status**:
How far an incident's triage has got: NEW, PROCESSING, NEEDS_REVIEW, ACTION_PENDING, DONE or FAILED. It is independent of whether the incident is open.
_Avoid_: State

**Claim**:
A worker's temporary, exclusive hold on an incident while it works on it.
_Avoid_: Assignment, pick-up

**Classification**:
The category, priority, LLM confidence and reason given to an incident by the LLM.
_Avoid_: Prediction, diagnosis

**Category**:
The kind of problem: billing, auth, bug, outage, feature_request or other.
_Avoid_: Type, queue, label

**Priority**:
The urgency of an incident, from P0 (most urgent) to P3 (least urgent).
_Avoid_: Severity

**LLM confidence**:
The LLM's own rating of how sure it is about a classification.
_Avoid_: Confidence (on its own)

**Agreement**:
The share of the 5 examples whose category matches the classification. A missing example does not match.
_Avoid_: Similarity, vote

**Final confidence**:
The average of LLM confidence and agreement.
_Avoid_: Score, confidence (on its own)

**Threshold**:
The final confidence below which an incident needs review.
_Avoid_: Cut-off

**Review**:
A human's approval or correction of an incident that is NEEDS_REVIEW or FAILED.
_Avoid_: Triage, feedback

**Rule**:
A mapping from a category and priority to the actions they call for.
_Avoid_: Policy, workflow

**Action**:
One Slack message or GitHub Issue that an incident calls for.
_Avoid_: Notification, task

**Review notice**:
The one Slack message that tells reviewers about an incident that became NEEDS_REVIEW. Not an action.
_Avoid_: Alert, notification

**Mock mode**:
Running with actions and review notices recorded as sent but not delivered to Slack or GitHub.
_Avoid_: Dry run, test mode

### Knowledge base and evaluation

**Knowledge base**:
The labelled past examples that are searched to help classify a new incident.
_Avoid_: Training data, history

**Example**:
A knowledge base entry retrieved for a particular incident.
_Avoid_: Match, neighbour

**Seed entry**:
A knowledge base entry loaded from the prepared dataset.
_Avoid_: Default entry

**Review entry**:
A knowledge base entry created by a review.
_Avoid_: Learned entry

**Test item**:
One of the 70 dataset tickets used only for the final comparison, scored against the dataset's own labels.
_Avoid_: Sample, example

**Tuning item**:
One of the 35 dataset tickets used to try out changes, such as to the prompt. They chose the first threshold.
_Avoid_: Threshold item, validation sample

**Calibration item**:
One of the 172 seed entries that choose the threshold, each hidden from its own search.
_Avoid_: Training sample, threshold item

**Holdout item**:
One of the 172 other seed entries, hidden in the same way, that only show what the chosen threshold does.
_Avoid_: Test item, validation sample

**Caught**:
Said of a wrong classification that is sent to a person because its final confidence is below the threshold.
_Avoid_: Detected, rejected

**Method**:
One of the four ways of classifying that the evaluation compares: LLM only, vector RAG, keyword RAG and hybrid RAG. They differ only in how examples are found, if at all.
_Avoid_: Mode, strategy

**Recall@5**:
How well a method finds examples: the share of an item's 5 examples that have the item's category, averaged over the items.
_Avoid_: Search accuracy

**Grouping savings**:
The share of LLM calls avoided because repeats of an error share one incident.
_Avoid_: Deduplication rate

**Error template**:
A pattern from which synthetic error logs are generated.
_Avoid_: Fingerprint, placeholder text
