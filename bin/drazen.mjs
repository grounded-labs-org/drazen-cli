#!/usr/bin/env node
// drazen: set up and use Drazen from any AI agent. Zero dependencies.
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { api, apiBase } from '../lib/api.mjs';
import { readConfig, writeConfig, ensureInstallId } from '../lib/config.mjs';
import { installAll, installHooks, plannedPaths, packageVersion } from '../lib/install.mjs';
import { uninstallAll } from '../lib/uninstall.mjs';
import { detectAgents } from '../lib/detect.mjs';
import { removeDrazenHooks } from '../lib/hooks.mjs';
import { openUrl } from '../lib/open.mjs';

const CONSENT_TEXT =
  'Drazen uses your email to sign you in, or to create your account if you are new, and to send you setup emails. ' +
  'You can ask us to delete it at any time: https://drazen.ai/privacy';

const [, , command = 'help', ...rest] = process.argv;
const { values: flags } = parseArgs({
  args: rest,
  options: {
    'dry-run': { type: 'boolean', default: false },
    name: { type: 'string' },
    email: { type: 'string' },
    code: { type: 'string' },
    consent: { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
    tool: { type: 'string' },
    args: { type: 'string' },
    'no-wait': { type: 'boolean', default: false },
    hooks: { type: 'boolean', default: false },
    'skills-only': { type: 'boolean', default: false },
  },
  allowPositionals: true,
  strict: false,
});

const out = (s) => process.stdout.write(s + '\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);

// How to run a command from where the person is. There is no `drazen` on
// PATH after npx, so printed commands use npx (-y skips "Ok to proceed?")
// unless this is a global install.
const viaNpx = /[\\/]_npx[\\/]|[\\/]\.drazen[\\/]cli[\\/]/.test(process.argv[1] || '');
const cmd = (args) => `${viaNpx ? 'npx -y drazen-ai' : 'drazen'} ${args}`;

// News comes from the server. Show it to the person as plain text: no
// control characters, one line, short.
// "0.2.1" > "0.2.0"; anything unparseable is never "newer".
const newer = (a, b) => {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  if (pa.some(Number.isNaN) || pb.some(Number.isNaN)) return false;
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
};

const cleanNews = (msg) => String(msg || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);

function cacheServerExtras(s) {
  try {
    const config = readConfig();
    let changed = false;
    if (s.latest_version && s.latest_version !== config.latest_version) { config.latest_version = s.latest_version; changed = true; }
    if (s.news && s.news.id !== (config.news && config.news.id)) { config.news = s.news; changed = true; }
    if (!s.news && config.news) { delete config.news; changed = true; }
    if (changed) writeConfig(config);
  } catch {}
}

async function fetchStatus() {
  const s = await api('/api/cli/status');
  cacheServerExtras(s);
  return s;
}

async function pollStatus(until, { label, timeoutMs = 10 * 60 * 1000 }) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    await sleep(5000);
    try {
      const s = await fetchStatus();
      if (until(s)) return s;
      process.stdout.write('.');
    } catch { process.stdout.write('.'); }
  }
  throw new Error(`Timed out waiting for ${label}. Check with: ${cmd('status')}`);
}

async function ask(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try { return (await rl.question(question)).trim(); } finally { rl.close(); }
}

function printPlan(plan, withHooks) {
  out('Drazen will write:');
  for (const p of plan.skills) out(`  ${p}`);
  out(`  ${plan.drazenDir}  (the CLI, your sign-in, owner-only)`);
  if (withHooks) for (const f of plan.settingsFiles) out(`  ${f}  (adds the Drazen hook, backed up first)`);
}

async function cmdInit() {
  const dryRun = Boolean(flags['dry-run']);
  const plan = plannedPaths();
  let withHooks = Boolean(flags.hooks) && !flags['skills-only'];
  printPlan(plan, withHooks);
  if (dryRun) return;

  const result = installAll();
  const found = result.agents.map((a) => a.name).join(', ') || 'none detected';
  out(`\nSkills installed. Agents found: ${found}. Version ${packageVersion()}.`);

  // The hook is optional and opt-in: agents refuse to edit their own settings
  // when run by the agent itself, and they're right to.
  if (!withHooks && !flags['skills-only'] && interactive && plan.settingsFiles.length) {
    const yes = await ask('\nAlso add the optional hook, so your agent sees your Drazen status at the start of each chat? It edits your agent settings. [y/N] ');
    withHooks = /^y(es)?$/i.test(yes);
  }
  if (withHooks) reportHooks(installHooks());
  else if (plan.settingsFiles.length) out(`Optional: add the status hook later with: ${cmd('hooks on')}`);

  const config = readConfig();
  if (config.token) {
    try {
      const s = await fetchStatus();
      out(`\nAlready signed in as ${s.email}.`);
      printSummary(s);
      return;
    } catch (err) {
      if (err.status !== 401) throw err;
      clearToken();
      out('\nYour saved sign-in has expired. Signing in again.');
    }
  }
  await browserLogin();
}

