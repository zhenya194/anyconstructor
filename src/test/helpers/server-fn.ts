/**
 * Test-only stand-in for TanStack Start's `createServerFn` chain. The mock
 * installed by the test files exposes a `call(input)` method that runs the same
 * validator then handler the RPC bridge would run on the server.
 */
export type CallableServerFn = {
  call: (input?: unknown) => Promise<unknown>;
};

/** Runs a mocked server fn end to end (validator + handler). */
export async function callServerFn<T>(fn: unknown, input?: unknown): Promise<T> {
  return (fn as CallableServerFn).call(input) as Promise<T>;
}

/** Reads the error code from a rejected server fn. */
export async function errorCodeOf(fn: unknown, input?: unknown): Promise<string | undefined> {
  try {
    await callServerFn(fn, input);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const prefix = "appError:";
    if (!message.startsWith(prefix)) return undefined;
    const body = message.slice(prefix.length);
    const sep = body.indexOf(":");
    return sep === -1 ? body : body.slice(0, sep);
  }
  return undefined;
}
