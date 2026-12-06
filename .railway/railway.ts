// The Railway project `chestnut` (environment `production`). Preview with `railway config plan`, apply with
// `railway config apply`. The repo is public, so nothing secret may live here; the API needs no secrets today.
// Generated *.up.railway.app domains can't be declared; see docs/deploy.md.
import { defineRailway, github, project, service, volume } from "railway/iac";

const REGION = "us-east4-eqdc4a";
const DATA_MOUNT = "/data";

export default defineRailway(() => {
  // Holds the SQLite database. Billed on bytes used, not on this ceiling.
  const apiData = volume("api-data", {
    alerts: { usage: { "100": {}, "80": {}, "95": {} } },
    allowOnlineResize: true,
    region: REGION,
    sizeMB: 1000,
  });

  // One container: migrations run at startup, then uvicorn. A single replica, because SQLite is a local file.
  const api = service("api", {
    // Only server/ changes redeploy; app-only commits leave the API alone.
    source: github("sampocs/chestnet-v2", { branch: "main", rootDirectory: "server" }),
    // Railway builds the Dockerfile in the root directory without being told to.
    build: { watchPatterns: ["/server/**"] },
    deploy: { healthcheckPath: "/health", requiredMountPath: DATA_MOUNT },
    replicas: { [REGION]: 1 },
    volumeMounts: { [DATA_MOUNT]: apiData },
    env: {
      DATABASE_PATH: `${DATA_MOUNT}/chestnut.db`,
      APPLE_BUNDLE_ID: "com.pochyly.chestnut",
      // Pinned because the generated domain targets port 8000.
      PORT: "8000",
    },
  });

  return project("chestnut", {
    resources: [api, apiData],
  });
});
