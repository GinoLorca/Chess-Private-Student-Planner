# Coach's Notebook

A private lesson planner for chess coaching, built for the lesson table: an iPad in the coach's
hand, a student across a real board. Students live in folders; each has lesson plans, notes, game
reviews and invoices. A lesson plan is themed sections of positions, each with a board, arrows
and highlights, a quiz prompt, the answer line and the coach's explanation.

- **New lesson = the FENs.** The + button asks for the positions and nothing else: one row per
  FEN (or Lichess / Chess.com link) with an optional source link, + for another row, and a
  multi-line paste splits into rows. Moves after a FEN on the same line become the answer. Create lesson makes Lesson N and opens the workbench.
- **Annotate workbench** — one position at a time with the rest queued beside it: play the
  answer on the board, right-drag arrows, write the question and the note, *Save, done* stamps
  it and brings up the next. The folder shows *Annotate · n* until the queue is empty, and
  *+ FENs* on any section appends more.
- **Marks on every move** — on the editor's Answer tab, step to any move of the answer (tap it
  in the list, or Back / Next) and draw on that position: right-drag an arrow and right-click a
  square on a Mac, or rest a finger then drag on the iPad (or *Draw* for the pens). Each move
  keeps its own, separate from the starting position's, and gets a symbol from the row under
  the board: `!!` `!` `!?` `?!` `?` `??`. They show as the answer is stepped there in Coach view,
  Present and the position page, and in Learn once it's solved or shown (never while the student
  is solving): the move's arrow, the coach's marks, and the symbol as a badge on the move's
  square, the way Lichess Study shows it. Whatever's drawn while teaching (Coach view, Present,
  the position page, at the start or mid-line) is a sketch, never saved into the puzzle: arrows
  to keep are drawn in the editor or Annotate. A left click (or a tap) on the board clears the
  marks: in the editor and the workbench every mark on the position shown, as on the Arrows tab;
  in Coach view, Present and on the position page the whole sketch, every time (after hiding and
  showing the answer, stepping away and back, anything), while the marks prepared in the editor
  stay. The clearing click does only that; the next one is the board's. The
  symbols are on the sheet too; Send to Teach, De-Construct and *Start the puzzle here* keep a
  move's marks, a Lichess study's PGN brings its arrows, squares and `!`/`$1` symbols per move,
  and a typed line takes them as well (`f5!! Qxf5 d6!`). A typed line that starts with the move
  that led to the position (`1. d4 f5 …`) says so and offers the line without it.
- **Your order** — *Reorder* above a section's cards (or ⋯ → *Reorder positions*) turns them into
  a list: drag a row by its handle, or tap ↑ / ↓, then *Done* (*Cancel* leaves it as it was).
  Right-click or hold a card for *Move up*, *Move down*, *Move to top* or *Move to bottom* in one
  go. The numbers, Coach view, Present, Learn, the clicker, the sheet, and anything recycled or
  sent to Teach follow the order, kept on every device.
- Sections, theme blocks and agenda items stay optional; *Duplicate as next lesson* and
  *Save shape as template* live in the lesson's ⋯ menu.
- **Quick add** turns a Lichess puzzle / study / game link, a Chess.com game link, a FEN, PGN, a
  Lichess puzzle theme, or a photo/screenshot of any board into a position in one step.
- **Editor** — set up the position by tapping, draw arrows, play out the answer, engine-check it.
  The label follows the first answer move, the quiz prompt has a smart default from the section
  theme (or a tap-to-pick alternative), explanation starters are one tap, and *Done, add another*
  chains straight into the next Quick add.
- **Coach view** — set-up piece list, quiz prompt, answer stepper with auto-drawn arrows, notes.
- **Live lesson (Zoom)** — *Go live* in Coach view makes one link to paste in the Zoom chat. The
  student opens it (no account, nothing to install) and you're both at the same chessboard:
  either of you moves the pieces and draws, and the other sees it at once. The answer and your
  notes stay on your device. See *Live lessons over Zoom* below.
- **Group lesson (Zoom)** — the same board for up to eight children, on one link. *Ask for a move*,
  and each of them plays one on a board of their own, with a reason if they like; only you see the
  moves come in. Then you go from child to child: their move comes up on every board, and they get
  the pieces to explain it. See *Group lessons over Zoom* below.
- **Present** — the student's side: quiz first, answer on reveal.
- **Learn** — solve it yourself: the board is live and nothing is given away. A right move is
  accepted and the other side replies; a wrong one bounces back. Solved (or *Show me the
  answer*), then *Show explanation* reveals the line, arrows and notes. A tally for the
  session sits in the top bar.
