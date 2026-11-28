import { z } from "zod";
import { TOOLS, type Tool } from "./tools";

interface Property {
  readonly type?: string;
  readonly enum?: readonly string[];
  readonly description?: string;
  readonly minimum?: number;
  readonly maximum?: number;
}

const describeInput = (name: string, p: Property, required: boolean): string => {
  const kind = p.enum ? `one of ${p.enum.join(", ")}` : p.type === "integer" ? "whole number" : p.type === "string" ? "text" : (p.type ?? "value");
  return `  - ${name} (${kind}, ${required ? "required" : "optional"}): ${p.description ?? ""}`.trimEnd();
};

const describeTool = (tool: Tool): string => {
  const schema = z.toJSONSchema(tool.schema, { io: "input" }) as { properties?: Record<string, Property>; required?: string[] };
  const props = Object.entries(schema.properties ?? {});
  const inputs = props.length === 0 ? ["  (takes nothing)"] : props.map(([name, p]) => describeInput(name, p, schema.required?.includes(name) ?? false));
  return [`${tool.name}${tool.readOnly ? "" : "   [CHANGES DATA]"}`, `  ${tool.description}`, "  Inputs:", ...inputs].join("\n");
};

/** The text of mcp.txt. Built from the same tool list the server runs, so it cannot drift from what the tools do. */
export const renderGuide = (endpoint: string): string =>
  `DAYBOOK MCP
===========

Daybook tells you which post to make on each platform every day. This connects an AI assistant to your own Daybook over MCP
(the Model Context Protocol), so the assistant can read today's tasks and briefs, look through the posts Daybook collected,
draft the post with you, and tell Daybook when you have posted it.

It only sees and changes YOUR data. Daybook never posts for you: you publish, then give the assistant the link.


1. GET A TOKEN
--------------
Open the MCP page in Daybook, name a token (for example "Claude Code"), and copy it. It is shown once. Each token starts with
dbk_. Treat it like a password: anyone with it can read your Daybook and mark tasks posted or skipped. You can revoke a token
on the same page at any time. You can have up to 5.


2. CONNECT
----------
Server address (Streamable HTTP, JSON responses, no sessions):
  ${endpoint}

Send the token as a bearer token in the Authorization header.

Claude Code:
  claude mcp add --transport http daybook ${endpoint} --header "Authorization: Bearer YOUR_TOKEN"

Cursor, VS Code and other clients that read a JSON config:
  {
    "mcpServers": {
      "daybook": {
        "url": "${endpoint}",
        "headers": { "Authorization": "Bearer YOUR_TOKEN" }
      }
    }
  }

Claude Desktop (uses a small bridge, needs Node.js). Add this to claude_desktop_config.json:
  {
    "mcpServers": {
      "daybook": {
        "command": "npx",
        "args": ["-y", "mcp-remote", "${endpoint}", "--header", "Authorization: Bearer YOUR_TOKEN"]
      }
    }
  }

Check it works from a terminal:
  curl -s ${endpoint} \\
    -H "Authorization: Bearer YOUR_TOKEN" -H "Content-Type: application/json" \\
    -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

A wrong or revoked token gets HTTP 401.


3. A GOOD FIRST CONVERSATION
----------------------------
  "What should I post today?"                   -> get_today_tasks
  "Write the LinkedIn post for today's task."   -> get_task, get_playbook, then a draft
  "I posted it, here is the link: ..."          -> record_posted_link
  "What has worked best for me lately?"         -> get_results, get_playbook


4. THE TOOLS
------------
${TOOLS.length} tools. Every tool returns JSON as text. A problem comes back as a tool error with a plain message, such as
"Task ... was not found".

${TOOLS.map(describeTool).join("\n\n")}


5. LIMITS AND SAFETY
--------------------
- Daybook does not collect posts or write briefs through MCP. Those run on their own schedule, and cost money.
- record_posted_link and skip_task change data. Many clients ask before running a tool that is not read-only. Keep that on.
- Tokens are stored only as a hash, so Daybook cannot show one again. Lost it? Revoke it and make a new one.
`;
