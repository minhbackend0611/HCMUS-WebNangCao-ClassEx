import express from "express";
import swaggerUi from "swagger-ui-express";
import { requestIdMiddleware } from "./middlewares/requestId.js";
import { httpLogger } from "./middlewares/logger.js";
import { errorHandler } from "./middlewares/errorHandler.js";
import { productRouter } from "./routes/product.routes.js";
import { cartRouter } from "./routes/cart.routes.js";
import { generateOpenApiDocument } from "./docs/openapi.js";

export const app = express();

// 1. Request ID & Logging
app.use(requestIdMiddleware);
app.use(httpLogger);

// 2. Body Parser
app.use(express.json());

// 3. OpenAPI Documentation
const openApiDoc = generateOpenApiDocument();
app.get("/docs/openapi.json", (_req, res) => {
  res.json(openApiDoc);
});
app.use("/docs", swaggerUi.serve, swaggerUi.setup(openApiDoc));

// 4. API Routes
app.use("/products", productRouter);
app.use("/carts", cartRouter);

// 5. Catch-all for unknown routes (404)
app.use((req, res) => {
  res.status(404).json({
    code: "NOT_FOUND",
    message: `Route ${req.method} ${req.originalUrl} not found`,
    request_id: req.id,
  });
});

// 6. Central Error Handler
app.use(errorHandler);
