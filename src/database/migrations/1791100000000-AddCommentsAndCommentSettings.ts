import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCommentsAndCommentSettings1791100000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "comments" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "created_by" uuid,
        "updated_by" uuid,
        "deleted_by" uuid,
        "module_type" varchar(40) NOT NULL,
        "post_id" varchar(255) NOT NULL,
        "post_title" varchar(300),
        "visitor_name" varchar(120) NOT NULL,
        "visitor_email" varchar(180) NOT NULL,
        "content" text NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'PENDING',
        "reviewed_by" uuid,
        "reviewed_at" TIMESTAMP WITH TIME ZONE,
        "ip_address" varchar(64),
        CONSTRAINT "PK_comments_id" PRIMARY KEY ("id")
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_comments_post_status"
      ON "comments" ("module_type", "post_id", "status");
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_comments_status_created"
      ON "comments" ("status", "created_at");
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "post_comment_settings" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "created_by" uuid,
        "updated_by" uuid,
        "deleted_by" uuid,
        "module_type" varchar(40) NOT NULL,
        "post_id" varchar(255) NOT NULL,
        "post_title" varchar(300),
        "comments_enabled" boolean NOT NULL DEFAULT false,
        CONSTRAINT "PK_post_comment_settings_id" PRIMARY KEY ("id")
      );
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "idx_post_comment_settings_unique"
      ON "post_comment_settings" ("module_type", "post_id");
    `);

    await queryRunner.query(`
      ALTER TABLE "events"
      ADD COLUMN IF NOT EXISTS "comments_enabled" boolean NOT NULL DEFAULT false;
    `);

    await queryRunner.query(`
      ALTER TABLE "news"
      ADD COLUMN IF NOT EXISTS "comments_enabled" boolean NOT NULL DEFAULT false;
    `);

    await queryRunner.query(`
      ALTER TABLE "blogs"
      ADD COLUMN IF NOT EXISTS "comments_enabled" boolean NOT NULL DEFAULT false;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "blogs" DROP COLUMN IF EXISTS "comments_enabled";`);
    await queryRunner.query(`ALTER TABLE "news" DROP COLUMN IF EXISTS "comments_enabled";`);
    await queryRunner.query(`ALTER TABLE "events" DROP COLUMN IF EXISTS "comments_enabled";`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_post_comment_settings_unique";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "post_comment_settings";`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_comments_status_created";`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_comments_post_status";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "comments";`);
  }
}
