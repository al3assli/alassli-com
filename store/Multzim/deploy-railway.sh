#!/usr/bin/env bash
# Quick Railway Deployment for alassli-platform
# Usage: ./deploy-railway.sh

set -euo pipefail

echo "🚀 alassli-platform — Railway Quick Deploy"
echo "=========================================="

# Check requirements
command -v railway >/dev/null 2>&1 || { echo "❌ Railway CLI not found. Install: npm i -g @railway/cli"; exit 1; }
command -v openssl >/dev/null 2>&1 || { echo "❌ openssl not found"; exit 1; }

# Check we're in the right directory
if [[ ! -f "package.json" ]] || [[ ! -f "src/server.js" ]]; then
    echo "❌ Run from store/Multzim directory"
    exit 1
fi

echo "✅ Pre-flight checks passed"

# Generate secure keys if not in env
if [[ -z "${MASTER_KEY:-}" ]]; then
    export MASTER_KEY=$(openssl rand -base64 48)
    echo "🔐 Generated MASTER_KEY"
fi

if [[ -z "${PAYMENT_WEBHOOK_SECRET:-}" ]]; then
    export PAYMENT_WEBHOOK_SECRET=$(openssl rand -base64 32)
    echo "🔐 Generated PAYMENT_WEBHOOK_SECRET"
fi

# Run tests
echo "🧪 Running tests..."
npm test

# Check syntax
echo "🔍 Checking syntax..."
npm run check

echo ""
echo "📋 Ready for Railway deployment!"
echo ""
echo "Next steps:"
echo "1. railway login          # If not logged in"
echo "2. railway init           # Create/select project"
echo "3. railway up             # Deploy"
echo ""
echo "Then set these environment variables in Railway dashboard:"
echo "  SUPABASE_URL=${SUPABASE_URL:-https://tbyxujrmzvkzpcxvbffp.supabase.co}"
echo "  SUPABASE_ANON_KEY=<your-anon-key>"
echo "  SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>"
echo "  MASTER_KEY=${MASTER_KEY}"
echo "  PAYMENT_WEBHOOK_SECRET=${PAYMENT_WEBHOOK_SECRET}"
echo "  APP_URL=https://<your-app>.up.railway.app"
echo ""
echo "After deploy, initialize encryption keys:"
echo "  railway run node -e \"import { initializeDefaultKeys } from './src/crypto/encryption.js'; import { createClient } from '@supabase/supabase-js'; const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY); await initializeDefaultKeys(db, process.env.MASTER_KEY); console.log('Keys initialized');\""
echo ""
echo "🌐 Your API will be at: https://<your-app>.up.railway.app"
echo "   Health check: /health"
echo "   Admin API: /api/v1/admin/*"
echo "   Dashboard: /admin/"