- **Recycle** — right-click (or hold) a lesson where lessons are listed (a student's or a Teach
  folder's lesson plans, the Teach page) or ⋯ inside it → *Recycle for another student…* copies
  the whole lesson, its sections and every position with all its annotations, as that student's
  next lesson; a note says which lesson it became, with *Open it*. The same menu opens the
  lesson, duplicates it as the folder's next lesson, or deletes it. One position at a time: right-click or
  hold its card → *Recycle to another lesson…*, then pick the folder (this one, another
  student's, or from Teach another Teach folder; private folders stay out), the lesson (the
  newest not yet taught to start with, or a new one, named after the position's section) and,
  when it has more than one, the section. It's a copy with everything (answer, comments, each
  move's marks and symbols, arrows, explanation, levels, source); its dot starts over at red and
  the original stays put. The last place used comes back at the top as *Again*, so a run of
  positions goes in one tap each. A student's position whose notes name that student says so,
  with *Edit the copy* in the note that follows (Send to Teach is the way to take the name out
  for anyone). Works the same in Teach, which is how a Teach position reaches a student.
- **Clicker** — in Coach view and Present, a Bluetooth presentation clicker (Page Down / Page
  Up, or the arrow keys and space) walks the whole lesson: reveal, each answer move, then the
  next position; the back button reverses it; Escape returns to the folder. `]` and `[` jump a
  whole position, and so does a sideways swipe anywhere on the screen, as in Photos. In a live
  lesson it walks the moves played on the shared board instead, never the answer's next one, and
  asks *Press again for #4* before it changes the position, since the student's changes too.
- **The eye** — on the position page and in every lesson view, an eye button hides the
  answer, explanation and move notes in one tap (say, when a student leans over), leaving the
  quiz alone on the board. A long press on either clicker button does the same (the app takes
  the F5 / Shift+F5 most clickers send for it, or a genuinely held key); so do B, period and H,
  or a spare clicker button taught in Settings → Clicker.
- **USCF rating on the folder** — ⋯ on a folder → *USCF ID…*; the app looks the member's
  current rating up (through its own `/api/uscf` function, since the USCF site blocks browsers)
  and shows it on the folder front, refreshed every few hours and kept for offline.
- **Schedule** — the calendar button on the Students page. Set each student's regular day and
  time once and every week fills itself in, Monday to Sunday. Right-click or press and hold a
  lesson to cancel or reschedule it for that week only (a tap opens its details): the week shows it struck through, or a dashed gap where it
  was and the lesson marked where it went, and a day that picks up a second lesson says so.
  One-off lessons (make-ups) too. Each student's lesson address, front door code and bathroom
  code (and which bathroom) sit on the lesson and below the week. Tap an address to copy it
  for a transit app, or Transit, Walk or Drive for the route and ETA in Apple Maps (or Google Maps).
  Codes that aren't a student's (a café bathroom, a library, a school office) go under **Other
  places**, first among the addresses and door codes: the key button at the top of the Schedule
  goes straight there, and **Add a place** (or **+ → A place and its codes**) takes a name and the
  same address and codes as a student's. They never show among the students, on lessons or in
  invoices, and like the rest they're on the device for a basement with no signal (added,
  changed or deleted offline, they sync later). Needs `0015_venues.sql`.
- **Earnings** — each student's hourly rate (the rate tag on their card on the Schedule) puts
  a fee on every lesson, and a ledger under the week totals the week and the month: lessons and
  hours, a bar split by student, what's already earned and what's to come, and what
  cancellations would have been. Mark each lesson paid (its sheet, or right-click / hold): a
  taught lesson not yet paid shows its fee in amber, and the ledger adds paid and owed, and who
  owes what. Hide it all per device in Settings → Schedule (or the eye on
  the ledger).
- **Owed** — a card at the top of the Schedule totals every lesson that's over and not marked
  paid, this week's and earlier weeks' alike, so a lesson a parent forgot stays owed week after
  week until it's marked paid. Tap it (or the ledger's "owed" figure) for the list: each
  student's full name, then each unpaid lesson's day, time and amount, oldest first, with
  **Mark paid** on each and **Mark all paid** for a student; a slip is undone with a second tap.
  Counting starts at the week of the first lesson ever marked paid (at most a year back), and a
  regular lesson never before the day it was added (or the first of its lessons marked paid,
  if that's earlier); lessons are priced at the student's rate now. Past weeks keep the day,
  time, length and student a regular lesson had then, and the week, the ledger and Owed always
  agree: changing a regular lesson that has run (its day, time, length or student) ends it and
  starts a new one from the week the change takes effect, so the lessons already taught keep
  their day, time, length and student (needs `0016_slot_dates.sql`). The change takes effect
  this week if this week's lesson hasn't begun (and wasn't cancelled or moved) and the new time
  is still ahead, otherwise next week; a cancellation, move or paid tick set ahead goes to the
  new day of its week, and its reminder is rewritten to match. The form says all this, with the
  dates, as it's filled in. Removing a regular lesson ends it after its last week: its past
  weeks stay on the schedule, in the ledger and on Owed (the confirm says how much is still
  owed), and a lesson moved earlier and already taught stays too; giving it to another student
  starts their regular lesson from that week, and the first student's lessons up to then stay
  theirs, paid or owed. Either way, what was set for the weeks after goes, and a paid tick for
  a lesson that won't happen is removed (the form names it, to settle with the family). A new
  regular lesson starts with its first lesson still ahead, so nothing is owed for weeks before
  it; the Regular week shows "from Mon, Dec 28" until then. An ended regular lesson is kept as
  history: the database refuses any change to it out loud, and refuses the one-off copies of its
  lessons an older copy of the app makes before removing or handing over a lesson (known by their
  ids), so nothing is owed twice. (Update the app on every device before running `0016`; see
  DEPLOY.md.) A
  device that hadn't heard of the change has its late cancellations, paid ticks and unticks moved
  to the new lesson, and the reminders of what's set ahead are rewritten to match, even ones made
  offline. Handing a
  lesson to a student who has the same one starting in a later week is refused, with the reason
  (remove that one first). The card shows only
  the total (names are a tap away), hides with the same eye, and works offline like the paid
  ticks.
- **Reminders** — cancelling or moving a lesson writes a reminder in the app (the Schedule's
  Reminders card, and a count on the calendar button). *Add to Reminders* sends it to Apple
  Reminders through the share sheet, or through a shortcut that fills in the due date too
  (Settings → Apple Reminders).
- **Analysis board** — *Analyze* on a position (and in Coach view) opens it on Repertoire Lab's
  analysis board, carried over as it is there: its board in the theme's colours, Stockfish 16 on
  the device (the evaluation bar, three lines and their arrows), the Lichess opening explorer,
  a move list that keeps variations, the pens, and its keyboard (←/→, X to flip; Chess
  Arcade's engine keys: 1 / 2 / 3 switch the best / 2nd / 3rd best arrow, E hides the
  suggested moves while the engine and the evaluation bar keep going, with *Show* in the engine
  card for a finger, L turns the engine on and off; Shift+1/2/3 jumps into a side line, 9 back
  to the main line). The gear menu shows each key and has *Hide suggested moves*; the arrows
  and the hiding are remembered on the device. The engine downloads once (about 40 MB) and then works
  offline. None of the lesson's own arrows come with the position.
- **Teach** — the Teach button on the Students page: lessons for anyone, kept apart from the
  students (never on the Schedule, in the student folders or among the private folders). Its
  folders hold lessons exactly like a student's, so Present, Coach view, Learn and the sheet
  are the same; make a folder for a theme, or one prepared for a private student and then
  *Recycle* the lesson into their folder. Positions come in three ways: **Teach**, next to
  *Analyze* on any student's position (and in Coach view, the editor, the Library and a
  lesson's menus, for one position or the whole lesson), copies it with the student taken out:
  its wording is rewritten to talk about the position only (White, Black, the pieces and the
  moves, never a name, "you" or "he"), every change shown and editable before it's saved,
  links to the student's own games left behind and its dot starting over; the student's
  original is never touched. **Import** on the Teach page pastes PGN or FEN, or opens a `.pgn`
  or a `.zip` of them. And an agent (Muse) can fill it through the connector's
  `list_teach_folders`, `create_teach_folder` and `create_lesson`.
- **De-Construct** — on any position (the card on the position page, the top bar on a wide
  screen, Coach view): the same idea taught in three steps. **Beginner** is the idea with the
  fewest pieces, **Intermediate** puts some back, **Advanced** is the position itself. *Suggest*
  has Stockfish (on the device, offline too) take pieces off, furthest from the action first,
  keeping a change only when the answer's first move still works as well and is still the move
  (the kings, the pieces that move in the answer and the pieces it takes always stay). With
  *Keep the whole line* (the default) Stockfish's line must also still be your recorded one,
  and the side defending may not gain a way out of a check it didn't have (a queen blocking
  once a pawn is gone); *Keep the first move* takes more off and lets the rest change. Then it
  looks at both again, deeper, and marks each *Checked* or *Check it*. A few seconds to under a
  minute. Tactics strip down well; quiet positional moves need most of their pieces, so expect
  less off those. What's left stands on the same squares at every level, and *Show the core*
  rings the Beginner's pieces on the harder boards. Edit any level in the usual editor: it
  opens on the set-up board (tap a tray piece then a square to add it, drag a piece off the
  board to take it off), with a *Put back* chip for every piece the position has and the level
  doesn't, and the level's answer kept as far as it still plays (and growing back as pieces
  return). Or build them by hand. *Present* and *Learn* on the De-Construct page run Beginner →
  Intermediate → Advanced, the pieces each level adds settling onto the board. The levels
  live on the position (lessons don't fill with copies) and come along to Teach. They're saved
  as soon as they're made or changed: the De-Construct page says *Saved with this position*,
  with *Present the three* and *Learn the three*. An agent can write them too (`set_levels`).
- **Level ▾** — once a position is broken down, a *Level* dropdown sits beside whose move it is,
  on the position page and in Coach view, Present and Learn. Pick **Beginner**, **Intermediate**
  or **Advanced** (the position itself) and that level is shown in place: its board, question,
  answer, explanation and arrows, while *Next* / *Previous* and the clicker still go from
  position to position. The pick is remembered per position on the device, so a position comes
  back at the level it was left at (Advanced until you pick one), and the lesson card says it:
  *3 levels · Beginner*, with that board as the thumbnail. *Edit* on the position page edits the
  level shown. The menu also has *Run all three* (Beginner → Advanced, then back to where you
  were) and *Edit levels…* (the De-Construct page). Drawing on a level is a sketch, as in a
  run; switching levels never changes the position.
- **Capture Calculator** — Repertoire Lab's calculator (the same rules and words; Chess Arcade
  has it too), on the position page, in Coach view and in Present: the button under the board
  (Coach view and Present: in the row above it), or **V**. It starts from whatever the board
  shows (the puzzle's start, any move of the answer, a side line) and takes the board over:
  play moves for both sides, and its card keeps a running material count: each move with what
  it took ("takes a rook +5"), the balance ("White +2") on a two-sided bar, who took what, and
  whether the trades are finished ("Not finished: Black can take back on e5." / "Trades
  finished. White comes out ahead by 2."). Stockfish's view sits beside the count, and where
  the two part ways the card says so ("White is up 2 in material, but Black has the better
  position."), which is the lesson when a capture doesn't work. *Hide the count* (remembered
  on the device) hides the numbers and the engine so the student works it out first. The
  arrow keys and the clicker step through its moves; *Done* or Esc puts the puzzle back as it
  was. Nothing is saved, and what's drawn while it's on is a sketch. Not in Learn.
- **Student link** — on the position page and in Coach view: a short link for a student with
  no account to solve that one puzzle by themselves (at the level shown) on their own device
  while you watch; for a lesson together at one board, see *Live lesson* above. It's in your look
  (theme, board colours, a built-in piece set). Your Watch page shows their board live: each
  move, each wrong try, the piece they pick up with its moves dotted, and *Solved*; what you
  draw there (right-drag, right-click, click to clear) shows on theirs. Keep the Watch page
  open: their page gets the puzzle from it. Anything that goes wrong on their page is reported
  on yours. Nothing is stored (Supabase Realtime broadcast). *Full screen* on the position
  page, the student's page and the Watch page.
- **Arrow colors** — Settings → Arrow colors picks how the arrows and highlights you draw are
  coloured, per device, the same three profiles as Chess Arcade. **Default** is the pen as
  always: green, or the one whose key you hold (Z, R, F, C). **Sequential** gives each arrow on a
  position the next colour, no key needed (green, yellow, blue, red, orange, purple, pink, light
  blue, brown, black, then green again). **Strategic** colours by side, following the line arrow
  by arrow: White's moves green, Black's blue, White's captures red, Black's captures yellow. In
  both, a highlight takes the colour of the arrow before it, taking an arrow off recolours the
  ones after it, and a held pen key still picks a colour by hand. A lesson's saved arrows keep
  the colours they were drawn in, whatever a device is set to later. With a profile on, a label
  by the board (*Arrows: Sequential*) says what the colours mean and tapping it moves to the next
  profile; arrows and highlights get a thin outline so every colour reads on both squares. The
  editor's Arrows tab and the analysis board have an *Auto* pen for the profile.
- **Schedule for agents** — the connector's `next_lesson` and `get_schedule` tools give an agent
  (Muse's Hugo) the next lesson that's on, its start time with the time zone, the address and
  door codes, and, given the travel time from where the coach is, when to leave. See DEPLOY.md.
- **Player tracker and Rated Games** — inside the folder, the ratings, event count and score
  sit at the top; the first file, *Rated Games*, opens in place to list every rated event
  with the points taken, the rating change, and a button to the event on ratings.uschess.org.
- **Lesson sheet** — the whole lesson in document form, printable to PDF.
- **School logos and colours** — a student's folder can carry their school badge (⋯ on the
  folder → *School logo…*: a built-in badge with its school colour in one tap, or any picture
  from the iPad) and a deep school colour such as navy or black; the folder, tabs, stamp and
  Rolodex card switch to light ink on their own.
- **Position library and links** — every position across every student in one searchable
  page (Library, from the Students screen), each with *Copy link* and *Present*. A link opens the
  position in Present mode on its own: no student name, no lesson number, no other positions to
  swipe to, so a class never learns whose lesson it came from. It survives the position moving
  between lessons. *Copy link* is also
  on every index card, the position page, the workbench and the lesson's ⋯ menu (*Copy links to
  all positions*). Paste a link into the ICN Chess Club Planner's *Puzzle / exercise links* row
  with a label, and the class lesson opens it straight at the board.
- **Works without a connection.** While online, everything is pulled onto the device: every
  student's lessons and folders, the schedule, reminders, addresses and door and bathroom codes,
  rates and payments, USCF ratings and the player tracker, and the library. It's kept in the
  device's IndexedDB storage, so the app opens with no signal at all (on a plane, underground,
  in a dead Wi-Fi room). Anything changed offline (a cancel or a move, a paid tick, a code, a
  stamp, a note, a position's red / yellow / green dot, an edit to a position) shows at once and
  waits in a queue, shown in a bar at the top; the schedule's changes, the dots and the edits are
  saved on the device too, so they still send if the app was closed in between. A save that
  can't reach the server stays queued rather than being lost, and one the server refuses (a
  lapsed sign-in, say) says so in a strip at the top instead of looking saved. Maps and directions
  need a connection; copying an address doesn't. Sign-in survives offline, the display fonts are
  cached, and a new version of the app installs itself on the next launch (never during a live
  lesson).
- Installable PWA, light and dark.

## Live lessons over Zoom

One chessboard on two screens. In Coach view, on the position you want to start with, press **Go
live**, then **Copy Mia's link**, and paste it in the Zoom chat. The light at the top goes from
*Waiting for Mia* to *Mia's here* (there's a sound too), and you're at the same board. Each student
has one link, the same every lesson, and it only works while you're live. In a Teach folder, *Go
live* asks who with.

