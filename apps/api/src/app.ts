import fs from "node:fs";
import path from "node:path";
import express, { type Express } from "express";
import helmet from "helmet";
import cors from "cors";
import { corsOrigins, getEnv, getProjectRoot } from "@kairos/config";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import { apiRouter } from "./routes";
import { asrQueueLength } from "./services/asr";

const webDist = path.join(getProjectRoot(), "apps", "web", "dist");

export function createApp(): Express {
  const env = getEnv();
  const app = express();

  app.set("trust proxy", 1);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          // The web app plays a user's own recordings from blob: URLs.
          mediaSrc: ["'self'", "blob:"],
        },
      },
    }),
  );
  app.use(cors({ origin: corsOrigins(env), credentials: true }));

  app.get("/health", (_req, res) => {
    // sttQueue: recordings waiting for speech-to-text. Steadily above 3 means the server is too slow for the traffic.
    res.status(200).json({ ok: true, sttQueue: asrQueueLength() });
  });

  // Body parsers are attached per route: JSON routes get a small limit and
  // the take upload gets a raw audio parser.
  app.use("/api", apiRouter());
  app.use("/api", notFoundHandler);

  // In production the API also serves the built web fallback app from one host.
  if (fs.existsSync(path.join(webDist, "index.html"))) {
    app.use(express.static(webDist, { index: false, maxAge: "1h" }));
    app.get("*", (_req, res) => {
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(path.join(webDist, "index.html"));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
