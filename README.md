# CFE DVW Processing

Client-first electrical analysis pipeline for `.dvw` files (PowerPad/DataView format) built with Next.js.

## Implemented architecture

- Browser-first parsing in a Web Worker.
- Staged blocking loader:
  - `Reading file`
  - `Extracting embedded database`
  - `Parsing channels`
  - `Computing KPIs`
  - `Rendering report`
- Automatic server fallback when:
  - file size is over `100 MB`, or
  - client parser fails, or
  - client parser hits timeout (`90s`).
- Shared output schema (`Zod`) for client and server paths.
- Tariff-aware KPI calculation with user profiles.
- Browser-side persistence (IndexedDB) for tariff profiles and analysis jobs/results.
- Compact trend charts for PF, current imbalance, and total load.

## Main features

- Upload `.dvw` file and process automatically.
- KPI cards for:
  - PF compliance
  - current imbalance
  - voltage unbalance
  - peak demand
  - total energy and expensive-band share
- Alerts and findings panel.
- Tariff band cost/consumption table.
- Download normalized output as JSON/CSV.
- Diagnostic badge indicating `Parsed on: client` or `Parsed on: server`.

## API routes

- `POST /api/analysis/fallback`
- `GET /api/analysis/:id/status`
- `GET /api/analysis/:id/result`
- `GET /api/tariff-profiles`
- `POST /api/tariff-profiles`
- `GET /api/tariff-profiles/:id`

## Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## Validation done

- `npm run lint`
- `npm run build`

Both pass in this workspace.