**One link for Zoom too.** Save your Zoom meeting's link once in **Settings** (paste the link, or the
whole invitation), and a lesson's link leads to both. It opens with **Join on Zoom**, also before you're
live, and the page it was pressed on is the board when Mia comes back to it. For you:

- **Go live**, then **Open Zoom** in the sheet that comes up: let them in, say hello, come back, **To
  the board**. Under those two are the links for whoever has no board: one for the Zoom chat, which
  goes straight to the board, and one to send to a parent.
- Before the lesson, **Lesson link** in a student's folder and **Group link** in Teach have a message
  for the parents, ready to send. You don't have to be live for it.
- The parents' link stays the same when you change the meeting in Settings. A page that's open already
  has the new one a minute later.
- Under the board a small **Zoom** button leads Mia back to the call.

Everyone who ever had a lesson's link can find the meeting with it, so leave Zoom's waiting room on.
On a phone it's Zoom or the board, not both side by side; on an iPad or a computer they fit next to
each other. Without a saved link the button and *Join on Zoom* aren't there, and you paste the
lesson's link in the Zoom chat as above.

**Two boards.** The tab above the board says which one you're looking at, and **Shared / Just me**
in the top bar switches between them.

- *Mia sees this* (green; *Mia's board* while they aren't looking) is the shared board. Either of you plays any legal move, for either side.
  The card with it steps back and forward, goes to any move played (tap it), and plays the answer's
  next move when you say so (*Play 2. Ke5 for Mia*). *Undo* takes back whatever was done last, *Start
  over* clears the board. **Next** and **Previous** take Mia along.