function reportHooks(results) {
  for (const r of results) {
    out(r.ok ? `Hook added for ${r.agent.name}.` : `Could not add the hook for ${r.agent.name}: ${r.error}`);
  }
  if (results.some((r) => r.ok && r.agent.id === 'codex')) {
    out('Codex: open Codex and run /hooks once to switch the hook on.');
  }
}

function cmdHooks() {
  const action = rest.find((r) => !r.startsWith('-'));
  if (action === 'on') { reportHooks(installHooks()); return; }
  if (action === 'off') {
    for (const a of detectAgents()) if (a.settingsFile && removeDrazenHooks(a.settingsFile)) out(`Hook removed for ${a.name}.`);
    return;
  }
  out(`Usage: ${cmd('hooks on')}  or  ${cmd('hooks off')}`);
}

function clearToken() {
  const config = readConfig();
  delete config.token;
  delete config.user_id;
  writeConfig(config);
}

function planLine(s) {
  if (s.active) return `Pro (${s.paid_accounts} ${s.paid_accounts === 1 ? 'account' : 'accounts'})`;
  return 'Free';
}

function printSummary(s) {
  const handles = s.accounts.length ? s.accounts.map((a) => '@' + a.username).join(', ') : 'Instagram not connected';
  out(`${s.email} · ${planLine(s)} · ${handles} · ${s.automations.total} ${s.automations.total === 1 ? 'automation' : 'automations'}`);
}

// Sign in through the browser: the person logs in or signs up on
// app.drazen.ai (Google or email) and approves this terminal there. Nothing
// is typed here. Without a TTY (an agent running this), it prints the link,
// waits a short while, and can be resumed with `login`.
async function browserLogin() {
  const config = readConfig();
  let link = config.pending_login;
  if (!link || Date.parse(link.expires_at) < Date.now()) {
    const agents = detectAgents().filter((a) => a.found).map((a) => a.id);
    const start = await api('/api/cli/device-start', {
      method: 'POST',
      auth: false,
      body: { agent: (config.agents || agents)[0] || 'terminal', os: process.platform, cli_version: packageVersion() },
    });
    link = {
      device_code: start.device_code,
      user_code: start.user_code,
      url: start.url,
      interval: start.interval || 3,
      expires_at: new Date(Date.now() + (start.expires_in || 600) * 1000).toISOString(),
    };
    config.pending_login = link;
    writeConfig(config);
    openUrl(link.url);
  }

  out('\nSign in or create your account in your browser:');
  out(`  ${link.url}`);
  out(`Check the page shows this code: ${link.user_code}`);
  out('Waiting for you to approve it there…');

  const deadline = interactive ? Date.parse(link.expires_at) : Math.min(Date.parse(link.expires_at), Date.now() + 90_000);
  while (Date.now() < deadline) {
    await sleep(link.interval * 1000);
    let res;
    try {
      res = await api('/api/cli/device-poll', {
        method: 'POST',
        auth: false,
        body: { device_code: link.device_code, install_id: ensureInstallId() },
      });
    } catch (err) {
      if (err.status === 410) {
        const c = readConfig(); delete c.pending_login; writeConfig(c);
        throw new Error(`${err.message} Run: ${cmd('login')}`);
      }
      continue; // network blip: keep waiting
    }
    if (res.pending) continue;
    const c = readConfig();
    delete c.pending_login;
    c.token = res.token;
    c.user_id = res.user?.id;
    c.email = res.user?.email;
    if (res.user?.name) c.name = res.user.name;
    writeConfig(c);
    const s = await fetchStatus();
    out('\nSigned in.');
    printSummary(s);
    if (!s.accounts.length) await waitForInstagram();
    return;
  }

  if (!interactive) {
    out(`AGENT NOTE: not approved yet. Give the person the link and code above. After they approve, run: ${cmd('login')} (it resumes this sign-in).`);
    process.exitCode = 2;
    return;
  }
  const c = readConfig(); delete c.pending_login; writeConfig(c);
  throw new Error(`The sign-in link expired. Run: ${cmd('login')}`);
}

