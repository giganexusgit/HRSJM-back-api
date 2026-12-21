import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateSuccessStories1791200000000 implements MigrationInterface {
  name = 'CreateSuccessStories1791200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "success_stories" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "created_by" uuid,
        "updated_by" uuid,
        "deleted_at" TIMESTAMPTZ,
        "deleted_by" uuid,
        "beneficiary_name" character varying(180),
        "is_anonymous" boolean NOT NULL DEFAULT false,
        "photograph_url" text,
        "story_title" character varying(255) NOT NULL,
        "location" character varying(160),
        "short_testimonial" text NOT NULL,
        "full_story_content" text,
        "problem_faced" text,
        "hrsjm_support" text,
        "positive_changes" text,
        "consent_confirmed" boolean NOT NULL DEFAULT false,
        "status" character varying(30) NOT NULL DEFAULT 'DRAFT',
        "is_featured" boolean NOT NULL DEFAULT false,
        "display_order" integer NOT NULL DEFAULT 0,
        "published_at" TIMESTAMPTZ,
        CONSTRAINT "PK_success_stories" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_success_stories_status"
      ON "success_stories" ("status")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_success_stories_featured"
      ON "success_stories" ("is_featured")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_success_stories_order"
      ON "success_stories" ("display_order")
    `);

    // Seed the existing 6 public success stories so existing website stories are preserved in the DB
    await queryRunner.query(`
      INSERT INTO "success_stories" (
        "beneficiary_name",
        "is_anonymous",
        "photograph_url",
        "story_title",
        "location",
        "short_testimonial",
        "consent_confirmed",
        "status",
        "is_featured",
        "display_order",
        "published_at"
      )
      SELECT * FROM (
        VALUES
          ('Sunita Devi', false, '/images/story-1.png', 'From Silence to Strength', 'Mumbai, Maharashtra', 'HRSJM gave me a voice and a new future.', true, 'PUBLISHED', true, 1, now()),
          ('Ramesh Kumar', false, '/images/story-2.png', 'Justice for Our Community', 'Satyenagar, Delhi', 'With legal support, our community found hope.', true, 'PUBLISHED', false, 2, now()),
          ('Ananya Patil', false, '/images/story-3.png', 'Education Changes Lives', 'Nashik, Maharashtra', 'I can now dream of a brighter tomorrow.', true, 'PUBLISHED', false, 3, now()),
          ('Meera Shaikh', false, '/images/story-4.png', 'Community Voices', 'Mumbai, Maharashtra', 'Together, our voices can create meaningful change.', true, 'PUBLISHED', false, 4, now()),
          ('Harishchandra Rao', false, '/images/story-5.png', 'Dignity & Justice', 'Maharashtra, India', 'Everyone deserves dignity, support and justice.', true, 'PUBLISHED', false, 5, now()),
          ('Aarav More', false, '/images/story-6.png', 'A Brighter Tomorrow', 'Maharashtra, India', 'Education gives every child a reason to dream.', true, 'PUBLISHED', false, 6, now())
      ) AS seed("beneficiary_name", "is_anonymous", "photograph_url", "story_title", "location", "short_testimonial", "consent_confirmed", "status", "is_featured", "display_order", "published_at")
      WHERE NOT EXISTS (SELECT 1 FROM "success_stories" LIMIT 1)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_success_stories_order"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_success_stories_featured"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_success_stories_status"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "success_stories"`);
  }
}
