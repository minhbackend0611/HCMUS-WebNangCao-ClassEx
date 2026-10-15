export interface User {
  id: string;
  name: string;
  email: string;
  avatarUrl: string;
}

export interface OrderItem {
  productId: string;
  quantity: number;
  price: number;
}

export interface Order {
  id: string;
  userId: string;
  status: 'pending' | 'shipping' | 'completed' | 'cancelled';
  totalAmount: number;
  createdAt: string;
  items: OrderItem[];
}

export interface Product {
  id: string;
  name: string;
  price: number;
  thumbnailUrl: string;
  category: string;
  description: string;
  inStock: boolean;
}

export interface EnrichedOrderItem extends OrderItem {
  product: Product | null;
  productError?: string;
}

export interface EnrichedOrder extends Omit<Order, 'items'> {
  items: EnrichedOrderItem[];
}

export interface WebDashboardResponse {
  user: User | null;
  orders: EnrichedOrder[];
  errors?: Array<{
    target: string;
    message: string;
  }>;
}

export interface MobileOrderItemResponse {
  orderId: string;
  status: string;
  productName: string | null;
  thumbnailUrl: string | null;
  error?: string;
}

export interface TraceMetrics {
  traceId: string;
  clientRequests: number;
  serviceCalls: {
    userService: number;
    orderService: number;
    productService: number;
  };
  dbQueries: {
    userDb: number;
    orderDb: number;
    productDb: number;
  };
  details: string[];
}
