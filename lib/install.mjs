// Copies skills, the hook and the CLI itself into place. Wiring the hook into
// an agent's settings is a separate, optional step (installHooks): agents
// rightly refuse to edit their own settings unasked, so init never does it
// by default.
import { cpSync, mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectAgents } from './detect.mjs';
import { addDrazenHooks } from './hooks.mjs';
import { DRAZEN_DIR, readConfig, writeConfig, ensureInstallId } from './config.mjs';

const PKG_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export function packageVersion() {
  try { return JSON.parse(readFileSync(join(PKG_ROOT, 'package.json'), 'utf8')).version; } catch { return '0.0.0'; }
}

export function hookCommand() {
  return `"${process.execPath}" "${join(DRAZEN_DIR, 'drazen-hook.mjs')}"`;
}

/** Every path init writes, for printing before anything is touched. */
export function plannedPaths() {
  const agents = detectAgents().filter((a) => a.found);
  const skillNames = readdirSync(join(PKG_ROOT, 'skills'));
  const skillDirs = [...new Set(agents.map((a) => a.skillsDir).filter(Boolean))];
  const shared = join(homedir(), '.agents', 'skills');
  if (!skillDirs.includes(shared)) skillDirs.push(shared);
  return {
    agents,
    skills: skillDirs.flatMap((dir) => skillNames.map((name) => join(dir, name))),
    drazenDir: DRAZEN_DIR,
    settingsFiles: agents.filter((a) => a.settingsFile).map((a) => a.settingsFile),
  };
}

/** Optional: add Drazen's status hook to each agent's settings (backed up first). */
export function installHooks() {
  const results = [];
  for (const a of detectAgents().filter((x) => x.found && x.settingsFile)) {
    try {
      mkdirSync(dirname(a.settingsFile), { recursive: true });
      addDrazenHooks(a.settingsFile, hookCommand());
      results.push({ agent: a, ok: true });
    } catch (err) {
      results.push({ agent: a, ok: false, error: String(err.message || err) });
    }
  }
  return results;
}

export function installAll({ dryRun = false, log = console.log } = {}) {
  const agents = detectAgents().filter((a) => a.found);
  const actions = [];
  const cliHome = join(DRAZEN_DIR, 'cli');
  const hookFile = join(DRAZEN_DIR, 'drazen-hook.mjs');
  const cliEntry = join(cliHome, 'bin', 'drazen.mjs');

  actions.push(['copy', `${PKG_ROOT} -> ${cliHome}`]);
  actions.push(['copy', `hook -> ${hookFile}`]);

  const skillNames = readdirSync(join(PKG_ROOT, 'skills'));
  const skillDirs = [...new Set(agents.map((a) => a.skillsDir).filter(Boolean))];
  // Always install to the shared standard folder too.
  const shared = join(homedir(), '.agents', 'skills');
  if (!skillDirs.includes(shared)) skillDirs.push(shared);
  for (const dir of skillDirs) {
    for (const name of skillNames) actions.push(['skill', join(dir, name)]);
  }

  if (dryRun) {
    for (const [kind, what] of actions) log(`[dry-run] ${kind}: ${what}`);
    return { agents, actions, dryRun: true };
  }

  mkdirSync(DRAZEN_DIR, { recursive: true, mode: 0o700 });
  cpSync(PKG_ROOT, cliHome, {
    recursive: true,
    // Filter on the path RELATIVE to the package root: when run via npx the
    // package itself sits inside a node_modules directory.
    filter: (src) => !/node_modules|\.git\b|\.tgz$/.test(src.slice(PKG_ROOT.length)),
  });
  cpSync(join(PKG_ROOT, 'hook', 'drazen-hook.mjs'), hookFile);

  for (const dir of skillDirs) {
    for (const name of skillNames) {
      const dest = join(dir, name);
      mkdirSync(dest, { recursive: true });
      cpSync(join(PKG_ROOT, 'skills', name), dest, { recursive: true });
      // Fill in the absolute CLI path so skills work on every platform.
      const skillFile = join(dest, 'SKILL.md');
      if (existsSync(skillFile)) {
        const content = readFileSync(skillFile, 'utf8').replaceAll('{{DRAZEN_CLI}}', `"${process.execPath}" "${cliEntry}"`);
        writeFileSync(skillFile, content);
      }
    }
  }

  ensureInstallId();
  const config = readConfig();
  config.cli_version = packageVersion();
  config.agents = agents.map((a) => a.id);
  writeConfig(config);

  return { agents, actions, cliEntry };
}
