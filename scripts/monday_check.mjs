/**
 * monday_check.mjs — Monday 7am (Argentina) health check + email for the Elite Analytics hub.
 * Checks: landing page loads; every dashboard link on it responds; /api/last-updated returns data.
 * Always emails Pablo (so a missing Monday email means the job itself did not run).
 * Env: SMTP_HOST/PORT/USER/PASS, EMAIL_FROM; DRY_PRINT=1 prints instead of sending.
 */
import { readFileSync } from 'fs';

const HUB = 'https://elite-landing-eta.vercel.app';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const links = [...new Set([...html.matchAll(/href="(https:\/\/[^"]+\.vercel\.app\/?)"/g)].map(m => m[1]))];

async function probe(url) {
  try {
    const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20000) });
    // 401/403 = protected but alive
    return { url, ok: r.status < 400 || r.status === 401 || r.status === 403, status: r.status };
  } catch (e) { return { url, ok: false, status: String(e.cause?.code || e.message) }; }
}

const hub = await probe(HUB + '/');
const api = await (async () => {
  try {
    const r = await fetch(HUB + '/api/last-updated', { signal: AbortSignal.timeout(20000) });
    const j = await r.json();
    const n = Object.keys(j.projects || j).length;
    return { ok: r.ok && n > 0, detail: `HTTP ${r.status}, ${n} dashboards reported` };
  } catch (e) { return { ok: false, detail: e.message }; }
})();
const results = await Promise.all(links.map(probe));
const bad = results.filter(r => !r.ok);
const allOk = hub.ok && api.ok && bad.length === 0;

const lines = [
  `Landing page: ${hub.ok ? 'OK' : 'PROBLEM'} (${hub.status})`,
  `"Updated X ago" labels (/api/last-updated): ${api.ok ? 'OK' : 'PROBLEM'} — ${api.detail}`,
  `Dashboard links: ${results.length - bad.length} of ${results.length} responding`,
  ...bad.map(r => `  PROBLEM: ${r.url} -> ${r.status}`),
  '', `Run: ${process.env.RUN_URL || '(local)'}`,
];
const subject = `Landing page Monday check — ${allOk ? 'all OK' : 'PROBLEM FOUND'}`;
const body = lines.join('\n');
if (process.env.DRY_PRINT === '1') { console.log(subject + '\n\n' + body); process.exit(allOk ? 0 : 1); }

const { default: nodemailer } = await import('nodemailer');
const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, EMAIL_FROM } = process.env;
const t = nodemailer.createTransport({ host: SMTP_HOST, port: Number(SMTP_PORT), secure: false, auth: { user: SMTP_USER, pass: SMTP_PASS } });
await t.sendMail({ from: EMAIL_FROM || SMTP_USER, to: 'pabloacosta@eliteconsultingpartners.com', subject, text: body });
console.log('Notification sent.');
if (!allOk) process.exit(1);
