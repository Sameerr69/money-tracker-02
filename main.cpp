// ============================================================================
//  Money Expense Tracker  -  backend (C++17 + Crow)
// ============================================================================
//  What this file does, in 4 parts:
//    1. Transaction  : a tiny struct that describes one income/expense record
//    2. Storage      : load / save all records to "data.json" (our "database")
//    3. REST API     : routes the frontend calls with fetch()
//    4. Static files : serves frontend/index.html, style.css and app.js
//
//  API summary
//    GET    /api/transactions      -> list all transactions
//    POST   /api/transactions      -> add a transaction
//    PUT    /api/transactions/<id> -> edit a transaction
//    DELETE /api/transactions/<id> -> delete a transaction
//    GET    /api/summary           -> totals (income, expense, balance)
//
//  Build (see README.md for details):
//    g++ -std=c++17 main.cpp -o expense_tracker -lpthread
//  Run:
//    ./expense_tracker      then open http://localhost:8080
// ============================================================================

#include "crow_all.h"   // Crow single-header library (download it, see README)

#include <algorithm>
#include <fstream>
#include <mutex>
#include <sstream>
#include <string>
#include <vector>

// ---------------------------------------------------------------------------
// 1. DATA MODEL
// ---------------------------------------------------------------------------
struct Transaction {
    int         id = 0;
    std::string type;         // "income" or "expense"
    std::string category;     // Food, Shopping, Travel, Salary ...
    std::string description;  // free text note
    std::string date;         // "YYYY-MM-DD"
    double      amount = 0.0; // always positive; "type" decides the sign
};

// ---------------------------------------------------------------------------
// 2. STORAGE  (everything lives in memory and is mirrored to data.json)
// ---------------------------------------------------------------------------
static const std::string DATA_FILE = "data.json";
static std::vector<Transaction> g_transactions;
static int g_nextId = 1;
static std::mutex g_mutex;  // Crow handles requests on many threads -> protect data

// Convert one Transaction into a JSON object
crow::json::wvalue toJson(const Transaction& t) {
    crow::json::wvalue j;
    j["id"]          = t.id;
    j["type"]        = t.type;
    j["category"]    = t.category;
    j["description"] = t.description;
    j["date"]        = t.date;
    j["amount"]      = t.amount;
    return j;
}

// Convert the whole list into a JSON array string, e.g. [{...},{...}]
std::string listToJsonString() {
    if (g_transactions.empty()) return "[]";
    crow::json::wvalue arr;
    for (size_t i = 0; i < g_transactions.size(); ++i) {
        arr[i] = toJson(g_transactions[i]);
    }
    return arr.dump();
}

// Write the list to disk (call this after every change)
void saveToFile() {
    std::ofstream out(DATA_FILE);
    out << listToJsonString();
}

// Read the list from disk (call once at start-up)
void loadFromFile() {
    std::ifstream in(DATA_FILE);
    if (!in.is_open()) return;  // first run: no file yet

    std::stringstream buffer;
    buffer << in.rdbuf();
    auto json = crow::json::load(buffer.str());
    if (!json || json.t() != crow::json::type::List) return;

    for (const auto& item : json) {
        Transaction t;
        t.id          = static_cast<int>(item["id"].i());
        t.type        = item["type"].s();
        t.category    = item["category"].s();
        t.description = item["description"].s();
        t.date        = item["date"].s();
        t.amount      = item["amount"].d();
        g_transactions.push_back(t);
        g_nextId = std::max(g_nextId, t.id + 1);
    }
}

// Read + validate a Transaction from a request body.
// Returns false (and fills "error") when something is wrong.
bool parseTransaction(const std::string& body, Transaction& t, std::string& error) {
    auto json = crow::json::load(body);
    if (!json) { error = "Invalid JSON"; return false; }

    for (const char* key : {"type", "category", "date", "amount"}) {
        if (!json.has(key)) { error = std::string("Missing field: ") + key; return false; }
    }

    t.type     = json["type"].s();
    t.category = json["category"].s();
    t.date     = json["date"].s();
    t.amount   = json["amount"].d();
    t.description = json.has("description") ? std::string(json["description"].s()) : "";

    if (t.type != "income" && t.type != "expense") { error = "type must be income or expense"; return false; }
    if (t.amount <= 0)                              { error = "amount must be greater than 0"; return false; }
    if (t.category.empty() || t.date.empty())       { error = "category and date are required"; return false; }
    return true;
}

