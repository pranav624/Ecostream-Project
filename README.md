# EcoStream — MongoDB Atlas Cloud Edition

This is the same EcoStream website with real per-user accounts and MongoDB Atlas storage. Every account has its own action logs, watched videos, display name, points and achievements. Log in from any device to see the same data **after the website is deployed to a publicly reachable server**.

## 1. Create your free MongoDB Atlas database

1. Sign up at https://www.mongodb.com/cloud/atlas and create an M0 free cluster (if offered in your region).
2. In **Database Access**, create a database user with a strong password and read/write permission to the `ecostream` database.
3. In **Network Access**, allow your **current development IP**. If you later deploy, add the hosting provider's outbound IP(s) or use an appropriate secured network configuration. Avoid broad allowlisting when possible.
4. In **Clusters > Connect > Drivers > Node.js**, copy the `mongodb+srv://...` connection string.
5. Replace the username and password with your Atlas database user's credentials. URL-encode special characters in the password.

## 2. Configure in VS Code

1. Extract this ZIP and open the `EcoStream-MongoDB-Ready` folder.
2. Make a copy of `.env.example` named `.env`.
3. Paste your MongoDB Atlas URI into `MONGODB_URI` in `.env`. **Never upload or share `.env`.**
4. In the terminal run:

```powershell
npm install
npm start
```

5. Open http://localhost:3000 and create an account. Your progress is stored in Atlas.

Requires Node.js 20.6+ (Node 24 works).

## 3. Multiple devices — important

**Atlas alone does not publish your website.** `localhost:3000` works only on your development computer. To use EcoStream from anywhere, deploy this Node.js application to a Node-capable host (for example Render, Railway, or a VPS), set `MONGODB_URI` and `MONGODB_DB` as **server-side environment variables**, and use the HTTPS URL given by your host.

For a hosted instance set `NODE_ENV=production`, use HTTPS, and configure the hosting service to run `npm install` and `npm start`. Never put MongoDB credentials in browser JavaScript or commit `.env`.

## 4. Import progress from SQLite edition

1. Open your previous SQLite edition and go to **Profile > Export progress**.
2. In this MongoDB edition, register/sign in, open **Profile > Import old progress**, and select the downloaded JSON.
3. Import is only allowed into an account with no existing progress, to prevent accidental duplicates.

## APIs

- `GET /api/health` — database ping
- `GET /api/me` — current session
- `POST /api/register` — name, email, password (10+ characters)
- `POST /api/login` — email, password
- `POST /api/logout` — revoke session
- `GET /api/state` — signed-in user's progress
- `POST /api/log` — action ID
- `POST /api/watch` — video ID
- `PATCH /api/profile` — display name
- `POST /api/import` — import previous progress (empty account only)
- `POST /api/reset` — delete current account's progress

Sessions are stored in MongoDB; passwords are hashed with Node's scrypt, and session tokens are held in HttpOnly SameSite cookies. For a production/public launch, add rate limiting, email verification, password reset, account deletion, logging/monitoring, and backup/restore procedures.

## Scope

Recommendations are currently based on user activity rules, **not a paid AI API**. CO₂ values are illustrative. Watching YouTube videos requires internet. A successful server startup requires an accessible Atlas cluster and valid credentials.


## Personalized recommendations (new)
The Tracker dashboard loads `GET /api/recommendations` for the signed-in user. The server ranks up to three suggested actions and three unwatched videos using category, SDG, topic and recency signals from that user's MongoDB progress. This is an explainable content-based recommendation engine, not an LLM, and does not require an AI API key. Rankings change after logging actions or marking videos watched. No database migration is needed.
