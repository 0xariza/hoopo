# Classes Test Plan

## Application Overview

Mona creates classes on `/admin/classes/new`, a four-step wizard (class and tuition, class path
(optional), schedule, learners (at least one)): Persian and English names (English optional), level
(six buttons), private (1 learner, priced per session) or
group (2–4 learners, priced per learner for the whole course), total sessions, session length, weekly
rows of day + typed start time, and a start date picked from a calendar that only allows those days
(Persian calendar in Persian, Gregorian in English). The path step picks one of her complete sources
at the class's level and lets her untick stations, change their sessions or add class-only stations.
The app generates every session, shows the last one, and links sessions to stations in order.
A class page's "Path" tab shows a "Class path" card; `/admin/classes/[id]/path` adds or edits the path (stations
with held sessions are locked; upcoming sessions move on their own).

`/admin/classes` opens with stat tiles, two charts and class cards (the whole card opens the class; a
quiet "Add learner" button opens a searchable picker). The class page has a navy "next step" card (progress and the one
thing to do now: enter the room from 10 minutes before the start, mark attendance, give homework for
the last held session, or prepare the next board), the details, and four tabs: Sessions (grouped into
"Needs you", "Upcoming" and "Past"; each row has one button for its state and a "⋮" menu with the
rest: cancel or change the time before a session starts; mark attendance — present, absent
(charged), excused (not charged) — once it has started), Learners (add with search; each learner's
"⋮" menu moves them to another class with free seats or ends their place after a confirmation; past
learners), Path and Money. The class's own "⋮" menu holds copy link, add session, edit, continue
with next course and archive. A make-up session is added by hand on `/admin/classes/[id]/makeup`, with
a clash check against all of Mona's sessions. "Continue with next course" unlocks once no session is
left to run. There is no waitlist: a full class takes nobody. Students never reach these pages.

## Test Scenarios

### 1. Classes

**Seed:** `e2e/seed.spec.ts`

#### 1.1. create-group-class

**File:** `e2e/classes/create-group-class.spec.ts`

**Steps:**

1. Log in as Mona, open `/en/admin/classes`, press "New class" - expect: the "New class" heading
2. Fill "Class name in Persian" with "صبح A2" and "Class name in English" with "Morning A2", press
   the "A2" level button - expect: it is pressed
3. Type the tuition "6500000" - expect: it shows "6,500,000"; press "Next: class path" - expect: "No
   path for now" is chosen; press "Next: schedule"
4. Press "Add day and time" twice; set the second row's day to "Monday"; type "08:00" in both start
   times (the end time per row only shows on wider screens)
5. Open "Start date", pick next week's Saturday - expect: days that aren't Saturday or Monday are
   disabled - expect: "Last session" shows the sixth Monday
6. Press "Next: learners" - expect: "Add at least one learner."; search "Sara", pick her, press
   "Create class" - expect: the class page with the heading "Morning A2" and "0 of 12 held"

#### 1.2. class-needs-a-valid-schedule

**File:** `e2e/classes/class-needs-a-valid-schedule.spec.ts`

**Steps:**

1. Open `/en/admin/classes/new` - expect: "Next: class path" is disabled with "Write the class name
   and tuition."
2. Fill the Persian name and tuition, press "Next: class path" then "Next: schedule" - expect: "Next:
   learners" is disabled with "Add at least one day and time and a start date."
3. Add a row with the time "25:00" - expect: the time field is marked invalid

#### 1.3. clash-with-another-class-is-refused

**File:** `e2e/classes/clash-with-another-class-is-refused.spec.ts`

**Steps:**

1. With a class on Saturdays 08:00–09:30, create another on Saturdays at 09:00 starting the same day
   (with Sara as learner) - expect: the alert "Clashes with Morning A2 on …" - expect: the schedule
   step is open again

#### 1.4. add-learner-from-card

**File:** `e2e/classes/add-learner-from-card.spec.ts`

**Steps:**

