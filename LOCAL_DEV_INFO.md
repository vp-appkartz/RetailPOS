# Local Development Information

## App URLs
* **Frontend Application:** [http://localhost:3001](http://localhost:3001)
* **Backend API:** [http://localhost:3002](http://localhost:3002)

## Local Database Connection (MySQL)
* **Host:** `localhost`
* **Port:** `3306`
* **Username:** `root`
* **Password:** `Saiom3122`
* **Database Name:** `invoice_portal`

## How to Run the Application

### Option 1: Run Both Together (Recommended)
You can start both the frontend and backend servers together from the project root using the provided bash script:

```bash
./start.sh
```

### Option 2: Run Separately
If you want to view the specific logs or run them in separate terminal tabs:

**Run the Backend:**
```bash
cd backend
npm run dev
```

**Run the Frontend:**
```bash
cd frontend
npm run dev
```
*(Note: If you are actively developing inside the new `frontend-nextjs` folder, use `cd frontend-nextjs` instead).*
