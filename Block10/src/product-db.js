import { products as seedProducts } from './contract.js';

export function openProductDatabase(sessionId) {
  const key = 'shoplite:products:' + sessionId;
  let products = seedProducts;
  try {
    const stored = JSON.parse(localStorage.getItem(key));
    if (Array.isArray(stored)) products = stored;
  } catch {
    // Use the demo data when storage cannot be read.
  }

  function change(action, value) {
    const id = value?.id;
    if ((id || action === 'delete') && !products.some(product => product.id === id)) {
      throw new Error('Sản phẩm không còn tồn tại.');
    }
    let next;
    if (action === 'delete') {
      next = products.filter(product => product.id !== id);
    } else {
      const field = name => typeof value?.[name] === 'string' ? value[name].trim() : '';
      const sku = field('sku').toUpperCase();
      const name = field('name');
      const image = field('image') || '📦';
      const description = field('description');
      const price = value?.price;
      if (!/^[A-Z0-9_-]{1,32}$/.test(sku) || !name || name.length > 100 ||
          image.length > 16 || description.length > 500 ||
          !Number.isSafeInteger(price) || price < 0 || price > 1000000000) {
        throw new Error('Kiểm tra tên, SKU, giá, biểu tượng và mô tả.');
      }
      if (products.some(product => product.sku === sku && product.id !== id)) {
        throw new Error('SKU đã tồn tại.');
      }
      if (!id && products.length >= 1000) throw new Error('Đã đạt giới hạn 1.000 sản phẩm.');
      const product = { id: id || crypto.randomUUID(), sku, name, price, image, description };
      next = id ? products.map(item => item.id === id ? product : item) : [...products, product];
    }
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      throw new Error('Trình duyệt không lưu được dữ liệu sản phẩm.');
    }
    products = next;
  }
  return { list: () => products, change };
}
