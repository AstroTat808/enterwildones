// A recovery assessment is evidence only. It never authorizes a release,
// creates a grant, changes sales, or dispatches a workflow.
export function recoveryAssessment(data = {}) {
  const current = data.provider?.current;
  const result = (state, message, checks = []) => ({
    state, message, checks, publicationAuthorized: false,
    sha: /^[a-f0-9]{40}$/.test(current?.sha || '') ? current.sha : null,
    deployId: /^[a-f0-9]{24}$/.test(current?.id || '') ? current.id : null
  });
  if (data.provider?.available !== true) {
    return result('blocked', data.provider?.reason === 'NETLIFY_RELEASE_READ_TOKEN_MISSING'
      ? 'Restricted Netlify release metadata access is missing. Owner action required.'
      : 'Provider evidence is unavailable. Verify the production deployment before recovery.');
  }
  if (data.identityConfirmed !== true || current?.locked !== true || current.current !== true ||
      current.state !== 'ready' || !/^[a-f0-9]{40}$/.test(current.sha || '') ||
      !/^[a-f0-9]{24}$/.test(current.id || '')) {
    return result('blocked', 'Publication identity or lock is unverified. Escalate before any release action.');
  }
  if (!['open', 'closed'].includes(data.sales)) {
    return result('blocked', 'Canonical sales state is unverified. Escalate before any release action.');
  }
  const live = data.live;
  if (live?.available !== true || live.sha !== current.sha || live.event !== 'push') {
    return result('unverified', 'Exact published SHA workflow evidence is unavailable.');
  }
  const failed = [...(live.workflows || []), ...(live.releaseJobs || []), ...(live.hosted || [])]
    .filter(check => check.status === 'failed')
    .map(({name, runId, jobId}) => ({name, runId: runId || null, jobId: jobId || null}));
  if (failed.length) {
    return result('failed', 'Exact published release checks failed. Inspect the failed jobs and prepare a tested correction through protected review.', failed);
  }
  if (live.ready !== true || live.attested !== true) {
    return result('unverified', 'Required production certification or exact deploy attestation is incomplete.');
  }
  if (data.main?.available === true && data.main.sha === data.mainSha && data.main.event === 'push' &&
      data.main.workflows?.some(check => check.status === 'failed')) {
    return result('candidate_failed', 'Live certification is verified. The unpublished main candidate has failed checks; keep the incumbent locked.');
  }
  return result('healthy', 'Current published SHA, required certification and deploy attestation verified. Protected review remains required for changes.');
}
