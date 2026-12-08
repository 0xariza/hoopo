# Lesson Plans Test Plan

## Application Overview

Mona keeps her lesson plans on `/admin/plans` (menu "Lesson plans", after Classes). The library
shows one folder at a time: the path, its folders, then its plans. "+ New" makes a folder or a plan
with a name and one of 8 cover colours; a new plan opens in the board editor (`/admin/plan/[id]`).
A plan's ⋯ menu opens, copies, moves, renames/recolours or deletes it; a folder can be deleted only
when empty. Plans are chosen for a session only from that session's board
(`/admin/board/[sessionId]`, "Choose a lesson plan"): the plan is copied, and a board with content
asks whether to replace it or add the pages at the end. "Save to lesson plan" updates the source plan or
saves the board as a new plan. Learners never reach these pages.

## Test Scenarios

### 1. Lesson plans

**Seed:** `e2e/seed.spec.ts`

#### 1.1. build-library

**File:** `e2e/plans/build-library.spec.ts`

**Steps:**

1. Log in as Mona, open `/en/admin/plans` - expect: the "Lesson plans" heading and an empty library
2. Press "New", choose "Folder", name it "Grammar", press "Create folder" - expect: the folder "Grammar"
3. Open "Grammar", press "New", keep "Lesson plan (notebook)", name it "Past simple", press "Create and open the board" -
   expect: the board editor with the heading "Past simple"; draw a line - expect: "Saved"
4. Go back to "Grammar" - expect: the plan "Past simple", "1 page, not used yet"
5. From its menu press "Copy" - expect: "Past simple (copy)"; rename it to "Past simple 2" with
   colour "Red" - expect: the new name
6. Open `/en/admin/plans`, open the "Grammar" menu, press "Delete" and confirm - expect: "Empty this
   folder first, then delete it."
7. Delete "Past simple 2" from its menu and confirm - expect: it is gone

#### 1.2. plan-into-session

**File:** `e2e/plans/plan-into-session.spec.ts`

**Steps:**

1. As Mona, with the plan "Past simple" from 1.1, open a session's board from Classes › class ›
   Sessions
2. Press "Choose a lesson plan", open "Grammar", pick "Past simple", press "Use for this session" - expect:
   the banner "A copy of the lesson plan “Past simple” · changes here are for this session only."
3. Press "Choose a lesson plan" again, pick "Past simple", press "Add the pages at the end" -
   expect: "Page 2" in the pages list
4. Open "Save to lesson plan", press "Update “Past simple”" - expect: "Saved to the lesson plan"
5. Open `/en/admin/plans` › "Grammar" - expect: "Past simple" with "2 pages, used in 1 session"
6. Open "Save to lesson plan", press "Save as a new lesson plan…", name it "Past simple long", save - expect: the
   new plan in "Grammar"

#### 1.3. learners-blocked

**File:** `e2e/plans/learners-blocked.spec.ts`

**Steps:**

1. Log in as a learner, open `/en/admin/plans` - expect: no library (sent to the learner home)
