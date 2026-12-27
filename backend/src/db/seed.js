import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';
import { hashPassword } from '../utils/password.js';
import { getMigrationDbConfig } from './migrate.js';
import { setupRolesAndGrants } from './setupRoles.js';
import { EXPANSION_BRANDS, EXPANSION_PRODUCTS } from './catalogExpansion.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(backendRoot, '.env'), quiet: true });

// Dữ liệu mẫu LUCID (nguồn ảnh Unsplash hợp pháp, không dùng thương hiệu/hình ảnh Gucci)
const ROLES = [
  ['CUSTOMER', 'Khách hàng'],
  ['ADMIN', 'Quản trị viên'],
  ['WAREHOUSE_STAFF', 'Nhân viên kho'],
  ['ORDER_STAFF', 'Nhân viên đơn hàng'],
  ['PROMOTION_STAFF', 'Nhân viên khuyến mãi'],
];

const CATEGORIES = [
  ['Áo thun', 'ao-thun', 1],
  ['Áo sơ mi', 'ao-so-mi', 2],
  ['Áo khoác', 'ao-khoac', 3],
  ['Quần dài', 'quan-dai', 4],
  ['Quần short', 'quan-short', 5],
  ['Phụ kiện', 'phu-kien', 6],
  ['Váy và đầm', 'vay-va-dam', 7],
  ['Giày dép', 'giay-dep', 8],
  ['Túi xách', 'tui-xach', 9],
];

const BRANDS = [
  [
    'LUCID Atelier',
    'lucid-atelier',
    'Dòng thiết kế chủ lực mang tinh thần Luxury & Minimalism của LUCID.',
  ],
  [
    'Maison Verve',
    'maison-verve',
    'Trang phục may đo tối giản, đường cắt tinh xảo và bảng màu trung tính.',
  ],
  ['Noir Studio', 'noir-studio', 'Thời trang đương đại lấy sắc đen và kem làm ngôn ngữ chủ đạo.'],
  [
    'Solaire Paris',
    'solaire-paris',
    'Cảm hứng thanh lịch cổ điển với chất liệu lụa, linen và len cao cấp.',
  ],
  [
    'Aurelia Milano',
    'aurelia-milano',
    'Giày da và túi xách thủ công tối giản với chi tiết kim loại ánh đồng.',
  ],
  ['Kanso Tokyo', 'kanso-tokyo', 'Phom dáng kiến trúc nhẹ nhàng, chuẩn mực tối giản Nhật Bản.'],
  ...EXPANSION_BRANDS,
];

const COLORS = [
  ['Đen', '#111111'],
  ['Kem', '#F6F4EF'],
  ['Trắng', '#FFFFFF'],
  ['Vàng đồng', '#B49B72'],
  ['Xám tro', '#858585'],
  ['Nâu espresso', '#3D2B1F'],
  ['Xanh navy', '#1B2A4A'],
  ['Ô liu', '#4A5240'],
];

const SIZES = [
  ['S', 'CLOTHING', 1],
  ['M', 'CLOTHING', 2],
  ['L', 'CLOTHING', 3],
  ['XL', 'CLOTHING', 4],
  ['36', 'SHOE', 10],
  ['37', 'SHOE', 11],
  ['38', 'SHOE', 12],
  ['39', 'SHOE', 13],
  ['40', 'SHOE', 14],
  ['41', 'SHOE', 15],
  ['42', 'SHOE', 16],
  ['43', 'SHOE', 17],
  ['44', 'SHOE', 18],
  ['45', 'SHOE', 19],
  ['ONE_SIZE', 'ONE_SIZE', 30],
];

const SUPPLIERS = [
  [
    'Công ty Dệt May Thượng Hạng Sài Gòn',
    '02838001101',
    'supply.sg@lucid-demo.local',
    'Quận 1, TP. Hồ Chí Minh',
  ],
  [
    'Xưởng Da Thủ Công Aurelia',
    '02838001102',
    'leather@lucid-demo.local',
    'Quận 3, TP. Hồ Chí Minh',
  ],
  [
    'Nhà Phân Phối Thời Trang Maison',
    '02439002203',
    'maison@lucid-demo.local',
    'Quận Hoàn Kiếm, Hà Nội',
  ],
  [
    'Tổ Hợp Vải & Phụ Kiện Kanso',
    '02838001104',
    'kanso@lucid-demo.local',
    'TP. Thủ Đức, TP. Hồ Chí Minh',
  ],
];

