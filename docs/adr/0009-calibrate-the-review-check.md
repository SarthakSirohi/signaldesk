# Calibrate the review check on seed entries that are hidden from their own search

The first threshold, 0.59, let almost everything through: 69 of the 70 test items, including 6 of the 7 with a wrong category. There were two reasons.

- **The rule was too easy.** It asked for 85% correct among the accepted items, but the LLM is right about 90% of the time, so accepting everything already met it.
- **Half of the final confidence says nothing.** The LLM rates itself about 0.98 sure almost every time, also when it is wrong. Only the agreement of the examples tells right from wrong.

We therefore raised the target to 95% correct, and choose the threshold on 172 calibration items instead of 35. Another 172 holdout items, which play no part in the choice, show what it does. The rule was fixed before the first calibration item was classified.

The dataset has too few other labelled tickets, above all for `auth`, so these items are seed entries. Each is hidden from its own search together with its near copies, by the same rule as in ADR 0007.

The rule chose 0.89. On the holdout items it accepted 133 of 172, of which 132 were right, and caught 9 of the 10 wrong ones. The first threshold caught 1 of those 10.

## Considered Options

- **Choose a better threshold with the 70 test items**: rejected. They would no longer be a fair test.
- **Use the probability that the LLM gives to the category's tokens**: tried on the 35 tuning items. It was above 0.99 for every one, including the 4 wrong ones.
- **Let the LLM give its reason before the category**: tried on the same items. It got the same 31 categories right and was no less sure of the wrong ones.
- **Leave LLM confidence out of the final confidence**: not needed. As it hardly changes, the threshold in effect sets how many examples must agree. Another LLM may rate itself better.

## Consequences

- More incidents wait for a person: 39 of the 172 holdout items, instead of 2. That is the price of catching wrong answers.
- The items come from the same dataset as the examples, so real tickets may agree less often, and more of them may need review.
- Another LLM, prompt or knowledge base needs a new calibration: `npm run threshold`.
