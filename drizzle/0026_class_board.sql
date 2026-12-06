CREATE TABLE "board_files" (
	"session_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	CONSTRAINT "board_files_fileId_unique" UNIQUE("file_id")
);
--> statement-breakpoint
CREATE TABLE "session_boards" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"teacher_id" uuid NOT NULL,
	"scene" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "board_files" ADD CONSTRAINT "board_files_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_files" ADD CONSTRAINT "board_files_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_boards" ADD CONSTRAINT "session_boards_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_boards" ADD CONSTRAINT "session_boards_teacher_id_teachers_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."teachers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "board_files_session_id_index" ON "board_files" USING btree ("session_id");