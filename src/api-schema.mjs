import pkg from "../package.json" with { type: "json" };
import { COMMANDS } from "./game.mjs";
const parameters = {
  forward: {
    distance: { type: "number", minimum: 1, maximum: 20, default: 5 },
  },
  reverse: {
    distance: { type: "number", minimum: 1, maximum: 20, default: 5 },
  },
  steerLeft: {
    angleDeg: { type: "number", minimum: 1, maximum: 10, default: 10 },
  },
  steerRight: {
    angleDeg: { type: "number", minimum: 1, maximum: 10, default: 10 },
  },
  honk: {
    durationMs: { type: "number", minimum: 100, maximum: 1000, default: 300 },
  },
  lights: { enabled: { type: "boolean" } },
};
export const commandSchema = {
  type: "object",
  additionalProperties: false,
  required: ["payload"],
  properties: {
    requestId: { type: "string", minLength: 1, maxLength: 128 },
    expectedLevelInstanceId: { type: "string", minLength: 1, maxLength: 128 },
    expectedAttemptId: { type: "string", minLength: 1, maxLength: 128 },
    payload: {
      oneOf: COMMANDS.map((command) => ({
        type: "object",
        additionalProperties: false,
        required: ["command", "user"],
        properties: {
          command: { const: command },
          user: { type: "string", minLength: 1, maxLength: 48 },
          userGuid: {
            type: "string",
            description:
              "Required UUID when USE_USER_GUID=true; ignored for identity otherwise.",
          },
          ...parameters[command],
        },
      })),
    },
  },
};
const response = (description) => ({ description });
export const openapi = {
  openapi: "3.1.0",
  info: {
    title: "API Golf Cart",
    version: pkg.version,
    description:
      "One shared cart. Viewing is open. Controller commands require the integration token; admin test commands use the password session. Admin mutations require a session cookie and X-CSRF-Token from admin/state.",
  },
  components: {
    securitySchemes: {
      controller: { type: "http", scheme: "bearer" },
      adminSession: { type: "apiKey", in: "cookie", name: "cart_session" },
    },
  },
  paths: {},
};
for (const [path, method, summary] of [
  ["/api/v1/state", "get", "Current authoritative snapshot and live feed"],
  ["/api/v1/level", "get", "Current saved course geometry"],
  ["/api/v1/config", "get", "Public effective limits"],
  ["/healthz", "get", "Process health"],
  ["/readyz", "get", "Storage/game readiness"],
  ["/api/v1/commands/{id}", "get", "Recent result (10-minute lifetime)"],
  [
    "/api/v1/admin/state",
    "get",
    "Admin players, effective settings, status and CSRF token",
  ],
  ["/api/v1/admin/login", "post", "Start password session"],
  ["/api/v1/admin/logout", "post", "End session"],
  [
    "/api/v1/admin/actions",
    "post",
    "stop, pause, resume, restart, skip, newRun",
  ],
]) {
  openapi.paths[path] = {
    [method]: {
      summary,
      responses: {
        200: response("Success"),
        400: response("Invalid request"),
        401: response("Authentication required"),
        403: response("Cross-site request or CSRF rejected"),
        409: response("Lifecycle conflict"),
        429: response("Rate limited"),
        503: response("Storage unavailable"),
      },
    },
  };
  if (path.includes("admin") && !path.endsWith("login"))
    openapi.paths[path][method].security = [{ adminSession: [] }];
}
openapi.paths["/api/v1/commands/{id}"].get.parameters = [
  { name: "id", in: "path", required: true, schema: { type: "string" } },
];
openapi.paths["/api/v1/commands/{id}"].get.responses[404] = response(
  "Result unknown or expired; no durable history",
);
openapi.paths["/api/v1/commands"] = {
  post: {
    summary: "Admit one player command",
    security: [{ controller: [] }],
    requestBody: {
      required: true,
      content: { "application/json": { schema: commandSchema } },
    },
    responses: {
      202: {
        description:
          "Accepted, possibly already returned for an identical retry",
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: {
                id: { type: "string" },
                status: { const: "accepted" },
                acceptedAt: { type: "number" },
                nextAllowedAt: { type: "number" },
                runId: { type: "string" },
                levelInstanceId: { type: "string" },
                attemptId: { type: "string" },
              },
            },
          },
        },
      },
      400: response("Invalid JSON/envelope/identity/parameter"),
      401: response("Missing/invalid Bearer token"),
      409: response("Changed retry body, stale context, or inactive phase"),
      413: response("Body exceeds 8192 bytes"),
      415: response("JSON content type required"),
      429: {
        description:
          "USER_COOLDOWN, QUEUE_BUSY or global limit. retryAfterMs in body; Retry-After rounds up to seconds.",
        headers: { "Retry-After": { schema: { type: "integer" } } },
      },
      503: response("Storage unavailable; no admission"),
    },
  },
};
openapi.paths["/api/v1/admin/login"].post.requestBody = {
  required: true,
  content: {
    "application/json": {
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["password"],
        properties: { password: { type: "string" } },
      },
    },
  },
};
openapi.paths["/api/v1/admin/actions"].post.requestBody = {
  required: true,
  content: {
    "application/json": {
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["action"],
        properties: {
          action: {
            enum: ["stop", "pause", "resume", "restart", "skip", "newRun"],
          },
          seed: { type: "string", maxLength: 128 },
        },
      },
    },
  },
};
openapi.paths["/ws"] = {
  get: {
    summary:
      "Read-only WebSocket: full current state on connect, then state snapshots, accepted/result/lifecycle and ephemeral honk events",
    responses: {
      101: { description: "WebSocket upgrade" },
      400: { description: "Invalid WebSocket upgrade" },
    },
  },
};
for (const path of ["/api/v1/admin/actions", "/api/v1/admin/logout"])
  openapi.paths[path].post.parameters = [
    {
      name: "X-CSRF-Token",
      in: "header",
      required: true,
      schema: { type: "string" },
      description: "Read from the authenticated admin/state response.",
    },
  ];
