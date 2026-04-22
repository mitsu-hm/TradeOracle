# Docker Commands

## Build image
docker build -t tradeoracle:latest .

## Run locally
docker run -p 5000:5000 tradeoracle:latest

## Run with docker-compose
docker-compose up -d

## Stop container
docker-compose down

## View logs
docker-compose logs -f app

## Build for production (multi-stage, if optimizing further)
docker build -t tradeoracle:prod --target production .

---

# Deployment: Render.com (Simple Option)

## Prerequisites
- Render.com account (free tier available)
- GitHub repo with this code

## Steps

1. Push code to GitHub (including Dockerfile, requirements.txt, docker-compose.yml)

2. Create Web Service on Render:
   - Go to https://dashboard.render.com
   - Click "New +" → "Web Service"
   - Connect GitHub repo
   - Select branch (main/master)

3. Configure service:
   - Name: stock-predictor
   - Environment: Docker
   - Region: Choose closest to users
   - Instance Type: Free or Starter ($7/mo)

4. Set environment variables:
   - FLASK_ENV: production
   - PORT: 5000 (Render assigns this automatically)

5. Click "Create Web Service"

6. Render auto-deploys on each push to main branch

7. Access at: https://tradeoracle.onrender.com

## Notes:
- Free tier: 15-minute redeploy after inactivity
- Starter tier ($7/mo): Always-on with 0.5 CPU
- Auto-redeploys on git push
- Free SSL certificate included

---

# Alternative: Railway.app (Also Simple)

1. Go to railway.app, sign up
2. Click "New Project" → "Deploy from GitHub"
3. Select repo, Railway auto-detects Dockerfile
4. Set PORT variable to 5000
5. Deploy! URL auto-generated

---

# Verify Deployment

## Test endpoint
curl https://your-deployment-url/api/trending

## Expected response
{
  "success": true,
  "stocks": [...]
}

## Health check
curl https://your-deployment-url/

---

# Local Development (NOT production)

For testing locally with Gunicorn:

gunicorn --bind 0.0.0.0:5000 --workers 4 --reload app:app

Or with docker-compose:

docker-compose up
