import { app } from "./app.js";
import { logger } from "./middlewares/logger.js";
import * as dotenv from "dotenv";

dotenv.config();

const PORT = Number(process.env.PORT || 3000);

app.listen(PORT, () => {
  logger.info(`Server is running at http://localhost:${PORT}`);
  logger.info(`Swagger UI documentation available at http://localhost:${PORT}/docs`);
});
