# BLACKBOX

An original, local-first knowledge and reasoning runtime. This repository is the source of truth for BLACKBOX development.

## Implemented foundation (v0.3.0)

- Numeric knowledge record IDs, duplicate detection and source provenance
- Knowledge relationship storage and evidence-backed lookup
- Arithmetic parser with precedence and parentheses
- Atomic JSON knowledge persistence and restart recovery
- Local chat API with bounded per-session conversation history
- Browser chat interface with responsive layout
- Automated Node.js tests and GitHub Actions CI
- Zero third-party runtime dependencies

## Requirements and run

Node.js 20 or newer.

```bash
npm test
npm start
```

Open http://127.0.0.1:3000. Set `HOST=0.0.0.0` only when a remote development environment requires port forwarding. Knowledge is stored in `data/knowledge.json`; set `BLACKBOX_DATA` to change the path.

## API

- `GET /health`
- `GET /knowledge?q=Earth`
- `GET /knowledge/:id`
- `POST /knowledge` — `{"subject":"Earth","predicate":"is","object":"a planet","source":"reference"}`
- `POST /chat` — `{"message":"Hello","sessionId":"optional-existing-session"}`
- `GET /chat/:sessionId`
- `POST /reason` — `{"query":"Earth"}`
- `POST /calculate` — `{"expression":"2 + 3 * 4"}`

The current chat is an early local rule-and-retrieval engine, not a trained general-purpose language model. A capability is complete only after its tests pass and its behavior is verified. Knowledge ingestion must retain provenance and respect source licensing and access rules.
