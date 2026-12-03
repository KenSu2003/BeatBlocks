ALTER TABLE `capture_boards` ADD `desired_song_instrument` integer;--> statement-breakpoint
ALTER TABLE `capture_boards` ADD `song_instrument_revision` integer;
--> statement-breakpoint
-- Also scopes the choice to a boot while a previous worker is still serving.
CREATE TRIGGER reset_song_instrument AFTER UPDATE OF stream ON capture_boards
WHEN OLD.stream<>NEW.stream AND NEW.song_instrument_revision IS NOT NULL
BEGIN
 UPDATE capture_boards SET desired_song_instrument=NULL,song_instrument_revision=NULL WHERE room=NEW.room;
END;
