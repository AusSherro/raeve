import { Migration } from '@mikro-orm/migrations';

export class Migration20261225014500 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table \`garment\` add column \`needs_details\` integer not null default false;`);
  }

}
