CREATE TABLE "lesson_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"teacher_id" uuid NOT NULL,
	"folder_id" uuid,
	"name" text NOT NULL,
	"color" text NOT NULL,
	"scene" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plan_folders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"teacher_id" uuid NOT NULL,
	"parent_id" uuid,
	"name" text NOT NULL,
	"color" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session_plans" (
	"session_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_plans_session_id_plan_id_pk" PRIMARY KEY("session_id","plan_id")
);
--> statement-breakpoint
ALTER TABLE "board_files" DROP CONSTRAINT "board_files_fileId_unique";--> statement-breakpoint
DROP INDEX "board_files_session_id_index";--> statement-breakpoint
ALTER TABLE "board_files" ADD CONSTRAINT "board_files_session_id_file_id_pk" PRIMARY KEY("session_id","file_id");--> statement-breakpoint
ALTER TABLE "lesson_plans" ADD CONSTRAINT "lesson_plans_teacher_id_teachers_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."teachers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_plans" ADD CONSTRAINT "lesson_plans_folder_id_plan_folders_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."plan_folders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_folders" ADD CONSTRAINT "plan_folders_teacher_id_teachers_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."teachers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_folders" ADD CONSTRAINT "plan_folders_parent_id_plan_folders_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."plan_folders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_plans" ADD CONSTRAINT "session_plans_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_plans" ADD CONSTRAINT "session_plans_plan_id_lesson_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."lesson_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lesson_plans_teacher_id_folder_id_index" ON "lesson_plans" USING btree ("teacher_id","folder_id");--> statement-breakpoint
CREATE INDEX "plan_folders_teacher_id_parent_id_index" ON "plan_folders" USING btree ("teacher_id","parent_id");--> statement-breakpoint
CREATE INDEX "session_plans_plan_id_index" ON "session_plans" USING btree ("plan_id");--> statement-breakpoint
CREATE INDEX "board_files_file_id_index" ON "board_files" USING btree ("file_id");