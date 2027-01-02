# BLACKBOX deployment guide

BLACKBOX is currently a portable Node.js + Python source application. These instructions package and run the verified foundation; they do not claim to produce a native Windows installer or Android APK.

## Requirements

- Node.js 20 or newer (CI uses Node.js 22).
- Python 3.11 or newer.
- Python packages for learning/image features: `python -m pip install -r image-model/requirements.txt`.
- The chat/knowledge HTTP server itself starts with Node.js; PyTorch is needed for the image-learning pipeline, not for basic server startup.

## Windows (PowerShell)

```powershell
git clone https://github.com/ajaykumar095258-byte/BLACK-BOX-.git
cd BLACK-BOX-
npm install --package-lock=false --no-audit --no-fund
py -3.11 -m pip install -r image-model/requirements.txt
npm run platform:check
npm test
npm run test:e2e
npm start
```

Open http://127.0.0.1:3000. Stop the server with Ctrl+C.

## Linux

```bash
git clone https://github.com/ajaykumar095258-byte/BLACK-BOX-.git
cd BLACK-BOX-
npm install --package-lock=false --no-audit --no-fund
python3 -m pip install -r image-model/requirements.txt
npm run platform:check
npm test
npm run test:e2e
npm start
```

Open http://127.0.0.1:3000. Stop the server with Ctrl+C.

## Portable source package

Run:

```bash
npm run package:portable
```

The result is `dist/blackbox-portable/`. GitHub Actions stores this folder as a downloadable build artifact for each supported desktop CI platform. Install dependencies on the destination computer; do not copy `node_modules` between operating systems.

## Android compatibility groundwork (Termux)

This repository has Android/Termux groundwork only, not a native Android app or APK. On an Android device with Termux installed, install Node.js and Python 3.11+ using Termux's supported package manager, clone this repository, install the Python requirements if image training is needed, and run the same `npm test`, `npm run platform:check`, and `npm start` commands. Keep the server bound to localhost for local-only use. Android-specific packaging, lifecycle/background-service integration, storage permissions, and device testing remain future work.

## Data and backups

Runtime data is written under `data/`, which is intentionally excluded from portable source packages and Git. Back up knowledge using the HTTP `GET /knowledge/export` endpoint before moving or upgrading an installation. Keep a copy of the exported JSON backup in a user-controlled safe location.

## Release verification

GitHub Actions runs the Node test suite, application E2E suite, platform smoke check, and portable packaging on Windows and Linux. Version tags matching `v*` trigger a GitHub Release with the platform package artifacts. Review the workflow result and test the downloaded artifact before distributing it.
