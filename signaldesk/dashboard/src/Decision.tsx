import type { Incident } from "./types";
import { CATEGORY_WORDS, firstLineOf, percent } from "./words";

const EXAMPLE_COUNT = 5;

// Explains how the classification came about, and why a person was asked or not.
export function Decision({ incident }: { incident: Incident }) {
  const { classification, examples = [], agreement = 0, finalConfidence = 0, reviewNotice } = incident;
  if (!classification) return null;

  const { category, priority, reason, llmConfidence } = classification;
  const agreeing = Math.round(agreement * EXAMPLE_COUNT);

  return (
    <section className="decision">
      <h3>Why the LLM chose {CATEGORY_WORDS[category]}, {priority}</h3>
      <p>{reason}</p>
      <p>
        {agreeing} of {EXAMPLE_COUNT} similar past incidents have the same category, and the LLM rated
        itself {percent(llmConfidence)} sure. That makes the final confidence{" "}
        <strong>{percent(finalConfidence)}</strong>,{" "}
        {reviewNotice ? "too low to act without a person." : "enough to act without a person."}
      </p>
      <ul className="examples" aria-label="Similar past incidents">
        {examples.map((example) => {
          const agrees = example.category === category;
          return (
            <li key={example.id}>
              <span className={agrees ? "agrees" : "differs"} aria-label={agrees ? "Agrees" : "Differs"}>
                {agrees ? "✓" : "✗"}
              </span>
              <span>
                {CATEGORY_WORDS[example.category]}, {example.priority}
              </span>
              <span className="example-text" title={example.text}>
                {example.text ? firstLineOf(example.text) : example.id}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
