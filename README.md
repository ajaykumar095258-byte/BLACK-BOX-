# BLACKBOX

An original, local-first knowledge and reasoning runtime. This repository is the source of truth for BLACKBOX development.

## Implemented foundation (v0.2.0)

- Numeric knowledge record IDs
- Duplicate detection and multi-source provenance
- Knowledge relationship storage
- Evidence-backed lookup; unknown facts are not fabricated
- Arithmetic parser with precedence and parentheses
- Atomic JSON persistence and restart recovery
- Lightweight HTTP API
- Automated tests and GitHub Actions CI
- Zero third-party runtime dependencies

## Requirements

- Node.js 20 or newer

## Run

```bash
npm test
npm start
```

The API listens on port 3000 by default. Persistent knowledge is stored in `data/knowledge.json`. Set `BLACKBOX_DATA` to change the data file path.

## API

- `GET /health`
- `GET /knowledge?q=Earth`
- `GET /knowledge/:id`
- `POST /knowledge` — JSON: `{"subject":"Earth","predicate":"is","object":"a planet","source":"reference"}`
- `POST /reason` — JSON: `{"query":"Earth"}`
- `POST /calculate` — JSON: `{"expression":"2 + 3 * 4"}`

## Development standard

A capability is not considered complete until its tests pass and its behavior is verified. Knowledge ingestion must retain provenance and respect source licensing and access rules.
