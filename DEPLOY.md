# Going live, step by step

Everything here is done in a web browser on your Mac, except the optional last part (which
needs the Terminal). Budget about 30 minutes. You'll end with the app on your iPad's home screen,
signed in, with Jojo's and Parker's lessons in it.

---

## Part A — Supabase: the database and your login (≈10 min)

1. Go to **https://supabase.com** → **Start your project** → sign up (GitHub or email).
2. **New project**. Name it `lesson-planner`. Set a database password (save it in your
   password manager — you rarely need it, but don't lose it). Region: pick the one closest to
   you. Click **Create new project** and wait a minute for it to spin up.
3. In the left sidebar click **SQL Editor** → **New query**.
4. Open the file `supabase/setup_all.sql` from this repo (on GitHub: browse to it, click
   **Raw**, select all, copy). Paste it into the query box and click **Run**. You should see
   "Success. No rows returned". That created every table and security rule at once.
5. Left sidebar → **Authentication** → **Users** → **Add user** → **Create new user**. Enter
   the email and a password you'll sign in with. Tick **Auto Confirm User**. Click **Create user**.
   Then **Sign In / Providers**, on the same page: switch off **Allow new users to sign up** and
   save. Yours is the only account the app needs.
6. Left sidebar → **Project Settings** (gear) → **API**. Keep this tab open — you need two
   values from it in Part B:
   - **Project URL** (looks like `https://abcdefgh.supabase.co`)
   - **anon public** key (the long string under *Project API keys*)

## Part B — Vercel: hosting the app (≈10 min)

1. Go to **https://vercel.com** → **Sign Up** → **Continue with GitHub** (use the GitHub
   account that owns this repo).
2. **Add New…** → **Project** → find **Chess-Private-Student-Planner** → **Import**.
   (If Vercel asks to install its GitHub app, allow it for this repo.)
3. On the configure screen:
   - **Framework Preset**: Vite (it should detect this).
   - **Build Command**: `npm run build` · **Output Directory**: `dist` (defaults are fine).
   - Open **Environment Variables** and add two:
     - `VITE_SUPABASE_URL` → the Project URL from Part A step 6
     - `VITE_SUPABASE_ANON_KEY` → the anon public key from Part A step 6
4. Click **Deploy**. About a minute later you get a URL like
   `https://chess-private-student-planner.vercel.app`. Open it and sign in with the user from
   Part A step 5.

   > If the deployment built from the wrong branch (the page looks like the old app), go to
   > the project's **Settings → Git → Production Branch** and set it to
   > `claude/friendly-ritchie-hw1zrk`, then **Deployments → ⋯ → Redeploy**.

## Part C — Import Jojo's and Parker's lessons (≈5 min)

Jojo's file looks the student up by name, so:

1. In the app, add a student named exactly: `Joseph "Jojo" Liu` (straight double quotes).
2. Back in Supabase → **SQL Editor** → **New query**. Paste the contents of
   `supabase/seed_jojo_lessons_1_10.sql` (GitHub → **Raw** → select all → copy) and **Run** —
   once only; running twice duplicates the lessons. Nothing needs editing: with one login
   account the script uses it automatically.
3. New query again, paste `supabase/seed_parker_downing.sql`, **Run** once. This creates
   Parker and his two lessons.
4. Reload the app. Jojo has Lessons 1–10, Parker has 1–2. A few positions show an
   *answer doesn't replay* flag — open each, re-record the answer on the board, done.

## Part D — Put it on the iPad and iPhone (≈2 min)

1. Open the Vercel URL in **Safari** (it must be Safari for this step).
2. Tap the **Share** button → **Add to Home Screen** → **Add**.
3. Launch it from the home screen. It runs full-screen, keeps the screen awake in lesson views,
   and opens lessons you've already looked at even without Wi-Fi.

## Part E — Optional: the AI helpers (≈10 min, needs Terminal)

This turns on *Read a board from an image* and *Draft with AI*. Skip it for now if you like —
nothing else depends on it.

1. Get an API key: **https://console.anthropic.com** → sign up → **API Keys** → **Create Key**.
   Copy it (starts with `sk-ant-`). Add a few dollars of credit under **Billing**; a board read
   costs about 1–2¢.
