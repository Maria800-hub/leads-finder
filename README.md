# Leads_Gen

Find likely buyers for a product, score them, and send approved outreach emails from your own mailbox.

**Flow:** Find buyers → Leads → Outreach (you approve every email) · Data sources · Suppression list

## What you need
- Node.js 18 or newer
- PostgreSQL (any recent version) running on your computer
- Optional API keys (the app starts without them and tells you what is missing)

## Run it (3 steps)
```
1. copy .env.example to .env   and fill in DATABASE_URL (your Postgres password) and the API keys you have
2. npm install
3. npm start                   then open http://localhost:4000
```
The database and its tables are created automatically on the first start.
The web app is already built (`web/dist`). If you change files in `web/`, run `npm run build:web`.

## API keys (all in `.env`)
| Key | What it enables | Without it |
|---|---|---|
| `BRAVE_SEARCH_API_KEY` | Source "Business websites" (the main way companies are found) | Searching is not possible |
| `GOOGLE_PLACES_API_KEY` | Source "Google Maps / Places" | That source stays greyed out |
| `GEMINI_API_KEY` (or `OLLAMA_MODEL`) | Buyer planning, scoring, English summaries, email drafts, local-language drafts | Simple built-in fallbacks: keyword score and a template email |
| `HUNTER_API_KEY` | Source "Email enrichment": looks up an email through Hunter when the website shows none | That option stays greyed out |
| `SMTP_USER` + `SMTP_PASS` | Sending from your own mailbox (for Gmail use an App Password) | Simulation only |

`GEMINI_MODEL` defaults to `gemini-3.5-flash`. Google renames models from time to time: if you get a "model not found" error, put a current Gemini Flash model name from Google's docs into `.env`.

## Sending real emails
The app starts in **simulation mode**: approving a draft only marks it as sent, nothing leaves your computer.
To go live set `SEND_MODE=live` and make sure that:
1. `SMTP_USER` and `SMTP_PASS` are set (your mailbox),
2. `PUBLIC_BASE_URL` is a public **https** address that reaches this app (a tunnel or your server). The unsubscribe link in every email points there,
3. your postal address is filled in under **Data sources → Your business**.

The Data sources page shows what is still missing. The app refuses to send live until all of it is in place.

Built-in safeguards: every send needs your approval; unsubscribe link and your address are added to every email; the suppression list is checked before each send; Canada and Germany are skipped by default (`SKIP_COUNTRIES`); a daily send limit (`DAILY_SEND_LIMIT`, default 20).

## n8n (optional)
The app can send events to n8n and accept calls from it with an API key. Setup and three workflow recipes are in `docs/n8n.md`.

## Safe use
- The app only listens on your own computer (`127.0.0.1`). If you ever expose it, set `APP_PASSWORD` first.
- Only the `/unsubscribe` page is public (signed links).
- The crawler reads robots.txt, waits between requests, and refuses private/internal addresses.
- LinkedIn, Facebook and Instagram are not searched or scraped.

## How it is built
Node.js (Express) + PostgreSQL + React. One process serves both the API and the web app.
`src/pipeline.js` runs each search: plan → find → validate → read & score. `npm test` runs an end-to-end test against a real PostgreSQL database with fake search, AI and company websites (set `TEST_DATABASE_URL` if your Postgres password is not `testpw`).

## How leads are kept
Every search keeps its own list. The **Leads** page opens on your latest search and shows only that category's companies, scored for that category. Older searches stay saved in the background: pick one from the drop-down at the top, or choose **All leads** to see everything ever found. A company found again in a later search is added to that search too and scored again for the new category (using the website text saved earlier, so it is not crawled twice).

## The six sources
| Source | How it works | Needs |
|---|---|---|
| Business websites | Brave Search finds company sites, the agent reads them | Brave key |
| Google Maps / Places | Official Places API | Places key |
| Import/export shipment data | You import a CSV from ImportYeti, Panjiva or any provider (Data sources page). The agent picks the importers of your region and product and finds their websites | A CSV file |
| B2B directories | Directory pages (Kompass, Europages, ThomasNet, IndiaMART) are **not opened**. Only Brave search results are read for company names, then each company's own website is looked up | Brave key |
| Trade-show exhibitor lists | You paste the address of a public exhibitor list page. The agent reads it (robots.txt respected) and collects the company sites it links to | Page addresses |
| Email enrichment | Hunter lookup for leads whose website shows no email | Hunter key |

Shipment websites such as ImportYeti are not scraped by the app, because their terms do not clearly allow automated access. Download the data yourself within their terms, then import the file.
If a lead's country is not known (for example from a trade-show list) it is guessed from the web address ending (.de, .ca ...). Leads from a skipped country (default Canada and Germany) are never drafted.

## Not built yet
Reading replies and automatic follow-ups (replies arrive in your normal inbox), Apollo email lookup, bounce handling.

## Design notes
The interface uses Fraunces (headings and numbers) and Inter (everything else), both bundled in `web/src/fonts` under the SIL Open Font License, so it looks the same offline. Press **Ctrl+K** anywhere for the command menu. Motion respects the system setting "reduce motion".
