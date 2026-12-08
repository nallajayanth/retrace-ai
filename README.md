# RETRACE AI — Every lost item has a way back

**Problem Statement**: PS 01 — The Lost & Found Detective (PromptWars × NIAT_KKH)

RETRACE AI is an evidence-driven, privacy-preserving Lost & Found platform that connects lost-item reports with found-item submissions across **images, descriptions, timestamps, and campus locations**, verifies ownership using a **server-side Blind Verification Vault**, and coordinates safe recovery through a **five-agent hybrid workflow**.

## Key Differentiators
- **Blind-Vault Ownership Verification**: Concealed item traits stay server-side (`item_vaults`), never exposed on public listings. Claimants are quizzed with 3 targeted questions graded per-question behind anti-injection boundaries and a conservative deterministic gate.
- **Modality-Aware Dynamic Matching + Honest Uncertainty**: Re-weights available signals (visual embeddings, structured attributes, campus zone proximity, temporal plausibility), tracks `evidenceCompleteness`, flags contradictions, and reports explicit `Supporting`, `Conflicting`, and `Missing` evidence.
- **Five-Agent Hybrid Blackboard Pipeline**:
  1. `Vision Agent` (`@google/genai` multimodal extraction + multimodal embeddings)
  2. `Context Agent` (deterministic temporal & campus-zone spatial scoring)
  3. `Matching Agent` (dynamic fusion + explainable evidence ledger)
  4. `Verification Agent` (per-question rubric grading + conservative gate + attempt limit)
  5. `Recovery Coordinator` (handover PIN issuance, dual confirmation, notifications)
- **Live Agent Activity Center**: Inspectable trace logs separating `AI`, `DETERMINISTIC`, and `FALLBACK` execution modes plus `Demo Seeded` badges.

## Google Services Used
- **Google Cloud Run** — Unified full-stack containerized deployment
- **Google Gemini API (`@google/genai`)** — Multimodal visual fingerprint extraction, multimodal embeddings, verification question generation, and semantic rubric grading (models dynamically verified against the active API key)
- **Google Cloud Firestore** — Primary document persistence (with automatic local test/dev adapter when unconfigured)
- **Google Cloud Storage** *(optional)* — Backend-proxied media storage with Firestore fallback

## Quick Start (Local)
```bash
npm install
cp .env.example .env   # Add your GEMINI_API_KEY
npm run dev            # Runs Express + TSX API on :8080
npm run dev:client     # Runs Vite UI on :5173 (in another terminal)
```

## Production Build & Tests
```bash
npm run typecheck
npm test
npm run build
npm start
```

## Deploy to Google Cloud Run (Source Deploy)
```bash
gcloud run deploy retrace-ai \
  --source . \
  --region us-central1 \
  --allow-unauthenticated \
  --set-env-vars "GEMINI_API_KEY=your_key,STORAGE_MODE=firestore"
```
