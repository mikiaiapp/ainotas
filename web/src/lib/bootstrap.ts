import { assertConfig } from "./config";
import { startWorker } from "./queue";

export function bootstrap() {
  assertConfig(); // no ALLOWED_EMAILS / APP_URL / JWT_SECRET -> the server does not start
  startWorker();
}
