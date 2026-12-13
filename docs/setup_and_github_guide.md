# Complete setup and GitHub upload guide

This guide takes you from a fresh copy of the project to a published GitHub
repository and a live dashboard. Commands are for **Windows + PowerShell** in
VS Code. The project folder is:

```
C:\Users\Lenovo\OneDrive\Dokumen\AI Projects\finance-performance-dashboard
```

Everything below assumes you open VS Code on that folder, not on the parent
`AI Projects` folder.

---

## 0. Prerequisites

Install these once and verify in VS Code's integrated terminal:

```powershell
node --version     # v25.8.2 or any recent Node 18+
python --version   # 3.11.7 works; 3.10+ required
git --version      # 2.56.1 works
code --version     # VS Code 1.150 works
```

- Node is only needed to **regenerate** the dataset. The website itself has no
  dependencies and runs in any browser.
- Python uses only the standard library (`sqlite3`); no `pip install` required.
- Git identity is already configured on this machine:

```powershell
git config --global user.name    # Kunal Thakar
git config --global user.email   # kunalthakar2085@gmail.com
```

On a different machine, set it first:

```powershell
git config --global user.name "Your Name"
git config --global user.email "you@example.com"
```

---

## 1. Open the project in VS Code

1. Launch VS Code.
2. **File → Open Folder…**
3. Select `C:\Users\Lenovo\OneDrive\Dokumen\AI Projects\finance-performance-dashboard` → **Select Folder**.
4. If prompted **"Do you trust the authors of the files in this folder?"**, choose **Yes**.
5. If prompted to install recommended extensions, accept. Otherwise open
   **Extensions** (`Ctrl+Shift+X`), search `@recommended`, and install them.

You should see: `web`, `sql`, `dax`, `powerbi`, `data`, `scripts`, `docs`,
`.github`, `.vscode`, `README.md`.

---

## 2. Run the dashboard

### Option A — VS Code task (recommended)

1. `Ctrl+Shift+P` → type **Tasks: Run Task** → Enter.
2. Select **Serve dashboard (port 8765)**.
3. Open <http://localhost:8765> in your browser, or run the task
   **Open dashboard in browser** which opens it for you.
4. To stop the server, click its terminal and press `Ctrl+C`.

The terminal should show:

```
Serving HTTP on 127.0.0.1 port 8765 (http://127.0.0.1:8765/) ...
```

### Option B — plain terminal

```powershell
cd "C:\Users\Lenovo\OneDrive\Dokumen\AI Projects\finance-performance-dashboard"
python -m http.server 8765 --bind 127.0.0.1 --directory web
```

Then browse to <http://localhost:8765>.

### Option C — no server at all

Double-click `web/index.html`. It works from `file://` because the data is
loaded through `<script src="data/finance.js"></script>` rather than `fetch`.

### Option D — Live Server extension

Right-click `web/index.html` → **Open with Live Server**.

**What you should see:** six KPI cards (Revenue $59.7M, Total expenses $46.5M,
Gross margin 70.5%, Operating margin 22.2%, Net profit $10.3M, Rule of 40
47.2), four charts, a region league table, a KPI scorecard, three insights and
a monthly P&L table. Try the header filters: L12M/YTD/FY25/FY24/All, region,
segment, Actual/Budget, and the sun/moon theme toggle.

---

## 3. Run the SQL layer

In the VS Code terminal at the project root:

```powershell
python scripts/build_db.py       # creates data/finance.db
python scripts/run_queries.py    # prints all 15 business queries
python scripts/run_queries.py --full   # every row, no truncation
```

`build_db.py` applies `01_schema.sql`, `02_seed.sql` and `03_views.sql`, then
prints validation totals. Expected:

```
OK: 8,400 facts, 35 months, 0 orphans
```

`run_queries.py` prints sections `Q1 … Q15`, ending with:

```
Executed 15 statements from 04_analytics_queries.sql.
```

Q15 is the data-quality gate (0 duplicate keys, 0 orphan facts, 245 target
rows). You can also run any query from `sql/04_analytics_queries.sql` in the
SQLite Viewer extension by right-clicking `data/finance.db`.

If `python` is not recognised, use `py -3` and update the `command` values in
`.vscode/tasks.json` accordingly.

---

## 4. Power BI (optional but included)

1. Open Power BI Desktop.
2. **Get data → Text/CSV** for the eight files in `data/exports/`.
3. Follow [`powerbi/model_guide.md`](../powerbi/model_guide.md):
   set column types, add calculated columns, build the relationships, mark
   `dim_date` as the date table, paste `dax/measures.dax`, apply
   `powerbi/theme.json`.
4. Validate against L12M revenue of **$59,717,832** and operating margin
   **22.2%**.

---

## 5. Regenerate the data (when you change the story)

The generator is the single source of truth for SQL, CSV and web data:

```powershell
node scripts/generate_data.mjs
python scripts/build_db.py
python scripts/run_queries.py
```

The seed uses a fixed RNG, so rerunning without edits produces identical
numbers. Refresh Power BI after regeneration.

---

## 6. All VS Code tasks

`Ctrl+Shift+P` → **Tasks: Run Task**:

| Task | Command |
| --- | --- |
| Generate dataset (Node) | `node scripts/generate_data.mjs` |
| Build SQLite warehouse | `python scripts/build_db.py` |
| Run analytics queries | `python scripts/run_queries.py` |
| Serve dashboard (port 8765) | `python -m http.server 8765 --bind 127.0.0.1 --directory web` |
| Open dashboard in browser | `Start-Process http://localhost:8765` |
| Rebuild everything | Generation → build → queries, in order |