2. On the Mac, open **Terminal** (Spotlight → type "Terminal"). Paste these lines one at a time:

   ```bash
   # Homebrew, if you don't have it yet (it will ask for your Mac password):
   /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

   brew install supabase/tap/supabase
   cd ~/Desktop
   git clone https://github.com/GinoLorca/Chess-Private-Student-Planner.git
   cd Chess-Private-Student-Planner
   git checkout claude/friendly-ritchie-hw1zrk

   supabase login                    # opens a browser tab; approve it
   supabase link --project-ref XXXX  # XXXX = the part before .supabase.co in your Project URL
   supabase secrets set ANTHROPIC_API_KEY=sk-ant-PASTE-YOUR-KEY-HERE
   supabase functions deploy chess-ai
   ```

3. In the app, open any lesson → **Quick add** → **Read a board from an image** and try a
   Chessable screenshot. If the function isn't deployed, the button tells you so instead of
   failing silently.

---

## When the app gets an update

Vercel redeploys on every push, so the app itself updates by itself. To see which build you are
running, open **Settings → About**: it shows the commit, with **Check for updates** and **Reload**
buttons for a copy that seems behind. During a live lesson nothing reloads, on your side or the
student's; the update comes once the lesson is over. When an update adds a
database change there is a new file in `supabase/migrations/`, numbered after the ones you've
run. Paste it into **SQL Editor → New query** and **Run**, once. Every migration file is safe to
re-run, so if you're not sure which you've done, run each new file on its own again (the app's
notice for a missing update has a **Copy the SQL** button). Don't re-run `supabase/setup_all.sql` on
a database that's already set up: it's for a brand-new one, and its first part stops on the
policies that already exist.

