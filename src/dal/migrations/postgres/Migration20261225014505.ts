import { Migration } from '@mikro-orm/migrations';

export class Migration20261225014505 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table "garment" add column "needs_details" boolean not null default false;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table "garment" drop column "needs_details";`);
  }

}
