CREATE TABLE `grok_x_published_posts` (
	`post_id` text PRIMARY KEY NOT NULL,
	`report_day` text NOT NULL,
	`report_digest` text NOT NULL,
	`published_at` text NOT NULL,
	`approved_at` text NOT NULL,
	`payload` text NOT NULL,
	FOREIGN KEY (`report_day`,`report_digest`) REFERENCES `grok_x_reviews`(`day`,`digest`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "grok_x_published_payload_json" CHECK(json_valid("grok_x_published_posts"."payload"))
);
--> statement-breakpoint
CREATE INDEX `grok_x_published_feed` ON `grok_x_published_posts` (`published_at`,`post_id`);--> statement-breakpoint
CREATE INDEX `grok_x_published_approval` ON `grok_x_published_posts` (`approved_at`);--> statement-breakpoint
CREATE TABLE `grok_x_reviews` (
	`day` text NOT NULL,
	`digest` text NOT NULL,
	`decision_id` text NOT NULL,
	`reviewed_at` text NOT NULL,
	`reviewer_id` text NOT NULL,
	`received_count` integer NOT NULL,
	`approved_count` integer NOT NULL,
	`selected_post_ids` text NOT NULL,
	PRIMARY KEY(`day`, `digest`),
	CONSTRAINT "grok_x_review_received_count" CHECK("grok_x_reviews"."received_count" >= 0),
	CONSTRAINT "grok_x_review_approved_count" CHECK("grok_x_reviews"."approved_count" BETWEEN 0 AND "grok_x_reviews"."received_count"),
	CONSTRAINT "grok_x_review_selected_ids_json" CHECK(json_valid("grok_x_reviews"."selected_post_ids"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `grok_x_reviews_decision_id_unique` ON `grok_x_reviews` (`decision_id`);