// Retry a read only for an explicit transient gateway failure. A refusal,
// failed certification, rate limit or unavailable evidence is never retried.
export async function readReleaseEvidence(url, {signal, fetcher = fetch, onRetry = () => {}} = {}) {
  const options = {method: 'GET', credentials: 'same-origin', cache: 'no-store', signal};
  const response = await fetcher(url, options);
  if (![502, 504].includes(response.status) || signal?.aborted) return response;
  onRetry();
  return fetcher(url, options);
}
