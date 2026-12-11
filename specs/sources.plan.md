# Sources Test Plan

## Application Overview

Mona keeps her books on `/admin/sources` (sidebar "Sources"). "New source" (`/admin/sources/new`)
asks for the source name, its level, how many chapters it has and the suggested sessions per
chapter; creating it makes one empty station per chapter and opens the source map
(`/admin/sources/[id]`). The map lists the stations with "Complete" / "Incomplete" badges and edits
one station at a time: its name, where it is in the book, suggested sessions (1–4) and 3–4 skills.
A station is complete with a name and at least three skills. Stations can be moved, added after the
open one and deleted (the last one stays). Learners never reach these pages.

## Test Scenarios

### 1. Sources

**Seed:** `e2e/seed.spec.ts`

#### 1.1. create-source-map

**File:** `e2e/sources/create-source-map.spec.ts`

**Steps:**

1. Log in as Mona, open `/en/admin/sources`, press "New source" - expect: the "New source" heading
2. Fill "Source name" with "Sample Book 2", press "A2" (a new source starts with one empty station)
3. Press "Create stations" - expect: the map with the heading "Sample Book 2" and "0 of 1 complete"
4. Fill "Station name" with "I can talk about my past", fill skill 1, add and fill skills 2–3, press "Save station" -
   expect: "Saved." and "1 of 1 complete"; the first station in the list is "Complete"
5. Open `/en/admin/sources` - expect: "Sample Book 2" marked "Complete"

#### 1.2. delete-source-map

**File:** `e2e/sources/delete-source-map.spec.ts`

**Steps:**

1. Log in as Mona, create the map "Map To Delete" (A2) - expect: its map page
2. Open `/en/admin/sources`, press the trash icon on the "Map To Delete" card - expect: a dialog
   "Delete the map “Map To Delete”?"; press "Cancel" - expect: the dialog closes
3. Press the trash icon again, then "Delete map" in the dialog - expect: still on
   `/en/admin/sources` and "Map To Delete" is gone (classes already on a deleted map keep their path)