| Migration | Adds |
|---|---|
| `0004_lesson_flow.sql` | lesson status (planned / in progress / taught) and saved lesson templates |
| `0005_skins.sql` | the chosen skin (Folder or a Chess Arcade skin) |
| `0006_puzzle_done.sql` | the done flag on positions, for the annotation queue |
| `0007_student_logo.sql` | a school logo on each student folder |
| `0008_student_uscf.sql` | a USCF ID on each student, for the live rating on the folder |
| `0009_schedule.sql` | the weekly schedule, its reminders, and each student's address and door codes |
| `0010_student_rate.sql` | each student's hourly rate, for lesson fees and the Schedule's week and month totals |
| `0011_lesson_payments.sql` | which lessons were paid, for the paid markers and the ledger's paid / owed |
| `0012_codes_and_coverage.sql` | further door and bathroom codes, and the red / yellow / green dot on positions and lessons |
| `0013_coach_notes.sql` | your own notes on each position (My notes) |
| `0014_teach_and_levels.sql` | the Teach folders, and the Beginner / Intermediate levels De-Construct makes |
| `0015_venues.sql` | places and codes that belong to no student (a café bathroom, a school office): the Schedule's *Other places* |
| `0016_slot_dates.sql` | a first and last week for each regular lesson, so changing or removing one that has run keeps its past weeks (and what's owed for them) as they were |
| `0017_zoom_link.sql` | your Zoom link in Settings, and the look-up that lets the page of a lesson's link find it |

Before `0016`, open the app once on every device (iPhone, iPad, Mac) after the new version is
deployed: each reloads itself onto it. Until `0016` runs, the new version doesn't change or remove
a regular lesson that has run (the Schedule says so); an older copy still open somewhere would not
know a lesson can end.

After `0014`, redeploy the AI helper once (`supabase functions deploy chess-ai`, as in the AI
section above) so *Send to Teach* can rewrite a position's wording; until then the rewrite is
worked out on the device and the sheet says so.

---

## The schedule and Apple Reminders

The Schedule (calendar button on the Students page) needs `0009_schedule.sql` run once in the
Supabase SQL Editor. Until then the Schedule page says so and has a **Copy the SQL** button.

Reminders reach Apple Reminders one of two ways, chosen in **Settings → Apple Reminders**:

- **The share sheet** (no set-up): *Add to Reminders* opens it; pick Reminders. The reminder
  arrives with its text; set a due date in Reminders if you want an alert.
- **A shortcut** (5 minutes, once, per device): build "Add Lesson Reminder" in the Shortcuts
  app as Settings describes, then switch it on there. *Add to Reminders* then runs it and the
  reminder arrives with its due date already set.

A cancellation's reminder is due the morning of the lesson that's off; a moved or one-off
lesson's is due an hour before it starts.

---

## USCF ratings on the folders

A student's USCF ID (⋯ on the folder → **USCF ID…**) puts their live rating on the folder and
a Player tracker on their folder page. The app asks its own function at `/api/uscf`, which reads
the US Chess ratings API (the service behind ratings.uschess.org): the member's ratings, their
rated events with the rating before and after, and each event's score from its standings.
Nothing to configure. That API is public but unofficial, so US Chess may change it without
notice; if it stops answering, the function falls back to the old member pages.

Tap **USCF ?** on a folder to see why a lookup failed. The message names each route and what
it said.

**Optional backup route: a scraping service.** If the message says the ratings API turned the
request away ("bot check"), a scraping service gets through (≈5 min, once):

1. Sign up for **ScrapingBee** (scrapingbee.com) or **ScraperAPI** (scraperapi.com). Their free
   allowance covers a couple of students, since the app caches each lookup for hours.
2. Copy your API key from its dashboard.
3. In Vercel: your project → **Settings → Environment Variables** → add `USCF_FETCH_URL` with
   the key pasted in and `{url}` left exactly as written. **Production** is enough.
   - ScrapingBee: `https://app.scrapingbee.com/api/v1/?api_key=YOUR_KEY&render_js=true&premium_proxy=true&url={url}`
   - ScraperAPI: `https://api.scraperapi.com/?api_key=YOUR_KEY&render=true&premium=true&url={url}`
4. **Deployments → ⋯ on the latest → Redeploy**, then pull down to refresh in the app.

The service is only used when the direct route fails, and ratings API calls go through it
without page rendering, which costs fewer credits.

---

## Letting an agent add lessons (the connector)

The app serves its own connector at **`https://<your-app>.vercel.app/api/mcp`**. It's an MCP
server (the standard agents use for tools) and also answers plain JSON, so any agent that can
call a URL can use it. Nothing to deploy or configure: it's part of the app and uses the same
Supabase settings Vercel already has.

**Sign-in: an API key for the agent (≈3 min, once).** The agent gets a key, not your password.
The key stands for your login, which lives only in Vercel's environment settings:

1. Make up a long random key. In Terminal, `openssl rand -hex 32` prints one; or use any
   password generator, 40+ characters.
2. In Vercel: your project → **Settings → Environment Variables**. Add three, for all
   environments:
   - `MCP_API_KEY` = the key you just made
   - `MCP_USER_EMAIL` = your planner login email
   - `MCP_USER_PASSWORD` = your planner password
3. **Deployments → ⋯ on the latest → Redeploy**, so the function picks them up.
4. Paste the key into the agent's credential store. It sends `Authorization: Bearer <key>`.

The connector then signs into Supabase as you, under the same row security as the app, so
it can only see your students. Nothing is stored server-side beyond those settings. To cut
the agent off, change `MCP_API_KEY` and redeploy. (Your own login also works, as HTTP Basic
auth, for a quick test from a terminal.)

**Giving it to the agent.** Add it as a tool server / custom MCP connector with:

- URL: `https://<your-app>.vercel.app/api/mcp`
- Auth: Bearer token = the key

If the agent can't do MCP, tell it to POST JSON to the same URL with the same header:

```bash
curl https://<your-app>.vercel.app/api/mcp \
  -H 'Authorization: Bearer <key>' -H 'Content-Type: application/json' \
  -d '{"tool":"create_lesson","args":{"student_id":"<id>","positions":[
        {"fen":"6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1","answer":"Rd8#","note":"Back rank.","source_url":"https://lichess.org/study/..."}
      ]}}'
```

A GET on the URL says whether the key is configured yet.

**The tools.** `list_students` (ids and names), `list_lessons(student_id)` (each lesson with
positions done / total and its link), `create_lesson(student_id, positions, title?)` (makes
Lesson N and returns its link and the annotate link), `add_positions(lesson_id, positions)`,
`get_position(position)` (now with the position's De-Construct `levels`), `set_levels`, two
for Teach, and two for the schedule:

- `set_levels(position, beginner?, intermediate?, keep_line?)`: De-Construct a position from
  outside the app. Each level is a position as `create_lesson` takes it (fen, answer, notes),
  made by taking pieces off the position itself; `null` removes one. By default it holds a level
  to *Keep the whole line*, as the app does: `checks` says when a piece moved, the other side is
  to move, the answer leaves the recorded one (or stops short of it without a mate), or the side
  defending gets a way out of a check it didn't have (*after d4+, White can get out of the check
  with Qg2*). `keep_line: false` checks the first move only.

- `list_teach_folders` and `create_teach_folder(name)`: the Teach folders (lessons for anyone,
  apart from the students; the first, Teach, is made if there are none). A folder's id goes in
  `create_lesson` and `list_lessons` as `student_id`, so an agent can pull puzzles from your
  Lichess into Teach to break down later. A brief: *"Use the lesson planner connector. Every
  Sunday, take my Lichess puzzles from the week that I got wrong and put them in a new lesson in
  the Teach folder called Misses, worded about the position only."*

- `get_position(position)`: one position as the coach sees it, given its id or any link to it
  from the app (a share link `…/#/p/<id>`, a position page, a lesson view with `?p=<id>`): whose
  move it is, the question, the answer with real move numbers, who plays each move and its
  note, the note (explanation), your own notes (`my_notes`), arrows and marked squares by pen
  name, the student and lesson,
  and links to open and edit it. `checks` lists anything that looks wrong, such as an answer
  that no longer replays or a question naming the other side as to move. For reviewing a
  position from a link, by an agent or a Claude Code session given the key.

- `next_lesson(travel_minutes?, buffer_minutes?, within_days?, timezone?)`: the next lesson that
  is on (cancelled and moved-away ones skipped): the student, when it starts (ISO time with the
  UTC offset, and minutes from now), the address with an Apple Maps directions link, the door
  and bathroom codes, what changed this week, a lesson already under way, and `say`, one
  sentence ready to speak. Given `travel_minutes` (from wherever the coach is to the address)
  it adds `leave_by`, `minutes_until_leave` and `should_leave_now`. `buffer_minutes` (default 10)
  is how early to arrive.
- `get_schedule(date?, days?, timezone?)`: every lesson for a day or a run of days, each marked
  `on`, `cancelled` or `moved_away`, with the same times and place details.

Times are the coach's local times in `COACH_TIMEZONE` (a Vercel environment variable, an IANA
name such as `America/New_York`, which is also the default); an agent can pass `timezone`
instead. For the times to mean anything, fill in each student's regular lesson and their
address on the Schedule page.

