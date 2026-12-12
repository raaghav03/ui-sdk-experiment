# Flight Lab

Same flight search, same model, two ways to use the app. One path clicks through Chrome. The other talks to the controls through [UI SDK](https://ui-sdk.dev/).

Built with codex.

[See the results](https://ui-sdk-experiment.vercel.app/) · [Try the live demo](https://ui-sdk-experiment.vercel.app/?app=flight)

## Run it locally

Use Node.js 22.17+ and Google Chrome. Put `OPENAI_API_KEY` in `.env.local`, then run:

```sh
npm ci
npm run dev
```

Open the local URL and click **Run with AI**. Set `AGENT_MODEL` to change the model or `CHROME_BIN` to use a different Chrome executable. Run traces land in `comparison-results/`.

To check both drivers without calling the model:

```sh
curl -N -X POST -H 'Origin: http://127.0.0.1:5173' \
  'http://127.0.0.1:5173/api/flight-comparison?smoke=1'
```

## Deploy

Use the Vite preset on Vercel and set `BROWSERLESS_TOKEN` and `OPENAI_API_KEY` as server-side environment variables. Enable Vercel's system environment variables.