# Live Classroom Test Plan

## Application Overview

Learners open the room from **Join class** on the next-session card (dashboard and "My schedule"),
which appears from 5 minutes before a session until it ends. Mona opens it from **Enter the room**
on the class page's "on now" banner (and the schedule card); she may enter from ten minutes before
until 30 minutes after the end. `/app/classroom/[id]` and `/admin/classroom/[id]` check the join
rule (PLAN §4) on the server: a learner needs a place in the class (regular sessions) or an
invitation (make-ups), the session must be scheduled and inside the window, and Mona must not
have removed them. Outside the window the page says why ("The room opens at 18:45"); someone
with no claim to the session gets the not-found page.

The pre-join screen shows the class, a camera preview with microphone level, device pickers, a
speaker test, **Join class** and **Join with audio only**. Joining needs the LiveKit server, which
the e2e build doesn't run: the room itself (video, chat, raise hand, Mona's turn / mute / remove,
screen share, audio-only, reconnects) is covered by the integration tests for the join rule and
tokens, and by the manual device matrix from M0 on the real VPS.

Seed (`seedClassroom` in `e2e/fixtures.ts`): Mona (admin, teacher record), Sara (learner with a
login) in "Morning A2" (regular sessions next week), and a one-hour make-up for Sara starting a
given number of minutes from now. Tests run in English on phones.

## Test Scenarios

### 1. Getting into the room

**Seed:** `e2e/seed.spec.ts`

#### 1.1. learner-joins-from-the-dashboard

**File:** `e2e/classroom/learner-joins-from-the-dashboard.spec.ts`

**Steps:**

1. Seed a make-up that started 10 minutes ago; log in as Sara - expect: the "Next class" card says
   "Live now" and has a "Join class" link
2. Follow "Join class" - expect: it opens in its own window; the URL is `/en/app/classroom/<id>`, the heading "Ready to join the
   class?", the class "Morning A2 · A2", and the buttons "Join class" and "Join with audio only
   (weak internet)"
3. Press "Back" - expect: the dashboard

#### 1.2. room-opens-5-minutes-before

**File:** `e2e/classroom/room-opens-5-minutes-before.spec.ts`

**Steps:**

1. Seed a make-up starting in 2 hours; log in as Sara - expect: no "Join class" link on the
   dashboard
2. Open `/en/app/classroom/<id>` directly - expect: the heading "The room isn't open" and "The room
   opens at <start − 5 min> (Tehran time)."

#### 1.3. mona-enters-from-the-class-page

**File:** `e2e/classroom/mona-enters-from-the-class-page.spec.ts`

**Steps:**

1. Seed a make-up that started 10 minutes ago; log in as Mona, open the class page - expect: the
   "on now" banner with "Enter the room"
2. Follow it - expect: a new window at `/en/admin/classroom/<id>` with the pre-join heading

### 2. Access rules

#### 2.1. classroom-is-only-for-its-people

**File:** `e2e/classroom/classroom-is-only-for-its-people.spec.ts`

**Steps:**

1. Seed a make-up that is on now; log in as Sara and open `/en/admin/classroom/<id>` - expect:
   redirected to `/en/app`
2. Log out; log in as another learner with no place in the class and open
   `/en/app/classroom/<id>` - expect: the not-found page

### 3. The class board (live room, needs LiveKit)

#### 3.1. live-board-learner-tools

**File:** `e2e/classroom/live-board-learner-tools.spec.ts`

**Steps:**

1. Seed a make-up that started 5 minutes ago; Mona and Sara join the room; Mona picks "Board"
   in the bar's Class | Board switch - expect: Sara is taken to the board view, her tools greyed and locked ("Your teacher can let you write
   on the board")
2. Mona writes "Mona's word" with the Text tool - expect: Sara sees it
3. Mona opens People on the board's bar and turns on "Learners can write" - expect: Sara's tools unlock and she reads "You can write
   on the board"
4. Sara writes "Sara's word" with the Text tool - expect: Mona sees it
5. Sara picks the Select tool and taps Mona's text - expect: nothing is picked; she taps her own
   text - expect: "1 selected"
6. Sara drags her text to the right - expect: it moves on Mona's board too
7. Sara picks the Laser pointer and points at the board - expect: Mona sees the red dot

#### 3.2. live-board-class-tools

**File:** `e2e/classroom/live-board-class-tools.spec.ts`

**Steps:**

1. Seed a make-up that started 5 minutes ago; Mona and Sara join the room; Mona shows the board
   with the Class | Board switch and starts a 2-minute timer - expect: both boards count down
2. Mona writes "went", presses the pen once - expect: its row of options opens; she picks tape
   there and drags it across the word - expect: Sara sees solid tape
3. Mona taps the tape - expect: she is offered "Hide"; the tape turns see-through on Sara's
   board
4. Mona adds a listening clip - expect: Sara gets its card and player
5. Mona stops the timer - expect: it goes from Sara's board
6. Mona presses "Back to video" - expect: the board goes from both screens
7. Mona shows the board again - expect: both see it, with "went" still on it

#### 3.3. live-board-as-it-happens

