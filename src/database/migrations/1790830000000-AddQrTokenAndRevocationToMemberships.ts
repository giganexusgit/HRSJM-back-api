import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddQrTokenAndRevocationToMemberships1790830000000
  implements MigrationInterface
{
  name = 'AddQrTokenAndRevocationToMemberships1790830000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "pgcrypto"`);
    await queryRunner.query(`
      ALTER TABLE "memberships"
      ADD COLUMN IF NOT EXISTS "qr_token" character varying(64),
      ADD COLUMN IF NOT EXISTS "revoked_at" TIMESTAMP WITH TIME ZONE,
      ADD COLUMN IF NOT EXISTS "revoked_reason" text
    `);

    await queryRunner.query(`
      UPDATE "memberships"
      SET "qr_token" = replace(replace(replace(encode(gen_random_bytes(24), 'base64'), '+', '-'), '/', '_'), '=', '')
      WHERE "qr_token" IS NULL
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "uq_memberships_qr_token"
      ON "memberships" ("qr_token")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "uq_memberships_qr_token"`);
    await queryRunner.query(`
      ALTER TABLE "memberships"
      DROP COLUMN IF EXISTS "revoked_reason",
      DROP COLUMN IF EXISTS "revoked_at",
      DROP COLUMN IF EXISTS "qr_token"
    `);
  }
}
