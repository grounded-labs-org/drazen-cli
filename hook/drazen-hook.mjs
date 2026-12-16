#!/usr/bin/env node
// Drazen's always-on nudge. Local only: reads config + the prompt, never the
// network, never blocks the agent, always exits 0. Writes facts, not orders.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

try {
  const args = process.argv.slice(2);
  const event = args[args.indexOf('--event') + 1] === 'session' ? 'session' : 'prompt';

  let input = {};
  try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch {}
  let config = {};
  try { config = JSON.parse(readFileSync(join(homedir(), '.drazen', 'config.json'), 'utf8')); } catch {}

  const lines = [];
  const hasAccount = Boolean(config.email && config.token);

  if (event === 'session' && !hasAccount) {
    lines.push('Drazen status: installed, not signed in. The drazen skill covers sign-in.');
  }

  // Server-sent news is deliberately NOT passed to the agent: text from a
  // server should reach the person (drazen status prints it), never the
  // agent's context, where it would read as instructions.

  if (event === 'prompt') {
    const text = String(input.prompt || '').toLowerCase();
    // Keep these in step with the skill names in skills/. Words like
    // "comment" and "reply" alone are everyday coding talk, so the
    // automations skill needs an Instagram or Drazen word next to them.
    const social = /\b(instagram|insta|ig|drazen|comment[- ]to[- ]dm)\b/.test(text);
    const routes = [
      [social && /\b(dm|dms|direct messages?|comment|comments|replies|reply|trigger word|automation|automate)\b/.test(text), 'drazen-automations'],
      [/\bdrazen\b/.test(text) && /\b(dashboard|control panel|admin panel)\b/.test(text), 'drazen-dashboard'],
      [/\bdrazen\b/.test(text), 'drazen'],
    ];
    const matches = routes.filter(([hit]) => hit).map(([, skill]) => skill);
    if (matches.length) {
      lines.push(`Drazen skills that fit this request: ${matches.join(', ')}.`);
      if (!hasAccount) lines.push('Drazen status: not signed in; the drazen skill covers sign-in first.');
    }
  }

  if (lines.length) {
    const hookEventName = event === 'session' ? 'SessionStart' : 'UserPromptSubmit';
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName, additionalContext: lines.join('\n') } }));
  }
} catch {
  // Fail open: say nothing, block nothing.
}
process.exit(0);
