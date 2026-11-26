# SpendWise – Money Expense Tracker (C++17 + Crow)

```
project/
├── main.cpp            ← the whole backend (Crow REST API + JSON storage)
├── crow_all.h          ← Crow single-header library (you download this)
├── data.json           ← created automatically on first save
└── frontend/
    ├── index.html      ← page structure
    ├── style.css       ← modern dashboard styling
    └── app.js          ← talks to the API, renders cards, list & charts
```

> The `src/`, `package.json`, `vite.config.ts` files are only a web-preview wrapper that re-uses the
> `frontend/` folder. You don't need them to run the C++ project.

## 1. Install the tools (Ubuntu / Debian)
```bash
sudo apt install g++ libasio-dev
```
macOS: `brew install asio`. Windows: use MSYS2 (`pacman -S mingw-w64-x86_64-asio`) or vcpkg.

## 2. Download Crow
```bash
curl -L -o crow_all.h https://github.com/CrowCpp/Crow/releases/latest/download/crow_all.h
```

## 3. Build & run
```bash
g++ -std=c++17 main.cpp -o expense_tracker -lpthread
./expense_tracker
```
Open **http://localhost:8080**. (Run from the project folder so `frontend/` and `data.json` are found.)

## How the pieces fit together

| Step | Component | What happens |
|------|-----------|--------------|
| 1 | `Transaction` struct | One record: id, type (income/expense), category, description, date, amount |
| 2 | `loadFromFile` / `saveToFile` | Whole list is kept in a `std::vector` and mirrored to `data.json` after each change |
| 3 | `CROW_ROUTE(...)` | Each URL + HTTP method is one small lambda function |
| 4 | `std::mutex` | Crow is multithreaded, so a lock prevents two requests editing the list at once |
| 5 | `app.js` → `fetch()` | Sends/receives JSON; then re-renders totals, history and the Chart.js charts |

## REST API
| Method | URL | Purpose |
|--------|-----|---------|
| GET | `/api/transactions` | List everything |
| POST | `/api/transactions` | Add (`{type, category, amount, date, description}`) |
| PUT | `/api/transactions/<id>` | Edit |
| DELETE | `/api/transactions/<id>` | Delete |
| GET | `/api/summary` | `{income, expense, balance}` |

Quick test:
```bash
curl -X POST localhost:8080/api/transactions -H "Content-Type: application/json" \
  -d '{"type":"expense","category":"Food","amount":12.5,"date":"2025-01-15","description":"Lunch"}'
```

## Ideas to extend
- Add a budget limit per category
- Export to CSV
- Add a date-range filter
