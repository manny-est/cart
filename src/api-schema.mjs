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
    expectedMode:{type:"string",enum:["coop","vs"]},
    expectedModeEpoch:{type:"string",minLength:1,maxLength:128},
    expectedLevelInstanceId: { type: "string", minLength: 1, maxLength: 128 },
    expectedAttemptId: { type: "string", minLength: 1, maxLength: 128 },
    expectedMatchId: {type:"string",minLength:1,maxLength:128,description:"Required for new VS commands; from enrollment or state."},
    expectedRoundId: {type:"string",minLength:1,maxLength:128,description:"Required for new VS commands."},
    expectedCartId: {type:"string",enum:["red","blue"],description:"Required VS consistency guard. Membership determines routing."},
    expectedMembershipRevision: {type:"integer",minimum:0,description:"Optional enrollment revision guard; phones include this."},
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
      "Cooperative cart or optional Red/Blue shared-course competition. Viewing is open. Controller commands require the integration token; admin test commands use the password session. Admin mutations require a session cookie and X-CSRF-Token from admin/state.",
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
    "stop, pause, resume, restart, skip, legacy newRun, resetGoose; resetGameState requires typed confirmation and factory-resets all modes/stats/records/settings and revokes all guests",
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
        allOf: [{if:{properties:{action:{const:"resetGameState"}},required:["action"]},then:{required:["confirmation"],not:{required:["seed"]}}}],
        properties: {
          action: {
            enum: [
              "stop",
              "pause",
              "resume",
              "restart",
              "skip",
              "newRun",
              "resetGameState",
              "resetGoose",
            ],
          },
          confirmation: { const: "RESET GAME STATE", description: "Required for resetGameState. Complete factory reset; all guests revoked and shipped game settings restored." },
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

openapi.components.securitySchemes.guestSession = {
  type: "apiKey",
  in: "cookie",
  name: "cart_guest",
};
openapi.components.securitySchemes.joinChallenge = {
  type: "apiKey",
  in: "cookie",
  name: "cart_join",
};
const guestCsrf = [
  {
    name: "X-CSRF-Token",
    in: "header",
    required: true,
    schema: { type: "string" },
    description:
      "Session-bound token from /api/v1/mobile/session. Never use the integration token.",
  },
];
const jsonBody = (schema) => ({
  required: true,
  content: { "application/json": { schema } },
});
const guestCommands = structuredClone(commandSchema);
guestCommands.required = ["requestId", "payload"];
for (const choice of guestCommands.properties.payload.oneOf) {
  choice.required = ["command"];
  delete choice.properties.user;
  delete choice.properties.userGuid;
}
openapi.paths["/join"] = {
  get: {
    summary: "Lightweight phone registration/controller HTML; no 3D bundle",
    responses: { 200: response("Mobile page; joining is disabled by default") },
  },
};
openapi.paths["/api/v1/mobile/session"] = {
  get: {
    summary:
      "Own guest session or prejoin CSRF challenge; no privileged credentials",
    description:
      "Returns joined/enabled, own csrfToken and minimal state when authenticated. Otherwise returns enabled/count/capacity and a challenge while enabled. Responses are no-store; cookies HttpOnly/SameSite/HTTPS-Secure.",
    responses: {
      200: response("Session or join challenge"),
      403: response("Cross-site request rejected"),
      429: response("Request/challenge capacity exceeded"),
    },
  },
};
openapi.paths["/api/v1/mobile/join"] = {
  post: {
    summary:
      "Atomically claim a unique normalized name and create a temporary guest session",
    security: [{ joinChallenge: [] }, { guestSession: [] }],
    parameters: guestCsrf,
    requestBody: jsonBody({
      type: "object",
      additionalProperties: false,
      required: ["name"],
      properties: { name: { type: "string", minLength: 1, maxLength: 48 } },
    }),
    responses: {
      200: response("Registered session and own CSRF/minimal state"),
      400: response("Invalid name"),
      403: response("Joining disabled or origin/CSRF rejected"),
      409: response("Name unavailable, capacity or registry full"),
      429: response("Registration throttle"),
    },
  },
};
openapi.paths["/api/v1/mobile/state"] = {
  get: {
    summary:
      "Poll own cooldown/result and compact game status about once per second while visible",
    security: [{ guestSession: [] }],
    description:
      "Contains serverTime, name, nextAllowedAt, cooldownMs, acceptedCount, phase, level, lights, steering, battery, run/level/attempt IDs, lastRequestId, own lastCommand and movement settings. Never includes course geometry, other players, full feed, guest UUID or privileged credentials.",
    responses: {
      200: response("Compact authenticated state"),
      401: response("Session expired/revoked"),
      403: response("Joining disabled/cross-site"),
    },
  },
};
openapi.paths["/api/v1/mobile/commands"] = {
  post: {
    summary:
      "Submit one discrete command with server-owned guest identity through normal admission",
    security: [{ guestSession: [] }],
    parameters: guestCsrf,
    requestBody: jsonBody(guestCommands),
    responses: {
      ...openapi.paths["/api/v1/commands"].post.responses,
      401: response("Guest session expired/revoked"),
      403: response("Disabled/origin/CSRF rejected"),
    },
  },
};
openapi.paths["/api/v1/mobile/leave"] = {
  post: {
    summary:
      "Revoke own session and cancel only its unstarted work; retain name mapping, statistics and cooldown",
    security: [{ guestSession: [] }],
    parameters: guestCsrf,
    requestBody: jsonBody({ type: "object", additionalProperties: false }),
    responses: {
      200: response("Left game"),
      401: response("Session expired/revoked"),
      403: response("Disabled/origin/CSRF rejected"),
    },
  },
};
for (const [path, properties, required, summary] of [
  [
    "/api/v1/admin/mobile",
    { enabled: { type: "boolean" }, joinMode: { enum: ["qr", "link"], description: "Saved in SQLite across restarts; default qr. Presentation only." } },
    [],
    "Supply enabled and/or joinMode. Enablement lasts until restart; joinMode persists. Disable revokes guests and their unstarted work",
  ],
  [
    "/api/v1/admin/mobile/kick",
    { id: { type: "string" } },
    ["id"],
    "Revoke one participant id from admin/state; does not delete statistics or ban identity",
  ],
])
  openapi.paths[path] = {
    post: {
      summary,
      security: [{ adminSession: [] }],
      parameters: openapi.paths["/api/v1/admin/actions"].post.parameters,
      requestBody: jsonBody({
        type: "object",
        additionalProperties: false,
        required,
        minProperties: 1,
        properties,
      }),
      responses: {
        200: response("Updated participation"),
        400: response("Invalid body"),
        401: response("Administrator session required"),
        403: response("Origin/CSRF rejected"),
        404: response("Guest session already ended"),
      },
    },
  };

openapi.paths["/api/v1/mobile/reactions"] = {
  post: {
    summary: "Send an allowlisted transient reaction to shared viewers",
    description:
      "Independent two-second per-session reaction throttle; no driving cooldown or gameplay statistics. Names are session-bound. Reactions are transient, bounded and expire after four seconds. Public viewer snapshots include server-assigned cart position and level context for a growing, rising, fading world-anchored particle.",
    security: [{ guestSession: [] }],
    parameters: guestCsrf,
    requestBody: jsonBody({
      type: "object",
      additionalProperties: false,
      required: ["reaction"],
      properties: { reaction: { enum: ["👍", "🤬", "😂", "🪿"] } },
    }),
    responses: {
      200: response("Sent"),
      400: response("Invalid reaction"),
      401: response("Session required"),
      403: response("Disabled/origin/CSRF rejected"),
      429: response("Reaction throttle"),
    },
  },
};
openapi.paths["/api/v1/admin/cooldown"] = {
  post: {
    summary: "Persist the authenticated Admin test driver cooldown exemption",
    description:
      "Does not exempt public API callers or mobile players, even if they supply the same name. Defaults off; normal validation and queue limits remain.",
    security: [{ adminSession: [] }],
    parameters: openapi.paths["/api/v1/admin/actions"].post.parameters,
    requestBody: jsonBody({
      type: "object",
      additionalProperties: false,
      required: ["disabled"],
      properties: { disabled: { type: "boolean" } },
    }),
    responses: {
      200: response("Saved"),
      400: response("Invalid setting"),
      401: response("Admin required"),
      403: response("Origin/CSRF rejected"),
    },
  },
};

const matchContext={type:'object',additionalProperties:false,required:['generation','matchId','roundId','phase'],properties:{generation:{type:'string'},matchId:{type:['string','null']},roundId:{type:['string','null']},phase:{type:'string',enum:['LOBBY','COUNTDOWN','RACING','ROUND_RESULT','INTERMISSION','MATCH_RESULT','PAUSED','LOADING','SUCCESS','TIMEOUT','ABORTED']}}};
const matchRules={type:'object',additionalProperties:false,properties:{rounds:{type:'integer',minimum:1,maximum:20,default:5},roundMinutes:{type:'number',minimum:2,maximum:20,default:8},moveDistance:{type:'number',minimum:1,maximum:20,default:5},steering:{type:'number',minimum:1,maximum:10,default:10},moveLocked:{type:'boolean',default:false},steeringLocked:{type:'boolean',default:false},gooseEnabled:{type:'boolean',default:false}}};
const management={type:'object',required:['action','context'],properties:{action:{type:'string',enum:['configure','start','practice','retry','next','pause','resume','endRound','endMatch','team','shuffle','transfer','remove','joinPresentation']},joinMode:{enum:['qr','link']},context:matchContext,rules:matchRules,targetId:{type:'string'},teamId:{enum:['red','blue']}}};
openapi.paths['/api/v1/players/join']={post:{summary:'Enroll an authenticated integration in VS; no host authority',security:[{controller:[]}],requestBody:jsonBody({type:'object',additionalProperties:false,required:['user'],properties:{user:{type:'string',minLength:1,maxLength:48},userGuid:{type:'string',description:'Stable UUID required in GUID mode.'}}}),responses:{200:response('Sanitized member, current expectedMatchId/expectedRoundId/expectedCartId/expectedAttemptId context and membershipRevision'),400:response('Invalid identity'),401:response('Bearer token required'),409:response('VS not enabled')}}};
openapi.paths['/api/v1/mobile/host']={post:{summary:'Current session Host management, guarded by lobby/match/round/phase',description:'joinPresentation with joinMode qr or link updates the saved shared-screen join presentation. It never enables joining, changes caps or alters gameplay rules.',security:[{guestSession:[]}],parameters:guestCsrf,requestBody:jsonBody(management),responses:{200:response('Updated state or member'),401:response('Guest required'),403:response('CSRF/origin/Host required'),409:response('Stale context, frozen rules, locked server policy, empty team or server-admin pause')}}};
for(const [path,schema,summary] of [
 ['mode',{type:'object',additionalProperties:false,required:['mode'],properties:{mode:{enum:['coop','vs','crane']}}},'Select co-op or VS while no live match exists'],
 ['control-policy',{type:'object',additionalProperties:false,properties:{moveDistance:{type:'number',minimum:1,maximum:20},steering:{type:'number',minimum:1,maximum:10},moveLocked:{type:'boolean'},steeringLocked:{type:'boolean'},gooseLockedOff:{type:'boolean'}}},'Persist server defaults and independent exact locks'],
 ['competition',{...management,required:['action']},'Server-admin competitive match/host override'],
])openapi.paths['/api/v1/admin/'+path]={post:{summary,security:[{adminSession:[]}],parameters:guestCsrf.map(p=>({...p,description:'Admin session CSRF token from admin/state.'})),requestBody:jsonBody(schema),responses:{200:response('Updated state/policy/member'),400:response('Invalid setting/action'),401:response('Server admin required'),403:response('CSRF/origin rejected'),409:response('Phase, policy or frozen rules conflict')}}};
openapi.paths['/api/v1/commands'].post.description='Existing co-op envelope remains compatible. VS requires integration enrollment first and all four expected context guards. Membership selects the cart; opponent targeting is rejected. Identical authorized requestId retry returns original receipt before context/cooldown checks; changed content conflicts. Explicit locked-value conflicts return 409 CONTROL_VALUE_LOCKED with effectiveValue without spending cooldown. Omitted values bind effective defaults at admission.';
openapi.paths['/api/v1/state'].get.description+=' Schema version 2 adds mode. VS represents course once and two carts, plus phase/round/scores/timers/rules and sanitized membership. No arbitrary canonical cart alias is exposed in VS. Events are bounded and carry unique context IDs; reconnect establishes a silent audio baseline.';
openapi.paths['/api/v1/mobile/state'].get.description='Compact authenticated controller state with own cooldown/result/team/cart guards, effective controls/lock sources and sanitized roster/Host/match status. No course geometry, Three.js, private GUIDs or privileged credentials. Poll once per second while visible; long absence can transfer Host after 90 seconds.';

// Crane is additive; its own ranges and mandatory guards never alter Cart steering.
const craneNames=['moveLeft','moveRight','moveTowardShip','moveTowardDock','raise','lower','rotateLeft','rotateRight','grab','release','stop','honk','lights'];
export const craneCommandSchema={type:'object',additionalProperties:false,required:['expectedMode','expectedModeEpoch','expectedRoundId','expectedAttemptId','payload'],properties:{...commandSchema.properties,expectedMode:{const:'crane'},payload:{oneOf:craneNames.map(command=>({type:'object',additionalProperties:false,required:['command','user'],properties:{command:{const:command},user:{type:'string',minLength:1,maxLength:48},userGuid:{type:'string'},...(command.startsWith('move')?{distance:{type:'number',minimum:1,maximum:10}}:['raise','lower'].includes(command)?{distance:{type:'number',minimum:1,maximum:5}}:command.startsWith('rotate')?{angleDeg:{type:'number',minimum:1,maximum:90}}:parameters[command]??{})}}))}}};
for(const path of ['/api/v1/commands','/api/v1/admin/commands'])openapi.paths[path].post.requestBody.content['application/json'].schema={oneOf:[commandSchema,craneCommandSchema]};
const craneGuest=structuredClone(craneCommandSchema);craneGuest.required.push('requestId');for(const p of craneGuest.properties.payload.oneOf){p.required=['command'];delete p.properties.user;delete p.properties.userGuid}
openapi.paths['/api/v1/mobile/commands'].post.requestBody.content['application/json'].schema={oneOf:[guestCommands,craneGuest]};
for(const [name,description]of [['crane','Crane lifecycle: configure, start, practice (two containers/12 minutes with normal cooldown and locks), pause, resume, endRound, retry, next, transfer'],['crane-policy','Independent horizontal, hoist and yaw defaults/exact locks; end active round before changing'],['mode-policy','Available games and allowHostSelection; cannot disable the currently active game']])openapi.paths['/api/v1/admin/'+name]={post:{summary:description,security:[{adminSession:[]}],parameters:openapi.paths['/api/v1/admin/actions'].post.parameters,responses:{200:response('Saved'),400:response('Invalid input'),403:response('Session/origin/CSRF required'),409:response('Lifecycle or policy conflict')}}};
openapi.paths['/api/v1/commands'].post.description+=' Crane requires enrollment and expectedMode=crane, expectedModeEpoch, expectedRoundId and expectedAttemptId. Read guards from enrollment/state. All users share one machine; no team routing. Crane ranges: horizontal 1–10, hoist 1–5, yaw 1–90. Stop cancels powered work while gravity and time continue. Legacy context-free Cart commands never execute in Crane. Retry receipts remain identity/requestId scoped across modes.';

openapi.paths["/api/v1/state"].get.description = (openapi.paths["/api/v1/state"].get.description??"")+" Crane adds holdMs from authoritative stability, practice/runKind, crane.readiness diagnostics, and crane.work with active and up to five queued validated player/action pairs. Completed results may include local crew-record comparisons; practice, admin-test and legacy runs are excluded. No keyboard command interface is added.";
