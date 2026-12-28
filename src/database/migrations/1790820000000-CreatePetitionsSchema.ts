import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePetitionsSchema1790820000000 implements MigrationInterface {
  name = 'CreatePetitionsSchema1790820000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "petitions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "created_by" uuid,
        "updated_by" uuid,
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "deleted_by" uuid,
        "title" character varying(255) NOT NULL,
        "slug" character varying(255),
        "summary" text NOT NULL,
        "description" text,
        "category" character varying(100) NOT NULL DEFAULT 'Civil Rights',
        "status" character varying(30) NOT NULL DEFAULT 'ACTIVE',
        "target_signatures" integer NOT NULL DEFAULT 1000,
        "signatures_count" integer NOT NULL DEFAULT 0,
        "location" character varying(150),
        "filed_by" character varying(150) NOT NULL DEFAULT 'HRSJM Advocacy Team',
        "authority_addressed" character varying(200),
        "thumbnail_url" text,
        "published_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "tags" text,
        "featured" boolean NOT NULL DEFAULT false,
        CONSTRAINT "PK_petitions" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_petitions_status" ON "petitions" ("status")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_petitions_category" ON "petitions" ("category")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_petitions_published_at" ON "petitions" ("published_at")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_petitions_slug" ON "petitions" ("slug")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_petitions_slug"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_petitions_published_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_petitions_category"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_petitions_status"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "petitions"`);
  }
}
