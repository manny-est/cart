import { readFile } from "node:fs/promises";
try {
  const guide = await readFile("docs/DOCKERHUB.md", "utf8").catch(
    async (error) => {
      if (error.code !== "ENOENT") throw error;
      return readFile("README.md", "utf8");
    },
  );
  if (guide.length > 25000)
    throw Error(
      "Docker Hub guide exceeds 25,000 characters; shorten docs/DOCKERHUB.md.",
    );
  const version = JSON.parse(await readFile("package.json", "utf8")).version;
  if (!guide.includes(`mannyest/cart:${version}`))
    throw Error(
      "Docker Hub guide must reference the current numbered release.",
    );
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
        description:
          "One shared golf cart. QR phone controllers, JSON API, 3D courses and collective driving chaos.",
        full_description: guide,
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
