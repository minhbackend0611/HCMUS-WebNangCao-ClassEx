export const slots = ['catalog', 'cart', 'detail'];
export const contractVersion = 1;
export const designVersion = '1';
export const shared = { clsx: '2.1.1' };
export const products = [
  { id: 'p1', sku: 'DESK-01', name: 'Đèn bàn Orbit', price: 450000, image: '💡', description: 'Đèn LED đọc sách với ba mức sáng và chân đế nhỏ gọn.' },
  { id: 'p2', sku: 'BOOK-02', name: 'Sổ tay Grid', price: 95000, image: '📓', description: 'Sổ kẻ ô vuông, giấy dày, phù hợp để ghi chép hằng ngày.' },
  { id: 'p3', sku: 'MUG-03', name: 'Cốc gốm Clay', price: 180000, image: '☕', description: 'Cốc gốm men mờ, dung tích 350 ml.' },
];
export const money = value => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value);

const integer = (value, min) => Number.isSafeInteger(value) && value >= min;
export function validEvent(type, value, inventory = products) {
  if (!value || typeof value !== 'object') return false;
  const keys = Object.keys(value).length;
  switch (type) {
    case 'product:selected:v1':
      return keys === 1 && inventory.some(product => product.id === value.productId);
    case 'cart:add:v1':
      return keys === 2 && integer(value.quantity, 1) && value.quantity <= 99 &&
        (('productId' in value && !('sku' in value) && inventory.some(product => product.id === value.productId)) ||
         ('sku' in value && !('productId' in value) && inventory.some(product => product.sku === value.sku)));
    case 'cart:updated:v1':
      return keys === 2 && integer(value.count, 0) && integer(value.total, 0);
    default:
      return false;
  }
}

export const scenarios = {
  H0: 'Bình thường', F1: 'Cart trả 404', F2: 'Detail quá hạn', F3: 'Cart lỗi mount',
  F4: 'Catalog lỗi render', F5: 'Sai contract', F6: 'Detail lệch thứ tự',
  F7: 'Gate từ chối', F8: 'Cart lỗi sau release',
};
export const stages = {
  healthy: { catalog: 'v1', cart: 'v1', detail: 'v1' },
  expand: { catalog: 'v1', cart: 'v2', detail: 'v1' },
  migrate: { catalog: 'v2', cart: 'v2', detail: 'v1' },
  contract: { catalog: 'v2', cart: 'v3', detail: 'v1' },
  'bad-release': { catalog: 'v1', cart: 'v2-bad', detail: 'v1' },
};
export const entryFor = (slot, version) => 'remotes/' + slot + '/' + version + '/entry.js';

export function gateIssues(candidate) {
  const issues = [];
  if (candidate.contractVersion !== contractVersion || !candidate.contractExports) issues.push('CONTRACT');
  if (candidate.sharedVersion !== shared.clsx || !candidate.sharedExternal) issues.push('DEPENDENCY');
  if (candidate.designVersion !== designVersion) issues.push('DESIGN_TOKENS');
  if (!candidate.scopedCss) issues.push('CSS_SCOPE');
  return issues;
}
export const gateFixture = {
  contractVersion, contractExports: true, sharedVersion: '0.0.0', sharedExternal: true,
  designVersion: '0', scopedCss: false,
};
