import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const xReviews = sqliteTable("grok_x_reviews", {
  day: text("day").notNull(),
  digest: text("digest").notNull(),
  decisionId: text("decision_id").notNull().unique(),
  reviewedAt: text("reviewed_at").notNull(),
  reviewerId: text("reviewer_id").notNull(),
  receivedCount: integer("received_count").notNull(),
  approvedCount: integer("approved_count").notNull(),
  selectedPostIds: text("selected_post_ids").notNull(),
}, (table) => [
  primaryKey({ columns: [table.day, table.digest] }),
  check("grok_x_review_received_count", sql`${table.receivedCount} >= 0`),
  check("grok_x_review_approved_count", sql`${table.approvedCount} BETWEEN 0 AND ${table.receivedCount}`),
  check("grok_x_review_selected_ids_json", sql`json_valid(${table.selectedPostIds})`),
]);

export const publishedXPosts = sqliteTable("grok_x_published_posts", {
  postId: text("post_id").primaryKey().notNull(),
  reportDay: text("report_day").notNull(),
  reportDigest: text("report_digest").notNull(),
  publishedAt: text("published_at").notNull(),
  approvedAt: text("approved_at").notNull(),
  payload: text("payload").notNull(),
}, (table) => [
  foreignKey({ columns: [table.reportDay, table.reportDigest], foreignColumns: [xReviews.day, xReviews.digest] }),
  check("grok_x_published_payload_json", sql`json_valid(${table.payload})`),
  index("grok_x_published_feed").on(table.publishedAt, table.postId),
  index("grok_x_published_approval").on(table.approvedAt),
]);
