# AADI Shooting Academy – Combined Update

This package combines the latest shooter profile approval workflow with per-match scoring formats.

## Included
- Shooter profile change requests for name and discipline, submitted by the shooter.
- Admin review and approve/reject workflow; approved changes update the official shooter record.
- Admin shooter directory, performance record view, leave requests and past shooter archive from the supplied latest project.
- Per-match scoring mode: `decimal` (10.9 per shot) or `whole` (10 per shot).
- Maximum match score calculated from sheets × shots per sheet × selected per-shot maximum.
- Scoring mode locked after a score record exists.
- Database validation rejects fractional shot/sheet scores for whole-number matches.
- Existing matches default to decimal scoring to preserve existing results.

## Supabase migrations
Apply migrations in order if they have not already been applied:
- `030_shooter_profile_change_requests.sql`
- `031_match_scoring_modes.sql`

If migration 030 was already applied in your database, do not rerun it manually; apply only migration 031. Use a database backup before applying migrations.

## Build and deploy
1. Restore your own environment variables from your secure backup; this package intentionally excludes local env files and secrets.
2. In `web/`, run `npm install`.
3. Run `npm run build`.
4. Push the project to your Git repository and deploy through Render.

Do not commit Supabase service-role keys or other secrets to Git.
