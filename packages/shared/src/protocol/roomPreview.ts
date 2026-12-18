// The initial read is idempotent. Spread one retry across the audience when
// a wave of joins resets a connection before the server can send a response.
export async function fetchRoomPreview(url: string, signal: AbortSignal, onRetry?: () => void) {
  const read = () => fetch(url, { signal, cache: "no-store" });
  try {
    return await read();
  } catch (error) {
    if (signal.aborted || !(error instanceof TypeError)) throw error;
    await new Promise(resolve => setTimeout(resolve, 100 + Math.random() * 300));
    signal.throwIfAborted();
    onRetry?.();
    return read();
  }
}