**File:** `e2e/classroom/live-board-as-it-happens.spec.ts`

**Steps:**

1. Mona and Sara join a make-up that started 5 minutes ago; Mona shows the board, draws a line and
   keeps the pen down - expect: Sara sees the line already; when Mona lifts the pen it stays
2. Mona drags the line down without letting go - expect: it moves on Sara's board
3. Mona types in a new text box - expect: Sara reads the words before Mona leaves the box
4. Mona adds a picture, and its first piece gets lost - expect: she sees the picture at once with its progress; it goes on by itself, then both see it

### 4. The live room (needs LiveKit)

#### 4.1. live-learner-shares-screen

**File:** `e2e/classroom/live-learner-shares-screen.spec.ts`

**Steps:**

1. Seed a make-up that started 5 minutes ago; Mona and Sara join the room - expect: Sara has no
   "Share screen" button
2. Mona opens People, then Sara's options, and picks "Let them share their screen" - expect: Sara
   reads "Your teacher lets you share your screen." and gets a "Share screen" button; Mona's list
   says Sara "May share their screen"
3. Sara shares a window from the notice - expect: Mona sees Sara's screen on the stage
4. Mona picks "Stop their screen sharing" in Sara's options - expect: Sara's screen goes from
   Mona's stage and Sara's "Share screen" button goes away

#### 4.2. live-room-share-and-grid

**File:** `e2e/classroom/live-room-share-and-grid.spec.ts`

**Steps:**

1. Seed a make-up that started 5 minutes ago; Mona and Sara join - expect: the other person fills the
   stage with you in the corner, every face inside the
   window, nothing scrolls sideways, not even with an unread message on Sara's Chat button
2. Mona presses "Share screen" and shares a 1000 × 800 window - expect: Mona sees it
   labelled "This is what everyone sees"; Sara sees it whole (red bars top and bottom), letterboxed,
   with whose screen it is under it and no View button; on a phone held sideways the microphone, the
   hand and Leave stay beside it
3. Sara zooms in twice under the picture and drags far - expect: 200 %, and the picture can't be
   dragged into empty space
4. Mona presses "Stop sharing" under the picture - expect: the screen goes
5. Five people join; Sara's window takes each size (laptop, small laptop, tablet, phone, phone
   sideways) - expect: five faces in a grid, no scrolling, Leave on screen, no face under another
6. At each size Sara picks "Speaker view", "One person" and "Grid view" (the View button; in More on a
   phone) - expect: the speaker with four faces in one column beside, from the top; one person with
   Sara in the corner; five equal faces; Leave in the same place in all three. Mona's own layout does not change

#### 4.3. faces over the board have one size

**File:** `e2e/classroom/live-room-faces-over-board.spec.ts`

**Steps:**

1. Mona joins with a wide camera, Sara with an upright phone; Mona opens the board - expect: both
   faces have the same 4:3 frame, one under the other; Mona's picture fills hers, Sara's shows whole

### 5. Preparing the board (on phones, no LiveKit)

#### 5.1. board-keeps-unsaved-writing

**File:** `e2e/classroom/board-keeps-unsaved-writing.spec.ts`

**Steps:**

1. Mona opens the board of a session, draws a line (saved), loses the connection and draws again -
   expect: "Offline. Kept on this device."
2. The connection comes back - expect: "Saved", without a press
3. She loses it again, draws and closes the browser, then opens the board - expect: "Your unsaved
   writing is back.", all three lines, "Saved"; after a reload nothing more is brought back
4. She draws offline and closes; the board is changed on her phone; she opens it again - expect:
   she is asked which one to keep; "The writing on this device" shows and saves her lines

#### 5.2. board-page-keys-and-paste

**File:** `e2e/classroom/board-page-keys-and-paste.spec.ts`

**Steps:**

1. Mona adds a second page and presses B, Ctrl+Alt+N, N and Page Up - expect: page 1, page 2,
   still page 2 (there is no third), page 1
2. She pastes a copied picture - expect: it is on the board, and saved

#### 5.3. board-follows-the-fingers

**File:** `e2e/classroom/board-follows-the-fingers.spec.ts`

**Steps:**

1. Mona writes a line with the pencil - expect: it is on the board
2. She drags the board with a finger - expect: the line is under the finger before it lifts, and
   stays there after
3. A touch moves on the board - expect: the board claims it (iPad Scribble swallows pencil strokes
   otherwise)

#### 5.4. board-undo-floats

**File:** `e2e/classroom/board-undo-floats.spec.ts`

**Steps (in English and in Persian):**

1. Mona opens the board of a session - expect: undo is off, and undo and redo are at the board's top
   left
2. She draws a line with the pen's options open, presses undo, then redo - expect: the line goes, then
   comes back

#### 5.5. board-pen-tablet-keys

**File:** `e2e/classroom/board-pen-tablet-keys.spec.ts`

**Steps:**

1. Mona presses M, E and P, alone and with Ctrl+Alt - expect: each picks its tool
2. The colour picker has the focus and she presses M - expect: the highlighter
3. She writes with the pen's tip, then goes over it with the pen's eraser - expect: the line is gone,
   and the pen is still picked
