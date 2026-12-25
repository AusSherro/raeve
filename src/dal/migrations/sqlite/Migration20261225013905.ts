import { Migration } from '@mikro-orm/migrations';

export class Migration20261225013905 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table \`user\` add column \`is_profile\` integer not null default false;`);
    this.addSql(`alter table \`user\` add column \`profile_color\` text null;`);

    this.addSql(`alter table \`garment\` add column \`shared\` integer not null default false;`);
  }

}
