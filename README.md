# BLACKBOX

An original, local-first knowledge and reasoning runtime. This repository is the source of truth for BLACKBOX development.

## Implemented foundation (v0.4.0)

- Numeric knowledge record IDs, duplicate detection, provenance and relationships
- Atomic JSON persistence for knowledge and chat sessions
- Bounded conversation memory with restart recovery and basic context recall
- Knowledge conflict detection and multi-source corroboration indicators
- Validated batch knowledge ingestion with source tracking
- Evidence-backed retrieval and explainable reasoning traces
- Arithmetic parser with precedence and parentheses
- Media job registry and capability reporting for image/video engine integration
- Responsive browser chat interface
- Automated Node.js tests and GitHub Actions CI
- Zero third-party runtime dependencies

## Requirements and run

Node.js 20 or newer.

```bash
npm test
npm start
```

Open http://127.0.0.1:3000. Set `HOST=0.0.0.0` only when a remote development environment requires port forwarding.

Knowledge is stored in `data/knowledge.json`; chat sessions are stored in `data/chats.json`. Set `BLACKBOX_DATA` and `BLACKBOX_CHAT_DATA` to change these paths.

## API

- `GET /health`
- `GET /knowledge?q=Earth`
- `GET /knowledge/:id`
- `POST /knowledge` — add one sourced record
- `POST /learn` — `{"records":[{"subject":"Earth","predicate":"is","object":"a planet","source":"reference"}]}`
- `GET /verify` and `GET /verify/:id` — inspect conflicts and corroboration
- `POST /chat` — `{"message":"Hello","sessionId":"optional-existing-session"}`
- `GET /chat/:sessionId`
- `POST /reason` and `POST /reason/explain` — evidence and reasoning trace
- `POST /calculate` — `{"expression":"2 + 3 * 4"}`
- `GET /media/capabilities`
- `POST /media/jobs` — create an image or video job record
- `GET /media/jobs/:id`

## Important capability status

Chat, memory, knowledge validation and arithmetic reasoning are local software features. The current chat is still a rule-and-retrieval engine, not a trained general-purpose language model. The media engine currently tracks requests and reports capability status; it does **not** generate image or video files yet. Real media generation requires an actual trained model and inference pipeline to be implemented and verified. Knowledge records are not automatically true merely because they have multiple sources; source quality and conflicts still need review.