- *Only you see this* (amber) is your own, for looking at the answer: tapping one of its moves or a
  move named in the explanation, the Capture Calculator and Analyze all bring you here, while Mia
  keeps the shared board. *Back to Mia's board* goes back; *Show Mia up to 2. Ke5* or *Send #5 to
  Mia* puts what you're looking at on theirs.

**Drawing.** Yours come in your own colours, Mia's in blue, and each of you clears only your own.
They belong to the move they were drawn on, so stepping back brings them back. With a mouse the right
button draws; with a finger press **Draw arrows** first (or rest on a square, then drag), and *Done
drawing* to move pieces again. *Show my prepared arrows* puts up the ones from the editor.

**More**, above the board, has Mia's link, the theme (it changes on both screens), which colour Mia
plays (their board turns to face it), your own board's flip, the Capture Calculator, Analyze, Send to
Teach and De-Construct. You can go anywhere else in the app during a lesson: a strip across the top
leads back to the board. If you edit the position meanwhile, Mia keeps it as it was until you press
*Send it to Mia*.

**When something drops.** Your device holds the board and keeps sending the whole of it, so a reload,
a sleeping phone or lost Wi-Fi on either side puts itself right. The light says what's going on:
*Mia's in another app*, *Lost Mia*, *Reconnecting…*, *You're offline*. Moves Mia plays while their
connection is down, or while you're in Zoom, arrive when it's back, even if their phone shut the page
down in between: opened again, it has the board as they left it. Both screens stay on. The lesson runs on one of your
devices at a time; another one offers **Take over**, and Mia keeps the same link and board. A new
version of the app waits until the lesson is over, on both sides.

