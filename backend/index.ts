import "dotenv/config";
import "./src/queues/analytics.worker.js";
import app from "./src/app.js";

const PORT = process.env["PORT"] ?? 3000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
