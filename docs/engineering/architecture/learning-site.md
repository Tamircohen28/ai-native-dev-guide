# Learning site

The book as an app, at <https://tamircohen28.github.io/ai-native-dev-guide/>. On a phone it has one content block and a tab bar; on a wide screen the tab bar moves to the left.

| Tab | What it does | Code |
|-----|--------------|------|
| Home | Collapsible contents, chapter reader, explainer player | `site/js/home.js` |
| Reels | The chapter shorts as a feed; likes, comments, replies | `site/js/reels.js` |
| Book | The whole PDF with search, drawn by PDF.js | `site/js/book.js` |
| CTFs | Simulated machines, points, leaderboard, duels | `site/js/ctf.js`, `site/js/ctf/` |

## How it fits together

```mermaid
%%{init: {"theme":"base","themeVariables":{"darkMode":true,"background":"#0b0e14","primaryColor":"#1f2937","primaryTextColor":"#ffffff","primaryBorderColor":"#94a3b8","secondaryColor":"#334155","secondaryTextColor":"#ffffff","tertiaryColor":"#111827","tertiaryTextColor":"#ffffff","lineColor":"#64748b","textColor":"#ffffff","edgeLabelBackground":"#1f2937","clusterBkg":"#111827","clusterBorder":"#64748b","actorBkg":"#1f2937","actorBorder":"#94a3b8","actorTextColor":"#ffffff","actorLineColor":"#64748b","signalColor":"#64748b","signalTextColor":"#64748b","labelBoxBkgColor":"#1f2937","labelBoxBorderColor":"#94a3b8","labelTextColor":"#ffffff","loopTextColor":"#ffffff","noteBkgColor":"#334155","noteTextColor":"#ffffff","noteBorderColor":"#94a3b8","activationBkgColor":"#334155","activationBorderColor":"#94a3b8"}}}%%
flowchart LR
  subgraph Build["make site"]
    MD["book/*.md"] --> B["scripts/site/build.mjs"]
    PDF["make pdf"] --> B
    S["site/"] --> B
  end
  B --> P["GitHub Pages"]
  P --> W["Reader's browser"]
  W -->|"videos"| R["Release videos-v1"]
  W -->|"likes, comments, scores"| D["Supabase functions guide_*"]
  W -->|"claude command, player's key"| A["Claude API"]
```

- There is no bundler or framework. `site/` is served as written; the build adds the chapters as HTML, the diagrams as SVG, `data/book.json`, PDF.js and the PDF.
- Chapter titles come from the tables in `book/README.md`, video lengths from the `PARTS` table in `site/videos.html`. Neither is repeated elsewhere.
- Everything works without an account except liking, commenting, the leaderboard and duels.

Preview it with `make preview-site`; that skips the diagrams, and the Book tab stays empty until `make pdf` has run once.

## The machines

`site/js/ctf/` holds a small shell with a file system in memory: pipes, variables, loops, `grep`, `sed`, `awk`, `jq`, `find`, `git log`, `sudo` and so on. It is not Linux, and nothing typed there leaves the page.

`claude` starts an agent that calls the Claude API from the browser with the player's own key and asks before each command. It is not the official Claude Code CLI, which cannot run in a page. The key is kept in `sessionStorage` until the tab closes and is sent only to `api.anthropic.com`.

To add a challenge, add it to `site/js/ctf/challenges.js`, its solution to `scripts/site/test.mjs`, and its id, points and tier to a new migration. `make test-site` solves every challenge and fails when the points differ from the database's.

## Backend

One Supabase project, shared with an unrelated app of the owner's. The site's tables live in a private `guide` schema that the API does not expose; the browser can only call the `public.guide_*` functions in `site/backend/migrations/`. The key in `site/js/config.js` is the publishable one and is meant to be public.

- Names and avatars come from the GitHub identity, never from data a user can edit. Emails are never returned.
- The server checks flags. Each player has their own, so a shared flag is worth nothing, and 20 attempts a minute stop guessing.
- **Limit:** the machines run in the browser and this repository is public, so a determined player can read the solutions. Treat the leaderboard as a game, not an exam.

Test the schema on a local Postgres, never on the live project:

```bash
createdb guide_test
psql -d guide_test -v ON_ERROR_STOP=1 -f site/backend/test.sql
```

## Owner's setup

The migration is applied. Sign-in needs three steps that only the owner can do; until then the site says that sign-in is not switched on.

1. Create a [GitHub OAuth app](https://github.com/settings/developers). Homepage: the site's address. Callback: `https://qahsxbmtvjxxyaobghjk.supabase.co/auth/v1/callback`.
2. In the Supabase project, under Authentication, Sign In / Providers, turn on GitHub and paste the client ID and secret there. Never put the secret in this repository.
3. Under Authentication, URL Configuration, add the redirect URL `https://tamircohen28.github.io/ai-native-dev-guide/**`. Leave the Site URL alone: it belongs to the other app.

## Moderation

The accounts in `guide.admins` (numeric GitHub account ids; the owner's is in) can delete any comment in the app. Three reports from different people hide a comment. In the Supabase SQL editor:

```sql
-- Hidden comments waiting for a look
select c.id, p.handle, c.body from guide.comments c join guide.profiles p using (user_id) where c.hidden;
-- Put one back, clearing its reports
delete from guide.comment_reports where comment_id = 123;
update guide.comments set hidden = false where id = 123;
-- Ban an account
update guide.profiles set banned = true where handle = 'someone';
```

A banned account can no longer post or score, and leaves the leaderboard. Its comments stay until they are deleted.

To take the backend out, empty `SUPABASE_URL` in `site/js/config.js`, publish, then run `site/backend/uninstall.sql`.

---

<p align="center"><a href="https://github.com/TamirCohen28">Have a Question?</a>&nbsp;·&nbsp;<a href="https://github.com/TamirCohen28/ai-native-dev-guide/issues/new/choose">Open an Issue</a></p>