A brief for a travel nudge: *"Use the lesson planner connector. When I ask, and every 15
minutes from two hours before my next lesson, get my current location, work out the travel
time from there to `place.address` of `next_lesson` (by the way I'm travelling), and call
`next_lesson` again with `travel_minutes` set to it. When `should_leave_now` is true, or
`minutes_until_leave` is 10 or less, tell me to get moving and read me its `say` line (it has
the address and door code). If `lesson` is null there's nothing to go to. Never send me to a
lesson whose status isn't `on`."*

**A position** is `{ fen, setup_moves?, source_url?, label?, question?, note?, answer?,
move_notes?, move_marks?, arrows?, highlights? }`. Only `fen` is required; the placement alone is fine.
`answer` is the line as moves ("Rf8 Bxh4 b4", move numbers optional), checked against the
position, so an impossible line is rejected instead of saved. It starts with the move the
student should find, for the side to move. For an exercise that punishes a mistake (a
course's "30...Bxf4? 31.Rf1!"), the mistake goes in `setup_moves` ("Bxf4"): it's played first
and the student, now the other side, answers it; an answer whose first move is marked `?` is
rejected with that advice. `move_notes` is one short comment per move of that line,
shown under the move as you step through it in Coach view. `move_marks` is, per move of the
line too, `{ symbol?, arrows?, highlights? }` (or `null`): its symbol (`!!`, `!`, `!?`, `?!`,
`?`, `??`; the first move can't be `?` or `??`) and what's drawn on the position after it, shown
as the answer is stepped there. A symbol typed on a move of `answer` ("Rf1!") is kept too, and
`get_position` reads each move's back as `symbol`, `arrows` and `highlights`. `arrows` are
`{ from: "d1", to: "d8", color? }` and `highlights` are `{ square: "g8", color? }`, drawn on
the starting position and shown once the answer is revealed; colours are the app's four pens,
`green` (default), `red`, `blue`, `yellow`, or the rest of the Sequential colours, `orange`,
`purple`, `pink`, `light-blue`, `brown`, `black`. For positions taken from a course (Chessable, a
Lichess study, a book): `fen` is the starting FEN, `answer` the move line, `source_url` the
course link, and `note` carries the course's own comment on the move, so the author's
explanation arrives with the position instead of being retyped. Puzzles with no text of their
own (Lichess, chess.com) get a note the agent writes itself. With everything filled, a lesson
is ready to teach from Coach view or Present with no preparation. Whatever the agent leaves
blank you finish in the workbench: the lesson shows **Annotate · n** until every position is
saved.

**If the agent drives the app in a browser instead**, it can use the same New lesson sheet
you do. Each row takes a FEN, and moves typed after the FEN on the same line ("… w KQ - 0 8
8. O-O dxc4 9. Bxc4") become the answer line automatically.

A brief for the agent: *"Use the lesson planner connector. Call list_students to find the
student, then create_lesson with the FENs I give you. I may teach the lesson with no
preparation, straight from Coach view, so every position must teach itself. Fill each one
completely: the answer line with a short move_note on every move; a question in plain coaching
words; a note; a short label; the source link; one to four arrows (the key move, the threat,
the plan; green for the idea, red for the threat, blue for a plan, yellow for a key square);
and one to three highlighted squares (the weak square, the hanging piece, the target). When a
position comes from a course, read the course's comment or annotation on that move and put it
in the note, quoted or closely paraphrased, then add two to four sentences on why the answer
works and what the alternatives lose. When the source has no text of its own, such as a Lichess
or chess.com puzzle, write the note yourself. Reply with the lesson link."* With every field
filled, the workbench is a review pass: open each position, check it, tap Save, done.

Opening `https://<your-app>.vercel.app/api/mcp` in a browser shows the same information.

---

## Paid lessons into a private file (optional)

The app can keep a copy of your paid lessons in a small file in a private GitHub repository of
yours, for another app of yours to read. A moment after you mark a lesson paid (or tap to undo),
and whenever the app starts, the server rewrites the file. Until it's set up, nothing happens.

**Set up (≈3 min, once):**

1. On GitHub: **Settings → Developer settings → Personal access tokens → Fine-grained tokens →
   Generate new token**. **Repository access**: *Only select repositories* → the private
   repository. **Permissions → Repository permissions → Contents**: *Read and write*. Pick an
   expiration you're happy with, then **Generate token** and copy it.
2. In Vercel: your project → **Settings → Environment Variables**. Add, for **Production**:
   - `PAYMENTS_EXPORT_TOKEN` = the token you just copied
   - `PAYMENTS_EXPORT_REPO` = the repository, as `owner/name`
   - optionally `PAYMENTS_EXPORT_PATH` = where the file goes (`income/lessons.json` unless set)
3. **Deployments → ⋯ on the latest → Redeploy**, then open the app (or mark a lesson paid). The
   file appears within seconds.

**What the file holds:** for each lesson marked paid in the last 400 days, when you marked it
paid, the fee recorded then and the lesson's date; for each student, the first name (the
nickname, if the name has one in quotes). No address, code, note or full name. A lesson you un-mark leaves the file. The file
remembers which login it belongs to, so no other account can replace it. When the token
expires, the file simply stops updating: make a new token and replace `PAYMENTS_EXPORT_TOKEN`.

---

**Stuck anywhere?** Tell Claude which step and paste what the screen says.