**What the student's device gets**: the board, its moves and drawings, their colour and your theme.
Never the answer, your notes, the position's or the lesson's name, or the student's. Nothing is stored on a
server (Supabase Realtime broadcast). Whoever has the link can join that student's board while you're
live, so give it only to them. Don't share your screen in Zoom as well: yours shows the answer. Your
Zoom link, if you saved one, is in your settings in the database. The page asks for it by the lesson's
code (`lesson_zoom`, migration 0017) and never takes it from what's said in the lesson, where anyone
with the link could send the children somewhere else.

In the code: `src/lib/live` (`host.ts` and `guest.ts` are the two sides, `protocol.ts` the messages,
`wire.ts` the connection, `session.ts` the coach's lesson, `visit.ts` the student's page, `zoom.ts`
when that page shows the way to Zoom), `src/lib/zoomLink.ts` (what counts as a Zoom link),
`src/components/live`, `src/pages/LiveStudentPage.tsx`. `npm test` plays hundreds of random lessons
over a connection that loses, delays and repeats messages (`RUNS=1000 npm test` for more).

## Group lessons over Zoom

The same shared board for up to eight children, on one link. It starts from a lesson in a Teach
folder: **Go live**, then *A group (one link for everyone)*, then **Copy the group's link**, and paste
it in the Zoom chat. Each child types a first name once; the next time their device knows it, and one
tap is enough. The sheet with the link stays open while they come in (*Here so far: Mia, Leo, Zoe*);
**To the board** when you're ready. It's the same link for every group lesson, and it only works while
you're live. With your Zoom link saved (above) it opens Zoom first: the child types the name, presses
**Join on Zoom**, and is on your card once they're back at the board. (Until then not at all, or as
*in another app* if you were live already.)

