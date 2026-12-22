# Actions may occasionally be sent twice

Actions are saved in the same update as the incident's new status, then each is sent and marked as sent, so retries skip finished ones. Slack or GitHub and MongoDB cannot be updated in one transaction, so a crash between sending and marking repeats that action. We accept a rare duplicate because the alternative, marking before sending, could silently lose an action.
