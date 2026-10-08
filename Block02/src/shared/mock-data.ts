import type { User, Product, Order } from './types.js';

export const USERS: User[] = [
  {
    id: 'usr_1',
    name: 'Nguyễn Văn A',
    email: 'nguyenvana@example.com',
    avatarUrl: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150',
  },
  {
    id: 'usr_2',
    name: 'Trần Thị B',
    email: 'tranthib@example.com',
    avatarUrl: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150',
  },
];

export const ALL_PRODUCTS: Product[] = [
  {
    id: 'prod_1',
    name: 'Chuột Không Dây Logitech MX Master 3S',
    price: 2490000,
    thumbnailUrl: 'https://images.unsplash.com/photo-1527864550417-7fd91fc51a46?w=200',
    category: 'Accessories',
    description: 'Chuột công thái học cao cấp với độ ồn cực thấp và cảm biến 8000 DPI.',
    inStock: true,
  },
  {
    id: 'prod_2',
    name: 'Bàn Phím Cơ Keychron K2 Pro QMK/VIA',
    price: 2190000,
    thumbnailUrl: 'https://images.unsplash.com/photo-1587829741301-dc798b83add3?w=200',
    category: 'Keyboards',
    description: 'Bàn phím cơ không dây layout 75% hỗ trợ tùy biến phím QMK/VIA.',
    inStock: true,
  },
  {
    id: 'prod_3',
    name: 'Màn Hình Dell UltraSharp U2723QE 4K IPS Black',
    price: 12890000,
    thumbnailUrl: 'https://images.unsplash.com/photo-1527443224154-c4a3942d3acf?w=200',
    category: 'Monitors',
    description: 'Màn hình 27 inch 4K chuẩn màu đồ họa với công nghệ IPS Black tỉ lệ tương phản 2000:1.',
    inStock: true,
  },
  {
    id: 'prod_4',
    name: 'Tai Nghe Chống Ồn Sony WH-1000XM5',
    price: 7990000,
    thumbnailUrl: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=200',
    category: 'Audio',
    description: 'Khả năng chống ồn đỉnh cao hàng đầu ngành với 8 micro và 2 bộ xử lý.',
    inStock: true,
  },
  {
    id: 'prod_5',
    name: 'Webcam Logitech Brio 4K Ultra HD',
    price: 4350000,
    thumbnailUrl: 'https://images.unsplash.com/photo-1588508065123-287b28e013da?w=200',
    category: 'Cameras',
    description: 'Webcam chất lượng 4K với HDR và hỗ trợ Windows Hello mở khóa khuôn mặt.',
    inStock: true,
  },
  {
    id: 'prod_6',
    name: 'Đèn Treo Màn Hình BenQ ScreenBar Halo',
    price: 4290000,
    thumbnailUrl: 'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?w=200',
    category: 'Lighting',
    description: 'Đèn treo màn hình chống chói tích hợp đèn nền không gian và núm xoay điều khiển không dây.',
    inStock: true,
  },
  {
    id: 'prod_7',
    name: 'Ghế Công Thái Học Herman Miller Aeron Remastered',
    price: 36500000,
    thumbnailUrl: 'https://images.unsplash.com/photo-1580481077195-c96767eb2e3a?w=200',
    category: 'Chairs',
    description: 'Ghế công thái học huyền thoại nâng đỡ cột sống hoàn hảo chuẩn văn phòng hiện đại.',
    inStock: true,
  },
  {
    id: 'prod_8',
    name: 'Hub CalDigit TS4 Thunderbolt 4 Dock 18-in-1',
    price: 10500000,
    thumbnailUrl: 'https://images.unsplash.com/photo-1625842268584-8f3296236761?w=200',
    category: 'Docks',
    description: 'Trạm kết nối 18 cổng Thunderbolt 4 sạc công suất 98W cho mọi dòng laptop.',
    inStock: true,
  },
];

// 3 unique products for Small Dataset
export const SMALL_PRODUCTS = ALL_PRODUCTS.slice(0, 3);

// 8 unique products for Large Dataset
export const LARGE_PRODUCTS = ALL_PRODUCTS;

// 10 Orders for Small Dataset (Reusing 3 products)
export function generateSmallOrders(userId: string = 'usr_1'): Order[] {
  const statuses: Order['status'][] = ['completed', 'shipping', 'pending', 'completed'];
  const orders: Order[] = [];
  
  // 10 orders with repeating products (prod_1, prod_2, prod_3)
  const pattern = [
    [{ pId: 'prod_1', qty: 1 }],
    [{ pId: 'prod_2', qty: 1 }],
    [{ pId: 'prod_1', qty: 2 }, { pId: 'prod_3', qty: 1 }],
    [{ pId: 'prod_3', qty: 1 }],
    [{ pId: 'prod_2', qty: 1 }, { pId: 'prod_1', qty: 1 }],
    [{ pId: 'prod_1', qty: 1 }],
    [{ pId: 'prod_2', qty: 2 }],
    [{ pId: 'prod_3', qty: 1 }, { pId: 'prod_2', qty: 1 }],
    [{ pId: 'prod_1', qty: 1 }],
    [{ pId: 'prod_3', qty: 1 }],
  ];

  for (let i = 0; i < 10; i++) {
    const pItems = pattern[i];
    let total = 0;
    const items = pItems.map(pi => {
      const prod = ALL_PRODUCTS.find(p => p.id === pi.pId)!;
      const price = prod.price;
      total += price * pi.qty;
      return {
        productId: pi.pId,
        quantity: pi.qty,
        price,
      };
    });

    orders.push({
      id: `ord_s${String(i + 1).padStart(2, '0')}`,
      userId,
      status: statuses[i % statuses.length],
      totalAmount: total,
      createdAt: new Date(Date.now() - (10 - i) * 86400000).toISOString(),
      items,
    });
  }

  return orders;
}

// 50 Orders for Large Dataset (Reusing 8 products)
export function generateLargeOrders(userId: string = 'usr_2'): Order[] {
  const statuses: Order['status'][] = ['completed', 'shipping', 'pending', 'cancelled'];
  const orders: Order[] = [];
  const prodIds = LARGE_PRODUCTS.map(p => p.id);

  for (let i = 0; i < 50; i++) {
    const numItems = (i % 3) + 1; // 1 to 3 items per order
    const selectedProdIds = new Set<string>();
    while (selectedProdIds.size < numItems) {
      // Pick products in repeating pseudo-deterministic sequence
      const idx = (i * 3 + selectedProdIds.size * 2) % prodIds.length;
      selectedProdIds.add(prodIds[idx]);
    }

    let total = 0;
    const items = Array.from(selectedProdIds).map((pId, idx) => {
      const prod = ALL_PRODUCTS.find(p => p.id === pId)!;
      const qty = ((i + idx) % 2) + 1;
      const price = prod.price;
      total += price * qty;
      return {
        productId: pId,
        quantity: qty,
        price,
      };
    });

    orders.push({
      id: `ord_l${String(i + 1).padStart(2, '0')}`,
      userId,
      status: statuses[i % statuses.length],
      totalAmount: total,
      createdAt: new Date(Date.now() - (50 - i) * 43200000).toISOString(),
      items,
    });
  }

  return orders;
}
