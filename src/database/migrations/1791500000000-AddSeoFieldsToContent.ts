import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSeoFieldsToContent1791500000000 implements MigrationInterface {
  name = 'AddSeoFieldsToContent1791500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "seo_title" character varying(255)`,
    );
    await queryRunner.query(
      `ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "seo_description" character varying(500)`,
    );
    await queryRunner.query(
      `ALTER TABLE "blogs" ADD COLUMN IF NOT EXISTS "seo_title" character varying(255)`,
    );
    await queryRunner.query(
      `ALTER TABLE "blogs" ADD COLUMN IF NOT EXISTS "seo_description" character varying(500)`,
    );
    await queryRunner.query(
      `ALTER TABLE "news" ADD COLUMN IF NOT EXISTS "seo_title" character varying(255)`,
    );
    await queryRunner.query(
      `ALTER TABLE "news" ADD COLUMN IF NOT EXISTS "seo_description" character varying(500)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "news" DROP COLUMN IF EXISTS "seo_description"`);
    await queryRunner.query(`ALTER TABLE "news" DROP COLUMN IF EXISTS "seo_title"`);
    await queryRunner.query(`ALTER TABLE "blogs" DROP COLUMN IF EXISTS "seo_description"`);
    await queryRunner.query(`ALTER TABLE "blogs" DROP COLUMN IF EXISTS "seo_title"`);
    await queryRunner.query(`ALTER TABLE "events" DROP COLUMN IF EXISTS "seo_description"`);
    await queryRunner.query(`ALTER TABLE "events" DROP COLUMN IF EXISTS "seo_title"`);
  }
}
