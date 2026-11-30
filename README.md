# agentos

Serve a private Markdown operating manual to AI agents over MCP.

`agentos` reads a bucket containing a document at `AGENTS.md`, reference
documents under `reference/`, and procedures under `skills/`. It exposes two
read-only tools:

| Tool | Arguments | |
|---|---|---|
| `brief` | — | Return the entry document, unchanged, followed by the documents the entry names and a catalogue of the other readable documents. |
| `read` | `ids` | Return each named document, in one call. |

The bucket is read fresh on every request, so edits take effect immediately.
There is no index, cache or manifest to maintain.

## Why this layout

Canonical repository content stays the source of truth. The bucket is a
straight copy of it, so agents on any host can read the same material without
an installation step.

```text
AGENTS.md
reference/principles/code-design.md
reference/principles/engineering-judgement.md
reference/languages/php.md
skills/voice.md
skills/writing.md
```

`AGENTS.md` owns the behaviour — when to call each tool and which files to
load. The server only provides access.

## Tools

### `brief()`

Returns the configured entry document (default `AGENTS.md`) exactly as stored,
followed by each readable document grouped by kind, with its title and
description. This is a generated listing of what the bucket contains, not a
rewritten version of the manual.

Documents the entry names as `@reference/...` or `@skills/...` are loaded with
it, by the same rules `read` uses. They come straight after the entry under
`## Loaded documents` and are left out of the catalogue, which lists only what
is still left to read. Use this for the material every task needs, so an agent
gets it without a second call. To point at a document without loading it, write
its path in inline code: `` `reference/languages/php.md` ``.

Word the entry to match: a loaded document is already in context, so say
"follow @reference/principles/x.md", not "read" or "load" it, or an agent may
ask for it again.

### `read()`

Returns the full Markdown for each id in `ids`, in the order requested, so a
rule and a skill load together in one call.

```json
{ "ids": ["skills/voice.md", "reference/principles/code-style.md"] }
```

The result is plain text: each document's Markdown, exactly as stored, in its
own `<document>` block, in the order returned.

```text
<document id="skills/voice.md" kind="skills">
...
</document>

<document id="reference/principles/code-style.md" kind="reference">
...
</document>

<document id="skills/absent.md" error="no document matched that id"/>
```

An id that is unknown or not under `reference/` or `skills/` comes back as an
empty block with `error` set. One bad id fails only its own entry. Up to 50
ids per call; mentions can add more documents to the response.

A document pulls in another by naming it as `@reference/...` or `@skills/...`
in its Markdown, so a skill and the principles it depends on load together:

```markdown
Read @reference/principles/code-style.md before you start.
```

Included documents follow the requested ones, in the order they were first
named. Each comes back in its own block with `included_by` set to the document
that named it, and they are returned once each. Their own mentions are followed
too. A mention that names a missing document adds an empty block with `error`
set and the rest still come back.

A mention inside inline code or a fenced block is an example, not an include,
so `` `@reference/principles/code-style.md` `` stays literal.

## Deploy

1. Create the R2 bucket `agentos`.
2. Copy your Markdown repository into it, preserving paths:

   ```sh
   npx wrangler r2 bucket create agentos
   find AGENTS.md reference skills -type f -print0 |
     while IFS= read -r -d '' file; do
       npx wrangler r2 object put "agentos/$file" --file "$file"
     done
   ```

3. `npm install && npx wrangler deploy`
4. Add one Worker secret per client, named `API_KEY_<CLIENT>`, e.g.
   `API_KEY_CLAUDE`. The token is that client's bearer credential.
5. Point an MCP client at `https://<worker>/mcp`, sending the token as
   `Authorization: Bearer <token>`. For Claude Code:

   ```sh
   claude mcp add --transport http agentos https://<worker>/mcp \
     --header "Authorization: Bearer <token>"
   ```

### Clients that cannot send headers

Some clients, such as claude.ai custom connectors, take only a URL. Give those
the token as the last path segment instead:

```text
https://<worker>/mcp/<token>
```

In claude.ai, add it under Settings → Connectors → Add custom connector, and
leave the OAuth fields empty. Give it its own key (e.g. `API_KEY_CLAUDEAI`) so
it can be revoked alone, and prefer a URL-safe token: `openssl rand -hex 32`.

Enable the `workers.dev` URL for testing, or attach a custom domain.

## Local development

```sh
cp .dev.vars.example .dev.vars
npm run dev
```

`npm test` covers the catalogue and read behaviour against an in-memory
bucket.

## Configuration

- `ENTRY_FILE` — the document returned by `brief` (default: `AGENTS.md`)
- `API_KEY_*` — bearer secrets, one per client
- `CONTENT` — the R2 binding; create the bucket and keep the binding name

## Security

Every route except `/health` requires a bearer token. The service is
read-only and does not follow redirects or accept arbitrary paths.

The bucket remains private; agents never get direct public access to it.

A token in the path makes the URL itself the credential. It shows up wherever
the URL does, including the Worker's invocation logs, so treat the URL as a
secret and rotate that client's `API_KEY_*` if it leaks. Use the header form
wherever the client supports it.

All authenticated clients can read every document. If you need per-client
permission boundaries, treat them as separate deployments until the service
grows that feature.

## Notes

Frontmatter is used only to identify and catalogue documents, not to rewrite
their content or to control access. Every file returned by `brief` and
`read` is exactly as stored in the bucket.
