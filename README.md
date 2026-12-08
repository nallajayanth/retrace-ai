# RETRACE AI — Every lost item has a way back

**Problem Statement**: PromptWars × NIAT_KKH — *Challenge: The Lost & Found Detective*

RETRACE AI is a global, privacy-preserving Lost & Found platform that matches lost and found items across **images, descriptions, timestamps, and global geospatial coordinates**, verifies true ownership privately through a **server-side Blind Verification Vault**, and coordinates secure recovery via a **five-agent investigation workflow**.

## Five-Agent Autonomous Investigation Pipeline
1. **`VisionAgent`** — Extracts structured visual fingerprints (`category`, `primaryColors`, `brandOrText`, `materialOrTexture`, `distinctiveFeatures`, `keywords`) and 3072-dim semantic embeddings via **Google Gemini (`@google/genai`: `gemini-3.5-flash-lite` + `gemini-embedding-2`)**, with explicit `FALLBACK` visibility when offline. Concealed ownership details are isolated server-side in `item_vaults`.
2. **`ContextAgent`** — Evaluates global WGS84 Haversine/PostGIS proximity (`distanceKm`), chronological plausibility (`found` vs `lost` timestamps), and category consistency. Geographic distance acts as a weighted evidence signal rather than a hard block so items lost in cross-city transit still match.
3. **`MatchingAgent`** — Computes modality-aware dynamic fusion across visual embeddings, attribute overlap, geospatial proximity, and temporal plausibility, emitting explicit `Supporting`, `Conflicting`, and `Missing` evidence with honest `evidenceCompleteness`.
4. **`VerificationAgent`** — Generates 3 blind-vault ownership questions without leaking private traits, grades answers per-question behind `<claimant_answer>` anti-prompt-injection boundaries, and enforces a conservative deterministic verification gate (`<= 2` attempts).
5. **`RecoveryCoordinator`** — Isolates 6-character Handover PINs in `recovery_records`, assigns neutral public meetup guidance, dispatches dual Owner/Finder notifications without exposing PINs, and closes both lost and found items as `RECOVERED` upon PIN confirmation.

## Architecture & Google Services
- **Google Gemini API (`@google/genai`)** — Multimodal item extraction, semantic embeddings (`gemini-embedding-2`), blind-vault question synthesis, and anti-injection rubric grading (`gemini-3.5-flash-lite`).
- **Supabase PostgreSQL + PostGIS** — Persistent relational + `geography(Point, 4326)` spatial storage with GIST indexes, `search_nearby_items` PostGIS RPC (`ST_DWithin`), attempt audit trail (`verification_attempts`), and Row-Level Security (RLS).
- **Supabase Storage + `sharp` EXIF Privacy** — Strips GPS/EXIF metadata before storing public copies in `retrace-public-items`; keeps untouched originals private in `retrace-private-originals` (accessible only via 60s signed URL after verified claim + PIN).
- **OpenStreetMap + Leaflet** — Interactive global pin picker, Nominatim place search & reverse geocoding proxy, dual-pin match distance visualization, and privacy-jittered public board markers.
- **Deployment Ready** — Unified single-origin Express + Vite deployment configured for **Vercel** (`vercel.json`, `api/index.ts`) and **Google Cloud Run** (`Dockerfile`).

## Security & Accessibility Highlights
- **Security**: Helmet CSP, Express rate limiting, Zod schema validation, magic-byte & MIME validation (`<= 5 MB`), `sharp` EXIF/GPS metadata removal, RLS isolation, anti-injection grading guard, and production demo-reset lock (`ALLOW_DEMO_SANDBOX_RESET=false`).
- **Accessibility**: Semantic landmarks (`<header>`, `<nav>`, `<main>`, `<footer>`), skip-to-content link, modal focus/Escape handling (`useModalA11y`), ARIA status regions, tabular numeric alignment, and WCAG AA contrast (`>= 4.5:1`).

## Local Development & Verification
```bash
npm ci
cp .env.example server/.env   # Add GEMINI_API_KEY and Supabase credentials
npm run dev                   # Runs Express + TSX API on :8080
npm run dev:client            # Runs Vite UI on :5173
```

```bash
npm run typecheck             # Client + Server + Vercel API TypeScript check
npm test                      # Unit, matching matrix, EXIF/PostGIS, security & E2E tests
npm run build                 # Production client & server bundles
```