// 24 sản phẩm phủ đều 9 danh mục, đủ MEN/WOMEN/UNISEX, ảnh Unsplash hợp pháp (mẫu demo)
const PRODUCTS = [
  {
    slug: 'ao-thun-cotton-supima-lucid',
    name: 'Áo Thun Cotton Supima Tối Giản',
    cat: 'ao-thun',
    brand: 'lucid-atelier',
    gender: 'UNISEX',
    price: 890000,
    sizeType: 'CLOTHING',
    sizes: ['S', 'M', 'L'],
    colors: ['Đen', 'Trắng'],
    img: 'https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?auto=format&fit=crop&w=900&q=80',
  },
  {
    slug: 'ao-thun-oversize-noir-heavy',
    name: 'Áo Thun Dáng Rộng Noir Heavyweight',
    cat: 'ao-thun',
    brand: 'noir-studio',
    gender: 'MEN',
    price: 1050000,
    sizeType: 'CLOTHING',
    sizes: ['M', 'L', 'XL'],
    colors: ['Đen', 'Xám tro'],
    img: 'https://images.unsplash.com/photo-1583743814966-8936f5b7be1a?auto=format&fit=crop&w=900&q=80',
  },
  {
    slug: 'ao-thun-ribbed-nu-solaire',
    name: 'Áo Thun Gân Mảnh Solaire',
    cat: 'ao-thun',
    brand: 'solaire-paris',
    gender: 'WOMEN',
    price: 950000,
    sizeType: 'CLOTHING',
    sizes: ['S', 'M'],
    colors: ['Kem', 'Đen'],
    img: 'https://images.unsplash.com/photo-1503342217505-b0a15ec3261c?auto=format&fit=crop&w=900&q=80',
  },

  {
    slug: 'ao-so-mi-lua-atelier',
    name: 'Áo Sơ Mi Lụa Tơ Tằm Atelier',
    cat: 'ao-so-mi',
    brand: 'lucid-atelier',
    gender: 'WOMEN',
    price: 2450000,
    sizeType: 'CLOTHING',
    sizes: ['S', 'M', 'L'],
    colors: ['Kem', 'Trắng'],
    img: 'https://images.unsplash.com/photo-1598033129183-c4f50c736f10?auto=format&fit=crop&w=900&q=80',
  },
  {
    slug: 'ao-so-mi-poplin-maison',
    name: 'Áo Sơ Mi Poplin Cổ Đứng Maison',
    cat: 'ao-so-mi',
    brand: 'maison-verve',
    gender: 'MEN',
    price: 1850000,
    sizeType: 'CLOTHING',
    sizes: ['M', 'L', 'XL'],
    colors: ['Trắng', 'Xanh navy'],
    img: 'https://images.unsplash.com/photo-1602810318383-e386cc2a3ccf?auto=format&fit=crop&w=900&q=80',
  },
  {
    slug: 'ao-so-mi-linen-kanso',
    name: 'Áo Sơ Mi Linen Dệt Thô Kanso',
    cat: 'ao-so-mi',
    brand: 'kanso-tokyo',
    gender: 'UNISEX',
    price: 1690000,
    sizeType: 'CLOTHING',
    sizes: ['S', 'M', 'L'],
    colors: ['Kem', 'Ô liu'],
    img: 'https://images.unsplash.com/photo-1596755094514-f87e34085b2c?auto=format&fit=crop&w=900&q=80',
  },

  {
    slug: 'ao-khoac-blazer-hai-hang-khuy',
    name: 'Áo Khoác Blazer Len Hai Hàng Khuy',
    cat: 'ao-khoac',
    brand: 'lucid-atelier',
    gender: 'UNISEX',
    price: 4850000,
    sizeType: 'CLOTHING',
    sizes: ['S', 'M', 'L'],
    colors: ['Đen', 'Kem'],
    img: 'https://images.unsplash.com/photo-1591047139829-d91aecb6caea?auto=format&fit=crop&w=900&q=80',
  },
  {
    slug: 'ao-khoac-trench-coat-solaire',
    name: 'Áo Khoác Trench Coat Dáng Dài Solaire',
    cat: 'ao-khoac',
    brand: 'solaire-paris',
    gender: 'WOMEN',
    price: 5900000,
    sizeType: 'CLOTHING',
    sizes: ['S', 'M'],
    colors: ['Kem', 'Nâu espresso'],
    img: 'https://images.unsplash.com/photo-1539533018447-63fcce2678e3?auto=format&fit=crop&w=900&q=80',
  },
  {
    slug: 'ao-khoac-bomber-da-lon-noir',
    name: 'Áo Khoác Bomber Da Lộn Noir',
    cat: 'ao-khoac',
    brand: 'noir-studio',
    gender: 'MEN',
    price: 5200000,
    sizeType: 'CLOTHING',
    sizes: ['M', 'L', 'XL'],
    colors: ['Nâu espresso', 'Đen'],
    img: 'https://images.unsplash.com/photo-1551028719-00167b16eac5?auto=format&fit=crop&w=900&q=80',
  },

  {
    slug: 'quan-tay-ong-suong-maison',
    name: 'Quần Tây Ống Suông Ly Đôi Maison',
    cat: 'quan-dai',
    brand: 'maison-verve',
    gender: 'MEN',
    price: 2150000,
    sizeType: 'CLOTHING',
    sizes: ['M', 'L', 'XL'],
    colors: ['Đen', 'Xám tro'],
    img: 'https://images.unsplash.com/photo-1624378439575-d8705ad7ae80?auto=format&fit=crop&w=900&q=80',
  },
  {
    slug: 'quan-dai-len-cap-cao-lucid',
    name: 'Quần Dài Len Cạp Cao LUCID',
    cat: 'quan-dai',
    brand: 'lucid-atelier',
    gender: 'WOMEN',
    price: 2290000,
    sizeType: 'CLOTHING',
    sizes: ['S', 'M', 'L'],
    colors: ['Kem', 'Đen'],
    img: 'https://images.unsplash.com/photo-1594633312681-425c7b97ccd1?auto=format&fit=crop&w=900&q=80',
  },
  {
    slug: 'quan-kaki-relaxed-kanso',
    name: 'Quần Dài Kaki Dáng Relaxed Kanso',
    cat: 'quan-dai',
    brand: 'kanso-tokyo',
    gender: 'UNISEX',
    price: 1790000,
    sizeType: 'CLOTHING',
    sizes: ['S', 'M', 'L'],
    colors: ['Ô liu', 'Xanh navy'],
    img: 'https://images.unsplash.com/photo-1473966968600-fa801b869a1a?auto=format&fit=crop&w=900&q=80',
  },

  {
    slug: 'quan-short-linen-may-do-lucid',
    name: 'Quần Short Linen May Đo LUCID',
    cat: 'quan-short',
    brand: 'lucid-atelier',
    gender: 'MEN',
    price: 1350000,
    sizeType: 'CLOTHING',
    sizes: ['M', 'L'],
    colors: ['Kem', 'Xanh navy'],
    img: 'https://images.unsplash.com/photo-1591195853828-11db59a44f6b?auto=format&fit=crop&w=900&q=80',
  },
  {
    slug: 'quan-short-cap-cao-solaire',
    name: 'Quần Short Cạp Cao Xếp Ly Solaire',
    cat: 'quan-short',
    brand: 'solaire-paris',
    gender: 'WOMEN',
    price: 1420000,
    sizeType: 'CLOTHING',
    sizes: ['S', 'M'],
    colors: ['Đen', 'Kem'],
    img: 'https://images.unsplash.com/photo-1582418702059-97ebafb35d09?auto=format&fit=crop&w=900&q=80',
  },

  {
    slug: 'that-lung-da-khoa-dong-aurelia',
    name: 'Thắt Lưng Da Bê Khóa Vàng Đồng Aurelia',
    cat: 'phu-kien',
    brand: 'aurelia-milano',
    gender: 'UNISEX',
    price: 1950000,
    sizeType: 'ONE_SIZE',
    sizes: ['ONE_SIZE'],
    colors: ['Đen', 'Nâu espresso'],
    img: 'https://images.unsplash.com/photo-1624222247344-550fb60583dc?auto=format&fit=crop&w=900&q=80',
  },
  {
    slug: 'khan-lua-vuong-lucid-signature',
    name: 'Khăn Lụa Vuông Họa Tiết Kiến Trúc LUCID',
    cat: 'phu-kien',
    brand: 'lucid-atelier',
    gender: 'WOMEN',
    price: 1490000,
    sizeType: 'ONE_SIZE',
    sizes: ['ONE_SIZE'],
    colors: ['Kem', 'Vàng đồng'],
    img: 'https://images.unsplash.com/photo-1601924994987-69e26d50dc26?auto=format&fit=crop&w=900&q=80',
  },
  {
    slug: 'kinh-mat-gong-acetate-noir',
    name: 'Kính Mát Gọng Acetate Noir',
    cat: 'phu-kien',
    brand: 'noir-studio',
    gender: 'UNISEX',
    price: 2650000,
    sizeType: 'ONE_SIZE',
    sizes: ['ONE_SIZE'],
    colors: ['Đen', 'Nâu espresso'],
    img: 'https://images.unsplash.com/photo-1511499767150-a48a237f0083?auto=format&fit=crop&w=900&q=80',
  },

  {
    slug: 'dam-midi-lua-bias-cut-lucid',
    name: 'Đầm Midi Lụa Cắt Xéo LUCID',
    cat: 'vay-va-dam',
    brand: 'lucid-atelier',
    gender: 'WOMEN',
    price: 3890000,
    sizeType: 'CLOTHING',
    sizes: ['S', 'M', 'L'],
    colors: ['Đen', 'Kem'],
    img: 'https://images.unsplash.com/photo-1595777457583-95e059d581b8?auto=format&fit=crop&w=900&q=80',
  },
  {
    slug: 'chan-vay-midi-xep-ly-solaire',
    name: 'Chân Váy Midi Xếp Ly Solaire',
    cat: 'vay-va-dam',
    brand: 'solaire-paris',
    gender: 'WOMEN',
    price: 2550000,
    sizeType: 'CLOTHING',
    sizes: ['S', 'M'],
    colors: ['Kem', 'Nâu espresso'],
    img: 'https://images.unsplash.com/photo-1583496661160-fb5886a0aaaa?auto=format&fit=crop&w=900&q=80',
  },

  {
    slug: 'giay-loafer-da-be-aurelia',
    name: 'Giày Loafer Da Bê Đế Khâu Aurelia',
    cat: 'giay-dep',
    brand: 'aurelia-milano',
    gender: 'MEN',
    price: 4650000,
    sizeType: 'SHOE',
    sizes: ['40', '41', '42', '43'],
    colors: ['Đen', 'Nâu espresso'],
    img: 'https://images.unsplash.com/photo-1614252235316-8c857d38b5f4?auto=format&fit=crop&w=900&q=80',
  },
  {
    slug: 'giay-slingback-got-thap-solaire',
    name: 'Giày Slingback Gót Thấp Solaire',
    cat: 'giay-dep',
    brand: 'solaire-paris',
    gender: 'WOMEN',
    price: 3750000,
    sizeType: 'SHOE',
    sizes: ['36', '37', '38', '39'],
    colors: ['Đen', 'Kem'],
    img: 'https://images.unsplash.com/photo-1543163521-1bf539c55dd2?auto=format&fit=crop&w=900&q=80',
  },
  {
    slug: 'giay-sneaker-da-minimal-kanso',
    name: 'Giày Sneaker Da Trơn Tối Giản Kanso',
    cat: 'giay-dep',
    brand: 'kanso-tokyo',
    gender: 'UNISEX',
    price: 3250000,
    sizeType: 'SHOE',
    sizes: ['38', '40', '42'],
    colors: ['Trắng', 'Đen'],
    img: 'https://images.unsplash.com/photo-1549298916-b41d501d3772?auto=format&fit=crop&w=900&q=80',
  },

  {
    slug: 'tui-tote-da-structured-aurelia',
    name: 'Túi Tote Da Cấu Trúc Aurelia',
    cat: 'tui-xach',
    brand: 'aurelia-milano',
    gender: 'WOMEN',
    price: 6850000,
    sizeType: 'ONE_SIZE',
    sizes: ['ONE_SIZE'],
    colors: ['Đen', 'Nâu espresso'],
    img: 'https://images.unsplash.com/photo-1584917865442-de89df76afd3?auto=format&fit=crop&w=900&q=80',
  },
  {
    slug: 'tui-deo-cheo-da-lucid-mono',
    name: 'Túi Đeo Chéo Da Nappa LUCID',
    cat: 'tui-xach',
    brand: 'lucid-atelier',
    gender: 'UNISEX',
    price: 5450000,
    sizeType: 'ONE_SIZE',
    sizes: ['ONE_SIZE'],
    colors: ['Đen', 'Kem'],
    img: 'https://images.unsplash.com/photo-1590874103328-eac38a683ce7?auto=format&fit=crop&w=900&q=80',
  },
  ...EXPANSION_PRODUCTS,
];

