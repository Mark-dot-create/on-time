import type { IncomingMessage, ServerResponse } from "node:http";
import { loadEnv, type ViteDevServer } from "vite";
import { defineConfig } from "vitest/config";

type ServerRoute = (
  request: IncomingMessage,
  response: ServerResponse,
) => void | Promise<void>;

/**
 * While developing, the app's server code (in server/) runs inside Vite's dev
 * server. Vite loads it the same way it loads the app, so edits apply at once.
 */
function serverRoute(
  server: ViteDevServer,
  modulePath: string,
  handlerName: string,
) {
  return async (
    request: IncomingMessage,
    response: ServerResponse,
    next: (error?: unknown) => void,
  ) => {
    try {
      const module = await server.ssrLoadModule(modulePath);
      await (module[handlerName] as ServerRoute)(request, response);
    } catch (error) {
      next(error);
    }
  };
}

export default defineConfig({
  plugins: [
    {
      name: "app-server-routes",
      configureServer(server) {
        // Server code reads its secrets from process.env, as it does on
        // Vercel. Only the ones it uses are taken from .env.
        Object.assign(
          process.env,
          loadEnv(server.config.mode, server.config.root, [
            "ASSISTANT_UNLIMITED_USERS",
            "GEMINI_API_KEY",
            "GOOGLE_ROUTES_API_KEY",
            "MTD_API_KEY",
            "SUPABASE_SECRET_KEY",
            "VAPID_PRIVATE_KEY",
            "CRON_SECRET",
          ]),
        );
        server.middlewares.use(
          "/api/assistant",
          serverRoute(
            server,
            "/server/assistantApi.ts",
            "handleAssistantRequest",
          ),
        );
        server.middlewares.use(
          "/api/bus-trip",
          serverRoute(server, "/server/busApi.ts", "handleBusTripRequest"),
        );
        server.middlewares.use(
          "/api/canvas-feed",
          serverRoute(
            server,
            "/server/canvasApi.ts",
            "handleCanvasFeedRequest",
          ),
        );
        server.middlewares.use(
          "/api/delete-account",
          serverRoute(
            server,
            "/server/accountApi.ts",
            "handleDeleteAccountRequest",
          ),
        );
        server.middlewares.use(
          "/api/send-reminders",
          serverRoute(
            server,
            "/server/remindersApi.ts",
            "handleSendRemindersRequest",
          ),
        );
      },
    },
  ],
  test: {
    include: ["src/**/*.test.ts", "server/**/*.test.ts", "tests/**/*.test.ts"],
    // The app is for Champaign-Urbana; tests that turn UTC times from Canvas
    // into local times should give the same answer on any computer.
    env: { TZ: "America/Chicago" },
  },
});
