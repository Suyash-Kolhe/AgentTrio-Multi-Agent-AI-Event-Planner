# AgentTrio — Multi-Agent AI Event Planner

**AgentTrio** is a full-stack multi-agent AI event planning web application featuring an interactive **Three.js WebGL Wisteria Canopy Hero** (*Lilac Arbor*) and a real sequential three-agent orchestration pipeline powered by the official `@google/genai` SDK (`gemini-2.5-flash` with strict JSON `responseSchema`).

Unlike single-prompt generators, AgentTrio executes three specialized AI agents sequentially through a dedicated orchestration layer (`src/services/agentOrchestrator.ts` → Express backend `/api/agents/*`), streaming live handoff payloads and reasoning logs to the UI after every stage.

---

## Key Features

### 1. Sequential 3-Agent Orchestration Pipeline
- **Agent 1 — Mastermind (Lead Event Architect & Spatial Strategist)**
  - Evaluates event concept, guest capacity vs. venue capacity, indoor/outdoor constraints, and budget allocation across 6 categories.
  - Generates a minute-by-minute run-of-show schedule (`start_time`, `end_time`, `activity`, `owner`, `zone`) and a structured handoff payload (`required_equipment`, `catering_style`, `spatial_zones`, `key_risks`).
- **Agent 2 — OpsGuru (Logistics, Vendor & Equipment Coordinator)**
  - Ingests Mastermind's handoff payload alongside the venue's included amenities to avoid duplicate rentals.
  - Produces a dynamic line-item procurement & rental table (`item`, `category`, `quantity`, `estimated_cost`, `status`, `vendor_note`), calculates total estimated cost vs. remaining budget, and flags logistics/power/weather backup warnings.
- **Agent 3 — VibeMixer (Creative Director, Attendee Experience & Communications Lead)**
  - Synthesizes Mastermind's run-of-show and OpsGuru's confirmed setup into ready-to-publish marketing and operations collateral:
    - Multi-channel promotional copy (**Instagram / LinkedIn**, **Email Invite**, **WhatsApp / Discord Blast**) with one-click copy.
    - Curated **Atmosphere & Music Cue Sheet** synchronized with event phases.
    - Prioritized **Pre-Event Execution Checklist** (`P0 Critical`, `P1 High`, `P2 Medium`) with interactive completion toggles.

### 2. Global Venue Selector & AI City Discovery
- **24+ Pre-Loaded International Venues** across 6 global regions (*India & South Asia*, *North America*, *Europe*, *Asia-Pacific*, *Middle East*, *Latin America & Africa*) plus a customizable **Custom Venue** option.
- **Live AI City Venue Discovery (`/api/venues/discover`)**: Search any city worldwide (e.g., *Tokyo*, *Berlin*, *Pune*, *Austin*, *São Paulo*, *Nairobi*) to dynamically generate 5 real local venues with rental estimates, capacities, indoor/outdoor tags, per-plate catering estimates, regional permit requirements, and a **City Market Brief**.
- **Multi-Currency Conversion**: Instant conversion across `₹ INR`, `$ USD`, `€ EUR`, `£ GBP`, `AED`, `SGD`, and `JPY`.

### 3. Weather & Lead-Time Risk Flags
- Deterministic pre-flight risk engine (`src/utils/riskFlags.ts`) combined with Mastermind AI evaluation:
  - Cross-checks the selected **Event Date** against the venue's **Indoor/Outdoor** setting and regional climate calendar (South Asia/SE Asia monsoon months, northern winter freeze, Middle East peak summer heat, East Asia typhoon season).
  - Automatically flags **Tight Booking Lead Times** when the event date is fewer than 14 days away (`CRITICAL` under 7 days, `HIGH` under 14 days) with concrete mitigation actions.

### 4. Interactive "What-If" Pivot Simulator
- Trigger instant live re-orchestration without re-filling the form:
  - *"Rain Forecast — Move Indoors / Add Waterproof Marquee"*
  - *"Cut Total Budget by 25%"*
  - *"Guest Count Surges by +50%"*
  - *"VIP Keynote Added — Upgrade AV & Security"*
- Or enter a custom operational constraint and watch Mastermind, OpsGuru, and VibeMixer recalibrate the budget, procurement list, and communications live.