const DEMO_USERS = [
  {
    email: 'admin@lucid.local',
    fullName: 'Quản Trị Viên LUCID',
    phone: '0901000001',
    role: 'ADMIN',
  },
  {
    email: 'warehouse@lucid.local',
    fullName: 'Nhân Viên Kho LUCID',
    phone: '0901000002',
    role: 'WAREHOUSE_STAFF',
  },
  {
    email: 'orders@lucid.local',
    fullName: 'Nhân Viên Đơn Hàng LUCID',
    phone: '0901000003',
    role: 'ORDER_STAFF',
  },
  {
    email: 'promo@lucid.local',
    fullName: 'Nhân Viên Khuyến Mãi LUCID',
    phone: '0901000004',
    role: 'PROMOTION_STAFF',
  },
  {
    email: 'customer1@lucid.local',
    fullName: 'Nguyễn Minh Anh',
    phone: '0902000001',
    role: 'CUSTOMER',
  },
  {
    email: 'customer2@lucid.local',
    fullName: 'Trần Hoàng Nam',
    phone: '0902000002',
    role: 'CUSTOMER',
  },
];

export async function runSeed({
  target = 'dev',
  skipRoles = process.env.SKIP_DB_ROLES === 'true',
} = {}) {
  if (!skipRoles) {
    await setupRolesAndGrants({ target });
  }

  const demoPassword = process.env.SEED_DEMO_PASSWORD;
  if (!demoPassword) {
    throw new Error('SEED_DEMO_PASSWORD missing in local environment.');
  }

  const passwordHash = await hashPassword(demoPassword);
  const client = new pg.Client(getMigrationDbConfig(target));
  await client.connect();

  try {
    await client.query('BEGIN');

    // 1. Roles
    const roleMap = new Map();
    for (const [code, name] of ROLES) {
      const res = await client.query(
        `INSERT INTO roles (role_code, role_name)
         VALUES ($1, $2)
         ON CONFLICT (role_code) DO UPDATE SET role_name = EXCLUDED.role_name
         RETURNING role_id, role_code`,
        [code, name]
      );
      roleMap.set(res.rows[0].role_code, res.rows[0].role_id);
    }

    // 2. Categories (9 danh mục chính)
    const catMap = new Map();
    for (const [name, slug, sortOrder] of CATEGORIES) {
      const res = await client.query(
        `INSERT INTO categories (name, slug, sort_order, status)
         VALUES ($1, $2, $3, 'ACTIVE')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, sort_order = EXCLUDED.sort_order
         RETURNING category_id, slug`,
        [name, slug, sortOrder]
      );
      catMap.set(res.rows[0].slug, res.rows[0].category_id);
    }

    // 3. Brands
    const brandMap = new Map();
    for (const [name, slug, description] of BRANDS) {
      const res = await client.query(
        `INSERT INTO brands (name, slug, description, status)
         VALUES ($1, $2, $3, 'ACTIVE')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description
         RETURNING brand_id, slug`,
        [name, slug, description]
      );
      brandMap.set(res.rows[0].slug, res.rows[0].brand_id);
    }

    // 4. Colors
    const colorMap = new Map();
    for (const [name, hexCode] of COLORS) {
      const res = await client.query(
        `INSERT INTO colors (name, hex_code)
         VALUES ($1, $2)
         ON CONFLICT (name) DO UPDATE SET hex_code = EXCLUDED.hex_code
         RETURNING color_id, name`,
        [name, hexCode]
      );
      colorMap.set(res.rows[0].name, res.rows[0].color_id);
    }

    // 5. Sizes
    const sizeMap = new Map();
    for (const [code, type, sortOrder] of SIZES) {
      const res = await client.query(
        `INSERT INTO sizes (size_code, size_type, sort_order)
         VALUES ($1, $2, $3)
         ON CONFLICT (size_type, size_code) DO UPDATE SET sort_order = EXCLUDED.sort_order
         RETURNING size_id, size_type, size_code`,
        [code, type, sortOrder]
      );
      sizeMap.set(`${type}:${code}`, res.rows[0].size_id);
    }

    // 6. Suppliers (idempotent check by email)
    for (const [name, phone, email, address] of SUPPLIERS) {
      const ex = await client.query('SELECT supplier_id FROM suppliers WHERE email = $1', [email]);
      if (ex.rowCount === 0) {
        await client.query(
          `INSERT INTO suppliers (name, phone, email, address, status)
           VALUES ($1, $2, $3, $4, 'ACTIVE')`,
          [name, phone, email, address]
        );
      } else {
        await client.query(
          'UPDATE suppliers SET name = $1, phone = $2, address = $3 WHERE supplier_id = $4',
          [name, phone, address, ex.rows[0].supplier_id]
        );
      }
    }

    // 7. Products + Variants + 1-1 Inventory (on_hand=0; tồn kho đầu kỳ sẽ nhập qua chứng từ ở T09!) + Images
    let skuCounter = 1;
    let productsCount = 0;
    let variantsCount = 0;
    for (const p of PRODUCTS) {
      const prodRes = await client.query(
        `INSERT INTO products (category_id, brand_id, name, slug, description, gender, status)
         SELECT $1, $2, $3, $4, $5, $6,
           CASE WHEN c.status = 'ACTIVE' AND b.status = 'ACTIVE' THEN 'ACTIVE' ELSE 'INACTIVE' END
         FROM categories c CROSS JOIN brands b WHERE c.category_id = $1 AND b.brand_id = $2
         ON CONFLICT (slug) DO UPDATE SET category_id = EXCLUDED.category_id, name = EXCLUDED.name, description = EXCLUDED.description
         RETURNING product_id`,
        [
          catMap.get(p.cat),
          brandMap.get(p.brand),
          p.name,
          p.slug,
          `${p.name} — thiết kế tối giản sang trọng với chất liệu tuyển chọn và đường may tinh xảo dành cho tủ đồ đương đại.`,
          p.gender,
        ]
      );
      const productId = prodRes.rows[0].product_id;
      productsCount++;

      // Primary & extra gallery images (idempotent)
      const gallery = [p.img, ...(Array.isArray(p.extraImgs) ? p.extraImgs : [])];
      for (let gIdx = 0; gIdx < gallery.length; gIdx++) {
        const sortOrder = gIdx + 1;
        const imgEx = await client.query(
          'SELECT 1 FROM product_images WHERE product_id = $1 AND image_url = $2',
          [productId, gallery[gIdx]]
        );
        if (imgEx.rowCount === 0) {
          await client.query(
            `INSERT INTO product_images (product_id, image_url, alt_text, sort_order, is_primary)
             VALUES ($1, $2, $3, $4, $5 AND NOT EXISTS(SELECT 1 FROM product_images WHERE product_id=$1 AND is_primary))`,
            [productId, gallery[gIdx], p.name, sortOrder, sortOrder === 1]
          );
        }
      }

      for (const colorName of p.colors) {
        for (const sizeCode of p.sizes) {
          const sku = `LUC-${String(skuCounter).padStart(4, '0')}`;
          skuCounter++;
          const varRes = await client.query(
            `INSERT INTO product_variants (product_id, color_id, size_id, sku, selling_price, status)
             SELECT $1, $2, $3, $4, $5,
               CASE WHEN p.status = 'ACTIVE' AND b.status = 'ACTIVE' AND c.status = 'ACTIVE'
                     AND color.status = 'ACTIVE' AND size.status = 'ACTIVE' THEN 'ACTIVE' ELSE 'INACTIVE' END
             FROM products p JOIN brands b USING (brand_id) JOIN categories c USING (category_id)
             CROSS JOIN colors color CROSS JOIN sizes size
             WHERE p.product_id = $1 AND color.color_id = $2 AND size.size_id = $3
             ON CONFLICT (product_id, color_id, size_id) DO UPDATE SET selling_price = EXCLUDED.selling_price
             RETURNING variant_id`,
            [
              productId,
              colorMap.get(colorName),
              sizeMap.get(`${p.sizeType}:${sizeCode}`),
              sku,
              p.price.toFixed(2),
            ]
          );
          const variantId = varRes.rows[0].variant_id;
          variantsCount++;

          await client.query(
            `INSERT INTO inventory (variant_id, quantity_on_hand, quantity_reserved, average_cost, low_stock_threshold)
             VALUES ($1, 0, 0, 0.0000, 5)
             ON CONFLICT (variant_id) DO NOTHING`,
            [variantId]
          );
        }
      }
    }

    // 8. Demo Users covering all 5 roles + addresses for customers
    for (const u of DEMO_USERS) {
      const uRes = await client.query(
        `INSERT INTO users (email, password_hash, full_name, phone, status)
         VALUES ($1, $2, $3, $4, 'ACTIVE')
         ON CONFLICT (email) DO UPDATE
           SET password_hash = EXCLUDED.password_hash,
               full_name = EXCLUDED.full_name,
               phone = EXCLUDED.phone,
               status = 'ACTIVE'
         RETURNING user_id`,
        [u.email.toLowerCase(), passwordHash, u.fullName, u.phone]
      );
      const userId = uRes.rows[0].user_id;
      await client.query(
        `INSERT INTO user_roles (user_id, role_id)
         VALUES ($1, $2)
         ON CONFLICT (user_id, role_id) DO NOTHING`,
        [userId, roleMap.get(u.role)]
      );

      if (u.role === 'CUSTOMER') {
        const addrEx = await client.query('SELECT 1 FROM addresses WHERE user_id = $1', [userId]);
        if (addrEx.rowCount === 0) {
          await client.query(
            `INSERT INTO addresses (user_id, recipient_name, phone, province, district, ward, street_address, is_default)
             VALUES ($1, $2, $3, 'TP. Hồ Chí Minh', 'Quận 1', 'Phường Bến Nghé', '128 Đồng Khởi', TRUE)`,
            [userId, u.fullName, u.phone]
          );
        } else {
          await client.query(
            `UPDATE addresses
             SET recipient_name = $1,
                 street_address = REPLACE(street_address, ' (Địa chỉ mẫu)', '')
             WHERE user_id = $2`,
            [u.fullName, userId]
          );
        }
      }
    }

    await client.query('COMMIT');
    return { target, productsCount, variantsCount, usersCount: DEMO_USERS.length };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    await client.end();
  }
}

const isCli =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCli) {
  const targetArg = process.argv.find((a) => a.startsWith('--target='));
  const target = targetArg ? targetArg.split('=')[1] : 'dev';
  runSeed({ target })
    .then((res) => {
      console.log(
        `[LUCID Seed] target=${res.target} products=${res.productsCount} variants=${res.variantsCount} demoUsers=${res.usersCount}`
      );
    })
    .catch((err) => {
      console.error('[LUCID Seed] ERROR:', err.message);
      process.exit(1);
    });
}
