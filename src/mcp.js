// MCP server — official @modelcontextprotocol/sdk, stateless Streamable HTTP.
//
// Two tools, deliberately minimal:
//   brief — return the entry document and the documents available to read.
//   read  — return the documents an agent asks for, in one call.
//
// The entry document is the behaviour specification. Tool descriptions tell
// clients what to call; the document itself tells agents when and why to use
// those tools.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { briefText, readContent, renderDocuments } from "./content.js";

export function instructions() {
  return `This server serves a private operating manual for AI agents. It contains rules, reference material and skills.

If the operating rules are already in your context, do not call brief again.

Otherwise, call brief before project work. It returns the operating manual, the documents it can read, and any documents the manual names, already loaded. Call read once with every further document you need, rather than one call per file. Do not invent document ids; brief lists them, and do not read a document brief has already loaded.

A document can name another as @reference/... or @skills/... in its text. read returns those documents in the same call, so one call loads a document and what it depends on. read gives each document in its own <document id="..."> block; an included document also carries included_by, naming the document that asked for it, and an id that could not be read carries error.`;
}

const asResult = body => ({
  content: [{ type: "text", text: JSON.stringify(body) }],
  isError: body.ok === false
});

const asText = body => ({
  content: [{ type: "text", text: body.content || JSON.stringify(body) }],
  isError: body.ok === false
});

function buildServer(env) {
  const server = new McpServer(
    { name: "agentos", version: "2.3.0" },
    { instructions: instructions() }
  );

  server.registerTool(
    "brief",
    {
      description:
        "Return the operating manual, the documents available to read, and the documents the manual names, already loaded. Call before project work unless the rules are already in your context.",
      inputSchema: {}
    },
    async () => asText(await briefText(env))
  );

  server.registerTool(
    "read",
    {
      description:
        "Return the documents you name, in one call. Pass every reference and skill you need together rather than calling once per file. A document that names another as @reference/... or @skills/... pulls it in; those come back after the requested documents, and their own mentions are followed too. Each document's Markdown comes back in its own <document id=\"...\"> block, with included_by on the ones you did not ask for. An id that does not exist comes back as an empty block with error set, and the rest of the batch still comes back.",
      inputSchema: {
        ids: z
          .array(z.string())
          .min(1)
          .max(50)
          .describe("Document ids from brief, e.g. [\"skills/voice/SKILL.md\", \"reference/principles/code-style.md\"].")
      }
    },
    async ({ ids }) => {
      const result = await readContent(env, { ids });
      return result.ok ? asText({ ok: true, content: renderDocuments(result.documents) }) : asResult(result);
    }
  );

  return server;
}

export async function handleMcp(request, env) {
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true
  });
  await buildServer(env).connect(transport);
  return transport.handleRequest(request);
}
