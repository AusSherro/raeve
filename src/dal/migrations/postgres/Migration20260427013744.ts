import { Migration } from '@mikro-orm/migrations';

export class Migration20260427013744 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table "garment" add column "tags" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table "garment" drop column "tags";`);
  }

}
