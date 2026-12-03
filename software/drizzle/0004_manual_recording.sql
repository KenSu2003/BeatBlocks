CREATE TABLE `deleted_takes` (
	`room` text NOT NULL,
	`stream` text NOT NULL,
	`take` integer NOT NULL,
	PRIMARY KEY(`room`, `stream`, `take`)
);
--> statement-breakpoint
ALTER TABLE `capture_boards` ADD `manual` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `capture_boards` ADD `active` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `capture_boards` ADD `elapsed` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `capture_boards` ADD `wanted` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `capture_boards` ADD `library_revision` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `capture_events` ADD `finished` integer;