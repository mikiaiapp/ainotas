// Runs once when the server starts: checks the required account settings and starts the background worker.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { bootstrap } = await import("./lib/bootstrap");
  bootstrap();
}
