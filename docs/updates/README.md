# Daily X posts

One folder per post. GoodBuild posts one a day to @goodbuildit by itself, from 11:00 a.m. Nigeria time, lowest `order` first (D278). Merging a post is the approval: nobody is asked again.

## Add a post
1. Make `docs/updates/<name>/post.md`:

   ```
   ---
   order: 150
   decisions: D280
   ai_art: yes
   ---
   The words, as they should appear on X.
   ```
2. Make its picture: add `design/posts/<name>.html` (copy one that is close), then run `node design/posts/render.mjs <name>` and look at it.
3. Run `npx vitest run src/server/x-posts`.

## Settings
- `decisions`: the decisions it announces, or `none` for a tip.
- `ai_art`: `yes` when the picture has AI-made artwork, such as anything from `public/daily/art`. X is told.
- `needs` (optional): `reward-bank`, `top-levels`, `airtime`, `github`, `cash-out-780` or `grow-days`. The post waits until that is really on.
- `from` and `until` (optional): the first and last day it may go out, like `2027-01-05`.

## Words
- Plain English, no dashes between phrases. The first paragraph must make sense alone, because X folds the rest.
- Check every number against `docs/kb` and the decision. Money is always "up to" unless it is fixed.
- Never post wallet balances, security problems, a person's name or a promise about someone else's payout.
- Don't tag people. X doesn't allow it in automated posts.

A decision with nothing to announce says so in `docs/DECISIONS.md`: `- **X post:** none, because ...`. A test checks this from D278 on.
