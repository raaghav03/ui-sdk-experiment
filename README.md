# UI SDK Experiment

Flight Lab compares browser and UI SDK interaction on a fictional flight booking flow. With Node.js 22.17 or newer and Google Chrome installed, run `npm ci` and `npm run dev` from the project root. Open the local URL and choose **Run fixed steps** to exercise both drivers in fresh Chrome tabs. The task is to prepare the cheapest nonstop Mumbai–Goa flight on 19 Jan 2027 with 15 kg checked baggage. Both paths are checked against the expected review state. The run uses predetermined steps and makes zero model calls.

To use **Run with AI**, set `OPENAI_API_KEY` (or `AGENT_API_KEY`) in `.env.local`. The default model is `gpt-6-luna`. Set `AGENT_MODEL` to override it. Restart the dev server after changing the file. Model calls can incur charges. The page displays actual tool activity and Chrome screenshots from each run.

The production build opens the case study at `/` and includes the demo interface at `/?app=flight`. Running either comparison currently requires the Vite development server, which provides `POST /api/flight-comparison` and launches Chrome locally.

## Local comparison setup

On macOS the runner defaults to Google Chrome in Applications. Set `CHROME_BIN` to use a different Chrome executable, or start the dev server with `CHROME_HEADED=1 npm run dev` to watch Chrome. A compatible Chat Completions service can be configured with `AGENT_API_BASE_URL` and `AGENT_API_KEY`. AI runs save one JSON trace per path under `comparison-results/`.

## Development

The UI uses React 19, TypeScript and TSX, and Tailwind CSS 4. Vite builds the app and serves the local comparison endpoint.

```sh
npm run typecheck
npm run build
```
