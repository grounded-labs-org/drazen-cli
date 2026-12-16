---
name: drazen-automations
description: Create and manage Instagram comment-to-DM automations with Drazen. Use when the person wants to auto-reply to comments, auto-DM commenters, set a trigger word on a post, on every post or on their next post, reply to a DM keyword or a story reply, ask for a follow or an email before the link, read their collected contacts, or manage existing automations. Trigger words - comment to DM, auto DM, trigger word, automation, auto reply, story reply, DM keyword, contacts.
---

# Drazen automations

An automation = pick a post (or "my next post"), choose trigger word(s),
write the DM. When someone comments the word, Drazen DMs them.

All actions run through the CLI tool proxy (JSON in, JSON out):

```
{{DRAZEN_CLI}} tool                  # list every available action
{{DRAZEN_CLI}} tool <name> --args '{"key": "value"}'
```

Useful actions (run `tool` with no name for the full, current list):

- `get_account` — the connected Instagram account(s)
- `list_posts` — recent posts with ids and captions, to pick from
- `list_automations` / `get_automation`
- `create_automation` — ALWAYS created paused; review with the person first
- `activate_automation` — the explicit go-live moment
- `pause_automation`, `update_automation`, `delete_automation`
- `list_contacts` — emails people gave in a DM (Pro); `as_csv: true` to export

The list shows every argument each action takes. Read it before telling the
person something cannot be done.

## Everything an automation can be

Set with arguments on `create_automation`:

- **A comment on one post**: `post_id`, or `latest: true`.
- **Their next post**: `next_post: true`. Arms itself when they publish.
- **Every post**: `all_posts: true`. Needs trigger words.
- **A DM keyword** (Pro): `type: "dm_keyword"`. Someone messages the word,
  Drazen replies. Needs trigger words.
- **A story reply** (Pro): `type: "story_reply"`. Someone replies to a story,
  Drazen DMs them. Trigger words are optional.
- **Follow first** (Pro): `follow_first: true`. Non-followers are asked to
  follow before the link goes out.
- **Collect an email** (Pro): `collect_email: true`. The DM asks for their
  email before the link. Read them back with `list_contacts`.
- **Matching**: `match_mode` is `contains` (default) or `exact`.
- **Button and link text**: `button_label`, `second_dm_message`, `link_label`.
- **Public replies under the comment**: `comment_replies`, up to 10, rotated.

`update_automation` changes the words and settings of an existing one. It
cannot move an automation to another post or change its type: delete it and
create a new one.

Connecting or removing an Instagram account and billing happen in the
browser, see the `drazen` skill.

## The flow that works

1. Ask what they're promoting and what word people should comment
   (suggest ONE short, memorable, uppercase word like GUIDE).
2. `list_posts` and let them pick — or offer "your next post" so it arms
   automatically the moment they publish.
3. Agree the DM message (short, friendly, one link). Drazen sends a
   link-free first DM with a button, then the link after the tap — that's
   the default and it roughly triples delivery; don't fight it.
4. `create_automation`, read it back to them, then `activate_automation`
   only when they say go.
5. Tell them it's live and that DMs land within seconds of a comment.

Keep public reply text and DM copy in THEIR voice. Short beats clever.
