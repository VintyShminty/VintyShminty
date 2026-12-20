ALTER TABLE "users" ADD COLUMN "signup_ip_hash" text;--> statement-breakpoint
CREATE INDEX "sessions_ip_address_idx" ON "sessions" USING btree ("ip_address");--> statement-breakpoint
CREATE UNIQUE INDEX "users_gmail_mailbox_idx" ON "users" USING btree (replace(split_part(split_part(lower("email"), '@', 1), '+', 1), '.', '')) WHERE split_part(lower("users"."email"), '@', 2) in ('gmail.com', 'googlemail.com');--> statement-breakpoint
CREATE INDEX "users_signup_ip_hash_idx" ON "users" USING btree ("signup_ip_hash");