**Teaching** goes as in a lesson with one student: what you play and draw is on every board at once.
The children only watch, until you ask for a move or tap a name on the group's card. That child then
has the pieces, for everyone to see, until you tap the name again or go on.

**A question** goes by the big button on the group's card. It's always the next step:

1. **Ask for a move.** The shared board stands still, and each child plays one move on a board of
   their own, taps a reason or writes a few words, and presses *Send my move*. Only you see them come
   in, one line for each child, with a ✓ on the recorded answer. They can change their move until
   time is up. An arrow you draw meanwhile is a hint for everyone.
2. **Time's up · 3 of 5 are in.** What counts is the move on a child's board, sent or not.
3. **Leo's move: Qf3**, then the next child's, and so on. Their move is played on every board, and
   they have the pieces to show why. For another order tap a name, also that of a child without a
   move: they get the position and the pieces. Each question starts with another child.
4. **Show the answer: 1. Nxf7.** It's played for everyone, with a star for those who found it. No
   page says who had it, or how many.

*Ask again* is the same question once more, with everyone's move still there to keep or change; *Ask
from here* is a new one from the board as it stands. The clicker and the arrow keys end the question
(pressed twice while someone is missing) and go from child to child. They never ask a question or
show the answer: those two are a tap on the screen.

While a question is open you can look at the answer or another position: **Just me**, Next, Previous
and the dots are then your own look, and the question goes on. *Send #5 to the group* ends it.

**When something drops.** A child who loses the connection, reloads the page, goes to Zoom or taps the
link in the chat once more comes back to the same line, with their move still there and nothing to
type. Nobody waits for them: after a minute at most they aren't counted any more. A move played
without internet arrives when it's back. When it's your own connection that drops, their lines turn
grey and the count stays as it was. Your own device can reload in the middle of a question, or another
one can **take over**: the moves come in again by themselves. Someone who joins late needs the link
again: tap the light, copy, paste.

**What is sent and kept.** Names, moves and words are on your device until you press End, and nowhere
on a server. Each child's own first name stays on their device for the next lesson, and their own move
until this one is over. The other children read a first name and a move only when you go to that child,
never what they wrote and never who is missing.

**Good to know.**

- What a child sends also reaches the other children's devices, because everyone is on the same line.
  Their pages throw it away unseen, but someone who knows a browser's developer tools could look.
- Whoever has the link can join while you're live, a child from another group too. You see the name
  they type. Give it only to your groups, and don't put it anywhere public.
- Don't share your screen in Zoom as well: yours shows the answer and everyone's moves.
- Supabase's free plan allows two million messages a month. An hour with six children takes up to
  60,000 of them, with eight up to 80,000. So four hours a week come to about half of the two million
  with six children, and to 70 percent with eight.
- To try it by yourself, open the link in your own browser and type a name. Each tab, or each window
  beside the app's, is a child.

In the code: on top of what a lesson with one student has, `group.ts` has the rules of a question,
`words.ts` and `coachWords.ts` what each side reads, `GroupCard.tsx` the coach's card and
`GroupLesson.tsx` the child's page. Why it is the way it is:
`docs/2026-12-25-group-lessons-plan.md`. To rehearse it: `docs/2026-12-25-group-rehearsal.md`.

## Stack

- React 19 + TypeScript + Vite, Tailwind CSS 4, Framer Motion, TanStack Query (with an IndexedDB
  persister, via idb-keyval, for offline reads and queued changes), `vite-plugin-pwa`
- A custom board component (no chessboard library); `chess.js` for move legality and PGN
- Supabase (Postgres + Auth + one Edge Function for the AI helpers)
- `api/mcp.js`: an MCP connector (Vercel function, plain JavaScript) so an agent can create
  lessons from FENs with a bearer key, complete with the answer line, a note per move, the
  question, the explanation, arrows and highlights, ready to teach from Coach view; see
  DEPLOY.md, "Letting an agent add lessons"

## 1. Local setup

```bash
npm install
cp .env.example .env.local   # fill in your Supabase project's URL + anon key
npm run dev
```

