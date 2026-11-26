export const inventory = [
  { id: 'T-03', name: 'Hồng trà', category: 'tea', price: 75000 },
  { id: 'T-02', name: 'Trà xanh', category: 'tea', price: 65000 },
  { id: 'T-01', name: 'Trà ô long', category: 'tea', price: 95000 },
  { id: 'C-01', name: 'Cà phê rang', category: 'coffee', price: 120000 },
];

export const variants = {
  catalog: ['1.4.0', '1.5.0', '1.6.0', '1.6.1', '1.7.0'],
  cart: ['1.3.0', '1.4.0', '1.4.1', '1.5.0', '1.5.1', '2.0.0'],
};

export const baseline = { catalog: '1.4.0', cart: '1.3.0' };
export const versionRoot = (remote, version) => `remotes/${remote}/${version}`;

export const shellMeta = {
  contractMajors: [1],
  routes: { catalog: '/products', cart: '/cart' },
  shared: {
    '@shop/ds': '3.2.0',
    '@shop/ui-react': '19.2.0',
    '@shop/ui-angular': '21.0.0',
  },
};
