/**
 * Optimistic bounty application (#1987): show "applied" immediately, then
 * roll back and report the error if the request fails.
 */
export async function applyOptimistically({
  setApplied,
  onError,
  request,
}: {
  setApplied: (applied: boolean) => void;
  onError: (error: unknown) => void;
  request: () => Promise<unknown>;
}): Promise<boolean> {
  setApplied(true);
  try {
    await request();
    return true;
  } catch (error) {
    setApplied(false);
    onError(error);
    return false;
  }
}