// After sign-in the browser page offers to connect Instagram. In a real
// terminal, wait for that; an agent gets the next step instead.
async function waitForInstagram() {
  if (!interactive) {
    out(`Next: connect Instagram, on the page that's open or with: ${cmd('connect')}`);
    return;
  }
  out('Next: connect Instagram on the page that\'s open in your browser. I\'ll wait (Ctrl+C to skip, then run connect later).');
  const s = await pollStatus((x) => x.accounts.length > 0, { label: 'Instagram connection' });
  out('');
  printSummary(s);
}

async function doSignupStart({ name, email }) {
  const config = readConfig();
  config.name = name || config.name;
  config.email = email || config.email;
  writeConfig(config);
  await api('/api/cli/signup-start', {
    method: 'POST',
    auth: false,
    body: {
      name: config.name,
      email: config.email,
      consent: true,
      install_id: ensureInstallId(),
      agent: (config.agents || [])[0] || 'other',
      os: process.platform,
      cli_version: packageVersion(),
    },
  });
}

async function cmdLogin() {
  // Email codes stay for people who prefer them; the browser is the default.
  if (!flags.email) return browserLogin();
  return cmdSignup();
}

async function cmdSignup() {
  if (!flags.email && !readConfig().email) return browserLogin();
  if (!flags.consent) {
    out(CONSENT_TEXT);
    out('AGENT NOTE: show the person the line above. If they agree, rerun this command with --consent.');
    process.exitCode = 1;
    return;
  }
  const email = String(flags.email || readConfig().email || '').trim();
  if (!email) { out('Need --email you@example.com'); process.exitCode = 1; return; }
  await doSignupStart({ name: String(flags.name || '').trim(), email });
  out(`Code sent to ${email}. It signs you in, or creates your account if this email is new. Only the newest code works.`);
  out(`Next: ${cmd('verify 123456')}`);
}

async function cmdVerify() {
  const config = readConfig();
  // Accept `verify 123456`, `verify --code 123456` and even `verify --123456`.
  const raw = [flags.code, ...rest].map((x) => String(x ?? '')).find((x) => /^-*\d{6}$/.test(x.trim()));
  const code = raw ? raw.replace(/^-+/, '').trim() : '';
  if (!code) { out(`Need the 6 digits from the email: ${cmd('verify 123456')}`); process.exitCode = 1; return; }
  const res = await api('/api/cli/verify', {
    method: 'POST',
    auth: false,
    body: {
      email: config.email,
      code,
      name: config.name || '',
      install_id: ensureInstallId(),
      agent: (config.agents || [])[0] || 'other',
    },
  });
  config.token = res.token;
  config.user_id = res.user?.id;
  writeConfig(config);
  config.email = res.user?.email || config.email;
  writeConfig(config);
  // Free is the destination, not a gap to be closed, so don't send anyone to
  // checkout here. Connecting Instagram is the next real step.
  const s = await fetchStatus();
  out('Signed in.');
  printSummary(s);
  if (!s.accounts.length) out(`Next: ${cmd('connect')}`);
}

async function cmdPay() {
  const before = await api('/api/cli/status').catch(() => null);
  const res = await api('/api/cli/checkout', { method: 'POST' });
  const opened = openUrl(res.url);
  out(opened ? 'Payment page opened in your browser.' : `Open this in your browser: ${res.url}`);
  if (flags['no-wait']) return;
  out('Waiting for the payment to land (I check every few seconds)…');
  const baseSlots = before ? before.paid_accounts || 0 : 0;
  const wasActive = Boolean(before && before.active);
  await pollStatus(
    (s) => (wasActive ? (s.paid_accounts || 0) > baseSlots : s.active),
    { label: 'payment' }
  );
  out('\nPayment verified. ' + (wasActive ? 'New account slot added.' : 'Subscription active.'));
}

async function cmdAddAccount() {
  out('Adding another Instagram account: payment first, then the connection.');
  await cmdPay();
  await cmdConnect();
}

async function cmdConnect() {
  const before = await fetchStatus();
  const res = await api('/api/cli/connect-link', { method: 'POST' });
  const opened = openUrl(res.url);
  out(opened ? 'Instagram connection opened in your browser. Approve it there. If nothing opened, use this link:' : 'Open this in your browser:');
  out(`  ${res.url}`);
  if (flags['no-wait']) return;
  out('Waiting for Instagram to connect…');
  const after = await pollStatus((s) => s.accounts.length > before.accounts.length, { label: 'Instagram connection' });
  const newest = after.accounts[after.accounts.length - 1];
  out(`\nConnected: @${newest.username}. All done.`);
}

