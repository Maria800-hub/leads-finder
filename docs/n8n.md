# Using n8n with Leads_Gen

Leads_Gen stays the **system of record** (database, approval, suppression list, sending rules).
n8n is the **automation layer** around it: schedules, alerts, spreadsheets, inbox handling.

```
n8n  --(HTTP Request + X-Api-Key)-->  Leads_Gen API     (start searches, read leads, add suppressions)
n8n  <--(Webhook: events)-----------  Leads_Gen         (search.finished, draft.sent, unsubscribe.received)
```

Rule: n8n never emails leads itself. Approval, opt-out footer, daily limit and region rules live in the app.
n8n only notifies *you* and moves data around.

## 1. Run n8n
```
docker run -it --rm -p 5678:5678 -v n8n_data:/home/node/.n8n n8nio/n8n
# or, without Docker:
npx n8n
```
Open http://localhost:5678. (Check n8n's license terms if you plan to use it commercially.)

## 2. Connect the two (in `.env`, then restart Leads_Gen)
```
N8N_API_KEY=<a long random string, 16+ characters>
N8N_WEBHOOK_URL=http://localhost:5678/webhook/leads-gen
```
- In n8n, HTTP Request nodes: add header `X-Api-Key: <N8N_API_KEY>` (use a *Header Auth* credential).
- Base URL from n8n: `http://127.0.0.1:4000` (if n8n runs in Docker use `http://host.docker.internal:4000`).
- The webhook path `leads-gen` is set in your Webhook node. While testing use n8n's *Test URL* (`/webhook-test/leads-gen`), for real use the *Production URL* and activate the workflow.

## 3. What n8n can call
| Call | Use |
|---|---|
| `POST /api/searches` `{category, region, sources, trade_show_urls}` | Start a search. Region ids are in `config/regions.json` (e.g. `gcc`) |
| `GET /api/searches/:id` / `GET /api/searches/latest` | Status and counts |
| `GET /api/leads?search_id=latest` (or an id, `&source=`) | Leads of one search; without `search_id` = all leads |
| `GET /api/leads.csv?search_id=…` | CSV file |
| `POST /api/drafts` `{lead_ids, search_id}` | Create drafts (they still wait for your approval in the app) |
| `GET /api/drafts`, `GET /api/meta` | Drafts, status, sent today |
| `GET /api/suppression`, `POST /api/suppression` `{email, reason}` | Read / add opt-outs |

## 4. Events the app sends to n8n (POST JSON)
```
{ "event": "search.finished", "at": "...", "search_id": 7, "category": "gloves", "region": "GCC (...)", "status": "DONE", "counts": { "candidates": 40, "new": 31, "ready": 24, ... } }
{ "event": "draft.sent", "draft_id": 12, "company": "Alpha Safety", "to": "info@...", "country": "...", "language": "en", "simulated": true }
{ "event": "unsubscribe.received", "email": "name@company.com" }
```
In the n8n Webhook node the JSON is under `{{ $json.body }}`, e.g. `{{ $json.body.category }}`.

## 5. Three workflows to build (in this order)
**A. "Search finished" alert**  (Webhook → IF → Telegram / Email / Google Sheets)
1. Webhook node (POST, path `leads-gen`).
2. IF `{{ $json.body.event }}` equals `search.finished` and status equals `DONE`.
3. Telegram/Email node: "Search '{{ $json.body.category }}' finished: {{ $json.body.counts.ready }} new leads."
4. Optional: Google Sheets *Append row* (date, category, region, ready).

**B. Daily search + digest of the best leads**  (two workflows linked by the event)
- B1: Schedule Trigger (every day 09:00) → HTTP Request `POST /api/searches` (JSON body with your category/region).
- B2: the Webhook from A also branches on `search.finished` → HTTP Request `GET /api/leads?search_id={{ $json.body.search_id }}` → Split Out `leads` → Filter `score >= 75` → Aggregate → Email/Telegram digest.

**C. Reply watcher** (the part the app does not do itself)
1. Gmail Trigger (new message in INBOX, polling).
2. IF the text contains `unsubscribe`, `remove me` or `stop` → HTTP Request `POST /api/suppression` with `{ "email": "{{ sender }}", "reason": "UNSUBSCRIBE" }` → label the mail.
3. Else → Telegram "Reply from {{ sender }}".

## 6. Things to learn along the way
Triggers (Webhook, Schedule, Gmail), expressions `{{ }}`, credentials, IF/Switch, Split Out / Aggregate / Loop, Code node,
Error Trigger workflow (alert when a workflow fails), retries on HTTP Request, sub-workflows, exporting workflows as JSON.
