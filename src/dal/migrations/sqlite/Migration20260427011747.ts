import { Migration } from '@mikro-orm/migrations';

export class Migration20260427011747 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table \`garment\` add column \`purchase_price\` real null;`);
  }

}