async function cmdStatus() {
  const config = readConfig();
  if (!config.token) {
    const payload = { installed: true, signed_in: false, version: packageVersion() };
    out(flags.json ? JSON.stringify(payload) : `Installed, not signed in. Sign in with: ${cmd('login')}`);
    return;
  }
  const s = await fetchStatus();
  if (flags.json) { out(JSON.stringify({ ...s, version: packageVersion() })); return; }
  out(`Signed in: ${s.email}${s.name ? ` (${s.name})` : ''}`);
  if (s.active) {
    out(`Plan: Pro · paid accounts: ${s.paid_accounts}`);
  } else {
    const f = s.free;
    out(`Plan: free · 1 Instagram account, 1 live automation`);
    if (f) {
      out(
        f.at_limit
          ? `DMs: ${f.dms_used}/${f.dms_cap} this month, CAP REACHED, new comments are not being DMed. Upgrade to Pro (${f.upgrade_label}, ${f.upgrade_accounts} accounts): ${cmd('pay')}`
          : `DMs: ${f.dms_used}/${f.dms_cap} used this month (${f.dms_left} left)`
      );
    }
  }
  out(`Instagram: ${s.accounts.length ? s.accounts.map((a) => '@' + a.username).join(', ') : 'not connected yet'}`);
  out(`Automations: ${s.automations.total} (${s.automations.live} live)`);
  if (s.news && cleanNews(s.news.message)) out(`Drazen news: ${cleanNews(s.news.message)}`);
  if (s.latest_version && newer(s.latest_version, packageVersion())) {
    out(`Update available (${packageVersion()} -> ${s.latest_version}): npx -y drazen-ai@latest init`);
  }
}

async function cmdTool() {
  const tool = String(flags.tool || rest.find((r) => !r.startsWith('-')) || '');
  if (!tool) {
    const res = await api('/api/cli/tool');
    out(JSON.stringify(res.tools, null, 2));
    return;
  }
  let args = {};
  if (flags.args) {
    try { args = JSON.parse(String(flags.args)); } catch { out('--args must be valid JSON'); process.exitCode = 1; return; }
  }
  const res = await api('/api/cli/tool', { method: 'POST', body: { tool, args } });
  if (res.isError) process.exitCode = 1;
  out(res.data ? JSON.stringify(res.data, null, 2) : res.text);
}

async function cmdLogout() {
  if (!readConfig().token) { out('Not signed in.'); return; }
  try { await api('/api/cli/logout', { method: 'POST' }); } catch {}
  clearToken();
  out('Signed out. This machine can no longer act on your Drazen account.');
}

function cmdDoctor() {
  const agents = detectAgents();
  for (const a of agents) out(`${a.found ? '✓' : '✗'} ${a.name}`);
  const config = readConfig();
  out(`config: ${config.install_id ? 'present' : 'missing'} · signed in: ${config.token ? 'yes' : 'no'} · version ${packageVersion()}`);
  out('If skills look stale, run: npx -y drazen-ai@latest init');
}

const help = () => `drazen ${packageVersion()}, Drazen inside your AI agent (${apiBase()})

  npx -y drazen-ai@latest init   install the skills, then sign in through your browser
      --hooks                    also add the optional status hook to your agent's settings
      --dry-run                  list what would be written, write nothing
  login                       sign in through your browser (existing or new account)
  login --email you@x.com --consent   sign in with an emailed code instead
  verify 123456               finish an email-code sign-in
  logout                      sign this machine out
  status [--json]             account, plan, Instagram accounts, automations
  connect                     connect an Instagram account
  pay                         upgrade to Pro (opens checkout, waits for it)
  add-account                 pay for and connect another Instagram account
  tool [name] --args '{...}'  run a Drazen action (no name lists them)
  hooks on|off                add or remove the optional status hook
  doctor                      check the install
  uninstall                   remove everything Drazen added

Prefix each with "${viaNpx ? 'npx -y drazen-ai' : 'drazen'}". Docs: https://drazen.ai/connect`;

try {
  if (command === 'init') await cmdInit();
  else if (command === 'login') await cmdLogin();
  else if (command === 'signup') await cmdSignup();
  else if (command === 'logout') await cmdLogout();
  else if (command === 'hooks') cmdHooks();
  else if (command === 'verify') await cmdVerify();
  else if (command === 'pay') await cmdPay();
  else if (command === 'add-account') await cmdAddAccount();
  else if (command === 'connect') await cmdConnect();
  else if (command === 'status') await cmdStatus();
  else if (command === 'tool') await cmdTool();
  else if (command === 'doctor') cmdDoctor();
  else if (command === 'uninstall') { uninstallAll({ dryRun: Boolean(flags['dry-run']) }); if (!flags['dry-run']) out('Drazen removed. Settings backups were left in place.'); }
  else out(help());
} catch (err) {
  out(`drazen: ${err.message || err}`);
  process.exitCode = 1;
}
