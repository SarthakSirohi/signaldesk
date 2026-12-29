import { type FormEvent, useState } from "react";
import type { Client } from "./client";
import { CATEGORIES, type Category, type Incident, PRIORITIES, type Priority } from "./types";
import { CATEGORY_WORDS } from "./words";

interface Props {
  client: Client;
  incident: Incident;
  onReviewed: () => void;
}

// Lets a person approve or correct what the LLM suggested.
export function ReviewForm({ client, incident, onReviewed }: Props) {
  const suggested = incident.review ?? incident.classification;
  const [category, setCategory] = useState<Category | "">(suggested?.category ?? "");
  const [priority, setPriority] = useState<Priority | "">(suggested?.priority ?? "");
  const [error, setError] = useState<string>();
  const [isSaving, setIsSaving] = useState(false);
  const isCorrected = category !== suggested?.category || priority !== suggested?.priority;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!category || !priority) return;
    setIsSaving(true);
    setError(undefined);
    try {
      await client.review(incident.id, {
        ...(category !== suggested?.category && { category }),
        ...(priority !== suggested?.priority && { priority }),
      });
      onReviewed();
    } catch (cause) {
      setError((cause as Error).message);
      setIsSaving(false);
    }
  };

  return (
    <form className="review" onSubmit={save}>
      <h3>{suggested ? "Is this right?" : "The LLM could not classify this. What is it?"}</h3>
      <label>
        Category
        <select required value={category} onChange={(event) => setCategory(event.target.value as Category)}>
          {!suggested && <option value="">Choose…</option>}
          {CATEGORIES.map((name) => (
            <option key={name} value={name}>
              {CATEGORY_WORDS[name]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Priority
        <select required value={priority} onChange={(event) => setPriority(event.target.value as Priority)}>
          {!suggested && <option value="">Choose…</option>}
          {PRIORITIES.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      <button type="submit" className="button" disabled={isSaving}>
        {isCorrected ? "Save correction" : "Approve"}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
