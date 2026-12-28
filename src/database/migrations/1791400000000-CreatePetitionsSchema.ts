import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePetitionsSchema1791400000000 implements MigrationInterface {
  name = 'CreatePetitionsSchema1791400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "petitions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "created_by" uuid,
        "updated_by" uuid,
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "deleted_by" uuid,
        "title" character varying(300) NOT NULL,
        "slug" character varying(320),
        "reference_number" character varying(100) NOT NULL,
        "category" character varying(100) NOT NULL,
        "incident_date" date,
        "description" text NOT NULL,
        "content" text,
        "featured_image_url" text,
        "petition_pdf_url" text,
        "status" character varying(30) NOT NULL DEFAULT 'DRAFT',
        "published_at" TIMESTAMP WITH TIME ZONE,
        "views_count" integer NOT NULL DEFAULT 0,
        "shares_count" integer NOT NULL DEFAULT 0,
        "pages_count" integer NOT NULL DEFAULT 0,
        CONSTRAINT "PK_petitions" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_petitions_reference_number" ON "petitions" ("reference_number") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_petitions_slug" ON "petitions" ("slug") WHERE "slug" IS NOT NULL AND "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_petitions_status" ON "petitions" ("status")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_petitions_category" ON "petitions" ("category")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_petitions_created_at" ON "petitions" ("created_at")`,
    );

    await queryRunner.query(`
      CREATE TABLE "petition_documents" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "created_by" uuid,
        "updated_by" uuid,
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "deleted_by" uuid,
        "petition_id" uuid NOT NULL,
        "document_kind" character varying(50) NOT NULL,
        "title" character varying(255) NOT NULL,
        "file_name" character varying(255) NOT NULL,
        "original_file_name" character varying(255) NOT NULL,
        "mime_type" character varying(120) NOT NULL,
        "file_size" integer NOT NULL,
        "storage_path" character varying(500) NOT NULL,
        "page_count" integer NOT NULL DEFAULT 1,
        "is_public" boolean NOT NULL DEFAULT true,
        "reply_authority" character varying(255),
        "reply_reference" character varying(150),
        "reply_date" TIMESTAMP WITH TIME ZONE,
        "notes" text,
        CONSTRAINT "PK_petition_documents" PRIMARY KEY ("id"),
        CONSTRAINT "FK_petition_documents_petition" FOREIGN KEY ("petition_id") REFERENCES "petitions"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(
      `CREATE INDEX "idx_petition_documents_petition_id" ON "petition_documents" ("petition_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_petition_documents_kind" ON "petition_documents" ("document_kind")`,
    );

    // Seed permissions for petitions module
    await queryRunner.query(`
      INSERT INTO "permissions" ("id", "name", "description") VALUES
        (uuid_generate_v4(), 'petitions.read', 'View admin petitions and private documents'),
        (uuid_generate_v4(), 'petitions.create', 'Create petitions and upload petition documents'),
        (uuid_generate_v4(), 'petitions.manage', 'Edit, publish, delete petitions and manage replies')
      ON CONFLICT ("name") DO NOTHING
    `);

    // Grant petitions permissions to ADMIN and SUPER_ADMIN roles
    await queryRunner.query(`
      INSERT INTO "role_permissions" ("role_id", "permission_id")
      SELECT r.id, p.id FROM "roles" r, "permissions" p
      WHERE r.name IN ('ADMIN', 'SUPER_ADMIN')
        AND p.name IN (
          'petitions.read',
          'petitions.create',
          'petitions.manage'
        )
      ON CONFLICT ("role_id", "permission_id") DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM "role_permissions" WHERE "permission_id" IN (
        SELECT "id" FROM "permissions" WHERE "name" IN (
          'petitions.read',
          'petitions.create',
          'petitions.manage'
        )
      )
    `);
    await queryRunner.query(`
      DELETE FROM "permissions" WHERE "name" IN (
        'petitions.read',
        'petitions.create',
        'petitions.manage'
      )
    `);
    await queryRunner.query(`DROP TABLE IF EXISTS "petition_documents"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "petitions"`);
  }
}
