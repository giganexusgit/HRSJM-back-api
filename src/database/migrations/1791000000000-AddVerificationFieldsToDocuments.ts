import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddVerificationFieldsToDocuments1791000000000 implements MigrationInterface {
  name = 'AddVerificationFieldsToDocuments1791000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "documents"
      ADD COLUMN IF NOT EXISTS "verification_status" varchar(20) NOT NULL DEFAULT 'PENDING',
      ADD COLUMN IF NOT EXISTS "rejection_remarks" text,
      ADD COLUMN IF NOT EXISTS "reviewed_by" uuid,
      ADD COLUMN IF NOT EXISTS "reviewed_at" timestamptz
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "documents"
      DROP COLUMN IF EXISTS "reviewed_at",
      DROP COLUMN IF EXISTS "reviewed_by",
      DROP COLUMN IF EXISTS "rejection_remarks",
      DROP COLUMN IF EXISTS "verification_status"
    `);
  }
}
