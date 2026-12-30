import { Migration } from '@mikro-orm/migrations';

export class Migration20261230112044 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table "garment" add column "pile" varchar(255) null, add column "pile_price" real null, add column "condition" varchar(255) null, add column "listing" jsonb null, add column "kept_at" timestamptz null, add column "gone_at" timestamptz null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table "garment" drop column "pile", drop column "pile_price", drop column "condition", drop column "listing", drop column "kept_at", drop column "gone_at";`);
  }

}
