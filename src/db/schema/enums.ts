import { pgEnum } from "drizzle-orm/pg-core";

export const localeEnum = pgEnum("locale", ["fa", "en"]);
/** `owner` runs the platform (adds teachers); a `teacher` runs their own classes and learners. */
export const userRoleEnum = pgEnum("user_role", ["owner", "teacher", "student"]);
export const authTokenKindEnum = pgEnum("auth_token_kind", ["activation", "reset"]);
export const studentStatusEnum = pgEnum("student_status", ["lead", "active", "paused", "left"]);
export const leadStatusEnum = pgEnum("lead_status", [
  "new",
  "contacted",
  "scheduled",
  "converted",
  "lost",
]);
/** How a level check was booked: by the visitor on the landing page, or by Mona. */
export const leadSourceEnum = pgEnum("lead_source", ["online", "manual"]);
export const levelGuessEnum = pgEnum("level_guess", [
  "unsure",
  "beginner",
  "intermediate",
  "advanced",
]);
export const cefrLevelEnum = pgEnum("cefr_level", ["A1", "A2", "B1", "B2", "C1", "C2"]);
export const classTypeEnum = pgEnum("class_type", ["private", "group"]);
/** How a class is paid: per held session (invoiced monthly) or the whole course upfront. */
export const classBillingEnum = pgEnum("class_billing", ["session", "course"]);
export const sessionKindEnum = pgEnum("session_kind", ["class", "makeup"]);
export const sessionStatusEnum = pgEnum("session_status", ["scheduled", "held", "cancelled"]);
/** Who called a session off. Only a private class's learner can be the one; see PLAN billing. */
export const cancelledByEnum = pgEnum("cancelled_by", ["teacher", "learner"]);
export const enrollmentStatusEnum = pgEnum("enrollment_status", ["active", "ended"]);
export const attendanceStatusEnum = pgEnum("attendance_status", ["present", "absent", "excused"]);
export const attendanceEventEnum = pgEnum("attendance_event", ["joined", "left"]);
/** What kind of work a homework item asks for; it decides what the learner answers with. */
export const homeworkTypeEnum = pgEnum("homework_type", [
  "listening",
  "writing",
  "speaking",
  "reading",
]);

export const submissionStatusEnum = pgEnum("submission_status", [
  "submitted",
  "needs_revision",
  "reviewed",
]);

export const skillResultEnum = pgEnum("skill_result", ["ready", "again"]);

export const recordingKindEnum = pgEnum("recording_kind", ["before", "after"]);