### 5. Lilac Arbor — Interactive WebGL Wisteria Canopy Hero & Glassy Backdrop
- Full-screen custom Three.js WebGL shader canopy (`src/three/LilacArborEngine.ts`) featuring procedural sprite atlases, 3D simplex curl noise wind, cursor repulsion, scroll-driven camera flight along a `CatmullRomCurve3`, particle burst on CTA hover, 2D falling petals canvas, and synthesized Web Audio ambient loop.
- Smoothly transitions into a frosted glassy background behind the Event Planning Studio so the wisteria canopy remains subtly visible while working.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide React, Motion
- **3D & Audio**: Three.js (`ShaderMaterial`, `InstancedBufferGeometry`, procedural textures), Web Audio API
- **Backend**: Node.js, Express (`server.ts` with Vite middleware in dev and static serving in production)
- **AI SDK**: `@google/genai` using structured JSON `responseSchema`

---

## Project Structure

```text
├── server.ts                         # Express API server & Gemini structured JSON endpoints
├── src/
│   ├── App.tsx                       # Main application state, view transitions & orchestration flow
│   ├── index.css                     # Tailwind CSS v4 + Lilac Arbor hero & glassy studio styles
│   ├── components/
│   │   ├── LilacArborHero.tsx        # Full-screen WebGL wisteria canopy hero & persistent backdrop
│   │   ├── EventInputPanel.tsx       # Event parameters, currency, risk pre-flight & custom constraints
│   │   ├── VenueSelector.tsx         # Global horizontal carousel, region filter & AI City Discovery
│   │   ├── AgentWarRoom.tsx          # Live 3-agent status pipeline, progress & inter-agent handoffs
│   │   ├── DeliverablesWorkspace.tsx # Tabbed Master Blueprint, Budget/Vendors, Creative Kit & Export
│   │   └── WhatIfBar.tsx             # One-click What-If scenario pivot simulator bar
│   ├── data/
│   │   └── globalVenues.ts           # 24+ curated international venues & currency exchange rates
│   ├── services/
│   │   └── agentOrchestrator.ts      # Sequential client orchestrator calling /api/agents/1 -> 2 -> 3
│   ├── three/
│   │   └── LilacArborEngine.ts       # Three.js point-cloud wisteria canopy, petals & ambient synth
│   ├── types/
│   │   └── planner.ts                # TypeScript interfaces for inputs, venues & agent schemas
│   └── utils/
│       ├── planningMath.ts           # Currency conversion, capacity validation & budget reconciliation
│       ├── riskFlags.ts              # Deterministic weather & booking lead-time risk evaluator
│       └── exportCsv.ts              # RFC 4180 CSV & Markdown blueprint exporters
```

---

## API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Health check returning active server status and model configuration |
| `POST` | `/api/venues/discover` | Discovers 5 real venues in any city worldwide + local per-plate catering & regional permit brief |
| `POST` | `/api/agents/mastermind` | Runs **Agent 1 (Mastermind)** — strategic guardrails, budget allocation & weather/lead-time risk flags |
| `POST` | `/api/agents/workhorse` | Runs **Agent 2 (Workhorse)** — itemized schedule, budget split, execution checklist & revisions |
| `POST` | `/api/agents/devils-advocate` | Runs **Agent 3 (Devil's Advocate)** — independent safety, capacity, and budget math audit |

---

## Getting Started

### 1. Prerequisites
- **Node.js** v20+
- A **Gemini API Key** from [Google AI Studio](https://aistudio.google.com/)

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Create a `.env` file in the project root (see `.env.example`):
```env
GEMINI_API_KEY=your_gemini_api_key_here
```

### 4. Run the Full-Stack Development Server
```bash
npm run dev
```
The full-stack app (Express API + Vite frontend) will start at `http://localhost:3000`.

### 5. Production Deployment (Cloud Run / Node / Vercel)
- **Node / Cloud Run / Render / Railway**:
  ```bash
  npm run build
  NODE_ENV=production npm start
  ```
- **Vercel**: Includes `/api/index.ts` and `/vercel.json` so all `/api/*` agent endpoints automatically deploy as Vercel Serverless Functions. Add `GEMINI_API_KEY` in your Vercel Project Environment Variables.

### 5. Run Unit Tests & Typecheck
```bash
npx tsx --test src/utils/riskFlags.test.ts src/utils/planningMath.test.ts src/utils/exportCsv.test.ts
npm run lint
npm run build
```
