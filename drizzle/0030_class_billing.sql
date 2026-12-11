CREATE TYPE "public"."class_billing" AS ENUM('session', 'course');--> statement-breakpoint
ALTER TABLE "classes" ADD COLUMN "billing" "class_billing";--> statement-breakpoint
UPDATE "classes" SET "billing" = CASE WHEN "type" = 'private' THEN 'session'::"class_billing" ELSE 'course'::"class_billing" END;--> statement-breakpoint
ALTER TABLE "classes" ALTER COLUMN "billing" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "classes" ADD CONSTRAINT "classes_billing_check" CHECK ("classes"."type" = 'group' or "classes"."billing" = 'session');--> statement-breakpoint
ALTER TABLE "classes" DROP CONSTRAINT "classes_capacity_check";--> statement-breakpoint
ALTER TABLE "classes" DROP COLUMN "capacity";
