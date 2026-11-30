// Weekly job starter. GitHub's own cron ran every scheduled workflow 8-12 hours late, so Vercel Cron
// (see vercel.json) calls this function and it tells GitHub "start this workflow now" (workflow_dispatch).
//
//   /api/start-jobs?job=main     -> podcast, YouTube + Instagram, Google Reviews
//   /api/start-jobs?job=landing  -> landing page health check (runs an hour later, after the dashboards)
//   add &dry=1 to only check that the token can see the workflows (starts nothing)
//
// Protected: Vercel Cron sends "Authorization: Bearer $CRON_SECRET". Anything else gets 401.
// Env: CRON_SECRET, GITHUB_DISPATCH_TOKEN (GitHub token allowed to run workflows in these repos).
const OWNER = 'acostapabloEC';
const JOBS = {
  main: [
    { repo: 'epg-simplecast-podcast', workflow: 'weekly-podcast.yml', ref: 'main' },
    { repo: 'epg-marketing-dashboard', workflow: 'weekly-hootsuite.yml', ref: 'main' },
    // Optional: stays disabled until its APIFY_TOKEN is set; a failure here is not an error.
    { repo: 'epg-google-reviews-dashboard', workflow: 'weekly-reviews.yml', ref: 'master', optional: true },
  ],
  landing: [{ repo: 'elite-landing', workflow: 'monday-check.yml', ref: 'main' }],
};

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) {
    res.status(401).json({ error: 'unauthorized' });
    return;
  }
  const token = process.env.GITHUB_DISPATCH_TOKEN;
  if (!token) {
    res.status(500).json({ error: 'GITHUB_DISPATCH_TOKEN is not set' });
    return;
  }
  const jobs = JOBS[req.query.job];
  if (!jobs) {
    res.status(400).json({ error: 'job must be "main" or "landing"' });
    return;
  }
  const dry = req.query.dry === '1';
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'weekly-job-starter',
  };

  const results = [];
  for (const j of jobs) {
    const base = `https://api.github.com/repos/${OWNER}/${j.repo}/actions/workflows/${j.workflow}`;
    try {
      const r = dry
        ? await fetch(base, { headers })
        : await fetch(`${base}/dispatches`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: j.ref }) });
      const ok = dry ? r.status === 200 : r.status === 204;
      const detail = ok ? '' : (await r.text()).slice(0, 200);
      results.push({ repo: j.repo, workflow: j.workflow, ok, status: r.status, optional: !!j.optional, detail });
    } catch (e) {
      results.push({ repo: j.repo, workflow: j.workflow, ok: false, status: 0, optional: !!j.optional, detail: String(e).slice(0, 200) });
    }
  }
  const failed = results.filter(r => !r.ok && !r.optional);
  console.log(JSON.stringify({ job: req.query.job, dry, results }));
  res.status(failed.length ? 500 : 200).json({ job: req.query.job, dry, results });
}
