/**
 * Calls a service, or rejects with an error that names the service and the reason. The error leaves
 * out the URL and headers, because they may hold secrets.
 */
export async function request(
  service: string,
  url: string | URL,
  init: RequestInit,
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    // fetch only says "fetch failed"; the useful reason is in its cause.
    const cause = error instanceof Error && error.cause ? error.cause : error;
    throw new Error(`Cannot reach ${service} (${errorReason(cause)})`);
  }

  if (!response.ok) {
    throw new Error(`${service} answered ${response.status}: ${await response.text()}`);
  }
  return response;
}

function errorReason(cause: unknown): string {
  if (!(cause instanceof Error)) return String(cause);
  // Network errors have a code such as ECONNREFUSED. A timeout only has a number, which says nothing.
  const { code } = cause as NodeJS.ErrnoException;
  return typeof code === "string" ? code : cause.message;
}