---

## 7. Upload to GitHub

**Status: already published.** The repo lives at
<https://github.com/kunal216r/finance-performance-dashboard> and the live
dashboard is at <https://kunal216r.github.io/finance-performance-dashboard/>.
`origin` is configured, `main` tracks `origin/main`, and GitHub Pages is set to
**GitHub Actions**. Steps 1–3 below are kept for reference and for when you
publish a fresh copy elsewhere.

The folder is a git repository on branch `main` with commits:

```
2de4ad2 Add GitHub Pages deployment workflow
2170751 Northwind Cloud financial performance dashboard
```

Check the current wiring:

```powershell
git remote -v     # prints nothing on a fresh copy
git branch        # * main
git log --oneline
git status        # clean working tree
```

### Step 1 — create the empty repository on GitHub

1. Go to **https://github.com/new** while signed in.
2. Repository name: `finance-performance-dashboard` (or any name you like).
3. Description (optional): `Financial performance dashboard — SQL, Power BI/DAX and vanilla JS`.
4. Choose **Public** if you want GitHub Pages to work for free.
5. **Do not** tick "Add a README", ".gitignore" or a license — the local repo
   already has them.
6. Click **Create repository**.
7. Copy the HTTPS URL shown, e.g.
   `https://github.com/kunalthakar2085/finance-performance-dashboard.git`.

### Step 2 — connect and push

In the VS Code terminal at the project root:

```powershell
git remote add origin https://github.com/<your-username>/<repo-name>.git
git push -u origin main
```

`-u` sets `origin/main` as the upstream, so future pushes are just `git push`.

Verify:

```powershell
git remote -v
git status -sb      # should show ## main...origin/main
```

GitHub may open a browser window for sign-in through Git Credential Manager.
Complete it and the push continues. If it asks for a password, use a Personal
Access Token with `repo` scope instead of your account password.

### Step 3 — enable the live dashboard (GitHub Pages)

1. On GitHub, open the repo → **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Go to the **Actions** tab; the `Deploy dashboard to GitHub Pages` workflow
   should run automatically from the push. If it doesn't, click **Run workflow**.
4. When it finishes, the deployment summary shows your URL:
   `https://<your-username>.github.io/<repo-name>/`.

The workflow file is `.github/workflows/deploy-pages.yml`. It uploads the
`web/` folder as a static site on every push to `main`; no build step needed.

### Step 4 — verify the published site

Open the Pages URL and confirm the same six KPI cards appear. If you see a 404:

- confirm the Pages source is **GitHub Actions** (not "Deploy from a branch"),
- check the Actions tab for a failed workflow,
- confirm the repository is public (or you have a paid plan for private Pages),
- wait a minute and hard-refresh the browser.

---

## 8. Everyday workflow after the first push

```powershell
git status                       # see what changed
git add .                        # stage everything
git commit -m "Describe the change"
git push                         # push to origin/main
```

Useful checks:

```powershell
git log --oneline -5             # recent commits
git diff                         # unstaged changes
git status -sb                   # branch + upstream state
```

If you also work from a second machine or edit on GitHub.com, pull first:

```powershell
git pull
```

---

## 9. GitHub CLI alternative (optional)

`gh` is not installed here. To install and publish without the web UI:

```powershell
winget install --id GitHub.cli
gh auth login
gh repo create finance-performance-dashboard --public --source . --remote origin --push
```

Use `--private` instead of `--public` for a private repository. If the repo
already exists, skip `gh repo create` and just use `git push`.

---

## 10. Troubleshooting

| Problem | Cause | Fix |
| --- | --- | --- |
| `python` not recognised | Python not on PATH | Use `py -3`, or install Python from python.org and tick "Add to PATH" |
| Port 8765 already in use | Another server is running | Use another port: `python -m http.server 8766 --directory web`, then open `http://localhost:8766` |
| `fatal: remote origin already exists` | Remote was added before | `git remote set-url origin https://github.com/<user>/<repo>.git` |
| `! [rejected] main -> main (non-fast-forward)` | Remote has commits you don't have | `git pull --rebase origin main`, then `git push` |
| Push asks for credentials | Git Credential Manager needs sign-in | Sign in via the browser window; if asked for a password, use a Personal Access Token |
| CRLF warnings on `git add` | Windows line endings | Harmless. Optionally add `.gitattributes` with `* text=auto eol=lf` |
| `data/finance.db` missing after clone | It is generated, not committed | Run `python scripts/build_db.py` |
| Power BI measures blank | Date table not marked or columns missing | Follow [`powerbi/model_guide.md`](../powerbi/model_guide.md) §3–4 |
| Pages 404 | Source not set to GitHub Actions, or workflow failed | Check Settings → Pages and the Actions tab |
| Files appear to sync oddly | Repo lives inside OneDrive | Consider moving the folder outside OneDrive, or pause OneDrive sync for it |

---

## 11. Quick reference

```powershell
# Start dashboard
python -m http.server 8765 --bind 127.0.0.1 --directory web

# Rebuild everything
node scripts/generate_data.mjs
python scripts/build_db.py
python scripts/run_queries.py

# Publish / update GitHub
git remote add origin https://github.com/<user>/<repo>.git   # once
git push -u origin main                                      # once
git add . && git commit -m "message" && git push             # ongoing
```

Related docs: [README](../README.md) · [KPI definitions](kpi_definitions.md) ·
[Power BI model guide](../powerbi/model_guide.md).
