CREATE TABLE `capture_boards` (
	`room` text PRIMARY KEY NOT NULL,
	`stream` text NOT NULL,
	`top` integer NOT NULL,
	`bottom` integer NOT NULL,
	`bpm` integer NOT NULL,
	`lost` integer NOT NULL,
	`seen` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `capture_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`room` text NOT NULL,
	`stream` text NOT NULL,
	`seq` integer NOT NULL,
	`take` integer NOT NULL,
	`ms` integer NOT NULL,
	`top` integer NOT NULL,
	`bottom` integer NOT NULL,
	`bpm` integer NOT NULL,
	`kit` integer NOT NULL,
	`step` integer NOT NULL,
	`hits` integer NOT NULL,
	`received` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `capture_sequence` ON `capture_events` (`room`,`stream`,`seq`);--> statement-breakpoint
CREATE INDEX `capture_take` ON `capture_events` (`room`,`stream`,`take`,`seq`);--> statement-breakpoint
CREATE INDEX `capture_live` ON `capture_events` (`room`,`id`);--> statement-breakpoint
CREATE INDEX `capture_finished` ON `capture_events` (`room`,`top`,`bottom`,`id`);