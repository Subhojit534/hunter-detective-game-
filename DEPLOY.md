# Deployment Guide: Vercel (Frontend) + Render (Backend)

Both services deploy from **one single GitHub repository**.

---

## 0. Before Pushing to GitHub (Important!)
1. Move your real Supabase credentials **out of** `backend/.env.example` into `backend/.env` (`.gitignore` already ignores `backend/.env` and `frontend/.env.local`).
2. Put empty placeholder values back in `backend/.env.example` so no secret ever gets committed.
3. Run `backend/supabase_schema.sql` once in **Supabase Dashboard -> SQL Editor**.

---

## 1. Deploy Backend on Render
1. Go to [render.com](https://render.com/) -> **New +** -> **Blueprint** (auto-detects `render.yaml`) **OR** **Web Service** -> connect your GitHub repo.
2. Settings (auto-filled if using `render.yaml`):
   - **Root Directory:** `backend`
   - **Runtime:** Python `3.11.9` (`backend/.python-version`)
   - **Build Command:** `pip install --upgrade pip && pip install -r requirements.txt`
   - **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
   - **Health Check Path:** `/api/health`
3. Add **Environment Variables** in Render:
   - `ALLOWED_ORIGINS` = `https://<your-app>.vercel.app,http://localhost:5173` *(update after Step 2)*
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
   - Optional: `SUPABASE_JWT_SECRET`, `GROQ_API_KEY`, `ELEVENLABS_API_KEY`
4. Copy your live backend URL (e.g. `https://contradiction-hunter-api.onrender.com`).
5. Verify `https://<your-backend>.onrender.com/api/health` returns `{"status": "ok", ...}`.

---

## 2. Deploy Frontend on Vercel
1. Go to [vercel.com](https://vercel.com/) -> **Add New -> Project** -> import the **same GitHub repo**.
2. Settings:
   - **Framework Preset:** Vite
   - **Root Directory:** `frontend`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Add **Environment Variables** in Vercel (public keys only — **never** put `service_role` here!):
   - `VITE_API_BASE_URL` = `https://<your-backend>.onrender.com` *(no trailing slash)*
   - `VITE_SUPABASE_URL` = `https://<your-project>.supabase.co`
   - `VITE_SUPABASE_ANON_KEY` = `<your-anon-key>`
4. Click **Deploy**. (`frontend/vercel.json` handles SPA route rewrites automatically so refreshing `/home`, `/mission/...`, or `/analytics` never 404s.)
5. Copy your Vercel URL (e.g. `https://contradiction-hunter.vercel.app`) and paste it into Render's `ALLOWED_ORIGINS`, then redeploy Render if needed.

---

## 3. Enable Google Sign-In on Production URL
1. **Google Cloud Console -> OAuth Client:** add `https://<your-app>.vercel.app` under **Authorized JavaScript origins**.
2. **Supabase -> Authentication -> URL Configuration:**
   - **Site URL:** `https://<your-app>.vercel.app`
   - **Redirect URLs:** add `https://<your-app>.vercel.app/home` and `https://<your-app>.vercel.app/**`.

---

## 4. Keep Render Free Tier Awake (No Cold Start!)
Render free tier sleeps after ~15 minutes of inactivity.
1. Sign up free at [cron-job.org](https://cron-job.org/) or [uptimerobot.com](https://uptimerobot.com/).
2. Ping `https://<your-backend>.onrender.com/api/health` every **10 minutes**.
3. `LandingPage.tsx` also sends a silent `/api/health` wake-up ping automatically when visitors open your site.
