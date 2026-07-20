#!/usr/bin/env bash
set -e

echo ""
echo "════════════════════════════════════════════════════════"
echo "  InvoiceHub — Multi-Tenant Invoice Portal"
echo "════════════════════════════════════════════════════════"
echo ""

# Check MySQL
if ! command -v mysql >/dev/null 2>&1; then
  echo "⚠️  MySQL not found. Please install MySQL and ensure it is running."
  echo "   macOS: brew install mysql && brew services start mysql"
  exit 1
fi

DB_USER="${DB_USER:-root}"
DB_PASSWORD="${DB_PASSWORD:-Saiom3122}"
DB_NAME="invoice_portal"

echo "📦 Setting up database '$DB_NAME'..."
mysql -u"$DB_USER" -p"$DB_PASSWORD" < backend/src/db/schema.sql 2>/dev/null && echo "   ✅ Schema applied" || {
  echo "   ⚠️  Could not apply schema automatically."
  echo "   Run manually: mysql -u$DB_USER -p < backend/src/db/schema.sql"
}

echo ""
echo "🚀 Starting backend (http://localhost:3002) ..."
(cd backend && npm run dev) &
BACKEND_PID=$!

echo "🎨 Starting Next.js frontend (http://localhost:3001) ..."
(cd frontend-nextjs && npm run dev) &
NEXTJS_PID=$!

echo ""
echo "════════════════════════════════════════════════════════"
echo "  ✅ All services are starting up!"
echo "   Next.js Frontend: http://localhost:3001"
echo "   Backend API: http://localhost:3002"
echo "════════════════════════════════════════════════════════"
echo ""
echo "  Press Ctrl+C to stop all servers"
echo ""

# Wait for all
trap "kill $BACKEND_PID $NEXTJS_PID 2>/dev/null" INT TERM
wait $BACKEND_PID $NEXTJS_PID
