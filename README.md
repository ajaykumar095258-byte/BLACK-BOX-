# BLACKBOX

An original, local-first knowledge and reasoning runtime. This repository is the source of truth for BLACKBOX development.

## Current foundation

- Numeric knowledge record IDs
- Duplicate detection and source provenance
- Knowledge relationship storage
- Evidence-backed lookup (unknown facts are not fabricated)
- Arithmetic parser with precedence and parentheses
- Lightweight HTTP API
- Automated Node.js tests and GitHub Actions CI

## Requirements

- Node.js 20 or newer
- No third-party runtime dependencies

## Run

```bash
npm test
npm start
```

The API listens on port 3000 by default.

## API

- `GET /health`
- `GET /knowledge?q=Earth`
- `GET /knowledge/:id`
- `POST /knowledge` — JSON: `{"subject":"Earth","predicate":"is","object":"a planet","source":"reference"}`
- `POST /reason` — JSON: `{"query":"Earth"}`
- `POST /calculate` — JSON: `{"expression":"2 + 3 * 4"}`

## Development standard

A capability is not considered complete until its tests pass and its behavior is verified. Knowledge ingestion must retain provenance and respect source licensing and access rules.
