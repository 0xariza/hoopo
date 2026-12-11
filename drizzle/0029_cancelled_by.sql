CREATE TYPE "public"."cancelled_by" AS ENUM('teacher', 'learner');--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "cancelled_by" "cancelled_by";--> statement-breakpoint
UPDATE "sessions" SET "cancelled_by" = 'teacher' WHERE "status" = 'cancelled';
