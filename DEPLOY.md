# Deploying IntegrityFlow (Render + Vercel) & Panel Fallback Plan

This guide deploys:
- **Backend (`server/`)** on **Render** (free Node.js web service — supports Socket.io WebSockets & `/side-camera/` HTTPS)
- **Dashboard (`dashboard/`)** on **Vercel** (free static React/Vite hosting)
- **Candidate App (`candidate-app/`)** stays on the student's Windows laptop and points to your Render URL via `SERVER_URL`.

---

## 1. Deploy Backend (`server/`) on Render (~3 minutes)

1. Push your latest code to GitHub.
2. Go to [https://dashboard.render.com](https://dashboard.render.com) -> **New +** -> **Web Service** -> connect `RaoUmair55/BS_FYP-Project`.
3. Configure:
   - **Root Directory:** `server`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** `Free`
   - **Health Check Path:** `/health`
4. Add **Environment Variables** (copy values from your local `server/.env`):
   - `NODE_ENV` = `production`
   - `MONGODB_URI` = *(your MongoDB Atlas URI — ensure Atlas Network Access allows `0.0.0.0/0`)*
   - `JWT_SECRET` = *(your secret)*
   - `SESSION_TOKEN_SECRET` = *(32+ char random secret)*
   - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD`
   - `REQUIRE_EMAIL_VERIFICATION` = `false` *(or `true` if SMTP is configured)*
   - `PUBLIC_URL` = `https://<your-render-service>.onrender.com` *(set after Render gives you the URL)*
   - `DASHBOARD_URL` = `https://<your-vercel-app>.vercel.app` *(you can also comma-separate `https://<your-vercel-app>.vercel.app,http://localhost:5173` during testing)*
   - `GOOGLE_CLIENT_ID` = *(optional — if using Google Sign-In, also add your Vercel URL to Authorized JavaScript Origins in Google Cloud Console)*
5. Click **Deploy Web Service**. Verify `https://<your-render-service>.onrender.com/health` returns `{"status":"ok","db":"connected"}`.

---

## 2. Deploy Dashboard (`dashboard/`) on Vercel (~2 minutes)

1. Go to [https://vercel.com/new](https://vercel.com/new) -> import `RaoUmair55/BS_FYP-Project`.
2. Configure:
   - **Root Directory:** `dashboard`
   - **Framework Preset:** `Vite` (auto-detected)
   - `dashboard/vercel.json` is already included so SPA routes (`/login`, `/reset-password`, `/verify-email`) never 404.
3. Add **Environment Variable**:
   - `VITE_API_URL` = `https://<your-render-service>.onrender.com` *(no trailing slash)*
4. Click **Deploy**.
5. Copy your new `https://<your-app>.vercel.app` URL into Render's `DASHBOARD_URL` env var and click **Save Changes** (auto-restarts Render).

---

## 3. Connect Candidate App to Cloud Backend

In `candidate-app/.env`, set:
```dotenv
SERVER_URL=https://<your-render-service>.onrender.com
```
Restart the Candidate App (`npm --prefix candidate-app/electron start`). Side-camera QR codes will now automatically use your Render HTTPS URL — **no Cloudflare tunnel needed!**

---

## 4. FYP Panel Defense Fallback Plan (If Cloud Fails or Sleeps)

> **Tip before your viva:** Open `https://<your-render-service>.onrender.com/health` 2 minutes before presenting so Render's free tier is already awake.

If Wi-Fi drops, Render sleeps, or anything goes wrong during the panel:

1. **Instant Local Fallback (1 command):**
   ```powershell
   .\scripts\panel-fallback.ps1
   ```
   This resets `candidate-app/.env` back to `http://localhost:5000`, starts your local backend on `:5000`, and starts your local Dashboard on `http://localhost:5173`.
2. **Local Fallback + Real-Phone Side Camera (1 command):**
   ```powershell
   .\scripts\panel-fallback.ps1 -WithTunnel
   ```
   Starts local backend + Dashboard + your local `cloudflared.exe` HTTPS tunnel for the phone side camera.
3. **Git Rollback Point:**
   A clean git tag (`pre-cloud-deploy`) is created before deployment changes so you can inspect or restore at any time.
