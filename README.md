# UI SDK Experiment

Flight Lab compares browser and UI SDK interaction on a fictional flight booking flow. With Node.js 22.17 or newer and Google Chrome installed, run `npm ci` and `npm run dev` from the project root. Open the local URL and choose **Run fixed steps** to exercise both drivers in fresh Chrome tabs. The task is to prepare the cheapest nonstop Mumbai–Goa flight on 19 Jan 2027 with 15 kg checked baggage. Both paths are checked against the expected review state. The run uses predetermined steps and makes zero model calls.

To use **Run with AI**, set `OPENAI_API_KEY` (or `AGENT_API_KEY`) in `.env.local`. The default model is `gpt-6-luna`. Set `AGENT_MODEL` to override it. Restart the dev server after changing the file. Model calls can incur charges. The page displays actual tool activity and Chrome screenshots from each run.

The production build opens the case study at `/` and the demo at `/?app=flight`. Both run buttons execute one pair, browser first and then UI SDK.

## Local comparison setup

On macOS the runner defaults to Google Chrome in Applications. Set `CHROME_BIN` to use a different Chrome executable, or start the dev server with `CHROME_HEADED=1 npm run dev` to watch Chrome. A compatible Chat Completions service can be configured with `AGENT_API_BASE_URL` and `AGENT_API_KEY`. AI runs save one JSON trace per path under `comparison-results/`.

## Deploy with hosted Chromium

Use the Vite preset on Vercel and set `BROWSERLESS_TOKEN` in the deployment environment to enable **Run fixed steps**. The `/api/flight-comparison` function opens the current deployment in Browserless Chromium and streams activity and screenshots back to the page. Enable Vercel's system environment variables so the function can use `VERCEL_URL`. For deployments protected by Vercel Authentication, enable Protection Bypass for Automation so Chromium can load the demo.

To enable **Run with AI**, also set `OPENAI_API_KEY` (or `AGENT_API_KEY`) and a `FLIGHT_COMPARISON_RUN_CODE` in Vercel. Enter that run code in the demo. The provider credentials stay on the server. Hosted runs stream results without writing local traces. Verify **Run fixed steps** first, then run a single AI pair.

## Development

The UI uses React 19, TypeScript and TSX, and Tailwind CSS 4. Vite builds the app and serves the local comparison endpoint.

```sh
npm run typecheck
npm run build
```
