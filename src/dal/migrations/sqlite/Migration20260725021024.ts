import { Migration } from '@mikro-orm/migrations';

export class Migration20260725021024 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table \`garment\` add column \`status\` text not null default 'available';`);
    this.addSql(`alter table \`garment\` add column \`wishlist\` integer not null default false;`);
  }

}
