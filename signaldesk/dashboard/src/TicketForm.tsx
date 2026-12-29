import { type FormEvent, useEffect, useRef, useState } from "react";
import type { Client } from "./client";

interface Props {
  client: Client;
  onSubmitted: () => void;
  onClose: () => void;
}

export function TicketForm({ client, onSubmitted, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string>();
  const [isSending, setIsSending] = useState(false);
  useEffect(() => dialog.current?.showModal(), []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setIsSending(true);
    setError(undefined);
    try {
      await client.submitTicket({ subject: String(form.get("subject")), body: String(form.get("body")) });
      onSubmitted();
      onClose();
    } catch (cause) {
      setError((cause as Error).message);
      setIsSending(false);
    }
  };

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="ticket-heading">
      <form className="ticket" onSubmit={submit}>
        <h2 id="ticket-heading">Submit a ticket</h2>
        <label>
          Subject
          <input name="subject" required pattern=".*\S.*" placeholder="Charged twice" />
        </label>
        <label>
          What happened?
          <textarea name="body" required rows={5} placeholder="I was charged twice this month. Please refund one payment." />
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="buttons">
          <button type="button" className="quiet" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button" disabled={isSending}>
            Submit
          </button>
        </div>
      </form>
    </dialog>
  );
}
