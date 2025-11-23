/**
V4U.ai - Backend (single-file)

Files included (this single file contains code + README comments):
- server.js (this file)

Features:
- Express REST API for a personal AI chatbox named V4U.ai
- /api/chat -> proxied chat completions through OpenAI (requires OPENAI_API_KEY)
- /api/garima -> returns structured Garima profile data (birthdate, studies, description)
- /api/vg -> returns combined Vipul & Garima data (editable by ADMIN_KEY)
- Simple admin auth via ADMIN_KEY environment variable for protected endpoints
- CORS and static file serving (so you can serve a small frontend from /public)
- Example in-memory store for "all knowledge in this world" (NOTE: impossible to store everything; the app uses OpenAI for broad knowledge and local structured data for Garima/V&G)
- .env.example (described below)
- Instructions to run, deploy to GitHub, or host on "loveable" (use their docs to deploy a Node.js app)

ENV variables (.env):
- OPENAI_API_KEY=your_openai_api_key_here
- ADMIN_KEY=a-secret-admin-key
- PORT=3000

To install:
1. Create a repo and add this file as server.js
2. Create package.json (see below) or run: npm init -y
3. Install dependencies: npm i express cors dotenv openai body-parser
4. Run: node server.js

package.json (minimal) example:
{
  "name": "v4u-backend",
  "version": "1.0.0",
  "main": "server.js",
  "scripts": {
    "start": "node server.js"
  },
  "dependencies": {
    "express": "^4.18.2",
    "cors": "^2.8.5",
    "dotenv": "^16.0.3",
    "openai": "^4.30.0",
    "body-parser": "^1.20.2"
  }
}

-- Important notes about "ALL THE KNOWLEDGE IN THIS WORLD":
It's not possible to pre-load every fact locally. This backend combines two sources:
1) Local, structured facts (Garima profile, V&G relationship data) that you control.
2) A call to an LLM (OpenAI) to answer general questions using its training + optionally the local facts injected into the system prompt as context.

You MUST supply an OPENAI_API_KEY in the environment if you want broad-knowledge answers. If you'd prefer not to use OpenAI, the /api/chat endpoint will still reply using a simple fallback responder.

-- Deployment on GitHub + Loveable
1) Push repo to GitHub with server.js and package.json
2) On Loveable, create a new Node.js site and point it to your GitHub repo (Loveable docs will guide; most hosts detect package.json and run `npm install` + `npm start`)
3) Set environment variables (OPENAI_API_KEY, ADMIN_KEY) in Loveable's dashboard

-------------------------------------------------------------
END README
-------------------------------------------------------------
*/

// server.js
require('dotenv').config();
const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const { Configuration, OpenAIApi } = require('openai');

const app = express();
app.use(cors());
app.use(bodyParser.json());
app.use(express.static('public'));

const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || 'admin-dev-key';

let openai = null;
if (process.env.OPENAI_API_KEY) {
  const configuration = new Configuration({ apiKey: process.env.OPENAI_API_KEY });
  openai = new OpenAIApi(configuration);
}

// In-memory store for Garima & V&G data. You can replace with a DB (Mongo/Postgres) later.
const garima = {
  name: 'Garima Singh',
  birthdate: '2008-01-11', // ISO-style (YYYY-MM-DD)
  studying: 'BBA Fintech at Chandigarh University',
  description: 'She is as beautiful as Palampur in winter',
  notes: 'Add more personal facts here (hobbies, favorites, photos links, etc.)'
};

const vipul = {
  name: 'Vipul Rana',
  // add Vipul's structured data here if you wish
};

const vg = {
  vipul,
  garima,
  relation: 'V & G — shared memories, projects and data',
  shared_notes: 'This section stores data related to Vipul and Garima together. Editable by admin.'
};

// Fallback simple responder when OpenAI is not configured
function simpleResponder(message) {
  // Extremely small deterministic fallback — expand as you like
  const lower = message.toLowerCase();
  if (lower.includes('garima')) return `Garima's profile: name=${garima.name}, birthdate=${garima.birthdate}, studying=${garima.studying}`;
  if (lower.includes('v&g') || lower.includes('v and g') || lower.includes('vg')) return `V&G shared notes: ${vg.shared_notes}`;
  return "I'm V4U.ai. I can answer many questions — set OPENAI_API_KEY to enable a smarter assistant.";
}

// Utility: prepare system prompt that includes the Garima/VG facts in a short, safe way
function buildSystemPrompt() {
  // Keep prompt concise to avoid exceeding context limits; include important structured facts
  const facts = `Garima: name=${garima.name}, birthdate=${garima.birthdate}, studying=${garima.studying}, description=${garima.description}.`;
  const vgFacts = `VG: ${vg.relation}. ${vg.shared_notes}`;
  const sys = `You are V4U.ai, a helpful personal assistant. Use the following facts when relevant: ${facts} ${vgFacts} Respond helpfully and respectfully. If asked for private info not provided, say you don't have that data.`;
  return sys;
}

// POST /api/chat
// body: { message: string, max_tokens?: number }
app.post('/api/chat', async (req, res) => {
  const { message, max_tokens } = req.body || {};
  if (!message || typeof message !== 'string') return res.status(400).json({ error: 'message (string) required in body' });

  // If OpenAI is configured, call it with a system prompt that includes local knowledge (Garima/VG)
  if (openai) {
    try {
      const systemPrompt = buildSystemPrompt();
      const completion = await openai.createChatCompletion({
        model: 'gpt-4o-mini', // replace with whichever model you prefer/are allowed to use
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: message }
        ],
        max_tokens: max_tokens || 500
      });

      const reply = completion.data.choices?.[0]?.message?.content || '';
      return res.json({ reply });
    } catch (err) {
      console.error('OpenAI error', err?.response?.data || err.message || err);
      return res.status(500).json({ error: 'OpenAI request failed', details: String(err) });
    }
  }

  // Fallback
  const reply = simpleResponder(message);
  return res.json({ reply });
});

// Public endpoints to read Garima and V&G data
app.get('/api/garima', (req, res) => {
  res.json({ garima });
});

app.get('/api/vg', (req, res) => {
  res.json({ vg });
});

// Admin: update Garima or V&G (protected by ADMIN_KEY header or query param)
function checkAdmin(req) {
  const key = req.header('x-admin-key') || req.query.admin_key;
  return key && key === ADMIN_KEY;
}

app.post('/api/admin/garima', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'unauthorized - provide correct ADMIN_KEY in x-admin-key header' });
  const updates = req.body || {};
  Object.assign(garima, updates);
  return res.json({ garima });
});

app.post('/api/admin/vg', (req, res) => {
  if (!checkAdmin(req)) return res.status(401).json({ error: 'unauthorized - provide correct ADMIN_KEY in x-admin-key header' });
  const updates = req.body || {};
  Object.assign(vg, updates);
  return res.json({ vg });
});

// Healthcheck
app.get('/api/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

// Start
app.listen(PORT, () => {
  console.log(`V4U.ai backend running on port ${PORT} — OpenAI configured: ${openai ? 'yes' : 'no'}`);
});

/*
Optional improvements you may want to add later:
- Persist Garima/VG data in MongoDB or another DB; include endpoints to upload images and store URLs.
- Add user authentication (JWT or OAuth) if you want multiple users.
- Add rate-limiting and logging (express-rate-limit, morgan)
- Add a frontend (React) in /public that talks to /api/chat via fetch
- Sanitize and validate inputs carefully before passing to LLM
- If you want the assistant to "always know everything about Garima", add more structured fields (photos, social links, timeline events) and include in system prompt when relevant
*/
