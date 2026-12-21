import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateWhistleblowerLetters1791300000000 implements MigrationInterface {
  name = 'CreateWhistleblowerLetters1791300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "whistleblower_letters" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "created_by" uuid,
        "updated_by" uuid,
        "deleted_at" TIMESTAMPTZ,
        "deleted_by" uuid,
        "title" character varying(255) NOT NULL,
        "slug" character varying(255),
        "reference_number" character varying(120),
        "short_description" text NOT NULL,
        "content" text,
        "pdf_url" text,
        "pdf_filename" character varying(255),
        "status" character varying(30) NOT NULL DEFAULT 'DRAFT',
        "published_at" TIMESTAMPTZ,
        CONSTRAINT "PK_whistleblower_letters" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_whistleblower_letters_status"
      ON "whistleblower_letters" ("status")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_whistleblower_letters_slug"
      ON "whistleblower_letters" ("slug")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_whistleblower_letters_published_at"
      ON "whistleblower_letters" ("published_at")
    `);

    await queryRunner.query(`
      INSERT INTO "whistleblower_letters" (
        "title",
        "slug",
        "reference_number",
        "short_description",
        "content",
        "status",
        "published_at"
      )
      SELECT * FROM (
        VALUES
          (
            'Public Communication on Whistleblower Protection & Confidential Reporting',
            'whistleblower-protection-confidential-reporting',
            'HRSJM/WB/2026/001',
            'Official HRSJM communication outlining safeguards, confidentiality protocols, and legal assistance for whistleblowers reporting human rights violations.',
            'Human Rights and Social Justice Mission (HRSJM) reaffirms its commitment to protecting citizens and whistleblowers who bring forward documented cases of civic misconduct, unlawful detention, or systemic rights violations.' || E'\n\n' || 'All disclosures submitted to the Whistleblower Desk are reviewed by our Legal Aid & Ethics Committee under strict confidentiality.',
            'PUBLISHED',
            now()
          ),
          (
            'Advisory Notice Regarding Civic Accountability & Public Grievance Redressal',
            'advisory-civic-accountability-grievance-redressal',
            'HRSJM/WB/2026/002',
            'Open letter to state and district chapters detailing documentation standards and statutory escalation procedures for public interest complaints.',
            'To ensure timely legal intervention and transparent accountability, HRSJM chapters are advised to verify supporting records and attach certified copies when escalating public interest matters through the Whistleblower Desk.',
            'PUBLISHED',
            now()
          )
      ) AS seed("title", "slug", "reference_number", "short_description", "content", "status", "published_at")
      WHERE NOT EXISTS (SELECT 1 FROM "whistleblower_letters" LIMIT 1)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_whistleblower_letters_published_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_whistleblower_letters_slug"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_whistleblower_letters_status"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "whistleblower_letters"`);
  }
}
