import { Migration } from '@mikro-orm/migrations';

export class Migration20260427011753 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table "garment" add column "purchase_price" real null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table "garment" drop column "purchase_price";`);
  }

}
