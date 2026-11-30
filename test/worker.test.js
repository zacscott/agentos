import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

// A token with "/", "+" and "=" in it, as `openssl rand -base64` produces.
const TOKEN = "abc/def+ghi=0123456789";
const env = { API_KEY_TEST: TOKEN };

// GET past auth reaches the method check, so 405 means the token was accepted
// without exercising the MCP handler.
async function status(path, headers = {}) {
  const response = await worker.fetch(new Request(`https://agentos.test${path}`, { headers }), env);
  return response.status;
}

test("health needs no token", async () => {
  assert.equal(await status("/health"), 200);
});

test("bearer header authenticates /mcp", async () => {
  assert.equal(await status("/mcp", { Authorization: `Bearer ${TOKEN}` }), 405);
  assert.equal(await status("/mcp", { Authorization: "Bearer wrong-token-0123456789" }), 401);
  assert.equal(await status("/mcp"), 401);
});

test("token in the path authenticates /mcp/<token>", async () => {
  assert.equal(await status(`/mcp/${TOKEN}`), 405);
  assert.equal(await status(`/mcp/${encodeURIComponent(TOKEN)}`), 405);
  assert.equal(await status("/mcp/wrong-token-0123456789"), 401);
  assert.equal(await status("/mcp/%E0%A4%A"), 401);
});

test("unknown paths 404 with or without a token", async () => {
  assert.equal(await status(`/other/${TOKEN}`), 404);
  assert.equal(await status(`/other`, { Authorization: `Bearer ${TOKEN}` }), 404);
});

// A 401 on OAuth discovery makes MCP clients (claude.ai) attempt OAuth and fail.
test("OAuth discovery paths 404 rather than 401", async () => {
  assert.equal(await status("/.well-known/oauth-protected-resource"), 404);
  assert.equal(await status(`/.well-known/oauth-protected-resource/mcp/${TOKEN}`), 404);
  assert.equal(await status("/.well-known/oauth-authorization-server"), 404);
});