// Small helpers to build responses
crow::response jsonResponse(int code, const std::string& body) {
    crow::response res(code, body);
    res.set_header("Content-Type", "application/json");
    return res;
}
crow::response errorResponse(int code, const std::string& message) {
    crow::json::wvalue j;
    j["error"] = message;
    return jsonResponse(code, j.dump());
}

// Send a file from the frontend folder (HTML / CSS / JS)
crow::response sendFile(const std::string& name, const std::string& mime) {
    std::ifstream in("frontend/" + name, std::ios::binary);
    if (!in.is_open()) return crow::response(404, "File not found");
    std::stringstream buffer;
    buffer << in.rdbuf();
    crow::response res(200, buffer.str());
    res.set_header("Content-Type", mime);
    return res;
}

// ---------------------------------------------------------------------------
// 3 + 4. ROUTES
// ---------------------------------------------------------------------------
int main() {
    loadFromFile();

    crow::SimpleApp app;

    // ---- Static frontend ---------------------------------------------------
    CROW_ROUTE(app, "/")([]() { return sendFile("index.html", "text/html; charset=utf-8"); });
    CROW_ROUTE(app, "/style.css")([]() { return sendFile("style.css", "text/css; charset=utf-8"); });
    CROW_ROUTE(app, "/app.js")([]() { return sendFile("app.js", "application/javascript; charset=utf-8"); });

    // ---- READ: list all ----------------------------------------------------
    CROW_ROUTE(app, "/api/transactions").methods(crow::HTTPMethod::GET)([]() {
        std::lock_guard<std::mutex> lock(g_mutex);
        return jsonResponse(200, listToJsonString());
    });

    // ---- CREATE ------------------------------------------------------------
    CROW_ROUTE(app, "/api/transactions").methods(crow::HTTPMethod::POST)(
        [](const crow::request& req) {
            Transaction t;
            std::string error;
            if (!parseTransaction(req.body, t, error)) return errorResponse(400, error);

            std::lock_guard<std::mutex> lock(g_mutex);
            t.id = g_nextId++;
            g_transactions.push_back(t);
            saveToFile();
            return jsonResponse(201, toJson(t).dump());
        });

    // ---- UPDATE ------------------------------------------------------------
    CROW_ROUTE(app, "/api/transactions/<int>").methods(crow::HTTPMethod::PUT)(
        [](const crow::request& req, int id) {
            Transaction updated;
            std::string error;
            if (!parseTransaction(req.body, updated, error)) return errorResponse(400, error);

            std::lock_guard<std::mutex> lock(g_mutex);
            for (auto& t : g_transactions) {
                if (t.id == id) {
                    updated.id = id;
                    t = updated;
                    saveToFile();
                    return jsonResponse(200, toJson(t).dump());
                }
            }
            return errorResponse(404, "Transaction not found");
        });

    // ---- DELETE ------------------------------------------------------------
    CROW_ROUTE(app, "/api/transactions/<int>").methods(crow::HTTPMethod::DELETE)(
        [](int id) {
            std::lock_guard<std::mutex> lock(g_mutex);
            auto it = std::remove_if(g_transactions.begin(), g_transactions.end(),
                                     [id](const Transaction& t) { return t.id == id; });
            if (it == g_transactions.end()) return errorResponse(404, "Transaction not found");
            g_transactions.erase(it, g_transactions.end());
            saveToFile();
            return jsonResponse(200, "{\"success\":true}");
        });

    // ---- SUMMARY: totals ---------------------------------------------------
    CROW_ROUTE(app, "/api/summary")([]() {
        std::lock_guard<std::mutex> lock(g_mutex);
        double income = 0, expense = 0;
        for (const auto& t : g_transactions) {
            if (t.type == "income") income += t.amount;
            else                    expense += t.amount;
        }
        crow::json::wvalue j;
        j["income"]  = income;
        j["expense"] = expense;
        j["balance"] = income - expense;
        return jsonResponse(200, j.dump());
    });

    std::cout << "Expense Tracker running at http://localhost:8080\n";
    app.port(8080).multithreaded().run();
    return 0;
}