Or skip the backend entirely to look around:

```bash
VITE_DEMO=1 npm run dev
```

Demo mode runs the whole app against the imported sample lessons in memory (edits persist in the
browser's localStorage). The AI helpers return sample responses in demo mode.

## 2. Create your Supabase project

1. Create a project at [supabase.com](https://supabase.com) (the free tier is plenty).
2. In **SQL Editor**, run each migration once, in order — they're all additive and safe to re-run:

   | File | Adds |
   |---|---|
   | `supabase/migrations/0001_init.sql` | students, lesson plans, sections, puzzles, notes + RLS |
   | `supabase/migrations/0002_user_settings.sql` | per-account preferences |
   | `supabase/migrations/0003_sources_and_themes.sql` | puzzle sources/themes, lesson theme blocks, board colours, imported piece sets, Lichess/Chess.com usernames |
   | `supabase/migrations/0004_lesson_flow.sql` | lesson status + taught date, saved lesson templates |
   | `supabase/migrations/0005_skins.sql` | the chosen theme |
   | `supabase/migrations/0006_puzzle_done.sql` | the done flag on positions (annotation queue) |
   | `supabase/migrations/0007_student_logo.sql` | a school logo on each student folder |
   | `supabase/migrations/0008_student_uscf.sql` | a USCF ID on each student, for the live rating on the folder |
   | `supabase/migrations/0009_schedule.sql` | the weekly schedule, its reminders, and each student's address and door codes |
   | `supabase/migrations/0010_student_rate.sql` | each student's hourly rate, for lesson fees and the week and month totals |
   | `supabase/migrations/0011_lesson_payments.sql` | which lessons were paid, for the paid markers and paid / owed |
   | `supabase/migrations/0012_codes_and_coverage.sql` | further door and bathroom codes, and the red / yellow / green dot on positions |
   | `supabase/migrations/0013_coach_notes.sql` | your own notes on each position (My notes) |
   | `supabase/migrations/0014_teach_and_levels.sql` | the Teach folders, and De-Construct's Beginner / Intermediate levels |
   | `supabase/migrations/0015_venues.sql` | places and codes that belong to no student: the Schedule's *Other places* |
   | `supabase/migrations/0016_slot_dates.sql` | a first and last week for each regular lesson, so changing or removing one keeps its past weeks as they were |
   | `supabase/migrations/0017_zoom_link.sql` | your Zoom link in Settings, and the look-up that lets the page of a lesson's link find it |

3. In **Project Settings → API**, copy the **Project URL** and **anon public key** into
   `.env.local`:
   ```
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-key
   ```
4. In **Authentication → Users**, **Add user** — the one account you'll sign in with. The app has no
   sign-up page. Switch sign-ups off in Supabase too (**Authentication → Sign In / Providers → Allow
   new users to sign up**): otherwise anyone who knows the app's address can make an account in your
   database. They'd see nothing of yours, but they have no business there.

## 3. Deploy

Any static host works (Vercel and Netlify are the simplest):

1. Import the repo; build command `npm run build`, output directory `dist`.
2. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the host's environment settings.
3. Deploy, then open the URL on each device and sign in.

**Install on the iPad / iPhone:** open the deployed URL in Safari → Share → **Add to Home Screen**.
It launches full-screen without browser chrome, keeps the screen awake during a lesson, and opens
lessons you've already loaded even without Wi-Fi.

## 4. AI helpers (optional)

These features call Claude through a Supabase Edge Function, so the API key stays server-side and
only your signed-in account can use it:

- **Read a board from an image** (Quick add → *Read a board from an image*): a screenshot of a
  Chessable / Chess.com / book position, or a phone photo of a real board, becomes a position for
  you to confirm — side to move and orientation are picked up when visible, and a confidence
  banner flags anything uncertain.
- **Draft with AI** (editor → Explanation): drafts the explanation from the position and your
  recorded answer, in plain coaching language, for you to edit.
- **Send to Teach**: rewrites a student's position's wording to talk about the position only,
  for you to check before it's copied into Teach. Without the function it's done on the device,
  more roughly.

Setup, once, with the [Supabase CLI](https://supabase.com/docs/guides/cli):

```bash
supabase link --project-ref <your-project-ref>
supabase secrets set ANTHROPIC_API_KEY=sk-ant-...     # from console.anthropic.com
supabase functions deploy chess-ai
```

Cost: the function uses Claude Opus 5 ($5 / $25 per million tokens). A board image is roughly
1,500–2,500 tokens, so reading a position is about 1–2¢ and a draft explanation under 1¢. Without
the key set, the buttons show a clear message and everything else keeps working.

## Quick add, in detail

| You paste or pick… | What happens |
|---|---|
| Lichess puzzle link or 5-character id | Position, side to move and the full solution line |
| Lichess study (chapter) link | The chapter's moves, **with the arrows and highlights drawn in the study** |
| Lichess or Chess.com game link | The game opens in a scrubber; step to the moment, choose the answer length |
| FEN / PGN text | Imported directly (PGN comments' `[%cal]` / `[%csl]` arrows come along). A puzzle PGN (set up from a FEN) brings its whole line as the answer; when its first move is marked a mistake (`?`, `??`, `$2`, `$4`), as in a Chess.com puzzle's *Share → PGN*, whose first move is the opponent's, the puzzle starts after it with the other side to move |
| A Lichess theme chip | A random puzzle of that theme, with *Another* |
| A photo or screenshot | Read into a position by the AI helper (see above) |
| A `.pgn` file, or a `.zip` of them (*Open a .pgn or .zip*) | Read into the box as if pasted: each game that starts from a set-up position becomes a position with its moves as the answer |
| **Several at once** — links or FENs one per line, a multi-game PGN, or a whole study | One position each, added in one go; study chapters and puzzle-style PGN games bring their answer line. Full games are listed for you to pick the moment. Then *Next without explanation* in the editor sweeps through them. |

Chess.com game links need your Chess.com username in Settings (the public archive is per player).
If an import still starts a move early (the wrong side to move), step to that move on the editor's
Answer tab and tap *Start the puzzle here* — on any move, the last one too, where the answer is then
recorded from scratch. An answer whose first move is marked `?` or `??` says so in the editor, with
*Start after it*. (The Position tab's *White to move / Black to move* switches the side on the same
position.)
**Engine check** in the editor asks Lichess's cloud analysis for the top line of any position — no
account or key needed — and says whether it agrees with your first move.

## Themes

Settings → Theme switches the whole app between the app's own **Folder** look and all 13
Chess Arcade themes (Tournament Felt, Hustler, Bauhaus, Game Boy, Outer Space, Drive-Thru, Rosé,
Chess Book, Uptown Express, Court Cards, Stained Glass, Grand Theft, Dino Land), straight from
Arcade: colours, page background, board, frame, piece treatment, display font and corner radii.
Light and dark work inside each. The layout never changes with the theme.

Choosing a theme also puts on the pieces Arcade pairs with it (Dino Doodle for Dino Land, Court
Cards for Court Cards, Rim Light for Drive-Thru…). Pick any others under **Chess pieces** and that
device remembers them for that theme. The background shows behind Coach view, Present, Learn and
Annotate too; where it's a picture, words that sit straight on it get a plate of the page's
colour. Arcade's moving extras (Stained Glass's weather, a glowing move ring) stay in Arcade.

Drive-Thru, Rosé, Chess Book, Game Boy and Bauhaus can switch their artwork for the theme's
pattern, per device, under the theme picker. Settings → Sounds switches sounds on or off per
device: moves, captures, checks, promotions and mates on every board, a solved position, a
given-up one and the start of Present or Learn, in the theme's own voice where it has one.

A theme's pictures, day and night, are fetched when it's put on and kept on that device, so it works
with no connection after that. Until they arrive, the board shows plain squares in the theme's colours.

Every Chess Arcade theme is generated from Arcade's own source, never ported by hand: run
`npm run arcade:import -- --from <chess-arcade checkout>` (add `--check` to see what's new or out
of date first, `--prune` to drop artwork or sounds Arcade no longer ships). It writes
`src/skins.arcade.css`, `src/lib/arcadeThemes.generated.ts`, the pictures (`public/skins`), the
sounds and the fonts line in `index.html`; the app's own touches per theme are in
`scripts/arcade-themes.config.json` and `src/skins.css`. It also brings Arcade's piece sets this
app has no copy of its own into `src/lib/pieceSets/arcade.generated.ts` (and `.css`); `--only
pieces` brings just those, `--only themes` just the themes. The project skill
`.claude/skills/import-arcade-theme` walks through it.

## Piece sets and board colours

Settings has 14 built-in piece sets: Classic, Bauhaus Set, Wavy, Theme Staunton, and ten from Chess
Arcade (Rim Light, Royal Minimal, Court Cards, Card Crown, Minimal Chess ONE and TWO, Bauhaus
Original, Stained Glass, Neon Palms, Dino Doodle), which the analysis board uses too; and seven board
colour presets plus a custom pair. **Import
piece set** takes the twelve piece images from any set (Chess Arcade or elsewhere): files named
like `wK.png` or `black_knight.svg` are matched automatically, the rest you assign with a picker.
Imported sets are stored with your account and sync across devices.

## Notes

- The app was called Lesson Planner until December 2026. The repository, the web address, the agents'
  connector (`chess-lesson-planner`) and the names things are stored under on a device keep the old
  name on purpose: installed copies, links already sent out and agents carry on as they were.
- Data model and RLS policies: `supabase/migrations/`.
- Lesson rows flag an answer that doesn't replay from its position (e.g. an imported castling move
  on a position saved without castling rights) so it can be re-recorded before the lesson.
- Coach view's *Mark taught* is the position's own dot, turned green and synced like a tap on the
  dot (tapped again, it goes back to the colour it had); the progress bar along the top follows
  the dots. Agenda ticks are per device per session; a new lesson day starts clean.
