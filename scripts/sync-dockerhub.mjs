import { readFile } from "node:fs/promises";
try {
  const username = process.env.DOCKERHUB_USERNAME,
    secret = process.env.DOCKERHUB_TOKEN;
  if (!username || !secret)
    throw Error("Docker Hub documentation credentials are missing.");
  const auth = await fetch("https://hub.docker.com/v2/users/login/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password: secret }),
  });
  if (!auth.ok)
    throw Error(
      `Docker Hub documentation authentication denied: HTTP ${auth.status}`,
    );
  const { token } = await auth.json();
  const response = await fetch(
    "https://hub.docker.com/v2/repositories/mannyest/cart/",
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `JWT ${token}`,
      },
      body: JSON.stringify({
        short_description:
          "One shared golf cart. API controls, 3D courses, wobbling clubs and collective driving chaos.",
        full_description: await readFile("README.md", "utf8"),
      }),
    },
  );
  if (!response.ok)
    throw Error(
      `Docker Hub documentation update denied: HTTP ${response.status}`,
    );
  console.log("Docker Hub short description and README synchronized.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
