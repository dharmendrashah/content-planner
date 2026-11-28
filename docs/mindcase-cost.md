# Mindcase cost

Mindcase bills **per record returned**, with no minimum per run. Prices in rupees per record (Mindcase's published
dollar price at 100 rupees to the dollar, which matches the usage table):

| Platform | ₹ per record | Platform | ₹ per record |
| --- | --- | --- | --- |
| LinkedIn | 0.20 | TikTok | 0.20 |
| Instagram | 0.20 | Threads | 0.25 |
| Reddit | 0.50 | YouTube | 0.05 |
| X | 0.025 (planned at 0.06) | | |

## What it cost before

One daily collection asked every platform for about 50 records across 2 to 5 calls, and Threads asked for 100
(its API default). That is about **₹85 for one full collection**, or about ₹2,500 a month.

## What it costs now

- One rotating call per platform per day (a different keyword, hashtag or subreddit each day), asking for a small quota.
- The quotas are planned from `MINDCASE_DAILY_BUDGET_INR` (default 10) at 75% of it: about 5 fresh posts per platform,
  more for the cheap platforms. That is **about ₹7.5 a day**.
- A hard cap: every run records its estimated cost, and no collection starts if it would take the last 24 hours past
  the budget. This includes "Run now". Skipped platforms show "Budget reached" on the Health page.
- Tracking a posted link reads it three times (once when you paste it, then at 24 hours and 72 hours), about ₹0.6 per
  link. That is outside the cap. Posting on all seven platforms every day adds about ₹4.

## Changing it

Set `MINDCASE_DAILY_BUDGET_INR` (`.env`, or the repository variable of the same name for the cloud deploy). The Health
page shows the spend of the last 24 hours against the budget.