1. With a group class (capacity 2) and learners Sara and Arash, open `/en/admin/classes`, press "Add a
   learner to Morning A2" - expect: a dialog with a search box
2. Type "0919" - expect: only Arash is listed; pick him and press "Add to class" - expect: the card
   shows "1 of 2 seats"

#### 1.5. full-class-takes-nobody

**File:** `e2e/classes/full-class-takes-nobody.spec.ts`

**Steps:**

1. With a full group class, open its page's Learners tab - expect: "The class is full. Raise its capacity in Edit
   class to add more." and no search box - expect: the card on `/en/admin/classes` says "Class is
   full"

#### 1.6. cancel-session-and-add-make-up

**File:** `e2e/classes/cancel-session-and-add-make-up.spec.ts`

**Steps:**

1. On a class page, open session 1's "⋮" menu, press "Cancel session", type a reason, press
   "Cancel session" - expect:
   session 1 shows "Cancelled" and "Cancelled by you: “…” · not charged"
2. Press "Add replacement" on the cancelled session - expect: the make-up page with "Session 1 · cancelled" chosen
3. Pick a day and type a time that overlaps the class - expect: "Clashes with …"; change the time to a
   free one - expect: "You're free: …"; press "Add make-up session" - expect: back on the class page
   with "Make-up for session 1" - expect: session 1 no longer offers "Add replacement"

#### 1.7. mark-session-held-with-attendance

**File:** `e2e/classes/mark-session-held-with-attendance.spec.ts`

**Steps:**

1. With a class whose first session has ended and two learners, open the class page - expect: session
   1 shows "Needs confirming"
2. Press "Mark attendance" on session 1, set the second learner to "Excused" - expect: "Charged for this session: 1 of
   2"; press "Confirm: session held" - expect: "1 present · 0 absent (charged) · 1 excused"

#### 1.8. move-learner-to-another-class

**File:** `e2e/classes/move-learner-to-another-class.spec.ts`

**Steps:**

1. With Sara in class A and a class B with a free seat, open the Learners tab, open Sara's "⋮"
   menu, press "Move to another class", pick B, press "Confirm move" - expect: Sara is no longer in
   A's learners - expect: her profile's Classes
   card shows B "In class" and A "Ended"

#### 1.9. next-course-only-after-the-last-session

**File:** `e2e/classes/next-course-only-after-the-last-session.spec.ts`

**Steps:**

1. On a running class, open the class's "⋮" menu - expect: "Continue with next course" is disabled with "Unlocks after the last
   session (…)"
2. With every session held - expect: it's a link on the top card; follow it - expect: "Continue with next course" form
   with the level one higher and the same learners; press "Create class" - expect: the new class page
   with the same learners

#### 1.10. persian-class-form

**File:** `e2e/classes/persian-class-form.spec.ts`

**Steps:**

1. Open `/fa/admin/classes/new` - expect: the heading "کلاس جدید" - expect: the page is right-to-left
2. Fill the name and tuition, go to the schedule step, add a day and open "تاریخ شروع" - expect: a Persian calendar (Jalali month name, Persian digits)

#### 1.11. student-cannot-open-classes

**File:** `e2e/access/student-cannot-open-classes.spec.ts`

**Steps:**

1. Log in as Sara (student), open `/en/admin/classes` - expect: the URL is `/en/app`

#### 1.12. add-class-path

**File:** `e2e/classes/add-class-path.spec.ts`

**Steps:**

1. With a 12-session class and a complete A2 source "English File A2" (Daily life, Shopping, My last
   weekend; two sessions each), open the class page's Path tab - expect: the empty "Class path" card
2. Press "Add a path" - expect: the "Add a path" heading - expect: the source is chosen - expect:
   "Sessions 5–6" for the third station
3. Untick "Shopping", press "One session more" on "My last weekend" - expect: "Sessions 3–5"; press
   "Create path" - expect: "Saved; upcoming sessions moved."
4. Open the class page's Path tab - expect: the card lists "Daily life" (Sessions 1–2) and "My last weekend"
   (Sessions 3–5), not "Shopping"
