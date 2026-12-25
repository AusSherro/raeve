import { Migration } from '@mikro-orm/migrations';

/** "Tops" typed on a phone was saved as a category apart from "tops". */
export class Migration20261225060500 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`update "garment" set "category" = lower(trim("category")) where lower(trim("category")) in ('accessories', 'bags', 'outerwear', 'dresses', 'tops', 'bottoms', 'footwear', 'other') and "category" <> lower(trim("category"));`);
  }

  override async down(): Promise<void> {
    // The original capitals aren't kept, and nothing depends on them.
  }

}
