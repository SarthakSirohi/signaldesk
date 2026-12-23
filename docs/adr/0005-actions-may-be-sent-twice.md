# Actions may occasionally be sent twice

Actions are saved in the same update as the incident's new status, then each is sent and marked as sent, so retries skip finished ones. Slack or GitHub and MongoDB cannot be updated in one transaction, so a crash between sending and marking repeats that action. We accept a rare duplicate because the alternative, marking before sending, could silently lose an action.

## Consequences

- A review notice works the same way and can also be repeated.
- A message is repeated too when Slack or GitHub accepts it but the answer doesn't arrive within 10 seconds, because this looks like a failure.
- Only the message that was not marked is repeated, not the incident's other actions.
