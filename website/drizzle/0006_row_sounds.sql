CREATE TABLE `retired_capture_streams` (
	`room` text NOT NULL,
	`stream` text NOT NULL,
	PRIMARY KEY(`room`, `stream`)
);
--> statement-breakpoint
ALTER TABLE `capture_boards` ADD `top_sound` integer;--> statement-breakpoint
ALTER TABLE `capture_boards` ADD `bottom_sound` integer;--> statement-breakpoint
ALTER TABLE `capture_boards` ADD `sound_revision` integer;--> statement-breakpoint
ALTER TABLE `capture_boards` ADD `desired_top_sound` integer;--> statement-breakpoint
ALTER TABLE `capture_boards` ADD `desired_bottom_sound` integer;--> statement-breakpoint
ALTER TABLE `capture_boards` ADD `desired_sound_revision` integer;--> statement-breakpoint
ALTER TABLE `capture_events` ADD `top_sound` integer;--> statement-breakpoint
ALTER TABLE `capture_events` ADD `bottom_sound` integer;
--> statement-breakpoint
-- Retire the previous boot in the same write that activates its replacement.
CREATE TRIGGER retire_capture_stream AFTER UPDATE OF stream ON capture_boards
WHEN OLD.stream <> NEW.stream
BEGIN
 INSERT INTO retired_capture_streams(room,stream) VALUES(OLD.room,OLD.stream)
 ON CONFLICT(room,stream) DO NOTHING;
 -- During rollout an older worker can reactivate a previously retired stream.
 DELETE FROM retired_capture_streams WHERE room=NEW.room AND stream=NEW.stream;
END;
