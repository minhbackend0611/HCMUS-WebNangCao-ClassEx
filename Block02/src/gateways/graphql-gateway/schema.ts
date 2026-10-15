import { buildSchema } from 'graphql';

export const typeDefs = `
  type User {
    id: ID!
    name: String!
    email: String!
    avatarUrl: String
  }

  type Product {
    id: ID!
    name: String!
    price: Float!
    thumbnailUrl: String
    category: String
    description: String
    inStock: Boolean
  }

  type OrderItem {
    productId: ID!
    quantity: Int!
    price: Float!
    product: Product
  }

  type Order {
    id: ID!
    userId: ID!
    status: String!
    totalAmount: Float!
    createdAt: String!
    items: [OrderItem!]!
  }

  type MobileOrderItem {
    orderId: ID!
    status: String!
    productName: String
    thumbnailUrl: String
  }

  type WebDashboard {
    user: User
    orders: [Order!]!
  }

  type Query {
    webDashboard(userId: ID!): WebDashboard
    mobileOrders(userId: ID!): [MobileOrderItem!]!
  }
`;

export const schema = buildSchema(typeDefs);