openapi.paths["/api/v1/admin/commands"] = {
  post: {
    ...openapi.paths["/api/v1/commands"].post,
    summary:
      "Submit a normal player command from the authenticated admin test controls",
    security: [{ adminSession: [] }],
    parameters: openapi.paths["/api/v1/admin/actions"].post.parameters,
    responses: {
      ...openapi.paths["/api/v1/commands"].post.responses,
      403: response("Same-origin session CSRF token required"),
    },
  },
};

openapi.paths["/api/v1/admin/banner"] = {
  post: {
    summary: "Persist the public message banner independently of game progress",
    security: [{ adminSession: [] }],
    parameters: openapi.paths["/api/v1/admin/actions"].post.parameters,
    requestBody: {
      required: true,
      content: {
        "application/json": {
          schema: {
            type: "object",
            additionalProperties: false,
            required: ["enabled", "text"],
            properties: {
              enabled: { type: "boolean" },
              text: { type: "string", maxLength: 500 },
            },
          },
        },
      },
    },
    responses: {
      200: response("Saved banner"),
      400: response("Invalid banner"),
      401: response("Sign in"),
      403: response("Origin/CSRF rejected"),
    },
  },
};
openapi.paths["/api/v1/admin/api-inspector"] = {
  post: {
    summary:
      "Admin-only recent redacted API activity and instance-specific examples",
    security: [{ adminSession: [] }],
    parameters: openapi.paths["/api/v1/admin/actions"].post.parameters,
    requestBody: {
      required: true,
      content: {
        "application/json": {
          schema: {
            type: "object",
            additionalProperties: false,
            required: ["revealToken"],
            properties: { revealToken: { type: "boolean" } },
          },
        },
      },
    },
    responses: {
      200: response(
        "Activity and instance API guide; explicit reveal may include the controller token",
      ),
      401: response("Sign in"),
      403: response("Origin/CSRF rejected"),
    },
  },
};

openapi.paths["/api/v1/state"].get.description =
  "Includes battery remainingMs/capacityMs, started/running and remainingSeconds at current headlight draw; presentation contains the public banner and roof logo URL. RECHARGING lasts two seconds before same-level respawn without a fall.";
