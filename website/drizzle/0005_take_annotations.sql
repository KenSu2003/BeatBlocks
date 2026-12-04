CREATE TABLE `take_comments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`event_id` integer NOT NULL,
	`request_id` text NOT NULL,
	`body` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `capture_events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `take_comment_request` ON `take_comments` (`event_id`,`request_id`);--> statement-breakpoint
CREATE INDEX `take_comment_page` ON `take_comments` (`event_id`,`id`);--> statement-breakpoint
ALTER TABLE `capture_events` ADD `name` text;