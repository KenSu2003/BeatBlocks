ALTER TABLE `capture_boards` ADD `song_stream` text;--> statement-breakpoint
ALTER TABLE `capture_boards` ADD `song` text;--> statement-breakpoint
ALTER TABLE `capture_boards` ADD `song_command_revision` integer;--> statement-breakpoint
ALTER TABLE `capture_boards` ADD `song_command_run` integer;--> statement-breakpoint
ALTER TABLE `capture_boards` ADD `song_watched_at` integer;
--> statement-breakpoint
-- An earlier worker can activate a new stream without updating the song fields.
CREATE TRIGGER clear_displaced_song AFTER UPDATE OF stream ON capture_boards
WHEN NEW.song_stream IS NOT NULL AND NEW.song_stream<>NEW.stream
BEGIN
 UPDATE capture_boards SET song_stream=NULL,song=NULL,song_command_revision=NULL,
  song_command_run=NULL,song_watched_at=NULL WHERE room=NEW.room;
END;
